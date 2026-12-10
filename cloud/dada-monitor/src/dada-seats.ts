import type {Booking, SeatData, TheaterListing} from './dada-listings.js';

export interface SeatCounts {total: number; available: number; unavailable: number}
export interface SeatReader {
  read: (show: Booking, theaterId: string) => Promise<SeatCounts | undefined>;
  close: () => Promise<void>;
}

export function validCounts(total: unknown, available: unknown): SeatCounts | undefined {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(available) ||
      (total as number) <= 0 || (available as number) < 0 || (available as number) > (total as number)) return;
  return {total: total as number, available: available as number, unavailable: (total as number)-(available as number)};
}

export function parseSeatSummary(text: string): SeatCounts | undefined {
  const matches = [...text.matchAll(/\bThere (?:are|is)\s+([\d,]+)\s+out of\s+([\d,]+)\s+seats? available\b/gi)];
  const values = matches.map(match => validCounts(Number(match[2].replaceAll(',','')),Number(match[1].replaceAll(',',''))));
  if (!values.length || values.some(value => !value)) return;
  const unique = new Map(values.map(value => [JSON.stringify(value),value]));
  return unique.size === 1 ? values[0] : undefined;
}

export function isShowUrl(raw: string, theaterId: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname === 'tickets.fandango.com' && !url.username && !url.password &&
      (url.pathname.startsWith('/transaction/ticketing/') || url.pathname === '/mobileexpress/seatselection') &&
      url.searchParams.get('mid') === '247784' && url.searchParams.get('tid')?.toLowerCase() === theaterId.toLowerCase() &&
      url.searchParams.get('sdate')?.startsWith('2026-12-23') === true;
  } catch {return false;}
}

export async function browserSeatReader(): Promise<SeatReader> {
  const {chromium} = await import('playwright-core');
  const browser = await chromium.launch({headless:true, ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH} : {})});
  let restricted = false;
  return {
    async read(show, theaterId) {
      if (restricted || !isShowUrl(show.url,theaterId)) return;
      // Each show gets an isolated guest session. Never select or hold a seat.
      const context = await browser.newContext();
      const page = await context.newPage();
      let apiCounts: SeatCounts | undefined;
      page.on('response',async response => {
        const url = new URL(response.url());
        if (url.hostname !== 'tickets.fandango.com') return;
        if (response.status() === 403 || response.status() === 429) {restricted = true;return;}
        if (response.status() !== 200 || !/\/showtimes\/v2\/[^/]+\/seat-map$/.test(url.pathname)) return;
        try {
          const body = await response.json();
          apiCounts = validCounts(body.totalSeatCount,body.availableSeatCount);
        } catch {}
      });
      try {
        await page.route('**/*',route => ['image','font','media'].includes(route.request().resourceType()) ? route.abort() : route.continue());
        await page.goto(show.url,{waitUntil:'domcontentloaded',timeout:15000});
        if (!isShowUrl(page.url(),theaterId) || restricted) return;
        await page.waitForFunction(() => /There (?:are|is)\s+[\d,]+\s+out of\s+[\d,]+\s+seats? available\b/i.test(document.body.innerText) || /not found\. Please try again\./i.test(document.body.innerText),undefined,{timeout:10000}).catch(() => {});
        if (restricted) return;
        const summary = parseSeatSummary(await page.locator('body').innerText({timeout:3000}));
        if (summary && apiCounts && JSON.stringify(summary) !== JSON.stringify(apiCounts)) return;
        return summary ?? apiCounts;
      } finally {await context.close();}
    },
    close: () => browser.close()
  };
}

export async function enrichSeatCounts(theaters: TheaterListing[], reader: SeatReader, options: {concurrency?: number; budgetMs?: number; now?: () => number} = {}) {
  const now = options.now ?? Date.now;
  const deadline = now()+(options.budgetMs ?? 8*60000);
  const listings = theaters.map(theater => ({...theater,bookings:theater.bookings.map(show => {
    const {seats: _previous, ...booking} = show;
    return {...booking,seats:{status:'unavailable',checkedAt:new Date(now()).toISOString()} as SeatData};
  })}));
  const jobs = listings.flatMap(theater => theater.bookings.map(show => ({show,theaterId:theater.id})));
  let cursor = 0, attempted = 0, verified = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const {show,theaterId} = jobs[cursor++];
      if (now() >= deadline || !isShowUrl(show.url,theaterId)) continue;
      attempted++;
      try {
        const counts = await reader.read(show,theaterId);
        const valid = counts && validCounts(counts.total,counts.available);
        if (counts && valid && valid.unavailable === counts.unavailable) {
          show.seats = {status:'ok',...valid,checkedAt:new Date(now()).toISOString()};verified++;
        }
      } catch {}
    }
  }
  try {await Promise.all(Array.from({length:Math.max(1,Math.min(options.concurrency ?? 2,3))},worker));}
  finally {await reader.close();}
  return {theaters:listings,summary:{shows:jobs.length,attempted,verified,unavailable:jobs.length-verified}};
}
