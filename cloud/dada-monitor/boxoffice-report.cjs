const fs=require('node:fs'),path=require('node:path');
const {snapshotTheaters}=require('./seat-inventory.cjs');
const dateLabel=date=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric',year:'numeric'}).format(new Date(date+'T12:00:00Z'));
const dollars=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(n/100);
const number=n=>n.toLocaleString('en-US');
const percent=x=>x.capacity?(100*x.booked/x.capacity).toFixed(1)+'%':'n/a';
const checked=iso=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(iso));
const blank=()=>({locations:0,shows:0,known:0,priced:0,booked:0,capacity:0,grossCents:0});
const chain=t=>({AMC:'AMC',CNMK:'Cinemark',REGL:'Regal',REG:'Regal',GLXY:'Galaxy',RTSIND:'Other'}[t.chainCode]||t.chainCode||'Other');
function boxofficeData(data){
  const theaters=snapshotTheaters({theaters:data.boxofficeTheaters},data.records),index=new Map(data.records.map(r=>[`${r.theaterId}:${r.showId}`,r]));
  const states=new Map(),chains=new Map(),totals=blank(),ranked=[];
  const add=(a,b)=>{for(const k of Object.keys(a))a[k]+=b[k];};
  for(const t of theaters){
    const x={...blank(),locations:1,shows:t.shows.length};
    for(const s of t.shows){
      const r=index.get(`${t.id}:${s.id}`);if(r.status==='unavailable')continue;x.known++;
      for(const g of Object.values(r.groups)){x.booked+=g.reserved;x.capacity+=g.total;}
      if(r.allSeatPricing?.estimatedGrossCents!=null){x.priced++;x.grossCents+=r.allSeatPricing.estimatedGrossCents;}
    }
    add(totals,x);
    for(const [map,key]of [[states,t.state],[chains,chain(t)]]){if(!map.has(key))map.set(key,{name:key,...blank()});const a=map.get(key);for(const k of Object.keys(blank()))a[k]+=x[k];}
    ranked.push({name:t.name,city:t.city,state:t.state,...x});
  }
  return {checkedAt:data.checkedAt,showDate:data.showDate,totals,states:[...states.values()].sort((a,b)=>a.name.localeCompare(b.name)),chains:[...chains.values()].sort((a,b)=>b.grossCents-a.grossCents),ranked:ranked.filter(t=>t.priced).sort((a,b)=>b.grossCents-a.grossCents||b.booked-a.booked||a.name.localeCompare(b.name)).slice(0,20)};
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function reportSvg(data){
  const d=boxofficeData(data),W=2400,p=70,left=950,right=1240,rx=1090,row=39,top=460;
  const H=Math.max(1900,top+d.states.length*row+260,top+d.ranked.length*49+180+d.chains.length*43+220),out=[];
  const text=(x,y,t,size=24,color='#f0dfcb',anchor='start',font='IBM Plex Sans')=>out.push(`<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${escape(t)}</text>`);
  const rect=(x,y,w,h,fill,round=0)=>out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${round}" fill="${fill}"/>`);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  rect(0,0,W,H,'#100e0f');rect(0,0,18,H,'#dc4c43');rect(p,64,120,6,'#dc4c43');
  text(p,133,'DADA',78,'#ee6556','start','Barlow Condensed');text(260,124,'USA BOXOFFICE SNAPSHOT',32,'#e6c390');
  text(W-p,93,dateLabel(d.showDate).toUpperCase()+' SHOWS',23,'#e6c390','end');text(W-p,132,checked(d.checkedAt),22,'#bcaea5','end');
  text(p,188,'RESERVED-SEAT ESTIMATES  /  ALL SEAT TYPES',20,'#a99a91');
  const metrics=[['ESTIMATED GROSS',dollars(d.totals.grossCents)],['BOOKED / HELD',number(d.totals.booked)],['OCCUPANCY',percent(d.totals)],['THEATRES / SHOWS',`${d.totals.locations} / ${d.totals.shows}`]];
  metrics.forEach(([label,value],i)=>{const x=p+i*575;rect(x,228,535,147,'#241a18',12);text(x+24,267,label,19,'#c3a68b');text(x+24,337,value,56,'#f2d2a0','start','Barlow Condensed');});
  const heading=(x,y,title,w)=>{text(x,y,title,30,'#f4d4a8','start','Barlow Condensed');rect(x,y+15,w,2,'#6b4334');};
  heading(p,421,'STATE LEDGER',left);heading(rx,421,'TOP 20 GROSSING THEATRES',right);
  const leftColumns=[p+12,p+255,p+390,p+545,p+690,p+left-12];
  ['STATE','THEATRES','SHOWS','BOOKED*','OCC.','GROSS*'].forEach((v,i)=>text(leftColumns[i],top,v,18,'#ae9582',i?'end':'start'));
  d.states.forEach((x,i)=>{const y=top+26+i*row;rect(p,y-23,left,row,i%2?'#151112':'#1d1615');[x.name,number(x.locations),number(x.shows),x.known?number(x.booked):'n/a',percent(x),x.priced?dollars(x.grossCents):'n/a'].forEach((v,k)=>text(leftColumns[k],y+4,v,23,k===0?'#e4bc89':'#e4d5c8',k?'end':'start'));});
  const rcols=[rx+12,rx+795,rx+930,rx+1050,rx+right-12];
  ['THEATRE / LOCATION','GROSS*','BOOKED*','SHOWS','OCC.'].forEach((v,i)=>text(rcols[i],top,v,18,'#ae9582',i?'end':'start'));
  d.ranked.forEach((x,i)=>{const y=top+31+i*49;rect(rx,y-27,right,49,i%2?'#151112':'#1d1615');const name=x.name.length>41?x.name.slice(0,38)+'...':x.name;text(rcols[0],y-3,name,23);text(rcols[0],y+17,`${x.city}, ${x.state}`,16,'#a99a91');[dollars(x.grossCents),number(x.booked),number(x.shows),percent(x)].forEach((v,k)=>text(rcols[k+1],y+4,v,22,k===0?'#e4bc89':'#e4d5c8','end'));});
  const cy=top+d.ranked.length*49+100;heading(rx,cy,'CHAIN SUMMARY',right);
  const chainColumns=[rx+12,rx+795,rx+930,rx+1050,rx+right-12];
  ['CHAIN','GROSS*','BOOKED*','SHOWS','OCC.'].forEach((v,i)=>text(chainColumns[i],cy+55,v,18,'#ae9582',i?'end':'start'));
  d.chains.forEach((x,i)=>{const y=cy+91+i*43;rect(rx,y-25,right,43,i%2?'#151112':'#1d1615');[x.name,x.priced?dollars(x.grossCents):'n/a',x.known?number(x.booked):'n/a',number(x.shows),percent(x)].forEach((v,k)=>text(chainColumns[k],y+3,v,23,k===0?'#e4bc89':'#e4d5c8',k?'end':'start'));});
  rect(p,H-160,W-2*p,1,'#563a30');text(p,H-116,`MAP COVERAGE  ${d.totals.known}/${d.totals.shows} shows  |  PRICED  ${d.totals.priced}/${d.totals.shows} shows  |  ${d.totals.shows-d.totals.known} unknown`,22,'#d2b18c');
  text(p,H-77,'* Reserved/held places are not confirmed sales. Gross estimates use listed adult/base area prices; fees and discounts excluded.',19,'#ad9e95');
  text(p,H-43,'Missing maps are unknown, not zero. Provider capacity discrepancies remain estimates. Values are frozen at the snapshot time above.',19,'#ad9e95');
  out.push('</svg>');return out.join('');
}
function renderReport(data,file){
  const {Resvg}=require('@resvg/resvg-js');
  const fonts=path.join(__dirname,'assets/report-fonts');
  const renderer=new Resvg(reportSvg(data),{font:{loadSystemFonts:false,fontFiles:[path.join(fonts,'BarlowCondensed-Bold.ttf'),path.join(fonts,'IBMPlexSans.ttf')],defaultFontFamily:'IBM Plex Sans'}});
  fs.writeFileSync(file,renderer.render().asPng());
  return boxofficeData(data);
}
if(require.main===module){const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));const d=renderReport(data,process.argv[3]);data.report={version:1,imageFile:require('./seat-dates.cjs').imageFile(data.showDate),snapshotAt:data.checkedAt};fs.writeFileSync(process.argv[2],JSON.stringify(data));console.log(JSON.stringify({report:process.argv[3],snapshotAt:d.checkedAt,totals:d.totals}));}
module.exports={boxofficeData,reportSvg,renderReport,checked};
