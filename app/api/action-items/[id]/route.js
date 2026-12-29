import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveApiActor } from "@/lib/auth/requestAuth";
import {recordActivity} from '@/lib/activity/recordActivity';

export async function PATCH(req, { params }) {
  try {
    const auth = await resolveApiActor(req, { scope: "meetings:write" });
    if (!auth.ok) return auth.response;
    const session = auth.session;
    
    const resolvedParams = await params;
    const body = await req.json();
    const { status } = body;

    const item = await prisma.$transaction(async tx=>{
    const before=await tx.actionItem.findUnique({where:{id:parseInt(resolvedParams.id)}});
    const changed = await tx.actionItem.update({
      where: { id: parseInt(resolvedParams.id) },
      data: { status }
    });
    await recordActivity(tx,{actorId:Number(session.user.id),source:'human',type:'action_item.updated',entityType:'actionItem',entityId:changed.id,ticketId:changed.linkedTicketId,before,after:changed});
    return changed;
    });
    return NextResponse.json(item);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
