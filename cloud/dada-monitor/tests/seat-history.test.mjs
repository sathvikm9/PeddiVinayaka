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
test('disputed Dec 23 sold-out responses stay disabled until their own map is readable',()=>{
  const examples=[
    ['aafpi','v2-d50760f5d05fcb19f2d8f45cec3eb1420f9fb5be6ad489f69273cdd5e2e10f8f','2026-12-23T17:45:00-05:00']
  ];
  for(const [theaterId,showId,localDateTime] of examples){
    const previous=feed(),d=fail(feed());
    for(const source of [previous,d]){
      source.records[0]={...source.records[0],theaterId,showId,localDateTime,hash:showId};
      source.boxofficeTheaters[0].id=theaterId;
      source.boxofficeTheaters[0].shows[0]={...source.boxofficeTheaters[0].shows[0],id:showId,localDateTime};
    }
    const history=mergeSeatHistory(d,previous);
    const disabled=applySoldOutHistory(d,history),record=disabled.records[0];
    assert.equal(record.status,'unavailable');assert.equal(record.soldOutEstimateDisabled,true);
    assert.equal(record.soldOutFallback,undefined);
    assert.equal(boxofficeData(snapshot(disabled)).totals.booked,88);
    const recovered=structuredClone(disabled);
    recovered.records[0]=previous.records[0];
    const restored=applySoldOutHistory(recovered,history).records[0];
    assert.equal(restored.status,'ok');assert.equal(restored.soldOutEstimateDisabled,undefined);
  }
});
test('approved AMC sold-out responses use verified capacity again',()=>{
  const examples=[
    ['aacvg','v2-bf9544f5ae43ebf05dcf0e8ec27caf1529069b38a276b987ad96cd5f2693d34a','2026-12-23T17:00:00-05:00'],
    ['aatxu','v2-428a9e436f7a51e0a6031ccf61f8371548f0791db2a217f16badeb88c394f0f6','2026-12-23T18:45:00-07:00'],
    ['aatxu','v2-4c3b79e1e1a3927f1f5902ed0eabca50d293b1adf1a805702e39b2d1e13a66e6','2026-12-23T22:45:00-07:00']
  ];
  for(const [theaterId,showId,localDateTime] of examples){
    const previous=feed(),current=fail(feed());
    for(const source of [previous,current]){
      source.records[0]={...source.records[0],theaterId,showId,localDateTime,hash:showId};
      source.boxofficeTheaters[0].id=theaterId;
      source.boxofficeTheaters[0].shows[0]={...source.boxofficeTheaters[0].shows[0],id:showId,localDateTime};
    }
    current.records[0].soldOutEstimateDisabled=true;
    const out=applySoldOutHistory(current,mergeSeatHistory(current,previous));
    assert.equal(out.records[0].soldOutEstimateDisabled,undefined);
    assert.equal(out.records[0].soldOutFallback.booked,98);
    assert.equal(snapshot(out).summary.soldOutFallbacks,1);
  }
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
test('a provider total excluding exactly the non-sale positions is a strictly reconciled automatic capacity, without manual values',()=>{
  const previous=feed(),r=previous.records[0];r.status='inconsistent';r.total=r.unavailable=null;r.reportedTotal=98;
  const d=fail(feed()),history=mergeSeatHistory(d,previous),e=history.find(e=>e.theaterId==='target');
  assert.equal(e.total,98);assert.equal(e.blocked,0);assert.equal(e.excludedMapPositions,2);assert.equal(e.mappedTotal,100);
  const out=applySoldOutHistory(d,history),f=out.records[0].soldOutFallback;
  assert.equal(out.records[0].manualFallback,undefined);assert.equal(f.total,98);assert.equal(f.booked,98);assert.equal(f.grossCents,176400);assert.equal(f.capacityBasis,'provider-excludes-non-sale');
  assert.equal(snapshot(out).records[0].soldOutFallback.excludedMapPositions,2);
  const mismatch=structuredClone(previous);mismatch.records[0].reportedTotal=97;
  const adjusted=mergeSeatHistory(d,mismatch).find(e=>e.theaterId==='target');assert.equal(adjusted.booked,87);assert.equal(adjusted.excludedMapPositions,3);
  const availability=structuredClone(previous);availability.records[0].reportedAvailable=9;assert.equal(mergeSeatHistory(d,availability).some(e=>e.theaterId==='target'),false);
});
test('a source-backed soldout estimate replaces an optional manual backup; manual figures cannot create a history entry',()=>{
  const d=fail(feed());d.records[0].manualFallback={source:'user-reported',total:999,booked:999,grossCents:1};
  const history=mergeSeatHistory(d,feed());const r=applySoldOutHistory(d,history).records[0];assert.equal(r.manualFallback,undefined);assert.equal(r.soldOutFallback.booked,98);
  const noHistory=applySoldOutHistory(d,[]).records[0];assert.equal(noHistory.soldOutFallback,undefined);assert.equal(mergeSeatHistory({...d,records:[d.records[0]]}).length,0);
});
test('an entirely sold-out inventory can publish only when every show has explicit confirmation and validated history',()=>{
  const d=fail(feed());d.records=d.records.slice(0,1);d.boxofficeTheaters=d.boxofficeTheaters.slice(0,1);d.summary={uniqueMaps:1,attempted:1};
  const out=applySoldOutHistory(d,mergeSeatHistory(d,feed()));assert.equal(snapshot(out).summary.soldOutFallbacks,1);
  const unknown=structuredClone(d);assert.throws(()=>snapshot(unknown),/No readable/);
  const generic=structuredClone(out);generic.records[0].reason='source-error';assert.throws(()=>snapshot(generic),/No readable/);
});
test('the recovery core supports future movies/dates without borrowing another movie or date history',async()=>{
  const future=source=>{const d=structuredClone(source);d.movieId='999999';d.showDate='2027-02-03';for(const r of d.records)r.localDateTime=r.localDateTime.replace(date,d.showDate);for(const t of d.boxofficeTheaters)for(const s of t.shows)s.localDateTime=s.localDateTime.replace(date,d.showDate);return d;};
  const current=future(fail(feed())),previous=future(feed());
  const h=mergeSeatHistory(current,previous);assert.equal(h[0].movieId,'999999');assert.equal(applySoldOutHistory(current,h).records[0].soldOutFallback.booked,98);
  assert.equal(mergeSeatHistory(current,feed()).some(e=>e.theaterId==='target'),false);
  const other=structuredClone(previous);other.movieId='888888';assert.equal(mergeSeatHistory(current,other).some(e=>e.theaterId==='target'),false);
  assert.throws(()=>applySoldOutHistory({...current,movieId:'888888'},h),/different movie/);
  const saved=structuredClone(previous);saved.seatHistory=h.map(e=>({...e,movieId:'888888'}));assert.throws(()=>mergeSeatHistory(current,saved),/different movie/);
  let reads=0;const file='seats-999999-2027-02-03.json',github={rest:{repos:{listCommits:async args=>{assert.equal(args.path,file);return {data:[{sha:'old'}]};},getContent:async args=>{reads++;assert.equal(args.path,file);return {data:{content:Buffer.from(JSON.stringify(previous)).toString('base64')}};}}}};
  const result=await withSeatHistory({data:current,previous:current,github,context:{repo:{}},core:{warning(){}},historyFile:file});assert.equal(reads,1);assert.equal(result.records[0].soldOutFallback.booked,98);
});
