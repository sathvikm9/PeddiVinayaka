import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseSeatSummary,validCounts,isShowUrl,enrichSeatCounts} from '../dist/dada-seats.js';
import dashboard from '../dashboard-data.cjs';

const time='2026-12-10T05:40:00.000Z';
const url='https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=247784&tid=aacbt&sdate=2026-12-23%2B16%3A15';
const show=id=>({id,localDateTime:'2026-12-23T16:15:00-06:00',url,format:'Standard'});
const theaters=[{id:'aacbt',name:'Dallas',city:'Dallas',state:'TX',address:'',url:'',bookings:[show('1'),show('2')]}];

test('seat summary validates available and total, including true zero availability',()=>{
  assert.deepEqual(parseSeatSummary('There are 53 out of 71 seats available for this showtime.'),{total:71,available:53,unavailable:18});
  assert.deepEqual(parseSeatSummary('There are 0 out of 165 seats available for this showtime.'),{total:165,available:0,unavailable:165});
  assert.equal(parseSeatSummary('not found. Please try again.'),undefined);
  assert.equal(parseSeatSummary('There are 72 out of 71 seats available'),undefined);
  assert.equal(parseSeatSummary('There are 0 out of 0 seats available'),undefined);
  assert.equal(parseSeatSummary('There are 53 out of 71 seats available. There are 40 out of 71 seats available.'),undefined);
  assert.deepEqual(parseSeatSummary('There are 1,000 out of 1,200 seats available.'),{total:1200,available:1000,unavailable:200});
  assert.equal(validCounts('71',53),undefined);
});
test('each show is enriched separately; failures erase old counts rather than using zero',async()=>{
  const input=structuredClone(theaters);input[0].bookings[1].seats={status:'ok',total:50,available:50,unavailable:0,checkedAt:time};
  let closed=false;
  const result=await enrichSeatCounts(input,{read:async s=>{if(s.id==='2')throw new Error('Unavailable');return {total:71,available:53,unavailable:18};},close:async()=>{closed=true;}},{now:()=>Date.parse(time)});
  assert.equal(result.theaters[0].bookings[0].seats.available,53);
  assert.deepEqual(result.theaters[0].bookings[1].seats,{status:'unavailable',checkedAt:time});
  assert.deepEqual(result.summary,{shows:2,attempted:2,verified:1,unavailable:1});assert.ok(closed);
  assert.equal(input[0].bookings[1].seats.available,50);
});
test('seat fetch budget and URL validation fail closed',async()=>{
  let calls=0;
  const reader={read:async()=>{calls++;return undefined;},close:async()=>{}};
  const result=await enrichSeatCounts(theaters,reader,{budgetMs:0,now:()=>Date.parse(time)});
  assert.equal(calls,0);assert.equal(result.summary.unavailable,2);
  assert.ok(isShowUrl(url,'aacbt'));
  for(const bad of [url.replace('tickets.fandango.com','evil.example'),url.replace('247784','123'),url.replace('aacbt','aaopg'),'javascript:alert(1)'])assert.equal(isShowUrl(bad,'aacbt'),false);
});
test('public seat counts omit private fields and reject stale or inconsistent values',()=>{
  const seats={status:'ok',total:71,available:53,unavailable:18,checkedAt:time,token:'private',reason:'internal'};
  assert.deepEqual(dashboard.publicSeats(seats,time),{status:'ok',total:71,available:53,unavailable:18,checkedAt:time});
  for(const invalid of [undefined,{...seats,unavailable:19},{...seats,available:-1},{...seats,total:0},{...seats,checkedAt:'invalid'},{...seats,checkedAt:'2026-12-10T00:00:00Z'}])assert.equal(dashboard.publicSeats(invalid,time).status,'unavailable');
});
