import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authOptions } from "../../../auth/[...nextauth]/route";
import { handleProfileTokenDelete } from "../shared";

const deps = {
  store: prisma,
  getSession: () => getServerSession(authOptions),
  respond: (body, status) => NextResponse.json(body, { status }),
};

export const DELETE = handleProfileTokenDelete(deps);
