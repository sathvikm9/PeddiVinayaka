const {parseSeatCounts,publicRecord}=require('./seat-counts.cjs');
const {snapshot,publishSeatFeed}=require('./seat-publish.cjs');
const {renderReport}=require('./boxoffice-report.cjs');
const {seatFile,imageFile}=require('./seat-dates.cjs');
const fs=require('node:fs'),path=require('node:path');

async function repairShow({github,context,core,date,theaterId,localTime,fetchImpl=fetch,now=Date.now}){
  if(require('./freeze-cutoff.cjs').isAfterCutoff(date,new Date(now()).toISOString()))throw Error(`${date} seat snapshot is frozen`);
  const file=seatFile(date);
  const read=await github.rest.repos.getContent({...context.repo,path:file,ref:'dada-live-data'});
  const data=snapshot(JSON.parse(Buffer.from(read.data.content,'base64').toString()));
  const matches=data.records.filter(r=>r.theaterId===theaterId&&r.localDateTime.slice(11,16)===localTime);
  if(matches.length!==1)throw Error('Repair requires one unambiguous saved performance');
  const old=matches[0];
  if(!/^v2-[a-zA-Z0-9_-]+$/.test(old.hash))throw Error('Invalid saved hash');
  const response=await fetchImpl(`https://www.fandango.com/napi/seatMap/${encodeURIComponent(old.hash)}`,{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest',Referer:'https://www.fandango.com/dada-2026-247784/movie-overview'},signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error(`Repair HTTP ${response.status}; saved snapshot retained`);
  const counts=parseSeatCounts(await response.json(),theaterId,{...old,movieId:data.movieId});
  const checkedAt=new Date(now()).toISOString();
  const record=publicRecord({theaterId:old.theaterId,showId:old.showId,hash:old.hash,localDateTime:old.localDateTime,...counts,checkedAt});
  data.records=data.records.map(r=>r===old?record:r);
  // The snapshot is refreshed partially; every unchanged record retains its actual check time.
  data.checkedAt=checkedAt;data.revisedAt=checkedAt;delete data.report;
  const updated=snapshot(data);
  const dir=path.join(__dirname,'state');fs.mkdirSync(dir,{recursive:true});
  const filePath=path.join(dir,file),assetPath=path.join(dir,imageFile(date));
  renderReport(updated,assetPath);
  updated.report={version:1,imageFile:imageFile(date),snapshotAt:checkedAt};
  fs.writeFileSync(filePath,JSON.stringify(updated));
  await publishSeatFeed({github,context,core,filePath,assetPath});
  core.info(JSON.stringify({repair:{theaterId,localTime,checkedAt},record}));
}
module.exports={repairShow};
