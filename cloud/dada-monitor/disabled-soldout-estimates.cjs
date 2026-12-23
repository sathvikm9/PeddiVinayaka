// This Dec 23 listing needs a readable map before any booked/gross estimate.
const SHOWS=new Set([
  'aafpi:v2-d50760f5d05fcb19f2d8f45cec3eb1420f9fb5be6ad489f69273cdd5e2e10f8f:2026-12-23T17:45:00-05:00'
]);
const estimateDisabled=(data,record)=>data.movieId==='247784'&&data.showDate==='2026-12-23'&&SHOWS.has(`${record.theaterId}:${record.showId}:${record.localDateTime}`);
module.exports={estimateDisabled};
