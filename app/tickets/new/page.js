import TicketForm from "./TicketForm";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "next-auth";
import { authOptions } from "../../api/auth/[...nextauth]/route";
import { redirect } from "next/navigation";

import { getAppConfig } from "@/lib/config";

export default async function NewTicketPage({ searchParams }) {
  const query = await searchParams;
  const defaultWorkType = ["Trouble", "Installation", "ServiceWork"].includes(query?.workType) ? query.workType : "Unclassified";
  const session = await getServerSession(authOptions);
  if (!session) redirect('/login');

  const isCS = session.user.department?.includes('CS') || session.user.department?.toLowerCase().includes('customer');
  const canCreate = session.user.role === 'Admin' || isCS || session.user.permissions?.includes('create_tickets') || session.user.permissions?.includes('manage_tickets');
  if (!canCreate) redirect('/tickets');

  const needsInstallWorkType = defaultWorkType === 'ServiceWork' && query?.operation === 'Installation';
  const [departments, categories, users, customFields, services, serviceTemplates, config, initialServiceWorkType] = await Promise.all([
    prisma.department.findMany({ orderBy: { name: 'asc' } }),
    prisma.jobCategory.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    prisma.user.findMany({ where: { active: true }, select: { id: true, name: true, email: true, departmentId: true }, orderBy: { name: 'asc' } }),
    // Evaluate the dynamic components globally set by operations logic
    prisma.customField.findMany({ where: { active: true }, orderBy: { id: 'asc' } }),
    prisma.service.findMany({ include: { identifiers: { select: { code: true, family: true } }, customer: true }, orderBy: { name: 'asc' } }),
    prisma.serviceTemplate.findMany({ orderBy: { name: 'asc' } }),
    getAppConfig(),
    needsInstallWorkType
      ? prisma.serviceWorkType.findFirst({ where: { active: true, operation: 'Installation' }, orderBy: { sortOrder: 'asc' } })
      : Promise.resolve(null),
  ]);
  const companies = config.companyNames ? config.companyNames.split(',').map(s => s.trim()) : ["ION", "SDC", "Sistercompany"];
  const deptAutoRouteMap = config.deptAutoRouteMap || {};
  
  const creatorDeptId = session.user.departmentId;
  const targetRouteDeptId = creatorDeptId && deptAutoRouteMap[creatorDeptId] ? parseInt(deptAutoRouteMap[creatorDeptId]) : null;
  const defaultTargetDeptId = targetRouteDeptId || departments[0]?.id;
  const initialService = services.find(service => String(service.id) === query?.serviceId);
  const canManageAssets = session.user.role === 'Admin' || session.user.permissions?.includes('manage_assets') || false;

  return (
    <main className="container">
      <header className="page-header">
        <h1>Submit New Ticket</h1>
        <p>Create a trackable operational ticket for your related sub-department.</p>
      </header>
      
      <TicketForm defaultWorkType={defaultWorkType} initialServiceId={initialService?.id || null} initialServiceWorkType={initialServiceWorkType} departments={departments} categories={categories} users={users} customFields={customFields} services={services} serviceTemplates={serviceTemplates} companies={companies} defaultTargetDeptId={defaultTargetDeptId} canManageAssets={canManageAssets} />
    </main>
  );
}
