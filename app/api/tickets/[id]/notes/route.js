import {isMonthlyArchive} from '@/lib/reports/monthlyArchive';
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";

export async function GET(request, { params }) {
  const auth = await resolveApiActor(request, { scope: "tickets:read" });
  if (!auth.ok) return auth.response;
  const session = auth.session;

  const isCS = session.user.department?.includes('CS') || session.user.department?.toLowerCase().includes('customer');
  const canViewNotes = session.user.role === 'Admin' || isCS || session.user.permissions?.includes('view_internal_notes') || session.user.permissions?.includes('manage_tickets');
  if (!canViewNotes) return NextResponse.json({ error: "Forbidden: You do not have permission to view internal notes." }, { status: 403 });

  const { id } = await params;
  const ticketId = parseInt(id);
    if(await isMonthlyArchive(prisma,ticketId))return NextResponse.json({error:'Arsip personal dikelola melalui Laporan Saya.'},{status:403});

  const notes = await prisma.ticketNote.findMany({
    where: { ticketId },
    include: {
      author: { select: { id: true, name: true, email: true, avatarUrl: true } }
    },
    orderBy: { createdAt: "desc" }
  });

  return NextResponse.json(notes);
}

export async function POST(request, { params }) {
  const auth = await resolveApiActor(request, { scope: "tickets:write" });
  if (!auth.ok) return auth.response;
  const session = auth.session;

  const isCS = session.user.department?.includes('CS') || session.user.department?.toLowerCase().includes('customer');
  const canWriteNotes = session.user.role === 'Admin' || isCS || session.user.permissions?.includes('manage_ticket_notes') || session.user.permissions?.includes('manage_tickets');
  if (!canWriteNotes) return NextResponse.json({ error: "Forbidden: You do not have permission to write internal notes." }, { status: 403 });

  const { id } = await params;
  const ticketId = parseInt(id);
    if(await isMonthlyArchive(prisma,ticketId))return NextResponse.json({error:'Arsip personal dikelola melalui Laporan Saya.'},{status:403});
  const body = await request.json();

  const { content, noteType } = body;

  if (!content || !content.trim()) {
    return NextResponse.json({ error: "Content is required" }, { status: 400 });
  }

  const validTypes = ["internal", "follow_up", "escalation", "customer_update"];
  const finalType = validTypes.includes(noteType) ? noteType : "internal";

  const note = await prisma.ticketNote.create({
    data: {
      ticketId,
      authorId: parseInt(session.user.id),
      content: content.trim(),
      noteType: finalType
    },
    include: {
      author: { select: { id: true, name: true, email: true, avatarUrl: true } }
    }
  });

  await auth.audit(201, "note created", { ticketId });
  return NextResponse.json(note, { status: 201 });
}
