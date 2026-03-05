"use client";

import { Loader2 } from "lucide-react";

import { ParseStage } from "@/lib/analysis/contracts";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

type LoadingOverlayProps = {
  active: boolean;
  stage: ParseStage;
  progressPct: number;
  elapsedMs: number;
  detail?: string;
  fallbackNotice?: string | null;
};

function formatElapsed(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function LoadingOverlay({
  active,
  stage,
  progressPct,
  elapsedMs,
  detail,
  fallbackNotice,
}: LoadingOverlayProps) {
  if (!active) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/65 p-6 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-900">
            <Loader2 className="h-5 w-5 animate-spin" />
            <h3 className="text-base font-semibold">Processing electrical report</h3>
          </div>
          <Badge variant="info">{formatElapsed(elapsedMs)}</Badge>
        </div>

        <p className="mb-2 text-sm font-medium text-slate-700">{stage}</p>
        <Progress value={progressPct} className="mb-2" />
        <p className="text-xs text-slate-500">{detail ?? "Working on your file..."}</p>

        {fallbackNotice ? (
          <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {fallbackNotice}
          </div>
        ) : null}
      </div>
    </div>
  );
}
