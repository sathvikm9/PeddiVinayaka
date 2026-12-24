const {AFTER_MIDNIGHT_UNTIL,isShowForBusinessDate}=require('./dist/dada-business-date.cjs');
const {cadenceFor}=require('./cadence.cjs');
const {dateConfig}=require('./dates.cjs');
const {isAfterCutoff}=require('./freeze-cutoff.cjs');
const coveragePlan=require('./coverage-plan.json');
const legacyCarryForward=require('./legacy-carryforward.json');

// Publish a whitelist of public listing fields; never publish raw monitor state.
function bookingUrl(show,theaterId,businessDate) {
  try {
    if(!isShowForBusinessDate(show.localDateTime,businessDate))return undefined;
    const url=new URL(show.url);
    if(url.protocol!=='https:'||url.hostname!=='tickets.fandango.com'||url.username||url.password) return undefined;
    if(!url.pathname.startsWith('/transaction/ticketing/')&&url.pathname!=='/mobileexpress/seatselection') return undefined;
    if(url.searchParams.get('mid')!=='247784'||url.searchParams.get('tid')?.toLowerCase()!==theaterId.toLowerCase())return undefined;
    const sdate=url.searchParams.get('sdate');
    if(!sdate||sdate.slice(0,10)!==show.localDateTime.slice(0,10))return undefined;
    const localDateTime=sdate.length===10 ? `${sdate}T${show.localDateTime.slice(11)}` : sdate.replace(/^(\d{4}-\d{2}-\d{2})[+ ]/,'$1T');
    if(!isShowForBusinessDate(localDateTime,businessDate))return undefined;
    return url.href;
  }catch{return undefined;}
}

function sanitizedChainCode(value) {
  if(typeof value!=='string')return undefined;
  const code=value.trim();
  return /^[A-Za-z0-9_-]{1,32}$/.test(code) ? code : undefined;
}

function snapshot(state) {
  const config=dateConfig(state.showDate),businessDate=config.date;
  if(!Array.isArray(state.theaters)||!state.successfulMarkets||state.errors?.length||state.successfulMarkets!==state.marketCount) {
    throw new Error(`No complete verified ${businessDate} scan to publish`);
  }
  const newIds=new Set(state.addedTheaterIds||[]);
  const newShows=new Set(state.addedShowKeys||[]);
  const theaters=state.theaters.map(t=>({
    id:t.id, name:t.name.trim(), city:t.city, state:t.state,chainCode:sanitizedChainCode(t.chainCode),
    isNew:newIds.has(t.id),
    shows:t.bookings.filter(s=>isShowForBusinessDate(s.localDateTime,businessDate)&&!require('./removed-shows.cjs').matches(businessDate,t.id,s)).map(s=>({
      id:s.id,localDateTime:s.localDateTime,businessDate,overnight:s.localDateTime.slice(0,10)!==businessDate,
      isNew:newShows.has(`${t.id}:${s.id}`),bookingUrl:bookingUrl(s,t.id,businessDate),
      ...(['soldout','disabled'].includes(s.bookingStatus)?{bookingStatus:s.bookingStatus}:{})
    }))
  })).filter(t=>t.shows.length);
  if(state.historicalCarryForward===true&&businessDate===legacyCarryForward.showDate){
    const source=legacyCarryForward.theater;
    const live=theaters.find(t=>t.id===source.id);
    const missing=source.shows.filter(s=>!live?.shows.some(current=>current.id===s.id)).map(s=>({...s,businessDate,overnight:false,isNew:false,historicalAsOf:legacyCarryForward.sourceCheckedAt}));
    if(live)live.shows.push(...missing);
    else theaters.push({...source,historicalAsOf:legacyCarryForward.sourceCheckedAt,shows:missing});
  }
  const current=new Map(theaters.map(t=>[t.id,t]));
  const discoveries=(state.theaterDiscoveries||[]).map(t=>({
    id:t.id,name:t.name.trim(),city:t.city,state:t.state,chainCode:sanitizedChainCode(t.chainCode),firstSeenAt:t.firstSeenAt,lastSeenAt:t.lastSeenAt,
    isListed:current.has(t.id),shows:current.get(t.id)?.shows||[]
  }));
  const currentShows=new Map(theaters.flatMap(t=>t.shows.map(s=>[`${t.id}:${s.id}`,s])));
  const showDiscoveries=(state.showDiscoveries||[]).map(entry=>{
    const key=`${entry.theaterId}:${entry.show.id}`,listed=currentShows.get(key),show=listed||entry.show;
    return {
      key,theaterId:entry.theaterId,theaterName:entry.theaterName.trim(),city:entry.city,state:entry.state,
      chainCode:sanitizedChainCode(entry.chainCode),id:show.id,localDateTime:show.localDateTime,businessDate,
      overnight:show.localDateTime.slice(0,10)!==businessDate,firstSeenAt:entry.firstSeenAt,lastSeenAt:entry.lastSeenAt,
      isListed:!!listed,bookingUrl:listed?.bookingUrl,
      ...(listed?.bookingStatus?{bookingStatus:listed.bookingStatus}:{})
    };
  }).filter(show=>isShowForBusinessDate(show.localDateTime,businessDate)&&!require('./removed-shows.cjs').matches(businessDate,show.theaterId,show));
  return {
    version:1, movie:'Dada',year:2026,showDate:businessDate,businessDate,afterMidnightUntil:AFTER_MIDNIGHT_UNTIL,
    checkedAt:state.checkedAt,previousCheckedAt:state.previousCheckedAt||null,
    schedule:{timeZone:'America/Chicago',dayStart:'08:00',dayEnd:'23:00',dayIntervalMinutes:config.intervalMinutes||15,nightIntervalMinutes:config.intervalMinutes||30},
    nextCheckAt:cadenceFor(state.checkedAt,businessDate).nextScanAt,
    coverage:{checked:state.successfulMarkets,total:state.marketCount,complete:state.errors.length===0&&state.successfulMarkets===state.marketCount,
      method:coveragePlan.method,exhaustive:false,stateCount:coveragePlan.stateCount,postalCentroids:coveragePlan.postalCentroids,centroidSpacingMiles:coveragePlan.centroidSpacingMiles,source:coveragePlan.attributionUrl},
    counts:{theaters:theaters.length,shows:theaters.reduce((n,t)=>n+t.shows.length,0),
      newTheaters:theaters.filter(t=>t.isNew).length,newShows:theaters.reduce((n,t)=>n+t.shows.filter(s=>s.isNew).length,0)},
    theaters,discoveries,showDiscoveries
  };
}

async function publish({github,context,core,businessDate}) {
  const config=dateConfig(businessDate);
  const fs=require('node:fs');
  const state=JSON.parse(fs.readFileSync(`cloud/dada-monitor/state/${config.stateFile}`,'utf8'));
  if(state.showDate!==config.date)throw new Error('Refusing to publish a different date into this feed');
  if(isAfterCutoff(config.date,state.checkedAt)){core.info(`${config.date} is frozen at 7 AM CST; no later listing snapshot published`);return;}
  if(!state.successfulMarkets){core.warning('No verified markets; retaining last good dashboard snapshot');return;}
  const data=snapshot(state);
  const {owner,repo}=context.repo;
  await publishSnapshot({github,owner,repo,data,config});
  core.info(`Dashboard updated: ${data.counts.theaters} theaters, ${data.counts.shows} shows`);
}

async function publishSnapshot({github,owner,repo,data,config=dateConfig(data.showDate)}) {
  // Preserve every other date's file and retry a concurrent fast-forward race.
  for(let attempt=0;attempt<5;attempt++) {
    let parent,baseTree;
    try {
      parent=(await github.rest.git.getRef({owner,repo,ref:'heads/dada-live-data'})).data.object.sha;
      baseTree=(await github.rest.git.getCommit({owner,repo,commit_sha:parent})).data.tree.sha;
    }catch(error){if(error.status!==404)throw error;}
    const tree=await github.rest.git.createTree({owner,repo,...(baseTree?{base_tree:baseTree}:{}),tree:[{path:config.feedFile,mode:'100644',type:'blob',content:JSON.stringify(data)}]});
    const commit=await github.rest.git.createCommit({owner,repo,message:`Dada ${config.date} scan ${data.checkedAt}`,tree:tree.data.sha,parents:parent?[parent]:[]});
    try {
      if(parent)await github.rest.git.updateRef({owner,repo,ref:'heads/dada-live-data',sha:commit.data.sha,force:false});
      else await github.rest.git.createRef({owner,repo,ref:'refs/heads/dada-live-data',sha:commit.data.sha});
      return;
    }catch(error){if(![409,422].includes(error.status)||attempt===4)throw error;}
  }
}

module.exports={snapshot,publish,publishSnapshot};
