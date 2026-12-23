const {FALLBACKS}=require('./manual-seat-fallbacks.cjs');
const LEGACY_UNLISTED=FALLBACKS.filter(f=>f.showId.startsWith('manual-screen-')||f.showId==='manual-dallas-xd-0020');
const UNLISTED=LEGACY_UNLISTED.filter(f=>!f.retired);
const ids=new Set(LEGACY_UNLISTED.map(f=>`${f.theaterId}:${f.showId}`));

const configuredUnlistedShow=(theaterId,show)=>show?.manualUnlisted===true?
  LEGACY_UNLISTED.find(f=>f.theaterId===theaterId&&f.showId===show.id&&f.localDateTime===show.localDateTime):undefined;
const isManualUnlistedShow=(theaterId,show)=>Boolean(configuredUnlistedShow(theaterId,show));

function applyManualUnlisted(data){
  if(data.movieId!=='247784'||data.showDate!=='2026-12-23'||!data.boxofficeTheaters)return data;
  const records=data.records.filter(r=>!ids.has(`${r.theaterId}:${r.showId}`));
  const theaters=data.boxofficeTheaters.map(t=>({...t,shows:t.shows.filter(s=>!ids.has(`${t.id}:${s.id}`))}));
  // Check source times before adding either same-time Downingtown screen.
  const sourceTimes=new Set(theaters.flatMap(t=>t.shows.map(s=>`${t.id}:${s.localDateTime.slice(0,16)}`)));
  for(const f of UNLISTED){
    if(Date.parse(f.reportedAt)>Date.parse(data.revisedAt||data.checkedAt))continue;
    let theatre=theaters.find(t=>t.id===f.theaterId);
    if(!theatre&&f.theaterName){theatre={id:f.theaterId,name:f.theaterName,city:f.city,state:f.state,chainCode:f.chainCode,shows:[]};theaters.push(theatre);}
    if(!theatre||sourceTimes.has(`${f.theaterId}:${f.localDateTime.slice(0,16)}`))continue;
    records.push({theaterId:f.theaterId,showId:f.showId,localDateTime:f.localDateTime,hash:null,checkedAt:data.checkedAt,status:'unavailable',reason:'not-checked',manualFallback:{source:f.source,reportedAt:f.reportedAt,total:f.total,booked:f.booked,grossCents:f.grossCents,currency:f.currency}});
    theatre.shows.push({id:f.showId,localDateTime:f.localDateTime,manualUnlisted:true,...(f.format?{format:f.format}:{})});
  }
  return {...data,records,boxofficeTheaters:theaters};
}

module.exports={UNLISTED,isManualUnlistedShow,configuredUnlistedShow,applyManualUnlisted};
