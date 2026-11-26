import { ticketTtrMs } from './ttr.js';
import { computeMetricDelta } from './performanceComparison.js';

export const UNCATEGORIZED_KEY = 'uncategorized';
export const UNCATEGORIZED_LABEL = 'Tanpa Kategori';
export const DRILLDOWN_LIMIT = 100;

const round1 = value => Math.round(value * 10) / 10;

export function categoryKeyOf(jobCategoryId) {
  const num = Number(jobCategoryId);
  return Number.isSafeInteger(num) && num > 0 ? String(num) : UNCATEGORIZED_KEY;
}

export function categoryLabelOf(ticket) {
  const name = ticket?.jobCategory?.name;
  return typeof name === 'string' && name.trim() ? name.trim() : UNCATEGORIZED_LABEL;
}

/**
 * Parses URL `category` filter parameter into a canonical descriptor.
 * Accepts `'all'` (default), `'uncategorized'`, or positive numeric `jobCategoryId`.
 */
export function parseCategoryFilter(raw) {
  if (raw == null || raw === '' || raw === 'all') return { kind: 'all', key: 'all' };
  const s = String(raw).trim();
  if (s === UNCATEGORIZED_KEY) return { kind: 'uncategorized', key: UNCATEGORIZED_KEY };
  if (/^\d+$/.test(s)) {
    const id = Number(s);
    if (Number.isSafeInteger(id) && id > 0) return { kind: 'id', id, key: String(id) };
  }
  const err = new Error('Filter kategori pekerjaan tidak valid.');
  err.status = 400;
  throw err;
}

export function matchesCategoryFilter(ticket, filter) {
  if (!filter || filter.kind === 'all') return true;
  const catId = ticket?.jobCategoryId !== undefined ? ticket.jobCategoryId : ticket?.categoryId;
  if (filter.kind === 'uncategorized') return !catId;
  return Number(catId) === filter.id;
}

export function durationMinutes(startAt, endAt) {
  if (!startAt || !endAt) return null;
  const startMs = new Date(startAt).getTime();
  const endMs = new Date(endAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const mins = (endMs - startMs) / 60000;
  return Number.isFinite(mins) && mins >= 0 ? round1(mins) : null;
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  return round1(sorted[Math.ceil(sorted.length * p) - 1]);
}

function extractCustomerAndCid(ticket) {
  const services = Array.isArray(ticket?.services) ? ticket.services : [];
  const serviceCustomers = [...new Set(services.map(s => s?.customer?.name).filter(Boolean))];
  const cd = ticket?.customData && typeof ticket.customData === 'object' ? ticket.customData : {};
  const fallbackCustomer = cd['Customer Name'] || cd.customerName || cd.Customer || cd.customer || null;
  const customerName = serviceCustomers.length
    ? serviceCustomers.join(', ')
    : typeof fallbackCustomer === 'string' && fallbackCustomer.trim()
      ? fallbackCustomer.trim()
      : null;

  const serviceCids = [...new Set(services.map(s => s?.cid).filter(Boolean))];
  const fallbackCid = cd.CID || cd.cid || null;
  const cid = serviceCids.length
    ? serviceCids.join(', ')
    : typeof fallbackCid === 'string' && fallbackCid.trim()
      ? fallbackCid.trim()
      : null;

  return { customerName, cid };
}

/**
 * Normalizes a resolved ticket row into canonical category & timing facts
 * used consistently across team breakdown, member breakdown, and drill-down rows.
 */
export function summarizeResolvedTicket(ticket, { ledgerScore = 0, assignedAt = null } = {}) {
  const effectiveAssignedAt = assignedAt || ticket.assignedAt || ticket.createdAt;
  const responseMinutes = durationMinutes(effectiveAssignedAt, ticket.firstRespondedAt);
  const handleMinutes = durationMinutes(effectiveAssignedAt, ticket.resolvedAt);
  const rawTtrMs = ticketTtrMs(ticket);
  const ttrMinutes = rawTtrMs > 0 ? round1(rawTtrMs / 60000) : null;
  const slaBreaches = Number(ticket.slaBreaches || 0);
  const slaClean = slaBreaches === 0;
  const onTime = ticket.resolutionDueAt && ticket.resolvedAt
    ? new Date(ticket.resolvedAt).getTime() <= new Date(ticket.resolutionDueAt).getTime()
    : null;
  const points = (Number(ticket.awardedScore) || 0) + (Number(ledgerScore) || 0);
  const { customerName, cid } = extractCustomerAndCid(ticket);

  return {
    id: ticket.id,
    trackingId: ticket.trackingId || null,
    title: ticket.title || '',
    status: ticket.status || 'Resolved',
    assigneeId: ticket.assigneeId ?? null,
    assigneeName: ticket.assignee?.name || ticket.assignee?.email || null,
    categoryKey: categoryKeyOf(ticket.jobCategoryId),
    categoryId: ticket.jobCategoryId ?? null,
    categoryName: categoryLabelOf(ticket),
    customerName,
    cid,
    createdAt: ticket.createdAt || null,
    resolvedAt: ticket.resolvedAt || null,
    responseMinutes,
    ttrMinutes,
    handleMinutes,
    slaBreaches,
    slaClean,
    onTime,
    points,
  };
}

function aggregateBucket(rows) {
  const responseValues = rows.map(r => r.responseMinutes).filter(v => v != null).sort((a, b) => a - b);
  const ttrValues = rows.map(r => r.ttrMinutes).filter(v => v != null).sort((a, b) => a - b);
  const handleValues = rows.map(r => r.handleMinutes).filter(v => v != null).sort((a, b) => a - b);
  const resolved = rows.length;
  const points = rows.reduce((sum, r) => sum + (r.points || 0), 0);
  const slaCleanCount = rows.filter(r => r.slaClean).length;
  const dueRows = rows.filter(r => r.onTime != null);
  const onTimeCount = dueRows.filter(r => r.onTime === true).length;

  return {
    resolved,
    points,
    medianResponseMinutes: percentile(responseValues, 0.5),
    p90ResponseMinutes: percentile(responseValues, 0.9),
    responseSampleCount: responseValues.length,
    medianTtrMinutes: percentile(ttrValues, 0.5),
    p90TtrMinutes: percentile(ttrValues, 0.9),
    ttrSampleCount: ttrValues.length,
    medianHandleMinutes: percentile(handleValues, 0.5),
    slaCleanCount,
    slaCleanPct: resolved > 0 ? round1((slaCleanCount / resolved) * 100) : null,
    onTimeCount,
    onTimeDueCount: dueRows.length,
    onTimePct: dueRows.length > 0 ? round1((onTimeCount / dueRows.length) * 100) : null,
  };
}

/**
 * Builds per-JobCategory rows comparing `currentTickets` against `previousTickets`,
 * plus overall totals across all resolved tickets in scope.
 */
export function buildCategoryBreakdown(currentTickets = [], previousTickets = []) {
  const currentByCat = new Map();
  const previousByCat = new Map();
  const metaByCat = new Map();

  for (const row of currentTickets) {
    if (!currentByCat.has(row.categoryKey)) currentByCat.set(row.categoryKey, []);
    currentByCat.get(row.categoryKey).push(row);
    metaByCat.set(row.categoryKey, { key: row.categoryKey, categoryId: row.categoryId, name: row.categoryName });
  }
  for (const row of previousTickets) {
    if (!previousByCat.has(row.categoryKey)) previousByCat.set(row.categoryKey, []);
    previousByCat.get(row.categoryKey).push(row);
    if (!metaByCat.has(row.categoryKey)) {
      metaByCat.set(row.categoryKey, { key: row.categoryKey, categoryId: row.categoryId, name: row.categoryName });
    }
  }

  const rows = [];
  for (const [key, meta] of metaByCat.entries()) {
    const cur = aggregateBucket(currentByCat.get(key) || []);
    const prev = aggregateBucket(previousByCat.get(key) || []);

    const deltas = {
      resolved: computeMetricDelta(cur.resolved, prev.resolved, {
        higherIsBetter: true,
        unit: 'count',
        minPercentBase: 2,
        deadbandAbs: 1,
      }),
      points: computeMetricDelta(cur.points, prev.points, {
        higherIsBetter: true,
        unit: 'count',
        minPercentBase: 5,
        deadbandAbs: 3,
      }),
      medianResponseMinutes: computeMetricDelta(cur.medianResponseMinutes, prev.medianResponseMinutes, {
        higherIsBetter: false,
        unit: 'minutes',
        minPercentBase: 5,
        deadbandAbs: 3,
        deadbandPct: 10,
      }),
      medianTtrMinutes: computeMetricDelta(cur.medianTtrMinutes, prev.medianTtrMinutes, {
        higherIsBetter: false,
        unit: 'minutes',
        minPercentBase: 10,
        deadbandAbs: 5,
        deadbandPct: 10,
      }),
      slaCleanPct: computeMetricDelta(cur.slaCleanPct, prev.slaCleanPct, {
        higherIsBetter: true,
        unit: 'pp',
        deadbandAbs: 2,
      }),
    };

    rows.push({
      ...meta,
      ...cur,
      previous: {
        resolved: prev.resolved,
        points: prev.points,
        medianResponseMinutes: prev.medianResponseMinutes,
        medianTtrMinutes: prev.medianTtrMinutes,
        slaCleanPct: prev.slaCleanPct,
      },
      deltas,
    });
  }

  rows.sort(
    (a, b) =>
      b.resolved - a.resolved ||
      b.previous.resolved - a.previous.resolved ||
      a.name.localeCompare(b.name, 'id'),
  );

  return {
    rows,
    totals: {
      current: aggregateBucket(currentTickets),
      previous: aggregateBucket(previousTickets),
    },
  };
}

/** Returns newest-first traceable ticket items capped at `limit` (default 100). */
export function buildCategoryDrilldown(tickets = [], { categoryFilter = { kind: 'all' }, limit = DRILLDOWN_LIMIT } = {}) {
  const matching = tickets
    .filter(t => matchesCategoryFilter(t, categoryFilter))
    .slice()
    .sort((a, b) => new Date(b.resolvedAt || 0).getTime() - new Date(a.resolvedAt || 0).getTime());

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || DRILLDOWN_LIMIT));
  return {
    totalCount: matching.length,
    truncated: matching.length > safeLimit,
    items: matching.slice(0, safeLimit),
  };
}
