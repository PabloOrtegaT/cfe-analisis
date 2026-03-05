import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AnalysisResult } from "@/lib/analysis/contracts";

function fmt(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return "--";
  }

  return value.toFixed(digits);
}

export function KpiCards({ result }: { result: AnalysisResult }) {
  const { kpi } = result;

  const cards = [
    {
      title: "PF Compliance",
      value: `${fmt(kpi.pfCompliancePct)}%`,
      description: `Avg ${fmt(kpi.pfAvg, 3)} | Min ${fmt(kpi.pfMin, 3)}`,
    },
    {
      title: "Current Imbalance",
      value: `${fmt(kpi.currentImbalancePctMax)}%`,
      description: `Average ${fmt(kpi.currentImbalancePctAvg)}%`,
    },
    {
      title: "Voltage Unbalance",
      value: `${fmt(kpi.voltageUnbalancePctMax)}%`,
      description: `Average ${fmt(kpi.voltageUnbalancePctAvg)}%`,
    },
    {
      title: "Peak Demand",
      value: `${fmt(kpi.peakDemandKw, 3)} kW`,
      description: kpi.peakDemandTimestampIso
        ? new Date(kpi.peakDemandTimestampIso).toLocaleString()
        : "--",
    },
    {
      title: "Total Energy",
      value: `${fmt(kpi.totalEnergyKwh, 3)} kWh`,
      description: `Expensive share ${fmt(kpi.expensiveBandSharePct)}%`,
    },
  ];

  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
      {cards.map((card) => (
        <Card key={card.title}>
          <CardHeader>
            <CardTitle className="text-sm">{card.title}</CardTitle>
            <CardDescription>{card.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-slate-900">{card.value}</p>
          </CardContent>
        </Card>
      ))}

      <Card className="md:col-span-2 xl:col-span-5">
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm">Parsing diagnostics</CardTitle>
            <CardDescription>
              {result.diagnostics.fileName} ({(result.diagnostics.fileSizeBytes / 1_048_576).toFixed(2)} MB)
            </CardDescription>
          </div>
          <Badge variant={result.parsedOn === "client" ? "success" : "warning"}>
            Parsed on: {result.parsedOn}
          </Badge>
        </CardHeader>
      </Card>
    </section>
  );
}
