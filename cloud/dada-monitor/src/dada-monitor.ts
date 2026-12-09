import "dotenv/config";
import { readFile, writeFile, rename, mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nodemailer from "nodemailer";
import { digestCounts, digestText, listingsForDate, mergeListings, parseListings, showKeys, type DigestCounts, type TheaterListing } from "./dada-listings.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const statePath = path.join(root, "state/dada-national.json");
const recipient = process.env.DADA_EMAIL_TO ?? process.env.EMAIL_TO;
const base = "https://www.fandango.com";
const movie = "dada-2026-247784";
const showDate = "2026-12-23";
const objective = "US market sweep across all 50 states and DC; ZIP-based results may omit rural theaters or non-Fandango cinemas.";
type State = {
  checkedAt: string; seenTheaterIds: string[]; theaters: TheaterListing[];
  pendingTheaters?: TheaterListing[];
  marketCount: number; successfulMarkets: number; errors: string[];
  lastEmailAt?: string; requests: number;
  showDate?: string; knownTheaterIds?: string[]; knownShowKeys?: string[];
  counts?: DigestCounts; previousCheckedAt?: string;
  addedTheaterIds?: string[]; addedShowKeys?: string[];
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
  if (!recipient || recipient.includes(",") || recipient.includes(";")) throw new Error("Configure exactly one Dada email recipient");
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
    const markets: Array<[string,string]> = JSON.parse(await readFile(path.join(root,"dada-markets.json"),"utf8"));
    let previous: State | undefined;
    try { previous=JSON.parse(await readFile(statePath,"utf8")); } catch(e:any) {if(e.code!=="ENOENT")throw e;}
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
    // Use the actual local date: a 2 AM Dec 24 show can appear on Dec 23's business-day page.
    const theaters=listingsForDate(found,showDate);
    const previousTheaters=listingsForDate(previous?.theaters??[],showDate);
    const knownTheaters=previous?.showDate===showDate && previous.knownTheaterIds
      ? previous.knownTheaterIds : previousTheaters.map(t=>t.id);
    const knownShows=previous?.showDate===showDate && previous.knownShowKeys
      ? previous.knownShowKeys : showKeys(previousTheaters);
    const counts=digestCounts(theaters,knownTheaters,knownShows);
    const addedTheaterIds=theaters.filter(t=>!knownTheaters.includes(t.id)).map(t=>t.id);
    const addedShowKeys=showKeys(theaters).filter(key=>!knownShows.includes(key));
    const seen=new Set(previous?.seenTheaterIds??[]);
    const newlyFound=theaters.filter(t=>!seen.has(t.id));
    const pendingTheaters=mergeListings([...(previous?.pendingTheaters??[]),...newlyFound]);
    const state: State={checkedAt:new Date().toISOString(),seenTheaterIds:[...seen],theaters,pendingTheaters,marketCount:markets.length,successfulMarkets,errors,lastEmailAt:previous?.lastEmailAt,requests,
      showDate, counts, addedTheaterIds, addedShowKeys, previousCheckedAt:previous?.checkedAt,
      knownTheaterIds:[...new Set([...knownTheaters,...theaters.map(t=>t.id)])],
      knownShowKeys:[...new Set([...knownShows,...showKeys(theaters)])]};
    const isBaseline=process.argv.includes("--baseline");
    if (!successfulMarkets) {await save({...state,seenTheaterIds:[...seen]});throw new Error("No markets successfully checked; no empty-result email sent");}
    // Save pending mail before SMTP, so failures retry without losing theater discoveries.
    await save(state);
    if (isBaseline || process.argv.includes("--notify")) {
      const emailTheaters=theaters;
      {
        const smtp=nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT??587),secure:process.env.SMTP_SECURE==="true",auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS},connectionTimeout:20000,socketTimeout:30000});
        try {
          const info=await smtp.sendMail({from:process.env.EMAIL_FROM,to:recipient,
            subject:`Dada | Dec 23 | ${counts.totalTheaters} theatres, ${counts.totalShows} shows | +${counts.addedTheaters} theatres, +${counts.addedShows} shows`,
            text:digestText(theaters,counts,state.checkedAt,previous?.checkedAt)+
              (errors.length?`\n\nPartial scan: ${successfulMarkets}/${markets.length} markets checked. Totals may be incomplete.`:"")});
          if(!info.accepted?.length)throw new Error("SMTP did not accept recipient");
          for(const t of emailTheaters) seen.add(t.id);
          state.seenTheaterIds=[...seen];state.pendingTheaters=pendingTheaters.filter(t=>!seen.has(t.id));state.lastEmailAt=new Date().toISOString();
          await save(state);console.log(`[email] accepted for ${recipient}; theaters=${emailTheaters.length}`);
        } finally {smtp.close();}
      }
    }
    const report=digestText(theaters,counts,state.checkedAt,previous?.checkedAt);
    await writeFile(path.join(root,"state/dada-current.txt"),report+"\n");
    await writeFile(path.join(root,"state/dada-theaters.txt"),[
      `Dada (2026) | Dec 23, 2026: ${theaters.length} theaters, ${counts.totalShows} shows`,
      `Checked: ${state.checkedAt}`,
      `Coverage: ${successfulMarkets}/${markets.length} ZIP-code markets. ${objective}`,"",
      ...theaters.map((t,i)=>`${i+1}. ${t.name.trim()} | ${t.city}, ${t.state}`)
    ].join("\n")+"\n");
    console.log(JSON.stringify({...counts,successfulMarkets,marketCount:markets.length,requests,errors}));
  } finally {await handle.close();await unlink(lock);}
}

void main().catch(e=>{console.error(e instanceof Error?e.message:String(e));process.exitCode=1;});
