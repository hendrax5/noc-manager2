import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";

export async function PATCH(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const resolvedParams = await params;
    const commentId = parseInt(resolvedParams.commentId);
    
    const body = await req.json();
    const { text } = body;

    const comment = await prisma.comment.findUnique({ where: { id: commentId }, include:{ticket:{select:{purpose:true}}} });
    if (!comment) {
      return NextResponse.json({ error: "Comment Not Found" }, { status: 404 });
    }

    if (comment.ticketId !== Number(resolvedParams.id)) return NextResponse.json({error:'Not found'},{status:404});
    if (comment.ticket.purpose === 'PersonalMonthlyReport') return NextResponse.json({error:'Koreksi laporan melalui revisi Laporan Saya.'},{status:403});
    const isCS = session.user.department?.includes('CS') || session.user.department?.toLowerCase().includes('customer');
    const isAuthorized = session.user.role === 'Admin' || isCS || session.user.permissions?.includes('manage_tickets');
    const isAuthor = comment.authorId === parseInt(session.user.id);

    if (!isAuthor && !isAuthorized) {
      return NextResponse.json({ error: "Forbidden: You do not have permission to edit this reply." }, { status: 403 });
    }

    const updated = await prisma.comment.update({
      where: { id: commentId },
      data: { text }
    });

    await auth.audit(200, "comment updated", { ticketId: comment.ticketId });
    return NextResponse.json(updated);
  } catch(error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
