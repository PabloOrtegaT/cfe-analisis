import { NormalizedMeasurement } from "@/lib/analysis/contracts";
import { buildCompactTrendSet } from "@/lib/analysis/trends";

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

describe("buildCompactTrendSet", () => {
  it("builds PF, imbalance and load trends", () => {
    const base = Date.UTC(2026, 1, 3, 0, 0, 0);
    const points: NormalizedMeasurement[] = [];

    for (let i = 0; i < 30; i += 1) {
      const ts = base + i * 300_000;
      points.push(mk(ts, "PFT", "power_factor", 0.8 + i * 0.001, "T"));
      points.push(mk(ts, "A1 rms", "rms", 100 + i * 0.5, "A1"));
      points.push(mk(ts, "A2 rms", "rms", 90 + i * 0.4, "A2"));
      points.push(mk(ts, "A3 rms", "rms", 95 + i * 0.3, "A3"));
      points.push(mk(ts, "PT (W)", "active_power", 6000 + i * 25, "T"));
    }

    const trends = buildCompactTrendSet(points, 20);

    expect(trends.pf.length).toBeGreaterThan(0);
    expect(trends.imbalance.length).toBeGreaterThan(0);
    expect(trends.loadKw.length).toBeGreaterThan(0);
    expect(trends.pf.length).toBeLessThanOrEqual(20);
    expect(trends.loadKw[0]?.value).toBeGreaterThan(5);
  });
});
