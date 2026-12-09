import {test} from 'node:test';
import assert from 'node:assert/strict';
import dashboard from '../dashboard-data.cjs';

test('dashboard feed is date-limited, matches additions and never exports private fields',()=>{
  const state={showDate:'2026-12-23',checkedAt:'2026-12-09T23:00:00Z',successfulMarkets:171,marketCount:171,errors:[],
    SMTP_PASS:'secret',lastEmailAt:'private',knownShowKeys:['private'],addedTheaterIds:['A'],addedShowKeys:['A:1'],
    theaters:[{id:'A',name:'A',city:'City',state:'AL',address:'omit',url:'omit',bookings:[{id:'1',localDateTime:'2026-12-23T17:00:00-06:00',url:'https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=247784&tid=A&sdate=2026-12-23%2B17%3A00'},{id:'2',localDateTime:'2026-12-24T02:00:00-06:00'}]}]};
  const data=dashboard.snapshot(state);
  assert.deepEqual(data.counts,{theaters:1,shows:1,newTheaters:1,newShows:1});
  assert.ok(data.theaters[0].isNew);assert.equal(data.theaters[0].shows.length,1);
  assert.doesNotMatch(JSON.stringify(data),/secret|private|SMTP|address|omit/);
  assert.equal(new URL(data.theaters[0].shows[0].bookingUrl).hostname,'tickets.fandango.com');
  assert.equal(data.theaters[0].url,undefined);
  for(const bad of ['javascript:alert(1)','https://tickets.fandango.com.evil.example/?mid=247784&tid=A&sdate=2026-12-23','https://tickets.fandango.com/transaction/ticketing/mobile/jump.aspx?mid=OTHER&tid=A&sdate=2026-12-23']){
    state.theaters[0].bookings[0].url=bad;
    assert.equal(dashboard.snapshot(state).theaters[0].shows[0].bookingUrl,undefined);
  }
  assert.throws(()=>dashboard.snapshot({...state,successfulMarkets:0}));
});
