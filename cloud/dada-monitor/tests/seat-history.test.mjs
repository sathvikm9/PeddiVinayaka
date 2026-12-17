import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {parseSeatCounts,publicRecord}=require('../seat-counts.cjs');
const {mergeSeatHistory,applySoldOutHistory,withSeatHistory,cleanSeatHistory}=require('../seat-history.cjs');
const {snapshot}=require('../seat-publish.cjs');
const {boxofficeData}=require('../boxoffice-report.cjs');
const {scanSeats}=require('../seat-scan.cjs');
const date='2026-12-23',time='2026-12-17T03:00:00Z',later='2026-12-17T05:00:00Z';
function readable(theaterId='target',hash='v2-target'){
  const raw={tmsId:theaterId,totalSeatCount:100,totalAvailableSeatCount:10,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'18.00',admissionsPerTicket:1}]}],seats:Array.from({length:100},(_,i)=>({row:1,column:i,type:'standard',status:i<10?'A':i<98?'R':'X',areaId:'1'}))};
  return publicRecord({theaterId,showId:'1',localDateTime:date+'T17:00:00-06:00',hash,checkedAt:time,...parseSeatCounts(raw,theaterId)});
}
function feed(){
  const records=[readable(),readable('other','v2-other')];
  return {version:3,movieId:'247784',showDate:date,startedAt:time,checkedAt:later,sourceCheckedAt:time,nextCheckAt:'2026-12-17T17:00:00Z',scheduleCst:['11:00','16:00','21:00'],summary:{uniqueMaps:2,attempted:2},records,boxofficeTheaters:records.map(r=>({id:r.theaterId,name:r.theaterId,city:'Plano',state:'TX',shows:[{id:r.showId,localDateTime:r.localDateTime,bookingUrl:`https://tickets.fandango.com/mobileexpress/seatselection?tid=${r.theaterId}&mid=247784&sdate=2026-12-23T17:00:00&showtimehashcode=${r.hash}`}]}))};
}
const fail=d=>{const r=d.records[0];d.records[0]={theaterId:r.theaterId,showId:r.showId,hash:r.hash,localDateTime:r.localDateTime,checkedAt:later,status:'unavailable',reason:'sold-out'};return d;};
test('sold-out confirmation uses only the same hash/time verified capacity, preserves blocked seats and labels the estimate',()=>{
  const previous=feed(),d=fail(feed()),history=mergeSeatHistory(d,previous),out=applySoldOutHistory(d,history),r=out.records[0];
  assert.equal(r.soldOutFallback.total,100);assert.equal(r.soldOutFallback.booked,98);assert.equal(r.soldOutFallback.blocked,2);assert.equal(r.soldOutFallback.grossCents,176400);assert.equal(r.soldOutFallback.mapCheckedAt,time);assert.equal(r.checkedAt,later);assert.equal(r.status,'unavailable');assert.equal(r.groups,undefined);
  const clean=snapshot(out);assert.equal(clean.summary.soldOutFallbacks,1);assert.equal(clean.seatHistory.length,2);assert.equal(boxofficeData(clean).totals.booked,186);assert.equal(boxofficeData(clean).totals.grossCents,334800);
  assert.equal(mergeSeatHistory(fail(feed()),out).length,2);
});
test('an ordinary failure, disappeared show, different hash/time or inconsistent prior map never implies sold out',()=>{
  const previous=feed(),history=mergeSeatHistory(previous);
  for(const mutate of [d=>d.records[0].reason='source-error',d=>d.records[0].hash='v2-different',d=>d.records[0].localDateTime=date+'T19:00:00-06:00',d=>d.boxofficeTheaters[0].shows=[]]){
    const d=fail(feed());mutate(d);assert.equal(applySoldOutHistory(d,history).records[0].soldOutFallback,undefined);
  }
  const p=feed();p.records[0].status='inconsistent';assert.equal(mergeSeatHistory(fail(feed()),p).some(e=>e.theaterId==='target'),false);
  const d=feed();assert.equal(applySoldOutHistory(d,history).records[0].status,'ok');assert.equal(applySoldOutHistory(d,history).records[0].soldOutFallback,undefined);
});
test('explicit soldout listing can confirm a failed map, but disabled listings cannot',()=>{
  const history=mergeSeatHistory(feed()),d=fail(feed());d.records[0].reason='source-error';d.boxofficeTheaters[0].shows[0].bookingStatus='soldout';
  const r=applySoldOutHistory(d,history).records[0];assert.equal(r.soldOutFallback.confirmation,'listing');assert.equal(r.soldOutFallback.confirmedAt,time);
  d.boxofficeTheaters[0].shows[0].bookingStatus='disabled';assert.equal(applySoldOutHistory(d,history).records[0].soldOutFallback,undefined);
});
test('unknown prices remain unknown, and corrupt history/fallbacks fail publication validation',()=>{
  const d=fail(feed()),h=mergeSeatHistory(d,feed());h.find(e=>e.theaterId==='target').unitPriceCents=null;
  const out=applySoldOutHistory(d,h);assert.equal(out.records[0].soldOutFallback.grossCents,null);
  const bad=structuredClone(out);bad.records[0].soldOutFallback.total++;assert.throws(()=>snapshot(bad));
  const tampered=structuredClone(out);tampered.seatHistory=tampered.seatHistory.filter(e=>e.theaterId!=='target');assert.throws(()=>snapshot(tampered),/history/);
  assert.throws(()=>cleanSeatHistory([{...h[0],total:999}],date,later));assert.throws(()=>cleanSeatHistory([h[0],h[0]],date,later));assert.throws(()=>cleanSeatHistory(h,'2026-12-24',later));
});
test('bounded GitHub history migration recovers the map once, then the persisted ledger survives failed future scans',async()=>{
  const d=fail(feed());let reads=0,lists=0;
  const github={rest:{repos:{listCommits:async args=>{lists++;assert.equal(args.per_page,10);return {data:[{sha:'good'}]};},getContent:async()=>{reads++;return {data:{content:Buffer.from(JSON.stringify(feed())).toString('base64')}};}}}};
  const out=await withSeatHistory({data:d,previous:d,github,context:{repo:{}},core:{warning(){}}});assert.equal(out.records[0].soldOutFallback.booked,98);assert.equal(reads,1);assert.equal(lists,1);
  const next=await withSeatHistory({data:fail(feed()),previous:out,github,context:{repo:{}},core:{warning(){}}});assert.equal(next.records[0].soldOutFallback.booked,98);assert.equal(reads,1);assert.equal(lists,1);
});
test('410 PerformanceSoldOut is an explicit reason, not a generic error, and does not trigger pointless map retries',async()=>{
  const d=feed(),input={version:1,showDate:date,checkedAt:new Date().toISOString(),coverage:{complete:true,method:'geographic-zip-sweep'},theaters:d.boxofficeTheaters.slice(0,1)};let calls=0;
  const out=await scanSeats(input,{minIntervalMs:0,retryDelayMs:0,fetchImpl:async()=>{calls++;return {ok:false,status:410,json:async()=>[{id:'PerformanceSoldOut'}]};}});
  assert.equal(calls,1);assert.equal(out.records[0].reason,'sold-out');assert.equal(out.records[0].groups,undefined);assert.equal(out.records[0].soldOutFallback,undefined);
});
