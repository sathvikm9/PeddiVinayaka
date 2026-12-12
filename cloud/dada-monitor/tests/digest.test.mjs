import assert from 'node:assert/strict';
import {test} from 'node:test';
import {digestCounts,digestText,isShowForBusinessDate,listingsForDate,mergeListings,parseListings,showKeys,stabilizeShowIds} from '../dist/dada-listings.js';
import storage from '../state-storage.cjs';
import {dallasSource} from './fixtures/dallas-business-day.mjs';

const theater=(id,state,bookings)=>({id,name:id,city:'City',state,address:'',url:'https://example.com',bookings:bookings.map(([id,localDateTime])=>({id,localDateTime,url:'https://example.com',format:'Standard'}))});
test('date filtering, cross-market deduplication, state ordering and local times',()=>{
  const a=theater('A','AL',[['1','2026-12-23T21:00:00-06:00'],['2','2026-12-23T17:00:00-06:00'],['3','2026-12-24T02:00:00-06:00']]);
  const b=theater('B','WA',[['1','2026-12-23T20:00:00-08:00']]);
  const data=listingsForDate([b,a,a],'2026-12-23');
  const counts=digestCounts(data,['A'],['A:2']);
  assert.deepEqual(counts,{totalTheaters:2,totalShows:4,addedTheaters:1,addedShows:3});
  const text=digestText(data,counts,'2026-12-09T22:51:55Z','2026-12-09T22:21:55Z');
  assert.match(text,/Checked at: Dec 9, 2026, 4:51:55 PM CST/);
  assert.match(text,/2026-12-23: 5:00 PM, 9:00 PM/);
  assert.match(text,/2026-12-24: 2:00 AM/);
  assert.doesNotMatch(text,/https:|UTC|Booking link/);
  assert.ok(text.indexOf('City, AL')<text.indexOf('City, WA'));
  assert.equal(digestCounts(data,data.map(t=>t.id),showKeys(data)).addedShows,0);
  assert.match(digestText(data,counts,'2026-12-10T22:51:55Z','2026-12-09T22:51:55Z'),/Since previous check/);
});
test('business-date window uses local wall time and excludes 4 AM and every other day',()=>{
  for(const time of ['2026-12-23T00:00:00+14:00','2026-12-23T23:59:59-08:00',
    '2026-12-24T00:00:00-06:00','2026-12-24T02:50:00-06:00','2026-12-24T03:59:00',
    '2026-12-24T03:59:59.999-06:00'])assert.equal(isShowForBusinessDate(time,'2026-12-23'),true,time);
  for(const time of ['2026-12-22T23:59:59-06:00','2026-12-24T04:00:00-06:00',
    '2026-12-24T23:59:59-06:00','2026-12-25T02:50:00-06:00','2025-12-23T17:00:00',
    '2026-12-23','2026-12-23T24:00:00','2026-12-24T03:60:00','2026-12-24T03:59:60','invalid'])
    assert.equal(isShowForBusinessDate(time,'2026-12-23'),false,time);
  assert.equal(isShowForBusinessDate('2027-01-01T03:59:59','2026-12-31'),true);
  assert.equal(isShowForBusinessDate('2028-02-29T03:59:59','2028-02-28'),true);
  assert.equal(isShowForBusinessDate('2026-03-01T03:00:00','2026-02-30'),false);
});
test('Dallas business-day inventory retains overnight timestamps, booking IDs, URLs and chain codes',()=>{
  const parsed=parseListings(dallasSource);
  const data=listingsForDate([...parsed,...parsed],'2026-12-23');
  const dallas=data.find(t=>t.id==='aacbt');
  assert.deepEqual(dallas.bookings.map(s=>s.id),['dallas-evening','dallas-0200','dallas-0250','dallas-0359','dallas-035959']);
  assert.equal(dallas.chainCode,'CNMK');assert.equal(data.find(t=>t.id==='galaxy-dallas').chainCode,'GLXY');
  for(const show of dallas.bookings)assert.deepEqual(show,parsed[0].bookings.find(s=>s.id===show.id));
  assert.equal(showKeys(data).length,6);
  const historical=stabilizeShowIds(parsed,{});
  const stabilized=stabilizeShowIds(parsed,historical.aliases);
  assert.deepEqual(showKeys(listingsForDate(stabilized.theaters,'2026-12-23')),showKeys(data));
  assert.equal(digestCounts(data,data.map(t=>t.id),showKeys(data)).addedShows,0);
});
test('optional source chain codes survive merges even when a duplicate omits the field',()=>{
  const parsed=parseListings(dallasSource);
  const duplicate={...parsed[0],chainCode:undefined};
  assert.equal(mergeListings([parsed[0],duplicate])[0].chainCode,'CNMK');
  const source=structuredClone(dallasSource);delete source.theaterShowtimes.theaters[0].chainCode;
  assert.equal(parseListings(source)[0].chainCode,undefined);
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
test('AMC available Dec 23 inventory survives parsing with source movie and chain IDs',()=>{
  const url='https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=aaego&sdate=2026-12-23%2B20%3A15';
  const source={theaterShowtimes:{theaters:[{id:'aaego',name:'AMC Grapevine Mills 24',city:'Grapevine',state:'TX',chainCode:'AMC',isTicketing:true,theaterPageUrl:'/amc-grapevine-mills-24-aaego/theater-page',variants:[{amenityGroups:[{movieID:'247784',movieVariantId:247784,showtimes:[{id:575550181,type:'available',expired:false,isSoldOut:false,dateLocal:'2026-12-23T20:15:00-06:00',ticketingJumpPageURL:url}]}]}]}]}};
  const listings=listingsForDate(parseListings(source),'2026-12-23');
  assert.equal(listings.length,1);assert.equal(listings[0].chainCode,'AMC');assert.equal(listings[0].bookings.length,1);assert.equal(listings[0].bookings[0].url,url);
});
