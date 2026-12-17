const RULE=Object.freeze({
  id:'frisco-square-2026-12-23-1920-front-row',movieId:'247784',theaterId:'aawfx',
  hash:'v2-05ab284a4c0112c1137db4fcb5ff161c45fb5d0178e07cd1e2084219e4570375',
  localDateTime:'2026-12-23T19:20:00-06:00',reportedAt:'2026-12-17T22:35:25Z',
  mappedTotal:95,providerTotal:79,count:16
});
const labels=new Set(Array.from({length:16},(_,i)=>'A'+(i+1)));
const matches=r=>r?.theaterId===RULE.theaterId&&r.hash===RULE.hash&&r.localDateTime===RULE.localDateTime;
const audit=(reserved,blocked)=>({ruleId:RULE.id,source:'user-confirmed-front-row',reportedAt:RULE.reportedAt,seatRange:'A1-A16',excludedPositions:RULE.count,removedReserved:reserved,removedBlocked:blocked,sourceMappedTotal:RULE.mappedTotal});

function prepareSeatMap(raw,identity){
  if(!matches(identity)||identity.movieId!==RULE.movieId)return {raw};
  const selected=raw.seats.filter(s=>labels.has(s.id));
  if(raw.totalSeatCount===RULE.providerTotal&&raw.seats.length===RULE.providerTotal&&!selected.length)return {raw};
  if(raw.totalSeatCount!==RULE.providerTotal||raw.seats.length!==RULE.mappedTotal||selected.length!==16||new Set(selected.map(s=>s.id)).size!==16||new Set(selected.map(s=>s.column)).size!==16||selected.some(s=>s.row!==1||!Number.isInteger(s.column)||s.column<1||s.column>16||s.type!=='standard'||!['R','O','X'].includes(s.status)))throw Error('Confirmed front-row exclusion no longer matches the source map');
  const reserved=selected.filter(s=>s.status==='R').length;
  return {raw:{...raw,seats:raw.seats.filter(s=>!labels.has(s.id))},nonSaleExclusion:audit(reserved,16-reserved)};
}
function cleanExclusion(r){
  if(r.nonSaleExclusion===undefined)return undefined;
  const a=r.nonSaleExclusion;
  if(!matches(r)||!a||!Number.isSafeInteger(a.removedReserved)||!Number.isSafeInteger(a.removedBlocked)||a.removedReserved<0||a.removedBlocked<0||a.removedReserved+a.removedBlocked!==16)throw Error('Invalid confirmed non-sale exclusion');
  const expected=audit(a.removedReserved,a.removedBlocked);
  if(Object.keys(expected).some(k=>a[k]!==expected[k])||r.status!=='ok'||r.total!==79||r.mappedTotal!==79||r.reportedTotal!==79||r.reportedAvailable!==r.available)throw Error('Excluded positions must not remain in seat capacity');
  return expected;
}
function reducedPrice(p,before,removed){
  if(!p)return undefined;
  if(p.reservedSeats!==before||!Number.isSafeInteger(p.pricedReservedSeats)||p.pricedReservedSeats<0||p.pricedReservedSeats>before||p.unitPriceCents!==null&&(!Number.isSafeInteger(p.unitPriceCents)||p.unitPriceCents<0||p.unitPriceCents>100000)||p.estimatedGrossCents!==null&&(!Number.isSafeInteger(p.estimatedGrossCents)||p.estimatedGrossCents<0)||(p.pricedReservedSeats===before)!==(p.estimatedGrossCents!==null))throw Error('Invalid pre-exclusion pricing');
  if(removed===0)return {...p};
  const reserved=before-removed;
  if(reserved===0)return {...p,reservedSeats:0,pricedReservedSeats:0,estimatedGrossCents:0};
  if(p.unitPriceCents!==null&&p.pricedReservedSeats===before&&p.estimatedGrossCents===before*p.unitPriceCents)return {...p,reservedSeats:reserved,pricedReservedSeats:reserved,estimatedGrossCents:reserved*p.unitPriceCents};
  // Aggregate snapshots cannot identify row-specific rates in mixed-price areas.
  return {...p,unitPriceCents:null,reservedSeats:reserved,pricedReservedSeats:0,estimatedGrossCents:null};
}
function applyRecordExclusion(input){
  if(input?.nonSaleExclusion!==undefined){cleanExclusion(input);return input;}
  if(!matches(input)||input.status==='unavailable')return input;
  if(input.mappedTotal===79&&input.reportedTotal===79)return input;
  const g=input.groups?.standard;
  if(input.mappedTotal!==95||input.reportedTotal!==79||input.reportedAvailable!==input.available||g?.total!==87||![0,16].includes(g.blocked)||g.blocked===0&&g.reserved<16)throw Error('Saved map cannot safely apply the confirmed front-row exclusion');
  const removedBlocked=g.blocked,removedReserved=16-removedBlocked;
  const allReserved=Object.values(input.groups).reduce((n,x)=>n+x.reserved,0);
  const groups={...input.groups,standard:{...g,total:g.total-16,unavailable:g.unavailable-16,reserved:g.reserved-removedReserved,blocked:0}};
  return {...input,status:'ok',groups,total:79,mappedTotal:79,unavailable:79-input.available,
    pricing:reducedPrice(input.pricing,g.reserved,removedReserved),
    ...(input.allSeatPricing?{allSeatPricing:reducedPrice(input.allSeatPricing,allReserved,removedReserved)}:{}),
    nonSaleExclusion:audit(removedReserved,removedBlocked)};
}
function historyAllowed(entry,movieId){
  return movieId!==RULE.movieId||!matches(entry)||entry.total===RULE.providerTotal;
}
module.exports={RULE,prepareSeatMap,cleanExclusion,applyRecordExclusion,historyAllowed};
