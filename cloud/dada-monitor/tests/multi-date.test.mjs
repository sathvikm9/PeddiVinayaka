import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {DATES,dateConfig}=require('../dates.cjs');
const {cadenceFor}=require('../cadence.cjs');
const {plan,handoff}=require('../scheduler.cjs');
const {validateState}=require('../state-storage.cjs');
const {snapshot,publishSnapshot}=require('../dashboard-data.cjs');

test('each date has an independent workflow, history, feed and expiry',()=>{
  for(const field of ['workflow','stateFile','artifact','feedFile','stopAt'])assert.equal(new Set(DATES.map(d=>dateConfig(d)[field])).size,5);
  assert.equal(dateConfig(DATES[0]).stateFile,'dada-national.json');
  assert.throws(()=>dateConfig('2026-12-28'));
  for(const date of DATES){
    const state={showDate:date,checkedAt:'2026-12-13T19:00:00Z',knownTheaterIds:[],knownShowKeys:[],theaters:[]};
    assert.equal(validateState(JSON.stringify(state),date).showDate,date);
    assert.throws(()=>validateState(JSON.stringify(state),date==='2026-12-23'?'2026-12-24':'2026-12-23'));
  }
});

test('hourly and two-hour schedules align to Central slots, including odd hours and midnight',()=>{
  assert.equal(cadenceFor('2026-12-13T19:15:30Z','2026-12-24').nextScanAt,'2026-12-13T20:00:00.000Z');
  assert.equal(cadenceFor('2026-12-13T19:15:30Z','2026-12-25').nextScanAt,'2026-12-13T20:00:00.000Z');
  assert.equal(cadenceFor('2026-12-13T20:00:00Z','2026-12-25').delayMinutes,120);
  assert.equal(cadenceFor('2026-12-14T05:35:00Z','2026-12-27').nextScanAt,'2026-12-14T06:00:00.000Z');
  for(const date of DATES.slice(1))for(let minute=0;minute<120;minute++){
    const c=cadenceFor(Date.parse('2026-12-13T18:00:00Z')+minute*60000,date);
    assert.ok(c.delayMinutes>=1&&c.delayMinutes<=dateConfig(date).intervalMinutes);
  }
});

test('each date expires separately and hands off only its own workflow',async()=>{
  const at=Date.parse('2026-12-25T14:00:00Z');
  assert.equal(plan({runs:[],runId:1,eventName:'workflow_dispatch',now:at,businessDate:'2026-12-24'}).scan,false);
  assert.equal(plan({runs:[],runId:1,eventName:'workflow_dispatch',now:at,businessDate:'2026-12-25'}).scan,true);
  let dispatched;
  const github={rest:{actions:{getWorkflow:async()=>({data:{state:'active'}}),createWorkflowDispatch:async input=>{dispatched=input;}},repos:{get:async()=>({data:{default_branch:'PeddiVinayaka'}})}}};
  await handoff({github,context:{repo:{owner:'o',repo:'r'},runId:8},core:{info(){}},now:Date.parse('2026-12-13T00:00:00Z'),businessDate:'2026-12-27'});
  assert.equal(dispatched.workflow_id,'dada-dec27.yml');
  assert.deepEqual(dispatched.inputs,{predecessor_run_id:'8'});
});

test('snapshots filter the selected business date and include only its next-day early hours',()=>{
  for(const date of DATES){
    const next=`2026-12-${Number(date.slice(-2))+1}`;
    const data=snapshot({showDate:date,checkedAt:'2026-12-13T19:15:00Z',errors:[],marketCount:171,successfulMarkets:171,theaters:[{id:'a',name:'Theatre',city:'Dallas',state:'TX',bookings:[date+'T17:00:00',next+'T02:50:00',next+'T04:00:00'].map((localDateTime,i)=>({id:String(i),localDateTime}))}]});
    assert.equal(data.showDate,date);assert.equal(data.counts.shows,2);
    assert.equal(data.theaters[0].shows[1].overnight,true);
    assert.equal(data.schedule.dayIntervalMinutes,date==='2026-12-23'?15:date==='2026-12-24'?60:120);
  }
});

test('publishing preserves other dates and retries concurrent branch updates without force',async()=>{
  let head='parent1',attempts=0;const trees=[];
  const github={rest:{git:{
    getRef:async()=>({data:{object:{sha:head}}}),getCommit:async({commit_sha})=>({data:{tree:{sha:commit_sha+'tree'}}}),
    createTree:async input=>{trees.push(input);return {data:{sha:'tree'}};},
    createCommit:async()=>({data:{sha:'new'}}),
    updateRef:async input=>{assert.equal(input.force,false);if(attempts++===0){head='parent2';throw Object.assign(new Error('race'),{status:422});}}
  }}};
  await publishSnapshot({github,owner:'o',repo:'r',data:{showDate:'2026-12-24',checkedAt:'now'}});
  assert.equal(trees[0].base_tree,'parent1tree');assert.equal(trees[1].base_tree,'parent2tree');
  assert.equal(trees[1].tree[0].path,'dada-2026-12-24.json');assert.equal(attempts,2);
});
