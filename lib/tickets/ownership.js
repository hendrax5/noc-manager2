import { isTerminalStatus, normalizeStatus } from "./status.js";

/** Record an interval in the transaction that changes assignee or terminal status. */
export async function trackTicketOwnership(tx, before, after) {
  if (!tx.ticketOwnership || after.purpose === "PersonalMonthlyReport") return;
  const oldAssigneeId = before?.assigneeId ?? null;
  const newAssigneeId = after.assigneeId ?? null;
  const previousWasActive = oldAssigneeId != null && !isTerminalStatus(before.status);
  const newActive = newAssigneeId != null && !isTerminalStatus(after.status);
  const status = normalizeStatus(after.status);
  const unchangedOwner = oldAssigneeId === newAssigneeId;
  if (!unchangedOwner || !before) {
    if (previousWasActive) {
      await tx.ticketOwnership.updateMany({ where: { ticketId: after.id, endedAt: null }, data: { endedAt: new Date() } });
    }
    if (newActive) {
      await tx.ticketOwnership.create({ data: { ticketId: after.id, assigneeId: newAssigneeId } });
    }
    return;
  }
  const wasResolved = isTerminalStatus(before.status);
  if (previousWasActive && !newActive) {
    await tx.ticketOwnership.updateMany({ where: { ticketId: after.id, endedAt: null }, data: { endedAt: new Date() } });
  } else if (!previousWasActive && newActive && wasResolved && ['Open', 'In Progress', 'Pending'].includes(status)) {
    await tx.ticketOwnership.create({ data: { ticketId: after.id, assigneeId: newAssigneeId } });
  }
}
