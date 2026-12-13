const TIME_ZONE='America/Chicago';
const {dateConfig}=require('./dates.cjs');
const clock=new Intl.DateTimeFormat('en-US',{timeZone:TIME_ZONE,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});

function cadenceFor(value=Date.now(),businessDate) {
  const date=new Date(value),time=date.getTime();
  if(!Number.isFinite(time))throw new Error('Invalid scheduler timestamp');
  const parts=Object.fromEntries(clock.formatToParts(date).map(part=>[part.type,part.value]));
  const hour=Number(parts.hour),minute=Number(parts.minute),second=Number(parts.second);
  const intervalMinutes=dateConfig(businessDate).intervalMinutes||(hour>=8&&hour<23?15:30);
  const remaining=intervalMinutes*60000-((hour*60+minute)%intervalMinutes)*60000-second*1000-date.getUTCMilliseconds();
  const delayMinutes=Math.max(1,Math.ceil(remaining/60000));
  return {timeZone:TIME_ZONE,intervalMinutes,nextScanAt:new Date(time+remaining).toISOString(),delayMinutes,timerEnvironment:`dada-timer-${delayMinutes}m`};
}

module.exports={TIME_ZONE,cadenceFor};
