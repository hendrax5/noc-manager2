import { NextResponse } from "next/server";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { checkSolverHealth } from "@/lib/schedules/generatePola";

export async function GET(req) {
  const auth = await resolveApiActor(req, { scope: "schedules:read" });
  if (!auth.ok) return auth.response;
  const health = await checkSolverHealth();
  return NextResponse.json(health);
}
