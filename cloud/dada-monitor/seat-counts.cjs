const DATE='2026-12-23';
const CATEGORIES=['standard','wheelchair','companion','other'];
const integer=n=>Number.isSafeInteger(n)&&n>=0;

function category(type){
  const value=String(type||'').toLowerCase();
  if(value.includes('wheelchair'))return 'wheelchair';
  if(value.includes('companion'))return 'companion';
  return ['standard','recliner','loveseat','loveseatleft','loveseatright','d-box'].includes(value)?'standard':'other';
}

function parseSeatCounts(raw,theaterId){
  if(!raw||String(raw.tmsId).toLowerCase()!==theaterId.toLowerCase()||!Array.isArray(raw.seats)||!raw.seats.length)throw Error('Seat-map identity or inventory missing');
  if(!integer(raw.totalSeatCount)||!raw.totalSeatCount||!integer(raw.totalAvailableSeatCount)||raw.totalAvailableSeatCount>raw.totalSeatCount)throw Error('Invalid provider totals');
  const groups=Object.fromEntries(CATEGORIES.map(k=>[k,{total:0,available:0,unavailable:0}])),positions=new Set();
  for(const seat of raw.seats){
    if(!seat||!['A','R'].includes(seat.status)||!integer(seat.row)||!integer(seat.column)||typeof seat.type!=='string')throw Error('Unknown seat status or geometry');
    const position=`${seat.row}:${seat.column}`;
    if(positions.has(position))throw Error('Duplicate physical seat position');
    positions.add(position);
    const group=groups[category(seat.type)];group.total++;group[seat.status==='A'?'available':'unavailable']++;
  }
  const total=raw.seats.length,available=Object.values(groups).reduce((n,g)=>n+g.available,0);
  if(available!==raw.totalAvailableSeatCount)throw Error('Available-seat totals disagree');
  const consistent=total===raw.totalSeatCount;
  return {status:consistent?'ok':'inconsistent',groups,total:consistent?total:null,available,unavailable:consistent?total-available:null,
    mappedTotal:total,reportedTotal:raw.totalSeatCount};
}

function publicRecord(input){
  if(!input||typeof input.theaterId!=='string'||typeof input.showId!=='string'||(!/^v2-[a-zA-Z0-9_-]+$/.test(input.hash)&&!(input.hash===null&&input.status==='unavailable'))||!Number.isFinite(Date.parse(input.checkedAt))||typeof input.localDateTime!=='string')throw Error('Invalid seat record');
  const base={theaterId:input.theaterId,showId:input.showId,localDateTime:input.localDateTime,hash:input.hash,checkedAt:input.checkedAt,status:input.status};
  if(input.status==='unavailable')return {...base,reason:['access-restricted','source-error','invalid-map','not-checked'].includes(input.reason)?input.reason:'source-error'};
  if(!['ok','inconsistent'].includes(input.status)||!integer(input.available)||!integer(input.mappedTotal)||!input.mappedTotal||!integer(input.reportedTotal)||!input.reportedTotal)throw Error('Invalid seat summary');
  const groups={};
  for(const key of CATEGORIES){const g=input.groups?.[key];if(!g||![g.total,g.available,g.unavailable].every(integer)||g.total!==g.available+g.unavailable)throw Error('Invalid seat category');groups[key]={total:g.total,available:g.available,unavailable:g.unavailable};}
  const total=Object.values(groups).reduce((n,g)=>n+g.total,0),available=Object.values(groups).reduce((n,g)=>n+g.available,0);
  if(total!==input.mappedTotal||available!==input.available)throw Error('Invalid category totals');
  if(input.status==='ok'&&(input.total!==total||input.reportedTotal!==total||input.unavailable!==total-available))throw Error('Invalid complete counts');
  if(input.status==='inconsistent'&&(input.total!==null||input.unavailable!==null||input.reportedTotal===total))throw Error('Inconsistency must not imply exact totals');
  return {...base,groups,total:input.status==='ok'?total:null,available,unavailable:input.status==='ok'?total-available:null,mappedTotal:total,reportedTotal:input.reportedTotal};
}

module.exports={DATE,CATEGORIES,parseSeatCounts,publicRecord};
