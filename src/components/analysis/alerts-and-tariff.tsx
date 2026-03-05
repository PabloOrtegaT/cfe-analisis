import { AlertItem, TariffBandUsage } from "@/lib/analysis/contracts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

function severityVariant(severity: AlertItem["severity"]): "info" | "warning" | "destructive" {
  if (severity === "critical") {
    return "destructive";
  }

  if (severity === "warning") {
    return "warning";
  }

  return "info";
}

export function AlertsPanel({ alerts }: { alerts: AlertItem[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Alerts and Findings</CardTitle>
      </CardHeader>
      <CardContent>
        {alerts.length === 0 ? (
          <p className="text-sm text-slate-500">No alerts generated for this run.</p>
        ) : (
          <div className="space-y-3">
            {alerts.map((alert) => (
              <div key={alert.id} className="rounded-md border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{alert.title}</p>
                  <Badge variant={severityVariant(alert.severity)}>{alert.severity}</Badge>
                </div>
                <p className="text-sm text-slate-600">{alert.description}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Metric: {alert.metric}
                  {alert.timestampIso ? ` | ${new Date(alert.timestampIso).toLocaleString()}` : ""}
                </p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function TariffUsageTable({ usage }: { usage: TariffBandUsage[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Consumption and Cost by Tariff Band</CardTitle>
      </CardHeader>
      <CardContent>
        {usage.length === 0 ? (
          <p className="text-sm text-slate-500">No tariff usage data available.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Band</th>
                  <th className="py-2 pr-3 font-medium">kWh</th>
                  <th className="py-2 pr-3 font-medium">Cost</th>
                  <th className="py-2 pr-3 font-medium">Intervals</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((row) => (
                  <tr key={row.bandId} className="border-b border-slate-100">
                    <td className="py-2 pr-3 text-slate-800">{row.bandName}</td>
                    <td className="py-2 pr-3 text-slate-700">{row.kwh.toFixed(3)}</td>
                    <td className="py-2 pr-3 text-slate-700">{row.cost.toFixed(2)}</td>
                    <td className="py-2 pr-3 text-slate-700">{row.intervals}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
