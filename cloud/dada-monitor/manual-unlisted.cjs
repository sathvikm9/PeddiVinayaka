const {FALLBACKS}=require('./manual-seat-fallbacks.cjs');
const UNLISTED=FALLBACKS.filter(f=>f.showId.startsWith('manual-screen-'));
const ids=new Set(UNLISTED.map(f=>f.showId));

function isManualUnlistedShow(theaterId,show){
  return theaterId==='aamgg'&&show?.manualUnlisted===true&&ids.has(show.id)&&
    UNLISTED.some(f=>f.showId===show.id&&f.localDateTime===show.localDateTime);
}

function applyManualUnlisted(data){
  if(data.movieId!=='247784'||data.showDate!=='2026-12-23'||!data.boxofficeTheaters)return data;
  const records=data.records.filter(r=>r.theaterId!=='aamgg'||!ids.has(r.showId));
  const theaters=data.boxofficeTheaters.map(t=>({...t,shows:t.id==='aamgg'?t.shows.filter(s=>!ids.has(s.id)):t.shows}));
  const theatre=theaters.find(t=>t.id==='aamgg');
  if(!theatre)return {...data,records,boxofficeTheaters:theaters};
  // A newly published same-time source listing needs screen matching before manual counts can be retained.
  if(theatre.shows.some(s=>s.localDateTime.slice(0,16)==='2026-12-23T18:30'))return {...data,records,boxofficeTheaters:theaters};
  for(const f of UNLISTED){
    records.push({theaterId:f.theaterId,showId:f.showId,localDateTime:f.localDateTime,hash:null,checkedAt:data.checkedAt,status:'unavailable',reason:'not-checked',manualFallback:{source:f.source,reportedAt:f.reportedAt,total:f.total,booked:f.booked,grossCents:f.grossCents,currency:f.currency}});
    theatre.shows.push({id:f.showId,localDateTime:f.localDateTime,manualUnlisted:true});
  }
  return {...data,records,boxofficeTheaters:theaters};
}

module.exports={UNLISTED,isManualUnlistedShow,applyManualUnlisted};
