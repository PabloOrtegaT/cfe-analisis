import { useMemo } from "react";

import { AnalysisResult } from "@/lib/analysis/contracts";
import { buildCompactTrendSet, summarizeTrend, TrendPoint } from "@/lib/analysis/trends";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function fmt(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return "--";
  }

  return value.toFixed(digits);
}

function buildPath(series: TrendPoint[], width: number, height: number): string {
  if (series.length === 0) {
    return "";
  }

  const min = Math.min(...series.map((point) => point.value));
  const max = Math.max(...series.map((point) => point.value));
  const range = max - min || 1;

  return series
    .map((point, index) => {
      const x = (index / Math.max(series.length - 1, 1)) * width;
      const y = height - ((point.value - min) / range) * height;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

function CompactSparkline({
  title,
  unit,
  color,
  series,
}: {
  title: string;
  unit: string;
  color: string;
  series: TrendPoint[];
}) {
  const width = 240;
  const height = 72;
  const path = useMemo(() => buildPath(series, width, height), [series]);
  const summary = useMemo(() => summarizeTrend(series), [series]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {series.length === 0 ? (
          <div className="flex h-[72px] items-center justify-center rounded-md border border-dashed border-slate-300 text-xs text-slate-500">
            No series data
          </div>
        ) : (
          <svg viewBox={`0 0 ${width} ${height}`} className="h-[72px] w-full rounded-md bg-slate-50">
            <polyline
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={path}
            />
          </svg>
        )}

        <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-600">
          <div>
            <p className="font-medium text-slate-900">Latest</p>
            <p>{fmt(summary.latest)} {unit}</p>
          </div>
          <div>
            <p className="font-medium text-slate-900">Min</p>
            <p>{fmt(summary.min)} {unit}</p>
          </div>
          <div>
            <p className="font-medium text-slate-900">Max</p>
            <p>{fmt(summary.max)} {unit}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function CompactTrendCharts({ result }: { result: AnalysisResult }) {
  const trends = useMemo(() => buildCompactTrendSet(result.measurements), [result.measurements]);

  return (
    <section className="grid gap-4 md:grid-cols-3">
      <CompactSparkline title="Power Factor Trend" unit="PF" color="#0f766e" series={trends.pf} />
      <CompactSparkline title="Current Imbalance Trend" unit="%" color="#c2410c" series={trends.imbalance} />
      <CompactSparkline title="Load Trend (PT)" unit="kW" color="#1d4ed8" series={trends.loadKw} />
    </section>
  );
}
