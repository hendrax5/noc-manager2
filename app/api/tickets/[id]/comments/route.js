import {workflowFlags} from '@/lib/workflows/flags';
import {WorkflowError} from '@/lib/workflows/policy';
import {syncWorkflowAssignee} from '@/lib/workflows/ticketOwnership';
import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { normalizeStatus, isTerminalStatus } from "@/lib/tickets/status";
import { refreshFollowUpDeadline } from "@/lib/tickets/sla";
import { pickLeastBusyAssignee } from "@/lib/tickets/routing";
import { notifyTicketEvent, collectTicketNotifyEmails } from "@/lib/notify";
import { dispatchIntegrationWebhook } from "@/lib/integration/webhooks";
import { archiveAttachments } from "@/lib/integration/driveBackground";
import { replyPointsLog } from "@/lib/tickets/points";
import { trackTicketOwnership } from "@/lib/tickets/ownership";

export async function POST(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const resolvedParams = await params;
    const ticketId = parseInt(resolvedParams.id);
    const body = await req.json();
    const { text, attachmentUrl, attachmentName, replyCustomData, isPublic } = body;
    const userId = parseInt(session.user.id);

    const commentData = {
      text,
      ticketId,
      authorId: userId,
      isPublic: isPublic === false ? false : true,
    };

    if (attachmentUrl) {
      commentData.attachments = {
        create: {
          filename: attachmentName || "attached_file",
          url: attachmentUrl,
          uploadedBy: userId,
        },
      };
    }

    const enabled=(await workflowFlags()).work_phase_enabled;
    const {comment,ticket}=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id = ${ticketId} FOR UPDATE`;
    const purposeTicket = await tx.ticket.findUnique({where:{id:ticketId}});
    if(!purposeTicket)throw new WorkflowError('Tiket tidak ditemukan.',404);
    const phaseCount=await tx.ticketPhaseExecution.count({where:{ticketId}});
    if(phaseCount&&replyCustomData&&['Order Origin','Executing Vendor'].some(k=>Object.hasOwn(replyCustomData,k)&&(replyCustomData[k]||null)!==(purposeTicket.customData?.[k]||null)))throw new WorkflowError('Routing workflow tidak dapat diganti melalui reply.',409);
    if (purposeTicket?.purpose === 'PersonalMonthlyReport') throw new WorkflowError('Gunakan form Laporan Saya.',403);
    const comment = await tx.comment.create({ data: {...commentData,source:'human'}, include: { attachments: { select: { id: true } } } });

    const ticket = await tx.ticket.findUnique({
      where: { id: ticketId },
      select: {
        id: true,
        trackingId: true,
        title: true,
        assigneeId: true,
        status: true,
        departmentId: true,
        department: true,
        customData: true,
        enableSla: true,
        slaTimerMins: true,
        priority: true,
        firstRespondedAt: true,
      },
    });

    let newStatus = normalizeStatus(ticket.status);
    let transitionReason = commentData.isPublic
      ? "Public reply appended to thread"
      : "Internal reply appended to thread";
    let newAssigneeId = ticket.assigneeId;
    let resetJobCategory = false;

    if (!isTerminalStatus(ticket.status)) {
      if (body.actionType === "finish") {
        newStatus = "Finish";
        transitionReason = "Marked as Finish, awaiting CS validation";
      } else if (commentData.isPublic) {
        const isStaffReply =
          userId === ticket.assigneeId ||
          session.user.role === "Admin" ||
          session.user.role === "Manager" ||
          session.user.permissions?.includes("manage_tickets") ||
          session.user.permissions?.includes("change_ticket_status") ||
          session.user.permissions?.includes("view_all_tickets") ||
          session.user.department?.includes("CS") ||
          session.user.department?.toLowerCase().includes("customer");
        if (isStaffReply) {
          newStatus = "Pending";
          transitionReason = "Auto-shifted to Pending (awaiting user)";
        } else {
          newStatus = "Open";
          transitionReason = "Auto-shifted to Open (awaiting staff)";

          const prev = normalizeStatus(ticket.status);
          if (prev === "Pending" || prev === "Finish") {
            const bestAssignee = await pickLeastBusyAssignee(tx, {
              departmentId: ticket.departmentId,
            });
            if (bestAssignee && bestAssignee !== ticket.assigneeId) {
              newAssigneeId = bestAssignee;
              transitionReason = `Auto-shifted to Open & re-routed to Tech ID ${bestAssignee}`;
            }
          }
        }
      }
    } else if (normalizeStatus(ticket.status) === "Resolved") {
      newStatus = "Open";
      transitionReason = "Ticket reactivated from Resolved to Open";
      resetJobCategory = true;
    }

    let nextSlaDeadlineUpdate = undefined;
    let enableSlaUpdate = undefined;
    let slaMinsUpdate = undefined;
    let firstRespondedAtUpdate = undefined;

    if (!ticket.firstRespondedAt) {
      firstRespondedAtUpdate = new Date();
    }

    if (body.replyEnableSla !== undefined) {
      enableSlaUpdate = body.replyEnableSla;
      if (body.replyEnableSla && body.replySlaMins) {
        nextSlaDeadlineUpdate = refreshFollowUpDeadline({
          priority: ticket.priority,
          slaTimerMins: body.replySlaMins,
        });
        slaMinsUpdate = body.replySlaMins;
      } else if (!body.replyEnableSla) {
        nextSlaDeadlineUpdate = null;
      }
    } else if (ticket.enableSla && ticket.slaTimerMins) {
      nextSlaDeadlineUpdate = refreshFollowUpDeadline({
        priority: ticket.priority,
        slaTimerMins: ticket.slaTimerMins,
      });
    }

    let ticketUpdateData = {};
    if (
      newStatus !== normalizeStatus(ticket.status) ||
      newAssigneeId !== ticket.assigneeId ||
      resetJobCategory ||
      nextSlaDeadlineUpdate !== undefined ||
      enableSlaUpdate !== undefined ||
      firstRespondedAtUpdate
    ) {
      ticketUpdateData = {
        status: newStatus,
        assigneeId: newAssigneeId,
        ...(resetJobCategory && !phaseCount && { jobCategoryId: null }),
        ...(nextSlaDeadlineUpdate !== undefined && { nextSlaDeadline: nextSlaDeadlineUpdate }),
        ...(enableSlaUpdate !== undefined && { enableSla: enableSlaUpdate }),
        ...(slaMinsUpdate !== undefined && { slaTimerMins: slaMinsUpdate }),
        ...(firstRespondedAtUpdate && { firstRespondedAt: firstRespondedAtUpdate }),
      };
    }

    let mergedCustomData =
      typeof ticket.customData === "object" && ticket.customData !== null
        ? { ...ticket.customData }
        : {};
    let customDataChanged = false;

    if (normalizeStatus(ticket.status) === "Resolved" && newStatus !== "Resolved") {
      mergedCustomData.reopenedAt = new Date().toISOString();
      customDataChanged = true;
    }

    if (replyCustomData && Object.keys(replyCustomData).length > 0) {
      Object.assign(mergedCustomData, replyCustomData);
      customDataChanged = true;
    }

    if (customDataChanged) {
      ticketUpdateData.customData = mergedCustomData;
    }

    if (Object.keys(ticketUpdateData).length > 0) {
      const changedTicket = await tx.ticket.update({
        where: { id: ticketId },
        data: ticketUpdateData,
      });
      await trackTicketOwnership(tx, { ...changedTicket, ...ticket, purpose: purposeTicket.purpose }, { ...changedTicket, purpose: purposeTicket.purpose });
      if((enabled || phaseCount) && newAssigneeId!==ticket.assigneeId)await syncWorkflowAssignee(tx,changedTicket,userId);
      if (replyCustomData && Object.keys(replyCustomData).length > 0) {
        await tx.ticketHistory.create({
          data: {
            ticketId,
            action: `Parameters updated via reply [${Object.keys(replyCustomData).join(", ")}]`,
            actorId: userId,
          },
        });
      }
    }

    await tx.ticketHistory.createMany({
      data: [
        { ticketId, action: transitionReason, actorId: userId },
        { ticketId, ...replyPointsLog({ actorId: userId, isPublic: commentData.isPublic, commentId: comment.id }) },
      ],
    });

    return {comment,ticket};
    },{timeout:20000});
    if (comment.attachments?.length) {
      const attachmentIds = comment.attachments.map((attachment) => attachment.id);
      after(async () => { await archiveAttachments(attachmentIds); });
    }
    if (commentData.isPublic) {
      const { emails, ticket: full } = await collectTicketNotifyEmails(prisma, ticketId);
      await notifyTicketEvent({
        prisma,
        event: "commented",
        ticket: full || ticket,
        emails: emails.filter((e) => e !== session.user.email),
        message: `New reply on ${ticket.trackingId}: ${text?.slice(0, 200) || ""}`,
      });
      await dispatchIntegrationWebhook("ticket.commented", full || ticket, {
        comment: { id: comment.id, text: comment.text, isPublic: comment.isPublic },
      });
    }

    await auth.audit(201, "comment created", { ticketId });
    return NextResponse.json(comment, { status: 201 });
  } catch (error) {
    if(error instanceof WorkflowError)return NextResponse.json({error:error.message},{status:error.status});
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
