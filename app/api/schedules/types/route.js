import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";

export async function GET(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "schedules:read" });
    if (!auth.ok) return auth.response;
    
    const types = await prisma.shiftType.findMany({ orderBy: { startTime: 'asc' } });
    return NextResponse.json(types);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "schedules:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    const hasPermission = session?.user?.permissions?.includes('manage_schedules') || session?.user?.role === 'Admin';
    if (!hasPermission) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { name, startTime, endTime } = await req.json();
    const st = await prisma.shiftType.create({ data: { name, startTime, endTime } });
    return NextResponse.json(st, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
