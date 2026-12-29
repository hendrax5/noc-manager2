import {NextResponse} from 'next/server';
import {resolveApiActor} from '@/lib/auth/requestAuth';
import {prisma} from '@/lib/prisma';
import {canAccessBodTicket,confirmBodAction} from '@/lib/tickets/bod';
export async function GET(req,{params}){
 const auth=await resolveApiActor(req,{scope:'tickets:read'});if(!auth.ok)return auth.response;const session=auth.session;
 const {id}=await params;if(!/^\d+$/.test(id))return NextResponse.json({error:'ID tidak valid.'},{status:400});
 const ticket=await prisma.ticket.findUnique({where:{id:Number(id)}});
 if(!ticket||!canAccessBodTicket(session.user,ticket))return NextResponse.json({error:'Tiket tidak tersedia.'},{status:404});
 const window=await prisma.bodWindow.findUnique({where:{ticketId:ticket.id}});
 return NextResponse.json({window,canConfirm:session.user.role==='Admin'||session.user.permissions?.includes('manage_tickets')||Number(session.user.id)===ticket.assigneeId});
}
export async function POST(req,{params}){
 const auth=await resolveApiActor(req,{scope:'tickets:write'});if(!auth.ok)return auth.response;const session=auth.session;
 const {id}=await params;if(!/^\d+$/.test(id))return NextResponse.json({error:'ID tidak valid.'},{status:400});
 try{const body=await req.json();const window=await prisma.$transaction(tx=>confirmBodAction(tx,{ticketId:Number(id),actor:session.user,action:body.action,confirmed:body.confirmed,evidence:body.evidence}),{timeout:15000});await auth.audit(200,'bod confirmed',{ticketId:Number(id)});return NextResponse.json({window});}
 catch(e){if(e.status)return NextResponse.json({error:e.message},{status:e.status});console.error('BOD confirmation failed',e.name);return NextResponse.json({error:'Konfirmasi gagal. Muat ulang dan coba kembali.'},{status:500});}
}
