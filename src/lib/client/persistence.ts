import { DBSchema, openDB } from "idb";

import {
  BrowserAnalysisJob,
  TariffProfile,
  browserAnalysisJobSchema,
  tariffProfileSchema,
} from "@/lib/analysis/contracts";
import { createDefaultTariffProfile } from "@/lib/analysis/tariff";

const DB_NAME = "cfe-processing-browser-db";
const DB_VERSION = 1;

type PersistedTariffProfile = TariffProfile & {
  updatedAtIso: string;
};

interface CfeBrowserDbSchema extends DBSchema {
  tariff_profiles: {
    key: string;
    value: PersistedTariffProfile;
    indexes: {
      "by-updated": string;
    };
  };
  analysis_jobs: {
    key: string;
    value: BrowserAnalysisJob;
    indexes: {
      "by-updated": string;
      "by-created": string;
    };
  };
}

let dbPromise: ReturnType<typeof openDB<CfeBrowserDbSchema>> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<CfeBrowserDbSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("tariff_profiles")) {
          const tariffStore = db.createObjectStore("tariff_profiles", {
            keyPath: "id",
          });
          tariffStore.createIndex("by-updated", "updatedAtIso");
        }

        if (!db.objectStoreNames.contains("analysis_jobs")) {
          const jobsStore = db.createObjectStore("analysis_jobs", {
            keyPath: "analysisId",
          });
          jobsStore.createIndex("by-updated", "updatedAtIso");
          jobsStore.createIndex("by-created", "createdAtIso");
        }
      },
    });
  }

  return dbPromise;
}

export async function upsertTariffProfile(profile: TariffProfile): Promise<TariffProfile> {
  const parsed = tariffProfileSchema.parse(profile);
  const db = await getDb();

  const record: PersistedTariffProfile = {
    ...parsed,
    updatedAtIso: new Date().toISOString(),
  };

  await db.put("tariff_profiles", record);
  return parsed;
}

export async function listTariffProfiles(): Promise<TariffProfile[]> {
  const db = await getDb();
  const all = await db.getAll("tariff_profiles");

  const parsed = all
    .map((item) => {
      const rest = { ...item } as PersistedTariffProfile;
      delete (rest as { updatedAtIso?: string }).updatedAtIso;
      return tariffProfileSchema.safeParse(rest);
    })
    .filter((entry): entry is { success: true; data: TariffProfile } => entry.success)
    .map((entry) => entry.data)
    .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

  return parsed;
}

export async function ensureDefaultTariffProfile(): Promise<TariffProfile[]> {
  const existing = await listTariffProfiles();
  if (existing.length > 0) {
    return existing;
  }

  const defaultProfile = createDefaultTariffProfile();
  await upsertTariffProfile(defaultProfile);
  return [defaultProfile];
}

export async function upsertAnalysisJob(job: BrowserAnalysisJob): Promise<BrowserAnalysisJob> {
  const parsed = browserAnalysisJobSchema.parse(job);
  const db = await getDb();
  await db.put("analysis_jobs", parsed);
  return parsed;
}

export async function patchAnalysisJob(
  analysisId: string,
  patch: Partial<BrowserAnalysisJob>,
): Promise<BrowserAnalysisJob | null> {
  const db = await getDb();
  const current = await db.get("analysis_jobs", analysisId);
  if (!current) {
    return null;
  }

  const next = browserAnalysisJobSchema.parse({
    ...current,
    ...patch,
    analysisId,
    updatedAtIso: patch.updatedAtIso ?? new Date().toISOString(),
  });

  await db.put("analysis_jobs", next);
  return next;
}

export async function getAnalysisJob(analysisId: string): Promise<BrowserAnalysisJob | null> {
  const db = await getDb();
  const job = await db.get("analysis_jobs", analysisId);
  if (!job) {
    return null;
  }

  const parsed = browserAnalysisJobSchema.safeParse(job);
  return parsed.success ? parsed.data : null;
}

export async function deleteAnalysisJob(analysisId: string): Promise<void> {
  const db = await getDb();
  await db.delete("analysis_jobs", analysisId);
}

export async function listAnalysisJobs(limit = 20): Promise<BrowserAnalysisJob[]> {
  const db = await getDb();
  const all = await db.getAll("analysis_jobs");

  return all
    .map((item) => browserAnalysisJobSchema.safeParse(item))
    .filter((entry): entry is { success: true; data: BrowserAnalysisJob } => entry.success)
    .map((entry) => entry.data)
    .sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso))
    .slice(0, limit);
}

export function createBrowserJobDraft(params: {
  analysisId?: string;
  fileName: string;
  fileSizeBytes: number;
  stage?: BrowserAnalysisJob["stage"];
}): BrowserAnalysisJob {
  const now = new Date().toISOString();

  return browserAnalysisJobSchema.parse({
    analysisId: params.analysisId ?? crypto.randomUUID(),
    createdAtIso: now,
    updatedAtIso: now,
    fileName: params.fileName,
    fileSizeBytes: params.fileSizeBytes,
    status: "processing",
    stage: params.stage ?? "Reading file",
    progressPct: 0,
    reason: null,
    parsedOn: null,
    result: null,
  });
}
