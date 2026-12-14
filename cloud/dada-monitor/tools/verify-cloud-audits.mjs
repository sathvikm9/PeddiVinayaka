import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
const repo='sathvikm9/PeddiVinayaka';
const gh=args=>execFileSync('gh',args,{encoding:'utf8',maxBuffer:5e6}).trim();
async function wait(id){
  for(let n=0;n<240;n++){
    const run=JSON.parse(gh(['run','view',id,'--repo',repo,'--json','jobs']));
    const job=run.jobs.find(j=>j.name==='digest');
    if(job?.status==='completed')return job.conclusion==='success';
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
  throw new Error(`Timed out checking audit ${id}`);
}
function start(day){const out=gh(['workflow','run',day==='23'?'dada-digest.yml':`dada-dec${day}.yml`,'--repo',repo,'--ref','PeddiVinayaka']);const id=out.match(/runs\/(\d+)/)?.[1];if(!id)throw new Error(out);console.log(`FULL AUDIT Dec ${day}: ${id}`);return id;}
for(const arg of process.argv.slice(2)){
  const [day,existing]=arg.split(':');
  if(!['23','24','25','26','27'].includes(day))throw new Error('Invalid audit date');
  let id=existing||start(day);
  if(!await wait(id)){
    const log=gh(['run','view',id,'--repo',repo,'--log-failed']);
    if(/HTTP (403|429)/.test(log))throw new Error(`Source access restriction in ${id}; audit stopped without retry`);
    console.log(`Retrying failed sweep ${id} once using transient-error recovery`);
    id=start(day);if(!await wait(id))throw new Error(`Audit ${id} failed; last verified feed retained`);
  }
  const file=day==='23'?'dada.json':`dada-2026-12-${day}.json`;
  const data=JSON.parse(gh(['api',`repos/${repo}/contents/${file}?ref=dada-live-data`,'-H','Accept: application/vnd.github.raw+json']));
  const plan=JSON.parse(readFileSync(new URL('../coverage-plan.json',import.meta.url),'utf8'));
  if(!data.coverage.complete||data.coverage.method!=='geographic-zip-sweep'||data.coverage.total<plan.marketCount)throw new Error('Full audit was not published');
  console.log(JSON.stringify({date:data.showDate,checkedAt:data.checkedAt,counts:data.counts,coverage:data.coverage}));
}
