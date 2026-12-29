import {NextResponse} from 'next/server';
import {resolveApiActor} from '@/lib/auth/requestAuth';
import {prisma} from '@/lib/prisma';
import {workflowFlags} from '@/lib/workflows/flags';
import {loadReportScope} from '@/lib/reports/reportScopeServer';
import {canReadReport} from '@/lib/reports/reportScope';
import {jakartaMonthRange,jakartaMonthKey} from '@/lib/reports/monthPeriod';
import {calculateUserEvaluation} from '@/lib/reports/evaluationServer';
import {aggregateEvaluations} from '@/lib/reports/monthlyEvaluation';
import {WorkflowError} from '@/lib/workflows/policy';
export async function evaluationAccess(req,{allowPat=false}={}){
 const auth=await resolveApiActor(req,allowPat?{scope:'reports:read'}:{allowPat:false});
 if(!auth.ok)return {error:auth.response};
 const session=auth.session;
 const flags=await workflowFlags();
 if(flags.monthly_evaluation_mode==='off')return {error:NextResponse.json({error:'Evaluasi belum aktif.'},{status:404})};
 const month=new URL(req.url).searchParams.get('month')||jakartaMonthKey(),range=jakartaMonthRange(month);
 const access=await loadReportScope(prisma,session.user,range.gte);
 return {...access,month,actor:session.user,mode:flags.monthly_evaluation_mode};
}
