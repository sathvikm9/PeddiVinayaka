const DATES=['2026-12-23','2026-12-24','2026-12-25','2026-12-26','2026-12-27'];

function dateConfig(date=process.env.DADA_SHOW_DATE||DATES[0]) {
  if(!DATES.includes(date))throw new Error(`Unsupported Dada date: ${date}`);
  const original=date===DATES[0],day=Number(date.slice(-2));
  return {
    date,intervalMinutes:original?null:day===24?60:120,
    stateFile:original?'dada-national.json':`dada-${date}.json`,
    artifact:original?'dada-monitor-state':`dada-monitor-state-${date}`,
    feedFile:original?'dada.json':`dada-${date}.json`,
    workflow:original?'dada-digest.yml':`dada-dec${day}.yml`,
    stopAt:Date.parse(`2026-12-${day+1}T14:00:00Z`)
  };
}

module.exports={DATES,dateConfig};
