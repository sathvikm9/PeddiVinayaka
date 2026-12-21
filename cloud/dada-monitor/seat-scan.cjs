const {parseSeatCounts,publicRecord}=require('./seat-counts.cjs');
const fs=require('node:fs');
const {SCHEDULE_CST,nextSeatCheck}=require('./seat-schedule.cjs');
const {snapshotTheaters}=require('./seat-inventory.cjs');
const {SEAT_DATES,seatWindow}=require('./seat-dates.cjs');
const {applyManualFallbacks}=require('./manual-seat-fallbacks.cjs');

function jobsFrom(input){
  if(input?.version!==1||!SEAT_DATES.includes(input.showDate)||!Array.isArray(input.theaters)||!Number.isFinite(Date.parse(input.checkedAt))||input.coverage?.complete!==true||input.coverage?.method!=='geographic-zip-sweep')throw Error('Complete current supported-date inventory required');
  const window=seatWindow(input.showDate);
  const jobs=[],seen=new Set();
  for(const t of input.theaters)for(const s of t.shows??[]){
    if(typeof t.id!=='string'||typeof s.id!=='string')throw Error('Invalid show identity');
    const time=String(s.localDateTime),local=time.slice(0,19);
    if(!/^2026-12-\d\dT\d\d:\d\d:\d\d/.test(time)||local<window.start||local>=window.end)throw Error('Out-of-date show inventory');
    const key=`${t.id}:${s.id}`;if(seen.has(key))throw Error('Duplicate listing');seen.add(key);
    let hash=null;
    try{const url=new URL(s.bookingUrl),candidate=url.searchParams.get('showtimehashcode');
      if(url.protocol==='https:'&&url.hostname==='tickets.fandango.com'&&!url.username&&!url.password&&url.searchParams.get('mid')==='247784'&&url.searchParams.get('tid')?.toLowerCase()===t.id.toLowerCase()&&/^v2-[a-zA-Z0-9_-]+$/.test(candidate)&&url.searchParams.get('sdate')?.slice(0,10)===time.slice(0,10))hash=candidate;
    }catch{}
    jobs.push({theaterId:t.id,showId:s.id,localDateTime:s.localDateTime,hash});
  }
  return jobs;
}

async function scanSeats(input,{fetchImpl=fetch,now=Date.now,pause=ms=>new Promise(r=>setTimeout(r,ms)),budgetMs=12*60000,onInvalidMap=()=>{},minIntervalMs=1000,retryDelayMs=30000}={}){
  const jobs=jobsFrom(input),startedAt=new Date(now()).toISOString(),deadline=now()+budgetMs;
  if(now()-Date.parse(input.checkedAt)>3*3600000||Date.parse(input.checkedAt)>now()+5*60000)throw Error('Showtime inventory is stale or future-dated');
  const unique=new Map();for(const job of jobs){if(!job.hash)continue;const key=`${job.theaterId}:${job.hash}`;if(!unique.has(key))unique.set(key,job);}
  const queue=[...unique],results=new Map();let cursor=0,restricted=false,attempted=0,rechecked=0,nextRequestAt=now();
  async function pace(){const slot=Math.max(now(),nextRequestAt);nextRequestAt=slot+minIntervalMs;if(slot>now())await pause(slot-now());}
  async function read(job){
    for(let attempt=0;attempt<2;attempt++){
      if(restricted)return {status:'unavailable',reason:'access-restricted'};
      await pace();if(restricted)return {status:'unavailable',reason:'access-restricted'};
      const timeout=Math.min(20000,deadline-now());if(timeout<=0)return {status:'unavailable',reason:'not-checked'};
      try{
        const url=`https://www.fandango.com/napi/seatMap/${encodeURIComponent(job.hash)}`;
        const response=await fetchImpl(url,{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest',Referer:'https://www.fandango.com/dada-2026-247784/movie-overview'},signal:AbortSignal.timeout(timeout)});
        if([403,429].includes(response.status)){restricted=true;return {status:'unavailable',reason:'access-restricted'};}
        if(!response.ok){
          if(attempt===0&&[408,500,502,503,504].includes(response.status)&&!restricted){await pause(1000);continue;}
          let reason='source-error';
          try{const errors=await response.json();if(Array.isArray(errors)){if(errors.some(e=>e.id==='PerformanceSoldOut'))reason='sold-out';else if(errors.some(e=>e.id==='GeneralAdmissionShowtimeError'))reason='general-admission';else if(errors.some(e=>e.id==='GeometryNotFound'))reason='missing-geometry';}}catch{}
          onInvalidMap({theaterId:job.theaterId,validation:`HTTP ${response.status}`,reason});return {status:'unavailable',reason};
        }
        let body;try{body=await response.json();}catch{return {status:'unavailable',reason:'invalid-map'};}
        try{return parseSeatCounts(body,job.theaterId,{...job,movieId:'247784'});}catch(error){
          const counter=key=>Array.isArray(body?.seats)?body.seats.reduce((out,s)=>{const value=String(s?.[key]).slice(0,40);out[value]=(out[value]||0)+1;return out;},{}):{};
          onInvalidMap({theaterId:job.theaterId,validation:error.message,reportedTotal:body?.totalSeatCount,reportedAvailable:body?.totalAvailableSeatCount,mappedTotal:Array.isArray(body?.seats)?body.seats.length:null,statuses:counter('status'),types:counter('type')});
          return {status:'unavailable',reason:'invalid-map'};
        }
      }catch{if(attempt===0&&!restricted&&now()<deadline){await pause(1000);continue;}return {status:'unavailable',reason:'source-error'};}
    }
  }
  async function worker(){
    while(cursor<queue.length){const [key,job]=queue[cursor++];
      const result=restricted?{status:'unavailable',reason:'access-restricted'}:now()>=deadline?{status:'unavailable',reason:'not-checked'}:(attempted++,await read(job));
      results.set(key,{...result,checkedAt:new Date(now()).toISOString()});
    }
  }
  await Promise.all([worker(),worker()]);
  const failed=queue.filter(([key])=>{const r=results.get(key);return r?.status==='unavailable'&&r.reason!=='sold-out'||r?.allSeatPricing?.estimatedGrossCents===null;});
  if(failed.length&&!restricted&&deadline-now()>retryDelayMs+20000){
    await pause(retryDelayMs);
    for(const [key,job] of failed){
      if(restricted||now()>=deadline)break;
      rechecked++;const previous=results.get(key),retry=await read(job);
      if(previous.status==='unavailable'||retry.status!=='unavailable')results.set(key,{...retry,checkedAt:new Date(now()).toISOString()});
    }
  }
  const records=jobs.map(job=>publicRecord({...job,...(job.hash?results.get(`${job.theaterId}:${job.hash}`):{status:'unavailable',reason:'not-checked',checkedAt:new Date(now()).toISOString()})}));
  const checkedAt=new Date(now()).toISOString();
  const nextCheckAt=nextSeatCheck(now());
  return applyManualFallbacks({version:3,movieId:'247784',showDate:input.showDate,startedAt,checkedAt,sourceCheckedAt:input.checkedAt,nextCheckAt,scheduleCst:SCHEDULE_CST,
    summary:{shows:records.length,uniqueMaps:unique.size,attempted,rechecked,verified:records.filter(r=>r.status==='ok').length,mapDerived:records.filter(r=>r.status==='inconsistent').length,mapOnly:records.filter(r=>r.status==='map-only').length,unavailable:records.filter(r=>r.status==='unavailable').length,accessRestricted:restricted},records,boxofficeTheaters:snapshotTheaters(input,records)});
}

if(require.main===module){
  const input=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const diagnostics=[];
  scanSeats(input,{onInvalidMap:item=>diagnostics.push(item)}).then(data=>{fs.writeFileSync(process.argv[3],JSON.stringify(data));console.log(JSON.stringify({checkedAt:data.checkedAt,summary:data.summary,validationFailures:diagnostics}));}).catch(error=>{console.error(error.message);process.exitCode=1;});
}
module.exports={jobsFrom,scanSeats};
