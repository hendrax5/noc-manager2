import { NextResponse } from 'next/server';
import { resolveApiActor } from '@/lib/auth/requestAuth';
import { prisma } from '@/lib/prisma';
import { buildOutageReport, parseOutageFilters } from '@/lib/reports/outageReport';

export async function GET(req) {
  const auth = await resolveApiActor(req, { scope: 'reports:read' });
  if (!auth.ok) return auth.response;
  const session = auth.session;
  if (!['Admin', 'Manager'].includes(session.user.role) && !session.user.permissions?.includes('view_reports')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const now = new Date();
  let filters;
  try {
    filters = parseOutageFilters(Object.fromEntries(new URL(req.url).searchParams), now);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  try {
    // Selection is based on the outage's start, not ticket creation/update timestamps.
    // Legacy JSON stores both WIB-local and ISO timestamps: filter dates using the shared parser.
    const tickets = await prisma.ticket.findMany({
      where: { workType: { not: 'Installation' }, customData: { path: ['hasDowntime'], equals: true } },
      select: {
        id: true, trackingId: true, title: true, description: true, status: true, customData: true,
        workType: true, symptomLabel: true, causeLabel: true,
        services: { select: { name: true, cid: true, customData: true, customer: { select: { id: true, name: true } } } },
        comments: { where: { isPublic: true }, orderBy: { createdAt: 'desc' }, take: 1, select: { text: true, isPublic: true } },
      },
    });
    return NextResponse.json(buildOutageReport(tickets, filters, now), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Error generating per-ticket outage report:', error);
    return NextResponse.json({ error: 'Gagal membuat laporan gangguan.' }, { status: 500 });
  }
}
