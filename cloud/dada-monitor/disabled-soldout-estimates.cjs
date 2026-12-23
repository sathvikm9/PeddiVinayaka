// These four Dec 23 listings jumped from low occupancy to a sold-out response.
// Do not infer a full house until a readable map is returned for that show.
const SHOWS=new Set([
  'aatxu:v2-428a9e436f7a51e0a6031ccf61f8371548f0791db2a217f16badeb88c394f0f6:2026-12-23T18:45:00-07:00',
  'aatxu:v2-4c3b79e1e1a3927f1f5902ed0eabca50d293b1adf1a805702e39b2d1e13a66e6:2026-12-23T22:45:00-07:00',
  'aacvg:v2-bf9544f5ae43ebf05dcf0e8ec27caf1529069b38a276b987ad96cd5f2693d34a:2026-12-23T17:00:00-05:00',
  'aafpi:v2-d50760f5d05fcb19f2d8f45cec3eb1420f9fb5be6ad489f69273cdd5e2e10f8f:2026-12-23T17:45:00-05:00'
]);
const estimateDisabled=(data,record)=>data.movieId==='247784'&&data.showDate==='2026-12-23'&&SHOWS.has(`${record.theaterId}:${record.showId}:${record.localDateTime}`);
module.exports={estimateDisabled};
