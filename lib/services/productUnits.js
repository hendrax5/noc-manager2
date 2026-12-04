import {CidValidationError} from './cid.js';
import {isBandwidthField} from './fields.js';
export const isDarkFiber=template=>/^DARKFIB(RE|ER)$/.test(String(template?.name||'').normalize('NFKC').toUpperCase().replace(/[^A-Z]/g,''));
export const isColocation=template=>/^COLOCATION$/.test(String(template?.name||'').normalize('NFKC').toUpperCase().replace(/[^A-Z]/g,''));
export const isIonCloud=template=>/^IONCLOUD$/.test(String(template?.name||'').normalize('NFKC').toUpperCase().replace(/[^A-Z]/g,''));
export const isNonCapacityProduct=template=>/^(PENGADAAN.*|MANAGED?SERVICES?)$/.test(String(template?.name||'').normalize('NFKC').toUpperCase().replace(/[^A-Z]/g,''));
export const isPairField=name=>/^(paircount|pairs?|jumlahpair|fiberpairs?)$/.test(String(name||'').toLowerCase().replace(/[^a-z]/g,''));
const valid=v=>['number','string'].includes(typeof v)&&String(v).trim()!==''&&Number.isSafeInteger(Number(v))&&Number(v)>0;
export function readPairCount(service){const d=service?.customData||{};if(Object.hasOwn(d,'pairCount'))return valid(d.pairCount)?Number(d.pairCount):null;const values=Object.entries(d).filter(([k])=>isPairField(k)).map(([,v])=>v);return values.length&&values.every(v=>valid(v)&&Number(v)===Number(values[0]))?Number(values[0]):null;}
export function darkFiberData(template,data={},current={}){
 if(!isDarkFiber(template))return data;
 const incoming=Object.entries(data).filter(([k])=>isPairField(k));
 const hasValue=incoming.some(([,v])=>v!=null&&String(v).trim()!==''&&v!=='-');
 const count=hasValue?readPairCount({customData:data}):readPairCount({customData:current})??1;
 if(count===null)throw new CidValidationError('Jumlah pair harus bilangan bulat minimal 1 pair.',400);
 return {...data,pairCount:count};
}
export const isSpaceField=name=>/^(colocation|spaceu?|rackunits?|jumlahu|unitu)$/.test(String(name||'').toLowerCase().replace(/[^a-z]/g,''));
const validSpace=v=>['number','string'].includes(typeof v)&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>0;
export function readSpaceU(service){
 const d=service?.customData||{};
 if(Object.hasOwn(d,'spaceU'))return validSpace(d.spaceU)?Number(d.spaceU):null;
 const values=Object.entries(d).filter(([k])=>isSpaceField(k)).map(([,v])=>v);
 return values.length&&values.every(v=>validSpace(v)&&Number(v)===Number(values[0]))?Number(values[0]):null;
}
export function colocationData(template,data={},current={}){
 if(!isColocation(template))return data;
 const incoming=Object.entries(data).filter(([k])=>k==='spaceU'||isSpaceField(k));
 const hasValue=incoming.some(([,v])=>v!=null&&String(v).trim()!==''&&v!=='-');
 const space=hasValue?readSpaceU({customData:data}):readSpaceU({customData:current});
 if(hasValue&&space===null)throw new CidValidationError('Space Colocation harus angka positif dalam satuan U.',400);
 const next={...data};
 delete next.bandwidthMbps;
 if(space!==null){next.spaceU=space;next.Colocation=space;}
 return next;
}
export const isLotField=name=>/^(lotcount|lots?|jumlahlot)$/.test(String(name||'').toLowerCase().replace(/[^a-z]/g,''));
const validLot=v=>['number','string'].includes(typeof v)&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Number(v)>0;
export function readLotCount(service){
 const d=service?.customData||{};
 if(Object.hasOwn(d,'lotCount'))return validLot(d.lotCount)?Number(d.lotCount):null;
 const values=Object.entries(d).filter(([k])=>isLotField(k)).map(([,v])=>v);
 return values.length&&values.every(v=>validLot(v)&&Number(v)===Number(values[0]))?Number(values[0]):null;
}
export function ionCloudData(template,data={},current={}){
 if(!isIonCloud(template))return data;
 const incoming=Object.entries(data).filter(([k])=>k==='lotCount'||isLotField(k));
 const hasValue=incoming.some(([,v])=>v!=null&&String(v).trim()!==''&&v!=='-');
 const lot=hasValue?readLotCount({customData:data}):readLotCount({customData:current});
 if(hasValue&&lot===null)throw new CidValidationError('Jumlah LOT ION CLOUD harus angka positif.',400);
 const next={...data};
 delete next.bandwidthMbps;
 if(lot!==null){next.lotCount=lot;next.LOT=lot;}
 return next;
}
export function nonCapacityData(template,data={}){
 if(!isNonCapacityProduct(template))return data;
 const next={...data};
 for(const key of Object.keys(next)){
  if(key==='bandwidthMbps'||key==='bandwidthGbps'||key==='pairCount'||key==='spaceU'||key==='lotCount'||isBandwidthField(key)||isPairField(key)||isSpaceField(key)||isLotField(key))delete next[key];
 }
 return next;
}
