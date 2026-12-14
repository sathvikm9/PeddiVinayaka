import {execFileSync} from 'node:child_process';
import {parseListings,listingsForDate,stabilizeShowIds} from '../dist/dada-listings.js';

const date='2026-12-23';
const current=JSON.parse(execFileSync('gh',['api','repos/sathvikm9/PeddiVinayaka/contents/dada.json?ref=dada-live-data','-H','Accept: application/vnd.github.raw+json'],{encoding:'utf8'}));
const known=new Map(current.theaters.map(t=>[t.id,t]));
const aliases={};
for(const theater of current.theaters)for(const show of theater.shows){
  const hash=show.bookingUrl&&new URL(show.bookingUrl).searchParams.get('showtimehashcode');
  if(hash)aliases[`${theater.id}:${hash}`]=show.id;
}
for(const zip of process.argv.slice(2)){
  if(!/^\d{5}$/.test(zip))throw new Error('Expected five-digit ZIP codes');
  const found=[];
  for(let page=1;page<=100;page++){
    const url=new URL(`https://www.fandango.com/napi/theaterShowtimeGroupings/247784/${date}`);
    url.search=new URLSearchParams({isdesktop:'true',zip,isDesktopMOP:'true',partnerRestrictedTicketing:'',...(page>1?{page:String(page)}:{})}).toString();
    const response=await fetch(url,{headers:{'X-Requested-With':'XMLHttpRequest',Referer:'https://www.fandango.com/dada-2026-247784/movie-overview'},signal:AbortSignal.timeout(25000)});
    if(!response.ok)throw new Error(`HTTP ${response.status}; audit stopped, no retries`);
    const body=await response.json();
    found.push(...parseListings(body));
    const pages=body.theaterShowtimes?.paginated?.totalPages??1;
    if(pages>100)throw new Error('Unexpected pagination');
    if(page>=pages)break;
  }
  const theaters=listingsForDate(stabilizeShowIds(found,aliases).theaters,date);
  const additions=theaters.flatMap(t=>{
    const old=known.get(t.id),ids=new Set(old?.shows.map(s=>s.id));
    const shows=t.bookings.filter(s=>!ids.has(s.id));
    return !old||shows.length?[{id:t.id,name:t.name,city:t.city,state:t.state,chain:t.chainCode,newTheater:!old,shows:shows.map(s=>({id:s.id,time:s.localDateTime,url:s.url}))}]:[];
  });
  console.log(JSON.stringify({zip,theaters:theaters.length,additions}));
}
