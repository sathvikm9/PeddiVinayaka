const {dateConfig}=require('./dates.cjs');
const {cadenceFor}=require('./cadence.cjs');

function plan({runs, runId, predecessor = '', eventName, historyOnly = false, now = Date.now(),businessDate}) {
  const config=dateConfig(businessDate);
  const parent = /^\d+$/.test(predecessor) ? Number(predecessor) : 0;
  const other = runs.find(run => run.id < runId && run.id !== parent && run.status !== 'completed');
  return {
    scan: now < config.stopAt && (eventName !== 'schedule' || !other),
    relay: now < config.stopAt && !historyOnly && !other,
    existingRunId: other?.id,
    ...cadenceFor(now,config.date)
  };
}

async function handoff({github, context, core, now = Date.now(),businessDate}) {
  const config=dateConfig(businessDate);
  if (now >= config.stopAt) {core.info('Monitored date is over; automatic handoff stopped.');return false;}
  const {data:workflow} = await github.rest.actions.getWorkflow({...context.repo, workflow_id:config.workflow});
  if (workflow.state !== 'active') {core.info('Workflow is disabled; not restarting it.');return false;}
  const {data:repo} = await github.rest.repos.get(context.repo);
  await github.rest.actions.createWorkflowDispatch({...context.repo, workflow_id:config.workflow, ref:repo.default_branch, inputs:{predecessor_run_id:String(context.runId)}});
  core.info(`Dispatched the next ${config.date} scan with ${config.intervalMinutes||'15/30'}-minute Central cadence.`);
  return true;
}

module.exports = {plan, handoff, cadenceFor};
