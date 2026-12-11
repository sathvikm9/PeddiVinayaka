import assert from 'node:assert/strict';
import {test} from 'node:test';
import {advanceDiscoveries} from '../dist/dada-discoveries.js';
import dashboard from '../dashboard-data.cjs';

const theater=id=>({id,name:id,city:'City',state:'TX',address:'private address',url:'private url',bookings:[{id,localDateTime:'2026-12-23T17:00:00-06:00',format:'Standard',url:`https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=${id}&sdate=2026-12-23`}]});
const first='2026-12-10T17:00:00Z',second='2026-12-10T17:30:00Z';
test('discoveries accumulate across scans, even when latest additions change',()=>{
  const a=advanceDiscoveries(['A','B','C'].map(theater),[],['A'],first);
  assert.deepEqual(a.map(t=>t.id),['B','C']);
  const b=advanceDiscoveries(['A','B','C','D','E'].map(theater),a,['A','B','C'],second);
  assert.deepEqual(b.map(t=>t.id),['B','C','D','E']);assert.equal(b[0].firstSeenAt,first);assert.equal(b[0].lastSeenAt,second);
  assert.equal(a[0].lastSeenAt,first);
});
test('removed listings remain in the ledger but are not presented as bookable',()=>{
  const history=advanceDiscoveries([theater('B')],[],[],first);
  const later=advanceDiscoveries([],history,['B'],second);
  const data=dashboard.snapshot({showDate:'2026-12-23',checkedAt:second,successfulMarkets:171,marketCount:171,errors:[],theaters:[],theaterDiscoveries:later});
  assert.equal(data.discoveries.length,1);assert.equal(data.discoveries[0].isListed,false);assert.deepEqual(data.discoveries[0].shows,[]);
  assert.equal(data.counts.theaters,0);assert.doesNotMatch(JSON.stringify(data),/private address|private url/);
});
test('baseline theatres are not all marked new during migration',()=>{
  assert.deepEqual(advanceDiscoveries([theater('A')],[],['A'],first),[]);
  assert.equal(advanceDiscoveries([theater('A')],[],['A'],second,['A'],first)[0].firstSeenAt,first);
  assert.throws(()=>advanceDiscoveries([],[{...theater('A'),firstSeenAt:'invalid',lastSeenAt:first}],[],second));
});
test('migration retains last-scan discoveries even if they temporarily disappear',()=>{
  const history=advanceDiscoveries([theater('A')],[],['A','B'],second,['B'],first,[theater('A'),theater('B')]);
  assert.deepEqual(history.map(t=>t.id),['B']);assert.equal(history[0].lastSeenAt,first);
  const later=advanceDiscoveries([theater('A'),theater('B')],history,['A','B'],second);
  assert.equal(later[0].firstSeenAt,first);assert.equal(later[0].lastSeenAt,second);
});
test('chain codes persist through discovery updates, missing optional metadata and removed listings',()=>{
  const listing={...theater('B'),chainCode:'CNMK'};
  const history=advanceDiscoveries([listing],[],[],first);
  const later=advanceDiscoveries([theater('B')],history,['B'],second);
  assert.equal(later[0].chainCode,'CNMK');assert.equal(later[0].firstSeenAt,first);assert.equal(later[0].lastSeenAt,second);
  const removed=advanceDiscoveries([],later,['B'],second);
  assert.equal(removed[0].chainCode,'CNMK');
  const data=dashboard.snapshot({showDate:'2026-12-23',checkedAt:second,successfulMarkets:171,marketCount:171,errors:[],theaters:[],theaterDiscoveries:removed});
  assert.equal(data.discoveries[0].chainCode,'CNMK');assert.equal(data.discoveries[0].firstSeenAt,first);
  assert.deepEqual(data.discoveries[0].shows,[]);
  const updated=advanceDiscoveries([{...listing,chainCode:'GLXY'}],later,['B'],second);
  assert.equal(updated[0].chainCode,'GLXY');assert.equal(history[0].chainCode,'CNMK');
});
