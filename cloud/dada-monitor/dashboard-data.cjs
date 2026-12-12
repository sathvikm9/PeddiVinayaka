const {AFTER_MIDNIGHT_UNTIL,isShowForBusinessDate}=require('./dist/dada-business-date.cjs');
const {cadenceFor}=require('./cadence.cjs');
const businessDate='2026-12-23';

// Publish a whitelist of public listing fields; never publish raw monitor state.
function bookingUrl(show,theaterId) {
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
  if(state.showDate!==businessDate||!Array.isArray(state.theaters)||!state.successfulMarkets) {
    throw new Error('No verified Dec 23 scan to publish');
  }
  const newIds=new Set(state.addedTheaterIds||[]);
  const newShows=new Set(state.addedShowKeys||[]);
  const theaters=state.theaters.map(t=>({
    id:t.id, name:t.name.trim(), city:t.city, state:t.state,chainCode:sanitizedChainCode(t.chainCode),
    isNew:newIds.has(t.id),
    shows:t.bookings.filter(s=>isShowForBusinessDate(s.localDateTime,businessDate)).map(s=>({
      id:s.id,localDateTime:s.localDateTime,businessDate,overnight:s.localDateTime.slice(0,10)!==businessDate,
      isNew:newShows.has(`${t.id}:${s.id}`),bookingUrl:bookingUrl(s,t.id)
    }))
  })).filter(t=>t.shows.length);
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
      isListed:!!listed,bookingUrl:listed?.bookingUrl
    };
  }).filter(show=>isShowForBusinessDate(show.localDateTime,businessDate));
  return {
    version:1, movie:'Dada',year:2026,showDate:businessDate,businessDate,afterMidnightUntil:AFTER_MIDNIGHT_UNTIL,
    checkedAt:state.checkedAt,previousCheckedAt:state.previousCheckedAt||null,
    schedule:{timeZone:'America/Chicago',dayStart:'08:00',dayEnd:'23:00',dayIntervalMinutes:15,nightIntervalMinutes:30},
    nextCheckAt:cadenceFor(state.checkedAt).nextScanAt,
    coverage:{checked:state.successfulMarkets,total:state.marketCount,complete:state.errors.length===0&&state.successfulMarkets===state.marketCount},
    counts:{theaters:theaters.length,shows:theaters.reduce((n,t)=>n+t.shows.length,0),
      newTheaters:theaters.filter(t=>t.isNew).length,newShows:theaters.reduce((n,t)=>n+t.shows.filter(s=>s.isNew).length,0)},
    theaters,discoveries,showDiscoveries
  };
}

async function publish({github,context,core}) {
  const fs=require('node:fs');
  const state=JSON.parse(fs.readFileSync('cloud/dada-monitor/state/dada-national.json','utf8'));
  if(!state.successfulMarkets){core.warning('No verified markets; retaining last good dashboard snapshot');return;}
  const data=snapshot(state);
  const {owner,repo}=context.repo;
  let parent;
  try{parent=(await github.rest.git.getRef({owner,repo,ref:'heads/dada-live-data'})).data.object.sha;}
  catch(e){if(e.status!==404)throw e;}
  const tree=await github.rest.git.createTree({owner,repo,tree:[{path:'dada.json',mode:'100644',type:'blob',content:JSON.stringify(data)}]});
  const commit=await github.rest.git.createCommit({owner,repo,message:`Dada dashboard scan ${state.checkedAt}`,tree:tree.data.sha,parents:parent?[parent]:[]});
  if(parent)await github.rest.git.updateRef({owner,repo,ref:'heads/dada-live-data',sha:commit.data.sha,force:false});
  else await github.rest.git.createRef({owner,repo,ref:'refs/heads/dada-live-data',sha:commit.data.sha});
  core.info(`Dashboard updated: ${data.counts.theaters} theaters, ${data.counts.shows} shows`);
}

module.exports={snapshot,publish};
