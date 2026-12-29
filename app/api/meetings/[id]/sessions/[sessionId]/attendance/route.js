import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";

export async function PATCH(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "meetings:write" });
    if (!auth.ok) return auth.response;

    const resolvedParams = await params;
    const body = await req.json();
    const { presentUserIds } = body; // Array of IDs

    const targetSession = await prisma.meetingSession.update({
      where: { id: parseInt(resolvedParams.sessionId) },
      data: {
        presentAttendees: {
          set: presentUserIds.map(id => ({ id: parseInt(id) }))
        }
      },
      include: { presentAttendees: true }
    });

    return NextResponse.json(targetSession);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
