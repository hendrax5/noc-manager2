import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";

export async function GET(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:read" });
    if (!auth.ok) return auth.response;
    const queues = await prisma.ticketQueue.findMany({
      where: { active: true },
      include: { department: { select: { id: true, name: true } } },
      orderBy: { name: "asc" },
    });
    return NextResponse.json(queues);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    if (session.user.role !== "Admin" && session.user.role !== "Manager") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const body = await req.json();
    const queue = await prisma.ticketQueue.create({
      data: {
        name: body.name,
        departmentId: body.departmentId ? parseInt(body.departmentId) : null,
        skillTags: Array.isArray(body.skillTags)
          ? JSON.stringify(body.skillTags)
          : body.skillTags || "[]",
        active: body.active !== false,
      },
    });
    return NextResponse.json(queue, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
