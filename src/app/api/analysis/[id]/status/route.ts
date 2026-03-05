import { NextResponse } from "next/server";

import { getAnalysisJobStatus } from "@/lib/server/stores";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await context.params;
  const status = getAnalysisJobStatus(id);

  if (!status) {
    return NextResponse.json({ error: "Analysis job not found" }, { status: 404 });
  }

  return NextResponse.json(status);
}
