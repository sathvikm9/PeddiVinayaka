const FALLBACKS=Object.freeze([Object.freeze({
  movieId:'247784',showDate:'2026-12-23',theaterId:'aamac',showId:'574717699',
  localDateTime:'2026-12-23T17:00:00-05:00',
  source:'user-reported',reportedAt:'2026-12-17T03:37:38Z',
  total:128,booked:128,grossCents:197760,currency:'USD'
}),Object.freeze({
  movieId:'247784',showDate:'2026-12-23',theaterId:'aamgg',showId:'manual-screen-13',
  localDateTime:'2026-12-23T18:30:00-05:00',
  source:'user-reported',reportedAt:'2026-12-21T23:58:39Z',
  total:141,booked:141,grossCents:239559,currency:'USD'
}),Object.freeze({
  movieId:'247784',showDate:'2026-12-23',theaterId:'aamgg',showId:'manual-screen-16',
  localDateTime:'2026-12-23T18:30:00-05:00',
  source:'user-reported',reportedAt:'2026-12-21T23:58:39Z',
  total:76,booked:76,grossCents:129124,currency:'USD'
}),Object.freeze({
  movieId:'247784',showDate:'2026-12-23',theaterId:'aacbt',showId:'manual-dallas-xd-0020',
  localDateTime:'2026-12-24T00:20:00-06:00',format:'XD',retired:true,
  theaterName:'Cinemark Dallas XD and IMAX',city:'Dallas',state:'TX',chainCode:'CNMK',
  source:'user-reported',reportedAt:'2026-12-23T04:52:09Z',
  // Cinemark screenshot: 236 positions outside non-bookable C/D rows; 61 gray at $20.
  total:236,booked:61,grossCents:122000,currency:'USD'
})]);

function configuredFallback(record){
  return FALLBACKS.find(f=>f.theaterId===record.theaterId&&f.showId===record.showId&&f.localDateTime===record.localDateTime);
}
function cleanManualFallback(record){
  if(record.manualFallback===undefined)return undefined;
  const configured=configuredFallback(record),input=record.manualFallback;
  const keys=['source','reportedAt','total','booked','grossCents','currency'];
  if(record.status!=='unavailable'||!configured||!input||keys.some(k=>input[k]!==configured[k]))throw Error('Invalid manual seat fallback');
  return Object.fromEntries(keys.map(k=>[k,configured[k]]));
}
function applyManualFallbacks(data){
  // Runs after source retries. Never create a listing or replace a readable map.
  return {...data,records:data.records.map(record=>{
    const configured=configuredFallback(record);
    const {manualFallback,...automated}=record;
    if(record.status!=='unavailable'||!configured||data.movieId!==configured.movieId||data.showDate!==configured.showDate)return automated;
    const listed=data.boxofficeTheaters?.some(t=>t.id===record.theaterId&&t.shows.some(s=>s.id===record.showId&&s.localDateTime===record.localDateTime));
    if(!listed)return automated;
    return {...automated,manualFallback:cleanManualFallback({...automated,manualFallback:configured})};
  })};
}
module.exports={FALLBACKS,applyManualFallbacks,cleanManualFallback};
