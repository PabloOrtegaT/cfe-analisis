/// <reference lib="webworker" />

import { parseDvwBuffer } from "@/lib/analysis/dvw-parser";
import {
  WorkerInboundMessage,
  parseStartMessageSchema,
} from "@/lib/analysis/contracts";

const ctx: DedicatedWorkerGlobalScope = self as DedicatedWorkerGlobalScope;

ctx.onmessage = async (event: MessageEvent<WorkerInboundMessage>) => {
  try {
    const message = parseStartMessageSchema.parse(event.data);

    if (message.type !== "parse:start") {
      return;
    }

    const payload = message.payload;

    ctx.postMessage({
      type: "parse:progress",
      stage: "Extracting embedded database",
      progressPct: 5,
      detail: "Worker initialized",
    });

    const result = await parseDvwBuffer({
      fileBuffer: payload.buffer,
      fileName: payload.fileName,
      fileSizeBytes: payload.fileSizeBytes,
      parserPath: "client",
      tariffProfile: payload.tariffProfile,
      fallbackReason: null,
      onProgress: ({ stage, progressPct, detail }) => {
        ctx.postMessage({
          type: "parse:progress",
          stage,
          progressPct,
          detail,
        });
      },
    });

    ctx.postMessage({
      type: "parse:success",
      result,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown worker error";
    ctx.postMessage({
      type: "parse:error",
      error: message,
    });
  }
};

export {};
