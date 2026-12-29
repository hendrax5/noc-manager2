import { NextResponse } from "next/server";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { prisma } from "@/lib/prisma";

export async function GET(request) {
  try {
    const auth = await resolveApiActor(request, { scope: "assets:read" });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q");

    if (!q || q.length < 2) {
      return NextResponse.json([]);
    }

    const customers = await prisma.customer.findMany({
      where: {
        active: true,
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { contactEmail: { contains: q, mode: 'insensitive' } },
          { contactPhone: { contains: q, mode: 'insensitive' } }
        ]
      },
      take: 15,
      orderBy: { name: 'asc' }
    });

    // Map to a format easily parsed by our Select Component
    const results = customers.map(c => ({
      value: c.name,
      label: c.name
    }));

    return NextResponse.json(results);
  } catch (error) {
    console.error("CUSTOMER_SEARCH_ERROR:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
