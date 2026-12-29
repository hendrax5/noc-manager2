import {isMonthlyArchive} from '@/lib/reports/monthlyArchive';
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";

export async function GET(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:read" });
    if (!auth.ok) return auth.response;
    const ticketId = parseInt((await params).id);
    if(await isMonthlyArchive(prisma,ticketId))return NextResponse.json({error:'Arsip personal dikelola melalui Laporan Saya.'},{status:403});
    const watchers = await prisma.ticketWatcher.findMany({
      where: { ticketId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    return NextResponse.json(watchers);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    const ticketId = parseInt((await params).id);
    if(await isMonthlyArchive(prisma,ticketId))return NextResponse.json({error:'Arsip personal dikelola melalui Laporan Saya.'},{status:403});
    const body = await req.json();
    const userId = body.userId ? parseInt(body.userId) : parseInt(session.user.id);

    const watcher = await prisma.ticketWatcher.upsert({
      where: { ticketId_userId: { ticketId, userId } },
      create: { ticketId, userId },
      update: {},
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    await auth.audit(201, "watcher added", { ticketId });
    return NextResponse.json(watcher, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    const ticketId = parseInt((await params).id);
    if(await isMonthlyArchive(prisma,ticketId))return NextResponse.json({error:'Arsip personal dikelola melalui Laporan Saya.'},{status:403});
    const { searchParams } = new URL(req.url);
    const userId = parseInt(searchParams.get("userId") || session.user.id);

    await prisma.ticketWatcher.deleteMany({ where: { ticketId, userId } });
    await auth.audit(200, "watcher removed", { ticketId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
