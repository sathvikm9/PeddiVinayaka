const fs=require('node:fs'),path=require('node:path');
const {snapshotTheaters}=require('./seat-inventory.cjs');
const {effectiveSeats}=require('./seat-reconciliation.cjs');
function roundGrossDollars(cents){
  if(!Number.isSafeInteger(cents)||cents<0)throw Error('Gross must be nonnegative integer cents');
  return Math.floor(cents/100)+(cents%100>=40?1:0);
}
const dollars=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:0,maximumFractionDigits:0}).format(roundGrossDollars(n));
const number=n=>n.toLocaleString('en-US');
const percent=x=>x.capacity?(100*x.booked/x.capacity).toFixed(1)+'%':'n/a';
const checked=iso=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(iso));
const ordinal=n=>`${n}${n%100>=11&&n%100<=13?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th')}`;
function reportTime(iso,timeZone='America/Chicago'){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone,month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZoneName:'short'}).formatToParts(new Date(iso)).map(x=>[x.type,x.value]));
  return `${p.month} ${ordinal(Number(p.day))}, ${p.year} ${p.hour}:${p.minute}${p.dayPeriod.toLowerCase()} ${timeZone==='Asia/Kolkata'?'IST':p.timeZoneName}`;
}
function showDateLine(date){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',day:'numeric'}).formatToParts(new Date(date+'T12:00:00Z')).map(x=>[x.type,x.value]));
  return `${date==='2026-12-23'?'Premiers - ':''}${p.month} ${ordinal(Number(p.day))} shows`;
}
const blank=()=>({locations:0,shows:0,known:0,priced:0,booked:0,capacity:0,grossCents:0,manual:0,soldOut:0});
const chainOrder=['Regal','Cinemark','AMC','Independent/Others'];
function chain(t){
  const code=typeof t.chainCode==='string'?t.chainCode.trim().toUpperCase():'';
  const codes={AMC:'AMC',CNMK:'Cinemark',REGL:'Regal',REG:'Regal',RGC:'Regal',REGAL:'Regal'};
  if(Object.hasOwn(codes,code))return codes[code];
  if(!code){
    if(/^AMC\b/i.test(t.name))return 'AMC';
    if(/^(?:Cinemark|Century)\b/i.test(t.name))return 'Cinemark';
    if(/^Regal\b/i.test(t.name))return 'Regal';
  }
  return 'Independent/Others';
}
function boxofficeData(data){
  const theaters=snapshotTheaters({theaters:data.boxofficeTheaters},data.records),index=new Map(data.records.map(r=>[`${r.theaterId}:${r.showId}`,r]));
  const states=new Map(),chains=new Map(),totals=blank(),ranked=[];
  const add=(a,b)=>{for(const k of Object.keys(a))a[k]+=b[k];};
  for(const t of theaters){
    const x={...blank(),locations:1,shows:t.shows.length};
    for(const s of t.shows){
      const r=index.get(`${t.id}:${s.id}`);
      if(r.status==='unavailable'){
        const f=r.manualFallback||r.soldOutFallback;
        if(f){x.known++;x[r.manualFallback?'manual':'soldOut']++;x.booked+=f.booked;x.capacity+=f.total;if(f.grossCents!==null){x.priced++;x.grossCents+=f.grossCents;}}
        continue;
      }
      x.known++;
      const seats=effectiveSeats(r);x.booked+=seats.booked;x.capacity+=seats.total;
      if(seats.grossCents!==null){x.priced++;x.grossCents+=seats.grossCents;}
    }
    add(totals,x);
    for(const [map,key]of [[states,t.state],[chains,chain(t)]]){if(!map.has(key))map.set(key,{name:key,...blank()});const a=map.get(key);for(const k of Object.keys(blank()))a[k]+=x[k];}
    ranked.push({id:t.id,name:t.name,city:t.city,state:t.state,chainCode:t.chainCode,...x});
  }
  return {checkedAt:data.checkedAt,showDate:data.showDate,totals,states:[...states.values()].sort((a,b)=>a.name.localeCompare(b.name)),chains:[...chains.values()].sort((a,b)=>chainOrder.indexOf(a.name)-chainOrder.indexOf(b.name)),theaters:ranked,ranked:ranked.filter(t=>t.priced).sort((a,b)=>b.grossCents-a.grossCents||b.booked-a.booked||a.name.localeCompare(b.name)).slice(0,20)};
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function reportSvg(data){
  const d=boxofficeData(data),W=2400,p=80,left=940,right=1220,rx=1100,bodyY=588,stateRow=44,rankRow=62,chainRow=64;
  const ranked=d.ranked.slice(0,d.states.length<22?15:20),stateBottom=bodyY+d.states.length*stateRow,rankBottom=bodyY+ranked.length*rankRow;
  const chainLeft=d.states.length<22,cx=chainLeft?p:rx,cw=chainLeft?left:right,cy=(chainLeft?stateBottom+62:rankBottom)+80,chainBody=cy+80;
  const baseH=Math.max(stateBottom+62,rankBottom,chainBody+d.chains.length*chainRow+62)+80;
  const carried=data.boxofficeTheaters?.reduce((n,t)=>n+t.shows.filter(s=>s.historicalAsOf).length,0)??0;
  const manualRecords=data.records.filter(r=>r.manualFallback);
  const manualHeight=manualRecords.length*78;
  const H=baseH+manualHeight+(carried?60:0)+(d.totals.soldOut?70:0),out=[];
  const ink='#101114',muted='#292d33',red='#ad1f2d',rule='#c9cfd6',pale='#f6f7f9';
  const text=(x,y,t,size=26,color=ink,anchor='start',font='IBM Plex Sans',weight=500)=>out.push(`<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${escape(t)}</text>`);
  const rect=(x,y,w,h,fill,round=0)=>out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${round}" fill="${fill}"/>`);
  const heading=(x,y,title,w)=>{text(x,y,title,38,ink,'start','Barlow Condensed',700);rect(x,y+17,w,2,rule);rect(x,y+16,70,4,red);};
  const columns=(x,w)=>[x+22,x+235,x+345,x+525,x+690,x+w-22];
  const tableHeader=(x,y,w,cols,labels)=>{rect(x,y,w,46,pale,4);labels.forEach((v,i)=>text(cols[i],y+30,v,20,ink,i?'end':'start','IBM Plex Sans',700));};
  const values=x=>[number(x.locations),number(x.shows),x.known?number(x.booked):'N/A',percent(x),x.priced?dollars(x.grossCents):'N/A'];
  const totalRow=(x,y,w,cols,label,t)=>{rect(x,y,w,62,'#fceff0',4);rect(x,y,w,2,'#e9bdc3');[label,...values(t)].forEach((v,i)=>text(cols[i],y+40,v,26,red,i?'end':'start','IBM Plex Sans',700));};
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  rect(0,0,W,H,'#ffffff');rect(p,0,W-2*p,7,red);
  const logo=fs.readFileSync(path.join(__dirname,'assets/dada-logo.png')).toString('base64');
  out.push(`<image x="${p}" y="54" width="370" height="130" preserveAspectRatio="xMinYMid meet" xlink:href="data:image/png;base64,${logo}"/>`);
  rect(484,76,2,88,rule);text(528,143,'USA BOXOFFICE',68,ink,'start','Barlow Condensed',700);
  text(p,232,showDateLine(d.showDate),34,red,'start','IBM Plex Sans',600);
  text(W-p,207,`Data at ${reportTime(d.checkedAt)}`,28,muted,'end');
  text(W-p,244,reportTime(d.checkedAt,'Asia/Kolkata'),28,muted,'end');rect(p,258,W-2*p,2,rule);
  const metrics=[['TOTAL GROSS',d.totals.priced?dollars(d.totals.grossCents):'N/A'],['TICKETS BOOKED',d.totals.known?number(d.totals.booked):'N/A'],['TOTAL OCCUPANCY',percent(d.totals)],['THEATRES & SHOWS',`${d.totals.locations} / ${d.totals.shows}`]];
  metrics.forEach(([label,value],i)=>{
    const x=p+i*564;rect(x,294,548,154,i===0?'#fde7ea':i===1?'#fff0c9':pale,12);
    if(i<2)rect(x+24,294,500,5,i===0?red:'#ad791b',2);
    text(x+26,336,label,24,ink,'start','IBM Plex Sans',600);text(x+26,414,value,72,i===0?red:ink,'start','Barlow Condensed',700);
  });
  heading(p,502,'STATE BREAKDOWN',left);heading(rx,502,`TOP ${ranked.length} GROSSING THEATRES`,right);
  const leftCols=columns(p,left);tableHeader(p,542,left,leftCols,['STATE','THEATRES','SHOWS','TICKETS','OCC.','EST. GROSS']);
  d.states.forEach((x,i)=>{const y=bodyY+i*stateRow;if(i%2)rect(p,y,left,stateRow,pale);[x.name,...values(x)].forEach((v,k)=>text(leftCols[k],y+30,v,27,ink,k?'end':'start','IBM Plex Sans',k===0?600:500));});
  totalRow(p,stateBottom,left,leftCols,'TOTAL',d.totals);
  const rcols=[rx+22,rx+right-420,rx+right-265,rx+right-155,rx+right-22];
  tableHeader(rx,542,right,rcols,['THEATRE / LOCATION','EST. GROSS','TICKETS','SHOWS','OCC.']);
  ranked.forEach((x,i)=>{const y=bodyY+i*rankRow;if(i%2)rect(rx,y,right,rankRow,pale);const name=x.name.length>43?x.name.slice(0,40)+'...':x.name;text(rcols[0],y+27,name,26,ink,'start','IBM Plex Sans',600);text(rcols[0],y+50,`${x.city}, ${x.state}`,20,muted);[dollars(x.grossCents),number(x.booked),number(x.shows),percent(x)].forEach((v,k)=>text(rcols[k+1],y+38,v,27,k===0?red:ink,'end','IBM Plex Sans',k===0?600:500));});
  heading(cx,cy,'CHAIN SUMMARY',cw);const chainCols=columns(cx,cw);
  tableHeader(cx,cy+34,cw,chainCols,['CHAIN','THEATRES','SHOWS','TICKETS','OCC.','EST. GROSS']);
  d.chains.forEach((x,i)=>{
    const y=chainBody+i*chainRow;if(i%2)rect(cx,y,cw,chainRow,pale);
    if(x.name==='Independent/Others'){
      text(chainCols[0],y+26,'Independent/',24,ink,'start','IBM Plex Sans',600);
      text(chainCols[0],y+53,'Others',24,ink,'start','IBM Plex Sans',600);
    }else text(chainCols[0],y+40,x.name,27,ink,'start','IBM Plex Sans',600);
    values(x).forEach((v,k)=>text(chainCols[k+1],y+40,v,27,ink,'end','IBM Plex Sans',500));
  });
  totalRow(cx,chainBody+d.chains.length*chainRow,cw,chainCols,'TOTAL',d.totals);
  manualRecords.forEach((r,i)=>{
    const theatre=data.boxofficeTheaters.find(t=>t.id===r.theaterId);
    const show=theatre.shows.find(s=>s.id===r.showId);
    const localHour=Number(r.localDateTime.slice(11,13)),time=`${localHour%12||12}:${r.localDateTime.slice(14,16)} ${localHour<12?'AM':'PM'}`;
    const gross=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(r.manualFallback.grossCents/100);
    const label=show.format==='XD'?'XD, unlisted screenshot':show.manualUnlisted?`Screen ${r.showId.slice(-2)}, unlisted user report`:'Manual fallback';
    const date=r.localDateTime.slice(0,10)===data.showDate?'Dec 23':'Dec 24 (Dec 23 late night)';
    text(p,baseH+i*78+22,`${label}: ${theatre.name}, ${date}, ${time} | ${r.manualFallback.booked}/${r.manualFallback.total} seats | ${gross} gross`,25,muted);
    const note=show.format==='XD'?`User screenshot ${reportTime(r.manualFallback.reportedAt)}; C/D rows excluded; 61 gray seats x $20. No Fandango map; sales unconfirmed.`:show.manualUnlisted?`User reported ${reportTime(r.manualFallback.reportedAt)}; no Fandango show or seat map. Price uses theatre's $16.99 Dada base fare.`:`User reported ${reportTime(r.manualFallback.reportedAt)}; automated map unavailable.`;
    text(p,baseH+i*78+55,note,23,muted);
  });
  if(carried)text(p,baseH+manualHeight+28,`${carried} Cinemark Legacy shows use last verified Dec 18, 7:06 PM CT seat data; not a current seat check.`,23,muted);
  if(d.totals.soldOut)text(p,H-32,`${d.totals.soldOut} sold-out show(s): booked/gross estimates use prior verified sellable capacity and base prices, not confirmed sales.`,23,muted);
  out.push('</svg>');return out.join('');
}
function renderReport(data,file){
  const {Resvg}=require('@resvg/resvg-js');
  const fonts=path.join(__dirname,'assets/report-fonts');
  const renderer=new Resvg(reportSvg(data),{font:{loadSystemFonts:false,fontFiles:['BarlowCondensed-Bold.ttf','IBMPlexSans-Medium.ttf','IBMPlexSans-SemiBold.ttf','IBMPlexSans-Bold.ttf'].map(file=>path.join(fonts,file)),defaultFontFamily:'IBM Plex Sans'}});
  fs.writeFileSync(file,renderer.render().asPng());
  return boxofficeData(data);
}
if(require.main===module){const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));const d=renderReport(data,process.argv[3]);data.report={version:1,imageFile:require('./seat-dates.cjs').imageFile(data.showDate),snapshotAt:data.checkedAt};fs.writeFileSync(process.argv[2],JSON.stringify(data));console.log(JSON.stringify({report:process.argv[3],snapshotAt:d.checkedAt,totals:d.totals}));}
module.exports={boxofficeData,reportSvg,renderReport,checked,reportTime,showDateLine,roundGrossDollars};
