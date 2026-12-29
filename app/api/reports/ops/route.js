import { NextResponse } from "next/server";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { canViewOpsReport } from "@/lib/reports/opsAccess";
import { buildOpsReport } from "@/lib/reports/opsReport";

/**
 * GET /api/reports/ops?period=week|month|custom&anchor=YYYY-MM-DD&start=&end=
 */
export async function GET(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "reports:read" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    if (!canViewOpsReport(session.user)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const report = await buildOpsReport({
      period: searchParams.get("period"),
      anchor: searchParams.get("anchor"),
      start: searchParams.get("start"),
      end: searchParams.get("end"),
    });
    return NextResponse.json(report);
  } catch (error) {
    console.error("ops report", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
