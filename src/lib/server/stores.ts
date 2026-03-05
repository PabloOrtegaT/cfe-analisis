import { randomUUID } from "crypto";

import {
  AnalysisJobStatus,
  AnalysisResult,
  TariffProfile,
  analysisJobStatusSchema,
  tariffProfileSchema,
} from "@/lib/analysis/contracts";
import { createDefaultTariffProfile, DEFAULT_TARIFF_PROFILE_ID } from "@/lib/analysis/tariff";

type AnalysisJob = {
  status: AnalysisJobStatus;
  result: AnalysisResult | null;
};

type InternalStore = {
  analysisJobs: Map<string, AnalysisJob>;
  tariffProfiles: Map<string, TariffProfile>;
};

const globalStore = globalThis as typeof globalThis & {
  __CFE_ANALYSIS_STORE__?: InternalStore;
};

if (!globalStore.__CFE_ANALYSIS_STORE__) {
  const defaultProfile = createDefaultTariffProfile();
  globalStore.__CFE_ANALYSIS_STORE__ = {
    analysisJobs: new Map(),
    tariffProfiles: new Map([[defaultProfile.id, defaultProfile]]),
  };
}

function getStore(): InternalStore {
  return globalStore.__CFE_ANALYSIS_STORE__ as InternalStore;
}

export function createAnalysisJob(requestedAnalysisId?: string | null): AnalysisJobStatus {
  const analysisId = requestedAnalysisId ?? randomUUID();
  const initial = analysisJobStatusSchema.parse({
    analysisId,
    status: "queued",
    stage: "Reading file",
    progressPct: 0,
    reason: null,
  });

  getStore().analysisJobs.set(analysisId, {
    status: initial,
    result: null,
  });

  return initial;
}

export function updateAnalysisJob(
  analysisId: string,
  patch: Partial<AnalysisJobStatus>,
  result: AnalysisResult | null = null,
): AnalysisJobStatus | null {
  const job = getStore().analysisJobs.get(analysisId);
  if (!job) {
    return null;
  }

  const nextStatus = analysisJobStatusSchema.parse({
    ...job.status,
    ...patch,
    analysisId,
  });

  job.status = nextStatus;
  if (result) {
    job.result = result;
  }

  return nextStatus;
}

export function getAnalysisJobStatus(analysisId: string): AnalysisJobStatus | null {
  return getStore().analysisJobs.get(analysisId)?.status ?? null;
}

export function getAnalysisResult(analysisId: string): AnalysisResult | null {
  return getStore().analysisJobs.get(analysisId)?.result ?? null;
}

export function saveTariffProfile(input: unknown): TariffProfile {
  const parsed = tariffProfileSchema.parse(input);
  getStore().tariffProfiles.set(parsed.id, parsed);
  return parsed;
}

export function listTariffProfiles(): TariffProfile[] {
  return [...getStore().tariffProfiles.values()];
}

export function getTariffProfile(profileId: string | null | undefined): TariffProfile {
  if (profileId) {
    const existing = getStore().tariffProfiles.get(profileId);
    if (existing) {
      return existing;
    }
  }

  return (
    getStore().tariffProfiles.get(DEFAULT_TARIFF_PROFILE_ID) ??
    createDefaultTariffProfile()
  );
}

export function getTariffProfileById(profileId: string): TariffProfile | null {
  return getStore().tariffProfiles.get(profileId) ?? null;
}
