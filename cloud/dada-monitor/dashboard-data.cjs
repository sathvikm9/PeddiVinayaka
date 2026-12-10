// Publish a whitelist of public listing fields; never publish raw monitor state.
function bookingUrl(show,theaterId) {
  try {
    const url=new URL(show.url);
    if(url.protocol!=='https:'||url.hostname!=='tickets.fandango.com'||url.username||url.password) return undefined;
    if(!url.pathname.startsWith('/transaction/ticketing/')&&url.pathname!=='/mobileexpress/seatselection') return undefined;
    if(url.searchParams.get('mid')!=='247784'||url.searchParams.get('tid')?.toLowerCase()!==theaterId.toLowerCase()||!url.searchParams.get('sdate')?.startsWith('2026-12-23'))return undefined;
    return url.href;
  }catch{return undefined;}
}

function snapshot(state) {
  if(state.showDate!=='2026-12-23'||!Array.isArray(state.theaters)||!state.successfulMarkets) {
    throw new Error('No verified Dec 23 scan to publish');
  }
  const newIds=new Set(state.addedTheaterIds||[]);
  const newShows=new Set(state.addedShowKeys||[]);
  const theaters=state.theaters.map(t=>({
    id:t.id, name:t.name.trim(), city:t.city, state:t.state,
    isNew:newIds.has(t.id),
    shows:t.bookings.filter(s=>s.localDateTime.startsWith('2026-12-23T')).map(s=>({
      id:s.id,localDateTime:s.localDateTime,isNew:newShows.has(`${t.id}:${s.id}`),bookingUrl:bookingUrl(s,t.id),
      format:typeof s.format==='string'?s.format.slice(0,80):undefined,seats:publicSeats(s.seats,state.checkedAt)
    }))
  })).filter(t=>t.shows.length);
  return {
    version:1, movie:'Dada',year:2026,showDate:'2026-12-23',
    checkedAt:state.checkedAt,previousCheckedAt:state.previousCheckedAt||null,
    coverage:{checked:state.successfulMarkets,total:state.marketCount,complete:state.errors.length===0&&state.successfulMarkets===state.marketCount},
    counts:{theaters:theaters.length,shows:theaters.reduce((n,t)=>n+t.shows.length,0),
      newTheaters:theaters.filter(t=>t.isNew).length,newShows:theaters.reduce((n,t)=>n+t.shows.filter(s=>s.isNew).length,0)},
    theaters
  };
}

function publicSeats(seats,scanTime) {
  const checked=Date.parse(seats?.checkedAt);
  const age=Date.parse(scanTime)-checked;
  const fresh=Number.isFinite(checked)&&age>=0&&age<=15*60000;
  if(seats?.status!=='ok'||!fresh||![seats.total,seats.available,seats.unavailable].every(Number.isSafeInteger)||seats.total<=0||seats.available<0||seats.available>seats.total||seats.unavailable!==seats.total-seats.available) {
    return {status:'unavailable',...(fresh?{checkedAt:seats.checkedAt}:{})};
  }
  return {status:'ok',total:seats.total,available:seats.available,unavailable:seats.unavailable,checkedAt:seats.checkedAt};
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

module.exports={snapshot,publish,publicSeats};
