import assert from 'node:assert/strict';
import {test} from 'node:test';
import {digestCounts,digestText,listingsForDate,parseListings,showKeys,stabilizeShowIds} from '../dist/dada-listings.js';
import storage from '../state-storage.cjs';

const theater=(id,state,bookings)=>({id,name:id,city:'City',state,address:'',url:'https://example.com',bookings:bookings.map(([id,localDateTime])=>({id,localDateTime,url:'https://example.com',format:'Standard'}))});
test('date filtering, cross-market deduplication, state ordering and local times',()=>{
  const a=theater('A','AL',[['1','2026-12-23T21:00:00-06:00'],['2','2026-12-23T17:00:00-06:00'],['3','2026-12-24T02:00:00-06:00']]);
  const b=theater('B','WA',[['1','2026-12-23T20:00:00-08:00']]);
  const data=listingsForDate([b,a,a],'2026-12-23');
  const counts=digestCounts(data,['A'],['A:2']);
  assert.deepEqual(counts,{totalTheaters:2,totalShows:3,addedTheaters:1,addedShows:2});
  const text=digestText(data,counts,'2026-12-09T22:51:55Z','2026-12-09T22:21:55Z');
  assert.match(text,/Checked at: Dec 9, 2026, 4:51:55 PM CST/);
  assert.match(text,/2026-12-23: 5:00 PM, 9:00 PM/);
  assert.doesNotMatch(text,/2026-12-24|https:|UTC|Booking link/);
  assert.ok(text.indexOf('City, AL')<text.indexOf('City, WA'));
  assert.equal(digestCounts(data,data.map(t=>t.id),showKeys(data)).addedShows,0);
  assert.match(digestText(data,counts,'2026-12-10T22:51:55Z','2026-12-09T22:51:55Z'),/Since previous check/);
});
test('source errors never become empty successful results',()=>{
  assert.throws(()=>parseListings({error:'FORBIDDEN'}));
  assert.throws(()=>parseListings({}));
  assert.deepEqual(parseListings({hasShowtimes:false}),[]);
});
test('available shows without numeric IDs survive, deduplicate, and keep history identity',()=>{
  const source={theaterShowtimes:{theaters:[{id:'aacbt',name:'Dallas',city:'Dallas',state:'TX',isTicketing:true,theaterPageUrl:'/dallas/theater-page',variants:[{filmFormatHeader:'Standard',amenityGroups:[{movieID:'247784',showtimes:[{type:'available',dateLocal:'2026-12-23T16:15:00-06:00',showtimeHashCode:'stable-hash',ticketingJumpPageURL:'https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=247784&tid=aacbt&sdate=2026-12-23%2B16%3A15&showtimehashcode=stable-hash'}]}]}]}]}};
  const noId=parseListings(source);assert.equal(noId[0].bookings.length,1);
  const old=structuredClone(noId);old[0].bookings[0].id='123';
  const history=stabilizeShowIds(old,{});
  const current=stabilizeShowIds([...noId,...noId],history.aliases);
  const merged=listingsForDate(current.theaters,'2026-12-23');
  assert.equal(merged[0].bookings.length,1);assert.equal(merged[0].bookings[0].id,'123');
  assert.equal(digestCounts(merged,['aacbt'],showKeys(old)).addedShows,0);
});
test('history cannot silently reset on an invalid artifact',()=>{
  assert.throws(()=>storage.validateState('{}'));
  assert.equal(storage.validateState(JSON.stringify({showDate:'2026-12-23',knownTheaterIds:['A'],knownShowKeys:['A:1'],theaters:[],checkedAt:'2026-12-09T23:00:00Z'})).knownShowKeys.length,1);
});
