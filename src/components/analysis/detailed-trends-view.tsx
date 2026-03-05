"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Brush,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AnalysisResult } from "@/lib/analysis/contracts";
import {
  buildDetailedTrendSet,
  buildHarmonicCatalog,
  buildHarmonicTrendSeries,
  HarmonicKind,
  HarmonicScope,
  TrendMetricKey,
} from "@/lib/analysis/trends";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type TrendViewPrefs = {
  selectedMetric: TrendMetricKey;
  displayMaxPoints: number;
  harmonicScope: HarmonicScope;
  harmonicKind: HarmonicKind;
  harmonicOrder: number | null;
};

const TREND_PREFS_STORAGE_KEY = "cfe:trend-view-prefs:v1";
const DEFAULT_PREFS: TrendViewPrefs = {
  selectedMetric: "pf",
  displayMaxPoints: 2000,
  harmonicScope: "all",
  harmonicKind: "thd_rms",
  harmonicOrder: null,
};
const DISPLAY_POINT_OPTIONS = [1000, 2000, 4000, 8000];

function readStoredPrefs(): TrendViewPrefs {
  if (typeof window === "undefined") {
    return DEFAULT_PREFS;
  }

  try {
    const raw = window.localStorage.getItem(TREND_PREFS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PREFS;
    }

    const parsed = JSON.parse(raw) as Partial<TrendViewPrefs>;
    const selectedMetric =
      parsed.selectedMetric === "pf" ||
      parsed.selectedMetric === "imbalance" ||
      parsed.selectedMetric === "loadKw" ||
      parsed.selectedMetric === "harmonics"
        ? parsed.selectedMetric
        : DEFAULT_PREFS.selectedMetric;

    const displayMaxPoints =
      typeof parsed.displayMaxPoints === "number" &&
      Number.isFinite(parsed.displayMaxPoints) &&
      parsed.displayMaxPoints > 0
        ? Math.floor(parsed.displayMaxPoints)
        : DEFAULT_PREFS.displayMaxPoints;

    const harmonicScope =
      parsed.harmonicScope === "all" ||
      parsed.harmonicScope === "voltage" ||
      parsed.harmonicScope === "current"
        ? parsed.harmonicScope
        : DEFAULT_PREFS.harmonicScope;

    const harmonicKind =
      parsed.harmonicKind === "thd_rms" ||
      parsed.harmonicKind === "thd_fundamental" ||
      parsed.harmonicKind === "harmonic_r" ||
      parsed.harmonicKind === "harmonic_f"
        ? parsed.harmonicKind
        : DEFAULT_PREFS.harmonicKind;

    const harmonicOrder =
      typeof parsed.harmonicOrder === "number" && Number.isFinite(parsed.harmonicOrder)
        ? parsed.harmonicOrder
        : null;

    return {
      selectedMetric,
      displayMaxPoints,
      harmonicScope,
      harmonicKind,
      harmonicOrder,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writeStoredPrefs(prefs: TrendViewPrefs): void {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(TREND_PREFS_STORAGE_KEY, JSON.stringify(prefs));
}

function digitsForUnit(unit: string): number {
  if (unit.toLowerCase() === "pf") {
    return 3;
  }

  if (unit.toLowerCase() === "kw") {
    return 3;
  }

  return 2;
}

function fmt(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return "--";
  }

  return value.toFixed(digits);
}

function metricColor(metric: TrendMetricKey): string {
  if (metric === "pf") {
    return "#0f766e";
  }

  if (metric === "imbalance") {
    return "#c2410c";
  }

  if (metric === "loadKw") {
    return "#1d4ed8";
  }

  return "#0f172a";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function DetailedTrendsView({
  analysisId,
  result,
}: {
  analysisId: string;
  result: AnalysisResult;
}) {
  const [initialPrefs] = useState<TrendViewPrefs>(() => readStoredPrefs());
  const [selectedMetric, setSelectedMetric] = useState<TrendMetricKey>(initialPrefs.selectedMetric);
  const [displayMaxPoints, setDisplayMaxPoints] = useState<number>(initialPrefs.displayMaxPoints);
  const [harmonicScope, setHarmonicScope] = useState<HarmonicScope>(initialPrefs.harmonicScope);
  const [harmonicKind, setHarmonicKind] = useState<HarmonicKind>(initialPrefs.harmonicKind);
  const [harmonicOrder, setHarmonicOrder] = useState<number | null>(initialPrefs.harmonicOrder);
  const [brushRange, setBrushRange] = useState<{ startIndex: number; endIndex: number } | null>(
    null,
  );

  useEffect(() => {
    writeStoredPrefs({
      selectedMetric,
      displayMaxPoints,
      harmonicScope,
      harmonicKind,
      harmonicOrder,
    });
  }, [displayMaxPoints, harmonicKind, harmonicOrder, harmonicScope, selectedMetric]);

  const detailed = useMemo(
    () => buildDetailedTrendSet(result.measurements, { displayMaxPoints }),
    [displayMaxPoints, result.measurements],
  );

  const harmonicCatalog = useMemo(
    () => buildHarmonicCatalog(result.measurements, harmonicScope),
    [harmonicScope, result.measurements],
  );

  const resolvedHarmonicKind = useMemo(() => {
    if (harmonicCatalog.length === 0) {
      return null;
    }

    return harmonicCatalog.some((item) => item.kind === harmonicKind)
      ? harmonicKind
      : harmonicCatalog[0].kind;
  }, [harmonicCatalog, harmonicKind]);

  const selectedHarmonicItem = useMemo(() => {
    if (!resolvedHarmonicKind) {
      return null;
    }

    return harmonicCatalog.find((item) => item.kind === resolvedHarmonicKind) ?? null;
  }, [harmonicCatalog, resolvedHarmonicKind]);

  const harmonicNeedsOrder =
    resolvedHarmonicKind === "harmonic_r" || resolvedHarmonicKind === "harmonic_f";
  const resolvedHarmonicOrder = useMemo(() => {
    if (!harmonicNeedsOrder) {
      return null;
    }

    const orders = selectedHarmonicItem?.orders ?? [];
    if (orders.length === 0) {
      return null;
    }

    if (typeof harmonicOrder === "number" && orders.includes(harmonicOrder)) {
      return harmonicOrder;
    }

    return orders[0];
  }, [harmonicNeedsOrder, harmonicOrder, selectedHarmonicItem?.orders]);

  const activeSeries = useMemo(() => {
    if (selectedMetric === "harmonics") {
      return buildHarmonicTrendSeries(result.measurements, {
        kind: resolvedHarmonicKind ?? "thd_rms",
        scope: harmonicScope,
        harmonicOrder: resolvedHarmonicOrder,
        displayMaxPoints,
      });
    }

    return detailed[selectedMetric];
  }, [
    detailed,
    displayMaxPoints,
    harmonicScope,
    resolvedHarmonicKind,
    resolvedHarmonicOrder,
    result.measurements,
    selectedMetric,
  ]);

  const activeColor = metricColor(selectedMetric);
  const valueDigits = digitsForUnit(activeSeries.unit);
  const chartData = useMemo(
    () =>
      activeSeries.pointsDisplay.filter(
        (point) =>
          isFiniteNumber(point.timestampMs) &&
          isFiniteNumber(point.value),
      ),
    [activeSeries.pointsDisplay],
  );

  const xDomain = useMemo<[number, number] | null>(() => {
    if (chartData.length === 0) {
      return null;
    }

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;

    for (const point of chartData) {
      min = Math.min(min, point.timestampMs);
      max = Math.max(max, point.timestampMs);
    }

    if (!isFiniteNumber(min) || !isFiniteNumber(max)) {
      return null;
    }

    if (min === max) {
      return [min - 1, max + 1];
    }

    return [min, max];
  }, [chartData]);

  const canRenderChart = chartData.length > 0 && xDomain !== null;

  const brushBounds = useMemo(() => {
    if (chartData.length === 0) {
      return {
        enabled: false,
        startIndex: 0,
        endIndex: 0,
      };
    }

    const maxIndex = chartData.length - 1;
    const rawStart =
      typeof brushRange?.startIndex === "number" &&
      Number.isFinite(brushRange.startIndex)
        ? Math.floor(brushRange.startIndex)
        : 0;
    const rawEnd =
      typeof brushRange?.endIndex === "number" &&
      Number.isFinite(brushRange.endIndex)
        ? Math.floor(brushRange.endIndex)
        : maxIndex;

    const startIndex = clamp(rawStart, 0, maxIndex);
    const endIndex = clamp(rawEnd, startIndex, maxIndex);

    return {
      enabled: chartData.length > 1,
      startIndex,
      endIndex,
    };
  }, [brushRange, chartData]);

  const visibleData = useMemo(() => {
    if (chartData.length === 0) {
      return [];
    }

    const start = brushBounds.startIndex;
    const end = brushBounds.endIndex;
    return chartData.slice(start, end + 1);
  }, [brushBounds, chartData]);

  const visibleStats = useMemo(() => {
    if (visibleData.length === 0) {
      return { min: null, max: null, avg: null, latest: null, countVisible: 0 };
    }

    const values = visibleData.map((point) => point.value);
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;

    return {
      min: Math.min(...values),
      max: Math.max(...values),
      avg,
      latest: visibleData[visibleData.length - 1]?.value ?? null,
      countVisible: visibleData.length,
    };
  }, [visibleData]);

  const metricButtons: Array<{ key: TrendMetricKey; label: string }> = [
    { key: "pf", label: "Power Factor" },
    { key: "imbalance", label: "Current Imbalance" },
    { key: "loadKw", label: "Load (PT)" },
    { key: "harmonics", label: "Harmonics" },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="gap-3">
          <CardTitle className="text-base">Detailed Trend Viewer</CardTitle>
          <p className="text-xs text-slate-500">
            Analysis ID: {analysisId} | Parsed on: {result.parsedOn}
          </p>
          <div className="flex flex-wrap gap-2">
            {metricButtons.map((item) => {
              const active = selectedMetric === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={cn(
                    buttonVariants({
                      size: "sm",
                      variant: active ? "default" : "outline",
                    }),
                  )}
                  onClick={() => {
                    setSelectedMetric(item.key);
                    setBrushRange(null);
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-sm">
            {activeSeries.label} ({activeSeries.unit})
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            {selectedMetric === "harmonics" ? (
              <>
                <label htmlFor="harmonic-scope">Scope</label>
                <select
                  id="harmonic-scope"
                  className="h-8 rounded-md border border-slate-300 bg-white px-2"
                  value={harmonicScope}
                  onChange={(event) => {
                    const next = event.target.value as HarmonicScope;
                    if (next === "all" || next === "voltage" || next === "current") {
                      setHarmonicScope(next);
                      setBrushRange(null);
                    }
                  }}
                >
                  <option value="all">All channels</option>
                  <option value="voltage">Voltage only</option>
                  <option value="current">Current only</option>
                </select>

                <label htmlFor="harmonic-kind">Metric</label>
                <select
                  id="harmonic-kind"
                  className="h-8 rounded-md border border-slate-300 bg-white px-2"
                  value={resolvedHarmonicKind ?? ""}
                  disabled={harmonicCatalog.length === 0}
                  onChange={(event) => {
                    const next = event.target.value as HarmonicKind;
                    if (
                      next === "thd_rms" ||
                      next === "thd_fundamental" ||
                      next === "harmonic_r" ||
                      next === "harmonic_f"
                    ) {
                      setHarmonicKind(next);
                      setHarmonicOrder(null);
                      setBrushRange(null);
                    }
                  }}
                >
                  {harmonicCatalog.length === 0 ? (
                    <option value="">No harmonic metrics</option>
                  ) : (
                    harmonicCatalog.map((item) => (
                      <option key={item.kind} value={item.kind}>
                        {item.label}
                      </option>
                    ))
                  )}
                </select>

                {harmonicNeedsOrder ? (
                  <>
                    <label htmlFor="harmonic-order">Order</label>
                    <select
                      id="harmonic-order"
                      className="h-8 rounded-md border border-slate-300 bg-white px-2"
                      value={resolvedHarmonicOrder?.toString() ?? ""}
                      disabled={!selectedHarmonicItem || selectedHarmonicItem.orders.length === 0}
                      onChange={(event) => {
                        const next = Number(event.target.value);
                        if (Number.isFinite(next)) {
                          setHarmonicOrder(next);
                          setBrushRange(null);
                        }
                      }}
                    >
                      {(selectedHarmonicItem?.orders ?? []).map((order) => (
                        <option key={order} value={order}>
                          H{order}
                        </option>
                      ))}
                    </select>
                  </>
                ) : null}
              </>
            ) : null}

            <label htmlFor="detail-level">Display points</label>
            <select
              id="detail-level"
              className="h-8 rounded-md border border-slate-300 bg-white px-2"
              value={displayMaxPoints}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next) && next > 0) {
                  setDisplayMaxPoints(next);
                  setBrushRange(null);
                }
              }}
            >
              {DISPLAY_POINT_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option.toLocaleString()}
                </option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent>
          {!canRenderChart ? (
            <div className="flex h-[320px] items-center justify-center rounded-md border border-dashed border-slate-300 text-sm text-slate-500 md:h-[420px]">
              No data available for this metric in the selected analysis.
            </div>
          ) : (
            <div className="h-[420px] w-full md:h-[540px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ left: 8, right: 8, top: 16, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" />
                  <XAxis
                    dataKey="timestampMs"
                    type="number"
                    domain={xDomain}
                    tickFormatter={(value: number) =>
                      isFiniteNumber(value) ? new Date(value).toLocaleTimeString() : "--:--:--"
                    }
                    tick={{ fontSize: 12 }}
                    minTickGap={24}
                  />
                  <YAxis
                    tick={{ fontSize: 12 }}
                    width={80}
                    tickFormatter={(value: number) => fmt(value, valueDigits)}
                    label={{
                      value: activeSeries.unit,
                      angle: -90,
                      position: "insideLeft",
                      style: { fontSize: "12px", fill: "#334155" },
                    }}
                  />
                  <Tooltip
                    labelFormatter={(value) =>
                      isFiniteNumber(Number(value))
                        ? new Date(Number(value)).toLocaleString()
                        : "Invalid timestamp"
                    }
                    formatter={(value: number) => [
                      `${fmt(value, valueDigits)} ${activeSeries.unit}`,
                      activeSeries.label,
                    ]}
                  />
                  <Line
                    dataKey="value"
                    name={activeSeries.label}
                    type="monotone"
                    stroke={activeColor}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  {brushBounds.enabled ? (
                    <Brush
                      dataKey="timestampMs"
                      height={24}
                      startIndex={brushBounds.startIndex}
                      endIndex={brushBounds.endIndex}
                      tickFormatter={(value) =>
                        isFiniteNumber(Number(value))
                          ? new Date(Number(value)).toLocaleTimeString()
                          : "--:--:--"
                      }
                      onChange={(nextRange) => {
                        const maxIndex = Math.max(chartData.length - 1, 0);
                        const rawStart =
                          typeof nextRange.startIndex === "number" &&
                          Number.isFinite(nextRange.startIndex)
                            ? Math.floor(nextRange.startIndex)
                            : 0;
                        const rawEnd =
                          typeof nextRange.endIndex === "number" &&
                          Number.isFinite(nextRange.endIndex)
                            ? Math.floor(nextRange.endIndex)
                            : maxIndex;

                        const startIndex = clamp(rawStart, 0, maxIndex);
                        const endIndex = clamp(rawEnd, startIndex, maxIndex);
                        setBrushRange({ startIndex, endIndex });
                      }}
                    />
                  ) : null}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="mt-4 grid gap-2 text-xs text-slate-700 md:grid-cols-6">
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="font-medium text-slate-900">Min</p>
              <p>{fmt(visibleStats.min, valueDigits)} {activeSeries.unit}</p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="font-medium text-slate-900">Max</p>
              <p>{fmt(visibleStats.max, valueDigits)} {activeSeries.unit}</p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="font-medium text-slate-900">Average</p>
              <p>{fmt(visibleStats.avg, valueDigits)} {activeSeries.unit}</p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="font-medium text-slate-900">Latest</p>
              <p>{fmt(visibleStats.latest, valueDigits)} {activeSeries.unit}</p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="font-medium text-slate-900">Visible points</p>
              <p>{visibleStats.countVisible.toLocaleString()}</p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="font-medium text-slate-900">Raw/Display</p>
              <p>
                {activeSeries.stats.countRaw.toLocaleString()} /{" "}
                {activeSeries.stats.countDisplay.toLocaleString()}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
