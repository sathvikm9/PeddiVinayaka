const cutoffFor=date=>date==='2026-12-23'?'2026-12-23T19:00:00Z':
  /^2026-12-2[4-7]$/.test(date)?`${date}T13:00:00Z`:null;

const isAfterCutoff=(date,checkedAt)=>{
  const cutoff=cutoffFor(date);
  return cutoff!==null&&Date.parse(checkedAt)>=Date.parse(cutoff);
};

module.exports={cutoffFor,isAfterCutoff};
