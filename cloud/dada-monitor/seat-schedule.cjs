const SCHEDULE_CST=['11:00','16:00','21:00'];
function nextSeatCheck(time=Date.now()){
  const next=new Date(time);next.setUTCHours(0,0,0,0);
  for(const hour of [3,17,22]){next.setUTCHours(hour);if(next.getTime()>time)return next.toISOString();}
  next.setUTCDate(next.getUTCDate()+1);next.setUTCHours(3);return next.toISOString();
}
module.exports={SCHEDULE_CST,nextSeatCheck};
