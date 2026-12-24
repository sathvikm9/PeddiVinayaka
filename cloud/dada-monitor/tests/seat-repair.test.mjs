import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {repairShow}=require('../seat-repair.cjs');
const time='2026-12-17T22:00:00Z';
const record={theaterId:'aacrp',showId:'v2-example',hash:'v2-example',localDateTime:'2026-12-24T22:30:00-06:00',checkedAt:time,status:'unavailable',reason:'source-error'};
const feed={version:3,movieId:'247784',showDate:'2026-12-24',scheduleCst:['11:00','16:00','21:00'],startedAt:time,checkedAt:time,sourceCheckedAt:time,nextCheckAt:'2026-12-18T03:00:00Z',summary:{uniqueMaps:2,attempted:2},records:[record,{...record,theaterId:'other',showId:'v2-other',hash:'v2-other',status:'ok',groups:{standard:{total:1,available:1,unavailable:0,reserved:0,blocked:0},wheelchair:{total:0,available:0,unavailable:0,reserved:0,blocked:0},companion:{total:0,available:0,unavailable:0,reserved:0,blocked:0},other:{total:0,available:0,unavailable:0,reserved:0,blocked:0}},total:1,available:1,unavailable:0}]};
const args={github:{rest:{repos:{getContent:async()=>({data:{content:Buffer.from(JSON.stringify(feed)).toString('base64')}})}}},context:{repo:{}},core:{},date:'2026-12-24',theaterId:'aacrp',localTime:'22:30',now:()=>Date.parse('2026-12-24T12:00:00Z')};
Object.assign(feed.records[1],{mappedTotal:1,reportedTotal:1,reportedAvailable:1,pricing:{currency:'USD',basis:'adult-area-base-price',unitPriceCents:2000,estimatedGrossCents:0,pricedReservedSeats:0,reservedSeats:0}});
test('targeted repair retains saved data on source restriction and never retries it',async()=>{
  let calls=0;
  await assert.rejects(repairShow({...args,fetchImpl:async()=>{calls++;return {ok:false,status:429};}}),/HTTP 429/);
  assert.equal(calls,1);assert.equal(feed.records[0].reason,'source-error');
});
test('targeted repair refuses missing identity without requesting maps',async()=>{
  await assert.rejects(repairShow({...args,localTime:'01:23',fetchImpl:()=>{throw Error('Unexpected fetch');}}),/unambiguous/);
});
test('targeted repair cannot change the frozen Dec 23 snapshot',async()=>{
  await assert.rejects(repairShow({...args,date:'2026-12-23',now:()=>Date.parse('2026-12-24T12:00:00Z'),fetchImpl:()=>{throw Error('Unexpected fetch');}}),/frozen/);
  await assert.rejects(repairShow({...args,now:()=>Date.parse('2026-12-24T13:00:00Z'),fetchImpl:()=>{throw Error('Unexpected fetch');}}),/frozen/);
});
