"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AnalysisResult,
  BrowserAnalysisJob,
  ParseStage,
  TariffProfile,
  WorkerOutboundMessage,
  parseErrorMessageSchema,
  parseProgressMessageSchema,
  parseSuccessMessageSchema,
} from "@/lib/analysis/contracts";
import { createDefaultTariffProfile } from "@/lib/analysis/tariff";
import {
  createBrowserJobDraft,
  deleteAnalysisJob,
  ensureDefaultTariffProfile,
  listAnalysisJobs,
  patchAnalysisJob,
  upsertAnalysisJob,
  upsertTariffProfile,
} from "@/lib/client/persistence";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoadingOverlay } from "@/components/analysis/loading-overlay";
import { KpiCards } from "@/components/analysis/kpi-cards";
import { AlertsPanel, TariffUsageTable } from "@/components/analysis/alerts-and-tariff";
import { SummaryPanel } from "@/components/analysis/summary-panel";
import { CompactTrendCharts } from "@/components/analysis/compact-trend-charts";

const CLIENT_SIZE_LIMIT_BYTES = 100 * 1024 * 1024;
const CLIENT_TIMEOUT_MS = 90_000;
const SELECTED_TARIFF_ID_KEY = "cfe:selected-tariff-id";

type FallbackStatusResponse = {
  analysisId: string;
  status: "queued" | "processing" | "completed" | "failed";
  stage: ParseStage;
  progressPct: number;
  reason: string | null;
};

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}

function measurementsToCsv(result: AnalysisResult): string {
  const headers = [
    "timestampIso",
    "timestampMs",
    "channelName",
    "metric",
    "phase",
    "harmonicOrder",
    "unit",
    "value",
    "aggType",
  ];

  const rows = result.measurements.map((row) =>
    [
      row.timestampIso,
      row.timestampMs,
      row.channelName,
      row.metric,
      row.phase ?? "",
      row.harmonicOrder ?? "",
      row.unit ?? "",
      row.value,
      row.aggType ?? "",
    ]
      .map((value) => `"${String(value).replace(/"/g, '""')}"`)
      .join(","),
  );

  return [headers.join(","), ...rows].join("\n");
}

function statusVariant(status: BrowserAnalysisJob["status"]): "info" | "warning" | "success" | "destructive" {
  if (status === "completed") {
    return "success";
  }

  if (status === "failed") {
    return "destructive";
  }

  return "info";
}

export function AnalysisWorkbench() {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [currentAnalysisId, setCurrentAnalysisId] = useState<string | null>(null);

  const [tariffProfiles, setTariffProfiles] = useState<TariffProfile[]>([]);
  const [selectedTariffId, setSelectedTariffId] = useState<string>(createDefaultTariffProfile().id);
  const [jobHistory, setJobHistory] = useState<BrowserAnalysisJob[]>([]);

  const [isProcessing, setIsProcessing] = useState(false);
  const [stage, setStage] = useState<ParseStage>("Reading file");
  const [progressPct, setProgressPct] = useState(0);
  const [detail, setDetail] = useState<string | undefined>();
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const workerRef = useRef<Worker | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshHistory = useCallback(async () => {
    const jobs = await listAnalysisJobs(12);
    setJobHistory(jobs);
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      if (!startedAt) {
        return;
      }

      setElapsedMs(Date.now() - startedAt);
    }, 100);

    return () => clearInterval(interval);
  }, [startedAt]);

  useEffect(() => {
    const loadProfilesAndHistory = async () => {
      const profiles = await ensureDefaultTariffProfile();
      setTariffProfiles(profiles);

      const persistedSelected = window.localStorage.getItem(SELECTED_TARIFF_ID_KEY);
      const effectiveSelected = profiles.find((profile) => profile.id === persistedSelected)
        ? persistedSelected
        : profiles[0]?.id ?? createDefaultTariffProfile().id;

      if (effectiveSelected) {
        setSelectedTariffId(effectiveSelected);
      }

      await refreshHistory();
    };

    void loadProfilesAndHistory();
  }, [refreshHistory]);

  useEffect(() => {
    window.localStorage.setItem(SELECTED_TARIFF_ID_KEY, selectedTariffId);
  }, [selectedTariffId]);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const selectedTariff = useMemo(() => {
    return tariffProfiles.find((profile) => profile.id === selectedTariffId) ?? createDefaultTariffProfile();
  }, [tariffProfiles, selectedTariffId]);

  const resetProcessState = () => {
    setIsProcessing(false);
    setStartedAt(null);
    setElapsedMs(0);
    setDetail(undefined);
    setProgressPct(0);
    setStage("Reading file");

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    workerRef.current?.terminate();
    workerRef.current = null;
  };

  const patchLocalJob = useCallback(
    async (analysisId: string, patch: Partial<BrowserAnalysisJob>) => {
      await patchAnalysisJob(analysisId, {
        ...patch,
        updatedAtIso: new Date().toISOString(),
      });
      await refreshHistory();
    },
    [refreshHistory],
  );

  const pollFallbackUntilDone = async (analysisId: string): Promise<AnalysisResult> => {
    while (true) {
      const statusResponse = await fetch(`/api/analysis/${analysisId}/status`, { cache: "no-store" });
      if (!statusResponse.ok) {
        throw new Error("Failed to poll fallback status");
      }

      const status = (await statusResponse.json()) as FallbackStatusResponse;
      setStage(status.stage);
      setProgressPct(status.progressPct);
      setDetail(status.reason ?? undefined);

      await patchLocalJob(analysisId, {
        status: status.status === "failed" ? "failed" : "processing",
        stage: status.stage,
        progressPct: status.progressPct,
        reason: status.reason,
      });

      if (status.status === "failed") {
        throw new Error(status.reason ?? "Server fallback failed");
      }

      if (status.status === "completed") {
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    const resultResponse = await fetch(`/api/analysis/${analysisId}/result`, { cache: "no-store" });
    if (!resultResponse.ok) {
      throw new Error("Fallback result not available");
    }

    return (await resultResponse.json()) as AnalysisResult;
  };

  const runServerFallback = async (
    sourceFile: File,
    reason: string,
    analysisId: string,
  ): Promise<AnalysisResult> => {
    setFallbackNotice(reason);

    const formData = new FormData();
    formData.append("analysisId", analysisId);
    formData.append("file", sourceFile);
    formData.append("tariffProfile", JSON.stringify(selectedTariff));
    formData.append("timezone", selectedTariff.timezone);
    formData.append("reason", reason);

    const response = await fetch("/api/analysis/fallback", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      throw new Error(payload.error ?? "Failed to start server fallback");
    }

    setStage("Extracting embedded database");
    setProgressPct(10);

    return pollFallbackUntilDone(analysisId);
  };

  const runClientParser = async (sourceFile: File, analysisId: string): Promise<AnalysisResult> => {
    setStage("Reading file");
    setProgressPct(2);
    setDetail("Reading local file bytes");

    const buffer = await sourceFile.arrayBuffer();
    setStage("Extracting embedded database");
    setProgressPct(5);

    return new Promise<AnalysisResult>((resolve, reject) => {
      const worker = new Worker(new URL("@/workers/dvw-parser.worker.ts", import.meta.url));
      workerRef.current = worker;
      let lastPersist = 0;

      timeoutRef.current = setTimeout(() => {
        worker.terminate();
        reject(new Error(`Client parser timed out after ${CLIENT_TIMEOUT_MS / 1000}s`));
      }, CLIENT_TIMEOUT_MS);

      worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
        const progressParsed = parseProgressMessageSchema.safeParse(event.data);
        if (progressParsed.success) {
          setStage(progressParsed.data.stage);
          setProgressPct(progressParsed.data.progressPct);
          setDetail(progressParsed.data.detail);

          const now = Date.now();
          if (now - lastPersist > 800 || progressParsed.data.progressPct >= 99) {
            lastPersist = now;
            void patchLocalJob(analysisId, {
              status: "processing",
              stage: progressParsed.data.stage,
              progressPct: progressParsed.data.progressPct,
              reason: progressParsed.data.detail ?? null,
            });
          }

          return;
        }

        const successParsed = parseSuccessMessageSchema.safeParse(event.data);
        if (successParsed.success) {
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }

          worker.terminate();
          workerRef.current = null;
          resolve(successParsed.data.result);
          return;
        }

        const errorParsed = parseErrorMessageSchema.safeParse(event.data);
        if (errorParsed.success) {
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }

          worker.terminate();
          workerRef.current = null;
          reject(new Error(errorParsed.data.error));
        }
      };

      worker.onerror = (event) => {
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }

        worker.terminate();
        workerRef.current = null;
        reject(new Error(event.message || "Worker crashed"));
      };

      worker.postMessage({
        type: "parse:start",
        payload: {
          fileName: sourceFile.name,
          fileSizeBytes: sourceFile.size,
          buffer,
          tariffProfile: selectedTariff,
          timezone: selectedTariff.timezone,
        },
      });
    });
  };

  const handleAnalyze = async () => {
    if (!file) {
      setError("Please choose a .dvw file first.");
      return;
    }

    setError(null);
    setResult(null);
    setCurrentAnalysisId(null);
    setFallbackNotice(null);
    setIsProcessing(true);
    setStartedAt(Date.now());

    const draft = createBrowserJobDraft({
      fileName: file.name,
      fileSizeBytes: file.size,
    });

    await upsertAnalysisJob(draft);
    await refreshHistory();

    try {
      let analysisResult: AnalysisResult;

      if (file.size > CLIENT_SIZE_LIMIT_BYTES) {
        analysisResult = await runServerFallback(
          file,
          "File is larger than 100 MB. Switching directly to server fallback.",
          draft.analysisId,
        );
      } else {
        try {
          analysisResult = await runClientParser(file, draft.analysisId);
        } catch (clientError) {
          const message =
            clientError instanceof Error ? clientError.message : "Unknown client parsing error";
          analysisResult = await runServerFallback(
            file,
            `Client parsing failed (${message}). Switching to server fallback.`,
            draft.analysisId,
          );
        }
      }

      setStage("Rendering report");
      setProgressPct(100);
      setDetail("Preparing UI");
      setResult(analysisResult);
      setCurrentAnalysisId(draft.analysisId);

      await patchLocalJob(draft.analysisId, {
        status: "completed",
        stage: "Rendering report",
        progressPct: 100,
        reason: null,
        parsedOn: analysisResult.parsedOn,
        result: analysisResult,
      });

      console.info("[analysis:client] completed", {
        parsedOn: analysisResult.parsedOn,
        fileName: file.name,
        fileSizeBytes: file.size,
        parseDurationMs: analysisResult.diagnostics.parseDurationMs,
        channels: analysisResult.channels.length,
        measurements: analysisResult.measurements.length,
      });
    } catch (analysisError) {
      console.error("[analysis:client] failed", analysisError);
      const message = analysisError instanceof Error ? analysisError.message : "Unable to process file";
      setError(message);

      await patchLocalJob(draft.analysisId, {
        status: "failed",
        stage: "Rendering report",
        progressPct: 100,
        reason: message,
      });
    } finally {
      setTimeout(() => {
        resetProcessState();
      }, 250);
    }
  };

  const handleLoadHistoryResult = (job: BrowserAnalysisJob) => {
    if (!job.result) {
      return;
    }

    setResult(job.result);
    setCurrentAnalysisId(job.analysisId);
    setError(null);
  };

  const handleDeleteHistoryJob = async (job: BrowserAnalysisJob) => {
    const shouldDelete = window.confirm(
      `Delete "${job.fileName}" from local history? This cannot be undone.`,
    );

    if (!shouldDelete) {
      return;
    }

    await deleteAnalysisJob(job.analysisId);
    await refreshHistory();

    if (currentAnalysisId === job.analysisId) {
      setCurrentAnalysisId(null);
      setResult(null);
    }
  };

  const handleSaveCurrentTariff = async () => {
    const profile = {
      ...selectedTariff,
      createdAtIso: selectedTariff.createdAtIso ?? new Date().toISOString(),
    };

    await upsertTariffProfile(profile);
    const profiles = await ensureDefaultTariffProfile();
    setTariffProfiles(profiles);
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-6">
      <LoadingOverlay
        active={isProcessing}
        stage={stage}
        progressPct={progressPct}
        elapsedMs={elapsedMs}
        detail={detail}
        fallbackNotice={fallbackNotice}
      />

      <Card>
        <CardHeader>
          <CardTitle>Client-First DVW Analysis</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <label htmlFor="file" className="mb-1 block text-sm font-medium text-slate-700">
                Upload `.dvw` file
              </label>
              <Input
                id="file"
                type="file"
                accept=".dvw"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                }}
              />
            </div>

            <div>
              <label htmlFor="tariff" className="mb-1 block text-sm font-medium text-slate-700">
                Tariff profile
              </label>
              <select
                id="tariff"
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900"
                value={selectedTariffId}
                onChange={(event) => setSelectedTariffId(event.target.value)}
              >
                {tariffProfiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={handleAnalyze} disabled={!file || isProcessing}>
              Analyze file
            </Button>
            <Button variant="outline" onClick={handleSaveCurrentTariff}>
              Save tariff profile locally
            </Button>
            <p className="text-xs text-slate-500">
              Client parser timeout: {CLIENT_TIMEOUT_MS / 1000}s | Max client file size: 100 MB
            </p>
          </div>

          {error ? (
            <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {result ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() =>
                downloadText(
                  `analysis-${result.createdAtIso}.json`,
                  JSON.stringify(result, null, 2),
                  "application/json",
                )
              }
            >
              Download JSON
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                downloadText(
                  `analysis-measurements-${result.createdAtIso}.csv`,
                  measurementsToCsv(result),
                  "text/csv",
                )
              }
            >
              Download CSV
            </Button>
            {currentAnalysisId ? (
              <Link
                className={buttonVariants({ variant: "outline" })}
                href={`/analysis/${currentAnalysisId}/trends`}
              >
                Open detailed trends
              </Link>
            ) : null}
          </div>

          <KpiCards result={result} />
          <CompactTrendCharts result={result} />

          <div className="grid gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <AlertsPanel alerts={result.alerts} />
            </div>
            <div>
              <TariffUsageTable usage={result.tariffUsage} />
            </div>
          </div>

          <SummaryPanel result={result} />
        </>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Local job history (IndexedDB)</CardTitle>
        </CardHeader>
        <CardContent>
          {jobHistory.length === 0 ? (
            <p className="text-sm text-slate-500">No persisted jobs yet.</p>
          ) : (
            <div className="space-y-2">
              {jobHistory.map((job) => (
                <div
                  key={job.analysisId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <div className="min-w-[220px] flex-1">
                    <p className="text-sm font-medium text-slate-900">{job.fileName}</p>
                    <p className="text-xs text-slate-500">
                      {new Date(job.updatedAtIso).toLocaleString()} | {(job.fileSizeBytes / 1_048_576).toFixed(2)} MB
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={statusVariant(job.status)}>{job.status}</Badge>
                    <span className="text-xs text-slate-500">{job.parsedOn ?? "pending"}</span>
                    {job.result ? (
                      <>
                        <Button size="sm" variant="outline" onClick={() => handleLoadHistoryResult(job)}>
                          Open report
                        </Button>
                        <Link
                          className={buttonVariants({ size: "sm", variant: "outline" })}
                          href={`/analysis/${job.analysisId}/trends`}
                        >
                          Open trends
                        </Link>
                      </>
                    ) : null}
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        void handleDeleteHistoryJob(job);
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
