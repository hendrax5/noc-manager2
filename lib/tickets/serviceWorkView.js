import {isColocation,isDarkFiber,readPairCount,readSpaceU} from '../services/productUnits.js';
/** Convert a server-owned snapshot into editable request fields, never its audit markers. */
export function serviceWorkInput(change) {
  if (!change || typeof change !== 'object') return {};
  if (!change.after) return {
    ...(change.bod?{bodStartAt:change.bod.startsAt,bodEndAt:change.bod.endsAt}:{}),
    targetTemplateId: change.targetTemplateId,
    bandwidthMbps: change.bandwidthMbps,
    ...(change.pairCount!==undefined?{pairCount:change.pairCount}:{}),
    ...(change.spaceU!==undefined?{spaceU:change.spaceU}:{}),
    effectiveDate: change.effectiveDate || '',
    reason: change.reason || '',
    targetCustomData: change.targetCustomData || {},
  };
  return {
    ...(change.bod?{bodStartAt:change.bod.startsAt,bodEndAt:change.bod.endsAt}:{}),
    targetTemplateId: change.after.templateId,
    bandwidthMbps: change.after.bandwidthMbps,
    ...(isDarkFiber({name:change.after.templateName})?{pairCount:readPairCount({customData:change.after.customData})}:{}),
    ...(isColocation({name:change.after.templateName})?{spaceU:readSpaceU({customData:change.after.customData})}:{}),
    effectiveDate: change.effectiveDate || '',
    reason: change.reason || '',
    targetCustomData: change.after.customData || {},
  };
}

export function serviceWorkResolveMessage(ticket) {
  const change = ticket.serviceChange;
  if(change?.operation==='BOD') return change.bod?.restoredAt?'Bandwidth normal sudah dikembalikan. Selesaikan tiket BOD?':'Kembalikan bandwidth normal dan konfirmasi sebelum Resolve BOD.';
  if (!change || change.appliedAt) return '';
  const unitBased = isDarkFiber({name:change.before?.templateName})||isDarkFiber({name:change.after?.templateName})||isColocation({name:change.before?.templateName})||isColocation({name:change.after?.templateName});
  const colocationOnly = isColocation({name:change.before?.templateName})&&isColocation({name:change.after?.templateName});
  return [
    `Resolve ${ticket.serviceWorkTypeLabel || 'pekerjaan layanan'} pada CID ${change.before?.cid || 'terpilih'}?`,
    `Produk: ${change.before?.templateName || '—'} → ${change.after?.templateName || '—'}`,
    unitBased?`${colocationOnly?'Space':'Kapasitas'}: ${snapshotCapacity(change.before)} → ${snapshotCapacity(change.after)}`:`Kapasitas: ${change.before?.bandwidthMbps ?? '—'} → ${change.after?.bandwidthMbps ?? '—'} Mbps`,
    `Status layanan: ${change.before?.status || '—'} → ${change.after?.status || '—'}`,
    `Tanggal efektif: ${change.effectiveDate || '—'}`,
    'Perubahan diterapkan otomatis ke Inventory. Pastikan pekerjaan telah dilaksanakan.',
  ].join('\n');
}

export function snapshotCapacity(snapshot){
  if(isDarkFiber({name:snapshot?.templateName})) return (readPairCount({customData:snapshot?.customData})??'—')+' pair';
  if(isColocation({name:snapshot?.templateName})) return (readSpaceU({customData:snapshot?.customData})??'—')+' U';
  return (snapshot?.bandwidthMbps??'—')+' Mbps';
}
