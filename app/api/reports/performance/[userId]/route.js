import {workflowFlags} from '@/lib/workflows/flags';
import { NextResponse } from "next/server";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { canViewUserPerformance } from "@/lib/reports/performanceAccess";
import { buildUserPerformance } from "@/lib/reports/performance";

export async function GET(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "reports:read" });
    if (!auth.ok) return auth.response;
    const session = auth.session;

    session.user.reportScopeEnforced = (await workflowFlags()).privacy_enforced;
    const resolvedParams = await params;
    const targetUserId = parseInt(resolvedParams.userId);
    if (isNaN(targetUserId)) {
      return NextResponse.json({ error: "Invalid user ID" }, { status: 400 });
    }

    if (!canViewUserPerformance(session.user, targetUserId)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const report = await buildUserPerformance({
      userId: targetUserId,
      start: searchParams.get("start"),
      end: searchParams.get("end"),
    });

    if (!report) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    return NextResponse.json(report);
  } catch (error) {
    console.error("[performance]", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
