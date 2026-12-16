import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url),{FILE,snapshot}=require('../seat-publish.cjs');
test('seat publication is separate and scheduled on the server at 11 AM, 4 PM and 9 PM CST',()=>{
  assert.equal(FILE,'dada-seats-2026-12-23.json');
  const workflow=readFileSync(new URL('../../../.github/workflows/dada-seats-dec23.yml',import.meta.url),'utf8');
  assert.match(workflow,/0 3,17,22/);assert.match(workflow,/2026-12-25T14:00:00Z/);assert.doesNotMatch(workflow,/playwright|npm start/i);
  assert.match(workflow,/github.event_name == 'schedule' \|\| inputs.report_only == true/);
  assert.match(workflow,/vars\.DADA_REPORT_EMAIL_ENABLED == 'true'/);
  const publisher=readFileSync(new URL('../seat-publish.cjs',import.meta.url),'utf8');assert.match(publisher,/base_tree:base/);assert.match(publisher,/force:false/);
});
test('seat feed validation cannot silently accept a different date',()=>{assert.throws(()=>snapshot({version:1,showDate:'2026-12-24'}));});
test('a failed source sweep cannot overwrite the last completed boxoffice snapshot with unknown totals',()=>{
  const time='2026-12-15T13:00:00Z';
  const d={version:3,movieId:'247784',showDate:'2026-12-23',scheduleCst:['11:00','16:00','21:00'],startedAt:time,checkedAt:time,sourceCheckedAt:time,nextCheckAt:'2026-12-15T17:00:00Z',summary:{uniqueMaps:1,attempted:1},records:[{theaterId:'a',showId:'s',localDateTime:'2026-12-23T17:00:00-06:00',hash:'v2-a',checkedAt:time,status:'unavailable',reason:'access-restricted'}]};
  assert.throws(()=>snapshot(d),/retaining the last completed/);
});
test('concurrent showtime updates are preserved when seat publication retries',async()=>{
  const {publishSeatFeed}=require('../seat-publish.cjs'),dir=mkdtempSync(join(tmpdir(),'dada-seat-test-'));
  const filePath=join(dir,'feed.json'),time='2026-12-15T05:00:00Z';
  writeFileSync(filePath,JSON.stringify({version:3,movieId:'247784',showDate:'2026-12-23',scheduleCst:['11:00','16:00','21:00'],startedAt:time,checkedAt:time,sourceCheckedAt:time,nextCheckAt:'2026-12-15T17:00:00Z',summary:{uniqueMaps:0,attempted:0},records:[]}));
  let gets=0,updates=0;const trees=[];
  const github={rest:{git:{
    getRef:async()=>({data:{object:{sha:'parent'+(++gets)}}}),
    getCommit:async({commit_sha})=>({data:{tree:{sha:'tree-'+commit_sha}}}),
    createTree:async args=>{trees.push(args);return {data:{sha:'newtree'}};},
    createCommit:async()=>({data:{sha:'newcommit'}}),
    updateRef:async args=>{assert.equal(args.force,false);if(++updates===1)throw Object.assign(Error('Race'),{status:422});}
  }}};
  const summary={addHeading(){return this;},addRaw(){return this;},async write(){}};
  try{
    await publishSeatFeed({github,context:{repo:{owner:'o',repo:'r'}},core:{info(){},warning(){},summary},filePath});
    assert.equal(updates,2);assert.equal(trees[0].base_tree,'tree-parent1');assert.equal(trees[1].base_tree,'tree-parent2');
    assert.ok(trees.every(t=>t.tree.length===1&&t.tree[0].path===FILE));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
