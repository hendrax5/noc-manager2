import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UNCATEGORIZED_KEY,
  UNCATEGORIZED_LABEL,
  parseCategoryFilter,
  matchesCategoryFilter,
  summarizeResolvedTicket,
  buildCategoryBreakdown,
  buildCategoryDrilldown,
} from './categoryBreakdown.js';

test('parseCategoryFilter handles all, uncategorized, numeric IDs, and rejects invalid input', () => {
  assert.deepEqual(parseCategoryFilter(undefined), { kind: 'all', key: 'all' });
  assert.deepEqual(parseCategoryFilter(''), { kind: 'all', key: 'all' });
  assert.deepEqual(parseCategoryFilter('all'), { kind: 'all', key: 'all' });
  assert.deepEqual(parseCategoryFilter('uncategorized'), { kind: 'uncategorized', key: UNCATEGORIZED_KEY });
  assert.deepEqual(parseCategoryFilter('8'), { kind: 'id', id: 8, key: '8' });
  assert.throws(() => parseCategoryFilter('abc'), /tidak valid/);
  assert.throws(() => parseCategoryFilter('-5'), /tidak valid/);
  assert.throws(() => parseCategoryFilter('0'), /tidak valid/);
});

test('matchesCategoryFilter matches category IDs and uncategorized tickets cleanly', () => {
  const tCat = { jobCategoryId: 8 };
  const tNull = { jobCategoryId: null };
  assert.equal(matchesCategoryFilter(tCat, { kind: 'all' }), true);
  assert.equal(matchesCategoryFilter(tNull, { kind: 'all' }), true);
  assert.equal(matchesCategoryFilter(tCat, { kind: 'id', id: 8 }), true);
  assert.equal(matchesCategoryFilter(tCat, { kind: 'id', id: 6 }), false);
  assert.equal(matchesCategoryFilter(tNull, { kind: 'uncategorized' }), true);
  assert.equal(matchesCategoryFilter(tCat, { kind: 'uncategorized' }), false);
});

test('summarizeResolvedTicket uses reopenedAt for active-cycle TTR and combines ticket + ledger points', () => {
  const row = summarizeResolvedTicket(
    {
      id: 501,
      trackingId: 'HSK-100',
      title: 'Aktivasi link baru',
      status: 'Resolved',
      assigneeId: 12,
      assignee: { name: 'Rina' },
      jobCategoryId: 8,
      jobCategory: { id: 8, name: 'Installasi' },
      awardedScore: 2,
      slaBreaches: 0,
      createdAt: new Date('2026-11-01T01:00:00Z'),
      resolvedAt: new Date('2026-11-02T05:00:00Z'),
      firstRespondedAt: new Date('2026-11-02T02:00:00Z'),
      resolutionDueAt: new Date('2026-11-02T06:00:00Z'),
      customData: { reopenedAt: '2026-11-02T01:00:00Z' },
      services: [{ cid: 'CID-001', customer: { name: 'PT Contoh' } }],
    },
    { ledgerScore: 4, assignedAt: new Date('2026-11-02T01:30:00Z') },
  );

  assert.equal(row.categoryKey, '8');
  assert.equal(row.categoryName, 'Installasi');
  assert.equal(row.customerName, 'PT Contoh');
  assert.equal(row.cid, 'CID-001');
  assert.equal(row.points, 6);
  assert.equal(row.responseMinutes, 30);
  assert.equal(row.ttrMinutes, 240); // 4 hours from reopenedAt, not createdAt
  assert.equal(row.handleMinutes, 210); // 3.5 hours from assignedAt
  assert.equal(row.slaClean, true);
  assert.equal(row.onTime, true);
});

test('buildCategoryBreakdown computes medians, SLA, deltas vs previous month, and preserves previous-only categories', () => {
  const cur = [
    summarizeResolvedTicket({
      id: 1,
      jobCategoryId: 8,
      jobCategory: { id: 8, name: 'Installasi' },
      createdAt: new Date('2026-11-05T00:00:00Z'),
      resolvedAt: new Date('2026-11-05T02:00:00Z'),
      firstRespondedAt: new Date('2026-11-05T00:10:00Z'),
      slaBreaches: 0,
      awardedScore: 4,
    }),
    summarizeResolvedTicket({
      id: 2,
      jobCategoryId: 8,
      jobCategory: { id: 8, name: 'Installasi' },
      createdAt: new Date('2026-11-06T00:00:00Z'),
      resolvedAt: new Date('2026-11-06T04:00:00Z'),
      firstRespondedAt: new Date('2026-11-06T00:30:00Z'),
      slaBreaches: 1,
      awardedScore: 4,
    }),
    summarizeResolvedTicket({
      id: 3,
      jobCategoryId: null,
      createdAt: new Date('2026-11-07T00:00:00Z'),
      resolvedAt: new Date('2026-11-07T01:00:00Z'),
      slaBreaches: 0,
      awardedScore: 0,
    }),
  ];

  const prev = [
    summarizeResolvedTicket({
      id: 10,
      jobCategoryId: 8,
      jobCategory: { id: 8, name: 'Installasi' },
      createdAt: new Date('2026-10-05T00:00:00Z'),
      resolvedAt: new Date('2026-10-05T03:00:00Z'),
      firstRespondedAt: new Date('2026-10-05T00:40:00Z'),
      slaBreaches: 0,
      awardedScore: 4,
    }),
    summarizeResolvedTicket({
      id: 11,
      jobCategoryId: 10,
      jobCategory: { id: 10, name: 'Terminate' },
      createdAt: new Date('2026-10-06T00:00:00Z'),
      resolvedAt: new Date('2026-10-06T01:00:00Z'),
      slaBreaches: 0,
      awardedScore: 4,
    }),
  ];

  const { rows, totals } = buildCategoryBreakdown(cur, prev);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].name, 'Installasi');
  assert.equal(rows[0].resolved, 2);
  assert.equal(rows[0].previous.resolved, 1);
  assert.equal(rows[0].points, 8);
  assert.equal(rows[0].slaCleanPct, 50);
  assert.equal(rows[0].deltas.resolved.delta, 1);
  assert.equal(rows[0].medianResponseMinutes, 10);
  assert.equal(rows[0].medianTtrMinutes, 120);

  const uncat = rows.find(r => r.key === UNCATEGORIZED_KEY);
  assert.equal(uncat.name, UNCATEGORIZED_LABEL);
  assert.equal(uncat.resolved, 1);

  const term = rows.find(r => r.key === '10');
  assert.equal(term.resolved, 0);
  assert.equal(term.previous.resolved, 1);
  assert.equal(term.deltas.resolved.delta, -1);

  assert.equal(totals.current.resolved, 3);
  assert.equal(totals.previous.resolved, 2);
});

test('buildCategoryDrilldown filters by category and sorts newest resolved first with truncation flag', () => {
  const rows = [
    summarizeResolvedTicket({ id: 1, jobCategoryId: 8, jobCategory: { name: 'Installasi' }, resolvedAt: new Date('2026-11-01T01:00:00Z'), createdAt: new Date('2026-11-01T00:00:00Z') }),
    summarizeResolvedTicket({ id: 2, jobCategoryId: 8, jobCategory: { name: 'Installasi' }, resolvedAt: new Date('2026-11-03T01:00:00Z'), createdAt: new Date('2026-11-03T00:00:00Z') }),
    summarizeResolvedTicket({ id: 3, jobCategoryId: 6, jobCategory: { name: 'Troubleshoot' }, resolvedAt: new Date('2026-11-04T01:00:00Z'), createdAt: new Date('2026-11-04T00:00:00Z') }),
  ];

  const drill = buildCategoryDrilldown(rows, { categoryFilter: { kind: 'id', id: 8 }, limit: 1 });
  assert.equal(drill.totalCount, 2);
  assert.equal(drill.truncated, true);
  assert.deepEqual(drill.items.map(i => i.id), [2]);
});
