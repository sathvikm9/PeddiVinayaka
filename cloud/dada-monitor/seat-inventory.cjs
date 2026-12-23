const {configuredUnlistedShow}=require('./manual-unlisted.cjs');
function snapshotTheaters(inventory,records){
  if(!Array.isArray(inventory?.theaters)||!Array.isArray(records))throw Error('Snapshot inventory missing');
  const expected=new Map(records.map(r=>[`${r.theaterId}:${r.showId}`,r])),used=new Set(),ids=new Set();
  const theaters=inventory.theaters.map(t=>{
    if(typeof t.id!=='string'||ids.has(t.id)||typeof t.name!=='string'||!t.name.trim()||t.name.length>200||typeof t.city!=='string'||t.city.length>150||!/^[A-Z]{2}$/.test(t.state)||!Array.isArray(t.shows))throw Error('Invalid snapshot theatre');
    ids.add(t.id);
    const shows=t.shows.map(s=>{
      const key=`${t.id}:${s.id}`,r=expected.get(key);if(!r||used.has(key)||r.localDateTime!==s.localDateTime)throw Error('Snapshot does not match checked shows');used.add(key);
      let bookingUrl;
      try{const u=new URL(s.bookingUrl);if(u.protocol==='https:'&&u.hostname==='tickets.fandango.com'&&!u.username&&!u.password&&u.searchParams.get('mid')==='247784'&&u.searchParams.get('tid')?.toLowerCase()===t.id.toLowerCase()&&u.searchParams.get('showtimehashcode')===r.hash)bookingUrl=u.href;}catch{}
      const manualConfig=configuredUnlistedShow(t.id,s),manualUnlisted=Boolean(manualConfig);
      if(s.manualUnlisted!==undefined&&(!manualUnlisted||s.bookingUrl!==undefined||r.hash!==null||!r.manualFallback)||s.format!==undefined&&(!manualUnlisted||s.format!==manualConfig.format))throw Error('Invalid unlisted manual show');
      return {id:s.id,localDateTime:s.localDateTime,...(bookingUrl?{bookingUrl}:{}),...(manualUnlisted?{manualUnlisted:true}:{}),...(manualConfig?.format?{format:manualConfig.format}:{}),...(['soldout','disabled'].includes(s.bookingStatus)?{bookingStatus:s.bookingStatus}:{}),...(s.historicalAsOf?{historicalAsOf:s.historicalAsOf}:{})};
    });
    return {id:t.id,name:t.name,city:t.city,state:t.state,...(typeof t.chainCode==='string'?{chainCode:t.chainCode.slice(0,32)}:{}),...(t.historicalAsOf?{historicalAsOf:t.historicalAsOf}:{}),shows};
  });
  if(used.size!==expected.size)throw Error('Some checked shows have no snapshot theatre');
  return theaters;
}
async function attachSavedInventory({github,context,data}){
  if(data.boxofficeTheaters){data.boxofficeTheaters=snapshotTheaters({theaters:data.boxofficeTheaters},data.records);return data;}
  const until=new Date(Date.parse(data.sourceCheckedAt)+5*60000).toISOString();
  const path=require('./seat-dates.cjs').inventoryFile(data.showDate);
  const commits=await github.rest.repos.listCommits({...context.repo,sha:'dada-live-data',path,until,per_page:10});
  for(const commit of commits.data){
    const result=await github.rest.repos.getContent({...context.repo,path,ref:commit.sha});
    const inventory=JSON.parse(Buffer.from(result.data.content,'base64').toString());
    if(inventory.checkedAt===data.sourceCheckedAt){data.boxofficeTheaters=snapshotTheaters(inventory,data.records);return data;}
  }
  throw Error('Original checked inventory could not be recovered; refusing to mix current listings into an older boxoffice report');
}
module.exports={snapshotTheaters,attachSavedInventory};
