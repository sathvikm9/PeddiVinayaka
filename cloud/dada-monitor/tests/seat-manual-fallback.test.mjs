import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {FALLBACKS,applyManualFallbacks}=require('../manual-seat-fallbacks.cjs');
const {publicRecord}=require('../seat-counts.cjs');
const {scanSeats}=require('../seat-scan.cjs');
const {boxofficeData,reportSvg}=require('../boxoffice-report.cjs');
const fallback=FALLBACKS[0];
const southBarrington=FALLBACKS[1];
const failed=()=>({theaterId:fallback.theaterId,showId:fallback.showId,localDateTime:fallback.localDateTime,hash:'v2-commerce',checkedAt:'2026-12-17T03:25:20Z',status:'unavailable',reason:'source-error'});
const data=()=>({movieId:'247784',showDate:'2026-12-23',checkedAt:'2026-12-17T03:25:23Z',records:[failed()],boxofficeTheaters:[{id:'aamac',name:'Regal Commerce Center',city:'North Brunswick',state:'NJ',chainCode:'REGL',shows:[{id:fallback.showId,localDateTime:fallback.localDateTime}]}]});
test('exact failed listing gets a persistent user-reported backup, not invented source groups or prices',()=>{
  const original=data(),out=applyManualFallbacks(original),r=publicRecord(out.records[0]);
  assert.equal(original.records[0].manualFallback,undefined);assert.equal(r.status,'unavailable');assert.equal(r.reason,'source-error');assert.equal(r.checkedAt,failed().checkedAt);
  assert.deepEqual(r.manualFallback,{source:'user-reported',reportedAt:fallback.reportedAt,total:128,booked:128,grossCents:197760,currency:'USD'});
  assert.equal(r.groups,undefined);assert.equal(r.pricing,undefined);
  assert.deepEqual(applyManualFallbacks(out),out);
  out.records[0].checkedAt='2026-12-17T17:05:00Z';assert.equal(applyManualFallbacks(out).records[0].manualFallback.reportedAt,fallback.reportedAt);
});
test('readable maps, even discrepant ones, win; other dates, movies, shows and missing listings never inherit the backup',()=>{
  for(const status of ['ok','inconsistent']){const d=data();d.records[0].status=status;d.records[0].manualFallback={...fallback};assert.equal(applyManualFallbacks(d).records[0].manualFallback,undefined);}
  for(const [key,value]of [['movieId','other'],['showDate','2026-12-24']]){const d=data();d[key]=value;assert.equal(applyManualFallbacks(d).records[0].manualFallback,undefined);}
  for(const [key,value]of [['theaterId','other'],['showId','other'],['localDateTime','2026-12-23T19:00:00-05:00']]){const d=data();d.records[0][key]=value;assert.equal(applyManualFallbacks(d).records[0].manualFallback,undefined);}
  const missing=data();missing.boxofficeTheaters=[];assert.equal(applyManualFallbacks(missing).records[0].manualFallback,undefined);
  assert.equal(applyManualFallbacks({...data(),records:[]}).records.length,0);
});
test('publisher rejects tampered manual totals, gross, identity and source provenance',()=>{
  const r=applyManualFallbacks(data()).records[0];
  for(const [key,value]of [['total',129],['booked',0],['grossCents',197761],['currency','CAD'],['source','fandango'],['reportedAt','2026-12-17T17:00:00Z']])assert.throws(()=>publicRecord({...r,manualFallback:{...r.manualFallback,[key]:value}}),/manual/);
  assert.throws(()=>publicRecord({...r,showId:'other'}),/manual/);
  assert.throws(()=>publicRecord({...r,status:'ok'}),/manual/);
});
test('report aggregates the manual figures once, with transparent provenance',()=>{
  const d=applyManualFallbacks(data()),out=boxofficeData(d);
  assert.equal(out.totals.booked,128);assert.equal(out.totals.capacity,128);assert.equal(out.totals.grossCents,197760);assert.equal(out.totals.manual,1);
  assert.equal(out.chains[0].grossCents,197760);assert.equal(out.states[0].grossCents,197760);
  const svg=reportSvg(d);assert.match(svg,/100.0%/);assert.match(svg,/Manual fallback: Regal Commerce Center/);assert.match(svg,/\$1,977.60 gross/);assert.match(svg,/automated map unavailable/);
});
test('normal scan and its bounded retry both run before the manual fallback is attached',async()=>{
  const input={version:1,showDate:'2026-12-23',checkedAt:new Date().toISOString(),coverage:{complete:true,method:'geographic-zip-sweep'},theaters:data().boxofficeTheaters};
  input.theaters[0].shows[0].bookingUrl='https://tickets.fandango.com/mobileexpress/seatselection?tid=aamac&mid=247784&sdate=2026-12-23T17:00:00&showtimehashcode=v2-commerce';
  let calls=0;
  const out=await scanSeats(input,{minIntervalMs:0,retryDelayMs:0,pause:async()=>{},fetchImpl:async()=>{calls++;return {ok:false,status:400,json:async()=>[]};}});
  assert.equal(calls,2);assert.equal(out.summary.rechecked,1);assert.equal(out.records[0].manualFallback.booked,128);assert.equal(out.records[0].status,'unavailable');
});
test('South Barrington 10:30 PM manual count is exact-show only and a readable map replaces it',()=>{
  const d=data(),r=d.records[0];
  Object.assign(r,{theaterId:southBarrington.theaterId,showId:southBarrington.showId,localDateTime:southBarrington.localDateTime,hash:southBarrington.showId,reason:'sold-out'});
  d.boxofficeTheaters=[{id:r.theaterId,name:'AMC South Barrington 24',city:'South Barrington',state:'IL',chainCode:'AMC',shows:[{id:r.showId,localDateTime:r.localDateTime,bookingStatus:'soldout'}]}];
  const out=applyManualFallbacks(d),f=out.records[0].manualFallback;
  assert.equal(f.total,33);assert.equal(f.booked,33);assert.equal(f.grossCents,69465);
  assert.equal(boxofficeData(out).totals.grossCents,69465);
  assert.match(reportSvg(out),/\$694\.65 gross/);
  assert.equal(applyManualFallbacks({...d,records:[{...r,status:'ok'}]}).records[0].manualFallback,undefined);
  assert.equal(applyManualFallbacks({...d,records:[{...r,showId:'other'}]}).records[0].manualFallback,undefined);
  assert.equal(applyManualFallbacks({...d,boxofficeTheaters:[]}).records[0].manualFallback,undefined);
});
