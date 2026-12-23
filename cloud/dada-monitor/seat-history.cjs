const {publicRecord}=require('./seat-counts.cjs');
const {seatFile}=require('./seat-dates.cjs');
const {historyAllowed}=require('./seat-exclusions.cjs');
const {effectiveSeats}=require('./seat-reconciliation.cjs');
const {estimateDisabled}=require('./disabled-soldout-estimates.cjs');
const key=r=>`${r.theaterId}:${r.hash}:${r.localDateTime}`;
const integer=n=>Number.isSafeInteger(n)&&n>=0;

function historyWindow(date){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid history date');
  const next=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(next.getTime())||next.toISOString().slice(0,10)!==date)throw Error('Invalid history date');
  next.setUTCDate(next.getUTCDate()+1);
  return {start:date+'T00:00:00',end:next.toISOString().slice(0,10)+'T04:00:00'};
}
function cleanSeatHistory(entries=[],date,checkedAt,movieId){
  if(!Array.isArray(entries)||entries.length>5000)throw Error('Invalid seat history');
  if(movieId!==undefined&&!/^[1-9]\d*$/.test(movieId))throw Error('Invalid history movie');
  const seen=new Set(),window=historyWindow(date);
  return entries.map(e=>{
    if(!historyAllowed(e,movieId))throw Error('History includes user-confirmed non-sale capacity');
    if(!e||typeof e.theaterId!=='string'||!/^v2-[a-zA-Z0-9_-]+$/.test(e.hash)||typeof e.localDateTime!=='string'||e.localDateTime.slice(0,19)<window.start||e.localDateTime.slice(0,19)>=window.end||typeof e.mapCheckedAt!=='string'||!Number.isFinite(Date.parse(e.mapCheckedAt))||Date.parse(e.mapCheckedAt)>Date.parse(checkedAt)||![e.total,e.booked,e.available,e.blocked].every(integer)||!e.total||e.total!==e.booked+e.available+e.blocked||e.unitPriceCents!==null&&(!integer(e.unitPriceCents)||e.unitPriceCents>100000)||seen.has(key(e)))throw Error('Invalid verified seat history entry');
    const reconciled=e.capacityBasis!==undefined;
    if(e.movieId!==undefined&&(!/^[1-9]\d*$/.test(e.movieId)||movieId!==undefined&&e.movieId!==movieId))throw Error('History belongs to a different movie');
    if(reconciled&&(e.capacityBasis!=='provider-excludes-non-sale'||!integer(e.excludedMapPositions)||!e.excludedMapPositions||e.blocked!==0||e.mappedTotal!==e.total+e.excludedMapPositions))throw Error('Invalid reconciled seat capacity');
    seen.add(key(e));return {...(e.movieId||movieId?{movieId:e.movieId||movieId}:{}),theaterId:e.theaterId,hash:e.hash,localDateTime:e.localDateTime,mapCheckedAt:e.mapCheckedAt,total:e.total,booked:e.booked,available:e.available,blocked:e.blocked,unitPriceCents:e.unitPriceCents,...(reconciled?{capacityBasis:e.capacityBasis,excludedMapPositions:e.excludedMapPositions,mappedTotal:e.mappedTotal}:{})};
  });
}
function mergeSeatHistory(data,...previous){
  if(typeof data.movieId!=='string'||!/^[1-9]\d*$/.test(data.movieId))throw Error('Movie-scoped seat history required');
  const found=new Map();
  const add=e=>{if(Date.parse(e.mapCheckedAt)>Date.parse(data.checkedAt))return;const old=found.get(key(e));if(!old||Date.parse(e.mapCheckedAt)>=Date.parse(old.mapCheckedAt))found.set(key(e),e);};
  for(const source of [...previous,data]){
    if(!source||source.showDate!==data.showDate||source.movieId!==data.movieId)continue;
    const retained=source.seatHistory?.filter(e=>historyAllowed(e,data.movieId));
    for(const e of cleanSeatHistory(retained,data.showDate,source.checkedAt,data.movieId))add(e);
    for(const record of source.records||[]){
      if(!['ok','inconsistent'].includes(record.status))continue;
      let r;try{r=publicRecord(record);}catch{continue;}
      const seats=effectiveSeats(r);
      if(r.status!=='ok'&&!seats.reconciled)continue;
      add({movieId:data.movieId,theaterId:r.theaterId,hash:r.hash,localDateTime:r.localDateTime,mapCheckedAt:r.checkedAt,total:seats.total,booked:seats.booked,available:seats.available,blocked:seats.blocked,unitPriceCents:seats.grossCents===null?null:r.allSeatPricing?.unitPriceCents??null,...(seats.reconciled?{capacityBasis:'provider-excludes-non-sale',excludedMapPositions:seats.excludedPositions,mappedTotal:r.mappedTotal}:{})});
    }
  }
  return cleanSeatHistory([...found.values()].sort((a,b)=>key(a).localeCompare(key(b))),data.showDate,data.checkedAt,data.movieId);
}
function applySoldOutHistory(data,history){
  const scoped=cleanSeatHistory(history,data.showDate,data.checkedAt,data.movieId);
  const index=new Map(scoped.map(e=>[key(e),e]));
  return {...data,seatHistory:scoped,records:data.records.map(record=>{
    const {soldOutFallback,soldOutEstimateDisabled,...r}=record,e=index.get(key(r));
    if(r.status==='unavailable'&&estimateDisabled(data,r))return publicRecord({...r,soldOutEstimateDisabled:true});
    if(r.status!=='unavailable'||!e)return r;
    const listed=data.boxofficeTheaters?.find(t=>t.id===r.theaterId)?.shows.find(s=>s.id===r.showId&&s.localDateTime===r.localDateTime);
    if(!listed||r.reason!=='sold-out'&&listed.bookingStatus!=='soldout')return r;
    const booked=e.total-e.blocked;
    const {manualFallback,...automated}=r;
    return publicRecord({...automated,soldOutFallback:{source:'soldout-prior-verified-map',mapCheckedAt:e.mapCheckedAt,confirmedAt:r.reason==='sold-out'?r.checkedAt:data.sourceCheckedAt,confirmation:r.reason==='sold-out'?'seat-map':'listing',total:e.total,booked,blocked:e.blocked,unitPriceCents:e.unitPriceCents,grossCents:e.unitPriceCents===null?null:booked*e.unitPriceCents,currency:'USD',...(e.capacityBasis?{capacityBasis:e.capacityBasis,excludedMapPositions:e.excludedMapPositions,mappedTotal:e.mappedTotal}:{})}});
  })};
}
async function withSeatHistory({data,previous,github,context,core,historyFile}){
  if(historyFile!==undefined&&!/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.json$/.test(historyFile))throw Error('Invalid history feed filename');
  let history=mergeSeatHistory(data,previous);
  const needed=()=>{const known=new Set(history.map(key));return data.records.some(r=>r.status==='unavailable'&&!estimateDisabled(data,r)&&!known.has(key(r))&&(r.reason==='sold-out'||data.boxofficeTheaters?.find(t=>t.id===r.theaterId)?.shows.some(s=>s.id===r.showId&&s.localDateTime===r.localDateTime&&s.bookingStatus==='soldout')));};
  // Migration/recovery is bounded and reads GitHub snapshots, not more source maps.
  if(needed()){
    try{
      const file=historyFile??seatFile(data.showDate);
      const commits=await github.rest.repos.listCommits({...context.repo,sha:'dada-live-data',path:file,until:data.checkedAt,per_page:10});
      for(const commit of commits.data){
        if(!needed())break;
        const result=await github.rest.repos.getContent({...context.repo,path:file,ref:commit.sha});
        if(!result.data.content)continue;
        const saved=JSON.parse(Buffer.from(result.data.content,'base64').toString());
        history=mergeSeatHistory({...data,seatHistory:history},saved);
      }
    }catch{core.warning('Some sold-out maps lack recoverable verified capacity; their counts remain unknown.');}
  }
  return applySoldOutHistory(data,history);
}
module.exports={cleanSeatHistory,mergeSeatHistory,applySoldOutHistory,withSeatHistory};
