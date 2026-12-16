// These tests run only with the Canada package's own clean dependency install.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {MAP,listings,createSession,ticketForm,verifyLegend,seatMap,cents}=require('../omni-seats.cjs');
const pricing={adultBaseCents:2035,adultTaxCents:265,adultInclusiveCents:2300};
const cell=(seat,cls,input=false)=>`<td title="Row A Seat ${seat}"><label class="ow-cb ${cls}">${input?'<input type="checkbox">':''}<span></span></label></td>`;
const map=()=>`<table id="${MAP.slice(1)}"><tr>${cell(1,'ow-cb-av',true)}${cell(2,'ow-cb-wch',true)}${cell(3,'ow-sp')}${cell(4,'ow-hs')}</tr></table>`;
test('occupied and house seats are distinct; available wheelchair spaces are not sold',()=>{
  const r=seatMap(map(),pricing,1);
  assert.equal(r.total,4);assert.equal(r.available,2);assert.equal(r.occupied,1);assert.equal(r.blocked,1);assert.equal(r.unavailable,2);assert.equal(r.occupancy,25);
  assert.equal(r.pricing.estimatedBaseGrossCents,2035);assert.equal(r.pricing.estimatedInclusiveGrossCents,2300);assert.equal(r.remainingBasis,'excludes-accessible-spaces');
  assert.throws(()=>seatMap(map(),pricing,3),/reconcile/);
  assert.throws(()=>seatMap(map().replace('ow-sp','unknown-status'),pricing,1),/Unknown seat status/);
  assert.throws(()=>seatMap(map().replace('Seat 4','Seat 3'),pricing,1),/duplicate/);
  assert.throws(()=>seatMap(map().replace('type="checkbox"','type="checkbox" checked'),pricing,1),/selected/);
});
test('seat decoder requires the source legend to confirm occupied versus blocked',()=>{
  verifyLegend('.ow-sp span {background:url("../images/Oc.png")} .ow-hs span {background:url("../images/Hs.png")}');
  assert.throws(()=>verifyLegend('.ow-sp span {background:url("../images/Hs.png")}'),/changed/);
});
test('public show discovery retains regular and recliner IDs at the same time',()=>{
  const p=id=>({schDateStr:'2026-12-23',perfIx:id,seatsRemaining:'29',startTime:'22:00'});
  const data={a:{title:'Dada - Telugu',schAuds:{1:{name:'RIO',schPerfsReserved:{a:p('1')}},7:{name:'RIO RECLINERS',schPerfsReserved:{a:p('2')}}}},b:{title:'Dada - Tamil',schAuds:{}}};
  const html='<script>var gMovieData = '+JSON.stringify(data)+'</script>';
  const out=listings(html,'york','2026-12-23');assert.equal(out.length,2);assert.deepEqual(out.map(s=>s.perfIx),['1','2']);
  assert.throws(()=>listings(html,'not-a-theatre','2026-12-23'));
});
test('ticket form preserves its own CSRF token, selects a quantity only, and keeps price/tax separate',()=>{
  const html='<body>Dada - Telugu Reserved Seating<form name="checkout_cats" action="index.php?main_page=shopping_cart"><input type="hidden" name="securityToken" value="local-test-only"><input type="number" name="ctl00_dd_1" data-index="1" data-cat="ADULT" value="0"><input id="price1" value="23" data-netprice="20.35" data-taxamount="2.65"></form></body>';
  const f=ticketForm(html,'https://omniwebticketing5.com/york/?perfix=1');assert.equal(f.fields.get('ctl00_dd_1'),'1');assert.equal(f.fields.get('securityToken'),'local-test-only');assert.equal(f.pricing.adultBaseCents,2035);assert.equal(f.pricing.currency,null);
  assert.throws(()=>ticketForm(html.replace('2.65','2.66'),'https://omniwebticketing5.com/york/'),/disagree/);
  assert.equal(cents('17.7'),1770);assert.throws(()=>cents('NaN'));
});
test('HTTP session carries fresh cookies across the normal redirect without a browser',async()=>{
  const calls=[],responses=[new Response('form',{headers:{'Set-Cookie':'zenid=session-test-only; Path=/york; Secure; HttpOnly'}}),new Response('',{status:302,headers:{Location:'?seats=1'}}),new Response('map')];
  const session=createSession('york',async(u,o)=>{calls.push({u,o});return responses.shift();});
  await session.request(session.base+'?perfix=1');
  const result=await session.request(session.base+'index.php?main_page=shopping_cart',{method:'POST',body:'ticket-count=1'});
  assert.equal(result.html,'map');assert.equal(calls[1].o.headers.Cookie,'zenid=session-test-only');assert.equal(calls[2].o.body,undefined);assert.ok(calls[2].u.endsWith('?seats=1'));
});
test('server cannot post seat selections, follow cross-site redirects or bypass access restrictions',async()=>{
  const session=createSession('york',async()=>{throw Error('Unexpected network call');});
  await assert.rejects(session.request(session.base+'?seats=1',{method:'POST'}),/Only one normal ticket-count/);
  const redirect=createSession('york',async()=>new Response('',{status:302,headers:{Location:'https://example.com/'}}));
  await assert.rejects(redirect.request(redirect.base),/Unexpected booking origin/);
  for(const status of [401,403,429]){
    let calls=0;const restricted=createSession('york',async()=>{calls++;return new Response('',{status});});
    await assert.rejects(restricted.request(restricted.base),e=>e.restricted===true);assert.equal(calls,1);
  }
  const errorPage=createSession('york',async()=>new Response('Start Over'));
  await assert.rejects(errorPage.request(errorPage.base+'?error=14'),/booking-flow error=14/);
});
