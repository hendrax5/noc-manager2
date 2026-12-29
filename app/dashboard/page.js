import BodReminders from '@/components/BodReminders';
import RfsOverduePanel from '@/components/RfsOverduePanel';
import { workTypeWhere } from "@/lib/tickets/workClassification";
import { getServerSession } from "next-auth";
import { authOptions } from "../api/auth/[...nextauth]/route";
import { prisma } from "@/lib/prisma";
import { getAppConfig } from "@/lib/config";
import DashboardClient from "./DashboardClient";
import {
  andWhere,
  getPersonalCategoryIds,
  personalTicketGuard,
} from "@/lib/tickets/personalCategories";
import { buildDashboardOverview } from "@/lib/reports/dashboard";
import { liveBoardAccess } from "@/lib/tickets/board";

export default async function DashboardPage({ searchParams }) {
  const session = await getServerSession(authOptions);
  const resolvedParams = await searchParams;

  const config = await getAppConfig();
  const isAdminOrManager = session?.user?.role === 'Admin' || session?.user?.permissions?.includes('view_reports') || session?.user?.permissions?.includes('view_all_tickets') || session?.user?.permissions?.includes('view_live_ops');
  const isCS = session?.user?.department?.includes('CS') || session?.user?.department?.toLowerCase().includes('customer');
  const hasGlobalAccess = isAdminOrManager || isCS || session?.user?.permissions?.includes('view_all_tickets');
  const hasSkyViewAccess = session?.user?.role === 'Admin' || session?.user?.permissions?.includes('view_live_ops') || session?.user?.permissions?.includes('view_reports');

  const userDept = session?.user?.department || "General";
  const deptConfig = config.dashboardDeptConfig?.[userDept] || {};

  // Resolve widget visibility
  const activeWidgets = deptConfig.widgets || ["kpi", "category_monitor", "live_ops", "my_followups", "shifts", "charts"];
  const showKPIs = activeWidgets.includes("kpi");
  const showCategoryMonitor = activeWidgets.includes("category_monitor");
  const showLiveOps = activeWidgets.includes("live_ops");
  const showMyFollowups = activeWidgets.includes("my_followups");
  const showShifts = activeWidgets.includes("shifts");
  const showCharts = activeWidgets.includes("charts");
  const canMonitorTeam = liveBoardAccess(session?.user, config).canMonitor;

  // Resolve scope overrides
  const defaultScopeOverride = deptConfig.defaultScope || (hasGlobalAccess ? 'all' : 'me');
  const selectedScope = resolvedParams?.scope || defaultScopeOverride;

  const allowedScopes = ['me'];
  if (hasGlobalAccess || deptConfig.defaultScope === 'all') {
    allowedScopes.push('all');
  }
  if (hasGlobalAccess || deptConfig.defaultScope === 'dept' || session?.user?.departmentId) {
    allowedScopes.push('dept');
  }

  // Ensure selected scope is allowed, otherwise fallback
  const finalScope = allowedScopes.includes(selectedScope) ? selectedScope : defaultScopeOverride;

  // Scope Isolation (Tickets assigned to user or their department/global)
  let scope = {};
  if (finalScope === 'all') {
    scope = {};
  } else if (finalScope === 'dept') {
    scope = {
      OR: [
        { assigneeId: parseInt(session?.user?.id) },
        { departmentId: parseInt(session?.user?.departmentId) || -1 }
      ]
    };
  } else {
    scope = { assigneeId: parseInt(session?.user?.id) };
  }

  const workFilter = workTypeWhere(resolvedParams?.workType);
  const workType = workFilter.workType || "";
  scope = andWhere(scope, workFilter);

  const personalCategoryIds = await getPersonalCategoryIds(prisma);
  scope = andWhere(
    scope,
    personalTicketGuard({ user: session?.user, personalCategoryIds })
  );

  // Fetch My Upcoming Shifts (Next 7 days)
  const today = new Date();
  today.setHours(0,0,0,0);
  const nextWeek = new Date(today);
  nextWeek.setDate(today.getDate() + 7);
  const currentUserId = parseInt(session?.user?.id);

  const [overview, myOpenTickets, myShifts] = await Promise.all([
    buildDashboardOverview({
      scope,
      categoryNames: deptConfig.categories || null,
      includeSkyView: hasSkyViewAccess,
      skyTicketGuard: personalTicketGuard({ user: session?.user, personalCategoryIds }),
    }),
    prisma.ticket.findMany({
      where: andWhere(scope, deptConfig.categories?.length ? { jobCategory: { name: { in: deptConfig.categories } } } : {}, {
        assigneeId: currentUserId,
        status: { notIn: ['Resolved', 'Closed'] }
      }),
      include: {
        jobCategory: { select: { id: true, name: true } },
        services: {
          include: { customer: { select: { name: true } } },
          take: 1
        },
        notes: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { content: true, createdAt: true }
        }
      },
      orderBy: { updatedAt: 'desc' },
      take: 8
    }),
    prisma.shiftSchedule.findMany({
      where: {
        userId: currentUserId,
        date: { gte: today, lte: nextWeek }
      },
      include: { shiftType: true },
      orderBy: { date: 'asc' },
      take: 4
    }),
  ]);

  const {
    totals,
    ticketStats,
    avgTtrObj,
    resolvedDataCount,
    todayTicketsCount,
    todayResolved,
    todayResolvedCount,
    categoryMetrics,
    categoryStats,
    picWorkloads,
    activeCustomerIncidents,
    criticalSlaTickets,
  } = overview;
  const reportStats = [];

  const alertsSlot = (
    <>
      <BodReminders scope={scope}/>
      <RfsOverduePanel scope={scope}/>
    </>
  );

  return (
    <main className="container ui-static-ce99c5c81b" >
      <DashboardClient 
        alertsSlot={alertsSlot}
        session={session}
        hasGlobalAccess={hasGlobalAccess}
        hasSkyViewAccess={hasSkyViewAccess}
        finalScope={finalScope}
        workType={workType}
        allowedScopes={allowedScopes}
        canMonitorTeam={canMonitorTeam}
        
        // Workspace metrics
        totalNewTickets={totals.new}
        totalInProgressTickets={totals.inProgress}
        totalWaitingTickets={totals.pending}
        totalRepliedTickets={0}
        todayResolvedCount={todayResolvedCount}
        avgTtrObj={avgTtrObj}
        resolvedDataCount={resolvedDataCount}
        
        // Widgets config
        showKPIs={showKPIs}
        showCategoryMonitor={showCategoryMonitor}
        showLiveOps={showLiveOps}
        showMyFollowups={showMyFollowups}
        showShifts={showShifts}
        showCharts={showCharts}
        
        // Lists
        categoryMetrics={categoryMetrics}
        categoryStats={categoryStats}
        ticketStats={ticketStats}
        reportStats={reportStats}
        myOpenTickets={myOpenTickets}
        myShifts={myShifts}
        todayTicketsCount={todayTicketsCount}
        todayResolved={todayResolved}
        
        // Sky View data
        picWorkloads={picWorkloads}
        criticalSlaTickets={criticalSlaTickets}
        activeCustomerIncidents={activeCustomerIncidents}
      />
    </main>
  );
}
