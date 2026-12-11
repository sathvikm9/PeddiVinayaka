const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

function validDiscoveryTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return false;
  return new Date(`${value.slice(0,10)}T00:00:00Z`).toISOString().slice(0,10) === value.slice(0,10);
}

function validateState(text) {
  const state = JSON.parse(text);
  if (state.showDate !== '2026-12-23' || !Array.isArray(state.knownTheaterIds) ||
      !Array.isArray(state.knownShowKeys) || !Array.isArray(state.theaters) ||
      !Number.isFinite(Date.parse(state.checkedAt))) {
    throw new Error('Missing or incompatible Dada history; refusing to reset counts');
  }
  if (state.showDiscoveries !== undefined && (!Array.isArray(state.showDiscoveries) || state.showDiscoveries.some(entry=>
    !entry?.theaterId || !entry.show?.id || !validDiscoveryTimestamp(entry.firstSeenAt) || !validDiscoveryTimestamp(entry.lastSeenAt) ||
    Date.parse(entry.firstSeenAt)>Date.parse(entry.lastSeenAt)))) {
    throw new Error('Invalid show discovery history; refusing to reset the unread ledger');
  }
  return state;
}

async function restore({github, context, core}) {
  const {owner, repo} = context.repo;
  const artifacts = await github.paginate(github.rest.actions.listArtifactsForRepo, {
    owner, repo, name: 'dada-monitor-state', per_page: 100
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
      text = execFileSync('unzip',['-p',zip,'dada-national.json'],{encoding:'utf8'});
    } finally {fs.rmSync(dir,{recursive:true,force:true});}
    core.info(`Restored state from artifact ${latest.id}`);
  } else {
    const runs = await github.rest.actions.listWorkflowRuns({owner,repo,workflow_id:'dada-digest.yml',status:'success',per_page:1});
    if(runs.data.total_count > 0) throw new Error('Previous cloud history is missing; restore it before resuming');
    text = process.env.DADA_INITIAL_STATE;
    if(!text) throw new Error('Initial Dada baseline secret is missing');
    core.info('Restored the existing local baseline for the first cloud run');
  }
  validateState(text);
  fs.mkdirSync('cloud/dada-monitor/state',{recursive:true});
  fs.writeFileSync('cloud/dada-monitor/state/dada-national.json',text);
}

async function cleanup({github,context,core}) {
  const {owner,repo}=context.repo;
  const artifacts=await github.paginate(github.rest.actions.listArtifactsForRepo,{owner,repo,name:'dada-monitor-state',per_page:100});
  const sorted=artifacts.filter(a=>!a.expired).sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id-a.id);
  for(const artifact of sorted.slice(2)) {
    await github.rest.actions.deleteArtifact({owner,repo,artifact_id:artifact.id});
    core.info(`Removed older state artifact ${artifact.id}`);
  }
}

module.exports={restore,cleanup,validateState};
