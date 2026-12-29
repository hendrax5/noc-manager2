import { workTypeWhere } from "@/lib/tickets/workClassification";
import { prisma } from "@/lib/prisma";
import { expandStatusesForQuery } from "@/lib/tickets/status";
import {
  andWhere,
  excludePersonalFromLiveOps,
  getPersonalCategoryIds,
} from "@/lib/tickets/personalCategories";

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Dashboard KPI, category monitor and (optionally) Sky View data.
 * @param {object} opts
 * @param {object} opts.scope           Prisma ticket where (visibility scope, already guarded)
 * @param {string[]|null} opts.categoryNames  restrict KPIs to these job category names
 * @param {boolean} opts.includeSkyView
 * @param {object} opts.skyTicketGuard  extra where for Sky View workload tickets
 */
export async function buildDashboardOverview({
  scope = {},
  categoryNames = null,
  includeSkyView = false,
  skyTicketGuard = {},
} = {}) {
  const hasCategoryFilter = Array.isArray(categoryNames) && categoryNames.length > 0;
  const categoryFilterClause = hasCategoryFilter ? { jobCategory: { name: { in: categoryNames } } } : {};
  const base = andWhere(scope, categoryFilterClause);
  const todayStart = startOfToday();

  const skyTicketWhere = andWhere(
    { status: { notIn: ['Resolved', 'Closed'] } },
    skyTicketGuard,
    base
  );

  // Run independent dashboard queries in parallel; groupBy replaces 3×N per-category count queries.
  const [
    totalNew,
    totalPending,
    totalOpen,
    totalInProgress,
    resolvedDataCount,
    resolvedData,
    todayTouchedCount,
    todayResolvedTouchedCount,
    todayResolvedCount,
    jobCategories,
    activeByCategory,
    todayByCategory,
    resolvedTodayByCategory,
    picWorkloadsRaw,
    activeCustomerIncidents,
    criticalSlaTickets,
  ] = await Promise.all([
    prisma.ticket.count({ where: { ...base, status: 'New' } }),
    prisma.ticket.count({ where: { ...base, status: { in: ['Pending', 'Waiting Reply'] } } }),
    prisma.ticket.count({ where: { ...base, status: { in: ['Open', 'Replied'] } } }),
    prisma.ticket.count({ where: { ...base, status: 'In Progress' } }),
    prisma.ticket.count({ where: { ...base, status: 'Resolved' } }),
    prisma.ticket.findMany({
      where: { ...base, status: 'Resolved' },
      select: { createdAt: true, updatedAt: true, resolvedAt: true },
      orderBy: { resolvedAt: 'desc' },
      take: 2000,
    }),
    prisma.ticket.count({ where: { ...base, updatedAt: { gte: todayStart } } }),
    prisma.ticket.count({ where: { ...base, updatedAt: { gte: todayStart }, status: 'Resolved' } }),
    prisma.ticket.count({ where: { ...base, status: 'Resolved', resolvedAt: { gte: todayStart } } }),
    prisma.jobCategory.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
    prisma.ticket.groupBy({
      by: ['jobCategoryId'],
      where: { ...scope, jobCategoryId: { not: null }, status: { notIn: ['Resolved', 'Closed'] } },
      _count: { _all: true },
    }),
    prisma.ticket.groupBy({
      by: ['jobCategoryId'],
      where: { ...scope, jobCategoryId: { not: null }, updatedAt: { gte: todayStart } },
      _count: { _all: true },
    }),
    prisma.ticket.groupBy({
      by: ['jobCategoryId'],
      where: { ...scope, jobCategoryId: { not: null }, status: 'Resolved', resolvedAt: { gte: todayStart } },
      _count: { _all: true },
    }),
    includeSkyView
      ? prisma.user.findMany({
          where: { role: { name: { in: ['Staff', 'Manager', 'Admin'] } } },
          select: {
            id: true,
            name: true,
            email: true,
            department: { select: { name: true } },
            tickets: {
              where: skyTicketWhere,
              select: {
                id: true,
                trackingId: true,
                title: true,
                priority: true,
                status: true,
                createdAt: true,
                jobCategory: { select: { name: true, score: true } },
              },
              orderBy: { createdAt: 'desc' },
            },
            _count: { select: { tickets: { where: skyTicketWhere } } },
          },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
    includeSkyView
      ? prisma.ticket.findMany({
          where: andWhere(base, skyTicketGuard, {
            status: { notIn: ['Resolved', 'Closed'] },
            priority: { in: ['High', 'Critical'] },
          }),
          include: { services: { include: { customer: { select: { name: true } } } } },
          orderBy: { createdAt: 'asc' },
        })
      : Promise.resolve([]),
    includeSkyView
      ? prisma.ticket.findMany({
          where: andWhere(base, skyTicketGuard, {
            status: { notIn: ['Resolved', 'Closed'] },
            enableSla: true,
            nextSlaDeadline: { not: null },
          }),
          include: {
            assignee: { select: { name: true } },
            department: { select: { name: true } },
            jobCategory: { select: { name: true } },
          },
          orderBy: { nextSlaDeadline: 'asc' },
          take: 10,
        })
      : Promise.resolve([]),
  ]);

  let totalTtrMs = 0;
  resolvedData.forEach(t => {
    const diff = new Date(t.resolvedAt || t.updatedAt).getTime() - new Date(t.createdAt).getTime();
    if (diff > 0) totalTtrMs += diff;
  });
  const avgTtrMins = resolvedData.length > 0 ? Math.round((totalTtrMs / resolvedData.length) / 60000) : 0;

  const toCountMap = rows => new Map((rows || []).map(row => [row.jobCategoryId, row._count?._all ?? row._count?.id ?? 0]));
  const activeMap = toCountMap(activeByCategory);
  const todayMap = toCountMap(todayByCategory);
  const resolvedTodayMap = toCountMap(resolvedTodayByCategory);

  const filteredCategories = hasCategoryFilter
    ? jobCategories.filter(cat => categoryNames.includes(cat.name))
    : jobCategories;

  const categoryMetrics = filteredCategories.map(cat => ({
    id: cat.id,
    name: cat.name,
    score: cat.score,
    active: activeMap.get(cat.id) || 0,
    today: todayMap.get(cat.id) || 0,
    resolvedToday: resolvedTodayMap.get(cat.id) || 0,
  }));

  const picWorkloads = [...picWorkloadsRaw].sort((a, b) => b._count.tickets - a._count.tickets);

  return {
    totals: {
      new: totalNew,
      open: totalOpen,
      inProgress: totalInProgress,
      pending: totalPending,
      resolvedToday: todayResolvedCount,
    },
    ticketStats: [
      { status: 'New', count: totalNew },
      { status: 'Open', count: totalOpen },
      { status: 'In Progress', count: totalInProgress },
      { status: 'Pending', count: totalPending },
      { status: 'Resolved', count: todayResolvedCount },
    ],
    avgTtrMins,
    avgTtrObj: { h: Math.floor(avgTtrMins / 60), m: avgTtrMins % 60 },
    resolvedDataCount,
    resolvedData: [],
    todayTicketsCount: todayTouchedCount,
    todayTickets: [],
    todayResolved: todayResolvedTouchedCount,
    todayResolvedCount,
    categoryMetrics,
    categoryStats: categoryMetrics
      .filter(c => c.active > 0)
      .map(c => ({ name: c.name, count: c.active })),
    picWorkloads,
    activeCustomerIncidents,
    criticalSlaTickets,
  };
}

/**
 * Live Operations Board tickets (personal-category tickets always excluded).
 * @param {object} opts
 * @param {'today'|'week'|'all'} [opts.date='today']  by updatedAt
 * @param {string} [opts.category]  job category name
 * @param {string} [opts.status]    comma list; default = everything except Closed
 * @param {string[]|null} [opts.allowedCategories]  restrict to these category names
 * @param {object} [opts.scope]     Prisma ticket where (visibility scope)
 */
export async function listLiveOpsTickets({
  date = 'today',
  category = '',
  workType = '',
  status = '',
  allowedCategories = null,
  scope = {},
} = {}) {
  const where = {};
  if (date === 'today') {
    where.updatedAt = { gte: startOfToday() };
  } else if (date === 'week') {
    const weekAgo = startOfToday();
    weekAgo.setDate(weekAgo.getDate() - 7);
    where.updatedAt = { gte: weekAgo };
  }

  if (allowedCategories && allowedCategories.length > 0) {
    if (category) {
      where.jobCategory = { name: { in: allowedCategories.includes(category) ? [category] : [] } };
    } else {
      where.jobCategory = { name: { in: allowedCategories } };
    }
  } else if (category) {
    where.jobCategory = { name: category };
  }

  where.status = status
    ? { in: expandStatusesForQuery(status.split(',')) }
    : { notIn: ['Closed'] };

  const personalCategoryIds = await getPersonalCategoryIds(prisma);

  return prisma.ticket.findMany({
    where: andWhere(where, scope, workTypeWhere(workType), excludePersonalFromLiveOps(personalCategoryIds)),
    include: {
      assignee: { select: { id: true, name: true, email: true } },
      department: { select: { id: true, name: true } },
      jobCategory: { select: { id: true, name: true } },
      services: {
        include: { customer: { select: { name: true } } },
        take: 1
      },
      notes: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: {
          author: { select: { name: true } }
        }
      }
    },
    orderBy: [
      { slaBreaches: 'desc' },
      { updatedAt: 'desc' }
    ],
    take: 100
  });
}

/** Open SLA tickets whose next deadline is within `withinMins` from now (or already past). */
export async function listSlaAlerts({ withinMins = 2 } = {}) {
  const cutoff = new Date(Date.now() + withinMins * 60000);
  const tickets = await prisma.ticket.findMany({
    where: {
      enableSla: true,
      status: { notIn: ['Resolved', 'Closed'] },
      nextSlaDeadline: { lte: cutoff }
    },
    select: {
      id: true,
      trackingId: true,
      title: true,
      nextSlaDeadline: true
    }
  });
  return {
    triggerAlarm: tickets.length > 0,
    count: tickets.length,
    tickets
  };
}
