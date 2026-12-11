import assert from 'node:assert/strict';
import {test} from 'node:test';
import {advanceDiscoveries,advanceShowDiscoveries} from '../dist/dada-discoveries.js';
import {showKeys,stabilizeShowIds} from '../dist/dada-listings.js';
import dashboard from '../dashboard-data.cjs';
import storage from '../state-storage.cjs';

const baselineAt='2026-12-10T16:30:00Z',first='2026-12-10T17:00:00Z',second='2026-12-10T17:30:00Z',third='2026-12-10T18:00:00Z';
const booking=(id,localDateTime='2026-12-23T17:00:00-06:00',theaterId='A')=>({
  id,localDateTime,format:'private format',
  url:`https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=${theaterId}&sdate=${localDateTime.slice(0,10)}`
});
const theater=(id='A',ids=['base'])=>({id,name:` ${id} Cinema `,city:'City',state:'TX',chainCode:'CNMK',
  address:'private address',url:'private theater URL',bookings:ids.map(showId=>booking(showId,undefined,id))});
const baseline=(theaters=[theater()])=>({checkedAt:baselineAt,showDate:'2026-12-23',successfulMarkets:171,marketCount:171,errors:[],
  theaters,knownTheaterIds:theaters.map(t=>t.id),knownShowKeys:showKeys(theaters),addedTheaterIds:[],addedShowKeys:[]});
const keys=entries=>entries.map(entry=>`${entry.theaterId}:${entry.show.id}`);
// Mirror a successful scan and its JSON persistence, without starting the monitor or making requests.
function scan(theaters,previous,checkedAt) {
  const knownTheaters=previous?.knownTheaterIds??[],knownShows=previous?.knownShowKeys??[];
  return JSON.parse(JSON.stringify({...baseline(theaters),checkedAt,
    showDiscoveries:advanceShowDiscoveries(theaters,previous,knownTheaters,knownShows,checkedAt),
    theaterDiscoveries:advanceDiscoveries(theaters,previous?.theaterDiscoveries??[],knownTheaters,checkedAt),
    addedTheaterIds:theaters.filter(t=>!knownTheaters.includes(t.id)).map(t=>t.id),
    addedShowKeys:showKeys(theaters).filter(key=>!knownShows.includes(key)),
    knownTheaterIds:[...new Set([...knownTheaters,...theaters.map(t=>t.id)])],
    knownShowKeys:[...new Set([...knownShows,...showKeys(theaters)])]
  }));
}

test('show discoveries retain one then two additions and survive a zero-add scan',()=>{
  const a=scan([theater('A',['base','one'])],baseline(),first);
  assert.deepEqual(keys(a.showDiscoveries),['A:one']);
  const b=scan([theater('A',['base','one','two','three'])],a,second);
  assert.deepEqual(keys(b.showDiscoveries),['A:one','A:three','A:two']);
  assert.deepEqual(b.addedShowKeys,['A:two','A:three']);
  const c=scan(b.theaters,b,third);
  assert.deepEqual(c.addedShowKeys,[]);assert.deepEqual(keys(c.showDiscoveries),keys(b.showDiscoveries));
  assert.equal(c.showDiscoveries[0].firstSeenAt,first);assert.equal(c.showDiscoveries[0].lastSeenAt,third);
  assert.equal(c.showDiscoveries[1].firstSeenAt,second);assert.equal(a.showDiscoveries[0].lastSeenAt,first);
  assert.deepEqual(dashboard.snapshot(c).counts,{theaters:1,shows:4,newTheaters:0,newShows:0});
  assert.equal(dashboard.snapshot(c).showDiscoveries.length,3);
  const seenKeys=new Set(keys(a.showDiscoveries));
  assert.deepEqual(keys(c.showDiscoveries).filter(key=>!seenKeys.has(key)),['A:three','A:two']);
});

test('a removed show stays unread without a stale URL even when its theatre remains listed',()=>{
  const a=scan([theater('A',['base','one'])],baseline(),first);
  const b=scan([theater()],a,second),data=dashboard.snapshot(b);
  assert.deepEqual(keys(b.showDiscoveries),['A:one']);assert.equal(b.showDiscoveries[0].lastSeenAt,first);
  assert.ok(b.showDiscoveries[0].show.url);
  assert.equal(data.theaters.length,1);assert.equal(data.showDiscoveries[0].isListed,false);
  assert.equal(data.showDiscoveries[0].bookingUrl,undefined);
  assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(data)).showDiscoveries[0],'bookingUrl'),false);
  const c=scan([],b,third);
  assert.deepEqual(dashboard.snapshot(c).showDiscoveries,data.showDiscoveries);
  const returned=scan(a.theaters,c,third);
  assert.equal(returned.showDiscoveries[0].firstSeenAt,first);assert.equal(returned.showDiscoveries[0].lastSeenAt,third);
  assert.equal(dashboard.snapshot(returned).showDiscoveries[0].isListed,true);
});

test('later same-clock IDs are separate discoveries through ID stabilization and per-show Seen keys',()=>{
  const initial=theater('A',['base','old']),aliases=stabilizeShowIds([initial],{}).aliases;
  const a=scan([initial],baseline(),first),oldKeys=new Set(keys(a.showDiscoveries));
  const later=stabilizeShowIds([theater('A',['base','replacement'])],{
    ...aliases,'A:time:2026-12-23T17:00:00-06:00:private format':'old'
  });
  assert.deepEqual(later.theaters[0].bookings.map(s=>s.id),['base','replacement']);
  const b=scan(later.theaters,a,second),data=dashboard.snapshot(b);
  assert.deepEqual(keys(b.showDiscoveries),['A:old','A:replacement']);
  assert.deepEqual(keys(b.showDiscoveries).filter(key=>!oldKeys.has(key)),['A:replacement']);
  assert.equal(data.showDiscoveries[0].isListed,false);assert.equal(data.showDiscoveries[0].bookingUrl,undefined);
  assert.equal(data.showDiscoveries[1].isListed,true);assert.ok(data.showDiscoveries[1].bookingUrl);
});

test('a new theatre initial lineup belongs only to theatre discoveries; later extras belong to shows',()=>{
  const a=scan([theater(),theater('B',['one','two'])],baseline(),first);
  assert.deepEqual(a.showDiscoveries,[]);assert.deepEqual(a.theaterDiscoveries.map(t=>t.id),['B']);
  const b=scan([theater(),theater('B',['one','two','three'])],a,second);
  assert.deepEqual(keys(b.showDiscoveries),['B:three']);assert.deepEqual(b.theaterDiscoveries.map(t=>t.id),['B']);
  assert.equal(b.theaterDiscoveries[0].firstSeenAt,first);
  const data=dashboard.snapshot(b);
  assert.deepEqual(data.discoveries.map(t=>t.id),['B']);assert.deepEqual(data.showDiscoveries.map(s=>s.key),['B:three']);
  const sharedIds=scan([theater('A',['base','shared']),theater('B',['one','two','three','shared'])],b,third);
  assert.ok(keys(sharedIds.showDiscoveries).includes('A:shared'));assert.ok(keys(sharedIds.showDiscoveries).includes('B:shared'));
});

test('baseline and migration seed only the last additions at existing theatres, including disappeared additions',()=>{
  assert.deepEqual(scan([theater()],undefined,baselineAt).showDiscoveries,[]);
  assert.deepEqual(scan([theater()],baseline(),first).showDiscoveries,[]);
  const legacy={...baseline([theater('A',['base','gone','still']),theater('B',['new-theatre-show'])]),
    checkedAt:first,addedShowKeys:['A:gone','A:still','B:new-theatre-show'],addedTheaterIds:['B']};
  const a=scan([theater('A',['base','still','extra']),theater('B',['new-theatre-show'])],legacy,second);
  assert.deepEqual(keys(a.showDiscoveries),['A:gone','A:still','A:extra']);
  assert.deepEqual(a.showDiscoveries.map(s=>[s.firstSeenAt,s.lastSeenAt]),[[first,first],[first,second],[second,second]]);
  assert.equal(dashboard.snapshot(a).showDiscoveries[0].isListed,false);
  const vanished=scan([],legacy,second);
  assert.deepEqual(keys(vanished.showDiscoveries),['A:gone','A:still']);
  assert.ok(dashboard.snapshot(vanished).showDiscoveries.every(s=>!s.isListed&&s.bookingUrl===undefined));
  const alreadyMigrated={...legacy,showDiscoveries:[]};
  assert.deepEqual(scan(legacy.theaters,alreadyMigrated,second).showDiscoveries,[]);
});

test('matching current shows refresh metadata without mutating history or losing optional chain codes',()=>{
  const a=scan([theater('A',['base','one'])],baseline(),first),original=structuredClone(a);
  const updated={...theater('A',['base','one']),name:'Renamed',city:'New City',state:'IL',chainCode:undefined};
  updated.bookings[1]=booking('one','2026-12-24T02:50:00-06:00');
  const b=scan([updated],a,second),entry=b.showDiscoveries[0];
  assert.equal(entry.theaterName,'Renamed');assert.equal(entry.city,'New City');assert.equal(entry.state,'IL');
  assert.equal(entry.chainCode,'CNMK');assert.deepEqual(entry.show,updated.bookings[1]);
  assert.equal(entry.firstSeenAt,first);assert.equal(entry.lastSeenAt,second);assert.deepEqual(a,original);
  const c=scan([{...updated,chainCode:'GLXY'}],b,third);
  assert.equal(c.showDiscoveries[0].chainCode,'GLXY');
  const published=dashboard.snapshot(c).showDiscoveries[0];
  assert.equal(published.localDateTime,updated.bookings[1].localDateTime);assert.equal(published.overnight,true);
  assert.equal(published.businessDate,'2026-12-23');assert.equal(published.bookingUrl,updated.bookings[1].url);
});

test('corrupt discovery timestamps and malformed ledgers fail instead of resetting unread history',()=>{
  const state=scan([theater('A',['base','one'])],baseline(),first);
  assert.deepEqual(storage.validateState(JSON.stringify(state)).showDiscoveries,state.showDiscoveries);
  for(const field of ['firstSeenAt','lastSeenAt'])for(const value of ['invalid','',null,42,'1','2026-12-10',
    '2026-02-30T17:00:00Z','2026-12-10T24:00:00Z','2026-12-10T17:60:00Z']){
    const bad=structuredClone(state);bad.showDiscoveries[0][field]=value;
    assert.throws(()=>scan(state.theaters,bad,second),/Invalid show discovery history/);
    assert.throws(()=>storage.validateState(JSON.stringify(bad)),/Invalid show discovery history/);
  }
  const reversed=structuredClone(state);reversed.showDiscoveries[0].firstSeenAt=third;
  assert.throws(()=>scan(state.theaters,reversed,second),/Invalid show discovery history/);
  assert.throws(()=>storage.validateState(JSON.stringify(reversed)),/Invalid show discovery history/);
  for(const showDiscoveries of [null,{},[null]]){
    const bad={...state,showDiscoveries};
    assert.throws(()=>scan(state.theaters,bad,second),/Invalid show discovery history/);
    assert.throws(()=>storage.validateState(JSON.stringify(bad)),/Invalid show discovery history/);
  }
  assert.throws(()=>scan(state.theaters,state,'invalid'),/Invalid show discovery timestamp/);
  const legacy={...state,showDiscoveries:undefined,checkedAt:'invalid'};
  assert.throws(()=>scan(state.theaters,legacy,second),/Invalid show discovery migration timestamp/);
});

test('public show discoveries use a flat whitelist and only current validated booking links',()=>{
  const state=scan([theater('A',['base','one'])],baseline(),first);
  state.SMTP_PASS='private secret';state.notificationHistory='private history';
  Object.assign(state.showDiscoveries[0],{address:'private address',url:'private URL',pendingTheaters:['private'],secret:'private secret'});
  state.showDiscoveries[0].show.secret='private booking secret';
  const original=structuredClone(state),data=dashboard.snapshot(state),entry=data.showDiscoveries[0];
  assert.equal(data.version,1);assert.equal(entry.key,'A:one');assert.equal(entry.theaterName,'A Cinema');
  assert.deepEqual(Object.keys(entry).sort(),['key','theaterId','theaterName','city','state','chainCode','id',
    'localDateTime','businessDate','overnight','firstSeenAt','lastSeenAt','isListed','bookingUrl'].sort());
  assert.equal(entry.bookingUrl,state.theaters[0].bookings[1].url);assert.equal(entry.isListed,true);
  assert.deepEqual({...data,showDiscoveries:[]},dashboard.snapshot({...state,showDiscoveries:undefined}));
  assert.doesNotMatch(JSON.stringify(data),/private|secret|SMTP|address|notificationHistory|pendingTheaters|knownShowKeys/);
  assert.deepEqual(state,original);
  state.theaters[0].bookings[1].url+='&showtimehashcode=current-only';
  assert.equal(dashboard.snapshot(state).showDiscoveries[0].bookingUrl,state.theaters[0].bookings[1].url);
  assert.notEqual(dashboard.snapshot(state).showDiscoveries[0].bookingUrl,state.showDiscoveries[0].show.url);
  for(const url of [undefined,'javascript:alert(1)',
    'https://tickets.fandango.com.evil.example/mobileexpress/seatselection?mid=247784&tid=A&sdate=2026-12-23',
    'https://tickets.fandango.com/mobileexpress/seatselection?mid=OTHER&tid=A&sdate=2026-12-23',
    'https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=B&sdate=2026-12-23',
    'https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=A&sdate=2026-12-24']){
    state.theaters[0].bookings[1].url=url;
    const show=dashboard.snapshot(state).showDiscoveries[0];
    assert.equal(show.isListed,true);assert.equal(show.bookingUrl,undefined);
  }
  for(const [raw,expected] of [[' NEW_CHAIN-7 ','NEW_CHAIN-7'],[undefined,undefined],
    [{secret:'private'},undefined],['<script>alert(1)</script>',undefined],['A'.repeat(33),undefined]]){
    state.showDiscoveries[0].chainCode=raw;
    const feed=dashboard.snapshot(state);assert.equal(feed.showDiscoveries[0].chainCode,expected);
    assert.doesNotMatch(JSON.stringify(feed),/script|secret|private/);
  }
});
