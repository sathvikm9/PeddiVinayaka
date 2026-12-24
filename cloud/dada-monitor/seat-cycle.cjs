const fs=require('node:fs'),path=require('node:path');
const {SEAT_DATES,seatFile,inventoryFile,imageFile,seatWindow}=require('./seat-dates.cjs');
const {scanSeats}=require('./seat-scan.cjs');
const {attachSavedInventory}=require('./seat-inventory.cjs');
const {snapshot,publishSeatFeed}=require('./seat-publish.cjs');
const {renderReport,boxofficeData}=require('./boxoffice-report.cjs');
const {SCHEDULE_CST,nextSeatCheck}=require('./seat-schedule.cjs');
const {applyManualFallbacks}=require('./manual-seat-fallbacks.cjs');
const {applyManualUnlisted}=require('./manual-unlisted.cjs');
const {withSeatHistory}=require('./seat-history.cjs');
const {restoreLegacySeats}=require('./legacy-carryforward.cjs');
const {removeFromSeatFeed}=require('./removed-shows.cjs');
const {isAfterCutoff}=require('./freeze-cutoff.cjs');
async function runSeatCycle({github,context,core,onlyDate='both',reportOnly=false,scheduleOnly=false,scan=scanSeats,render=renderReport,publish=publishSeatFeed,now=Date.now,stateDir=path.join(__dirname,'state')}){
  if(onlyDate!=='both'&&!SEAT_DATES.includes(onlyDate))throw Error('Invalid requested seat date');
  fs.mkdirSync(stateDir,{recursive:true});const reports=[],failures=[];
  const read=async file=>{
    const r=await github.rest.repos.getContent({...context.repo,path:file,ref:'dada-live-data'});
    // The Contents API omits inline content for files above 1 MB.
    const blob=r.data.content?r.data:await github.rest.git.getBlob({...context.repo,file_sha:r.data.sha}).then(x=>x.data);
    if(blob.encoding!=='base64'&&blob.encoding!==undefined||!blob.content)throw Error(`Published feed ${file} has no readable blob`);
    return JSON.parse(Buffer.from(blob.content,'base64').toString());
  };
  // One shared workflow serializes dates, preserving the existing request rate.
  for(const date of SEAT_DATES.filter(d=>onlyDate==='both'||d===onlyDate)){
    if(isAfterCutoff(date,new Date(now()).toISOString()))continue;
    if(now()>=Date.parse(seatWindow(date).stopAt))continue;
    let restricted=false;
    try{
      let data;
      if(scheduleOnly||reportOnly){
        data=await read(seatFile(date));if(data.showDate!==date)throw Error('Wrong saved date');
        if(scheduleOnly){data.scheduleCst=SCHEDULE_CST;data.nextCheckAt=nextSeatCheck(now());data.scheduleUpdatedAt=new Date(now()).toISOString();}
        else await attachSavedInventory({github,context,data});
      }else{
        const input=await read(inventoryFile(date));if(input.showDate!==date)throw Error('Wrong listing date');
        const diagnostics=[];data=await scan(input,{onInvalidMap:item=>diagnostics.push(item)});
        restricted=data.summary.accessRestricted===true;
        core.info(JSON.stringify({showDate:date,checkedAt:data.checkedAt,summary:data.summary,validationFailures:diagnostics}));
      }
      const filePath=path.join(stateDir,seatFile(date)),assetPath=scheduleOnly?undefined:path.join(stateDir,imageFile(date));
      if(!scheduleOnly){
        if(data.records.length&&data.records.every(r=>r.status==='unavailable')&&!data.records.every(r=>r.reason==='sold-out'))snapshot(data);
        if(reportOnly)data.revisedAt=new Date(now()).toISOString();
        data=removeFromSeatFeed(applyManualUnlisted(restoreLegacySeats(applyManualFallbacks(data))));
        let previous=data;
        if(!reportOnly){try{previous=await read(seatFile(date));}catch(error){if(error.status!==404)throw error;}}
        data=await withSeatHistory({data,previous,github,context,core});
        if(!reportOnly&&previous.showDate===date&&previous.boxofficeTheaters&&Date.parse(previous.checkedAt)<Date.parse(data.checkedAt)){
          const prior=boxofficeData(previous);
          data.previousScan={checkedAt:prior.checkedAt,theaters:prior.theaters.map(t=>({id:t.id,name:t.name,city:t.city,state:t.state,...(t.chainCode?{chainCode:t.chainCode}:{}),booked:t.booked,grossCents:t.grossCents,known:t.known,priced:t.priced,shows:t.shows}))};
        }
      }
      data=snapshot(data);
      if(!scheduleOnly){render(data,assetPath);data.report={version:1,imageFile:imageFile(date),snapshotAt:data.checkedAt};}
      fs.writeFileSync(filePath,JSON.stringify(data));
      await publish({github,context,core,filePath,assetPath});
      if(!scheduleOnly)reports.push({showDate:date,filePath,assetPath});
      if(data.summary.accessRestricted){failures.push(`${date}: source access restricted; remaining dates deferred`);break;}
    }catch(error){failures.push(`${date}: ${error.message}`);core.warning(`Seat cycle ${date} failed; its last published snapshot is retained.`);}
    if(restricted)break;
  }
  const manifest=path.join(stateDir,'dada-seat-cycle.json');fs.writeFileSync(manifest,JSON.stringify({reports,failures}));
  core.setOutput('report_count',String(reports.length));core.setOutput('failures',String(failures.length));
  return {reports,failures};
}
module.exports={runSeatCycle};
