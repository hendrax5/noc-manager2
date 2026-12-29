import {NextResponse} from 'next/server';
import {resolveApiActor} from '@/lib/auth/requestAuth';
import {prisma} from '@/lib/prisma';
import {workflowFlags} from '@/lib/workflows/flags';
import {loadReportScope} from '@/lib/reports/reportScopeServer';
import {jakartaMonthKey,jakartaMonthRange} from '@/lib/reports/monthPeriod';
import {WorkflowError} from '@/lib/workflows/policy';
export const failure=e=>e?.response||NextResponse.json({error:e.status?e.message:'Kinerja gagal dimuat.'},{status:e.status||500,headers:{'Cache-Control':'private, no-store'}});
export const respond=data=>NextResponse.json(data,{headers:{'Cache-Control':'private, no-store'}});
export async function kinerjaAccess(req,{allowPat=false}={}){
 const auth=await resolveApiActor(req,allowPat?{scope:'reports:read'}:{allowPat:false});
 if(!auth.ok){const err=new WorkflowError('Unauthorized',auth.response.status);err.response=auth.response;throw err;}
 const session=auth.session;
 const flags=await workflowFlags();if(!flags.unified_performance_ui)throw new WorkflowError('Kinerja terpadu belum diaktifkan.',404);
 const query=new URL(req.url).searchParams,month=query.get('month')||jakartaMonthKey();
 const range=jakartaMonthRange(month),access=await loadReportScope(prisma,session.user,range.gte);
 return {...access,actor:session.user,month,query,flags,mode:flags.monthly_evaluation_mode==='official'?'official':'simulation'};
}
