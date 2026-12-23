const REMOVED=Object.freeze([
  {movieId:'247784',showDate:'2026-12-23',theaterId:'aadqg',
    showId:'v2-7532dec06f4d9ab99c6fea925bdbdc841767d2fb78bc484e763ce232217b6fdc',
    localDateTime:'2026-12-23T22:30:00-06:00'},
  {movieId:'247784',showDate:'2026-12-23',theaterId:'aacbt',
    showId:'v2-cf901603c38bfda22cbc4cbde217accfa97e6ebaa7b9133e513a7c67c025c20f',
    localDateTime:'2026-12-24T00:45:00-06:00'}
]);

const matches=(date,theaterId,show)=>REMOVED.some(r=>date===r.showDate&&theaterId===r.theaterId&&
  show.id===r.showId&&show.localDateTime===r.localDateTime);

function removeFromSeatFeed(data){
  if(!REMOVED.some(r=>r.movieId===data.movieId&&r.showDate===data.showDate))return data;
  const records=data.records.filter(r=>!matches(data.showDate,r.theaterId,{id:r.showId,localDateTime:r.localDateTime}));
  const boxofficeTheaters=data.boxofficeTheaters?.map(t=>({...t,shows:t.shows.filter(s=>!matches(data.showDate,t.id,s))})).filter(t=>t.shows.length);
  return {...data,records,...(boxofficeTheaters?{boxofficeTheaters}:{}),summary:{...data.summary,shows:records.length}};
}

module.exports={REMOVED,matches,removeFromSeatFeed};
