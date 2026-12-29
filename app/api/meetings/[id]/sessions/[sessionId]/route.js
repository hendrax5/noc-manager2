import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";

export async function PATCH(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "meetings:write" });
    if (!auth.ok) return auth.response;
    const resolvedParams = await params;
    
    const body = await req.json();
    const { content, title, scheduledFor } = body;

    const dataObj = {};
    if (content !== undefined) dataObj.content = content;
    if (title !== undefined) dataObj.title = title;
    if (scheduledFor !== undefined) dataObj.scheduledFor = new Date(scheduledFor);

    const updated = await prisma.meetingSession.update({
      where: { id: parseInt(resolvedParams.sessionId) },
      data: dataObj,
      include: { author: true, presentAttendees: true, actionItems: { include: { assignee: true, department: true } } }
    });
    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
