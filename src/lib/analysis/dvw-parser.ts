import MDBReader from "mdb-reader";
import { Buffer } from "buffer";

import {
  AnalysisResult,
  ChannelDescriptor,
  NormalizedMeasurement,
  ParseDiagnostics,
  ParseStage,
  REPORT_SCHEMA_VERSION,
  TariffProfile,
  analysisResultSchema,
  channelDescriptorSchema,
  normalizedMeasurementSchema,
  parseDiagnosticsSchema,
} from "@/lib/analysis/contracts";
import { computeKpis } from "@/lib/analysis/kpi";
import { round, safeNumber } from "@/lib/utils";

export type ParseProgressCallback = (payload: {
  stage: ParseStage;
  progressPct: number;
  detail?: string;
}) => void;

export type ParseDvwInput = {
  fileBuffer: ArrayBuffer;
  fileName: string;
  fileSizeBytes: number;
  parserPath: "client" | "server";
  tariffProfile: TariffProfile;
  fallbackReason?: string | null;
  onProgress?: ParseProgressCallback;
};

if (!(globalThis as { Buffer?: typeof Buffer }).Buffer) {
  (globalThis as { Buffer?: typeof Buffer }).Buffer = Buffer;
}

type ChannelDataRow = {
  SessionNumber: number;
  ChannelUnits: string | null;
  ChannelCode: number | null;
  ChannelModifier: number | null;
  ChannelType: number | null;
  ChannelInfo: string | null;
  TraceColor: number | null;
  StartTime: Date | string;
  OffsetTime: number;
  RecordDuration: number;
  SampleMultiplier: number;
  NumberOfSamples: number;
  SamplePoints: Uint8Array;
  SampleSize: number;
  ChannelNumber: number | null;
  ChannelName: string;
};

type SessionRow = {
  StartTime: Date | string | null;
  Duration: number | null;
  InstrumentID: string | null;
  InstrumentConfig: string | null;
  SessionInfo: string | null;
};

function progress(
  cb: ParseProgressCallback | undefined,
  stage: ParseStage,
  progressPct: number,
  detail?: string,
): void {
  cb?.({ stage, progressPct, detail });
}

function parseHeaderLines(text: string): {
  dbHex: string;
  sheetNames: Record<number, string>;
  sourceDatabaseName: string | null;
} {
  const lines = text.split(/\r?\n/);
  const sheetNames: Record<number, string> = {};
  let dbHex = "";
  let sourceDatabaseName: string | null = null;

  for (const line of lines) {
    const sheetMatch = line.match(/^SheetName(\d+)=(.*)$/);
    if (sheetMatch) {
      sheetNames[Number(sheetMatch[1])] = sheetMatch[2];
      continue;
    }

    if (line.startsWith("DBFileName=")) {
      sourceDatabaseName = line.slice("DBFileName=".length).split("\\").pop() ?? null;
      continue;
    }

    if (line.startsWith("DBFile==")) {
      dbHex = line.slice("DBFile==".length).trim();
      break;
    }
  }

  if (!dbHex) {
    throw new Error("No embedded DB payload found (DBFile==...).");
  }

  return {
    dbHex,
    sheetNames,
    sourceDatabaseName,
  };
}

function decodeHexToBytes(hex: string): Uint8Array {
  const cleanHex = hex.replace(/\s+/g, "");
  if (cleanHex.length % 2 !== 0) {
    throw new Error("Invalid DB hex payload length.");
  }

  return Uint8Array.from(Buffer.from(cleanHex, "hex"));
}

function parseChannelInfo(channelInfo: string | null): {
  aggType: number | null;
  sampleDurationSec: number | null;
} {
  if (!channelInfo) {
    return {
      aggType: null,
      sampleDurationSec: null,
    };
  }

  const aggMatch = channelInfo.match(/AggType=(\d+)/);
  const sampleDurationMatch = channelInfo.match(/SampleDuration=(\d+)/);

  return {
    aggType: aggMatch ? Number(aggMatch[1]) : null,
    sampleDurationSec: sampleDurationMatch ? Number(sampleDurationMatch[1]) : null,
  };
}

function normalizeMetric(rawName: string): string {
  if (/^PF[123T]?$/u.test(rawName)) return "power_factor";
  if (/\(DPF\)/u.test(rawName) || /^Cos\s/u.test(rawName)) return "displacement_power_factor";
  if (/^Tan\s/u.test(rawName)) return "tan_phi";
  if (/THDf/u.test(rawName)) return "thd_fundamental";
  if (/THDr/u.test(rawName)) return "thd_rms";
  if (/\brms\b/u.test(rawName)) return "rms";
  if (/\bunb\s*\(u2\)/u.test(rawName)) return "unbalance_u2";
  if (/\bunb/u.test(rawName)) return "unbalance";
  if (/\bHz\b/u.test(rawName)) return "frequency";
  if (/\bpk\+/u.test(rawName)) return "peak_positive";
  if (/\bpk-/u.test(rawName)) return "peak_negative";
  if (/\bCF\b/u.test(rawName)) return "crest_factor";
  if (/\bPst\b/u.test(rawName)) return "flicker_short";
  if (/\bPlt\b/u.test(rawName)) return "flicker_long";
  if (/\bFK\b/u.test(rawName)) return "transformer_k_factor";
  if (/\bFHL\b/u.test(rawName)) return "harmonic_loss_factor";
  if (/\bHf\b/u.test(rawName)) return "harmonic_f";
  if (/\bHr\b/u.test(rawName)) return "harmonic_r";

  if (/\(Wh\)/u.test(rawName)) {
    if (/^P/u.test(rawName) && /DC/u.test(rawName)) return "active_energy_dc";
    if (/^P/u.test(rawName)) return "active_energy";
    return "energy";
  }

  if (/\(W\)/u.test(rawName)) {
    if (/^P/u.test(rawName) && /DC/u.test(rawName)) return "active_power_dc";
    if (/^P/u.test(rawName)) return "active_power";
    return "power";
  }

  if (/\(VA\)/u.test(rawName)) return "apparent_power";
  if (/\(var\)/u.test(rawName)) {
    if (/^D/u.test(rawName)) return "distortion_power";
    return "reactive_power";
  }

  if (/\bDC\b/u.test(rawName)) return "dc";

  return rawName
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function normalizePhase(rawName: string): string | null {
  const directMatch = rawName.match(/^(V\d-(?:\d|N)|VN-G|A[123N]|P[123T]|Q[123T]|S[123T]|D[123T])/u);
  if (directMatch) {
    return directMatch[1];
  }

  const pfMatch = rawName.match(/^PF([123T])/u);
  if (pfMatch) {
    return pfMatch[1];
  }

  const cosMatch = rawName.match(/^Cos\s+f([123T])/u);
  if (cosMatch) {
    return cosMatch[1];
  }

  const tanMatch = rawName.match(/^Tan\s+f([123T])/u);
  if (tanMatch) {
    return tanMatch[1];
  }

  if (rawName.startsWith("Vf-N")) {
    return "Vf-N";
  }

  if (rawName.startsWith("Vf-f")) {
    return "Vf-f";
  }

  return null;
}

function normalizeHarmonicOrder(rawName: string): number | null {
  const harmonicMatch = rawName.match(/(?:\s|\))(\d{1,2})$/u);
  if (!harmonicMatch) {
    return null;
  }

  return Number(harmonicMatch[1]);
}

function decodeSampleValue(
  samplePoints: Uint8Array,
  sampleSize: number,
  sampleIndex: number,
  sampleMultiplier: number,
): number {
  const view = new DataView(
    samplePoints.buffer,
    samplePoints.byteOffset,
    samplePoints.byteLength,
  );

  const bytesPerSample = sampleSize;
  const offset = sampleIndex * bytesPerSample;

  if (offset + 4 > samplePoints.byteLength) {
    return Number.NaN;
  }

  const rawValue = view.getInt32(offset, true);
  return rawValue * sampleMultiplier;
}

function inferUnit(channelName: string, explicitUnit: string | null): string | null {
  if (explicitUnit) {
    return explicitUnit;
  }

  const unitMatch = channelName.match(/\(([^)]+)\)/u);
  if (unitMatch) {
    return unitMatch[1];
  }

  return null;
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function normalizeChannelData(
  channelRows: ChannelDataRow[],
  onProgress?: ParseProgressCallback,
): {
  channels: ChannelDescriptor[];
  measurements: NormalizedMeasurement[];
  warnings: string[];
} {
  const channels: ChannelDescriptor[] = [];
  const measurements: NormalizedMeasurement[] = [];
  const warnings: string[] = [];

  const channelCount = channelRows.length;

  channelRows.forEach((row, channelIndex) => {
    const baseProgress = 30;
    const channelProgress = 45;
    progress(
      onProgress,
      "Parsing channels",
      baseProgress + (channelIndex / Math.max(channelCount, 1)) * channelProgress,
      row.ChannelName,
    );

    const info = parseChannelInfo(row.ChannelInfo ?? null);
    const phase = normalizePhase(row.ChannelName);
    const harmonicOrder = normalizeHarmonicOrder(row.ChannelName);
    const metric = normalizeMetric(row.ChannelName);

    const startTime = toDate(row.StartTime);
    if (!startTime) {
      warnings.push(`Channel ${row.ChannelName} has invalid StartTime and was skipped.`);
      return;
    }

    const sampleCount = safeNumber(row.NumberOfSamples, 0);
    if (sampleCount <= 0) {
      warnings.push(`Channel ${row.ChannelName} has no samples.`);
      return;
    }

    const intervalMs =
      info.sampleDurationSec && info.sampleDurationSec > 0
        ? info.sampleDurationSec * 1000
        : sampleCount > 1 && row.RecordDuration > 0
          ? (row.RecordDuration * 1000) / (sampleCount - 1)
          : 300_000;

    const unit = inferUnit(row.ChannelName, row.ChannelUnits);
    const samplePoints = row.SamplePoints;

    channels.push(
      channelDescriptorSchema.parse({
        channelCode: row.ChannelCode,
        channelNumber: row.ChannelNumber,
        channelName: row.ChannelName,
        channelUnits: unit,
        metric,
        phase,
        harmonicOrder,
        aggType: info.aggType,
        sampleDurationSec: round(intervalMs / 1000, 4),
        sampleCount,
        startTimeIso: startTime.toISOString(),
      }),
    );

    for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
      const timestampMs = Math.round(startTime.getTime() + row.OffsetTime * 1000 + sampleIndex * intervalMs);
      const value = decodeSampleValue(samplePoints, row.SampleSize, sampleIndex, row.SampleMultiplier);

      if (!Number.isFinite(value)) {
        continue;
      }

      measurements.push(
        normalizedMeasurementSchema.parse({
          timestampIso: new Date(timestampMs).toISOString(),
          timestampMs,
          channelName: row.ChannelName,
          metric,
          phase,
          harmonicOrder,
          unit,
          value: round(value, 6),
          aggType: info.aggType,
        }),
      );
    }
  });

  progress(onProgress, "Parsing channels", 78, `Parsed ${channels.length} channels`);

  return {
    channels,
    measurements,
    warnings,
  };
}

function parseDataViewVersion(text: string): string | null {
  const match = text.match(/^DataViewVersion=(.+)$/m);
  return match ? match[1].trim() : null;
}

function getRows<T>(reader: MDBReader, tableName: string): T[] {
  try {
    const table = reader.getTable(tableName);
    return table.getData() as T[];
  } catch {
    return [];
  }
}

export async function parseDvwBuffer(input: ParseDvwInput): Promise<AnalysisResult> {
  const start = Date.now();
  progress(input.onProgress, "Extracting embedded database", 10, "Scanning DVW header");

  const text = Buffer.from(input.fileBuffer).toString("latin1");
  const header = parseHeaderLines(text);
  const mdbBytes = decodeHexToBytes(header.dbHex);
  progress(input.onProgress, "Extracting embedded database", 25, "Embedded database decoded");

  const reader = new MDBReader(Buffer.from(mdbBytes));
  const channelRows = getRows<ChannelDataRow>(reader, "ChannelData");
  const sessionRows = getRows<SessionRow>(reader, "Sessions");
  const tableNames = reader.getTableNames({
    normalTables: true,
    systemTables: false,
    linkedTables: false,
  });

  const normalized = normalizeChannelData(channelRows, input.onProgress);

  progress(input.onProgress, "Computing KPIs", 82, "Calculating KPI set");
  const kpiResult = computeKpis(normalized.measurements, input.tariffProfile);
  progress(input.onProgress, "Computing KPIs", 95, "KPI engine complete");

  const session = sessionRows[0] ?? null;
  const sessionStart = toDate(session?.StartTime ?? null);

  const diagnostics: ParseDiagnostics = parseDiagnosticsSchema.parse({
    parserPath: input.parserPath,
    fileName: input.fileName,
    fileSizeBytes: input.fileSizeBytes,
    fallbackReason: input.fallbackReason ?? null,
    warnings: [
      ...normalized.warnings,
      `DataViewVersion=${parseDataViewVersion(text) ?? "unknown"}`,
      `Tables=${tableNames.join(",")}`,
    ],
    parseDurationMs: Date.now() - start,
    mdbBytes: mdbBytes.byteLength,
  });

  const result = analysisResultSchema.parse({
    reportSchemaVersion: REPORT_SCHEMA_VERSION,
    parsedOn: input.parserPath,
    createdAtIso: new Date().toISOString(),
    session: {
      startTimeIso: sessionStart?.toISOString() ?? null,
      durationSeconds: session?.Duration ?? null,
      instrumentId: session?.InstrumentID ?? null,
      instrumentConfig: session?.InstrumentConfig ?? null,
      sourceDatabaseName: header.sourceDatabaseName,
    },
    diagnostics,
    channels: normalized.channels,
    measurements: normalized.measurements,
    kpi: kpiResult.kpi,
    alerts: kpiResult.alerts,
    tariffUsage: kpiResult.tariffUsage,
  });

  return result;
}
