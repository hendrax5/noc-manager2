import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveApiActor } from '@/lib/auth/requestAuth';
import { workflowFlags } from '@/lib/workflows/flags';
import { completeTicketPhase } from '@/lib/workflows/ticketWorkflow';
import { canAccessPersonalTicket } from '@/lib/tickets/personalCategories';
async function access(req,params,scope){
 const auth=await resolveApiActor(req,{scope});
 if(!auth.ok)return {error:auth.response};
 const session=auth.session;

 const {id}=await params;const ticket=await prisma.ticket.findUnique({where:{id:Number(id)},include:{jobCategory:true}});
 if(!ticket||!canAccessPersonalTicket(session.user,ticket))return {error:NextResponse.json({error:'Not found'},{status:404})};
 return {auth,session,ticket};
}
export async function GET(req,{params}){
 const a=await access(req,params,'workflows:read');if(a.error)return a.error;
 return NextResponse.json(await prisma.ticketPhaseExecution.findMany({where:{ticketId:a.ticket.id},include:{definition:{select:{label:true,key:true}}},orderBy:{ordinal:'asc'}}));
}
export async function POST(req,{params}){
 const a=await access(req,params,'workflows:write');if(a.error)return a.error;
 try{const b=await req.json();const result=await prisma.$transaction(async tx=>{
 const row=await tx.ticketPhaseExecution.findUnique({where:{id:Number(b.executionId)}});
 if(!row||row.ticketId!==a.ticket.id)return null;
 return completeTicketPhase(tx,{executionId:row.id,actor:a.session.user,idempotencyKey:b.idempotencyKey,evidence:b.evidence,overrideCategoryId:b.overrideCategoryId,reason:b.reason});
 });
 if(!result){await a.auth.audit(404,'workflow phase not found',{ticketId:a.ticket.id});return NextResponse.json({error:'Not found'},{status:404});}
 await a.auth.audit(200,'workflow phase completed',{ticketId:a.ticket.id});
 return NextResponse.json(result);
 }catch(e){return NextResponse.json({error:e.status?e.message:'Fase gagal disimpan.'},{status:e.status||500});}
}
