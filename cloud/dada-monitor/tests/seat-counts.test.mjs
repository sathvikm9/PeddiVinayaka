import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{parseSeatCounts,publicRecord}=require('../seat-counts.cjs');
const raw=()=>({tmsId:'AACBT',totalSeatCount:3,totalAvailableSeatCount:2,seats:[{row:1,column:1,id:'same',type:'standard',status:'R'},{row:1,column:2,id:'same',type:'wheelchair',status:'A'},{row:1,column:3,type:'companion',status:'A'}]});
test('standard, wheelchair and companion places remain separate; repeated labels are not physical duplicates',()=>{
  const d=parseSeatCounts(raw(),'aacbt');assert.equal(d.total,3);assert.equal(d.groups.standard.available,0);assert.equal(d.groups.wheelchair.available,1);assert.equal(d.groups.companion.available,1);assert.equal(d.unavailable,1);
});
test('mismatched aggregates retain map-derived categories without inventing a reconciled provider total',()=>{
  const r=raw();r.totalSeatCount=4;const d=parseSeatCounts(r,'aacbt');assert.equal(d.status,'inconsistent');assert.equal(d.total,null);assert.equal(d.unavailable,null);assert.equal(d.available,2);
});
test('complete map without provider aggregates remains an explicitly map-only estimate',()=>{
  const r=raw();delete r.totalSeatCount;delete r.totalAvailableSeatCount;
  const d=parseSeatCounts(r,'aacbt');assert.equal(d.status,'map-only');assert.equal(d.mappedTotal,3);assert.equal(d.reportedTotal,null);assert.equal(d.reportedAvailable,null);assert.equal(d.groups.standard.reserved,1);
  const published=publicRecord({...d,theaterId:'aacbt',showId:'1',hash:'v2-abc',localDateTime:'2026-12-23T17:00:00',checkedAt:new Date().toISOString()});assert.equal(published.status,'map-only');assert.equal(published.total,null);
  const partial=raw();delete partial.totalSeatCount;assert.throws(()=>parseSeatCounts(partial,'aacbt'),/Invalid provider totals/);
});
test('identity, geometry and unknown statuses fail closed; source inconsistencies remain explicit',()=>{
  assert.throws(()=>parseSeatCounts(raw(),'other'));
  for(const change of [r=>r.seats[0].status='Z',r=>r.seats.push({...r.seats[0]})]){const r=raw();change(r);assert.throws(()=>parseSeatCounts(r,'aacbt'));}
  const r=raw();r.totalAvailableSeatCount=0;assert.equal(parseSeatCounts(r,'aacbt').status,'inconsistent');
});
test('Fandango A/H are available, R reserved, and O/X are not counted as booked or revenue',()=>{
  const r={tmsId:'T',totalSeatCount:5,totalAvailableSeatCount:2,areas:[{id:'1',code:'reserved1',ticketInfo:[{desc:'Adult',price:'17.00',admissionsPerTicket:1},{desc:'Child',price:'12.00',admissionsPerTicket:1}]}],seats:['A','H','R','O','X'].map((status,i)=>({row:1,column:i,type:'standard',status,areaId:'1',areaCode:'reserved1'}))};
  const d=parseSeatCounts(r,'t');assert.equal(d.groups.standard.reserved,1);assert.equal(d.groups.standard.blocked,2);assert.equal(d.groups.standard.available,2);assert.equal(d.pricing.estimatedGrossCents,1700);assert.equal(d.pricing.unitPriceCents,1700);
});
test('gross is area-priced in integer cents; missing or ambiguous adult prices stay unknown',()=>{
  const r={tmsId:'T',totalSeatCount:2,totalAvailableSeatCount:0,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'17.05',admissionsPerTicket:1}]},{id:'2',ticketInfo:[{desc:'Adult',price:'19.10',admissionsPerTicket:1}]}],seats:[1,2].map((areaId,i)=>({row:1,column:i,type:'standard',status:'R',areaId:String(areaId)}))};
  let d=parseSeatCounts(r,'t');assert.equal(d.pricing.estimatedGrossCents,3615);assert.equal(d.pricing.unitPriceCents,null);
  r.areas.pop();d=parseSeatCounts(r,'t');assert.equal(d.pricing.estimatedGrossCents,null);assert.equal(d.pricing.pricedReservedSeats,1);
});
test('General Admission and General VIP are base fares, not senior or child discounts',()=>{
  const {areaPrice}=require('../seat-counts.cjs');
  assert.equal(areaPrice({ticketInfo:[{desc:'General Admission',price:'13.38',admissionsPerTicket:1},{desc:'Senior',price:'9.63',admissionsPerTicket:1}]}),1338);
  assert.equal(areaPrice({ticketInfo:[{desc:'General (VIP Seats)',price:'20.25',admissionsPerTicket:1},{desc:'Child (VIP Seats)',price:'17.25',admissionsPerTicket:1}]}),2025);
});
test('public seat records omit private or raw source fields',()=>{
  const d={theaterId:'aacbt',showId:'1',localDateTime:'2026-12-23T16:00:00-06:00',hash:'v2-abc',checkedAt:new Date().toISOString(),...parseSeatCounts(raw(),'aacbt'),cookie:'private',backgroundSvg:'unsafe'};
  const clean=publicRecord(d);assert.equal(clean.cookie,undefined);assert.equal(clean.backgroundSvg,undefined);
});
test('all-seat pricing includes reserved wheelchair and companion places, not non-sale positions',()=>{
  const r={tmsId:'T',totalSeatCount:5,totalAvailableSeatCount:1,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'17.00',admissionsPerTicket:1}]}],seats:[['standard','R'],['standard','A'],['wheelchair','R'],['companion','R'],['wheelchair','O']].map(([type,status],i)=>({row:1,column:i,type,status,areaId:'1'}))};
  const d=parseSeatCounts(r,'t');assert.equal(d.pricing.estimatedGrossCents,1700);assert.equal(d.allSeatPricing.reservedSeats,3);assert.equal(d.allSeatPricing.estimatedGrossCents,5100);
  const published=publicRecord({...d,theaterId:'t',showId:'s',hash:'v2-test',localDateTime:'2026-12-23T17:00:00',checkedAt:new Date().toISOString()});assert.equal(published.allSeatPricing.estimatedGrossCents,5100);
});
