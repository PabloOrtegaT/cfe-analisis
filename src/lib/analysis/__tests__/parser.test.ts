import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { REPORT_SCHEMA_VERSION } from "@/lib/analysis/contracts";
import { parseDvwBuffer } from "@/lib/analysis/dvw-parser";
import { createDefaultTariffProfile } from "@/lib/analysis/tariff";

describe("parseDvwBuffer", () => {
  it("parses the sample DVW file and returns normalized data", async () => {
    const filePath = resolve(
      process.cwd(),
      "PowerPad III (8336_125231PDH 2854_Registrando_TECMED3).dvw",
    );

    const file = readFileSync(filePath);

    const result = await parseDvwBuffer({
      fileBuffer: file.buffer.slice(
        file.byteOffset,
        file.byteOffset + file.byteLength,
      ) as ArrayBuffer,
      fileName: "sample.dvw",
      fileSizeBytes: file.byteLength,
      parserPath: "server",
      tariffProfile: createDefaultTariffProfile(),
      fallbackReason: "test",
    });

    expect(result.reportSchemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(result.parsedOn).toBe("server");
    expect(result.channels.length).toBeGreaterThan(100);
    expect(result.measurements.length).toBeGreaterThan(100_000);
    expect(result.session.durationSeconds).toBeGreaterThan(0);
    expect(result.kpi.peakDemandKw).not.toBeNull();
  }, 30_000);
});
