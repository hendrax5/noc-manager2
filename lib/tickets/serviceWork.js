import {isColocation,isDarkFiber,isIonCloud,isNonCapacityProduct,isPairField,isSpaceField,isLotField,readPairCount,readSpaceU,readLotCount,colocationData,darkFiberData,ionCloudData,nonCapacityData} from '../services/productUnits.js';
import {recordActivity} from '../activity/recordActivity.js';
import {minimumBandwidthGbps} from '../services/productBandwidth.js';
import {isBandwidthField,capacityCustomData,isPlaceholderField} from '../services/fields.js';
import { gbpsToMbps, parseBodPeriod } from './bandwidth.js';
import { getServiceCid } from '../services/cid.js';
import { readServiceBandwidthMbps } from '../services/capacity.js';
import { adoptServiceCapacity, describeCapacityCandidates } from '../services/capacityHistory.js';
import { jakartaDate, isDateOnly } from '../services/rfsActivation.js';
export const SERVICE_WORK_OPERATIONS = ['Installation','Upgrade','Downgrade','Change','Terminate','BOD','DataCenter','BackupLink'];
const MAX_BACKUP_HOPS = 20;
function parseWorkDetails(raw, locationLabel = 'Lokasi pekerjaan Data Center') {
  if (!object(raw)) fail(`Detail ${locationLabel.toLowerCase()} wajib diisi.`);
  const details = {
    location: String(raw.location || '').trim(),
    description: String(raw.description || '').trim(),
    endpointFrom: String(raw.endpointFrom || '').trim(),
    endpointTo: String(raw.endpointTo || '').trim(),
    technical: String(raw.technical || '').trim(),
  };
  if (!details.location) fail(`${locationLabel} wajib diisi.`);
  if (!details.description) fail('Detail pekerjaan wajib diisi.');
  if (Object.values(details).some(value => value.length > 2000)) fail('Detail pekerjaan maksimal 2000 karakter per field.');
  return details;
}
function parseWorkDetailsOptional(raw) {
  if (!object(raw)) fail('Detail pekerjaan tidak valid.');
  const details = {
    location: String(raw.location || '').trim(),
    description: String(raw.description || '').trim(),
    endpointFrom: String(raw.endpointFrom || '').trim(),
    endpointTo: String(raw.endpointTo || '').trim(),
    technical: String(raw.technical || '').trim(),
  };
  if (Object.values(details).some(value => value.length > 2000)) fail('Detail pekerjaan maksimal 2000 karakter per field.');
  return Object.values(details).some(Boolean) ? details : null;
}
function parseBackupHops(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) fail('Daftar hop backup link harus berupa array.');
  if (raw.length > MAX_BACKUP_HOPS) fail(`Maksimal ${MAX_BACKUP_HOPS} hop backup link per tiket.`);
  return raw.map((hop, idx) => {
    if (!object(hop)) fail(`Data hop backup link #${idx + 1} tidak valid.`);
    const location = String(hop.location || '').trim();
    const deviceName = String(hop.deviceName || '').trim();
    const portName = String(hop.portName || '').trim();
    const description = String(hop.description || '').trim();
    if (!location || !deviceName || !portName) {
      fail(`Hop backup link #${idx + 1} wajib mengisi Location, Device, dan Port.`);
    }
    if (location.length > 200 || deviceName.length > 200 || portName.length > 200 || description.length > 500) {
      fail(`Panjang teks hop backup link #${idx + 1} melebihi batas.`);
    }
    return { location, deviceName, portName, description };
  });
}
export class ServiceWorkError extends Error { constructor(message, status=400) { super(message); this.status=status; } }
const fail = (message, status) => { throw new ServiceWorkError(message,status); };
const stable = value => JSON.stringify(value, function(key, v) { return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v; });
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const id = value => { const n=Number(value); if (!['number','string'].includes(typeof value)||!/^\d+$/.test(String(value))||!Number.isSafeInteger(n)||n<1) fail('ID pekerjaan/produk tidak valid.'); return n; };
export function serviceWorkInputChanged(body) { return Object.hasOwn(body,'serviceChange') || Object.hasOwn(body,'serviceWorkTypeId'); }
export function snapshotService(service) { return { serviceId:service.id, cid:getServiceCid(service),templateId:service.templateId,templateName:service.template?.name || '',status:service.status,bandwidthMbps:readServiceBandwidthMbps(service),customData:service.customData || {},updatedAt:new Date(service.updatedAt).toISOString() }; }
export function serviceTemplateFields(template) {
 let fields=template?.fields;
 if(typeof fields==='string') { try { fields=JSON.parse(fields); } catch { fail('Definisi field produk tidak valid. Hubungi Admin.'); } }
 if(fields==null) return [];
 if(!Array.isArray(fields)) fail('Definisi field produk tidak valid. Hubungi Admin.');
 return fields.filter(field=>field&&typeof field.name==='string'&&!isPlaceholderField(field.name));
}
function validateFields(template, data) {
 const fields=serviceTemplateFields(template);
 for(const field of fields) {
  if(isDarkFiber(template)&&(isBandwidthField(field.name)||isPairField(field.name)))continue;
  if(isColocation(template)&&(isBandwidthField(field.name)||isSpaceField(field.name)))continue;
  if(isIonCloud(template)&&(isBandwidthField(field.name)||isLotField(field.name)))continue;
  if(isNonCapacityProduct(template)&&(isBandwidthField(field.name)||isPairField(field.name)||isSpaceField(field.name)||isLotField(field.name)))continue;
  if(isBandwidthField(field.name)){if(field.required&&readServiceBandwidthMbps({customData:data})===null)fail('Bandwidth canonical wajib diisi.');continue;}
  const v=data[field.name];
  if(field.required && (v===undefined||v===null||String(v).trim()==='')) fail(`Field produk wajib: ${field.name}`);
  if(v===undefined||v===null||v==='') continue;
  if(!['string','number','boolean'].includes(typeof v)) fail(`Nilai field produk tidak valid: ${field.name}`);
  if(field.type==='number' && (typeof v==='boolean'||!Number.isFinite(Number(v)))) fail(`Field produk harus angka: ${field.name}`);
  if(field.type==='date') validateDate(v);
  if(field.type==='select') {
   const options=Array.isArray(field.options)?field.options:typeof field.options==='string'?field.options.split(/[,\n]/).map(s=>s.trim()).filter(Boolean):[];
   if(options.length&&!options.includes(String(v))) fail(`Pilihan field produk tidak valid: ${field.name}`);
  }
 }
}
function validateDate(value) { if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value) fail('Tanggal efektif tidak valid.'); }
export async function prepareServiceWork(db, body, existing=null) {
 const workType=body.workType ?? existing?.workType;
 const linksChanged=Object.hasOwn(body,'serviceIds') && (!Array.isArray(body.serviceIds)||JSON.stringify(body.serviceIds.map(Number))!==JSON.stringify((existing?.services||[]).map(s=>s.id)));
 const touched=serviceWorkInputChanged(body)||linksChanged||(Object.hasOwn(body,'workType')&&body.workType!==existing?.workType);
 if(existing?.serviceChange?.appliedAt && touched) fail('Perubahan layanan yang telah diterapkan tidak dapat diubah.');
 if(workType!=='ServiceWork') { if(serviceWorkInputChanged(body)) fail('Detail pekerjaan layanan membutuhkan klasifikasi Pekerjaan Layanan.'); return {data:existing?.workType==='ServiceWork'?{serviceWorkTypeId:null,serviceWorkTypeLabel:null,serviceChange:null}:{}}; }
 if(existing&&!touched) return {data:{}};
 const master=await db.serviceWorkType.findUnique({where:{id:id(body.serviceWorkTypeId ?? existing?.serviceWorkTypeId)}});
 const retainedMaster=existing?.workType==='ServiceWork'&&existing.serviceWorkTypeId===master?.id&&existing.serviceChange?.operation===master?.operation;
 if(!master||(!master.active&&!retainedMaster)||!SERVICE_WORK_OPERATIONS.includes(master.operation)) fail('Pilih jenis pekerjaan layanan aktif.');
 const ids=body.serviceIds ?? existing?.services?.map(s=>s.id);
 if(!Array.isArray(ids)||ids.length!==1) fail('Pekerjaan layanan wajib tepat satu CID.');
 const serviceRow=await db.service.findUnique({where:{id:id(ids[0])},include:{template:true}});
 if(!serviceRow||!getServiceCid(serviceRow)) fail('Layanan/CID tidak valid.');
 let service=serviceRow;
 let incoming=body.serviceChange ?? (existing?.serviceChange ? { targetTemplateId:existing.serviceChange.after.templateId,bandwidthMbps:existing.serviceChange.after.bandwidthMbps,pairCount:existing.serviceChange.after.customData?.pairCount,spaceU:existing.serviceChange.after.customData?.spaceU,lotCount:existing.serviceChange.after.customData?.lotCount,effectiveDate:existing.serviceChange.effectiveDate,reason:existing.serviceChange.reason,targetCustomData:existing.serviceChange.after.customData,workDetails:existing.serviceChange.workDetails,backupHops:existing.serviceChange.backupHops }:null);
 if(!object(incoming)) fail('Detail perubahan layanan wajib diisi.');
 const allowed=['targetTemplateId','bandwidthMbps','bandwidthGbps','effectiveDate','reason','targetCustomData','bodStartAt','bodEndAt','pairCount','spaceU','lotCount','workDetails','backupHops'];
 if(Object.keys(incoming).some(k=>!allowed.includes(k))) fail('Snapshot dan penanda penerapan hanya dapat ditulis server.');
 let bod=null;
 if(master.operation==='BOD'){
  const period=parseBodPeriod(incoming.bodStartAt||existing?.serviceChange?.bod?.startsAt,incoming.bodEndAt||existing?.serviceChange?.bod?.endsAt);
  bod={startsAt:period.startsAt.toISOString(),endsAt:period.endsAt.toISOString(),durationMinutes:period.durationMinutes};
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(period.startsAt);
  incoming={...incoming,effectiveDate:date};
  if(service.status!=='Active')fail('BOD hanya untuk layanan aktif.');
 }
 if(incoming.bandwidthGbps!==undefined&&incoming.bandwidthGbps!==''){
  const converted=gbpsToMbps(incoming.bandwidthGbps);
  if(incoming.bandwidthMbps!==undefined&&Number(incoming.bandwidthMbps)!==converted)fail('Unit bandwidth bertentangan.');
  incoming={...incoming,bandwidthMbps:converted};
 }
 validateDate(incoming.effectiveDate);
 if(master.operation==='DataCenter'){
  const details=parseWorkDetails(incoming.workDetails,'Lokasi pekerjaan Data Center');
  const stored=existing?.serviceChange;
  // A Data Center ticket may register the circuit it works on (new rack/cross connect).
  // The marker is server-owned: only the request that created the ticket (no existing
  // ticket) can set it, and it stays bound to the service it registered.
  const pendingRegistration=stored?.operation==='DataCenter'&&stored.registration==='new'&&!stored.appliedAt;
  if(pendingRegistration&&Number(stored.before?.serviceId)!==Number(service.id))fail('CID yang didaftarkan tiket ini tidak dapat diganti sebelum pekerjaan selesai. Selesaikan tiket ini atau buat tiket baru.',409);
  const before=snapshotService(service);
  // prepareInstallationTicket creates that service as Pending; the RFS sweep activates it.
  const registered=existing?pendingRegistration:Boolean(body.installation);
  if(registered)validateFields(service.template,before.customData);
  // Resolve records the completion evidence only. Activation is owned by the RFS sweep
  // (Service.plannedActiveAt), so this snapshot never flips the circuit status.
  const after={...before};
  return {data:{serviceWorkTypeId:master.id,serviceWorkTypeLabel:existing?.serviceWorkTypeId===master.id?(existing.serviceWorkTypeLabel||master.name):master.name,serviceChange:{before,after,operation:'DataCenter',effectiveDate:incoming.effectiveDate,workDetails:details,reason:'',...(registered?{registration:'new'}:{}),appliedAt:null}}};
 }
 if(master.operation==='BackupLink'){
  const details=incoming.workDetails?parseWorkDetailsOptional(incoming.workDetails):null;
  const backupHops=parseBackupHops(incoming.backupHops);
  const before=snapshotService(service);
  const after={...before};
  return {data:{serviceWorkTypeId:master.id,serviceWorkTypeLabel:existing?.serviceWorkTypeId===master.id?(existing.serviceWorkTypeLabel||master.name):master.name,serviceChange:{before,after,operation:'BackupLink',effectiveDate:incoming.effectiveDate,...(details?{workDetails:details}:{}),backupHops,reason:'',appliedAt:null}}};
 }
 if(incoming.reason!==undefined && (typeof incoming.reason!=='string'||incoming.reason.length>2000)) fail('Alasan maksimal 2000 karakter.');
 const template=await db.serviceTemplate.findUnique({where:{id:incoming.targetTemplateId!==undefined&&incoming.targetTemplateId!==null&&incoming.targetTemplateId!=='' ? id(incoming.targetTemplateId):service.templateId}});
 if(!template||(!template.active&&!(master.operation==='Terminate'&&template.id===service.templateId))) fail('Produk tujuan tidak aktif/tidak tersedia.');
 if(['Upgrade','Downgrade','BOD'].includes(master.operation)&&template.id!==service.templateId) fail('Upgrade/Downgrade harus memakai produk yang sama. Gunakan Perubahan Layanan untuk mengganti produk.');
 const fiber=isDarkFiber(template),colo=isColocation(template),cloud=isIonCloud(template),nonCap=isNonCapacityProduct(template);
 if(fiber&&master.operation==='BOD')fail('BOD bandwidth tidak berlaku untuk DARKFIBER dengan satuan pair.');
 if(colo&&master.operation==='BOD')fail('BOD bandwidth tidak berlaku untuk Colocation dengan satuan U.');
 if(cloud&&master.operation==='BOD')fail('BOD bandwidth tidak berlaku untuk ION CLOUD dengan satuan LOT.');
 if((nonCap||isNonCapacityProduct(service.template))&&['Upgrade','Downgrade','BOD'].includes(master.operation))fail('Upgrade, Downgrade, dan BOD tidak berlaku untuk produk pengadaan / managed service tanpa kapasitas.');
 // Upgrade/Downgrade/BOD need the current capacity. When the inventory value is
 // missing, adopt it from the CID's ticket history only if the evidence is
 // unambiguous; otherwise fail with the candidates an operator must review.
 if(!fiber&&!colo&&!cloud&&!nonCap&&['Upgrade','Downgrade','BOD'].includes(master.operation)&&readServiceBandwidthMbps(service)===null){
  const adoption=await adoptServiceCapacity(db,service);
  if(adoption.service)service=adoption.service;
  else if(adoption.resolution.status==='ambiguous')fail(`Kapasitas saat ini belum diketahui di Inventory. Kandidat dari riwayat tiket: ${describeCapacityCandidates(adoption.resolution.candidates)}. Perbaiki kapasitas layanan di Assets & Services.`);
  else fail('Kapasitas saat ini belum diketahui; periksa Inventory.');
 }
 const before=snapshotService(service);
 if(!fiber&&!colo&&!cloud&&!nonCap&&(isDarkFiber(service.template)||isColocation(service.template)||isIonCloud(service.template)||isNonCapacityProduct(service.template))&&master.operation!=='Terminate'&&(incoming.bandwidthMbps==null||incoming.bandwidthMbps===''))fail('Bandwidth produk tujuan wajib diisi; satuan non-bandwidth tidak dikonversi menjadi bandwidth.');
 let bandwidth=before.bandwidthMbps;
 if(incoming.bandwidthMbps!==undefined&&incoming.bandwidthMbps!==null&&incoming.bandwidthMbps!=='') { bandwidth=Number(incoming.bandwidthMbps); if(!['number','string'].includes(typeof incoming.bandwidthMbps)||!Number.isFinite(bandwidth)||bandwidth<=0) fail('Kapasitas Mbps harus angka positif.'); }
 if(master.operation!=='Terminate'&&minimumBandwidthGbps(template)===10&&!(bandwidth>=10000))fail('OPEN PORT minimal 10 Gbps.');
 if(!fiber&&!colo&&!cloud&&!nonCap&&master.operation==='Installation'&&bandwidth===null) fail('Kapasitas instalasi wajib diisi dalam Mbps.');
 if(!fiber&&!colo&&!cloud&&!nonCap&&['Upgrade','Downgrade','BOD'].includes(master.operation)) {
 if(before.bandwidthMbps===null||bandwidth===null) fail('Kapasitas saat ini belum diketahui; periksa Inventory.');
 if(['Upgrade','BOD'].includes(master.operation)&&bandwidth<=before.bandwidthMbps) fail('Upgrade harus menaikkan kapasitas.');
 if(master.operation==='Downgrade'&&bandwidth>=before.bandwidthMbps) fail('Downgrade harus menurunkan kapasitas.');
 }
 if(incoming.targetCustomData!==undefined&&!object(incoming.targetCustomData)) fail('Field produk tidak valid.');
 const extras=incoming.targetCustomData||{};
 const fields=serviceTemplateFields(template);
 const allowedFields=new Set(fields.map(f=>f.name));
 for(const key of Object.keys(extras)) {
  if(isPlaceholderField(key))continue;
  if(/^(cid|sid|id layanan|service id|circuit\s*id)$/i.test(key.trim())&&stable(extras[key])!==stable(before.customData[key])) fail('CID circuit tidak dapat diubah melalui pekerjaan layanan.');
  if(!allowedFields.has(key)&&key!=='bandwidthMbps'&&!isPairField(key)&&!isSpaceField(key)&&key!=='spaceU'&&!isLotField(key)&&key!=='lotCount'&&stable(extras[key])!==stable(before.customData[key])) fail(`Field produk tidak diizinkan: ${key}`);
  if(['__proto__','constructor','prototype'].includes(key)) fail('Field tidak valid.');
 }
 let customData=master.operation==='Terminate'?{...before.customData}:{...before.customData,...extras,...(bandwidth===null?{}:{bandwidthMbps:bandwidth})};
 if(fiber&&master.operation!=='Terminate'){customData=darkFiberData(template,{...customData,...(incoming.pairCount===undefined?{}:{pairCount:incoming.pairCount})});bandwidth=null;const oldPairs=readPairCount(service);if(['Upgrade','Downgrade'].includes(master.operation)){if(oldPairs===null)fail('Jumlah pair saat ini belum diketahui; periksa Inventory.');if(master.operation==='Upgrade'&&customData.pairCount<=oldPairs)fail('Upgrade harus menambah jumlah pair.');if(master.operation==='Downgrade'&&customData.pairCount>=oldPairs)fail('Downgrade harus mengurangi jumlah pair.');}}
 if(colo&&master.operation!=='Terminate'){customData=colocationData(template,{...customData,...(incoming.spaceU===undefined?{}:{spaceU:incoming.spaceU})});bandwidth=null;const newSpace=readSpaceU({customData});if(master.operation==='Installation'&&newSpace===null)fail('Space Colocation wajib diisi dalam satuan U.');if(['Upgrade','Downgrade'].includes(master.operation)){const oldSpace=readSpaceU(service);if(oldSpace===null||newSpace===null)fail('Space Colocation saat ini belum diketahui; periksa Inventory.');if(master.operation==='Upgrade'&&newSpace<=oldSpace)fail('Upgrade harus menambah space (U).');if(master.operation==='Downgrade'&&newSpace>=oldSpace)fail('Downgrade harus mengurangi space (U).');}}
 if(cloud&&master.operation!=='Terminate'){customData=ionCloudData(template,{...customData,...(incoming.lotCount===undefined?{}:{lotCount:incoming.lotCount})});bandwidth=null;const newLot=readLotCount({customData});if(master.operation==='Installation'&&newLot===null)fail('Jumlah LOT ION CLOUD wajib diisi.');if(['Upgrade','Downgrade'].includes(master.operation)){const oldLot=readLotCount(service);if(oldLot===null||newLot===null)fail('Jumlah LOT saat ini belum diketahui; periksa Inventory.');if(master.operation==='Upgrade'&&newLot<=oldLot)fail('Upgrade harus menambah jumlah LOT.');if(master.operation==='Downgrade'&&newLot>=oldLot)fail('Downgrade harus mengurangi jumlah LOT.');}}
 if(nonCap&&master.operation!=='Terminate'){customData=nonCapacityData(template,customData);bandwidth=null;}
 if(!fiber&&!colo&&!cloud&&!nonCap&&master.operation!=='Terminate'&&bandwidth!==null)Object.assign(customData,capacityCustomData(customData,bandwidth));
 if(master.operation==='Terminate' && (template.id!==before.templateId||bandwidth!==before.bandwidthMbps||stable(customData)!==stable(before.customData))) fail('Terminasi hanya menonaktifkan layanan; perubahan produk/kapasitas harus melalui tiket terpisah.');
 if(master.operation!=='Terminate') validateFields(template,customData);
 const after={...before,templateId:template.id,templateName:template.name,status:master.operation==='Terminate'?'Terminated':before.status,bandwidthMbps:bandwidth,customData};
 if(master.operation==='Terminate'&&!incoming.reason?.trim()) fail('Alasan terminasi wajib diisi.');
 return {data:{serviceWorkTypeId:master.id,serviceWorkTypeLabel:existing?.serviceWorkTypeId===master.id?(existing.serviceWorkTypeLabel||master.name):master.name,serviceChange:{before,after,operation:master.operation,effectiveDate:incoming.effectiveDate,reason:incoming.reason?.trim()||'',...(bod?{bod}:{}),appliedAt:null}}};
}
const withoutActivation=snapshot=>({serviceId:snapshot?.serviceId,cid:snapshot?.cid,templateId:snapshot?.templateId,bandwidthMbps:snapshot?.bandwidthMbps,customData:snapshot?.customData});
// Activating a Pending installation at its RFS instant is not an Inventory conflict:
// everything except status/updatedAt must still match the ticket snapshot.
const sameExceptActivation=(service,before)=>Boolean(service&&before)&&stable(withoutActivation(snapshotService(service)))===stable(withoutActivation(before));
/** Resolve evidence: an explicit confirmation, the real finish date and a proof link/note. */
export function validateCompletion(completion,now=new Date()){
 const today=jakartaDate(now);
 if(!object(completion)||completion.confirmed!==true)fail('Konfirmasi pekerjaan telah dilaksanakan wajib dicentang sebelum Resolve.');
 if(!isDateOnly(completion.finishedAt))fail('Tanggal selesai pekerjaan wajib diisi (YYYY-MM-DD).');
 if(completion.finishedAt>today)fail('Tanggal selesai pekerjaan tidak boleh di masa depan.');
 if(typeof completion.evidence!=='string'||!completion.evidence.trim())fail('Bukti penyelesaian (link BA/EWO, foto, atau catatan) wajib diisi.');
 const evidence=completion.evidence.trim();
 if(evidence.length>4000)fail('Bukti penyelesaian maksimal 4000 karakter.');
 return {confirmed:true,finishedAt:completion.finishedAt,evidence,confirmedAt:now.toISOString()};
}
export async function applyServiceWork(db,ticket,actorId,now=new Date(),completionInput=null) {
 const change=ticket.serviceChange;
 if(change?.operation==='DataCenter'){
  if(change.appliedAt)return {serviceChange:change,applied:false};
  const completion=validateCompletion(completionInput,now);
  if(ticket.services?.length!==1||ticket.services[0].id!==change.before?.serviceId)fail('Relasi CID tidak sesuai snapshot.',409);
  const service=await db.service.findUnique({where:{id:change.before.serviceId},include:{template:true}});
  if(!service)fail('Layanan/CID tidak tersedia.',409);
  if(change.registration==='new'&&!['Pending','Active'].includes(service.status))fail(`Layanan CID berstatus ${service.status||'tidak diketahui'}; periksa Inventory sebelum Resolve.`,409);
  // RFS is a target, not a gate. Activation belongs to the RFS sweep (Service.plannedActiveAt),
  // so Resolve records completion and never flips the registered circuit status. Tickets opened
  // before the RFS plan existed keep the legacy behaviour: their Pending circuit still activates
  // here so an in-flight registration is not stranded without a target date.
  let after={...(change.after||change.before)};
  if(change.registration==='new'&&service.status==='Pending'&&!service.plannedActiveAt){
   const activation=await db.service.updateMany({where:{id:service.id,status:'Pending'},data:{status:'Active'}});
   if(activation.count===1){
    after={...after,status:'Active'};
    await recordActivity(db,{actorId,source:'system',type:'service.activated_from_datacenter',entityType:'service',entityId:service.id,ticketId:ticket.id,idempotencyKey:'datacenter-activation:'+ticket.id,before:{status:'Pending'},after:{status:'Active'}});
   }
  }
  await recordActivity(db,{actorId,source:'human',type:'datacenter.work_completed',entityType:'service',entityId:service.id,ticketId:ticket.id,idempotencyKey:'datacenter-completion:'+ticket.id,before:{},after:{status:'Pekerjaan Data Center selesai'}});
  return {applied:true,serviceChange:{...change,after,completion:{...completion,confirmedBy:actorId},appliedAt:now.toISOString(),appliedBy:actorId}};
 }
 if(change?.operation==='BackupLink'){
  if(change.appliedAt)return {serviceChange:change,applied:false};
  const completion=validateCompletion(completionInput,now);
  if(ticket.services?.length!==1||ticket.services[0].id!==change.before?.serviceId)fail('Relasi CID tidak sesuai snapshot.',409);
  await db.$queryRaw`SELECT id FROM "Service" WHERE id = ${change.before.serviceId} FOR UPDATE`;
  const service=await db.service.findUnique({where:{id:change.before.serviceId},include:{template:true}});
  if(!service)fail('Layanan/CID tidak tersedia.',409);
  const backupHops=Array.isArray(change.backupHops)?change.backupHops:[];
  if(backupHops.length&&db.circuitHop){
   const lastHop=await db.circuitHop.findMany({where:{serviceId:service.id},select:{orderIndex:true},orderBy:{orderIndex:'desc'},take:1});
   const startIndex=lastHop.length?Number(lastHop[0].orderIndex)+1:0;
   await db.circuitHop.createMany({data:backupHops.map((h,idx)=>({serviceId:service.id,orderIndex:startIndex+idx,pathRole:'backup',location:h.location,deviceName:h.deviceName,portName:h.portName,description:h.description||null}))});
  }
  await recordActivity(db,{actorId,source:'human',type:'service.backup_link_added',entityType:'service',entityId:service.id,ticketId:ticket.id,idempotencyKey:'backup-link-completion:'+ticket.id,before:{},after:{status:backupHops.length?`Backup link (+${backupHops.length} hop) & perangkat`:'Backup link & perangkat dicatat'}});
  return {applied:true,serviceChange:{...change,after:snapshotService(service),addedHopCount:backupHops.length,completion:{...completion,confirmedBy:actorId},appliedAt:now.toISOString(),appliedBy:actorId}};
 }
 if(change?.operation==='BOD'){
 const window=await db.bodWindow.findUnique({where:{ticketId:ticket.id}});
 if(!window?.restoredAt)fail('Konfirmasi pengembalian bandwidth normal sebelum Resolve BOD.',409);
 return {serviceChange:change,applied:false};
 }
 if(change?.appliedAt) return {serviceChange:change,applied:false};
 if(!change?.before||!change?.after) fail('Snapshot pekerjaan layanan tidak tersedia.');
 const completion=validateCompletion(completionInput,now);
 if(['Upgrade','Downgrade'].includes(change.operation)&&change.after.templateId!==change.before.templateId) fail('Upgrade/Downgrade tidak dapat mengganti produk. Tinjau tiket sebagai Perubahan Layanan sebelum Resolve.',409);
 const master=await db.serviceWorkType.findUnique({where:{id:ticket.serviceWorkTypeId}});
 if(!master||master.operation!==change.operation) fail('Jenis pekerjaan tidak tersedia atau berubah.');
 if(ticket.services?.length!==1||ticket.services[0].id!==change.before.serviceId) fail('Relasi CID tidak sesuai snapshot.',409);
 await db.$queryRaw`SELECT id FROM "Service" WHERE id = ${change.before.serviceId} FOR UPDATE`;
 if(db.bodWindow&&await db.bodWindow.findFirst({where:{serviceId:change.before.serviceId,activatedAt:{not:null},restoredAt:null,cancelledAt:null}}))fail('Kembalikan bandwidth BOD aktif sebelum pekerjaan lain pada CID ini.',409);
 const service=await db.service.findUnique({where:{id:change.before.serviceId},include:{template:true}});
 if(!service) fail('Inventory telah berubah. Tinjau ulang pekerjaan sebelum Resolve.',409);
 // A Pending installation may already have been activated by the RFS sweep; that is the
 // only tolerated difference, and it must not push the status back down.
 const activatedByRfs=change.operation==='Installation'&&service.status==='Active'&&change.before.status!=='Active'&&sameExceptActivation(service,change.before);
 if(!activatedByRfs&&stable(snapshotService(service))!==stable(change.before)) fail('Inventory telah berubah. Tinjau ulang pekerjaan sebelum Resolve.',409);
 const template=await db.serviceTemplate.findUnique({where:{id:change.after.templateId}});
 if(!template||(!template.active&&change.operation!=='Terminate')) fail('Produk tujuan tidak aktif/tidak tersedia.');
 if(change.operation!=='Terminate') validateFields(template,change.after.customData);
 const nextStatus=activatedByRfs?service.status:change.after.status;
 const result=await db.service.updateMany({where:{id:service.id,updatedAt:service.updatedAt},data:{templateId:change.after.templateId,status:nextStatus,customData:change.after.customData}});
 if(result.count!==1) fail('Inventory telah berubah. Tinjau ulang pekerjaan sebelum Resolve.',409);
 const updated=await db.service.findUnique({where:{id:service.id},include:{template:true}});
 await recordActivity(db,{actorId,source:'system',type:'service.applied_from_ticket',entityType:'service',entityId:service.id,ticketId:ticket.id,before:service,after:updated});
 return {applied:true,serviceChange:{...change,after:snapshotService(updated),completion:{...completion,confirmedBy:actorId},appliedAt:now.toISOString(),appliedBy:actorId}};
}
