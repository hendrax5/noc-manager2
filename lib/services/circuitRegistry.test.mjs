import test from 'node:test';import assert from 'node:assert/strict';
import {resolveCircuitIdentifier,registerCircuitIdentifier,releaseCircuitIdentifier} from './circuitRegistry.js';
function fixture(){const services=[{id:1,cid:'SAP-C-1243-0002',customData:{}},{id:2,cid:null,customData:{CID:'I-0001-001-01'}}],identifiers=[],activities=[];let nextId=1;return{services,identifiers,activities,$queryRaw:async()=>[],appSetting:{findUnique:async()=>({value:JSON.stringify({performance_activity_capture:true})})},activityEvent:{upsert:async({create})=>{activities.push(create);return create;}},service:{findMany:async()=>services,findUnique:async({where})=>services.find(s=>s.id===where.id)},serviceIdentifier:{findMany:async({where}={})=>identifiers.filter(i=>(!where?.code||i.code===where.code)&&(!where?.serviceId||i.serviceId===where.serviceId)),findFirst:async({where})=>identifiers.find(i=>i.serviceId===where.serviceId&&i.code===where.code)||null,create:async({data})=>{const row={id:nextId++,...data};identifiers.push(row);return row;},delete:async({where})=>{const idx=identifiers.findIndex(i=>i.id===where.id);if(idx===-1)throw new Error('Not found');const [removed]=identifiers.splice(idx,1);return removed;}}};}
test('canonical and legacy lookup, missing and contradictory alias ownership',async()=>{const db=fixture();assert.equal((await resolveCircuitIdentifier(db,'sap-c-1243-0002')).serviceId,1);assert.equal((await resolveCircuitIdentifier(db,'I-0001-001-01')).serviceId,2);assert.equal((await resolveCircuitIdentifier(db,'I-9999-001-01')).status,'missing');db.identifiers.push({code:'SAP-C-1243-0002',serviceId:2});assert.equal((await resolveCircuitIdentifier(db,'SAP-C-1243-0002')).status,'conflict');});
test('alias registration is idempotent, resolves old and new code, cannot steal canonical CID',async()=>{const db=fixture();await registerCircuitIdentifier(db,{code:'I-0275-021-01',serviceId:1,sourceTicketId:11952});await registerCircuitIdentifier(db,{code:'i-0275-021-01',serviceId:1});assert.equal(db.identifiers.length,1);assert.equal((await resolveCircuitIdentifier(db,'I-0275-021-01')).serviceId,1);await assert.rejects(()=>registerCircuitIdentifier(db,{code:'I-0275-021-01',serviceId:2}),e=>e.status===409);await assert.rejects(()=>registerCircuitIdentifier(db,{code:'I-0001-001-01',serviceId:1}),e=>e.status===409);});
test('pre-existing contradictory JSON codes are not confirmed aliases',async()=>{
 const db=fixture();db.services[0].customData={CID:'I-0275-021-01'};
 assert.equal((await resolveCircuitIdentifier(db,'I-0275-021-01')).status,'conflict');
 db.identifiers.push({code:'I-0275-021-01',serviceId:1});
 assert.equal((await resolveCircuitIdentifier(db,'I-0275-021-01')).serviceId,1);
});
test('releaseCircuitIdentifier unlinks old alias, logs activity, and allows reuse by another service',async()=>{
 const db=fixture();
 await registerCircuitIdentifier(db,{code:'SAP-C-0258-0012',serviceId:1,actorId:7,source:'human'});
 const result=await releaseCircuitIdentifier(db,{serviceId:1,code:'sap-c-0258-0012',actorId:7,source:'human'});
 assert.equal(result.code,'SAP-C-0258-0012');
 assert.equal(result.serviceId,1);
 assert.equal(db.identifiers.length,0);
 assert.equal((await resolveCircuitIdentifier(db,'SAP-C-0258-0012')).status,'missing');
 const unlinked=db.activities.find(a=>a.type==='circuit.unlinked');
 assert.ok(unlinked,'expected circuit.unlinked activity');
 assert.deepEqual(unlinked.changes,[{field:'cid',before:'SAP-C-0258-0012',after:null}]);
 await registerCircuitIdentifier(db,{code:'SAP-C-0258-0012',serviceId:2,actorId:7,source:'human'});
 assert.equal((await resolveCircuitIdentifier(db,'SAP-C-0258-0012')).serviceId,2);
});
test('releaseCircuitIdentifier rejects canonical CID, legacy customData CID, missing service, and wrong owner',async()=>{
 const db=fixture();
 await registerCircuitIdentifier(db,{code:'SAP-C-1243-0002',serviceId:1});
 await assert.rejects(()=>releaseCircuitIdentifier(db,{serviceId:1,code:'SAP-C-1243-0002'}),e=>e.status===409);
 db.services[1].identifiers=[];
 await registerCircuitIdentifier(db,{code:'I-0001-001-01',serviceId:2});
 await assert.rejects(()=>releaseCircuitIdentifier(db,{serviceId:2,code:'I-0001-001-01'}),e=>e.status===409);
 await assert.rejects(()=>releaseCircuitIdentifier(db,{serviceId:999,code:'SAP-C-0258-0012'}),e=>e.status===404);
 await assert.rejects(()=>releaseCircuitIdentifier(db,{serviceId:2,code:'SAP-C-1243-0002'}),e=>e.status===404);
});
