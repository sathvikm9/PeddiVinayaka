import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const fixture=require('../legacy-carryforward.json');
const {restoreLegacySeats}=require('../legacy-carryforward.cjs');
const {snapshot}=require('../dashboard-data.cjs');
const {snapshotTheaters}=require('../seat-inventory.cjs');

function state(theaters=[]){return {showDate:'2026-12-23',checkedAt:'2026-12-19T04:38:28Z',successfulMarkets:1545,marketCount:1545,errors:[],historicalCarryForward:true,theaters};}

test('restores only the eight missing Legacy listings with historical provenance and no dead booking links',()=>{
  const feed=snapshot(state());
  assert.equal(feed.counts.shows,8);
  assert.equal(feed.theaters[0].historicalAsOf,fixture.sourceCheckedAt);
  assert.deepEqual(feed.theaters[0].shows.map(s=>s.id),fixture.theater.shows.map(s=>s.id));
  assert.ok(feed.theaters[0].shows.every(s=>!s.bookingUrl&&s.historicalAsOf===fixture.sourceCheckedAt));
  assert.equal(snapshot({...state(),historicalCarryForward:false}).counts.shows,0);
});

test('current Fandango listings take precedence over the historical fallback',()=>{
  const show=fixture.theater.shows[0];
  const live={id:fixture.theater.id,name:fixture.theater.name,city:'Plano',state:'TX',bookings:[{id:show.id,localDateTime:show.localDateTime,url:`https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=247784&tid=aanhh&sdate=2026-12-23%2B13%3A00&showtimehashcode=${show.id}`}]};
  const feed=snapshot(state([live]));
  assert.equal(feed.counts.shows,8);
  assert.equal(feed.theaters[0].historicalAsOf,undefined);
  assert.equal(feed.theaters[0].shows.filter(s=>s.historicalAsOf).length,7);
  assert.equal(feed.theaters[0].shows[0].id,show.id);
  assert.ok(feed.theaters[0].shows[0].bookingUrl);
});

test('seat fallback retains the archived check time, 250 booked estimate and $4,600 gross',()=>{
  const listing=snapshot(state());
  const records=fixture.records.map(r=>({theaterId:r.theaterId,showId:r.showId,localDateTime:r.localDateTime,hash:null,checkedAt:'2026-12-19T04:30:40Z',status:'unavailable',reason:'not-checked'}));
  const boxofficeTheaters=snapshotTheaters(listing,records);
  const restored=restoreLegacySeats({showDate:listing.showDate,boxofficeTheaters,records});
  assert.equal(restored.records.length,8);
  assert.deepEqual(restored.records.map(r=>r.checkedAt),fixture.records.map(r=>r.checkedAt));
  assert.equal(restored.records.reduce((n,r)=>n+r.unavailable,0),250);
  assert.equal(restored.records.reduce((n,r)=>n+r.allSeatPricing.estimatedGrossCents,0),460000);
  assert.equal(restoreLegacySeats({showDate:'2026-12-24',boxofficeTheaters,records}).records[0].status,'unavailable');
});
