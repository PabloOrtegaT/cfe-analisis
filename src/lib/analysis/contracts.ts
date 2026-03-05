import { z } from "zod";

export const REPORT_SCHEMA_VERSION = "1.0.0" as const;

export const parseStageSchema = z.enum([
  "Reading file",
  "Extracting embedded database",
  "Parsing channels",
  "Computing KPIs",
  "Rendering report",
]);

export type ParseStage = z.infer<typeof parseStageSchema>;

export const parseDiagnosticsSchema = z.object({
  parserPath: z.enum(["client", "server"]),
  fileName: z.string(),
  fileSizeBytes: z.number().nonnegative(),
  warnings: z.array(z.string()).default([]),
  fallbackReason: z.string().nullable().default(null),
  parseDurationMs: z.number().nonnegative(),
  mdbBytes: z.number().nonnegative(),
});

export type ParseDiagnostics = z.infer<typeof parseDiagnosticsSchema>;

export const channelDescriptorSchema = z.object({
  channelCode: z.number().nullable().default(null),
  channelNumber: z.number().nullable().default(null),
  channelName: z.string(),
  channelUnits: z.string().nullable().default(null),
  metric: z.string(),
  phase: z.string().nullable().default(null),
  harmonicOrder: z.number().int().nonnegative().nullable().default(null),
  aggType: z.number().int().nullable().default(null),
  sampleDurationSec: z.number().positive().nullable().default(null),
  sampleCount: z.number().int().nonnegative(),
  startTimeIso: z.string(),
});

export type ChannelDescriptor = z.infer<typeof channelDescriptorSchema>;

export const normalizedMeasurementSchema = z.object({
  timestampIso: z.string(),
  timestampMs: z.number(),
  channelName: z.string(),
  metric: z.string(),
  phase: z.string().nullable().default(null),
  harmonicOrder: z.number().int().nonnegative().nullable().default(null),
  unit: z.string().nullable().default(null),
  value: z.number(),
  aggType: z.number().int().nullable().default(null),
});

export type NormalizedMeasurement = z.infer<typeof normalizedMeasurementSchema>;

export const alertItemSchema = z.object({
  id: z.string(),
  severity: z.enum(["info", "warning", "critical"]),
  title: z.string(),
  description: z.string(),
  metric: z.string(),
  threshold: z.number().nullable().default(null),
  observed: z.number().nullable().default(null),
  timestampIso: z.string().nullable().default(null),
});

export type AlertItem = z.infer<typeof alertItemSchema>;

export const kpiSummarySchema = z.object({
  pfCompliancePct: z.number().nullable().default(null),
  pfMin: z.number().nullable().default(null),
  pfAvg: z.number().nullable().default(null),
  currentImbalancePctAvg: z.number().nullable().default(null),
  currentImbalancePctMax: z.number().nullable().default(null),
  voltageUnbalancePctAvg: z.number().nullable().default(null),
  voltageUnbalancePctMax: z.number().nullable().default(null),
  peakDemandKw: z.number().nullable().default(null),
  peakDemandTimestampIso: z.string().nullable().default(null),
  totalEnergyKwh: z.number().nullable().default(null),
  expensiveBandSharePct: z.number().nullable().default(null),
});

export type KpiSummary = z.infer<typeof kpiSummarySchema>;

export const tariffBandSchema = z.object({
  id: z.string(),
  name: z.string(),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  rate: z.number().nonnegative(),
  dayType: z.enum(["all", "weekday", "weekend"]).default("all"),
  isExpensive: z.boolean().default(false),
});

export type TariffBand = z.infer<typeof tariffBandSchema>;

export const tariffSeasonRuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  months: z.array(z.number().int().min(1).max(12)).min(1),
  bandIds: z.array(z.string()).min(1),
});

export const tariffProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  timezone: z.string(),
  bands: z.array(tariffBandSchema).min(1),
  seasonRules: z.array(tariffSeasonRuleSchema).default([]),
  createdAtIso: z.string(),
});

export type TariffProfile = z.infer<typeof tariffProfileSchema>;

export const tariffBandUsageSchema = z.object({
  bandId: z.string(),
  bandName: z.string(),
  kwh: z.number(),
  cost: z.number(),
  intervals: z.number().int().nonnegative(),
});

export type TariffBandUsage = z.infer<typeof tariffBandUsageSchema>;

export const analysisResultSchema = z.object({
  reportSchemaVersion: z.literal(REPORT_SCHEMA_VERSION),
  parsedOn: z.enum(["client", "server"]),
  createdAtIso: z.string(),
  session: z.object({
    startTimeIso: z.string().nullable().default(null),
    durationSeconds: z.number().nonnegative().nullable().default(null),
    instrumentId: z.string().nullable().default(null),
    instrumentConfig: z.string().nullable().default(null),
    sourceDatabaseName: z.string().nullable().default(null),
  }),
  diagnostics: parseDiagnosticsSchema,
  channels: z.array(channelDescriptorSchema),
  measurements: z.array(normalizedMeasurementSchema),
  kpi: kpiSummarySchema,
  alerts: z.array(alertItemSchema),
  tariffUsage: z.array(tariffBandUsageSchema),
});

export type AnalysisResult = z.infer<typeof analysisResultSchema>;

export const analysisJobStatusSchema = z.object({
  analysisId: z.string(),
  status: z.enum(["queued", "processing", "completed", "failed"]),
  stage: parseStageSchema,
  progressPct: z.number().min(0).max(100),
  reason: z.string().nullable().default(null),
});

export type AnalysisJobStatus = z.infer<typeof analysisJobStatusSchema>;

export const browserAnalysisJobSchema = z.object({
  analysisId: z.string(),
  createdAtIso: z.string(),
  updatedAtIso: z.string(),
  fileName: z.string(),
  fileSizeBytes: z.number().nonnegative(),
  status: z.enum(["processing", "completed", "failed"]),
  stage: parseStageSchema,
  progressPct: z.number().min(0).max(100),
  reason: z.string().nullable().default(null),
  parsedOn: z.enum(["client", "server"]).nullable().default(null),
  result: analysisResultSchema.nullable().default(null),
});

export type BrowserAnalysisJob = z.infer<typeof browserAnalysisJobSchema>;

export const parseStartPayloadSchema = z.object({
  fileName: z.string(),
  fileSizeBytes: z.number().nonnegative(),
  buffer: z.instanceof(ArrayBuffer),
  tariffProfile: tariffProfileSchema,
  timezone: z.string().optional(),
});

export type ParseStartPayload = z.infer<typeof parseStartPayloadSchema>;

export const parseProgressMessageSchema = z.object({
  type: z.literal("parse:progress"),
  stage: parseStageSchema,
  progressPct: z.number().min(0).max(100),
  detail: z.string().optional(),
});

export const parseSuccessMessageSchema = z.object({
  type: z.literal("parse:success"),
  result: analysisResultSchema,
});

export const parseErrorMessageSchema = z.object({
  type: z.literal("parse:error"),
  error: z.string(),
});

export const parseStartMessageSchema = z.object({
  type: z.literal("parse:start"),
  payload: parseStartPayloadSchema,
});

export type WorkerInboundMessage = z.infer<typeof parseStartMessageSchema>;
export type WorkerOutboundMessage =
  | z.infer<typeof parseProgressMessageSchema>
  | z.infer<typeof parseSuccessMessageSchema>
  | z.infer<typeof parseErrorMessageSchema>;
