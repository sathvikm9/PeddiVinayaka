const DATE='2026-12-23';
const {cleanManualFallback}=require('./manual-seat-fallbacks.cjs');
const {prepareSeatMap,cleanExclusion,applyRecordExclusion}=require('./seat-exclusions.cjs');
const CATEGORIES=['standard','wheelchair','companion','other'];
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const AVAILABLE=['A','H'],RESERVED=['R'],BLOCKED=['O','X'];

function priceCents(value){
  if(!/^\d+(?:\.\d{1,2})?$/.test(String(value)))return null;
  const n=Math.round(Number(value)*100);return integer(n)&&n<=100000?n:null;
}
function areaPrice(area){
  const tickets=(Array.isArray(area?.ticketInfo)?area.ticketInfo:[]).filter(t=>t?.admissionsPerTicket===1&&t.isFanSeat!==true&&priceCents(t.price)!==null);
  const adult=tickets.filter(t=>/\b(adult|general(?: admission)?|admit one|regular)\b/i.test(t.desc||''));
  const prices=new Set((adult.length?adult:tickets).map(t=>priceCents(t.price)));
  return prices.size===1?[...prices][0]:null;
}
function seatPricing(raw,includeAll=false){
  const areas=Array.isArray(raw.areas)?raw.areas:[],rates=new Set();let reserved=0,priced=0,gross=0,missingRate=false;
  for(const seat of raw.seats){
    if(!includeAll&&category(seat.type)!=='standard'||BLOCKED.includes(seat.status))continue;
    const matches=areas.filter(a=>seat.areaId&&String(a.id)===String(seat.areaId)||seat.areaCode&&a.code===seat.areaCode);
    const prices=new Set(matches.map(areaPrice));const price=prices.size===1?[...prices][0]:null;
    if(price===null)missingRate=true;else rates.add(price);
    if(RESERVED.includes(seat.status)){reserved++;if(price!==null){priced++;gross+=price;}}
  }
  return {currency:'USD',basis:'adult-area-base-price',unitPriceCents:!missingRate&&rates.size===1?[...rates][0]:null,estimatedGrossCents:priced===reserved?gross:null,pricedReservedSeats:priced,reservedSeats:reserved};
}

function category(type){
  const value=String(type||'').toLowerCase();
  if(value.includes('wheelchair'))return 'wheelchair';
  if(value.includes('companion'))return 'companion';
  return ['standard','recliner','loveseat','loveseatleft','loveseatright','d-box'].includes(value)?'standard':'other';
}

function parseSeatCounts(raw,theaterId,identity){
  if(!raw||String(raw.tmsId).toLowerCase()!==theaterId.toLowerCase()||!Array.isArray(raw.seats)||!raw.seats.length)throw Error('Seat-map identity or inventory missing');
  const mapOnly=raw.totalSeatCount===undefined&&raw.totalAvailableSeatCount===undefined;
  if(!mapOnly&&(!integer(raw.totalSeatCount)||!raw.totalSeatCount||!integer(raw.totalAvailableSeatCount)||raw.totalAvailableSeatCount>raw.totalSeatCount))throw Error('Invalid provider totals');
  const prepared=prepareSeatMap(raw,{...identity,theaterId});raw=prepared.raw;
  const groups=Object.fromEntries(CATEGORIES.map(k=>[k,{total:0,available:0,unavailable:0,reserved:0,blocked:0}])),positions=new Set();
  for(const seat of raw.seats){
    if(!seat||![...AVAILABLE,...RESERVED,...BLOCKED].includes(seat.status)||!integer(seat.row)||!integer(seat.column)||typeof seat.type!=='string')throw Error('Unknown seat status or geometry');
    const position=`${seat.row}:${seat.column}`;
    if(positions.has(position))throw Error('Duplicate physical seat position');
    positions.add(position);
    const group=groups[category(seat.type)];group.total++;
    if(AVAILABLE.includes(seat.status))group.available++;else{group.unavailable++;group[RESERVED.includes(seat.status)?'reserved':'blocked']++;}
  }
  const total=raw.seats.length,available=Object.values(groups).reduce((n,g)=>n+g.available,0);
  const consistent=!mapOnly&&total===raw.totalSeatCount&&available===raw.totalAvailableSeatCount;
  if(prepared.nonSaleExclusion&&!consistent)throw Error('Confirmed exclusion leaves conflicting provider counts');
  return {status:mapOnly?'map-only':consistent?'ok':'inconsistent',groups,total:consistent?total:null,available,unavailable:consistent?total-available:null,
    mappedTotal:total,reportedTotal:mapOnly?null:raw.totalSeatCount,reportedAvailable:mapOnly?null:raw.totalAvailableSeatCount,pricing:seatPricing(raw),allSeatPricing:seatPricing(raw,true),...(prepared.nonSaleExclusion?{nonSaleExclusion:prepared.nonSaleExclusion}:{})};
}

function publicRecord(input){
  input=applyRecordExclusion(input);
  if(!input||typeof input.theaterId!=='string'||typeof input.showId!=='string'||(!/^v2-[a-zA-Z0-9_-]+$/.test(input.hash)&&!(input.hash===null&&input.status==='unavailable'))||!Number.isFinite(Date.parse(input.checkedAt))||typeof input.localDateTime!=='string')throw Error('Invalid seat record');
  const exclusion=cleanExclusion(input);
  const base={theaterId:input.theaterId,showId:input.showId,localDateTime:input.localDateTime,hash:input.hash,checkedAt:input.checkedAt,status:input.status,...(exclusion?{nonSaleExclusion:exclusion}:{})};
  const manualFallback=cleanManualFallback(input);
  const soldOutFallback=cleanSoldOutFallback(input);
  if(manualFallback&&soldOutFallback)throw Error('Conflicting seat fallbacks');
  if(input.soldOutEstimateDisabled!==undefined&&(input.soldOutEstimateDisabled!==true||input.status!=='unavailable'||manualFallback||soldOutFallback))throw Error('Invalid disabled sold-out estimate');
  if(input.status==='unavailable')return {...base,reason:['access-restricted','source-error','invalid-map','not-checked','general-admission','missing-geometry','sold-out'].includes(input.reason)?input.reason:'source-error',...(input.soldOutEstimateDisabled?{soldOutEstimateDisabled:true}:{}),...(manualFallback?{manualFallback}:{}),...(soldOutFallback?{soldOutFallback}:{})};
  if(!['ok','inconsistent','map-only'].includes(input.status)||!integer(input.available)||!integer(input.mappedTotal)||!input.mappedTotal||(input.status==='map-only'?(input.reportedTotal!==null||input.reportedAvailable!==null):(!integer(input.reportedTotal)||!input.reportedTotal||!integer(input.reportedAvailable)||input.reportedAvailable>input.reportedTotal)))throw Error('Invalid seat summary');
  const groups={};
  for(const key of CATEGORIES){const g=input.groups?.[key];if(!g||![g.total,g.available,g.unavailable,g.reserved,g.blocked].every(integer)||g.total!==g.available+g.unavailable||g.unavailable!==g.reserved+g.blocked)throw Error('Invalid seat category');groups[key]={total:g.total,available:g.available,unavailable:g.unavailable,reserved:g.reserved,blocked:g.blocked};}
  const total=Object.values(groups).reduce((n,g)=>n+g.total,0),available=Object.values(groups).reduce((n,g)=>n+g.available,0);
  if(total!==input.mappedTotal||available!==input.available)throw Error('Invalid category totals');
  if(input.status==='ok'&&(input.total!==total||input.reportedTotal!==total||input.reportedAvailable!==available||input.unavailable!==total-available))throw Error('Invalid complete counts');
  if(input.status==='inconsistent'&&(input.total!==null||input.unavailable!==null||input.reportedTotal===total&&input.reportedAvailable===available))throw Error('Inconsistency must not imply exact totals');
  if(input.status==='map-only'&&(input.total!==null||input.unavailable!==null))throw Error('Map-only totals must remain estimates');
  const cleanPricing=(p,reserved)=>{
    if(!p||p.currency!=='USD'||p.basis!=='adult-area-base-price'||!integer(p.pricedReservedSeats)||p.reservedSeats!==reserved||p.pricedReservedSeats>p.reservedSeats||p.unitPriceCents!==null&&(!integer(p.unitPriceCents)||p.unitPriceCents>100000)||p.estimatedGrossCents!==null&&!integer(p.estimatedGrossCents)||(p.pricedReservedSeats===p.reservedSeats)!==(p.estimatedGrossCents!==null))throw Error('Invalid seat pricing');
    return {currency:'USD',basis:'adult-area-base-price',unitPriceCents:p.unitPriceCents,estimatedGrossCents:p.estimatedGrossCents,pricedReservedSeats:p.pricedReservedSeats,reservedSeats:p.reservedSeats};
  };
  const pricing=cleanPricing(input.pricing,groups.standard.reserved);
  const allSeatPricing=input.allSeatPricing?cleanPricing(input.allSeatPricing,Object.values(groups).reduce((n,g)=>n+g.reserved,0)):undefined;
  return {...base,groups,total:input.status==='ok'?total:null,available,unavailable:input.status==='ok'?total-available:null,mappedTotal:total,reportedTotal:input.reportedTotal,reportedAvailable:input.reportedAvailable,pricing,...(allSeatPricing?{allSeatPricing}:{})};
}

function cleanSoldOutFallback(record){
  if(record.soldOutFallback===undefined)return undefined;
  const f=record.soldOutFallback;
  if(record.status!=='unavailable'||!f||f.source!=='soldout-prior-verified-map'||f.currency!=='USD'||!['seat-map','listing'].includes(f.confirmation)||![f.mapCheckedAt,f.confirmedAt].every(t=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&Date.parse(t)<=Date.parse(record.checkedAt))||!integer(f.total)||!f.total||![f.booked,f.blocked].every(integer)||f.booked+f.blocked!==f.total||f.unitPriceCents!==null&&(!integer(f.unitPriceCents)||f.unitPriceCents>100000)||f.grossCents!==(f.unitPriceCents===null?null:f.booked*f.unitPriceCents))throw Error('Invalid sold-out fallback');
  if(f.capacityBasis!==undefined&&(f.capacityBasis!=='provider-excludes-non-sale'||!integer(f.excludedMapPositions)||!f.excludedMapPositions||f.blocked!==0||f.mappedTotal!==f.total+f.excludedMapPositions))throw Error('Invalid reconciled sold-out fallback');
  return {source:f.source,mapCheckedAt:f.mapCheckedAt,confirmedAt:f.confirmedAt,confirmation:f.confirmation,total:f.total,booked:f.booked,blocked:f.blocked,unitPriceCents:f.unitPriceCents,grossCents:f.grossCents,currency:'USD',...(f.capacityBasis?{capacityBasis:f.capacityBasis,excludedMapPositions:f.excludedMapPositions,mappedTotal:f.mappedTotal}:{})};
}

module.exports={DATE,CATEGORIES,parseSeatCounts,publicRecord,areaPrice};
