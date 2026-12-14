import type {TheaterListing} from './dada-listings.js';

export function planMarkets(configured:Array<[string,string]>,previous?:{knownMarketZips?:string[];theaters?:TheaterListing[]},aliases:Record<string,string>={}):Array<[string,string]>{
  const markets=new Map(configured.map(([name,zip]):[string,[string,string]]=>[aliases[zip]??zip,[name,aliases[zip]??zip]]));
  const remembered=[...(previous?.knownMarketZips??[]),...(previous?.theaters??[]).map(t=>t.zip||/\b(\d{5})(?:-\d{4})?$/.exec(t.address)?.[1]||'')];
  for(const original of remembered){const zip=aliases[original]??original;if(/^\d{5}$/.test(zip)&&!markets.has(zip))markets.set(zip,[`Previously discovered theatre ZIP ${original}`,zip]);}
  return [...markets.values()];
}

export function rememberMarketZips(theaters:TheaterListing[],previous:string[]=[]):string[]{
  return [...new Set([...previous,...theaters.map(t=>t.zip||/\b(\d{5})(?:-\d{4})?$/.exec(t.address)?.[1]||'')].filter(zip=>/^\d{5}$/.test(zip)))].sort();
}
