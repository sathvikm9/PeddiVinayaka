import assert from 'node:assert/strict';
import {test} from 'node:test';
import scheduler from '../scheduler.cjs';

const activeTime = Date.parse('2026-12-10T00:00:00Z');
const base = {runs:[],runId:20,eventName:'workflow_dispatch',now:activeTime};
const timing={timeZone:'America/Chicago',intervalMinutes:15,nextScanAt:'2026-12-10T00:15:00.000Z',delayMinutes:15,timerEnvironment:'dada-timer-15m'};

test('first run starts a scan and timer, and recovery cron does the same', () => {
  assert.deepEqual(scheduler.plan(base),{scan:true,relay:true,existingRunId:undefined,...timing});
  assert.equal(scheduler.plan({...base,eventName:'schedule'}).relay,true);
});
test('watchdog and manual refresh do not create competing timer chains', () => {
  const runs=[{id:10,status:'waiting'}];
  assert.deepEqual(scheduler.plan({...base,runs,eventName:'schedule'}),{scan:false,relay:false,existingRunId:10,...timing});
  assert.deepEqual(scheduler.plan({...base,runs}),{scan:true,relay:false,existingRunId:10,...timing});
  assert.equal(scheduler.plan({...base,runs,predecessor:'10'}).relay,true);
  assert.equal(scheduler.plan({...base,runs:[{id:10,status:'completed'}]}).relay,true);
  assert.equal(scheduler.plan({...base,historyOnly:true}).relay,false);
});
test('expiry stops scanning and relaying', () => {
  assert.equal(scheduler.plan({...base,now:Date.parse('2026-12-24T13:59:00Z')}).scan,true);
  const result=scheduler.plan({...base,now:Date.parse('2026-12-24T14:00:00Z')});
  assert.equal(result.scan,false);assert.equal(result.relay,false);
});
test('handoff dispatches the default branch without propagating the short test timer', async () => {
  const calls=[];
  const github={rest:{actions:{getWorkflow:async()=>({data:{state:'active'}}),createWorkflowDispatch:async args=>calls.push(args)},repos:{get:async()=>({data:{default_branch:'PeddiVinayaka'}})}}};
  const context={repo:{owner:'sathvikm9',repo:'PeddiVinayaka'},runId:20};
  const core={info:()=>{}};
  assert.equal(await scheduler.handoff({github,context,core,now:activeTime}),true);
  assert.deepEqual(calls[0],{owner:'sathvikm9',repo:'PeddiVinayaka',workflow_id:'dada-digest.yml',ref:'PeddiVinayaka',inputs:{predecessor_run_id:'20'}});
  github.rest.actions.getWorkflow=async()=>({data:{state:'disabled_manually'}});
  assert.equal(await scheduler.handoff({github,context,core,now:activeTime}),false);
  assert.equal(calls.length,1);
  assert.equal(await scheduler.handoff({github:{},context,core,now:Date.parse('2026-12-25T00:00:00Z')}),false);
});
