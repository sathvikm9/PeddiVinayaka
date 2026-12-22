import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {applyManualUnlisted}=require('../manual-unlisted.cjs');
const {boxofficeData,reportSvg}=require('../boxoffice-report.cjs');
const {publicRecord,parseSeatCounts}=require('../seat-counts.cjs');
const {snapshot}=require('../seat-publish.cjs');
const checkedAt='2026-12-21T23:59:00Z';
const base=()=>({version:3,movieId:'247784',showDate:'2026-12-23',scheduleCst:['11:00','16:00','21:00'],startedAt:checkedAt,checkedAt,sourceCheckedAt:checkedAt,nextCheckAt:'2026-12-22T03:00:00Z',summary:{uniqueMaps:1,attempted:1},records:[{theaterId:'aamgg',showId:'source-5pm',localDateTime:'2026-12-23T17:00:00-05:00',hash:'v2-source',checkedAt,...parseSeatCounts({tmsId:'aamgg',totalSeatCount:1,totalAvailableSeatCount:1,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'16.99',admissionsPerTicket:1}]}],seats:[{row:1,column:1,type:'standard',status:'A',areaId:'1'}]},'aamgg')}],boxofficeTheaters:[{id:'aamgg',name:'Regal Downingtown',city:'Downingtown',state:'PA',chainCode:'REGL',shows:[{id:'source-5pm',localDateTime:'2026-12-23T17:00:00-05:00',bookingUrl:'https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=aamgg&showtimehashcode=v2-source'}]}]});
test('two unlisted 6:30 PM screens contribute once to theatre, state, chain and report',()=>{
  const once=applyManualUnlisted(base()),twice=applyManualUnlisted(once);
  assert.deepEqual(twice,once);
  assert.equal(once.records.length,3);
  assert.deepEqual(once.records.slice(1).map(r=>r.manualFallback.booked),[141,76]);
  assert.deepEqual(once.records.slice(1).map(r=>r.manualFallback.grossCents),[239559,129124]);
  assert.ok(once.records.slice(1).every(r=>r.hash===null&&r.status==='unavailable'));
  assert.ok(once.boxofficeTheaters[0].shows.slice(1).every(s=>s.manualUnlisted&&!s.bookingUrl));
  const clean=snapshot(once),out=boxofficeData(clean);
  assert.equal(out.totals.booked,217);assert.equal(out.totals.capacity,218);assert.equal(out.totals.grossCents,368683);
  assert.equal(out.totals.shows,3);assert.equal(out.states[0].booked,217);assert.equal(out.chains[0].booked,217);
  assert.match(reportSvg(clean),/Screen 13, unlisted user report/);
  assert.match(reportSvg(clean),/Screen 16, unlisted user report/);
  assert.match(reportSvg(clean),/\$2,395\.59/);
  assert.match(reportSvg(clean),/\$1,291\.24/);
});
test('a same-time source listing suspends both manual screens rather than risking double-counting',()=>{
  const d=base();d.records.push({...d.records[0],showId:'new-630',hash:'v2-new',localDateTime:'2026-12-23T18:30:00-05:00'});
  d.boxofficeTheaters[0].shows.push({id:'new-630',localDateTime:'2026-12-23T18:30:00-05:00'});
  const out=applyManualUnlisted(d);
  assert.equal(out.records.length,2);assert.equal(out.boxofficeTheaters[0].shows.length,2);
  assert.equal(out.records.some(r=>r.manualFallback),false);
});
test('manual-only records cannot impersonate verified source maps or other theatres',()=>{
  const d=applyManualUnlisted(base());
  assert.throws(()=>publicRecord({...d.records[1],status:'ok'}),/Invalid seat record|manual/);
  assert.throws(()=>publicRecord({...d.records[1],theaterId:'other'}),/manual/);
  assert.throws(()=>snapshot({...d,boxofficeTheaters:[{...d.boxofficeTheaters[0],shows:d.boxofficeTheaters[0].shows.map(s=>s.manualUnlisted?{...s,bookingUrl:'https://tickets.fandango.com/'}:s)}]}),/unlisted/);
});
