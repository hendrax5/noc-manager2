import {isColocation,isDarkFiber,isIonCloud,isNonCapacityProduct,readPairCount,readSpaceU,readLotCount} from '../services/productUnits.js';
/** Convert a server-owned snapshot into editable request fields, never its audit markers. */
export function serviceWorkInput(change) {
  if (!change || typeof change !== 'object') return {};
  if (!change.after) return {
    ...(change.bod?{bodStartAt:change.bod.startsAt,bodEndAt:change.bod.endsAt}:{}),
    targetTemplateId: change.targetTemplateId,
    bandwidthMbps: change.bandwidthMbps,
    ...(change.pairCount!==undefined?{pairCount:change.pairCount}:{}),
    ...(change.spaceU!==undefined?{spaceU:change.spaceU}:{}),
    ...(change.lotCount!==undefined?{lotCount:change.lotCount}:{}),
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
    ...(isIonCloud({name:change.after.templateName})?{lotCount:readLotCount({customData:change.after.customData})}:{}),
    effectiveDate: change.effectiveDate || '',
    reason: change.reason || '',
    targetCustomData: change.after.customData || {},
    ...(change.operation==='DataCenter'&&change.workDetails?{workDetails:change.workDetails}:{}),
    ...(change.operation==='BackupLink'?{...(change.workDetails?{workDetails:change.workDetails}:{}),...(Array.isArray(change.backupHops)?{backupHops:change.backupHops}:{})}:{}),
  };
}

/** RFS is a target date. Activation of a Pending circuit is a separate, scheduled step. */
export function rfsActivationNote(change) {
  if (!change) return '';
  if (change.operation === 'DataCenter' && change.registration === 'new')
    return `Layanan/CID baru diaktifkan otomatis pada RFS ${change.effectiveDate || '—'} (WIB), bukan oleh Resolve.`;
  if (change.operation === 'Installation')
    return `RFS ${change.effectiveDate || '—'} (WIB) adalah tanggal target; layanan Pending diaktifkan otomatis saat RFS tiba, bukan oleh Resolve.`;
  if (change.operation === 'DataCenter')
    return 'Pekerjaan Data Center dicatat tanpa mengubah produk, kapasitas, atau status layanan.';
  if (change.operation === 'BackupLink')
    return 'Detail backup link & penambahan perangkat dicatat di tiket tanpa mengubah produk, kapasitas utama, atau status layanan (hop opsional ditambahkan saat Resolve bila diisi).';
  if (change.operation === 'Terminate')
    return `Penonaktifan diterapkan otomatis ke Inventory saat Resolve. Tanggal terminasi ${change.effectiveDate || '—'} hanya catatan target.`;
  return 'Perubahan diterapkan otomatis ke Inventory saat Resolve. RFS hanya tanggal target, bukan penghalang Resolve.';
}

export function serviceWorkResolveMessage(ticket) {
  const change = ticket.serviceChange;
  if(change?.operation==='BOD') return change.bod?.restoredAt?'Bandwidth normal sudah dikembalikan. Selesaikan tiket BOD?':'Kembalikan bandwidth normal dan konfirmasi sebelum Resolve BOD.';
  if (!change || change.appliedAt) return '';
  if (change.operation === 'BackupLink') {
    const hopCount = Array.isArray(change.backupHops) ? change.backupHops.length : 0;
    return [
      `Resolve ${ticket.serviceWorkTypeLabel || 'Penambahan Backup Link & Perangkat'} pada CID ${change.before?.cid || 'terpilih'}?`,
      ...(hopCount ? [`Jalur Backup Link: ${hopCount} hop ditambahkan ke topologi CID`] : []),
      ...(change.workDetails?.description ? [`Detail: ${change.workDetails.description}`] : []),
      `RFS (target): ${change.effectiveDate || '—'}`,
      rfsActivationNote(change),
      'Resolve memerlukan konfirmasi pekerjaan telah dilaksanakan, tanggal selesai, dan bukti penyelesaian (link BA/EWO, foto, atau catatan).',
    ].join('\n');
  }
  const unitBased = isDarkFiber({name:change.before?.templateName})||isDarkFiber({name:change.after?.templateName})||isColocation({name:change.before?.templateName})||isColocation({name:change.after?.templateName})||isIonCloud({name:change.before?.templateName})||isIonCloud({name:change.after?.templateName})||isNonCapacityProduct({name:change.before?.templateName})||isNonCapacityProduct({name:change.after?.templateName});
  const colocationOnly = isColocation({name:change.before?.templateName})&&isColocation({name:change.after?.templateName});
  return [
    `Resolve ${ticket.serviceWorkTypeLabel || 'pekerjaan layanan'} pada CID ${change.before?.cid || 'terpilih'}?`,
    `Produk: ${change.before?.templateName || '—'} → ${change.after?.templateName || '—'}`,
    unitBased?`${colocationOnly?'Space':'Kapasitas'}: ${snapshotCapacity(change.before)} → ${snapshotCapacity(change.after)}`:`Kapasitas: ${change.before?.bandwidthMbps ?? '—'} → ${change.after?.bandwidthMbps ?? '—'} Mbps`,
    `Status layanan: ${change.before?.status || '—'} → ${change.after?.status || '—'}`,
    `RFS (target): ${change.effectiveDate || '—'}`,
    rfsActivationNote(change),
    'Resolve memerlukan konfirmasi pekerjaan telah dilaksanakan, tanggal selesai, dan bukti penyelesaian (link BA/EWO, foto, atau catatan).',
  ].join('\n');
}

export function snapshotCapacity(snapshot){
  if(isNonCapacityProduct({name:snapshot?.templateName})) return '—';
  if(isDarkFiber({name:snapshot?.templateName})) return (readPairCount({customData:snapshot?.customData})??'—')+' pair';
  if(isColocation({name:snapshot?.templateName})) return (readSpaceU({customData:snapshot?.customData})??'—')+' U';
  if(isIonCloud({name:snapshot?.templateName})) return (readLotCount({customData:snapshot?.customData})??'—')+' LOT';
  return (snapshot?.bandwidthMbps??'—')+' Mbps';
}
