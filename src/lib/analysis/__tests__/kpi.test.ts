import { computeKpis } from "@/lib/analysis/kpi";
import { NormalizedMeasurement } from "@/lib/analysis/contracts";
import { createDefaultTariffProfile } from "@/lib/analysis/tariff";

function mk(ts: number, channelName: string, metric: string, value: number, phase: string | null = null): NormalizedMeasurement {
  return {
    timestampIso: new Date(ts).toISOString(),
    timestampMs: ts,
    channelName,
    metric,
    phase,
    harmonicOrder: null,
    unit: null,
    value,
    aggType: 1,
  };
}

describe("computeKpis", () => {
  it("calculates PF, imbalance, peak demand and tariff usage", () => {
    const t0 = Date.UTC(2026, 1, 3, 0, 0, 0);
    const t1 = t0 + 300_000;
    const t2 = t1 + 300_000;

    const measurements: NormalizedMeasurement[] = [
      mk(t0, "PFT", "power_factor", 0.88, "T"),
      mk(t1, "PFT", "power_factor", 0.91, "T"),
      mk(t2, "PFT", "power_factor", 0.86, "T"),
      mk(t0, "A1 rms", "rms", 100, "A1"),
      mk(t0, "A2 rms", "rms", 80, "A2"),
      mk(t0, "A3 rms", "rms", 90, "A3"),
      mk(t1, "A1 rms", "rms", 105, "A1"),
      mk(t1, "A2 rms", "rms", 79, "A2"),
      mk(t1, "A3 rms", "rms", 92, "A3"),
      mk(t0, "Vf-N unb (u2)", "unbalance_u2", 2.5, "Vf-N"),
      mk(t1, "Vf-N unb (u2)", "unbalance_u2", 4.1, "Vf-N"),
      mk(t2, "Vf-N unb (u2)", "unbalance_u2", 3.4, "Vf-N"),
      mk(t0, "PT (W)", "active_power", 7000, "T"),
      mk(t1, "PT (W)", "active_power", 9000, "T"),
      mk(t2, "PT (W)", "active_power", 8500, "T"),
      mk(t0, "PT (Wh)", "active_energy", 0, "T"),
      mk(t1, "PT (Wh)", "active_energy", 580, "T"),
      mk(t2, "PT (Wh)", "active_energy", 1160, "T"),
    ];

    const result = computeKpis(measurements, createDefaultTariffProfile());

    expect(result.kpi.pfCompliancePct).toBeLessThan(100);
    expect(result.kpi.currentImbalancePctMax).toBeGreaterThan(10);
    expect(result.kpi.voltageUnbalancePctMax).toBeGreaterThan(3);
    expect(result.kpi.peakDemandKw).toBe(9);
    expect(result.kpi.totalEnergyKwh).toBeGreaterThan(1);
    expect(result.alerts.length).toBeGreaterThan(0);
    expect(result.tariffUsage.length).toBeGreaterThan(0);
  });
});
