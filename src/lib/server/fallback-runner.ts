import { parseDvwBuffer } from "@/lib/analysis/dvw-parser";
import { TariffProfile, tariffProfileSchema } from "@/lib/analysis/contracts";
import { createDefaultTariffProfile } from "@/lib/analysis/tariff";
import { updateAnalysisJob } from "@/lib/server/stores";

export async function runFallbackAnalysis(params: {
  analysisId: string;
  fileName: string;
  fileSizeBytes: number;
  fileBuffer: ArrayBuffer;
  tariffProfile?: unknown;
  timezone?: string | null;
  reason?: string | null;
}): Promise<void> {
  const startedAt = Date.now();
  const parsedTariff = tariffProfileSchema.safeParse(params.tariffProfile);
  const tariffProfile: TariffProfile = parsedTariff.success
    ? parsedTariff.data
    : createDefaultTariffProfile();

  try {
    updateAnalysisJob(params.analysisId, {
      status: "processing",
      stage: "Extracting embedded database",
      progressPct: 10,
      reason: null,
    });

    const result = await parseDvwBuffer({
      fileBuffer: params.fileBuffer,
      fileName: params.fileName,
      fileSizeBytes: params.fileSizeBytes,
      parserPath: "server",
      fallbackReason: params.reason ?? "Server fallback requested",
      tariffProfile,
      onProgress: ({ stage, progressPct, detail }) => {
        updateAnalysisJob(params.analysisId, {
          status: "processing",
          stage,
          progressPct,
          reason: detail ?? null,
        });
      },
    });

    updateAnalysisJob(
      params.analysisId,
      {
        status: "completed",
        stage: "Rendering report",
        progressPct: 100,
        reason: null,
      },
      result,
    );

    console.info("[analysis:fallback] completed", {
      analysisId: params.analysisId,
      fileName: params.fileName,
      durationMs: Date.now() - startedAt,
      parserPath: result.parsedOn,
      measurements: result.measurements.length,
      channels: result.channels.length,
    });
  } catch (error) {
    console.error("[analysis:fallback] failed", {
      analysisId: params.analysisId,
      fileName: params.fileName,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : "Unknown server fallback error",
    });

    updateAnalysisJob(params.analysisId, {
      status: "failed",
      stage: "Rendering report",
      progressPct: 100,
      reason: error instanceof Error ? error.message : "Unknown server fallback error",
    });
  }
}
