import {
  AlertItem,
  KpiSummary,
  NormalizedMeasurement,
  TariffProfile,
  TariffBandUsage,
} from "@/lib/analysis/contracts";
import { groupCostUsage, resolveTariffBand } from "@/lib/analysis/tariff";
import { round } from "@/lib/utils";

const PF_THRESHOLD = 0.9;
const CURRENT_IMBALANCE_THRESHOLD = 20;
const VOLTAGE_UNBALANCE_THRESHOLD = 3;

function sortSeries(series: NormalizedMeasurement[]): NormalizedMeasurement[] {
  return [...series].sort((a, b) => a.timestampMs - b.timestampMs);
}

function pickSeries(
  measurements: NormalizedMeasurement[],
  predicate: (item: NormalizedMeasurement) => boolean,
): NormalizedMeasurement[] {
  return sortSeries(measurements.filter(predicate));
}

function average(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sum(values: number[]): number {
  return values.reduce((acc, value) => acc + value, 0);
}

function getTimestampMap(series: NormalizedMeasurement[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const item of series) {
    map.set(item.timestampMs, item.value);
  }
  return map;
}

function buildPfSeries(measurements: NormalizedMeasurement[]): NormalizedMeasurement[] {
  const total = pickSeries(
    measurements,
    (item) => item.metric === "power_factor" && (item.phase === "T" || item.channelName === "PFT"),
  );

  if (total.length > 0) {
    return total;
  }

  const pf1 = pickSeries(measurements, (item) => item.channelName === "PF1");
  const pf2 = pickSeries(measurements, (item) => item.channelName === "PF2");
  const pf3 = pickSeries(measurements, (item) => item.channelName === "PF3");
  const m1 = getTimestampMap(pf1);
  const m2 = getTimestampMap(pf2);
  const m3 = getTimestampMap(pf3);

  const timestamps = new Set<number>([...m1.keys(), ...m2.keys(), ...m3.keys()]);
  const derived: NormalizedMeasurement[] = [];

  for (const timestamp of [...timestamps].sort((a, b) => a - b)) {
    const values = [m1.get(timestamp), m2.get(timestamp), m3.get(timestamp)].filter(
      (value): value is number => typeof value === "number",
    );

    if (values.length === 0) {
      continue;
    }

    derived.push({
      timestampMs: timestamp,
      timestampIso: new Date(timestamp).toISOString(),
      channelName: "PF-DERIVED",
      metric: "power_factor",
      phase: "T",
      harmonicOrder: null,
      unit: null,
      value: sum(values) / values.length,
      aggType: null,
    });
  }

  return derived;
}

function buildIncrementalEnergyKwh(measurements: NormalizedMeasurement[]): Array<{ timestampIso: string; kwh: number }> {
  const energySeries = pickSeries(
    measurements,
    (item) => item.metric === "active_energy" && (item.phase === "T" || item.channelName === "PT (Wh)"),
  );

  if (energySeries.length > 1) {
    const incremental: Array<{ timestampIso: string; kwh: number }> = [];

    for (let index = 1; index < energySeries.length; index += 1) {
      const previous = energySeries[index - 1];
      const current = energySeries[index];
      const diffWh = Math.max(0, current.value - previous.value);
      incremental.push({
        timestampIso: current.timestampIso,
        kwh: diffWh / 1000,
      });
    }

    return incremental;
  }

  const powerSeries = pickSeries(
    measurements,
    (item) => item.metric === "active_power" && (item.phase === "T" || item.channelName === "PT (W)"),
  );

  if (powerSeries.length < 2) {
    return [];
  }

  const integrated: Array<{ timestampIso: string; kwh: number }> = [];
  for (let index = 1; index < powerSeries.length; index += 1) {
    const previous = powerSeries[index - 1];
    const current = powerSeries[index];
    const intervalHours = Math.max(0, current.timestampMs - previous.timestampMs) / 3_600_000;
    integrated.push({
      timestampIso: current.timestampIso,
      kwh: Math.max(0, current.value) * intervalHours / 1000,
    });
  }

  return integrated;
}

function firstViolation(
  series: NormalizedMeasurement[],
  condition: (value: number) => boolean,
): NormalizedMeasurement | null {
  for (const item of series) {
    if (condition(item.value)) {
      return item;
    }
  }

  return null;
}

export function computeKpis(
  measurements: NormalizedMeasurement[],
  tariffProfile: TariffProfile,
): { kpi: KpiSummary; alerts: AlertItem[]; tariffUsage: TariffBandUsage[] } {
  const alerts: AlertItem[] = [];

  const pfSeries = buildPfSeries(measurements);
  const pfValues = pfSeries.map((item) => item.value);
  const pfAvg = average(pfValues);
  const pfMin = pfValues.length > 0 ? Math.min(...pfValues) : null;
  const pfCompliancePct =
    pfValues.length > 0
      ? (pfValues.filter((value) => value >= PF_THRESHOLD).length / pfValues.length) * 100
      : null;

  if (pfCompliancePct !== null && pfCompliancePct < 95) {
    const violation = firstViolation(pfSeries, (value) => value < PF_THRESHOLD);
    alerts.push({
      id: "pf-compliance",
      severity: pfCompliancePct < 80 ? "critical" : "warning",
      title: "Low power factor compliance",
      description: `Only ${round(pfCompliancePct, 2)}% of samples are above ${PF_THRESHOLD.toFixed(2)}.`,
      metric: "power_factor",
      threshold: PF_THRESHOLD,
      observed: pfMin,
      timestampIso: violation?.timestampIso ?? null,
    });
  }

  const a1 = pickSeries(measurements, (item) => item.channelName === "A1 rms");
  const a2 = pickSeries(measurements, (item) => item.channelName === "A2 rms");
  const a3 = pickSeries(measurements, (item) => item.channelName === "A3 rms");
  const mapA1 = getTimestampMap(a1);
  const mapA2 = getTimestampMap(a2);
  const mapA3 = getTimestampMap(a3);
  const commonCurrentTimestamps = [...mapA1.keys()].filter(
    (timestamp) => mapA2.has(timestamp) && mapA3.has(timestamp),
  );

  const currentImbalanceSeries = commonCurrentTimestamps
    .map((timestamp) => {
      const values = [mapA1.get(timestamp) ?? 0, mapA2.get(timestamp) ?? 0, mapA3.get(timestamp) ?? 0];
      const avg = average(values) ?? 0;
      if (avg <= 0) {
        return null;
      }

      const imbalance = ((Math.max(...values) - Math.min(...values)) / avg) * 100;
      return {
        timestamp,
        imbalance,
      };
    })
    .filter((item): item is { timestamp: number; imbalance: number } => item !== null);

  const currentImbalanceValues = currentImbalanceSeries.map((item) => item.imbalance);
  const currentImbalancePctAvg = average(currentImbalanceValues);
  const currentImbalancePctMax =
    currentImbalanceValues.length > 0 ? Math.max(...currentImbalanceValues) : null;

  if (currentImbalancePctMax !== null && currentImbalancePctMax > CURRENT_IMBALANCE_THRESHOLD) {
    const first = currentImbalanceSeries.find(
      (item) => item.imbalance > CURRENT_IMBALANCE_THRESHOLD,
    );

    alerts.push({
      id: "current-imbalance",
      severity: currentImbalancePctMax > 35 ? "critical" : "warning",
      title: "Current phase imbalance detected",
      description: `Current imbalance reached ${round(currentImbalancePctMax, 2)}%.`,
      metric: "current_imbalance_pct",
      threshold: CURRENT_IMBALANCE_THRESHOLD,
      observed: currentImbalancePctMax,
      timestampIso: first ? new Date(first.timestamp).toISOString() : null,
    });
  }

  const voltageUnbalanceSeries = pickSeries(
    measurements,
    (item) => item.metric === "unbalance_u2" && item.channelName.startsWith("V"),
  );
  const voltageValues = voltageUnbalanceSeries.map((item) => item.value);
  const voltageUnbalancePctAvg = average(voltageValues);
  const voltageUnbalancePctMax = voltageValues.length > 0 ? Math.max(...voltageValues) : null;

  if (voltageUnbalancePctMax !== null && voltageUnbalancePctMax > VOLTAGE_UNBALANCE_THRESHOLD) {
    const violation = firstViolation(voltageUnbalanceSeries, (value) => value > VOLTAGE_UNBALANCE_THRESHOLD);
    alerts.push({
      id: "voltage-unbalance",
      severity: voltageUnbalancePctMax > 6 ? "critical" : "warning",
      title: "Voltage unbalance above threshold",
      description: `Voltage unbalance peaked at ${round(voltageUnbalancePctMax, 2)}%.`,
      metric: "voltage_unbalance_pct",
      threshold: VOLTAGE_UNBALANCE_THRESHOLD,
      observed: voltageUnbalancePctMax,
      timestampIso: violation?.timestampIso ?? null,
    });
  }

  const totalPowerSeries = pickSeries(
    measurements,
    (item) => item.metric === "active_power" && (item.channelName === "PT (W)" || item.phase === "T"),
  );
  const peakPoint = totalPowerSeries.reduce<NormalizedMeasurement | null>((peak, current) => {
    if (!peak || current.value > peak.value) {
      return current;
    }

    return peak;
  }, null);

  const peakDemandKw = peakPoint ? peakPoint.value / 1000 : null;
  if (peakPoint) {
    alerts.push({
      id: "peak-demand",
      severity: "info",
      title: "Peak demand registered",
      description: `Peak demand reached ${round((peakPoint.value ?? 0) / 1000, 3)} kW.`,
      metric: "peak_demand_kw",
      threshold: null,
      observed: peakDemandKw,
      timestampIso: peakPoint.timestampIso,
    });
  }

  const incrementalEnergy = buildIncrementalEnergyKwh(measurements);
  const tariffUsage = groupCostUsage(incrementalEnergy, tariffProfile);
  const totalEnergyKwh = incrementalEnergy.length > 0 ? sum(incrementalEnergy.map((item) => item.kwh)) : null;

  const expensiveBandIds = new Set(
    tariffProfile.bands.filter((band) => band.isExpensive).map((band) => band.id),
  );
  const expensiveEnergy = tariffUsage
    .filter((usage) => expensiveBandIds.has(usage.bandId))
    .reduce((acc, usage) => acc + usage.kwh, 0);
  const expensiveBandSharePct =
    totalEnergyKwh && totalEnergyKwh > 0 ? (expensiveEnergy / totalEnergyKwh) * 100 : null;

  if (expensiveBandSharePct !== null && expensiveBandSharePct > 45) {
    const highestCostBand = tariffUsage
      .slice()
      .sort((a, b) => b.cost - a.cost)
      .find((item) => expensiveBandIds.has(item.bandId));

    alerts.push({
      id: "expensive-band-share",
      severity: "warning",
      title: "High energy during expensive periods",
      description: `${round(expensiveBandSharePct, 2)}% of energy occurred in expensive bands.`,
      metric: "expensive_band_share_pct",
      threshold: 45,
      observed: expensiveBandSharePct,
      timestampIso: null,
    });

    if (highestCostBand) {
      alerts.push({
        id: "cost-driver-band",
        severity: "info",
        title: "Primary cost driver identified",
        description: `${highestCostBand.bandName} contributed ${round(highestCostBand.cost, 2)} in cost.`,
        metric: "band_cost",
        threshold: null,
        observed: highestCostBand.cost,
        timestampIso: null,
      });
    }
  }

  const kpi: KpiSummary = {
    pfCompliancePct: pfCompliancePct === null ? null : round(pfCompliancePct, 3),
    pfMin: pfMin === null ? null : round(pfMin, 4),
    pfAvg: pfAvg === null ? null : round(pfAvg, 4),
    currentImbalancePctAvg:
      currentImbalancePctAvg === null ? null : round(currentImbalancePctAvg, 3),
    currentImbalancePctMax:
      currentImbalancePctMax === null ? null : round(currentImbalancePctMax, 3),
    voltageUnbalancePctAvg:
      voltageUnbalancePctAvg === null ? null : round(voltageUnbalancePctAvg, 3),
    voltageUnbalancePctMax:
      voltageUnbalancePctMax === null ? null : round(voltageUnbalancePctMax, 3),
    peakDemandKw: peakDemandKw === null ? null : round(peakDemandKw, 3),
    peakDemandTimestampIso: peakPoint?.timestampIso ?? null,
    totalEnergyKwh: totalEnergyKwh === null ? null : round(totalEnergyKwh, 4),
    expensiveBandSharePct:
      expensiveBandSharePct === null ? null : round(expensiveBandSharePct, 3),
  };

  return {
    kpi,
    alerts,
    tariffUsage,
  };
}

export function estimateExpensiveBand(
  timestampIso: string,
  tariffProfile: TariffProfile,
): { bandId: string; bandName: string; isExpensive: boolean } {
  const band = resolveTariffBand(new Date(timestampIso), tariffProfile);
  return {
    bandId: band.id,
    bandName: band.name,
    isExpensive: band.isExpensive,
  };
}
