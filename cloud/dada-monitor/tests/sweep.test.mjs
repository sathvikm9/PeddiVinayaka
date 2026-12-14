import test from 'node:test';
import assert from 'node:assert/strict';
import {sweepMarkets} from '../dist/dada-sweep.js';
const markets=[['A','11111'],['B','22222']];
test('a transient service error gets one delayed retry without losing successful markets',async()=>{
  const calls=[],waits=[];let first=true;
  const result=await sweepMarkets(markets,async zip=>{calls.push(zip);if(zip==='11111'&&first){first=false;throw Error('Source error: unable to retrieve movie showtimes');}return [];},()=>false,()=>{},async ms=>waits.push(ms));
  assert.deepEqual(calls,['11111','22222','11111']);assert.deepEqual(waits,[2000]);assert.equal(result.successfulMarkets,2);assert.deepEqual(result.errors,[]);
});
test('403/429 halt the stream and are never retried',async()=>{
  for(const status of [403,429]){let blocked=false,calls=0;const result=await sweepMarkets(markets,async()=>{calls++;blocked=true;throw Error(`HTTP ${status}`);},()=>blocked,()=>{},async()=>assert.fail('No retry delay'));
    assert.equal(calls,1);assert.equal(result.successfulMarkets,0);assert.ok(result.errors.length);
  }
});
test('permanent errors do not retry; persistent transient errors still fail completeness',async()=>{
  for(const message of ['Missing theater showtime inventory','HTTP 503']){let calls=0;const result=await sweepMarkets([markets[0]],async()=>{calls++;throw Error(message);},()=>false,()=>{},async()=>{});assert.equal(calls,message==='HTTP 503'?2:1);assert.equal(result.successfulMarkets,0);assert.equal(result.errors.length,1);}
});
