import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { refreshFollowUpDeadline } from "@/lib/tickets/sla";
import { maybeEscalateOnBreach } from "@/lib/tickets/escalation";
import { notifyTicketEvent, collectTicketNotifyEmails } from "@/lib/notify";
import { dispatchIntegrationWebhook } from "@/lib/integration/webhooks";

export async function POST(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const resolvedParams = await params;
    const ticketId = parseInt(resolvedParams.id);

    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
    if (ticket?.purpose === "PersonalMonthlyReport") return NextResponse.json({error:"Arsip personal tidak memakai SLA."},{status:403});
    if (!ticket) return NextResponse.json({ error: "Not found" }, { status: 404 });

    if (!ticket.enableSla) {
      return NextResponse.json({ error: "SLA is disabled for this ticket." }, { status: 400 });
    }

    const nextDeadline = refreshFollowUpDeadline({
      priority: ticket.priority,
      slaTimerMins: ticket.slaTimerMins,
    });

    const updated = await prisma.ticket.update({
      where: { id: ticketId },
      data: {
        slaBreaches: { increment: 1 },
        nextSlaDeadline: nextDeadline,
        historyLogs: {
          create: {
            action: `Follow-up logged. SLA timer reset by ${ticket.slaTimerMins} mins.`,
            actorId: parseInt(session.user.id),
          },
        },
      },
    });

    const { emails } = await collectTicketNotifyEmails(prisma, ticketId);
    await notifyTicketEvent({
      prisma,
      event: "sla_breach",
      ticket: updated,
      emails,
      message: `SLA follow-up / breach on ${updated.trackingId}. Breaches: ${updated.slaBreaches}`,
    });

    await dispatchIntegrationWebhook("ticket.sla_breached", updated);

    await maybeEscalateOnBreach(prisma, updated, parseInt(session.user.id));

    await auth.audit(200, "sla follow-up logged", { ticketId });
    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
