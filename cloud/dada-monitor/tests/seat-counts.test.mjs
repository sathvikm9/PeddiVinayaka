import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{parseSeatCounts,publicRecord}=require('../seat-counts.cjs');
const raw=()=>({tmsId:'AACBT',totalSeatCount:3,totalAvailableSeatCount:2,seats:[{row:1,column:1,id:'same',type:'standard',status:'R'},{row:1,column:2,id:'same',type:'wheelchair',status:'A'},{row:1,column:3,type:'companion',status:'A'}]});
test('standard, wheelchair and companion places remain separate; repeated labels are not physical duplicates',()=>{
  const d=parseSeatCounts(raw(),'aacbt');assert.equal(d.total,3);assert.equal(d.groups.standard.available,0);assert.equal(d.groups.wheelchair.available,1);assert.equal(d.groups.companion.available,1);assert.equal(d.unavailable,1);
});
test('mismatched capacity permits availability only, never a computed booked/unavailable total',()=>{
  const r=raw();r.totalSeatCount=4;const d=parseSeatCounts(r,'aacbt');assert.equal(d.status,'inconsistent');assert.equal(d.total,null);assert.equal(d.unavailable,null);assert.equal(d.available,2);
});
test('identity, geometry, unknown statuses and inconsistent availability fail closed',()=>{
  assert.throws(()=>parseSeatCounts(raw(),'other'));
  for(const change of [r=>r.seats[0].status='X',r=>r.totalAvailableSeatCount=0,r=>r.seats.push({...r.seats[0]})]){const r=raw();change(r);assert.throws(()=>parseSeatCounts(r,'aacbt'));}
});
test('public seat records omit private or raw source fields',()=>{
  const d={theaterId:'aacbt',showId:'1',localDateTime:'2026-12-23T16:00:00-06:00',hash:'v2-abc',checkedAt:new Date().toISOString(),...parseSeatCounts(raw(),'aacbt'),cookie:'private',backgroundSvg:'unsafe'};
  const clean=publicRecord(d);assert.equal(clean.cookie,undefined);assert.equal(clean.backgroundSvg,undefined);
});
