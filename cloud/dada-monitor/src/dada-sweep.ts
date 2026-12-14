import type {TheaterListing} from './dada-listings.js';

export function transientFailure(error:unknown):boolean{
  const text=error instanceof Error?error.message:String(error);
  return /HTTP (?:408|500|502|503|504)\b|unable to retrieve movie showtimes|fetch failed|timed out|timeout|network|terminated/i.test(text);
}

export async function sweepMarkets(markets:Array<[string,string]>,scan:(zip:string)=>Promise<TheaterListing[]>,blocked:()=>boolean,log:(text:string)=>void,pause:(ms:number)=>Promise<void>=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  const found:TheaterListing[]=[],failures=new Map<string,{name:string;error:unknown}>();
  let successfulMarkets=0,stopped=false;
  async function attempt(name:string,zip:string,retry=false){
    try{
      const theaters=await scan(zip);found.push(...theaters);successfulMarkets++;failures.delete(zip);
      log(`[market${retry?' retry':''}] ${name}: ${theaters.length} theater/date records`);
    }catch(error){failures.set(zip,{name,error});log(`${name}: ${error instanceof Error?error.message:String(error)}`);}
  }
  for(const [name,zip] of markets){if(blocked()){stopped=true;break;}await attempt(name,zip);}
  // One delayed pass for transient service failures, never for access restrictions.
  const retry=[...failures].filter(([,f])=>transientFailure(f.error));
  if(retry.length&&!blocked()){
    await pause(2000);
    for(const [zip,{name}] of retry){if(blocked()){stopped=true;break;}await attempt(name,zip,true);}
  }
  const errors=[...failures.values()].map(f=>`${f.name}: ${f.error instanceof Error?f.error.message:String(f.error)}`);
  if(stopped||blocked())errors.push('Remaining markets not scanned after source blocked access');
  return {found,successfulMarkets,errors};
}
