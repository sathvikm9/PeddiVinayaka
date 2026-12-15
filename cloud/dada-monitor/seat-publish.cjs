const {DATE,publicRecord}=require('./seat-counts.cjs');
const FILE='dada-seats-2026-12-23.json';
const {SCHEDULE_CST}=require('./seat-schedule.cjs');

function snapshot(input){
  if(input?.version!==3||input.movieId!=='247784'||input.showDate!==DATE||JSON.stringify(input.scheduleCst)!==JSON.stringify(SCHEDULE_CST)||!Array.isArray(input.records)||!['startedAt','checkedAt','sourceCheckedAt','nextCheckAt'].every(k=>Number.isFinite(Date.parse(input[k])))||input.scheduleUpdatedAt!==undefined&&!Number.isFinite(Date.parse(input.scheduleUpdatedAt)))throw Error('Invalid seat feed');
  const records=input.records.map(publicRecord),keys=new Set();
  for(const r of records){const key=`${r.theaterId}:${r.showId}`;if(keys.has(key))throw Error('Duplicate seat result');keys.add(key);}
  const summary={shows:records.length,uniqueMaps:input.summary.uniqueMaps,attempted:input.summary.attempted,rechecked:input.summary.rechecked??0,verified:records.filter(r=>r.status==='ok').length,mapDerived:records.filter(r=>r.status==='inconsistent').length,unavailable:records.filter(r=>r.status==='unavailable').length,accessRestricted:input.summary.accessRestricted===true};
  if(![summary.uniqueMaps,summary.attempted,summary.rechecked].every(n=>Number.isSafeInteger(n)&&n>=0)||summary.attempted>summary.uniqueMaps||summary.uniqueMaps>records.length||summary.rechecked>summary.attempted)throw Error('Invalid attempt summary');
  return {version:3,movieId:'247784',showDate:DATE,scheduleCst:SCHEDULE_CST,...(input.scheduleUpdatedAt?{scheduleUpdatedAt:input.scheduleUpdatedAt}:{}),startedAt:input.startedAt,checkedAt:input.checkedAt,sourceCheckedAt:input.sourceCheckedAt,nextCheckAt:input.nextCheckAt,summary,records};
}

async function publishSeatFeed({github,context,core,filePath}){
  const data=snapshot(JSON.parse(require('node:fs').readFileSync(filePath,'utf8')));
  const {owner,repo}=context.repo;
  for(let attempt=0;attempt<5;attempt++){
    const parent=(await github.rest.git.getRef({owner,repo,ref:'heads/dada-live-data'})).data.object.sha;
    const base=(await github.rest.git.getCommit({owner,repo,commit_sha:parent})).data.tree.sha;
    const tree=await github.rest.git.createTree({owner,repo,base_tree:base,tree:[{path:FILE,mode:'100644',type:'blob',content:JSON.stringify(data)}]});
    const commit=await github.rest.git.createCommit({owner,repo,message:`Dada Dec 23 seat snapshot ${data.checkedAt}`,tree:tree.data.sha,parents:[parent]});
    try{await github.rest.git.updateRef({owner,repo,ref:'heads/dada-live-data',sha:commit.data.sha,force:false});break;}
    catch(error){if(![409,422].includes(error.status)||attempt===4)throw error;}
  }
  core.info(`Seat-only feed published: ${JSON.stringify(data.summary)}`);
  if(data.summary.unavailable||data.summary.mapDerived)core.warning('Some seat maps have unavailable or inconsistent totals; the website must not treat these as exact booked counts.');
  await core.summary.addHeading('Dada Dec 23 seat scan').addRaw(`Checked: ${data.checkedAt}\n\n${JSON.stringify(data.summary)}\n\nSeat scan duration: ${((Date.parse(data.checkedAt)-Date.parse(data.startedAt))/1000).toFixed(1)} seconds\n\nScheduled daily at 11 AM, 4 PM and 9 PM CST. Next slot: ${data.nextCheckAt}\n\nNo emails, holds, ticket selection or purchases.`,true).write();
}
module.exports={FILE,snapshot,publishSeatFeed};
