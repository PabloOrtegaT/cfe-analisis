"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { DetailedTrendsView } from "@/components/analysis/detailed-trends-view";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AnalysisResult } from "@/lib/analysis/contracts";
import { getAnalysisJob } from "@/lib/client/persistence";
import { cn } from "@/lib/utils";

export default function AnalysisDetailedTrendsPage() {
  const params = useParams<{ analysisId: string }>();
  const analysisIdParam = params.analysisId;
  const analysisId = Array.isArray(analysisIdParam) ? analysisIdParam[0] : analysisIdParam;

  const [isLoading, setIsLoading] = useState(true);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!analysisId) {
        setResult(null);
        setFileName(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      const job = await getAnalysisJob(analysisId);
      if (cancelled) {
        return;
      }

      setResult(job?.result ?? null);
      setFileName(job?.fileName ?? null);
      setIsLoading(false);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [analysisId]);

  if (isLoading) {
    return (
      <main className="min-h-screen bg-slate-100 py-8">
        <div className="mx-auto w-full max-w-7xl p-6">
          <Card>
            <CardHeader>
              <CardTitle>Loading detailed trends</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-600">Reading analysis from browser storage...</p>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  }

  if (!result || !analysisId) {
    return (
      <main className="min-h-screen bg-slate-100 py-8">
        <div className="mx-auto w-full max-w-7xl p-6">
          <Card>
            <CardHeader>
              <CardTitle>Analysis not found in browser storage</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-slate-600">
                This analysis is not available in IndexedDB on this browser profile.
              </p>
              <Link className={cn(buttonVariants({ variant: "outline" }))} href="/">
                Back to Home
              </Link>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100 py-8">
      <div className="mx-auto w-full max-w-7xl space-y-4 p-6">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Detailed Trends</CardTitle>
              <p className="text-xs text-slate-500">
                {fileName ?? result.diagnostics.fileName} | {new Date(result.createdAtIso).toLocaleString()}
              </p>
            </div>
            <Link className={cn(buttonVariants({ variant: "outline" }))} href="/">
              Back to report
            </Link>
          </CardHeader>
        </Card>

        <DetailedTrendsView analysisId={analysisId} result={result} />
      </div>
    </main>
  );
}
