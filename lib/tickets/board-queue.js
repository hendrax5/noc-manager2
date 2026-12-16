import { prisma } from "@/lib/prisma";
import { normalizeStatus } from "./status.js";
import { andWhere, excludePersonalFromLiveOps, getPersonalCategoryIds } from "./personalCategories.js";

// Shift names are schedule context only. Ticket intervals are never derived from planned shifts.
export async function listTeamQueues({ client = prisma, now = Date.now() } = {}) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const requestedWorkDate = new Date(`${today}T12:00:00.000Z`);
  const excluded = await getPersonalCategoryIds(client);
  const members = await client.user.findMany({
    where: { active: true },
    select: { id: true, name: true, email: true, department: { select: { name: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  if (!members.length) return { members: [], total: 0, overflow: false };
  const ids = members.map(member => member.id);
  const [rows, shifts] = await Promise.all([
    client.ticket.findMany({
      where: andWhere({
        assigneeId: { in: ids },
        OR: [{ status: { notIn: ["Resolved", "Closed"] } }, { ownership: { some: { endedAt: { gte: new Date(`${today}T00:00:00+07:00`) } } } }],
      }, excludePersonalFromLiveOps(excluded)),
      select: {
        id: true, trackingId: true, title: true, status: true, assigneeId: true, resolvedAt: true,
        jobCategory: { select: { name: true } }, services: { select: { customer: { select: { name: true } } }, take: 1 },
        customData: true,
        ownership: {
          where: { OR: [{ endedAt: null }, { endedAt: { gte: new Date(`${today}T00:00:00+07:00`) } }] },
          orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: 8,
          select: { assigneeId: true, startedAt: true, endedAt: true },
        },
      },
      orderBy: [{ id: "desc" }], take: 500,
    }),
    client.shiftSchedule.findMany({
      where: { userId: { in: ids }, date: requestedWorkDate },
      select: { userId: true, shiftTypeId: true, shiftType: { select: { name: true, startTime: true, endTime: true } } },
    }),
  ]);
  const ticketsByUser = new Map(ids.map(id => [id, []]));
  const seenTickets = new Set();
  const dayStart = new Date(`${today}T00:00:00+07:00`).getTime();
  for (const ticket of rows) {
    const active = !["Resolved", "Closed"].includes(normalizeStatus(ticket.status));
    const interval = (ticket.ownership || []).find(ownership => Number(ownership.assigneeId) === ticket.assigneeId && (active ? ownership.endedAt === null : ownership.endedAt !== null || ticket.resolvedAt != null));
    if (!interval || seenTickets.has(ticket.id)) continue;
    const startedAt = new Date(interval.startedAt).getTime();
    const endedAt = interval.endedAt ? new Date(interval.endedAt).getTime() : ticket.resolvedAt ? new Date(ticket.resolvedAt).getTime() : null;
    if ((active ? startedAt < dayStart || startedAt > now : !Number.isFinite(endedAt) || endedAt < dayStart) || !Number.isFinite(startedAt)) continue;
    if (!active && !Number.isFinite(endedAt)) continue;
    seenTickets.add(ticket.id);
    const customer = ticket.services?.[0]?.customer?.name || ticket.customData?.["Customer Name"] || "-";
    ticketsByUser.get(interval.assigneeId)?.push({
      id: ticket.id, trackingId: ticket.trackingId || "", title: ticket.title, status: normalizeStatus(ticket.status),
      category: ticket.jobCategory?.name || "", customer, startedAt,
      durationMs: active ? Math.max(0, now - startedAt) : null,
      active, endedAt: active ? null : endedAt,
    });
  }
  for (const tickets of ticketsByUser.values()) {
    tickets.sort((a, b) => Number(b.active) - Number(a.active) || b.startedAt - a.startedAt || Number(b.endedAt) - Number(a.endedAt));
  }
  return {
    members: members.map(member => {
      const schedule = shifts.find(row => row.userId === member.id);
      return { ...member, shift: schedule?.shiftType ? { date: today, ...schedule.shiftType } : null, shiftDayOff: schedule?.shiftTypeId === null, queues: ticketsByUser.get(member.id) };
    }),
    total: [...ticketsByUser.values()].reduce((count, tickets) => count + tickets.length, 0),
    overflow: rows.length === 500,
  };
}
