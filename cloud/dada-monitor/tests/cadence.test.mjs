import test from 'node:test';
import assert from 'node:assert/strict';
import cadence from '../cadence.cjs';

test('Central daytime is 08:00 inclusive through 23:00 exclusive on every weekday',()=>{
  for(const [date,interval,next] of [
    ['2026-12-11T13:59:30Z',30,'2026-12-11T14:00:00.000Z'],
    ['2026-12-11T14:00:00Z',15,'2026-12-11T14:15:00.000Z'],
    ['2026-12-12T04:59:30Z',15,'2026-12-12T05:00:00.000Z'],
    ['2026-12-12T05:00:00Z',30,'2026-12-12T05:30:00.000Z'],
    ['2026-12-12T06:01:00Z',30,'2026-12-12T06:30:00.000Z'],
    ['2026-12-12T14:00:00Z',15,'2026-12-12T14:15:00.000Z']
  ]){const result=cadence.cadenceFor(date);assert.equal(result.intervalMinutes,interval,date);assert.equal(result.nextScanAt,next,date);}
});
test('partial waits align to quarter/half hours and do not skip cadence boundaries',()=>{
  for(const [date,delay,next] of [
    ['2026-12-11T13:50:00Z',10,'2026-12-11T14:00:00.000Z'],
    ['2026-12-11T20:52:21.120Z',8,'2026-12-11T21:00:00.000Z'],
    ['2026-12-12T04:55:00Z',5,'2026-12-12T05:00:00.000Z'],
    ['2026-12-12T05:01:00Z',29,'2026-12-12T05:30:00.000Z']
  ]){const result=cadence.cadenceFor(date);assert.equal(result.delayMinutes,delay);assert.equal(result.timerEnvironment,`dada-timer-${delay}m`);assert.equal(result.nextScanAt,next);}
});
test('timezone conversion follows Central daylight time rather than hardcoded UTC hours',()=>{
  assert.equal(cadence.cadenceFor('2026-07-11T12:59:00Z').intervalMinutes,30);
  assert.equal(cadence.cadenceFor('2026-07-11T13:00:00Z').intervalMinutes,15);
  assert.equal(cadence.cadenceFor('2026-07-12T04:00:00Z').intervalMinutes,30);
});
test('all possible timer environments are bounded integers and invalid timestamps fail',()=>{
  for(let minute=0;minute<1440;minute++){
    const time=Date.parse('2026-12-11T06:00:30Z')+minute*60000,result=cadence.cadenceFor(time);
    assert.ok(result.delayMinutes>=1&&result.delayMinutes<=30);assert.ok(Number.isInteger(result.delayMinutes));
    assert.ok(Date.parse(result.nextScanAt)>time);assert.equal(new Date(result.nextScanAt).getUTCSeconds(),0);
  }
  assert.throws(()=>cadence.cadenceFor('invalid'),/Invalid scheduler timestamp/);
});
