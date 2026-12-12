const STOP_AT = Date.parse('2026-12-24T14:00:00Z');
const {cadenceFor}=require('./cadence.cjs');

function plan({runs, runId, predecessor = '', eventName, historyOnly = false, now = Date.now()}) {
  const parent = /^\d+$/.test(predecessor) ? Number(predecessor) : 0;
  const other = runs.find(run => run.id < runId && run.id !== parent && run.status !== 'completed');
  return {
    scan: now < STOP_AT && (eventName !== 'schedule' || !other),
    relay: now < STOP_AT && !historyOnly && !other,
    existingRunId: other?.id,
    ...cadenceFor(now)
  };
}

async function handoff({github, context, core, now = Date.now()}) {
  if (now >= STOP_AT) {core.info('Monitored date is over; automatic handoff stopped.');return false;}
  const {data:workflow} = await github.rest.actions.getWorkflow({...context.repo, workflow_id:'dada-digest.yml'});
  if (workflow.state !== 'active') {core.info('Workflow is disabled; not restarting it.');return false;}
  const {data:repo} = await github.rest.repos.get(context.repo);
  await github.rest.actions.createWorkflowDispatch({...context.repo, workflow_id:'dada-digest.yml', ref:repo.default_branch, inputs:{predecessor_run_id:String(context.runId)}});
  core.info('Automatically dispatched the next scan with daytime 15-minute / overnight 30-minute Central cadence.');
  return true;
}

module.exports = {plan, handoff, cadenceFor};
