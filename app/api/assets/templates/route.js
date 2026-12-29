import { NextResponse } from 'next/server';
import { resolveApiActor } from '@/lib/auth/requestAuth';
import { prisma } from '@/lib/prisma';

export async function GET(request) {
  try {
    const auth = await resolveApiActor(request, { scope: 'assets:read' });
    if (!auth.ok) return auth.response;

    const templates = await prisma.serviceTemplate.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { services: true } } }
    });

    return NextResponse.json(templates);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const auth = await resolveApiActor(request, { scope: 'assets:write' });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    if (session.user.role !== 'Admin' && !session.user.permissions?.includes('manage_assets')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { name, fields } = await request.json();
    // fields: [{ name: 'BGP ASN', type: 'text' }, { name: 'Speed', type: 'number' }]
    
    const template = await prisma.serviceTemplate.create({
      data: { name, fields: fields || [] }
    });

    return NextResponse.json(template);
  } catch (error) {
    if (error.code === 'P2002') return NextResponse.json({ error: 'Template exists' }, { status: 400 });
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
