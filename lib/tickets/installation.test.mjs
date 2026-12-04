import test from 'node:test';import assert from 'node:assert/strict';
import {prepareInstallationTicket} from './installation.js';
test('customer based installation registers Pending service within caller transaction',async()=>{
 let serviceData;
 const db={$queryRaw:async()=>[],serviceWorkType:{findUnique:async()=>({operation:'Installation',active:true})},customer:{findUnique:async()=>({id:9,name:'PT A'})},serviceTemplate:{findUnique:async()=>({id:1,active:true})},service:{findMany:async()=>[],create:async({data})=>{serviceData=data;return{id:4,...data};}},serviceIdentifier:{findMany:async()=>[],create:async({data})=>data}};
 const body={workType:'ServiceWork',serviceWorkTypeId:1,installation:{customerId:9,cid:'SAP-C-1111-0001',name:'Site A',templateId:1,bandwidthGbps:'0.1',rfsDate:'2026-10-23'}};
 const next=await prepareInstallationTicket(db,body,7);assert.equal(serviceData.status,'Pending');assert.equal(serviceData.customerId,9);assert.equal(serviceData.customData.bandwidthMbps,100);assert.deepEqual(next.serviceIds,[4]);assert.equal(next.serviceChange.bandwidthMbps,100);
 await assert.rejects(prepareInstallationTicket(db,{...body,installation:{...body.installation,customerId:0}},7),/customer/i);
});
test('Pengadaan and ManageService register without capacity while Colocation requires spaceU',async()=>{
 for(const name of ['Pengadaan','ManageService']){
  let serviceData;
  const db={$queryRaw:async()=>[],serviceWorkType:{findUnique:async()=>({operation:'Installation',active:true})},customer:{findUnique:async()=>({id:9,name:'PT A'})},serviceTemplate:{findUnique:async()=>({id:14,name,active:true})},service:{findMany:async()=>[],create:async({data})=>{serviceData=data;return{id:4,...data};}},serviceIdentifier:{findMany:async()=>[],create:async({data})=>data}};
  const next=await prepareInstallationTicket(db,{workType:'ServiceWork',serviceWorkTypeId:1,installation:{customerId:9,cid:'SAP-C-2222-0001',name:'Pengadaan Router',templateId:14,rfsDate:'2026-11-25'}},7);
  assert.equal(serviceData.customData.bandwidthMbps,undefined);
  assert.equal(next.serviceChange.bandwidthMbps,undefined);
 }
 let coloData;
 const coloDb={$queryRaw:async()=>[],serviceWorkType:{findUnique:async()=>({operation:'Installation',active:true})},customer:{findUnique:async()=>({id:9,name:'PT A'})},serviceTemplate:{findUnique:async()=>({id:15,name:'Colocation',active:true})},service:{findMany:async()=>[],create:async({data})=>{coloData=data;return{id:5,...data};}},serviceIdentifier:{findMany:async()=>[],create:async({data})=>data}};
 const coloNext=await prepareInstallationTicket(coloDb,{workType:'ServiceWork',serviceWorkTypeId:1,installation:{customerId:9,cid:'C-3333-0001',name:'Rack 42U',templateId:15,spaceU:42,rfsDate:'2026-11-25'}},7);
 assert.equal(coloData.customData.spaceU,42);
 assert.equal(coloNext.serviceChange.spaceU,42);
});

test('ION CLOUD registers with LOT count and omits bandwidthMbps',async()=>{
 let cloudData;
 const db={$queryRaw:async()=>[],serviceWorkType:{findUnique:async()=>({operation:'Installation',active:true})},customer:{findUnique:async()=>({id:9,name:'PT A'})},serviceTemplate:{findUnique:async()=>({id:18,name:'ION CLOUD',active:true,fields:[{name:'LOT',type:'number',required:true}]})},service:{findMany:async()=>[],create:async({data})=>{cloudData=data;return{id:6,...data};}},serviceIdentifier:{findMany:async()=>[],create:async({data})=>data}};
 const next=await prepareInstallationTicket(db,{workType:'ServiceWork',serviceWorkTypeId:1,installation:{customerId:9,cid:'SAP-C-2506-0001',name:'ION Cloud Site',templateId:18,lotCount:2,rfsDate:'2026-12-16'}},7);
 assert.equal(cloudData.customData.lotCount,2);
 assert.equal(cloudData.customData.LOT,2);
 assert.equal(cloudData.customData.bandwidthMbps,undefined);
 assert.equal(next.serviceChange.lotCount,2);
 assert.equal(next.serviceChange.bandwidthMbps,undefined);
});
