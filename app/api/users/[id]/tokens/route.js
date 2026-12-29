import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { handleAdminUserTokensGet } from "@/app/api/profile/tokens/shared";

const deps = {
  store: prisma,
  getSession: () => getServerSession(authOptions),
  respond: (body, status) => NextResponse.json(body, { status }),
};

export const GET = handleAdminUserTokensGet(deps);
