import {jakartaMonthRange} from './monthPeriod.js';
export const canonicalEvidence=rows=>[...new Map(rows.map(r=>[r.source+':'+r.sourceId,r])).values()];
export const canReadPerformanceDetails=(actor,userId,stable)=>Number(actor.id)===userId||actor.role==='Admin'||stable===true;
export function fullMonthAssignment(rows,range){return rows.length===1&&new Date(rows[0].effectiveFrom)<=range.gte&&(!rows[0].effectiveTo||new Date(rows[0].effectiveTo)>=range.lt)?rows[0]:null;}
export function hasUnstableCohortAssignments(rows,range){return [...new Set(rows.map(r=>r.userId))].some(id=>!fullMonthAssignment(rows.filter(r=>r.userId===id),range));}

export async function collectPerformanceEvidence(db,{userId,monthKey,includeTicketTimeline=false}) {
 const range=jakartaMonthRange(monthKey);
 const [phases,reports,reviews,events,comments,logs,articles,actions,context,resolvedTickets]=await Promise.all([
  db.ticketPhaseExecution.findMany({where:{completedBy:userId,state:'Completed',completedAt:range}}),
  db.dailyReport.findMany({where:{userId,reportDate:{gte:monthKey+'-01',lt:monthKey+'-32'}},include:{items:true},orderBy:{revision:'desc'}}),
  db.workEvidenceReference.findMany({where:{userId,monthKey}}),
  db.activityEvent.findMany({where:{actorId:userId,occurredAt:range},orderBy:{occurredAt:'desc'}}),
  db.comment.findMany({where:{authorId:userId,createdAt:range},select:{id:true,authorId:true,isPublic:true,source:true,createdAt:true,ticket:{select:{id:true,createdAt:true,integrationAppId:true,historyLogs:{where:{action:{startsWith:'Ticket created'}},select:{actorId:true},take:1}}}}}),
  db.ticketHistory.findMany({where:{actorId:userId,createdAt:range},select:{id:true,action:true,awardedScore:true,createdAt:true,ticketId:true}}),
  db.knowledgeArticle.findMany({where:{authorId:userId,createdAt:range},select:{id:true,title:true,isPublished:true}}),
  db.actionItem.findMany({where:{assigneeId:userId,updatedAt:range},select:{id:true,task:true,status:true,dueDate:true,updatedAt:true,linkedTicketId:true}}),
  db.evaluationMonthlyContext.findUnique({where:{userId_monthKey:{userId,monthKey}}}),
  includeTicketTimeline?db.ticket.findMany({where:{assigneeId:userId,resolvedAt:range},select:{id:true,trackingId:true,title:true,status:true,assigneeId:true,jobCategoryId:true,jobCategory:{select:{id:true,name:true}},awardedScore:true,customData:true,createdAt:true,resolvedAt:true,firstRespondedAt:true,responseDueAt:true,resolutionDueAt:true,slaBreaches:true,services:{select:{cid:true,customer:{select:{name:true}}}},comments:{select:{id:true,authorId:true,isPublic:true,source:true,createdAt:true},orderBy:{createdAt:'asc'}}}}):Promise.resolve([]),
 ]);
 const ticketMap=new Map();for(const c of comments){if(!ticketMap.has(c.ticket.id))ticketMap.set(c.ticket.id,{...c.ticket,comments:[]});ticketMap.get(c.ticket.id).comments.push({...c,ticket:undefined,isAutomated:c.source==='integration'||c.source==='system',isCreator:c.ticket.historyLogs.some(h=>h.actorId===userId)});}
 const ids=[...new Set([...phases.map(p=>p.ticketId),...logs.map(l=>l.ticketId)])];
 const serviceJobs=ids.length?await db.ticket.findMany({where:{id:{in:ids},resolvedAt:range,workType:'ServiceWork'},select:{id:true,resolvedAt:true,serviceChange:true,bodWindow:{select:{endsAt:true,restoredAt:true}}}}):[];
 const involvedIds=includeTicketTimeline?[...new Set([...resolvedTickets.map(t=>t.id),...comments.map(c=>c.ticket.id)])]:[];
 const [assignmentRows,involvedTickets,ticketLedgerRows]=await Promise.all([
  includeTicketTimeline&&resolvedTickets.length?db.ticketHistory.findMany({where:{ticketId:{in:resolvedTickets.map(t=>t.id)},action:{contains:'assign',mode:'insensitive'}},select:{ticketId:true,createdAt:true},orderBy:{createdAt:'asc'}}):Promise.resolve([]),
  involvedIds.length?db.ticket.findMany({where:{id:{in:involvedIds}},select:{id:true,trackingId:true,title:true,status:true,createdAt:true,resolvedAt:true,firstRespondedAt:true,resolutionDueAt:true,slaBreaches:true,customData:true,assigneeId:true,awardedScore:true,jobCategoryId:true,jobCategory:{select:{id:true,name:true}},services:{select:{cid:true,customer:{select:{name:true}}}}}}):Promise.resolve([]),
  involvedIds.length&&typeof db.ticketHistory?.groupBy==='function'?db.ticketHistory.groupBy({by:['ticketId'],where:{ticketId:{in:involvedIds},actorId:userId,awardedScore:{not:null}},_sum:{awardedScore:true}}):Promise.resolve([]),
 ]);
 const assignments=new Map();for(const row of assignmentRows)if(!assignments.has(row.ticketId))assignments.set(row.ticketId,row.createdAt);
 const ledgerByTicketId=new Map(ticketLedgerRows.map(r=>[r.ticketId,r._sum?.awardedScore||0]));
 const enrichedResolved=resolvedTickets.map(ticket=>({...ticket,assignedAt:assignments.get(ticket.id)||ticket.createdAt,ledgerScore:ledgerByTicketId.get(ticket.id)||0}));
 return {userId,monthKey,context,phases,reports,reviews,events,tickets:[...ticketMap.values()],resolvedTickets:enrichedResolved,involvedTickets,ledgerByTicketId,serviceJobs,articles,actions,logs,points:{ledger:logs.reduce((s,r)=>s+(r.awardedScore||0),0),events:logs.length},capturedAt:new Date().toISOString()};
}
