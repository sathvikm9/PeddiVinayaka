import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url),{FILE,snapshot}=require('../seat-publish.cjs');
test('seat publication is separate and scheduled on the server every six hours',()=>{
  assert.equal(FILE,'dada-seats-2026-12-23.json');
  const workflow=readFileSync(new URL('../../../.github/workflows/dada-seats-dec23.yml',import.meta.url),'utf8');
  assert.match(workflow,/20 0,6,12,18/);assert.match(workflow,/2026-12-24T14:00:00Z/);assert.doesNotMatch(workflow,/smtp|password|playwright|npm start/i);
  const publisher=readFileSync(new URL('../seat-publish.cjs',import.meta.url),'utf8');assert.match(publisher,/base_tree:base/);assert.match(publisher,/force:false/);
});
test('seat feed validation cannot silently accept a different date',()=>{assert.throws(()=>snapshot({version:1,showDate:'2026-12-24'}));});
