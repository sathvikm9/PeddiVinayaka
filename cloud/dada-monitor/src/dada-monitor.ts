import "dotenv/config";
import { readFile, writeFile, rename, mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from 'node:module';
import { digestCounts, digestText, listingsForDate, mergeListings, parseListings, showKeys, stabilizeShowIds, type DigestCounts, type TheaterListing } from "./dada-listings.js";
import {advanceDiscoveries, advanceShowDiscoveries, type ShowDiscovery, type TheaterDiscovery} from './dada-discoveries.js';
import {planMarkets,rememberMarketZips} from './dada-coverage.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const {dateConfig}=createRequire(import.meta.url)('../dates.cjs');
const config=dateConfig();
const statePath = path.join(root, 'state',config.stateFile);
const base = "https://www.fandango.com";
const movie = "dada-2026-247784";
const showDate: string = config.date;
const objective = "US market sweep across all 50 states and DC; ZIP-based results may omit rural theaters or non-Fandango cinemas.";
type State = {
  checkedAt: string; seenTheaterIds: string[]; theaters: TheaterListing[];
  pendingTheaters?: TheaterListing[];
  marketCount: number; successfulMarkets: number; errors: string[];
  lastEmailAt?: string; requests: number;
  showDate?: string; knownTheaterIds?: string[]; knownShowKeys?: string[];
  counts?: DigestCounts; previousCheckedAt?: string;
  addedTheaterIds?: string[]; addedShowKeys?: string[];
  showIdAliases?: Record<string,string>;
  theaterDiscoveries?: TheaterDiscovery[];
  showDiscoveries?: ShowDiscovery[];
  knownMarketZips?: string[];
};
let blocked = false;
let requests = 0;

async function json(url: URL): Promise<any> {
  if (blocked) throw new Error("Scan halted after access restriction; retry next scheduled scan");
  requests++;
  const r = await fetch(url, {
    headers: {"X-Requested-With":"XMLHttpRequest", Referer:`${base}/${movie}/movie-overview`},
    signal: AbortSignal.timeout(25_000)
  });
  if (r.status === 403 || r.status === 429) {
    blocked = true;
    throw new Error(`HTTP ${r.status}; scan stopped to respect access restriction`);
  }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const body = await r.json();
  if (body.error) throw new Error(`Source error: ${String(body.error)}`);
  return body;
}

async function scanMarket(zip: string, dates: string[]): Promise<TheaterListing[]> {
  const listings: TheaterListing[] = [];
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid calendar date");
    for (let page=1; page<=100; page++) {
      const url = new URL(`/napi/theaterShowtimeGroupings/247784/${date}`,base);
      url.search = new URLSearchParams({isdesktop:"true",zip,isDesktopMOP:"true",partnerRestrictedTicketing:"", ...(page>1?{page:String(page)}:{})}).toString();
      const response = await json(url);
      listings.push(...parseListings(response));
      const total = response.theaterShowtimes?.paginated?.totalPages ?? 1;
      if (total>100) throw new Error("Source pagination exceeded 100 pages");
      if (page>=total) break;
    }
  }
  return listings;
}

async function save(state: State): Promise<void> {
  await writeFile(`${statePath}.tmp`,JSON.stringify(state,null,2)+"\n");
  await rename(`${statePath}.tmp`,statePath);
}

async function main(): Promise<void> {
  await mkdir(path.dirname(statePath),{recursive:true});
  const lock = `${statePath}.lock`;
  let handle;
  try { handle=await open(lock,"wx"); }
  catch (e: any) {
    if(e.code!=="EEXIST") throw e;
    const owner=Number(await readFile(lock,"utf8"));
    if(!Number.isInteger(owner)||owner<=0) throw new Error("Invalid scan lock; inspect before removing");
    try {process.kill(owner,0);console.log("Another Dada scan is running; skipped overlapping run");return;}
    catch(ownerError:any) {if(ownerError.code!=="ESRCH")throw ownerError;}
    await unlink(lock);
    handle=await open(lock,"wx");
  }
  await handle.writeFile(String(process.pid));
  try {
    const configuredMarkets: Array<[string,string]> = JSON.parse(await readFile(path.join(root,"dada-markets.json"),"utf8"));
    let previous: State | undefined;
    try { previous=JSON.parse(await readFile(statePath,"utf8")); } catch(e:any) {if(e.code!=="ENOENT")throw e;}
    const markets=planMarkets(configuredMarkets,previous);
    if (process.argv.includes("--baseline") && previous) throw new Error("Baseline already exists; refusing to reset notification history");
    const found: TheaterListing[]=[];
    const errors: string[]=[];
    let successfulMarkets=0;
    // A single request stream limits load and respects a restriction immediately.
    for (const [name,zip] of markets) {
      if (blocked) {errors.push(`Remaining markets not scanned after source blocked access`); break;}
      try {
        const theaters=await scanMarket(zip,[showDate]);
        found.push(...theaters); successfulMarkets++;
        console.log(`[market] ${name}: ${theaters.length} theater/date records`);
      } catch(e) { errors.push(`${name}: ${e instanceof Error?e.message:String(e)}`); console.error(errors.at(-1)); }
    }
    if (errors.length || successfulMarkets !== markets.length) {
      throw new Error(`Incomplete scan (${successfulMarkets}/${markets.length} markets); retaining the previous verified snapshot. ${errors.join('; ')}`);
    }
    // Include next-day shows before 4 AM, retaining actual theatre-local timestamps.
    const migrationAliases: Record<string,string> = JSON.parse(await readFile(path.join(root,'show-id-aliases.json'),'utf8'));
    const historical=stabilizeShowIds(previous?.theaters??[],{...migrationAliases,...previous?.showIdAliases});
    const stabilized=stabilizeShowIds(found,historical.aliases);
    const theaters=listingsForDate(stabilized.theaters,showDate);
    const previousTheaters=listingsForDate(previous?.theaters??[],showDate);
    const knownTheaters=previous?.showDate===showDate && previous.knownTheaterIds
      ? previous.knownTheaterIds : previousTheaters.map(t=>t.id);
    const knownShows=previous?.showDate===showDate && previous.knownShowKeys
      ? previous.knownShowKeys : showKeys(previousTheaters);
    const counts=digestCounts(theaters,knownTheaters,knownShows);
    const addedTheaterIds=theaters.filter(t=>!knownTheaters.includes(t.id)).map(t=>t.id);
    const addedShowKeys=showKeys(theaters).filter(key=>!knownShows.includes(key));
    const checkedAt=new Date().toISOString();
    const theaterDiscoveries=advanceDiscoveries(theaters,previous?.theaterDiscoveries??[],knownTheaters,checkedAt,
      previous?.theaterDiscoveries===undefined ? previous?.addedTheaterIds??[] : [],previous?.checkedAt??checkedAt,previous?.theaters??[]);
    const showDiscoveries=advanceShowDiscoveries(theaters,previous,knownTheaters,knownShows,checkedAt);
    const seen=new Set(previous?.seenTheaterIds??[]);
    const newlyFound=theaters.filter(t=>!seen.has(t.id));
    const pendingTheaters=mergeListings([...(previous?.pendingTheaters??[]),...newlyFound]);
    const state: State={checkedAt,seenTheaterIds:[...seen],theaters,pendingTheaters,marketCount:markets.length,successfulMarkets,errors,lastEmailAt:previous?.lastEmailAt,requests,theaterDiscoveries,showDiscoveries,
      showDate, counts, addedTheaterIds, addedShowKeys, previousCheckedAt:previous?.checkedAt,showIdAliases:stabilized.aliases,
      knownTheaterIds:[...new Set([...knownTheaters,...theaters.map(t=>t.id)])],
      knownShowKeys:[...new Set([...knownShows,...showKeys(theaters)])],
      knownMarketZips:rememberMarketZips([...(previous?.theaters??[]),...theaters],previous?.knownMarketZips)};
    if (!successfulMarkets) {await save(state);throw new Error("No markets successfully checked; retaining last good website data");}
    for(const theater of theaters)seen.add(theater.id);
    state.seenTheaterIds=[...seen];state.pendingTheaters=[];
    await save(state);
    console.log('[website-only] Email sending is disabled');
    const report=digestText(theaters,counts,state.checkedAt,previous?.checkedAt);
    await writeFile(path.join(root,`state/dada-current-${showDate}.txt`),report+"\n");
    await writeFile(path.join(root,`state/dada-theaters-${showDate}.txt`),[
      `Dada (2026) | ${showDate}: ${theaters.length} theaters, ${counts.totalShows} shows`,
      `Checked: ${state.checkedAt}`,
      `Coverage: ${successfulMarkets}/${markets.length} ZIP-code markets. ${objective}`,"",
      ...theaters.map((t,i)=>`${i+1}. ${t.name.trim()} | ${t.city}, ${t.state}`)
    ].join("\n")+"\n");
    console.log(JSON.stringify({...counts,successfulMarkets,marketCount:markets.length,requests,errors}));
  } finally {await handle.close();await unlink(lock);}
}

void main().catch(e=>{console.error(e instanceof Error?e.message:String(e));process.exitCode=1;});
