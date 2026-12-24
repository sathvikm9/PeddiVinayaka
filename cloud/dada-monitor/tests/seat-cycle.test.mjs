import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url);
const {runSeatCycle}=require('../seat-cycle.cjs');
const {jobsFrom}=require('../seat-scan.cjs');
const {snapshot}=require('../seat-publish.cjs');
const {seatFile,inventoryFile,imageFile,seatWindow}=require('../seat-dates.cjs');
const time='2026-12-15T13:00:00Z';
const empty=date=>({version:3,movieId:'247784',showDate:date,startedAt:time,checkedAt:time,sourceCheckedAt:time,nextCheckAt:'2026-12-15T17:00:00Z',scheduleCst:['11:00','16:00','21:00'],summary:{uniqueMaps:0,attempted:0,accessRestricted:false},records:[],boxofficeTheaters:[]});
test('dated feed paths and overnight windows cannot leak Dec 23 into Dec 24',()=>{
  assert.equal(seatFile('2026-12-24'),'dada-seats-2026-12-24.json');assert.equal(inventoryFile('2026-12-24'),'dada-2026-12-24.json');assert.equal(imageFile('2026-12-24'),'dada-boxoffice-2026-12-24.png');assert.equal(seatWindow('2026-12-24').end,'2026-12-25T04:00:00');
  const i={version:1,showDate:'2026-12-24',checkedAt:time,coverage:{complete:true,method:'geographic-zip-sweep'},theaters:[{id:'a',shows:[{id:'s',localDateTime:'2026-12-25T02:00:00-06:00'}]}]};
  assert.equal(jobsFrom(i).length,1);i.theaters[0].shows[0].localDateTime='2026-12-23T23:00:00-06:00';assert.throws(()=>jobsFrom(i));
  assert.equal(snapshot(empty('2026-12-24')).showDate,'2026-12-24');assert.throws(()=>snapshot(empty('2026-12-25')));
});
test('published comparison retains only a valid earlier per-theatre summary',()=>{
  const previousScan={checkedAt:'2026-12-15T12:00:00Z',theaters:[{id:'aacbt',name:'AMC Example',city:'Plano',state:'TX',chainCode:'AMC',booked:42,grossCents:72000,known:1,priced:1,shows:1}]};
  const saved=snapshot({...empty('2026-12-23'),previousScan});
  assert.deepEqual(saved.previousScan,previousScan);
  assert.throws(()=>snapshot({...empty('2026-12-23'),previousScan:{...previousScan,checkedAt:time}}));
  assert.throws(()=>snapshot({...empty('2026-12-23'),previousScan:{...previousScan,theaters:[previousScan.theaters[0],previousScan.theaters[0]]}}));
});
test('cycle scans dates sequentially, publishes independently and produces one bundle manifest',async()=>{
  const stateDir=mkdtempSync(join(tmpdir(),'dada-cycle-')),events=[];
  const github={rest:{repos:{getContent:async({path})=>({data:{content:Buffer.from(JSON.stringify({showDate:path==='dada.json'?'2026-12-23':'2026-12-24'})).toString('base64')}})}}};
  let running=false;
  try{
    const out=await runSeatCycle({github,context:{repo:{}},core:{info(){},warning(){},setOutput(){}},stateDir,now:()=>Date.parse(time),scan:async input=>{assert.equal(running,false);running=true;events.push('scan '+input.showDate);await new Promise(r=>setTimeout(r,2));running=false;return empty(input.showDate);},render:data=>events.push('render '+data.showDate),publish:async({filePath})=>events.push('publish '+filePath.split('/').at(-1))});
    assert.equal(out.reports.length,2);assert.equal(out.failures.length,0);assert.deepEqual(events,['scan 2026-12-23','render 2026-12-23','publish dada-seats-2026-12-23.json','scan 2026-12-24','render 2026-12-24','publish dada-seats-2026-12-24.json']);
  }finally{rmSync(stateDir,{recursive:true,force:true});}
});
test('after the Dec 23 freeze, the shared cycle can publish Dec 24 but never Dec 23',async()=>{
  const stateDir=mkdtempSync(join(tmpdir(),'dada-frozen-cycle-')),events=[];
  const github={rest:{repos:{getContent:async({path})=>{
    events.push(`read ${path}`);
    return {data:{content:Buffer.from(JSON.stringify({showDate:'2026-12-24'})).toString('base64')}};
  }}}};
  try{
    const out=await runSeatCycle({github,context:{repo:{}},core:{info(){},warning(){},setOutput(){}},stateDir,now:()=>Date.parse('2026-12-23T20:00:00Z'),scan:async input=>empty(input.showDate),render(){},publish:async({filePath})=>events.push(`publish ${filePath.split('/').at(-1)}`)});
    assert.equal(out.failures.length,0);
    assert.deepEqual(events,['read dada-2026-12-24.json','read dada-seats-2026-12-24.json','publish dada-seats-2026-12-24.json']);
    assert.equal(out.reports.length,1);
  }finally{rmSync(stateDir,{recursive:true,force:true});}
});
test('after 7 AM CST on Dec 24 the seat cycle cannot publish either frozen date',async()=>{
  const stateDir=mkdtempSync(join(tmpdir(),'dada-frozen-cycle-'));
  try{
    const out=await runSeatCycle({github:{rest:{repos:{getContent(){throw Error('Frozen dates must not be read');}}}},context:{repo:{}},core:{setOutput(){}},stateDir,now:()=>Date.parse('2026-12-24T13:00:00Z'),scan(){throw Error('Frozen dates must not scan');},render(){throw Error('Frozen dates must not render');},publish(){throw Error('Frozen dates must not publish');}});
    assert.deepEqual(out.reports,[]);assert.deepEqual(out.failures,[]);
  }finally{rmSync(stateDir,{recursive:true,force:true});}
});
test('cycle reads large published inventory through the Git blob API',async()=>{
  const stateDir=mkdtempSync(join(tmpdir(),'dada-large-inventory-'));let blobs=0;
  const github={rest:{repos:{getContent:async({path})=>({data:{sha:path,encoding:'none'}})},git:{getBlob:async({file_sha})=>{
    blobs++;const data=file_sha.startsWith('dada-seats-')?empty('2026-12-23'):{showDate:'2026-12-23'};
    return {data:{encoding:'base64',content:Buffer.from(JSON.stringify(data)).toString('base64')}};
  }}}};
  try{
    const out=await runSeatCycle({github,context:{repo:{}},core:{info(){},warning(){},setOutput(){}},onlyDate:'2026-12-23',stateDir,now:()=>Date.parse(time),scan:async()=>empty('2026-12-23'),render(){},publish:async()=>{}});
    assert.equal(out.failures.length,0);assert.equal(out.reports.length,1);assert.equal(blobs,2);
  }finally{rmSync(stateDir,{recursive:true,force:true});}
});
test('access restriction on the first date stops all subsequent source checks, even if no map could publish',async()=>{
  const stateDir=mkdtempSync(join(tmpdir(),'dada-cycle-'));let reads=0;
  const github={rest:{repos:{getContent:async()=>{reads++;return {data:{content:Buffer.from(JSON.stringify({showDate:'2026-12-23'})).toString('base64')}};}}}};
  try{const out=await runSeatCycle({github,context:{repo:{}},core:{info(){},warning(){},setOutput(){}},stateDir,now:()=>Date.parse(time),scan:async()=>{const d=empty('2026-12-23');d.summary.accessRestricted=true;d.records=[{theaterId:'a',showId:'s',hash:'v2-a',localDateTime:'2026-12-23T17:00:00',checkedAt:time,status:'unavailable'}];return d;},render(){throw Error('Must not render');},publish(){throw Error('Must not publish');}});assert.equal(reads,1);assert.equal(out.reports.length,0);assert.equal(out.failures.length,1);}finally{rmSync(stateDir,{recursive:true,force:true});}
});
