import { NextResponse } from "next/server";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { buildServiceDeskMetrics } from "@/lib/reports/serviceDesk";

export async function GET(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "reports:read" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    if (session.user.role !== "Admin" && session.user.role !== "Manager") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    return NextResponse.json(await buildServiceDeskMetrics({ days: searchParams.get("days") }));
  } catch (error) {
    console.error("[service-desk]", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
