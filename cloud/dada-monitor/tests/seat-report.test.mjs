import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {snapshotTheaters,attachSavedInventory}=require('../seat-inventory.cjs');
const {boxofficeData,reportSvg}=require('../boxoffice-report.cjs');
const {sendReport}=require('../send-boxoffice-report.cjs');
const record=(id,state)=>({theaterId:id,showId:'1',hash:'v2-'+id,localDateTime:'2026-12-23T17:00:00-06:00',status:state||'ok',groups:{standard:{total:261,reserved:106},wheelchair:{total:5,reserved:0},companion:{total:5,reserved:0}},allSeatPricing:{estimatedGrossCents:174052}});
const theatre=(id,state)=>({id,name:'Regal & '+id,city:'Test',state,chainCode:'REGL',shows:[{id:'1',localDateTime:'2026-12-23T17:00:00-06:00'}]});
const fixture=()=>({checkedAt:'2026-12-15T13:27:00Z',sourceCheckedAt:'2026-12-15T13:00:00Z',showDate:'2026-12-23',records:[record('a'),record('b'),record('c','unavailable')],boxofficeTheaters:[theatre('a','TX'),theatre('b','AL'),theatre('c','TX')]});
test('boxoffice scope is the exact checked inventory; private fields are excluded',()=>{
  const d=fixture(),input={theaters:d.boxofficeTheaters.map(t=>({...t,privateField:'secret'}))};
  const saved=snapshotTheaters(input,d.records);assert.equal(saved.length,3);assert.equal(saved[0].privateField,undefined);
  assert.throws(()=>snapshotTheaters({theaters:saved.slice(1)},d.records));
  const mismatch=structuredClone(input);mismatch.theaters[0].shows[0].localDateTime='2026-12-24T17:00:00';assert.throws(()=>snapshotTheaters(mismatch,d.records));
});
test('report is weighted across all mapped types, unknown is not zero, states sort alphabetically',()=>{
  const d=fixture(),out=boxofficeData(d);assert.equal(out.totals.booked,212);assert.equal(out.totals.capacity,542);assert.equal(out.totals.grossCents,348104);assert.equal(out.totals.shows,3);assert.equal(out.totals.known,2);assert.deepEqual(out.states.map(s=>s.name),['AL','TX']);
  const svg=reportSvg(d);assert.match(svg,/39.1%/);assert.match(svg,/Regal &amp; a/);assert.doesNotMatch(svg,/FORMAT BREAKDOWN|watermark/i);
});
test('report-only recovery requires the original source timestamp, never current inventory',async()=>{
  const d=fixture();delete d.boxofficeTheaters;
  const github={rest:{repos:{listCommits:async()=>({data:[{sha:'new'},{sha:'exact'}]}),getContent:async({ref})=>({data:{content:Buffer.from(JSON.stringify({checkedAt:ref==='exact'?d.sourceCheckedAt:d.checkedAt,theaters:fixture().boxofficeTheaters})).toString('base64')}})}}};
  await attachSavedInventory({github,context:{repo:{}},data:d});assert.equal(d.boxofficeTheaters.length,3);
});
test('mail cannot target unapproved recipients or a different snapshot',async()=>{
  await assert.rejects(sendReport(fixture(),'/missing',{DADA_REPORT_MAIL_TO:'other@example.com'}),/approved address/);
  await assert.rejects(sendReport(fixture(),'/missing',{DADA_REPORT_MAIL_TO:'sathvikmarpuri9@gmail.com'}),/do not match/);
});
