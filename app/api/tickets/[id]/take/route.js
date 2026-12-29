import {NextResponse} from 'next/server';
import {prisma} from '@/lib/prisma';
import {resolveApiActor} from '@/lib/auth/requestAuth';
import {workflowFlags} from '@/lib/workflows/flags';
import {takeTicket} from '@/lib/workflows/ticketOwnership';
import {trackTicketOwnership} from '@/lib/tickets/ownership';
export async function POST(req,{params}){
 const auth=await resolveApiActor(req,{scope:'tickets:write'});if(!auth.ok)return auth.response;const s=auth.session;
 try{const {id}=await params,enabled=(await workflowFlags()).work_phase_enabled;
 const result=await prisma.$transaction(async tx=>{
  const locked=await tx.$queryRaw`SELECT id, "assigneeId", status, purpose FROM "Ticket" WHERE id = ${Number(id)}::integer FOR UPDATE`;
  const ticket=await takeTicket(tx,{ticketId:Number(id),actor:s.user,enabled});
  await trackTicketOwnership(tx,locked?.[0],{...ticket,purpose:ticket.purpose||locked?.[0]?.purpose});
  return ticket;
 });
 await auth.audit(200,'ticket taken',{ticketId:Number(id)});
 return NextResponse.json(result);
 }catch(e){return NextResponse.json({error:e.status?e.message:'Tiket gagal diambil.'},{status:e.status||500});}
}
