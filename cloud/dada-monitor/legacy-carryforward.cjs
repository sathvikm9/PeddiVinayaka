const fixture=require('./legacy-carryforward.json');

function restoreLegacySeats(data){
  if(data.showDate!==fixture.showDate)return data;
  const theater=data.boxofficeTheaters?.find(t=>t.id===fixture.theater.id&&t.shows.some(s=>s.historicalAsOf===fixture.sourceCheckedAt));
  if(!theater)return data;
  const archived=new Map(fixture.records.map(r=>[r.showId,r]));
  const listed=new Set(theater.shows.filter(s=>s.historicalAsOf===fixture.sourceCheckedAt).map(s=>s.id));
  const records=data.records.map(record=>{
    if(record.theaterId!==fixture.theater.id||!listed.has(record.showId)||record.status!=='unavailable')return record;
    const prior=archived.get(record.showId);
    return prior&&prior.localDateTime===record.localDateTime?prior:record;
  });
  return {...data,records};
}

module.exports={restoreLegacySeats};
