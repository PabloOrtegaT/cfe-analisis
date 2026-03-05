import { NormalizedMeasurement } from "@/lib/analysis/contracts";
import { round } from "@/lib/utils";

export type TrendPoint = {
  timestampMs: number;
  value: number;
};

export type CompactTrendSet = {
  pf: TrendPoint[];
  imbalance: TrendPoint[];
  loadKw: TrendPoint[];
};

export type PrimaryTrendMetricKey = "pf" | "imbalance" | "loadKw";
export type TrendMetricKey = PrimaryTrendMetricKey | "harmonics";

export type HarmonicScope = "all" | "voltage" | "current";
export type HarmonicKind = "thd_rms" | "thd_fundamental" | "harmonic_r" | "harmonic_f";

export type TrendStats = {
  min: number | null;
  max: number | null;
  avg: number | null;
  latest: number | null;
  countRaw: number;
  countDisplay: number;
};

export type DetailedTrendSeries = {
  metric: TrendMetricKey;
  label: string;
  unit: string;
  pointsRaw: TrendPoint[];
  pointsDisplay: TrendPoint[];
  stats: TrendStats;
};

export type DetailedTrendSet = Record<PrimaryTrendMetricKey, DetailedTrendSeries>;

export type TrendBuildOptions = {
  displayMaxPoints?: number;
};

export type HarmonicCatalogItem = {
  kind: HarmonicKind;
  label: string;
  orders: number[];
  sampleCount: number;
  unit: string;
};

export type HarmonicTrendOptions = {
  kind: HarmonicKind;
  scope?: HarmonicScope;
  harmonicOrder?: number | null;
  displayMaxPoints?: number;
};

const DEFAULT_DISPLAY_MAX_POINTS = 2000;

const HARMONIC_KIND_META: Record<
  HarmonicKind,
  { label: string; requiresOrder: boolean; fallbackUnit: string }
> = {
  thd_rms: {
    label: "THD (RMS)",
    requiresOrder: false,
    fallbackUnit: "%",
  },
  thd_fundamental: {
    label: "THD (Fundamental)",
    requiresOrder: false,
    fallbackUnit: "%",
  },
  harmonic_r: {
    label: "Harmonic RMS",
    requiresOrder: true,
    fallbackUnit: "%",
  },
  harmonic_f: {
    label: "Harmonic Fundamental",
    requiresOrder: true,
    fallbackUnit: "%",
  },
};

function sortSeries(series: TrendPoint[]): TrendPoint[] {
  return series.slice().sort((a, b) => a.timestampMs - b.timestampMs);
}

function downsample(series: TrendPoint[], maxPoints: number): TrendPoint[] {
  if (series.length <= maxPoints) {
    return sortSeries(series);
  }

  const sorted = sortSeries(series);
  const bucketSize = sorted.length / maxPoints;
  const output: TrendPoint[] = [];

  for (let index = 0; index < maxPoints; index += 1) {
    const start = Math.floor(index * bucketSize);
    const end = Math.min(sorted.length, Math.floor((index + 1) * bucketSize));
    const bucket = sorted.slice(start, Math.max(start + 1, end));

    const avg = bucket.reduce((sum, point) => sum + point.value, 0) / bucket.length;
    const ts = bucket[Math.floor(bucket.length / 2)]?.timestampMs ?? sorted[start]?.timestampMs;

    if (typeof ts === "number") {
      output.push({ timestampMs: ts, value: round(avg, 6) });
    }
  }

  return output;
}

function evenlyThinSorted(series: TrendPoint[], maxPoints: number): TrendPoint[] {
  if (maxPoints <= 0 || series.length === 0) {
    return [];
  }

  if (series.length <= maxPoints) {
    return series.slice();
  }

  if (maxPoints === 1) {
    return [series[0]];
  }

  const indexSet = new Set<number>();
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = Math.round((i * (series.length - 1)) / (maxPoints - 1));
    indexSet.add(idx);
  }

  return [...indexSet]
    .sort((a, b) => a - b)
    .map((index) => series[index])
    .filter((point): point is TrendPoint => Boolean(point));
}

function downsamplePreserveExtremes(series: TrendPoint[], maxPoints: number): TrendPoint[] {
  const sorted = sortSeries(series);

  if (sorted.length <= maxPoints || maxPoints <= 0) {
    return sorted;
  }

  if (maxPoints === 1) {
    return [sorted[0]];
  }

  if (maxPoints === 2) {
    return [sorted[0], sorted[sorted.length - 1]];
  }

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const interior = sorted.slice(1, -1);
  const targetInteriorCount = maxPoints - 2;

  const bucketCount = Math.max(1, Math.ceil(targetInteriorCount / 2));
  const bucketSize = interior.length / bucketCount;
  const selectedInterior: TrendPoint[] = [];

  for (let bucketIndex = 0; bucketIndex < bucketCount; bucketIndex += 1) {
    const start = Math.floor(bucketIndex * bucketSize);
    const endExclusive = Math.min(
      interior.length,
      Math.floor((bucketIndex + 1) * bucketSize),
    );

    const bucket = interior.slice(start, Math.max(start + 1, endExclusive));
    if (bucket.length === 0) {
      continue;
    }

    let minPoint = bucket[0];
    let maxPoint = bucket[0];

    for (const point of bucket) {
      if (point.value < minPoint.value) {
        minPoint = point;
      }

      if (point.value > maxPoint.value) {
        maxPoint = point;
      }
    }

    if (minPoint.timestampMs <= maxPoint.timestampMs) {
      selectedInterior.push(minPoint);
      if (maxPoint.timestampMs !== minPoint.timestampMs) {
        selectedInterior.push(maxPoint);
      }
    } else {
      selectedInterior.push(maxPoint);
      selectedInterior.push(minPoint);
    }
  }

  const uniqueInterior = sortSeries(selectedInterior).filter((point, index, points) => {
    if (index === 0) {
      return true;
    }

    const prev = points[index - 1];
    return !(prev.timestampMs === point.timestampMs && prev.value === point.value);
  });

  const thinnedInterior = evenlyThinSorted(uniqueInterior, targetInteriorCount);
  return [first, ...thinnedInterior, last];
}

function resolveDisplayMaxPoints(options: { displayMaxPoints?: number }): number {
  return Math.max(2, Math.floor(options.displayMaxPoints ?? DEFAULT_DISPLAY_MAX_POINTS));
}

function mapByTimestamp(series: NormalizedMeasurement[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const point of series) {
    map.set(point.timestampMs, point.value);
  }
  return map;
}

function buildPfTrend(measurements: NormalizedMeasurement[]): TrendPoint[] {
  const direct = measurements
    .filter(
      (item) =>
        item.metric === "power_factor" &&
        (item.channelName === "PFT" || item.phase === "T" || item.channelName === "PF-DERIVED"),
    )
    .map((item) => ({ timestampMs: item.timestampMs, value: item.value }));

  if (direct.length > 0) {
    return sortSeries(direct);
  }

  const pf1 = mapByTimestamp(measurements.filter((item) => item.channelName === "PF1"));
  const pf2 = mapByTimestamp(measurements.filter((item) => item.channelName === "PF2"));
  const pf3 = mapByTimestamp(measurements.filter((item) => item.channelName === "PF3"));

  const timestamps = new Set<number>([...pf1.keys(), ...pf2.keys(), ...pf3.keys()]);
  const points: TrendPoint[] = [];

  for (const timestampMs of timestamps) {
    const values = [pf1.get(timestampMs), pf2.get(timestampMs), pf3.get(timestampMs)].filter(
      (value): value is number => typeof value === "number",
    );

    if (values.length > 0) {
      points.push({
        timestampMs,
        value: values.reduce((sum, value) => sum + value, 0) / values.length,
      });
    }
  }

  return sortSeries(points);
}

function buildLoadTrend(measurements: NormalizedMeasurement[]): TrendPoint[] {
  return sortSeries(
    measurements
      .filter(
        (item) =>
          item.metric === "active_power" &&
          (item.channelName === "PT (W)" || item.phase === "T"),
      )
      .map((item) => ({ timestampMs: item.timestampMs, value: item.value / 1000 })),
  );
}

function buildCurrentImbalanceTrend(measurements: NormalizedMeasurement[]): TrendPoint[] {
  const a1 = mapByTimestamp(measurements.filter((item) => item.channelName === "A1 rms"));
  const a2 = mapByTimestamp(measurements.filter((item) => item.channelName === "A2 rms"));
  const a3 = mapByTimestamp(measurements.filter((item) => item.channelName === "A3 rms"));

  const commonTimestamps = [...a1.keys()].filter(
    (timestamp) => a2.has(timestamp) && a3.has(timestamp),
  );

  const points: TrendPoint[] = [];

  for (const timestampMs of commonTimestamps) {
    const values = [a1.get(timestampMs) ?? 0, a2.get(timestampMs) ?? 0, a3.get(timestampMs) ?? 0];
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;

    if (avg <= 0) {
      continue;
    }

    const imbalance = ((Math.max(...values) - Math.min(...values)) / avg) * 100;
    points.push({
      timestampMs,
      value: round(imbalance, 6),
    });
  }

  return sortSeries(points);
}

function measurementScope(item: NormalizedMeasurement): HarmonicScope | "unknown" {
  const phase = (item.phase ?? "").toUpperCase();
  const name = item.channelName.toUpperCase();

  if (phase.startsWith("V") || name.startsWith("V")) {
    return "voltage";
  }

  if (phase.startsWith("A") || name.startsWith("A")) {
    return "current";
  }

  return "unknown";
}

function matchesHarmonicScope(
  item: NormalizedMeasurement,
  scope: HarmonicScope,
): boolean {
  if (scope === "all") {
    return true;
  }

  return measurementScope(item) === scope;
}

function metricUnitOrFallback(
  rows: NormalizedMeasurement[],
  fallbackUnit: string,
): string {
  return rows.find((item) => item.unit && item.unit.trim().length > 0)?.unit ?? fallbackUnit;
}

function uniqueSortedOrders(rows: NormalizedMeasurement[]): number[] {
  const set = new Set<number>();
  for (const item of rows) {
    if (typeof item.harmonicOrder === "number" && Number.isFinite(item.harmonicOrder)) {
      set.add(item.harmonicOrder);
    }
  }

  return [...set].sort((a, b) => a - b);
}

function aggregateAverageByTimestamp(rows: NormalizedMeasurement[]): TrendPoint[] {
  const grouped = new Map<number, { sum: number; count: number }>();

  for (const row of rows) {
    const entry = grouped.get(row.timestampMs) ?? { sum: 0, count: 0 };
    entry.sum += row.value;
    entry.count += 1;
    grouped.set(row.timestampMs, entry);
  }

  return sortSeries(
    [...grouped.entries()].map(([timestampMs, entry]) => ({
      timestampMs,
      value: round(entry.sum / Math.max(entry.count, 1), 6),
    })),
  );
}

function formatHarmonicLabel(
  kind: HarmonicKind,
  scope: HarmonicScope,
  harmonicOrder: number | null,
): string {
  const base = HARMONIC_KIND_META[kind].label;
  const scopeLabel =
    scope === "all"
      ? "all channels"
      : scope === "voltage"
        ? "voltage channels"
        : "current channels";
  const orderLabel = harmonicOrder === null ? "" : ` | H${harmonicOrder}`;

  return `${base}${orderLabel} | ${scopeLabel}`;
}

export function buildCompactTrendSet(
  measurements: NormalizedMeasurement[],
  maxPoints = 72,
): CompactTrendSet {
  return {
    pf: downsample(buildPfTrend(measurements), maxPoints),
    imbalance: downsample(buildCurrentImbalanceTrend(measurements), maxPoints),
    loadKw: downsample(buildLoadTrend(measurements), maxPoints),
  };
}

function buildTrendStats(raw: TrendPoint[], display: TrendPoint[]): TrendStats {
  if (raw.length === 0) {
    return {
      min: null,
      max: null,
      avg: null,
      latest: null,
      countRaw: 0,
      countDisplay: display.length,
    };
  }

  const min = Math.min(...raw.map((item) => item.value));
  const max = Math.max(...raw.map((item) => item.value));
  const avg = raw.reduce((sum, item) => sum + item.value, 0) / raw.length;

  return {
    min: round(min, 6),
    max: round(max, 6),
    avg: round(avg, 6),
    latest: raw[raw.length - 1]?.value ?? null,
    countRaw: raw.length,
    countDisplay: display.length,
  };
}

function toDetailedSeries(
  metric: TrendMetricKey,
  label: string,
  unit: string,
  raw: TrendPoint[],
  displayMaxPoints: number,
): DetailedTrendSeries {
  const pointsRaw = sortSeries(raw);
  const pointsDisplay = downsamplePreserveExtremes(pointsRaw, displayMaxPoints);

  return {
    metric,
    label,
    unit,
    pointsRaw,
    pointsDisplay,
    stats: buildTrendStats(pointsRaw, pointsDisplay),
  };
}

export function listHarmonicOrders(
  measurements: NormalizedMeasurement[],
  kind: HarmonicKind,
  scope: HarmonicScope = "all",
): number[] {
  const rows = measurements.filter(
    (item) => item.metric === kind && matchesHarmonicScope(item, scope),
  );
  return uniqueSortedOrders(rows);
}

export function buildHarmonicCatalog(
  measurements: NormalizedMeasurement[],
  scope: HarmonicScope = "all",
): HarmonicCatalogItem[] {
  const catalog: HarmonicCatalogItem[] = [];
  const orderedKinds: HarmonicKind[] = [
    "thd_rms",
    "thd_fundamental",
    "harmonic_r",
    "harmonic_f",
  ];

  for (const kind of orderedKinds) {
    const meta = HARMONIC_KIND_META[kind];
    const rows = measurements.filter(
      (item) => item.metric === kind && matchesHarmonicScope(item, scope),
    );

    if (rows.length === 0) {
      continue;
    }

    const orders = uniqueSortedOrders(rows);
    if (meta.requiresOrder && orders.length === 0) {
      continue;
    }

    catalog.push({
      kind,
      label: meta.label,
      orders,
      sampleCount: rows.length,
      unit: metricUnitOrFallback(rows, meta.fallbackUnit),
    });
  }

  return catalog;
}

export function buildHarmonicTrendSeries(
  measurements: NormalizedMeasurement[],
  options: HarmonicTrendOptions,
): DetailedTrendSeries {
  const scope = options.scope ?? "all";
  const displayMaxPoints = resolveDisplayMaxPoints(options);
  const meta = HARMONIC_KIND_META[options.kind];
  const baseRows = measurements.filter(
    (item) => item.metric === options.kind && matchesHarmonicScope(item, scope),
  );

  if (baseRows.length === 0) {
    return toDetailedSeries(
      "harmonics",
      formatHarmonicLabel(options.kind, scope, null),
      meta.fallbackUnit,
      [],
      displayMaxPoints,
    );
  }

  const availableOrders = uniqueSortedOrders(baseRows);
  const selectedOrder = meta.requiresOrder
    ? typeof options.harmonicOrder === "number"
      ? options.harmonicOrder
      : (availableOrders[0] ?? null)
    : null;

  const rows = selectedOrder === null
    ? baseRows
    : baseRows.filter((item) => item.harmonicOrder === selectedOrder);

  const unit = metricUnitOrFallback(rows, meta.fallbackUnit);
  const raw = aggregateAverageByTimestamp(rows);

  return toDetailedSeries(
    "harmonics",
    formatHarmonicLabel(options.kind, scope, selectedOrder),
    unit,
    raw,
    displayMaxPoints,
  );
}

export function buildDetailedTrendSet(
  measurements: NormalizedMeasurement[],
  options: TrendBuildOptions = {},
): DetailedTrendSet {
  const displayMaxPoints = resolveDisplayMaxPoints(options);

  return {
    pf: toDetailedSeries(
      "pf",
      "Power Factor",
      "PF",
      buildPfTrend(measurements),
      displayMaxPoints,
    ),
    imbalance: toDetailedSeries(
      "imbalance",
      "Current Imbalance",
      "%",
      buildCurrentImbalanceTrend(measurements),
      displayMaxPoints,
    ),
    loadKw: toDetailedSeries(
      "loadKw",
      "Load (PT)",
      "kW",
      buildLoadTrend(measurements),
      displayMaxPoints,
    ),
  };
}

export function summarizeTrend(series: TrendPoint[]): {
  min: number | null;
  max: number | null;
  latest: number | null;
} {
  if (series.length === 0) {
    return { min: null, max: null, latest: null };
  }

  return {
    min: Math.min(...series.map((item) => item.value)),
    max: Math.max(...series.map((item) => item.value)),
    latest: series[series.length - 1]?.value ?? null,
  };
}
