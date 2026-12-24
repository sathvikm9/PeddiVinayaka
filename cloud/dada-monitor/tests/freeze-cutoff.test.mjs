import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {cutoffFor,isAfterCutoff}=require('../freeze-cutoff.cjs');

test('Dec 24 through 27 stop at 7 AM Central, while Dec 23 retains its earlier freeze decision',()=>{
  assert.equal(cutoffFor('2026-12-23'),'2026-12-23T19:00:00Z');
  for(const date of ['2026-12-24','2026-12-25','2026-12-26','2026-12-27']){
    assert.equal(cutoffFor(date),`${date}T13:00:00Z`);
    assert.equal(isAfterCutoff(date,`${date}T12:59:59.999Z`),false);
    assert.equal(isAfterCutoff(date,`${date}T13:00:00Z`),true);
  }
  assert.equal(cutoffFor('2026-12-28'),null);
});
