import test from 'node:test';
import assert from 'node:assert/strict';
import {parseListings,stabilizeShowIds,mergeListings} from '../dist/dada-listings.js';
import dashboard from '../dashboard-data.cjs';
const show=(id,type='available')=>({id,type,expired:false,isSoldOut:type==='soldout',dateLocal:'2026-12-23T19:50:00-06:00',ticketingJumpPageURL:`https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=aacut&sdate=2026-12-23T19:50:00&showtimehashcode=v2-${id}`});
const source=shows=>({theaterShowtimes:{theaters:[{id:'aacut',name:'West Plano',city:'Plano',state:'TX',isTicketing:true,theaterPageUrl:'/west-plano',variants:[{amenityGroups:[{movieID:'247784',showtimes:shows}]}]}]}});
test('soldout and disabled listings survive with distinct IDs at the same clock time; unknown/expired performances do not',()=>{
  const data=parseListings(source([show('sold','soldout'),show('other'),show('disabled','disabled'),show('unknown','unknown'),{...show('expired'),expired:true}]));
  assert.equal(data[0].bookings.length,3);assert.deepEqual(data[0].bookings.map(s=>s.bookingStatus),['soldout',undefined,'disabled']);
  const stable=stabilizeShowIds(data,{});assert.equal(mergeListings([...stable.theaters,...stable.theaters])[0].bookings.length,3);
  const feed=dashboard.snapshot({showDate:'2026-12-23',checkedAt:'2026-12-17T03:00:00Z',marketCount:1,successfulMarkets:1,errors:[],theaters:data});
  assert.equal(feed.counts.shows,3);assert.equal(feed.theaters[0].shows[0].bookingStatus,'soldout');assert.equal(feed.theaters[0].shows[2].bookingStatus,'disabled');
});
