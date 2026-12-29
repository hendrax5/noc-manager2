import { NextResponse } from 'next/server';
import { resolveApiActor } from '@/lib/auth/requestAuth';
import { prisma } from '@/lib/prisma';

export async function GET(request) {
  try {
    const auth = await resolveApiActor(request, { scope: 'knowledge:read' });
    if (!auth.ok) return auth.response;

    const categories = await prisma.knowledgeCategory.findMany({
      include: {
        _count: {
          select: { articles: true }
        }
      },
      orderBy: { name: 'asc' }
    });

    return NextResponse.json(categories);
  } catch (error) {
    console.error('API Error:', error);
    return NextResponse.json({ error: 'Failed to fetch categories' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const auth = await resolveApiActor(request, { scope: 'knowledge:write' });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    if (session.user.role !== 'Admin' && !session.user.permissions?.includes('manage_knowledge')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const json = await request.json();
    const { name, description, icon } = json;

    const category = await prisma.knowledgeCategory.create({
      data: { name, description, icon }
    });

    return NextResponse.json(category);
  } catch (error) {
    if (error.code === 'P2002') {
      return NextResponse.json({ error: 'Category name already exists' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Failed to create category' }, { status: 500 });
  }
}
