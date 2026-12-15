import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{scanSeats}=require('../seat-scan.cjs');
function inventory(hashes=['v2-a','v2-a']){return {version:1,showDate:'2026-12-23',checkedAt:new Date().toISOString(),coverage:{complete:true,method:'geographic-zip-sweep'},theaters:[{id:'t',shows:hashes.map((h,i)=>({id:String(i),localDateTime:'2026-12-23T17:00:00-06:00',bookingUrl:`https://tickets.fandango.com/mobileexpress/seatselection?tid=t&mid=247784&sdate=2026-12-23T17:00:00&showtimehashcode=${h}`}))}]};}
const body={tmsId:'T',totalSeatCount:1,totalAvailableSeatCount:0,seats:[{row:1,column:1,type:'standard',status:'R'}]};
test('deduplicates hashes, uses GET preview only and retains each listing identity',async()=>{
  let calls=0;const d=await scanSeats(inventory(),{fetchImpl:async(url,options)=>{calls++;assert.match(url,/^https:\/\/www\.fandango\.com\/napi\/seatMap\//);assert.equal(options.body,undefined);return {ok:true,status:200,json:async()=>body};}});
  assert.equal(calls,1);assert.equal(d.records.length,2);assert.equal(d.summary.verified,2);assert.equal(d.records[0].groups.standard.available,0);
});
test('403/429 stop further work and are never retried',async()=>{
  for(const status of [403,429]){let calls=0;const d=await scanSeats(inventory(['v2-a','v2-b','v2-c','v2-d']),{fetchImpl:async()=>{calls++;return {ok:false,status};}});assert.ok(calls<=2);assert.equal(d.summary.accessRestricted,true);assert.equal(d.summary.unavailable,4);}
});
test('transient failures retry once; invalid or expired inventory does not become zero seats',async()=>{
  let calls=0;const d=await scanSeats(inventory(['v2-a']),{pause:async()=>{},fetchImpl:async()=>++calls===1?{ok:false,status:503}:{ok:true,status:200,json:async()=>body}});assert.equal(calls,2);assert.equal(d.summary.verified,1);
  await assert.rejects(scanSeats({...inventory(),showDate:'2026-12-24'}));
  const invalid=await scanSeats(inventory(['v2-a']),{fetchImpl:async()=>({ok:true,status:200,json:async()=>({})})});assert.equal(invalid.records[0].status,'unavailable');assert.equal(invalid.records[0].total,undefined);
});
test('a missing booking hash does not prevent checking other shows',async()=>{
  const input=inventory(['v2-a','v2-b']);delete input.theaters[0].shows[0].bookingUrl;
  const d=await scanSeats(input,{fetchImpl:async()=>({ok:true,status:200,json:async()=>body})});assert.equal(d.summary.verified,1);assert.equal(d.summary.unavailable,1);assert.equal(d.records[0].hash,null);
});
test('next scan follows 3 PM and 9 PM CST, including overnight and exact-slot boundaries',async()=>{
  for(const [time,next] of [['2026-12-15T02:59:00Z','2026-12-15T03:00:00.000Z'],['2026-12-15T03:00:00Z','2026-12-15T21:00:00.000Z'],['2026-12-15T21:00:00Z','2026-12-16T03:00:00.000Z']]){
    const input=inventory([]);input.checkedAt=time;const d=await scanSeats(input,{now:()=>Date.parse(time)});assert.equal(d.nextCheckAt,next);assert.deepEqual(d.scheduleCst,['15:00','21:00']);
  }
});
test('general admission and missing geometry retain explicit source explanations, never zero counts',async()=>{
  for(const [id,reason] of [['GeneralAdmissionShowtimeError','general-admission'],['GeometryNotFound','missing-geometry']]){
    const d=await scanSeats(inventory(['v2-a']),{fetchImpl:async()=>({ok:false,status:400,json:async()=>[{id}]})});assert.equal(d.records[0].reason,reason);assert.equal(d.records[0].total,undefined);
  }
});
