import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planMarkets,rememberMarketZips} from '../dist/dada-coverage.js';
const markets=JSON.parse(readFileSync(new URL('../dada-markets.json',import.meta.url),'utf8'));
const plan=JSON.parse(readFileSync(new URL('../coverage-plan.json',import.meta.url),'utf8'));

test('national coverage includes the four verified December 23 gaps',()=>{
  for(const entry of [['Gainesville, FL','32601'],['Ocala, FL','34471'],['Royal Palm Beach, FL','33411'],['Bellingham, WA','98225']]){
    assert.ok(markets.some(m=>m[0]===entry[0]&&m[1]===entry[1]),`Missing verified market ${entry[0]}`);
  }
  assert.ok(markets.length>=175);
  assert.equal(markets.length,plan.marketCount);
  assert.ok(markets.length>1000);
  assert.equal(plan.exhaustive,false);
  assert.equal(plan.stateCount,51);
  assert.ok(plan.maxCentroidDistanceMiles<=plan.centroidSpacingMiles);
  assert.ok(plan.postalCentroids>40000);
  for(const zip of plan.excludedSearchZips||[])assert.ok(!markets.some(m=>m[1]===zip));
});

test('discovered theatre ZIPs survive disappearance and legacy state migration',()=>{
  const previous={knownMarketZips:['99999'],theaters:[{id:'t',name:'Cinema',city:'Town',state:'TX',address:'Main Street, 88888',url:'',bookings:[]}]};
  const planned=planMarkets([['Dallas, TX','75234']],previous);
  assert.deepEqual(planned.map(m=>m[1]),['75234','99999','88888']);
  const remembered=rememberMarketZips(previous.theaters,previous.knownMarketZips);
  assert.deepEqual(rememberMarketZips([],remembered),['88888','99999']);
  assert.equal(planMarkets(planned,previous).length,3);
});

test('market configuration retains all states/DC with valid unique ZIP codes',()=>{
  const zips=new Set(),states=new Set();
  for(const [name,zip] of markets){
    assert.match(zip,/^\d{5}$/);assert.ok(!zips.has(zip),`Duplicate market ZIP ${zip}`);zips.add(zip);
    const state=/, ([A-Z]{2})$/.exec(name)?.[1];assert.ok(state);states.add(state);
  }
  assert.equal(states.size,51);assert.ok(states.has('DC'));
});

test('provider ZIP mappings also apply to remembered theatre locations',()=>{
  assert.deepEqual(planMarkets([['Apache Junction, AZ','85217']],{knownMarketZips:['85117','85123']},{'85117':'85217','85123':'85223'}).map(m=>m[1]),['85217','85223']);
  for(const [source,target] of Object.entries(plan.searchZipAliases)){
    assert.match(source,/^\d{5}$/);assert.match(target,/^\d{5}$/);
    assert.ok(!markets.some(m=>m[1]===source));
  }
});
