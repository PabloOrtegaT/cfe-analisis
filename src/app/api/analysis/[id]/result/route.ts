import { NextResponse } from "next/server";

import { getAnalysisResult } from "@/lib/server/stores";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await context.params;
  const result = getAnalysisResult(id);

  if (!result) {
    return NextResponse.json({ error: "Analysis result not available" }, { status: 404 });
  }

  return NextResponse.json(result);
}
