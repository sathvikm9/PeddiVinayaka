import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {effectiveSeats}=require('../seat-reconciliation.cjs');
const group=(available,reserved,blocked=0)=>({total:available+reserved+blocked,available,reserved,blocked});
const record=(total,available,reserved,blocked,providerTotal,unitPriceCents=1848)=>({
  status:'inconsistent',groups:{standard:group(available,reserved,blocked)},reportedTotal:providerTotal,reportedAvailable:available,
  allSeatPricing:{unitPriceCents,estimatedGrossCents:reserved*unitPriceCents}
});
test('El Con front-row R positions are not booked or gross',()=>{
  assert.deepEqual(effectiveSeats(record(97,79,18,0,79)),{total:79,available:79,booked:0,blocked:0,grossCents:0,reconciled:true,excludedPositions:18});
});
test('Tracy map count is reconciled to provider capacity, not a fixed 18 seats',()=>{
  assert.deepEqual(effectiveSeats(record(41,6,35,0,36,1700)),{total:36,available:6,booked:30,blocked:0,grossCents:51000,reconciled:true,excludedPositions:5});
});
test('disagreed availability and ambiguous prices do not manufacture adjusted gross',()=>{
  const input=record(41,6,35,0,36);input.reportedAvailable=5;
  assert.equal(effectiveSeats(input).reconciled,false);
  input.reportedAvailable=6;input.allSeatPricing.unitPriceCents=null;
  assert.equal(effectiveSeats(input).grossCents,null);
});
