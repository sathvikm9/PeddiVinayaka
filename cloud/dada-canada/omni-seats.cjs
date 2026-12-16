// This package owns its HTML-parser dependency independently of the USA monitor.
const {load}=require('cheerio');
const THEATRES={york:'York Cinemas',albion:'Albion Cinemas',woodside:'Woodside', 'central-parkway':'Central Parkway'};
const DATES=['2026-12-23','2026-12-24'];
const MAP='#ctl00_ContentPlaceHolder1_OcisSelectingSeatsControl1_Table1';
function cents(value){
  if(!/^\d+(?:\.\d{1,2})?$/.test(String(value)))throw Error('Invalid ticket price');
  const result=Math.round(Number(value)*100);if(!Number.isSafeInteger(result)||result>100000)throw Error('Invalid ticket price');return result;
}
function listings(html,slug,date){
  if(!Object.hasOwn(THEATRES,slug)||!DATES.includes(date))throw Error('Unsupported scope');
  const script=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].find(m=>/^\s*var gMovieData\s*=/.test(m[1]));
  if(!script)throw Error('Public movie JSON missing');
  const data=JSON.parse(script[1].replace(/^\s*var gMovieData\s*=\s*/,'').replace(/;\s*$/,'')),rows=[],ids=new Set();
  for(const movie of Object.values(data)){
    if(!/^Dada\s*-\s*Telugu\b/i.test(movie.title))continue;
    for(const aud of Object.values(movie.schAuds||{}))for(const [field,reserved] of [['schPerfsReserved',true],['schPerfsGeneral',false]])for(const p of Object.values(aud[field]||{})){
      if(p.schDateStr!==date||!/^\d+$/.test(p.perfIx)||!/^\d+$/.test(p.seatsRemaining)||ids.has(p.perfIx))throw Error('Invalid or duplicate performance');ids.add(p.perfIx);
      rows.push({slug,theatre:THEATRES[slug],date,time:p.startTime,perfIx:p.perfIx,auditorium:aud.name,reserved,reportedRemaining:Number(p.seatsRemaining),url:`https://omniwebticketing5.com/${slug}/?schdate=${date}&perfix=${p.perfIx}`});
    }
  }
  return rows;
}
function createSession(slug,fetchImpl=fetch){
  if(!Object.hasOwn(THEATRES,slug))throw Error('Unsupported theatre');
  const base=`https://omniwebticketing5.com/${slug}/`,jar=new Map();let posts=0,restricted=false;
  function allowed(url){const u=new URL(url);if(u.origin!=='https://omniwebticketing5.com'||!u.pathname.startsWith('/'+slug+'/')||u.username||u.password)throw Error('Unexpected booking origin/path');return u;}
  async function request(url,options={}){
    if(restricted){const error=Error('Access restricted; session stopped');error.restricted=true;throw error;}
    for(let attempt=0;attempt<5;attempt++){
      const u=allowed(url),method=options.method||'GET';
      if(method!=='GET'&&(method!=='POST'||u.pathname!==`/${slug}/index.php`||u.search!=='?main_page=shopping_cart'||posts++!==0))throw Error('Only one normal ticket-count form POST is permitted');
      const response=await fetchImpl(u.href,{...options,redirect:'manual',signal:AbortSignal.timeout(20000),headers:{...(jar.size?{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; ')}:{}),...options.headers}});
      for(const cookie of response.headers.getSetCookie?.()||[]){const first=cookie.split(';')[0],i=first.indexOf('=');if(i>0)jar.set(first.slice(0,i),first.slice(i+1));}
      if([401,403,429].includes(response.status)){restricted=true;const error=Error('Access restricted; stopping without bypass');error.restricted=true;throw error;}
      if(response.status>=300&&response.status<400&&response.headers.has('location')){url=new URL(response.headers.get('location'),u).href;allowed(url);if([301,302,303].includes(response.status))options={};continue;}
      if(!response.ok)throw Error('Omni HTTP '+response.status);
      const html=await response.text();if(html.length>2000000)throw Error('Unexpectedly large response');
      if(u.searchParams.has('error'))throw Error('Omni booking-flow error='+u.searchParams.get('error'));
      return {url:u.href,html};
    }
    throw Error('Booking redirect limit exceeded');
  }
  return {base,request};
}
function ticketForm(html,url){
  const $=load(html),body=$('body').text(),form=$('form[name="checkout_cats"]');
  if(!/Dada\s*-\s*Telugu/i.test(body)||!body.includes('Reserved Seating')||!form.length)throw Error('Booking identity or seating mode mismatch');
  const adult=form.find('input[type="number"]').filter((_,e)=>/adult/i.test($(e).attr('data-cat')||'')).toArray();
  if(adult.length!==1)throw Error('Ambiguous adult price category');
  const index=$(adult[0]).attr('data-index'),price=$('#price'+index),fields=new URLSearchParams();
  form.find('input[name]').each((_,e)=>{if(['hidden','number'].includes($(e).attr('type')))fields.set($(e).attr('name'),$(e).attr('value')||'');});
  fields.set($(adult[0]).attr('name'),'1');
  const pricing={currency:null,currencyStatus:'site-dollar-currency-not-explicitly-verified',adultBaseCents:cents(price.attr('data-netprice')),adultTaxCents:cents(price.attr('data-taxamount')),adultInclusiveCents:cents(price.attr('value')),basis:'occupied-places-times-listed-adult-price'};
  if(pricing.adultBaseCents+pricing.adultTaxCents!==pricing.adultInclusiveCents)throw Error('Price and tax disagree');
  const remaining=$('#ctl00_SeatsRemaining').text().match(/Seats available\s*:\s*(\d+)/i);
  return {action:new URL(form.attr('action'),url).href,fields,pricing,reportedRemaining:remaining?Number(remaining[1]):null};
}
function verifyLegend(css){
  for(const [selector,icon]of [['.ow-sp span','Oc.png'],['.ow-hs span','Hs.png']]){
    const rule=css.split(selector+' {')[1]?.split('}')[0];if(!rule?.includes('/'+icon))throw Error('Seat status CSS changed');
  }
}
function seatMap(html,pricing,reportedRemaining){
  const $=load(html),map=$(MAP);if(!map.length)throw Error('Seat map missing');
  const seats=[],seen=new Set(),kinds={'ow-cb-av':'standard','ow-cb-wch':'wheelchair','ow-cb-cp':'companion','ow-cb-lt':'love-seat-left','ow-cb-rt':'love-seat-right'};
  map.find('td[title^="Row "]').each((_,e)=>{
    const td=$(e),label=td.children('label'),title=td.attr('title'),classes=(label.attr('class')||'').split(/\s+/),input=label.find('input[type="checkbox"]');
    if(!/^Row .+ Seat .+$/.test(title)||seen.has(title)||label.length!==1||input.is('[checked]'))throw Error('Invalid/duplicate position or unexpectedly selected seat');seen.add(title);
    const type=Object.keys(kinds).find(k=>classes.includes(k));let status,kind=type?kinds[type]:'unknown';
    if(classes.includes('ow-sp')&&!input.length)status='occupied';
    else if(classes.includes('ow-hs')&&!input.length)status='blocked';
    else if(type&&input.length===1&&!input.is('[disabled]'))status='available';
    else throw Error('Unknown seat status; refusing to infer sales');
    seats.push({seat:title,status,kind});
  });
  if(!seats.length||map.find('label').length!==seats.length)throw Error('Incomplete map');
  const available=seats.filter(s=>s.status==='available').length,occupied=seats.filter(s=>s.status==='occupied').length,blocked=seats.filter(s=>s.status==='blocked').length,total=seats.length;
  const standardAvailable=seats.filter(s=>s.status==='available'&&!['wheelchair','companion'].includes(s.kind)).length;
  if(![available,standardAvailable].includes(reportedRemaining))throw Error('Public remaining count does not reconcile with seat map');
  return {status:'ok',total,available,unavailable:total-available,occupied,blocked,occupancy:Math.round(occupied/total*1000)/10,reportedRemaining,remainingBasis:available===reportedRemaining?'all-available':'excludes-accessible-spaces',pricing:{...pricing,estimatedBaseGrossCents:occupied*pricing.adultBaseCents,estimatedInclusiveGrossCents:occupied*pricing.adultInclusiveCents},seats};
}
async function fetchMap(show,{fetchImpl=fetch,cssCache=new Map()}={}){
  if(!show.reserved)throw Error('General admission is not eligible for this map flow');
  if(show.reportedRemaining<=0)throw Error('No normal ticket-count step available');
  const session=createSession(show.slug,fetchImpl),booking=await session.request(show.url),form=ticketForm(booking.html,booking.url);
  if(form.reportedRemaining===null)throw Error('Current booking availability missing');
  const result=await session.request(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Origin:'https://omniwebticketing5.com',Referer:booking.url},body:form.fields.toString()});
  try{
    const $=load(result.html),cssHref=$('link[rel="stylesheet"]').toArray().map(e=>$(e).attr('href')).find(h=>h?.endsWith('/stylez-w-ow.css'));
    if(!cssHref)throw Error('Seat status stylesheet missing');
    const cssUrl=new URL(cssHref,result.url).href;
    if(!cssCache.has(cssUrl))cssCache.set(cssUrl,(await session.request(cssUrl)).html);
    verifyLegend(cssCache.get(cssUrl));
    return {...show,checkedAt:new Date().toISOString(),discoveredRemaining:show.reportedRemaining,...seatMap(result.html,form.pricing,form.reportedRemaining)};
  }finally{
    // Mirrors the site's Cancel button. No seat-selection POST is ever sent.
    await session.request(session.base);
  }
}
module.exports={THEATRES,DATES,MAP,cents,listings,createSession,ticketForm,verifyLegend,seatMap,fetchMap};
