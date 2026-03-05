import { NextResponse } from "next/server";

import { createAnalysisJob } from "@/lib/server/stores";
import { runFallbackAnalysis } from "@/lib/server/fallback-runner";
import { tariffProfileSchema } from "@/lib/analysis/contracts";

export async function POST(request: Request): Promise<NextResponse> {
  const formData = await request.formData();
  const file = formData.get("file");

  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing file in multipart payload" },
      { status: 400 },
    );
  }

  const tariffProfileId = (formData.get("tariffProfileId") as string | null) ?? null;
  const tariffProfileRaw = (formData.get("tariffProfile") as string | null) ?? null;
  const requestedAnalysisId = (formData.get("analysisId") as string | null) ?? null;
  const timezone = (formData.get("timezone") as string | null) ?? null;
  const reason = (formData.get("reason") as string | null) ?? "Fallback requested by client";
  let tariffProfile: unknown = null;

  if (tariffProfileRaw) {
    try {
      tariffProfile = tariffProfileSchema.parse(JSON.parse(tariffProfileRaw));
    } catch {
      tariffProfile = null;
    }
  }

  const initial = createAnalysisJob(requestedAnalysisId);
  const fileBuffer = await file.arrayBuffer();

  void runFallbackAnalysis({
    analysisId: initial.analysisId,
    fileName: file.name,
    fileSizeBytes: file.size,
    fileBuffer,
    tariffProfile: tariffProfile ?? tariffProfileId,
    timezone,
    reason,
  });

  return NextResponse.json({
    analysisId: initial.analysisId,
    status: initial.status,
  });
}
