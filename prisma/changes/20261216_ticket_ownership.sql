-- Additive. Apply before deploying the handlers that write ownership rows.
CREATE TABLE "TicketOwnership" (
  id SERIAL PRIMARY KEY,
  "ticketId" INTEGER NOT NULL REFERENCES "Ticket"(id) ON DELETE CASCADE,
  "assigneeId" INTEGER REFERENCES "User"(id) ON DELETE SET NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3)
);
CREATE INDEX "TicketOwnership_assigneeId_endedAt_idx" ON "TicketOwnership"("assigneeId", "endedAt");
CREATE INDEX "TicketOwnership_ticketId_startedAt_idx" ON "TicketOwnership"("ticketId", "startedAt");
