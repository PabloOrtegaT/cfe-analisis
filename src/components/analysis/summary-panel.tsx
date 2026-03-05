import { AnalysisResult } from "@/lib/analysis/contracts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function SummaryPanel({ result }: { result: AnalysisResult }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Session Summary</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-2 text-sm text-slate-700 md:grid-cols-2">
          <div>
            <dt className="font-medium text-slate-900">Session start</dt>
            <dd>
              {result.session.startTimeIso
                ? new Date(result.session.startTimeIso).toLocaleString()
                : "--"}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Duration</dt>
            <dd>
              {result.session.durationSeconds !== null
                ? `${(result.session.durationSeconds / 3600).toFixed(2)} h`
                : "--"}
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Instrument</dt>
            <dd>{result.session.instrumentId ?? "--"}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Source database</dt>
            <dd>{result.session.sourceDatabaseName ?? "--"}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Channels parsed</dt>
            <dd>{result.channels.length}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Measurements normalized</dt>
            <dd>{result.measurements.length.toLocaleString()}</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Parse duration</dt>
            <dd>{(result.diagnostics.parseDurationMs / 1000).toFixed(2)}s</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Embedded DB size</dt>
            <dd>{(result.diagnostics.mdbBytes / 1_048_576).toFixed(2)} MB</dd>
          </div>
        </dl>

        {result.diagnostics.warnings.length > 0 ? (
          <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Diagnostics</p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
              {result.diagnostics.warnings.slice(0, 8).map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
