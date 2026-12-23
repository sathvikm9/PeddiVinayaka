const {publicRecord}=require('./seat-counts.cjs');
const FILE='dada-seats-2026-12-23.json';
const {SCHEDULE_CST}=require('./seat-schedule.cjs');
const {snapshotTheaters}=require('./seat-inventory.cjs');
const IMAGE='dada-boxoffice-latest.png';
const {SEAT_DATES,seatFile,imageFile,seatWindow}=require('./seat-dates.cjs');
const {cleanSeatHistory,applySoldOutHistory}=require('./seat-history.cjs');

function snapshot(input){
  if(input?.revisedAt!==undefined&&(!Number.isFinite(Date.parse(input.revisedAt))||Date.parse(input.revisedAt)<Date.parse(input.checkedAt)))throw Error('Invalid seat snapshot revision');
  if(input?.version!==3||input.movieId!=='247784'||!SEAT_DATES.includes(input.showDate)||JSON.stringify(input.scheduleCst)!==JSON.stringify(SCHEDULE_CST)||!Array.isArray(input.records)||!['startedAt','checkedAt','sourceCheckedAt','nextCheckAt'].every(k=>Number.isFinite(Date.parse(input[k])))||input.scheduleUpdatedAt!==undefined&&!Number.isFinite(Date.parse(input.scheduleUpdatedAt)))throw Error('Invalid seat feed');
  const image=imageFile(input.showDate);
  const records=input.records.map(publicRecord),keys=new Set();
  const window=seatWindow(input.showDate);
  if(records.some(r=>r.localDateTime.slice(0,19)<window.start||r.localDateTime.slice(0,19)>=window.end))throw Error('Seat record is outside its dated feed');
  if(records.length&&records.every(r=>r.status==='unavailable')&&!records.every(r=>r.reason==='sold-out'&&r.soldOutFallback))throw Error('No readable maps; retaining the last completed published snapshot');
  for(const r of records){const key=`${r.theaterId}:${r.showId}`;if(keys.has(key))throw Error('Duplicate seat result');keys.add(key);}
  const summary={shows:records.length,uniqueMaps:input.summary.uniqueMaps,attempted:input.summary.attempted,rechecked:input.summary.rechecked??0,verified:records.filter(r=>r.status==='ok').length,mapDerived:records.filter(r=>r.status==='inconsistent').length,mapOnly:records.filter(r=>r.status==='map-only').length,unavailable:records.filter(r=>r.status==='unavailable').length,manualFallbacks:records.filter(r=>r.manualFallback).length,soldOutFallbacks:records.filter(r=>r.soldOutFallback).length,carriedForward:input.boxofficeTheaters?.reduce((n,t)=>n+t.shows.filter(s=>s.historicalAsOf).length,0)??0,accessRestricted:input.summary.accessRestricted===true};
  if(![summary.uniqueMaps,summary.attempted,summary.rechecked].every(n=>Number.isSafeInteger(n)&&n>=0)||summary.attempted>summary.uniqueMaps||summary.uniqueMaps>records.length||summary.rechecked>summary.attempted)throw Error('Invalid attempt summary');
  const boxofficeTheaters=input.boxofficeTheaters?snapshotTheaters({theaters:input.boxofficeTheaters},records):undefined;
  let previousScan;
  if(input.previousScan!==undefined){
    const p=input.previousScan,ids=new Set(),integer=n=>Number.isSafeInteger(n)&&n>=0;
    if(!p||!Number.isFinite(Date.parse(p.checkedAt))||Date.parse(p.checkedAt)>=Date.parse(input.checkedAt)||!Array.isArray(p.theaters)||p.theaters.length>1000)throw Error('Invalid previous scan');
    previousScan={checkedAt:p.checkedAt,theaters:p.theaters.map(t=>{
      if(!t||typeof t.id!=='string'||!t.id||ids.has(t.id)||typeof t.name!=='string'||!t.name||typeof t.city!=='string'||!/^[A-Z]{2}$/.test(t.state)||![t.booked,t.grossCents,t.known,t.priced,t.shows].every(integer)||t.known>t.shows||t.priced>t.known)throw Error('Invalid previous theatre');
      ids.add(t.id);return {id:t.id,name:t.name,city:t.city,state:t.state,...(typeof t.chainCode==='string'?{chainCode:t.chainCode}:{}),booked:t.booked,grossCents:t.grossCents,known:t.known,priced:t.priced,shows:t.shows};
    })};
  }
  const seatHistory=cleanSeatHistory(input.seatHistory,input.showDate,input.checkedAt,input.movieId);
  const recomputed=applySoldOutHistory({...input,records,boxofficeTheaters},seatHistory).records;
  if(records.some((r,i)=>r.soldOutFallback&&JSON.stringify(r.soldOutFallback)!==JSON.stringify(recomputed[i].soldOutFallback)))throw Error('Sold-out estimate must match verified history and current confirmation');
  if(records.some((r,i)=>Boolean(r.soldOutEstimateDisabled)!==Boolean(recomputed[i].soldOutEstimateDisabled)||r.soldOutEstimateDisabled&&r.soldOutFallback))throw Error('Disabled sold-out estimate policy mismatch');
  if(input.report&&(input.report.version!==1||input.report.imageFile!==image||input.report.snapshotAt!==input.checkedAt||!boxofficeTheaters))throw Error('Report must match the completed snapshot');
  return {version:3,movieId:'247784',showDate:input.showDate,scheduleCst:SCHEDULE_CST,...(input.scheduleUpdatedAt?{scheduleUpdatedAt:input.scheduleUpdatedAt}:{}),...(input.revisedAt?{revisedAt:input.revisedAt}:{}),startedAt:input.startedAt,checkedAt:input.checkedAt,sourceCheckedAt:input.sourceCheckedAt,nextCheckAt:input.nextCheckAt,summary,records,seatHistory,...(boxofficeTheaters?{boxofficeTheaters}:{}),...(previousScan?{previousScan}:{}),...(input.report?{report:{version:1,imageFile:image,snapshotAt:input.checkedAt}}:{})};
}

async function publishSeatFeed({github,context,core,filePath,assetPath}){
  const data=snapshot(JSON.parse(require('node:fs').readFileSync(filePath,'utf8')));
  const {owner,repo}=context.repo;
  let imageEntry;
  if(assetPath){
    const bytes=require('node:fs').readFileSync(assetPath);
    if(!data.report||bytes.length>10*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid report PNG');
    const blob=await github.rest.git.createBlob({owner,repo,content:bytes.toString('base64'),encoding:'base64'});
    imageEntry={path:imageFile(data.showDate),mode:'100644',type:'blob',sha:blob.data.sha};
  }
  for(let attempt=0;attempt<5;attempt++){
    const parent=(await github.rest.git.getRef({owner,repo,ref:'heads/dada-live-data'})).data.object.sha;
    const base=(await github.rest.git.getCommit({owner,repo,commit_sha:parent})).data.tree.sha;
    const tree=await github.rest.git.createTree({owner,repo,base_tree:base,tree:[{path:seatFile(data.showDate),mode:'100644',type:'blob',content:JSON.stringify(data)},...(imageEntry?[imageEntry]:[])]});
    const commit=await github.rest.git.createCommit({owner,repo,message:`Dada ${data.showDate} seat snapshot ${data.checkedAt}`,tree:tree.data.sha,parents:[parent]});
    try{await github.rest.git.updateRef({owner,repo,ref:'heads/dada-live-data',sha:commit.data.sha,force:false});break;}
    catch(error){if(![409,422].includes(error.status)||attempt===4)throw error;}
  }
  core.info(`Seat-only feed published: ${JSON.stringify(data.summary)}`);
  if(data.summary.unavailable||data.summary.mapDerived||data.summary.mapOnly)core.warning('Some seat maps have unavailable, inconsistent, or omitted provider totals; map-only results are estimates, not confirmed provider counts.');
  await core.summary.addHeading(`Dada ${data.showDate} seat scan`).addRaw(`Checked: ${data.checkedAt}\n\n${JSON.stringify(data.summary)}\n\nSeat scan duration: ${((Date.parse(data.checkedAt)-Date.parse(data.startedAt))/1000).toFixed(1)} seconds\n\nScheduled daily at 11 AM, 4 PM and 9 PM CST. Next slot: ${data.nextCheckAt}\n\nReport image and feed share one completed snapshot. No holds, ticket selection or purchases.`,true).write();
}
module.exports={FILE,IMAGE,snapshot,publishSeatFeed};
