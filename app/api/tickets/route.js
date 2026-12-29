import {CidValidationError} from '@/lib/services/cid';
import {getAppConfig} from '@/lib/config';
import {automaticWorkMetadata} from '@/lib/tickets/workMetadata';
import {prepareInstallationTicket} from '@/lib/tickets/installation';
import {syncBodWindow} from '@/lib/tickets/bod';
import { workflowFlags } from '@/lib/workflows/flags';
import { resolveWorkflow, workflowContext, WorkflowError } from '@/lib/workflows/policy';
import { initializeTicketWorkflow } from '@/lib/workflows/ticketWorkflow';
import { prepareServiceWork, ServiceWorkError } from '@/lib/tickets/serviceWork';
import { NextResponse, after } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import { buildSlaDeadlines } from "@/lib/tickets/sla";
import { pickLeastBusyAssignee } from "@/lib/tickets/routing";
import { notifyTicketEvent } from "@/lib/notify";
import { TICKET_TYPES, TICKET_PRIORITIES, assertValidStatus } from "@/lib/tickets/status";
import { normalizeDowntimeCustomData } from "@/lib/tickets/downtime";
import { prepareTicketClassification, TicketClassificationError, workTypeWhere } from "@/lib/tickets/workClassification";
import { getPersonalCategoryIds, personalTicketGuard, andWhere } from "@/lib/tickets/personalCategories";
import { createTicketPointsLog } from "@/lib/tickets/points";
import { linkKnownCircuit } from '@/lib/services/circuitAssets';
import { archiveAttachments } from '@/lib/integration/driveBackground';
import { activateDueServices, syncPlannedActivation } from '@/lib/services/rfsActivation';
import { trackTicketOwnership } from '@/lib/tickets/ownership';

function generateTrackingId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let id = "HSK-";
  for (let i = 0; i < 8; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
    if (i === 3) id += "-";
  }
  return id;
}

function parsePositiveIntQuery(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:read" });
    if (!auth.ok) return auth.response;
    const { user } = auth.session;

    const { searchParams } = new URL(req.url);
    const limitRaw = parseInt(searchParams.get("limit") ?? "25", 10);
    const offsetRaw = parseInt(searchParams.get("offset") ?? "0", 10);
    const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? limitRaw : 25, 1), 100);
    const offset = Math.max(Number.isFinite(offsetRaw) ? offsetRaw : 0, 0);

    const isCS = user.department?.includes("CS") || user.department?.toLowerCase().includes("customer");
    const canViewAll =
      user.role === "Admin" ||
      isCS ||
      user.permissions?.includes("view_all_tickets") ||
      user.permissions?.includes("manage_tickets");
    const userId = parseInt(user.id, 10);

    const personalCategoryIds = await getPersonalCategoryIds(prisma);
    const clauses = [
      personalTicketGuard({ user, personalCategoryIds }),
    ];

    if (!canViewAll) {
      clauses.push({
        OR: [
          ...(Number.isInteger(userId) ? [{ assigneeId: userId }, { historyLogs: { some: { actorId: userId } } }] : []),
          { departmentId: user.departmentId || -1 },
        ],
      });
    }

    const workTypeParam = searchParams.get("workType");
    if (workTypeParam) {
      clauses.push(workTypeWhere(workTypeParam));
    }

    const serviceWorkTypeId = parsePositiveIntQuery(searchParams.get("serviceWorkTypeId"));
    if (serviceWorkTypeId) {
      clauses.push({ workType: "ServiceWork", serviceWorkTypeId });
    }

    const statusParam = searchParams.get("status");
    if (statusParam) {
      const statuses = statusParam.split(",").map((s) => s.trim()).filter(Boolean);
      if (statuses.length === 1) clauses.push({ status: statuses[0] });
      else if (statuses.length > 1) clauses.push({ status: { in: statuses } });
    }

    const priorityParam = searchParams.get("priority");
    if (priorityParam) {
      const priorities = priorityParam.split(",").map((s) => s.trim()).filter(Boolean);
      if (priorities.length === 1) clauses.push({ priority: priorities[0] });
      else if (priorities.length > 1) clauses.push({ priority: { in: priorities } });
    }

    const departmentId = parsePositiveIntQuery(searchParams.get("departmentId"));
    if (departmentId) clauses.push({ departmentId });

    const assigneeParam = searchParams.get("assigneeId");
    if (assigneeParam === "none") {
      clauses.push({ assigneeId: null });
    } else if (assigneeParam) {
      const assigneeId = parsePositiveIntQuery(assigneeParam);
      if (!assigneeId) {
        return NextResponse.json({ error: "Invalid assigneeId" }, { status: 400 });
      }
      clauses.push({ assigneeId });
    }

    const q = (searchParams.get("q") || "").trim().slice(0, 200);
    if (q) {
      clauses.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { trackingId: { contains: q, mode: "insensitive" } },
          { externalRef: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      });
    }

    const where = andWhere(...clauses);
    const [total, tickets] = await Promise.all([
      prisma.ticket.count({ where }),
      prisma.ticket.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: limit,
        skip: offset,
        select: {
          id: true,
          trackingId: true,
          title: true,
          status: true,
          priority: true,
          ticketType: true,
          workType: true,
          serviceWorkTypeId: true,
          serviceWorkTypeLabel: true,
          enableSla: true,
          nextSlaDeadline: true,
          responseDueAt: true,
          resolutionDueAt: true,
          firstRespondedAt: true,
          slaBreaches: true,
          departmentId: true,
          department: { select: { id: true, name: true } },
          assigneeId: true,
          assignee: { select: { id: true, name: true, email: true } },
          jobCategory: { select: { id: true, name: true } },
          queue: { select: { id: true, name: true } },
          createdAt: true,
          updatedAt: true,
          resolvedAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      tickets,
      pagination: { total, limit, offset, hasMore: offset + tickets.length < total },
    });
  } catch (error) {
    console.error("[GET /api/tickets]", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const isCS =
      session.user.department?.includes("CS") ||
      session.user.department?.toLowerCase().includes("customer");
    const canCreate =
      session.user.role === "Admin" ||
      isCS ||
      session.user.permissions?.includes("create_tickets") ||
      session.user.permissions?.includes("manage_tickets");

    if (!canCreate) {
      return NextResponse.json(
        { error: "Forbidden: You do not have permission to create tickets." },
        { status: 403 }
      );
    }

    const userId = parseInt(session.user.id);
    let body = await req.json();
    const config = await getAppConfig();
    const phasesEnabled = (await workflowFlags()).work_phase_enabled;
    let registeredServiceIds = [];
    let createdChange = null;
    const ticket = await prisma.$transaction(async tx => {
    body = await prepareInstallationTicket(tx,body,userId);
    body = await automaticWorkMetadata(tx,body,config);
    const {
      title,
      description,
      priority,
      departmentId,
      assigneeId,
      jobCategoryId,
      customData,
      attachmentUrl,
      attachmentName,
      enableSla,
      slaTimerMins,
      serviceIds,
      ticketType,
      queueId,
      approvalRequired,
    } = body;

    const classification = await prepareTicketClassification(tx, body);
    Object.assign(classification.data, (await prepareServiceWork(tx, body)).data);

    if (priority !== undefined && !TICKET_PRIORITIES.includes(priority)) {
      throw new ServiceWorkError('Priority tidak valid.');
    }

    let finalAssigneeId = assigneeId ? parseInt(assigneeId) : null;

    if (!finalAssigneeId && (departmentId || queueId)) {
      finalAssigneeId = await pickLeastBusyAssignee(tx, {
        departmentId,
        queueId,
      });
    }

    const sla = buildSlaDeadlines({
      priority: priority || "Medium",
      enableSla: !!enableSla,
      slaTimerMins,
    });

    const type = TICKET_TYPES.includes(ticketType) ? ticketType : "Incident";
    const needsApproval = approvalRequired || type === "Change";

    const routed=await automaticWorkMetadata(tx,{...body,assigneeId:finalAssigneeId},config);
    const downtimeNorm = normalizeDowntimeCustomData(routed.customData || customData || {});
    if (!downtimeNorm.ok) {
      throw new ServiceWorkError(downtimeNorm.error);
    }

    let ticketData = {
      ...classification.data,
      trackingId: generateTrackingId(),
      title,
      description,
      priority: priority || "Medium",
      ticketType: type,
      customData: downtimeNorm.customData,
      departmentId: parseInt(departmentId),
      queueId: queueId ? parseInt(queueId) : null,
      jobCategoryId: jobCategoryId ? parseInt(jobCategoryId) : null,
      assigneeId: finalAssigneeId,
      status: assertValidStatus("New"),
      approvalStatus: needsApproval ? "Pending" : null,
      enableSla: sla.enableSla,
      slaTimerMins: sla.slaTimerMins,
      nextSlaDeadline: sla.nextSlaDeadline,
      responseDueAt: sla.responseDueAt,
      resolutionDueAt: sla.resolutionDueAt,
      historyLogs: {
        create: createTicketPointsLog({
          actorId: userId,
          detail:
            (finalAssigneeId ? ` & auto-assigned to ID ${finalAssigneeId}` : "") +
            (queueId ? ` via queue ${queueId}` : ""),
        }),
      },
    };

    if (classification.serviceIds?.length > 0) {
      ticketData.services = {
        connect: classification.serviceIds.map((id) => ({ id })),
      };
    }

    if (attachmentUrl && userId) {
      ticketData.attachments = {
        create: {
          filename: attachmentName || "attachment",
          url: attachmentUrl,
          uploadedBy: userId,
        },
      };
    }

    if (userId) {
      ticketData.watchers = {
        create: { userId },
      };
    }

      const created = await tx.ticket.create({
      data: ticketData,
      include: {
        assignee: { select: { email: true, name: true } },
        watchers: { include: { user: { select: { email: true } } } },
        attachments: { select: { id: true } },
      },
    });

      if(body.installation&&classification.serviceIds?.[0]){const circuit=await tx.service.findUnique({where:{id:classification.serviceIds[0]},select:{customerId:true}});await tx.customerPickerUse.create({data:{userId,customerId:circuit.customerId,ticketId:created.id}});}
      await trackTicketOwnership(tx, null, { ...created, purpose: classification.data.purpose || "Work" });
      await syncBodWindow(tx,created);
      if (phasesEnabled && created.assigneeId) {
        const assigned = await tx.user.findUnique({where:{id:created.assigneeId},select:{roleId:true}});
        const policies = await tx.workflowPolicyVersion.findMany({where:{publishedAt:{not:null}},include:{phases:{include:{category:true},orderBy:{ordinal:'asc'}}}});
        const workflow = resolveWorkflow({...workflowContext(created),roleId:assigned?.roleId,policies});
        if (workflow) await initializeTicketWorkflow(tx,{ticketId:created.id,policyVersionId:workflow.policyVersionId,actorId:userId});
      }
      createdChange = created.serviceChange || null;
      registeredServiceIds = classification.serviceIds || [];
      return created;
    },{timeout:20000});
    if (ticket instanceof Response) return ticket;
    const ticketAttachmentIds = (ticket.attachments || []).map((attachment) => attachment.id);
    if (ticketAttachmentIds.length) {
      after(async () => { await archiveAttachments(ticketAttachmentIds); });
    }
    try { await linkKnownCircuit(prisma,ticket.id); } catch { console.warn('Circuit CID link deferred; ticket retained for Inventory review.'); }
    // An Installation ticket always defines the RFS target for its Pending circuit, even when
    // the circuit was registered earlier through Assets. Then the sweep can activate it.
    if (createdChange?.before?.serviceId && (createdChange.operation === 'Installation' || createdChange.registration === 'new')) {
      try { await syncPlannedActivation(prisma, {serviceId: createdChange.before.serviceId, rfsDate: createdChange.effectiveDate}); }
      catch (error) { console.warn('RFS activation plan deferred:', error.message); }
    }
    // A registration whose RFS is already reached (today or a past date) activates right
    // away instead of waiting for the hourly sweep. Ticket status is untouched.
    const registrationServiceIds = createdChange?.operation === 'Installation' || createdChange?.registration === 'new' ? registeredServiceIds : [];
    if (registrationServiceIds.length) {
      try { await activateDueServices(prisma, {serviceIds: registrationServiceIds}); }
      catch (error) { console.warn('RFS activation sweep deferred:', error.message); }
    }
    const emails = [];
    if (ticket.assignee?.email) emails.push(ticket.assignee.email);
    for (const w of ticket.watchers || []) {
      if (w.user?.email) emails.push(w.user.email);
    }

    await notifyTicketEvent({
      prisma,
      event: "created",
      ticket,
      emails,
      message: `New ${ticket.ticketType} ticket ${ticket.trackingId}: ${ticket.title}`,
    });

    await auth.audit(201, "ticket created", { ticketId: ticket.id });
    return NextResponse.json(ticket, { status: 201 });
  } catch (error) {
    if (error instanceof CidValidationError) return NextResponse.json({error:error.message},{status:error.status||400});
    if (error instanceof WorkflowError) return NextResponse.json({error:error.message},{status:error.status});
    if (error instanceof ServiceWorkError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof TicketClassificationError) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
