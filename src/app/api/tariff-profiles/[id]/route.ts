import { NextResponse } from "next/server";

import { getTariffProfileById } from "@/lib/server/stores";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await context.params;
  const profile = getTariffProfileById(id);

  if (!profile) {
    return NextResponse.json({ error: "Tariff profile not found" }, { status: 404 });
  }

  return NextResponse.json(profile);
}
