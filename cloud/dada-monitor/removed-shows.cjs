const REMOVED=Object.freeze({
  movieId:'247784',showDate:'2026-12-23',theaterId:'aadqg',
  showId:'v2-7532dec06f4d9ab99c6fea925bdbdc841767d2fb78bc484e763ce232217b6fdc',
  localDateTime:'2026-12-23T22:30:00-06:00'
});

const matches=(date,theaterId,show)=>date===REMOVED.showDate&&theaterId===REMOVED.theaterId&&
  show.id===REMOVED.showId&&show.localDateTime===REMOVED.localDateTime;

function removeFromSeatFeed(data){
  if(data.movieId!==REMOVED.movieId||data.showDate!==REMOVED.showDate)return data;
  const records=data.records.filter(r=>!matches(data.showDate,r.theaterId,{id:r.showId,localDateTime:r.localDateTime}));
  const boxofficeTheaters=data.boxofficeTheaters?.map(t=>({...t,shows:t.shows.filter(s=>!matches(data.showDate,t.id,s))})).filter(t=>t.shows.length);
  return {...data,records,...(boxofficeTheaters?{boxofficeTheaters}:{}),summary:{...data.summary,shows:records.length}};
}

module.exports={REMOVED,matches,removeFromSeatFeed};
