import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const queryClient = "__teamQueueFixture";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/prisma") {
      return { shortCircuit: true, url: `data:text/javascript,const db = globalThis.${queryClient};export { db as prisma };` };
    }
    if (specifier.startsWith("@/lib/")) return next(`../../${specifier.slice(6)}.js`, context);
    return next(specifier, context);
  },
});

const { listTeamQueues } = await import("./board-queue.js");
const { trackTicketOwnership } = await import("./ownership.js");

test("queue uses current ownership, excludes private and ended work, and keeps shift separate", async () => {
  const now = Date.parse("2026-12-16T03:00:00Z");
  const startedAt = new Date(now - 60000), endedAt = new Date(now - 10000);
  const ticket = (id, published = {}) => ({
    id, title: `Case ${id}`, trackingId: `HSK-${id}`, status: "In Progress", assigneeId: 1, purpose: "Work", jobCategoryId: 1,
    jobCategory: { name: "Network" }, ownership: [{ assigneeId: 1, startedAt, endedAt: null }], ...published,
  });
  const db = {
    jobCategory: { findMany: async () => [{ id: 1, name: "Network" }, { id: 2, name: "Daily Report" }] },
    user: { findMany: async () => [{ id: 1, name: "Andi" }, { id: 2, name: "Mala" }] },
    shiftSchedule: { findMany: async () => [{ userId: 1, shiftTypeId: 8, shiftType: { name: "Pagi", startTime: "07:00", endTime: "15:00" } }] },
    ticket: { findMany: async () => [
      ticket(1),
      ticket(2, { ownership: [] }),
      ticket(3, { ownership: [{ assigneeId: 2, startedAt, endedAt: null }] }),
      ticket(4, { ownership: [{ assigneeId: 1, startedAt: new Date(now - 120000), endedAt: null }, { assigneeId: 1, startedAt, endedAt: null }] }),
      ticket(5, { jobCategoryId: 2, jobCategory: { name: "Daily Report" } }),
      ticket(6, { status: "Resolved", resolvedAt: endedAt, ownership: [{ assigneeId: 1, startedAt, endedAt }] }),
    ] },
  };
  // Prisma mock applies AND, OR and NOT so we assert the real WHERE rather than POST filters.
  function matches(row, where) {
    return !where || Object.entries(where).every(([key, value]) => {
      if (["AND", "OR", "NOT"].includes(key)) {
        const clauses = Array.isArray(value) ? value : [value];
        return key === "OR" ? clauses.some(clause => matches(row, clause)) : key === "NOT" ? !clauses.some(clause => matches(row, clause)) : clauses.every(clause => matches(row, clause));
      }
      if (key === "ownership") return (row.ownership ?? []).some(interval => matches(interval, value.some));
      if (value == null || typeof value !== "object" || value instanceof Date) return row[key] === value;
      if ("not" in value) return row[key] !== value.not;
      if ("in" in value) return value.in.includes(row[key]);
      if ("notIn" in value) return !value.notIn.includes(row[key]);
      if ("gte" in value) return row[key] != null && row[key] >= value.gte;
      return true;
    });
  }
  db.ticket.findMany = async ({ where, select }) => {
    const rows = [ticket(1), ticket(2, { ownership: [] }), ticket(3, { ownership: [{ assigneeId: 2, startedAt, endedAt: null }] }),
      ticket(4, { ownership: [{ assigneeId: 1, startedAt: new Date(now - 120000), endedAt: null }, { assigneeId: 1, startedAt, endedAt: null }] }),
      ticket(5, { jobCategoryId: 2, jobCategory: { name: "Daily Report" } }),
      ticket(6, { status: "Resolved", resolvedAt: endedAt, ownership: [{ assigneeId: 1, startedAt, endedAt }] })];
    return structuredClone(rows.filter(row => matches(row, where)).map(row => ({ ...row, ownership: row.ownership.filter(interval => matches(interval, select.ownership.where)) })));
  };
  const result = await listTeamQueues({ client: db, now });
  assert.deepEqual(result.members.map(member => member.queues.map(ticket => ticket.id)), [[1, 4, 6], []], JSON.stringify(result.members));
  assert.equal(result.members[0].shift.name, "Pagi");
  assert.equal(result.total, 3);
});

test("ownership transitions start, stop and ignore unrelated edits and private reports", async () => {
  const calls = [];
  const tx = { ticketOwnership: {
    create: async ({ data }) => calls.push(["start", data.assigneeId]),
    updateMany: async () => calls.push(["end"]),
  } };
  const before = { id: 11, assigneeId: 1, status: "New", purpose: "Work" };
  const after = { ...before, assigneeId: 2 };
  await trackTicketOwnership(tx, null, before);
  await trackTicketOwnership(tx, before, { ...before, title: "edited" });
  await trackTicketOwnership(tx, before, after);
  await trackTicketOwnership(tx, after, { ...after, status: "Resolved" });
  await trackTicketOwnership(tx, after, { ...after, status: "Open" });
  await trackTicketOwnership(tx, after, { ...after, purpose: "PersonalMonthlyReport" });
  assert.deepEqual(calls, [["start", 1], ["end"], ["start", 2], ["end"]]);
});
