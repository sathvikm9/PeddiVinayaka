import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{RULE}=require('../seat-exclusions.cjs'),{parseSeatCounts,publicRecord}=require('../seat-counts.cjs'),{mergeSeatHistory,applySoldOutHistory,cleanSeatHistory}=require('../seat-history.cjs'),{boxofficeData}=require('../boxoffice-report.cjs');
const checkedAt='2026-12-17T20:57:24Z';
const identity={movieId:'247784',theaterId:RULE.theaterId,showId:RULE.hash,hash:RULE.hash,localDateTime:RULE.localDateTime,checkedAt};
function raw(){return {tmsId:'AAWFX',totalSeatCount:79,totalAvailableSeatCount:57,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'18.40',admissionsPerTicket:1}]}],seats:[
  ...Array.from({length:16},(_,i)=>({id:'A'+(16-i),row:1,column:i+1,type:'standard',status:'R',areaId:'1'})),
  ...Array.from({length:71},(_,i)=>({id:'B'+i,row:2,column:i+1,type:'standard',status:i<22?'R':'A',areaId:'1'})),
  ...Array.from({length:8},(_,i)=>({id:'C'+i,row:3,column:i+1,type:i<4?'wheelchair':'companion',status:'A',areaId:'1'}))]};}
function feed(record){return {movieId:'247784',showDate:'2026-12-23',checkedAt,sourceCheckedAt:checkedAt,records:[record],boxofficeTheaters:[{id:RULE.theaterId,name:'Cinemark Frisco Square and XD',city:'Frisco',state:'TX',chainCode:'CNMK',shows:[{id:identity.showId,localDateTime:identity.localDateTime}]}]};}
test('the approved row is removed before counting/pricing: 79 - 57 = 22, not 57 - 16',()=>{
  const r=raw(),before=JSON.stringify(r),count=parseSeatCounts(r,RULE.theaterId,identity);
  assert.equal(JSON.stringify(r),before);assert.equal(count.status,'ok');assert.equal(count.total,79);assert.equal(count.available,57);assert.equal(count.groups.standard.reserved,22);assert.equal(count.groups.standard.total,71);assert.equal(count.allSeatPricing.estimatedGrossCents,40480);
  const published=publicRecord({...identity,...count});assert.equal(published.nonSaleExclusion.excludedPositions,16);assert.equal(published.nonSaleExclusion.removedReserved,16);
});
test('saved aggregate snapshots are corrected once; provider counts and timestamps remain unchanged',()=>{
  const old={...identity,...parseSeatCounts(raw(),RULE.theaterId)};assert.equal(old.groups.standard.reserved,38);assert.equal(old.allSeatPricing.estimatedGrossCents,69920);
  const corrected=publicRecord(old);assert.equal(corrected.total,79);assert.equal(corrected.available,57);assert.equal(corrected.groups.standard.reserved,22);assert.equal(corrected.allSeatPricing.estimatedGrossCents,40480);assert.equal(corrected.checkedAt,checkedAt);
  assert.deepEqual(publicRecord(corrected),corrected);assert.equal(old.mappedTotal,95);assert.equal(old.groups.standard.reserved,38);
  const totals=boxofficeData(feed(corrected)).totals;assert.equal(totals.booked,22);assert.equal(totals.capacity,79);assert.equal(totals.grossCents,40480);
});
test('other dates, hashes and theatres are not adjusted',()=>{
  for(const change of [{localDateTime:'2026-12-24T19:20:00-06:00'},{hash:'v2-another-performance'},{theaterId:'other'}]){
    const id={...identity,...change},r=raw();r.tmsId=id.theaterId;
    const count=parseSeatCounts(r,id.theaterId,id),out=publicRecord({...id,...count});assert.equal(out.mappedTotal,95);assert.equal(out.groups.standard.reserved,38);assert.equal(out.nonSaleExclusion,undefined);
  }
});
test('layout changes or newly bookable front-row positions fail closed instead of blindly subtracting 16',()=>{
  for(const modify of [r=>r.seats[0].status='A',r=>r.seats[0].id='Z16',r=>r.totalSeatCount=95,r=>r.seats[0].column=2,r=>r.totalAvailableSeatCount=56]){const r=raw();modify(r);assert.throws(()=>parseSeatCounts(r,RULE.theaterId,identity),/exclusion/);}
});
test('already-omitted or natively blocked seats are not subtracted from booked counts twice',()=>{
  const r=raw();r.seats=r.seats.filter(s=>!s.id.startsWith('A'));
  const correct=publicRecord({...identity,...parseSeatCounts(r,RULE.theaterId,identity)});assert.equal(correct.groups.standard.reserved,22);assert.equal(correct.allSeatPricing.estimatedGrossCents,40480);
  const blocked=raw();for(const s of blocked.seats.filter(s=>s.row===1))s.status='X';
  const native=publicRecord({...identity,...parseSeatCounts(blocked,RULE.theaterId)});assert.equal(native.total,79);assert.equal(native.groups.standard.reserved,22);assert.equal(native.nonSaleExclusion.removedReserved,0);assert.equal(native.allSeatPricing.estimatedGrossCents,40480);
});
test('fresh area prices remain exact; mixed-price aggregate corrections leave gross unknown rather than guessing',()=>{
  const r=raw();r.areas.push({id:'2',ticketInfo:[{desc:'Adult',price:'20.00',admissionsPerTicket:1}]});for(const s of r.seats.filter(s=>s.row===1))s.areaId='2';
  const fresh=publicRecord({...identity,...parseSeatCounts(r,RULE.theaterId,identity)});assert.equal(fresh.allSeatPricing.estimatedGrossCents,40480);
  const saved=publicRecord({...identity,...parseSeatCounts(r,RULE.theaterId)});assert.equal(saved.groups.standard.reserved,22);assert.equal(saved.allSeatPricing.estimatedGrossCents,null);
  for(const s of r.seats.filter(s=>s.row===1))s.status='X';r.areas[0].ticketInfo[0].price='18.40';r.seats.find(s=>s.id==='B0').areaId='2';
  const mixed=publicRecord({...identity,...parseSeatCounts(r,RULE.theaterId)});assert.equal(mixed.allSeatPricing.estimatedGrossCents,40640);
});
test('old inflated history is discarded, and future sold-out estimates use only the corrected 79-seat capacity',()=>{
  const old={...identity,...parseSeatCounts(raw(),RULE.theaterId)},data=feed(old);
  data.seatHistory=[{movieId:'247784',theaterId:RULE.theaterId,hash:RULE.hash,localDateTime:RULE.localDateTime,mapCheckedAt:checkedAt,total:95,booked:38,available:57,blocked:0,unitPriceCents:1840}];
  assert.throws(()=>cleanSeatHistory(data.seatHistory,data.showDate,checkedAt,data.movieId),/non-sale/);
  const history=mergeSeatHistory(data);assert.equal(history.length,1);assert.equal(history[0].total,79);assert.equal(history[0].booked,22);
  const current=feed({...identity,status:'unavailable',reason:'sold-out'});const restored=applySoldOutHistory(current,history).records[0];assert.equal(restored.soldOutFallback.total,79);assert.equal(restored.soldOutFallback.booked,79);assert.equal(restored.soldOutFallback.grossCents,145360);
});
