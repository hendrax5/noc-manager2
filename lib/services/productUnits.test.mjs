import test from 'node:test';import assert from 'node:assert/strict';import {isDarkFiber,isColocation,isIonCloud,isNonCapacityProduct,readPairCount,readSpaceU,readLotCount,darkFiberData,colocationData,ionCloudData,nonCapacityData} from './productUnits.js';import {servicePortfolio} from './portfolio.js';
test('DARKFIBER defaults1pair; positive integer only, existing pair preserved, legacyBW not converted',()=>{assert.ok(isDarkFiber({name:'Dark Fiber'}));assert.equal(isDarkFiber({name:'IPT'}),false);assert.equal(readPairCount({customData:{pairCount:2}}),2);assert.equal(darkFiberData({name:'DARKFIBER'},{bandwidthMbps:1000}).pairCount,1);assert.equal(darkFiberData({name:'DARKFIBER'},{pairCount:2}).pairCount,2);for(const pairCount of [0,-1,1.5,'abc',true])assert.throws(()=>darkFiberData({name:'DARKFIBER'},{pairCount}),/pair/);});
test('fiber pairs excluded from Gbps and missing BW, reported separately',()=>{const r=servicePortfolio([{id:1,cid:'SAP-C-F',templateId:1,template:{name:'DARKFIBER'},customerId:1,status:'Active',customData:{pairCount:1,bandwidthMbps:999999}},{id:2,cid:'SAP-C-IP',templateId:2,template:{name:'IPT'},customerId:1,status:'Active',customData:{bandwidthMbps:1000}}]);assert.equal(r.knownBandwidthGbps,'1');assert.equal(r.unknownBandwidthCount,0);assert.equal(r.totalPairs,1);assert.equal(r.groups.find(g=>g.templateId===1).totalPairs,1);assert.equal(r.details[0].pairCount,1);});
test('Colocation normalizes space in U and excludes bandwidthMbps',()=>{assert.ok(isColocation({name:'Colocation'}));assert.equal(readSpaceU({customData:{Colocation:'42'}}),42);const d=colocationData({name:'Colocation'},{spaceU:20,bandwidthMbps:10});assert.equal(d.spaceU,20);assert.equal(d.Colocation,20);assert.equal('bandwidthMbps' in d,false);for(const spaceU of [0,-2,'abc',true])assert.throws(()=>colocationData({name:'Colocation'},{spaceU}),/satuan U/);});
test('Pengadaan and ManageService are detected as non-capacity products and excluded from unknownBandwidthCount',()=>{
 assert.ok(isNonCapacityProduct({name:'Pengadaan'}));
 assert.ok(isNonCapacityProduct({name:'Pengadaan Perangkat'}));
 assert.ok(isNonCapacityProduct({name:'ManageService'}));
 assert.ok(isNonCapacityProduct({name:'Managed Service'}));
 assert.equal(isNonCapacityProduct({name:'INTERNET'}),false);
 const cleaned=nonCapacityData({name:'Pengadaan'},{bandwidthMbps:100,pairCount:2,note:'Mikrotik RB4011'});
 assert.equal('bandwidthMbps' in cleaned,false);
 assert.equal('pairCount' in cleaned,false);
 assert.equal(cleaned.note,'Mikrotik RB4011');
 const r=servicePortfolio([
  {id:10,cid:'SAP-P-1',templateId:14,template:{name:'Pengadaan'},customerId:1,status:'Active',customData:{}},
  {id:11,cid:'SAP-M-1',templateId:13,template:{name:'ManageService'},customerId:1,status:'Active',customData:{}},
 ]);
 assert.equal(r.unknownBandwidthCount,0);
 assert.equal(r.knownBandwidthGbps,'0');
 assert.equal(r.groups.find(g=>g.templateId===14).unit,'none');
 assert.equal(r.groups.find(g=>g.templateId===13).unit,'none');
});

test('ION CLOUD normalizes LOT count, strips bandwidthMbps, and totals LOTs in portfolio',()=>{
 assert.ok(isIonCloud({name:'ION CLOUD'}));
 assert.equal(readLotCount({customData:{LOT:'2'}}),2);
 const d=ionCloudData({name:'ION CLOUD'},{lotCount:3,bandwidthMbps:0.1});
 assert.equal(d.lotCount,3);
 assert.equal(d.LOT,3);
 assert.equal('bandwidthMbps' in d,false);
 for(const bad of [0,-1,'abc',true])assert.throws(()=>ionCloudData({name:'ION CLOUD'},{lotCount:bad}),/LOT/);
 const r=servicePortfolio([
  {id:12,cid:'SAP-C-2506-0001',templateId:18,template:{name:'ION CLOUD'},customerId:1,status:'Active',customData:{LOT:'1',bandwidthMbps:0.1}},
  {id:13,cid:'SAP-C-2506-0002',templateId:18,template:{name:'ION CLOUD'},customerId:1,status:'Active',customData:{LOT:'2'}},
 ]);
 assert.equal(r.unknownBandwidthCount,0);
 assert.equal(r.totalLots,3);
 assert.equal(r.groups.find(g=>g.templateId===18).unit,'lot');
 assert.equal(r.groups.find(g=>g.templateId===18).totalLots,3);
 assert.equal(r.details[0].lotCount,1);
});
