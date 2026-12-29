import { normalizeCid, getServiceCid, CidValidationError } from './cid.js';
import { parseCircuitIdentifier } from './circuitIdentifier.js';
import {recordActivity} from '../activity/recordActivity.js';

export function rawServiceCodes(service) {
  const legacy = Object.entries(service.customData || {}).filter(([key])=>/^(cid|sid|id layanan|service id|circuit\s*id)$/i.test(key.trim())).map(([,value])=>value);
  return [...new Set([service.cid,...legacy,...(service.identifiers || []).map(item=>item.code)].filter(value=>typeof value==='string'&&value.trim()).map(normalizeCid))];
}
export function serviceCodes(service) {
  const primary=normalizeCid(service.cid);
  const legacy=rawServiceCodes({...service,cid:null,identifiers:[]});
  return [...new Set([...(primary?[primary]:legacy.length===1?legacy:[]),...(service.identifiers||[]).map(item=>normalizeCid(item.code))])];
}
export const unconfirmedServiceCodes=service=>rawServiceCodes(service).filter(code=>!serviceCodes(service).includes(code));
export async function lockCircuitCodes(tx, codes) {
  for (const code of [...new Set(codes.map(normalizeCid).filter(Boolean))].sort()) await tx.$queryRaw`SELECT 'locked'::text AS locked FROM pg_advisory_xact_lock(hashtext(${`circuit-code:${code}`}))`;
}
export async function resolveCircuitIdentifier(db, value) {
  const code = normalizeCid(value);
  if (!code) return {status:'missing'};
  const [services,identifiers] = await Promise.all([
    db.service.findMany({select:{id:true,cid:true,customData:true}}),
    db.serviceIdentifier ? db.serviceIdentifier.findMany({where:{code},select:{serviceId:true,code:true}}) : [],
  ]);
  if(services.some(service=>unconfirmedServiceCodes(service).includes(code)&&!identifiers.some(item=>item.code===code&&item.serviceId===service.id)))return{status:'conflict'};
  const ids = new Set([...services.filter(service=>serviceCodes(service).includes(code)).map(service=>service.id),...identifiers.filter(item=>item.code===code).map(item=>item.serviceId)]);
  return ids.size > 1 ? {status:'conflict'} : ids.size === 1 ? {status:'matched',serviceId:[...ids][0]} : {status:'missing'};
}
/** Caller owns the transaction; registration never changes Service inventory version. */
export async function registerCircuitIdentifier(tx, {serviceId,code:input,sourceTicketId=null,actorId=null,source='system'}) {
  const code=normalizeCid(input);
  if (!code) throw new CidValidationError('Kode layanan wajib diisi.');
  await lockCircuitCodes(tx,[code]);
  const resolution=await resolveCircuitIdentifier(tx,code);
  if (resolution.status==='conflict'||(resolution.serviceId&&resolution.serviceId!==serviceId)) throw new CidValidationError('Kode sudah digunakan layanan lain.',409);
  const existing=await tx.serviceIdentifier.findMany({where:{code}});
  if (existing.some(item=>item.code===code&&item.serviceId===serviceId)) return existing.find(item=>item.code===code);
  const registered=await tx.serviceIdentifier.create({data:{serviceId,code,originalCode:input,family:parseCircuitIdentifier(code)?.family||'manual',sourceTicketId,actorId}});
  await recordActivity(tx,{actorId,source,type:'circuit.linked',entityType:'service',entityId:serviceId,ticketId:sourceTicketId,idempotencyKey:'circuit-identifier:'+registered.id,after:{cid:code}});
  return registered;
}
/** Caller owns the transaction; unlinks a non-canonical alias so the code can be reused. */
export async function releaseCircuitIdentifier(tx, {serviceId,code:input,actorId=null,source='human'}) {
  const code=normalizeCid(input);
  if (!code) throw new CidValidationError('Kode layanan wajib diisi.',400);
  await lockCircuitCodes(tx,[code]);
  await tx.$queryRaw`SELECT id FROM "Service" WHERE id = ${serviceId} FOR UPDATE`;
  const service=await tx.service.findUnique({where:{id:serviceId},select:{id:true,cid:true,customData:true}});
  if (!service) throw new CidValidationError('Layanan tidak ditemukan.',404);
  if (normalizeCid(getServiceCid(service))===code) {
    throw new CidValidationError('CID aktif tidak dapat dilepas. Ubah CID utama layanan terlebih dahulu.',409);
  }
  const legacyCodes=rawServiceCodes({...service,cid:null,identifiers:[]});
  if (legacyCodes.includes(code)) {
    throw new CidValidationError('Kode masih tersimpan pada field CID lama layanan. Bersihkan atau ubah field tersebut terlebih dahulu.',409);
  }
  const existing=await tx.serviceIdentifier.findFirst({where:{serviceId,code}});
  if (!existing) throw new CidValidationError('Kode lama tidak ditemukan pada layanan ini.',404);
  await tx.serviceIdentifier.delete({where:{id:existing.id}});
  await recordActivity(tx,{actorId,source,type:'circuit.unlinked',entityType:'service',entityId:serviceId,idempotencyKey:'circuit-identifier-unlinked:'+existing.id,before:{cid:code},after:{cid:null}});
  return {serviceId,code,releasedId:existing.id};
}
