import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const markets=JSON.parse(readFileSync(new URL('../dada-markets.json',import.meta.url),'utf8'));

test('national coverage includes the four verified December 23 gaps',()=>{
  for(const entry of [['Gainesville, FL','32601'],['Ocala, FL','34471'],['Royal Palm Beach, FL','33411'],['Bellingham, WA','98225']]){
    assert.ok(markets.some(m=>m[0]===entry[0]&&m[1]===entry[1]),`Missing verified market ${entry[0]}`);
  }
  assert.ok(markets.length>=175);
});

test('market configuration retains all states/DC with valid unique ZIP codes',()=>{
  const zips=new Set(),states=new Set();
  for(const [name,zip] of markets){
    assert.match(zip,/^\d{5}$/);assert.ok(!zips.has(zip),`Duplicate market ZIP ${zip}`);zips.add(zip);
    const state=/, ([A-Z]{2})$/.exec(name)?.[1];assert.ok(state);states.add(state);
  }
  assert.equal(states.size,51);assert.ok(states.has('DC'));
});
