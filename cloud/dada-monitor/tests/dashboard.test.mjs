import {test} from 'node:test';
import assert from 'node:assert/strict';
import dashboard from '../dashboard-data.cjs';
import {parseListings} from '../dist/dada-listings.js';
import {dallasSource} from './fixtures/dallas-business-day.mjs';

test('dashboard feed is date-limited, matches additions and never exports private fields',()=>{
  const state={showDate:'2026-12-23',checkedAt:'2026-12-09T23:00:00Z',successfulMarkets:171,marketCount:171,errors:[],
    SMTP_PASS:'secret',lastEmailAt:'private',knownShowKeys:['private'],addedTheaterIds:['A'],addedShowKeys:['A:1'],
    theaters:[{id:'A',name:'A',city:'City',state:'AL',address:'omit',url:'omit',bookings:[{id:'1',localDateTime:'2026-12-23T17:00:00-06:00',url:'https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=247784&tid=A&sdate=2026-12-23%2B17%3A00'},{id:'2',localDateTime:'2026-12-24T02:00:00-06:00'}]}]};
  const data=dashboard.snapshot(state);
  assert.deepEqual(data.counts,{theaters:1,shows:2,newTheaters:1,newShows:1});
  assert.ok(data.theaters[0].isNew);assert.equal(data.theaters[0].shows.length,2);
  assert.doesNotMatch(JSON.stringify(data),/secret|private|SMTP|address|omit/);
  assert.equal(new URL(data.theaters[0].shows[0].bookingUrl).hostname,'tickets.fandango.com');
  assert.equal(data.theaters[0].url,undefined);
  for(const bad of ['javascript:alert(1)','https://tickets.fandango.com.evil.example/?mid=247784&tid=A&sdate=2026-12-23','https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=OTHER&tid=A&sdate=2026-12-23']){
    state.theaters[0].bookings[0].url=bad;
    assert.equal(dashboard.snapshot(state).theaters[0].shows[0].bookingUrl,undefined);
  }
  assert.throws(()=>dashboard.snapshot({...state,successfulMarkets:0}));
});

const dallasState=()=>({showDate:'2026-12-23',checkedAt:'2026-12-10T17:30:00Z',previousCheckedAt:'2026-12-10T17:00:00Z',
  successfulMarkets:171,marketCount:171,errors:[],theaters:parseListings(dallasSource),
  knownShowKeys:['aacbt:dallas-0200'],addedTheaterIds:['aacbt'],addedShowKeys:['aacbt:dallas-0250']});

test('version 1 feed publishes Dallas overnight shows without rewriting dates, URLs or IDs',()=>{
  const state=dallasState();
  state.theaterDiscoveries=state.theaters.map(t=>({...t,firstSeenAt:state.previousCheckedAt,lastSeenAt:state.checkedAt}));
  const original=structuredClone(state),data=dashboard.snapshot(state);
  assert.equal(data.version,1);assert.equal(data.showDate,'2026-12-23');
  assert.equal(data.businessDate,'2026-12-23');assert.equal(data.afterMidnightUntil,'04:00');
  assert.equal(data.checkedAt,state.checkedAt);assert.equal(data.previousCheckedAt,state.previousCheckedAt);
  assert.deepEqual(data.counts,{theaters:2,shows:6,newTheaters:1,newShows:1});
  const dallas=data.theaters.find(t=>t.id==='aacbt');
  assert.deepEqual(dallas.shows.map(s=>s.id),['dallas-evening','dallas-0200','dallas-0250','dallas-0359','dallas-035959']);
  for(const show of dallas.shows){
    const source=state.theaters[0].bookings.find(s=>s.id===show.id);
    assert.equal(show.localDateTime,source.localDateTime);assert.equal(show.bookingUrl,source.url);
    assert.equal(show.businessDate,'2026-12-23');assert.equal(show.overnight,show.id!=='dallas-evening');
    assert.equal(new URL(show.bookingUrl).searchParams.get('sdate').slice(0,10),show.localDateTime.slice(0,10));
    assert.equal(show.isNew,show.id==='dallas-0250');
  }
  assert.deepEqual(data.discoveries[0].shows,dallas.shows);
  assert.equal(data.discoveries[0].firstSeenAt,state.previousCheckedAt);
  assert.equal(data.discoveries[0].lastSeenAt,state.checkedAt);
  assert.deepEqual(state,original);
});

test('booking URL dates must match the actual calendar date and stay in the business-date window',()=>{
  const state=dallasState(),show=state.theaters[0].bookings.find(s=>s.id==='dallas-0250');
  const url=new URL(show.url);
  for(const sdate of ['2026-12-23+02:50','2026-12-23','2026-12-22+02:50','2026-12-25+02:50',
    '2026-12-24+04:00','2026-12-24+23:59','2026-12-24evil','2026-12-24+03:60','']){
    url.searchParams.set('sdate',sdate);show.url=url.href;
    assert.equal(dashboard.snapshot(state).theaters[0].shows.find(s=>s.id===show.id).bookingUrl,undefined,sdate);
  }
  for(const sdate of ['2026-12-24','2026-12-24+02:50','2026-12-24T02:50:00','2026-12-24 02:50']){
    url.searchParams.set('sdate',sdate);show.url=url.href;
    assert.equal(dashboard.snapshot(state).theaters[0].shows.find(s=>s.id===show.id).bookingUrl,show.url,sdate);
  }
  const evening=state.theaters[0].bookings[0];
  const eveningUrl=new URL(evening.url);eveningUrl.searchParams.set('sdate','2026-12-24+02:50');evening.url=eveningUrl.href;
  assert.equal(dashboard.snapshot(state).theaters[0].shows[0].bookingUrl,undefined);
});

test('snapshot theaters and discoveries whitelist sanitized known and unknown chain codes',()=>{
  const state=dallasState();
  state.theaterDiscoveries=state.theaters.map(t=>({...t,firstSeenAt:state.previousCheckedAt,lastSeenAt:state.checkedAt}));
  assert.deepEqual(dashboard.snapshot(state).theaters.map(t=>t.chainCode),['CNMK','GLXY']);
  assert.deepEqual(dashboard.snapshot(state).discoveries.map(t=>t.chainCode),['CNMK','GLXY']);
  for(const [raw,expected] of [[' NEW_CHAIN-7 ','NEW_CHAIN-7'],[undefined,undefined],[null,undefined],[123,undefined],
    [{secret:'private'},undefined],['<script>alert(1)</script>',undefined],['CNMK\nBAD',undefined],['',undefined],['A'.repeat(33),undefined]]){
    state.theaters[0].chainCode=raw;state.theaterDiscoveries[0].chainCode=raw;
    const data=dashboard.snapshot(state);
    assert.equal(data.theaters[0].chainCode,expected);assert.equal(data.discoveries[0].chainCode,expected);
    assert.doesNotMatch(JSON.stringify(data),/script|secret|private/);
  }
});
