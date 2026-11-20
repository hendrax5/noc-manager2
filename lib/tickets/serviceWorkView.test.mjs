import test from 'node:test';
import assert from 'node:assert/strict';
import { serviceWorkInput, serviceWorkResolveMessage, rfsActivationNote } from './serviceWorkView.js';

test('edit payload retains requested values and never submits application audit/snapshot', () => {
  const input = serviceWorkInput({before:{cid:'CID-1'},after:{templateId:2,bandwidthMbps:200,customData:{region:'A'}},effectiveDate:'2026-10-22',reason:'Upgrade',appliedAt:'2026-10-22',appliedBy:4,completion:{finishedAt:'2026-10-22'}});
  assert.deepEqual(input,{targetTemplateId:2,bandwidthMbps:200,effectiveDate:'2026-10-22',reason:'Upgrade',targetCustomData:{region:'A'}});
  assert.equal(input.appliedAt,undefined);
  assert.equal(input.completion,undefined);
  assert.deepEqual(serviceWorkInput(null),{});
});

test('resolve summary treats RFS as a target and demands completion evidence', () => {
  const ticket={serviceWorkTypeLabel:'Upgrade',serviceChange:{before:{cid:'ABC-001',templateName:'IPT',status:'Active',bandwidthMbps:100},after:{templateName:'IPT',status:'Active',bandwidthMbps:200},effectiveDate:'2026-10-22'}};
  const summary=serviceWorkResolveMessage(ticket);
  for(const text of ['ABC-001','100 → 200 Mbps','RFS (target): 2026-10-22','otomatis ke Inventory','konfirmasi pekerjaan','bukti penyelesaian']) assert.ok(summary.includes(text),text);
  ticket.serviceChange.appliedAt='2026-10-22T10:00:00Z';
  assert.equal(serviceWorkResolveMessage(ticket),'');
});

test('activation note separates the RFS sweep from Resolve', () => {
  assert.match(rfsActivationNote({operation:'Installation',effectiveDate:'2026-11-01'}),/diaktifkan otomatis saat RFS tiba/);
  assert.match(rfsActivationNote({operation:'DataCenter',registration:'new',effectiveDate:'2026-11-01'}),/pada RFS 2026-11-01/);
  assert.match(rfsActivationNote({operation:'Upgrade',effectiveDate:'2026-11-01'}),/RFS hanya tanggal target/);
  assert.match(rfsActivationNote({operation:'BackupLink',effectiveDate:'2026-11-01'}),/kapasitas utama, atau status layanan/);
  assert.equal(rfsActivationNote(null),'');
});

test('BackupLink view helper round-trips hops and workDetails and formats Resolve summary', () => {
  const change = {
    operation: 'BackupLink',
    before: { cid: 'SAP-C-0001-0001' },
    after: { templateId: 1, templateName: 'INTERNET', bandwidthMbps: 100, customData: {} },
    effectiveDate: '2026-11-25',
    backupHops: [{ location: 'Cyber 1', deviceName: 'SW-BKP', portName: 'ge-0/0/1', description: '200M' }],
    workDetails: { location: 'Gedung A', description: 'Pasang router & backup link' },
    appliedAt: null,
  };
  const input = serviceWorkInput(change);
  assert.equal(input.backupHops.length, 1);
  assert.equal(input.workDetails.description, 'Pasang router & backup link');
  const summary = serviceWorkResolveMessage({ serviceWorkTypeLabel: 'Penambahan Backup Link & Perangkat', serviceChange: change });
  assert.match(summary, /1 hop ditambahkan ke topologi CID/);
  assert.match(summary, /SAP-C-0001-0001/);
});
