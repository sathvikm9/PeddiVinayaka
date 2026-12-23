const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {dateConfig}=require('./dates.cjs');

function validDiscoveryTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return false;
  return new Date(`${value.slice(0,10)}T00:00:00Z`).toISOString().slice(0,10) === value.slice(0,10);
}

function validateState(text,businessDate) {
  const config=dateConfig(businessDate);
  const state = JSON.parse(text);
  if (state.showDate !== config.date || !Array.isArray(state.knownTheaterIds) ||
      !Array.isArray(state.knownShowKeys) || !Array.isArray(state.theaters) ||
      !Number.isFinite(Date.parse(state.checkedAt))) {
    throw new Error('Missing or incompatible Dada history; refusing to reset counts');
  }
  if (state.showDiscoveries !== undefined && (!Array.isArray(state.showDiscoveries) || state.showDiscoveries.some(entry=>
    !entry?.theaterId || !entry.show?.id || !validDiscoveryTimestamp(entry.firstSeenAt) || !validDiscoveryTimestamp(entry.lastSeenAt) ||
    Date.parse(entry.firstSeenAt)>Date.parse(entry.lastSeenAt)))) {
    throw new Error('Invalid show discovery history; refusing to reset the unread ledger');
  }
  if(state.knownMarketZips!==undefined&&(!Array.isArray(state.knownMarketZips)||state.knownMarketZips.some(zip=>typeof zip!=='string'||!/^\d{5}$/.test(zip))))throw new Error('Invalid remembered theatre ZIP history');
  return state;
}

function readArtifactState(zip,stateFile,dir) {
  const output=path.join(dir,'restored-state.json');
  const fd=fs.openSync(output,'w');
  try {
    execFileSync('unzip',['-p',zip,stateFile],{stdio:['ignore',fd,'pipe']});
  } finally {
    fs.closeSync(fd);
  }
  return fs.readFileSync(output,'utf8');
}

async function restore({github, context, core,businessDate}) {
  const config=dateConfig(businessDate);
  const {owner, repo} = context.repo;
  const artifacts = await github.paginate(github.rest.actions.listArtifactsForRepo, {
    owner, repo, name: config.artifact, per_page: 100
  });
  const latest = artifacts.filter(a => !a.expired).sort((a,b) =>
    b.created_at.localeCompare(a.created_at) || b.id-a.id)[0];
  let text;
  if (latest) {
    const response = await github.rest.actions.downloadArtifact({owner,repo,artifact_id:latest.id,archive_format:'zip'});
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'dada-state-'));
    try {
      const zip = path.join(dir,'state.zip');
      fs.writeFileSync(zip,Buffer.from(response.data));
      text = readArtifactState(zip,config.stateFile,dir);
    } finally {fs.rmSync(dir,{recursive:true,force:true});}
    core.info(`Restored state from artifact ${latest.id}`);
  } else {
    const runs = await github.rest.actions.listWorkflowRuns({owner,repo,workflow_id:config.workflow,status:'success',per_page:1});
    if(runs.data.total_count > 0) throw new Error('Previous cloud history is missing; restore it before resuming');
    if(config.date!=='2026-12-23') {
      // A published feed is also evidence of history; never silently re-baseline it.
      try {
        await github.rest.repos.getContent({owner,repo,path:config.feedFile,ref:'dada-live-data'});
        throw new Error('Published history exists but its state artifact is missing; restore it before resuming');
      } catch(error) {if(error.status!==404)throw error;}
      core.info(`First scan for ${config.date}; starting its independent history`);
      return;
    }
    text = process.env.DADA_INITIAL_STATE;
    if(!text) throw new Error('Initial Dada baseline secret is missing');
    core.info('Restored the existing local baseline for the first cloud run');
  }
  validateState(text,config.date);
  fs.mkdirSync('cloud/dada-monitor/state',{recursive:true});
  fs.writeFileSync(`cloud/dada-monitor/state/${config.stateFile}`,text);
}

async function cleanup({github,context,core,businessDate}) {
  const config=dateConfig(businessDate);
  const {owner,repo}=context.repo;
  const artifacts=await github.paginate(github.rest.actions.listArtifactsForRepo,{owner,repo,name:config.artifact,per_page:100});
  const sorted=artifacts.filter(a=>!a.expired).sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id-a.id);
  for(const artifact of sorted.slice(2)) {
    await github.rest.actions.deleteArtifact({owner,repo,artifact_id:artifact.id});
    core.info(`Removed older state artifact ${artifact.id}`);
  }
}

module.exports={restore,cleanup,validateState,readArtifactState};
