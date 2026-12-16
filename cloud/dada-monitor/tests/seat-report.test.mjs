import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {snapshotTheaters,attachSavedInventory}=require('../seat-inventory.cjs');
const {boxofficeData,reportSvg,reportTime,showDateLine,roundGrossDollars}=require('../boxoffice-report.cjs');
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
test('chain summary merges every other chain and conserves exact totals',()=>{
  const codes=['AMC','CNMK','REGL','REG','RGC','REGAL','GLXY','NATA','EMAG','RTSIND','NEXT',''];
  const d=fixture();d.records=codes.map((_,i)=>record(String(i)));
  d.boxofficeTheaters=codes.map((code,i)=>({...theatre(String(i),'TX'),name:'Cinema '+i,chainCode:code}));
  const before=JSON.stringify(d),out=boxofficeData(d);
  assert.deepEqual(out.chains.map(c=>[c.name,c.locations]),[['Regal',4],['Cinemark',1],['AMC',1],['Independent/Others',6]]);
  for(const key of Object.keys(out.totals))assert.equal(out.chains.reduce((n,c)=>n+c[key],0),out.totals[key],key);
  assert.equal(out.totals.shows,codes.length);assert.equal(JSON.stringify(d),before);
  const svg=reportSvg(d);assert.match(svg,/>Independent\/<\/text>/);assert.match(svg,/>Others<\/text>/);
  assert.doesNotMatch(svg,/>Galaxy<|>NEXT<|>NATA</);
  const legacy=fixture();delete legacy.boxofficeTheaters[0].chainCode;legacy.boxofficeTheaters[0].name='AMC Legacy';
  assert.ok(boxofficeData(legacy).chains.some(c=>c.name==='AMC'));
});
test('white report uses the artwork PNG, revised headings and requested summaries, without removed footer copy',()=>{
  const d=fixture(),svg=reportSvg(d);assert.match(svg,/fill="#ffffff"/);assert.match(svg,/data:image\/png;base64,/);
  for(const label of ['USA BOXOFFICE','Premiers - December 23rd shows','TOTAL GROSS','TICKETS BOOKED','TOTAL OCCUPANCY','THEATRES &amp; SHOWS','CHAIN SUMMARY'])assert.ok(svg.includes(label),label);
  assert.match(svg,/\$3,481</);assert.equal((svg.match(/>TOTAL<\/text>/g)||[]).length,2);
  assert.doesNotMatch(svg,/USA BOXOFFICE SNAPSHOT|RESERVED-SEAT ESTIMATES|ALL SEAT TYPES|MAP COVERAGE|Reserved\/held places|Missing maps are unknown/i);
  assert.doesNotMatch(svg,/TOP \d+ TOTAL|Estimated \(partial\)|>Estimated</);
  assert.match(svg,/font-size="20" font-weight="700" fill="#101114"/);
  assert.match(svg,/font-size="27" font-weight="500" fill="#101114"/);
  assert.deepEqual(boxofficeData(d).totals,boxofficeData(d).states.reduce((a,s)=>{for(const k of Object.keys(a))a[k]+=s[k];return a;},Object.fromEntries(Object.keys(boxofficeData(d).totals).map(k=>[k,0]))));
  assert.deepEqual(boxofficeData(d).totals,boxofficeData(d).chains.reduce((a,s)=>{for(const k of Object.keys(a))a[k]+=s[k];return a;},Object.fromEntries(Object.keys(boxofficeData(d).totals).map(k=>[k,0]))));
});
test('report date labels use actual Central scan time and date ordinals, not the scheduled slot',()=>{
  assert.equal(reportTime('2026-12-16T03:00:00Z'),'Dec 15th, 2026 9:00pm CST');
  assert.equal(reportTime('2026-12-16T03:07:00Z'),'Dec 15th, 2026 9:07pm CST');
  assert.equal(showDateLine('2026-12-24'),'December 24th shows');
  assert.match(reportTime('2026-12-11T17:00:00Z'),/Dec 11th,/);
});
test('report includes Central and IST times with independent dates and highlighted gross/ticket cards',()=>{
  assert.equal(reportTime('2026-12-16T03:00:00Z','Asia/Kolkata'),'Dec 16th, 2026 8:30am IST');
  assert.equal(reportTime('2026-12-31T21:00:00Z','Asia/Kolkata'),'Jan 1st, 2027 2:30am IST');
  const d=fixture();d.checkedAt='2026-12-15T22:04:51.359Z';const svg=reportSvg(d);
  assert.match(svg,/Data at Dec 15th, 2026 4:04pm CST/);assert.match(svg,/Dec 16th, 2026 3:34am IST/);
  assert.match(svg,/fill="#fde7ea"/);assert.match(svg,/fill="#fff0c9"/);
  assert.equal(d.checkedAt,'2026-12-15T22:04:51.359Z');
});
test('whole-dollar gross display uses the confirmed 40-cent threshold without altering underlying sums',()=>{
  for(const [cents,display]of [[0,0],[39,0],[40,1],[99,1],[100,1],[100000,1000],[100039,1000],[100040,1001],[100099,1001]])assert.equal(roundGrossDollars(cents),display);
  assert.throws(()=>roundGrossDollars(-1));assert.throws(()=>roundGrossDollars(1.5));
  const d=fixture(),before=JSON.stringify(d),svg=reportSvg(d);
  assert.doesNotMatch(svg,/\$[\d,]+\.\d{2}/);assert.doesNotMatch(svg,/TOP \d+ TOTAL|Estimated \(partial\)/);
  assert.equal(boxofficeData(d).totals.grossCents,348104);assert.equal(JSON.stringify(d),before);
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
