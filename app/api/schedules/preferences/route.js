import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";

export async function GET(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "schedules:read" });
    if (!auth.ok) return auth.response;
    
    const prefs = await prisma.userSchedulePreference.findMany({
      include: { user: { select: { id: true, name: true, email: true, location: true } }, fixedShift: true }
    });
    return NextResponse.json(prefs);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "schedules:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    const hasPermission = session?.user?.permissions?.includes('manage_schedules') || session?.user?.role === 'Admin';
    if (!hasPermission) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const body = await req.json();
    const { userId, scheduleMode, fixedShiftId, fixedOffDays, scheduleFlag, scheduleEligible } = body;

    const userUpdate = {};
    if (scheduleFlag) {
      const allowed = ["Umum", "Kristen", "Kuliah"];
      if (!allowed.includes(scheduleFlag)) {
        return NextResponse.json({ error: "Invalid scheduleFlag" }, { status: 400 });
      }
      userUpdate.scheduleFlag = scheduleFlag;
    }
    if (typeof scheduleEligible === "boolean") {
      userUpdate.scheduleEligible = scheduleEligible;
    }
    if (Object.keys(userUpdate).length > 0) {
      await prisma.user.update({
        where: { id: parseInt(userId, 10) },
        data: userUpdate,
      });
    }
    
    const updated = await prisma.userSchedulePreference.upsert({
      where: { userId: parseInt(userId) },
      update: {
        scheduleMode,
        fixedShiftId: fixedShiftId ? parseInt(fixedShiftId) : null,
        fixedOffDays: JSON.stringify(fixedOffDays || [])
      },
      create: {
        userId: parseInt(userId),
        scheduleMode,
        fixedShiftId: fixedShiftId ? parseInt(fixedShiftId) : null,
        fixedOffDays: JSON.stringify(fixedOffDays || [])
      },
      include: { user: { select: { id: true, name: true, email: true, location: true, scheduleFlag: true, active: true, scheduleEligible: true } }, fixedShift: true }
    });
    
    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
