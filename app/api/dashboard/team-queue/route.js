import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { listTeamQueues } from "@/lib/tickets/board-queue";
import { prisma } from "@/lib/prisma";
import { getAppConfig } from "@/lib/config";
import { liveBoardAccess } from "@/lib/tickets/board";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "Admin" && session.user.role !== "Manager") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    // Read current role/department so revoked access does not depend on the session token's old claims.
    const user = await prisma.user.findUnique({
      where: { id: Number(session.user.id) },
      select: { id: true, active: true, departmentId: true, role: { select: { name: true, permissions: true } }, department: { select: { name: true } } },
    });
    if (!user?.active) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const access = liveBoardAccess({ id: user.id, departmentId: user.departmentId, department: user.department?.name, role: user.role?.name, permissions: user.role?.permissions }, await getAppConfig());
    if (!access.canMonitor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const { members, total, overflow } = await listTeamQueues();
    return NextResponse.json({
      members,
      total,
      overflow,
      fetchedAt: new Date().toISOString(),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Team queue fetch failed:", error);
    return NextResponse.json({ error: "Gagal membaca antrean. Coba lagi." }, { status: 500, headers: { "Cache-Control": "private, no-store" } });
  }
}
