import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { createResolveApiActor } from "./personalTokens";

/**
 * Shared request authenticator for operational internal API routes.
 * Checks NextAuth session first, then falls back to per-user PAT (`nocu_...`)
 * via `Authorization: Bearer` or `X-API-Key`.
 *
 * Sensitive admin/account routes must remain strictly session-only and must not
 * call this helper.
 */
export const resolveApiActor = createResolveApiActor({
  store: prisma,
  getSession: () => getServerSession(authOptions),
  respond: (body, status) => NextResponse.json(body, { status }),
});
