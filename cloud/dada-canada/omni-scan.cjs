const fs=require('node:fs/promises'),path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {THEATRES,DATES,listings,createSession,fetchMap}=require('./omni-seats.cjs');
async function run({dates=DATES,output=path.join(__dirname,'state/dada-canada-server.json')}={}){
  if(!dates.length||dates.some(d=>!DATES.includes(d)))throw Error('Unsupported dates');
  const data={version:1,movie:'Dada - Telugu',country:'CA',currency:null,timeZone:'America/Toronto',startedAt:new Date().toISOString(),dates,records:[],discoveryErrors:[],accessRestricted:false},shows=[],cssCache=new Map();
  for(const slug of Object.keys(THEATRES)){
    for(const date of dates){
      try{const session=createSession(slug),source=await session.request(session.base+'?schdate='+date);shows.push(...listings(source.html,slug,date));}
      catch(e){data.discoveryErrors.push({slug,date,reason:e.message});if(e.restricted)data.accessRestricted=true;}
      if(data.accessRestricted)break;
      await delay(500);
    }
    if(data.accessRestricted)break;
  }
  if(shows.length>80)throw Error('Unexpectedly large inventory; refusing unbounded requests');
  for(const show of shows){
    if(data.accessRestricted)break;
    try{data.records.push(await fetchMap(show,{cssCache}));}
    catch(e){data.records.push({...show,checkedAt:new Date().toISOString(),status:'unavailable',reason:e.message,total:null,available:null,occupied:null,unavailable:null,occupancy:null,pricing:null});if(e.restricted)data.accessRestricted=true;}
    console.log(JSON.stringify({theatre:show.theatre,date:show.date,time:show.time,perfIx:show.perfIx,status:data.records.at(-1).status}));
    await delay(1200);
  }
  data.checkedAt=new Date().toISOString();data.summary={discovered:shows.length,attempted:data.records.length,verified:data.records.filter(r=>r.status==='ok').length,failed:data.records.filter(r=>r.status!=='ok').length};
  const verified=data.records.filter(r=>r.status==='ok');
  data.totals={total:0,available:0,occupied:0,blocked:0,estimatedBaseGrossCents:0,estimatedInclusiveGrossCents:0};
  for(const r of verified){for(const k of ['total','available','occupied','blocked'])data.totals[k]+=r[k];for(const k of ['estimatedBaseGrossCents','estimatedInclusiveGrossCents'])data.totals[k]+=r.pricing[k];}
  data.totals.complete=data.summary.verified===shows.length&&data.discoveryErrors.length===0&&!data.accessRestricted;
  if(!verified.length&&(shows.length||data.discoveryErrors.length))for(const key of Object.keys(data.totals))if(key!=='complete')data.totals[key]=null;
  await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(data,null,2));
  console.log(JSON.stringify({output,summary:data.summary,totals:data.totals,durationSeconds:Math.round((Date.parse(data.checkedAt)-Date.parse(data.startedAt))/1000)}));
  if(!data.totals.complete)process.exitCode=1;
  return data;
}
if(require.main===module)run({dates:process.env.OMNI_ONLY_DATE&&process.env.OMNI_ONLY_DATE!=='both'?[process.env.OMNI_ONLY_DATE]:DATES}).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={run};
