import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '../auth/[...nextauth]/route';
import { prisma } from '@/lib/prisma';
import { resolveApiActor } from '@/lib/auth/requestAuth';

async function loadMasterUserById(rawId) {
  if (!rawId) return null;
  const id = Number(rawId);
  if (!Number.isSafeInteger(id)) return null;
  return prisma.user.findUnique({ where: { id }, include: { role: true } });
}

export async function getMasterUser() {
  const session = await getServerSession(authOptions);
  return loadMasterUserById(session?.user?.id);
}

export async function resolveMasterUser(req, options) {
  const auth = await resolveApiActor(req, options);
  if (!auth.ok) return auth;
  const user = await loadMasterUserById(auth.session?.user?.id);
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return { ...auth, user };
}
