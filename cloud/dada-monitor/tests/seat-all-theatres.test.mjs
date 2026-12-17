import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url),{runSeatCycle}=require('../seat-cycle.cjs'),{parseSeatCounts}=require('../seat-counts.cjs'),{boxofficeData}=require('../boxoffice-report.cjs');
const time='2026-12-17T06:00:00Z';
const chains=['REGL','CNMK','AMC','INDEPENDENT'];
function fixture(date,soldout=false){
  const records=chains.map((_,i)=>{
    const id='arbitrary-'+i,identity={theaterId:id,showId:'1',hash:'v2-'+id,localDateTime:date+'T17:00:00-06:00',checkedAt:time};
    if(soldout)return {...identity,status:'unavailable',reason:'sold-out'};
    return {...identity,...parseSeatCounts({tmsId:id,totalSeatCount:2,totalAvailableSeatCount:2,areas:[{id:'1',ticketInfo:[{desc:'Adult',price:'10.00',admissionsPerTicket:1}]}],seats:[1,2].map(column=>({row:1,column,type:'standard',status:'A',areaId:'1'}))},id)};
  });
  return {version:3,movieId:'247784',showDate:date,startedAt:time,checkedAt:time,sourceCheckedAt:time,nextCheckAt:'2026-12-17T17:00:00Z',scheduleCst:['11:00','16:00','21:00'],summary:{uniqueMaps:4,attempted:4},records,boxofficeTheaters:records.map((r,i)=>({id:r.theaterId,name:'Test theatre '+i,city:'Test',state:'TX',chainCode:chains[i],shows:[{id:r.showId,localDateTime:r.localDateTime,bookingStatus:soldout?'soldout':undefined,bookingUrl:`https://tickets.fandango.com/mobileexpress/seatselection?mid=247784&tid=${r.theaterId}&sdate=${date}T17:00:00&showtimehashcode=${r.hash}`}]}))};
}
test('every chain on both dates contributes recovered soldout counts to published totals and reports on successive scans',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'dada-all-theatres-')),dates=['2026-12-23','2026-12-24'],saved=new Map(dates.map(d=>[d,fixture(d)])),rendered=[];
  const github={rest:{repos:{getContent:async({path})=>{const date=path.includes('2026-12-24')?'2026-12-24':'2026-12-23';const d=path.startsWith('dada-seats-')?saved.get(date):{showDate:date};return {data:{content:Buffer.from(JSON.stringify(d)).toString('base64')}};}}}};
  try{
    for(let cycle=0;cycle<2;cycle++){
      const out=await runSeatCycle({github,context:{repo:{}},core:{info(){},warning(){},setOutput(){}},stateDir:dir,now:()=>Date.parse(time),scan:async d=>fixture(d.showDate,true),render:d=>{
        const report=boxofficeData(d);assert.equal(report.totals.booked,8);assert.equal(report.totals.capacity,8);assert.equal(report.totals.grossCents,8000);assert.equal(report.totals.soldOut,4);assert.equal(report.chains.length,4);rendered.push(d.showDate);
      },publish:async({filePath})=>{
        const d=JSON.parse(readFileSync(filePath));assert.equal(d.summary.soldOutFallbacks,4);assert.equal(d.summary.manualFallbacks,0);assert.ok(d.seatHistory.every(e=>e.movieId==='247784'&&e.localDateTime.startsWith(d.showDate)));saved.set(d.showDate,d);
      }});
      assert.equal(out.failures.length,0);assert.equal(out.reports.length,2);
    }
    assert.deepEqual(rendered,[...dates,...dates]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
