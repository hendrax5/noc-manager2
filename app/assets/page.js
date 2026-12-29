import { getServerSession } from "next-auth";
import { authOptions } from "../api/auth/[...nextauth]/route";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import AssetClient from "./AssetClient";

export default async function AssetsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/login');

  const [customers, archivedCustomers, templates, services] = await Promise.all([
    prisma.customer.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { services: true } },
        mergedAliases: { select: { id: true, name: true, archivedAt: true } },
      },
    }),
    prisma.customer.findMany({
      where: { active: false },
      orderBy: { archivedAt: 'desc' },
      include: {
        mergedInto: { select: { id: true, name: true } },
      },
    }),
    prisma.serviceTemplate.findMany({ orderBy: { name: 'asc' } }),
    prisma.service.findMany({
      select: {
        id: true,
        cid: true,
        customerId: true,
        templateId: true,
        name: true,
        status: true,
        company: true,
        customData: true,
        monthlyCost: true,
        currency: true,
        contractEnd: true,
        plannedActiveAt: true,
        activatedAt: true,
        createdAt: true,
        updatedAt: true,
        identifiers: { select: { code: true, family: true } },
        customer: { select: { id: true, name: true, active: true } },
        template: { select: { id: true, name: true, active: true } },
        _count: { select: { tickets: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return (
    <AssetClient
      session={session}
      initialCustomers={customers}
      initialArchivedCustomers={archivedCustomers}
      initialTemplates={templates}
      initialServices={services}
    />
  );
}
