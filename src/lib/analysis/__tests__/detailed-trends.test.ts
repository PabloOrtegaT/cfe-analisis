import { NormalizedMeasurement } from "@/lib/analysis/contracts";
import {
  buildDetailedTrendSet,
  buildHarmonicCatalog,
  buildHarmonicTrendSeries,
} from "@/lib/analysis/trends";

function mk(
  ts: number,
  channelName: string,
  metric: string,
  value: number,
  phase: string | null = null,
  harmonicOrder: number | null = null,
  unit: string | null = null,
): NormalizedMeasurement {
  return {
    timestampIso: new Date(ts).toISOString(),
    timestampMs: ts,
    channelName,
    metric,
    phase,
    harmonicOrder,
    unit,
    value,
    aggType: 1,
  };
}

describe("buildDetailedTrendSet", () => {
  it("builds PF, imbalance and load detailed trends", () => {
    const base = Date.UTC(2026, 1, 3, 0, 0, 0);
    const points: NormalizedMeasurement[] = [];

    for (let i = 0; i < 40; i += 1) {
      const ts = base + i * 300_000;
      points.push(mk(ts, "PFT", "power_factor", 0.8 + i * 0.001, "T"));
      points.push(mk(ts, "A1 rms", "rms", 100 + i * 0.3, "A1"));
      points.push(mk(ts, "A2 rms", "rms", 91 + i * 0.25, "A2"));
      points.push(mk(ts, "A3 rms", "rms", 96 + i * 0.2, "A3"));
      points.push(mk(ts, "PT (W)", "active_power", 6000 + i * 30, "T"));
    }

    const trends = buildDetailedTrendSet(points, { displayMaxPoints: 30 });

    expect(trends.pf.pointsRaw.length).toBeGreaterThan(0);
    expect(trends.imbalance.pointsRaw.length).toBeGreaterThan(0);
    expect(trends.loadKw.pointsRaw.length).toBeGreaterThan(0);
    expect(trends.pf.pointsDisplay.length).toBeLessThanOrEqual(30);
    expect(trends.imbalance.pointsDisplay.length).toBeLessThanOrEqual(30);
    expect(trends.loadKw.pointsDisplay.length).toBeLessThanOrEqual(30);
  });

  it("preserves first and last points while downsampling dense data", () => {
    const base = Date.UTC(2026, 1, 3, 0, 0, 0);
    const points: NormalizedMeasurement[] = [];

    for (let i = 0; i < 5000; i += 1) {
      const ts = base + i * 60_000;
      const wave = Math.sin(i / 25) * 120;
      points.push(mk(ts, "PFT", "power_factor", 0.9 + Math.sin(i / 30) * 0.05, "T"));
      points.push(mk(ts, "A1 rms", "rms", 100 + wave, "A1"));
      points.push(mk(ts, "A2 rms", "rms", 98 + wave * 0.8, "A2"));
      points.push(mk(ts, "A3 rms", "rms", 103 + wave * 0.6, "A3"));
      points.push(mk(ts, "PT (W)", "active_power", 10_000 + wave * 30, "T"));
    }

    const trends = buildDetailedTrendSet(points, { displayMaxPoints: 500 });
    const load = trends.loadKw;

    expect(load.pointsRaw.length).toBe(5000);
    expect(load.pointsDisplay.length).toBeLessThanOrEqual(500);
    expect(load.pointsDisplay[0]?.timestampMs).toBe(load.pointsRaw[0]?.timestampMs);
    expect(load.pointsDisplay[load.pointsDisplay.length - 1]?.timestampMs).toBe(
      load.pointsRaw[load.pointsRaw.length - 1]?.timestampMs,
    );
    expect(load.stats.countRaw).toBe(5000);
    expect(load.stats.countDisplay).toBe(load.pointsDisplay.length);
  });

  it("returns deterministic summary stats", () => {
    const base = Date.UTC(2026, 1, 1, 12, 0, 0);
    const points: NormalizedMeasurement[] = [
      mk(base, "PFT", "power_factor", 0.8, "T"),
      mk(base + 300_000, "PFT", "power_factor", 0.9, "T"),
      mk(base + 600_000, "PFT", "power_factor", 0.7, "T"),
    ];

    const trends = buildDetailedTrendSet(points, { displayMaxPoints: 50 });
    expect(trends.pf.stats.min).toBe(0.7);
    expect(trends.pf.stats.max).toBe(0.9);
    expect(trends.pf.stats.avg).toBe(0.8);
    expect(trends.pf.stats.latest).toBe(0.7);
    expect(trends.pf.stats.countRaw).toBe(3);
    expect(trends.pf.stats.countDisplay).toBe(3);
  });

  it("builds harmonic catalog and harmonic trend series", () => {
    const base = Date.UTC(2026, 2, 1, 0, 0, 0);
    const points: NormalizedMeasurement[] = [];

    for (let i = 0; i < 20; i += 1) {
      const ts = base + i * 300_000;
      points.push(mk(ts, "THDr V1-N", "thd_rms", 4 + i * 0.1, "V1-N", null, "%"));
      points.push(mk(ts, "THDr A1", "thd_rms", 6 + i * 0.12, "A1", null, "%"));
      points.push(mk(ts, "Hr A1 3", "harmonic_r", 1 + i * 0.02, "A1", 3, "%"));
      points.push(mk(ts, "Hr A1 5", "harmonic_r", 0.7 + i * 0.03, "A1", 5, "%"));
    }

    const catalog = buildHarmonicCatalog(points, "current");
    expect(catalog.length).toBeGreaterThan(0);

    const harmonicRmsEntry = catalog.find((item) => item.kind === "harmonic_r");
    expect(harmonicRmsEntry?.orders).toEqual([3, 5]);

    const series = buildHarmonicTrendSeries(points, {
      kind: "harmonic_r",
      scope: "current",
      harmonicOrder: 5,
      displayMaxPoints: 12,
    });

    expect(series.metric).toBe("harmonics");
    expect(series.pointsRaw.length).toBe(20);
    expect(series.pointsDisplay.length).toBeLessThanOrEqual(12);
    expect(series.label).toContain("H5");
    expect(series.unit).toBe("%");
  });
});
