import { NextResponse } from 'next/server';
import { resolveApiActor } from '@/lib/auth/requestAuth';
import { listSlaAlerts } from '@/lib/reports/dashboard';

export async function GET(req) {
  try {
    const auth = await resolveApiActor(req, { scope: "tickets:read" });
    if (!auth.ok) return auth.response;
    const session = auth.session;

    const { user } = session;
    const isCS = user.department?.includes('CS') || user.department?.toLowerCase().includes('customer');
    const isAdminOrManager = user.role === 'Admin' || user.permissions?.includes('manage_sla') || user.permissions?.includes('manage_tickets') || user.permissions?.includes('view_reports');

    // Only allow CS or Admins to poll this endpoint to save DB load
    if (!isCS && !isAdminOrManager) {
      return NextResponse.json({ triggerAlarm: false, count: 0 });
    }

    return NextResponse.json(await listSlaAlerts({ withinMins: 2 }));
  } catch (error) {
    console.error('SLA Alert Poller Error:', error);
    return NextResponse.json({ error: 'Failed to verify SLA alerts' }, { status: 500 });
  }
}
