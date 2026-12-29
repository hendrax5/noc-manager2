import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '../../../../auth/[...nextauth]/route';
import { prisma } from '@/lib/prisma';
import { CidValidationError } from '@/lib/services/cid';
import { releaseCircuitIdentifier } from '@/lib/services/circuitRegistry';

const parseServiceId = (raw) => {
  const n = Number(raw);
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < 1) {
    throw new CidValidationError('ID layanan tidak valid.', 400);
  }
  return n;
};

export async function DELETE(request, { params }) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (session.user.role !== 'Admin' && !session.user.permissions?.includes('manage_assets')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const resolveParams = await params;
    const serviceId = parseServiceId(resolveParams.id);
    const url = new URL(request.url);
    let code = url.searchParams.get('code');
    if (code == null) {
      const body = await request.json().catch(() => ({}));
      code = body?.code;
    }

    const released = await prisma.$transaction(
      (tx) => releaseCircuitIdentifier(tx, {
        serviceId,
        code,
        actorId: Number(session.user.id),
        source: 'human',
      }),
      { timeout: 30000 },
    );

    return NextResponse.json({ success: true, ...released });
  } catch (error) {
    if (error instanceof CidValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('DELETE ServiceIdentifier Error:', error);
    return NextResponse.json({ error: 'Gagal melepas kode lama.' }, { status: 500 });
  }
}
