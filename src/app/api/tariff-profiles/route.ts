import { NextResponse } from "next/server";

import { tariffProfileSchema } from "@/lib/analysis/contracts";
import { listTariffProfiles, saveTariffProfile } from "@/lib/server/stores";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    profiles: listTariffProfiles(),
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const payload = await request.json();

  try {
    const profile = saveTariffProfile(
      tariffProfileSchema.parse({
        ...payload,
        createdAtIso: payload.createdAtIso ?? new Date().toISOString(),
      }),
    );

    return NextResponse.json(profile, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid tariff profile payload" },
      { status: 400 },
    );
  }
}
