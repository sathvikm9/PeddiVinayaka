import type {Booking, TheaterListing} from './dada-listings.js';

export type TheaterDiscovery = TheaterListing & {firstSeenAt: string; lastSeenAt: string};

export type ShowDiscovery = {
  theaterId: string;
  theaterName: string;
  city: string;
  state: string;
  chainCode?: string;
  show: Booking;
  firstSeenAt: string;
  lastSeenAt: string;
};

type ShowDiscoveryHistory = {
  checkedAt: string;
  theaters: TheaterListing[];
  showDiscoveries?: ShowDiscovery[];
  addedShowKeys?: string[];
  addedTheaterIds?: string[];
};

function validTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return false;
  return new Date(`${value.slice(0,10)}T00:00:00Z`).toISOString().slice(0,10) === value.slice(0,10);
}

export function advanceShowDiscoveries(current: TheaterListing[], previous: ShowDiscoveryHistory | undefined,
  knownTheaterIds: string[], knownShowKeys: string[], checkedAt: string): ShowDiscovery[] {
  if (!validTimestamp(checkedAt)) throw new Error('Invalid show discovery timestamp');
  if (previous?.showDiscoveries !== undefined && !Array.isArray(previous.showDiscoveries)) {
    throw new Error('Invalid show discovery history; refusing to reset the unread ledger');
  }
  const history = new Map<string, ShowDiscovery>();
  for (const entry of previous?.showDiscoveries ?? []) {
    if (!entry?.theaterId || !entry.show?.id || !validTimestamp(entry.firstSeenAt) || !validTimestamp(entry.lastSeenAt) ||
        Date.parse(entry.firstSeenAt) > Date.parse(entry.lastSeenAt)) {
      throw new Error('Invalid show discovery history; refusing to reset the unread ledger');
    }
    history.set(`${entry.theaterId}:${entry.show.id}`, entry);
  }
  const record = (theater: TheaterListing, show: Booking, firstSeenAt: string, lastSeenAt: string, chainCode = theater.chainCode): ShowDiscovery => ({
    theaterId: theater.id, theaterName: theater.name, city: theater.city, state: theater.state, chainCode,
    show: {...show}, firstSeenAt, lastSeenAt
  });
  if (previous && previous.showDiscoveries === undefined) {
    const seedKeys = new Set(previous.addedShowKeys ?? []), newTheaters = new Set(previous.addedTheaterIds ?? []);
    // Seed from the old snapshot, not current listings: a last-scan addition may already have disappeared.
    for (const theater of previous.theaters) {
      if (newTheaters.has(theater.id)) continue;
      for (const show of theater.bookings) {
        if (!seedKeys.has(`${theater.id}:${show.id}`)) continue;
        if (!validTimestamp(previous.checkedAt)) throw new Error('Invalid show discovery migration timestamp');
        history.set(`${theater.id}:${show.id}`, record(theater, show, previous.checkedAt, previous.checkedAt));
      }
    }
  }
  const knownTheaters = new Set(knownTheaterIds), knownShows = new Set(knownShowKeys);
  for (const theater of current) {
    for (const show of theater.bookings) {
      const key = `${theater.id}:${show.id}`, existing = history.get(key);
      if (existing || (knownTheaters.has(theater.id) && !knownShows.has(key))) {
        history.set(key, record(theater, show, existing?.firstSeenAt ?? checkedAt, checkedAt, theater.chainCode ?? existing?.chainCode));
      }
    }
  }
  return [...history.values()].sort((a,b) => a.firstSeenAt.localeCompare(b.firstSeenAt) ||
    `${a.theaterId}:${a.show.id}`.localeCompare(`${b.theaterId}:${b.show.id}`));
}

export function advanceDiscoveries(current: TheaterListing[], previous: TheaterDiscovery[], knownIds: string[], checkedAt: string, seedIds: string[] = [], seedTime = checkedAt, seedListings: TheaterListing[] = []): TheaterDiscovery[] {
  if (!Number.isFinite(Date.parse(checkedAt))) throw new Error('Invalid discovery timestamp');
  const history = new Map<string,TheaterDiscovery>();
  for (const theater of previous) {
    if (!theater.id || !Number.isFinite(Date.parse(theater.firstSeenAt)) || !Number.isFinite(Date.parse(theater.lastSeenAt))) throw new Error('Invalid discovery history; refusing to reset the unread ledger');
    history.set(theater.id,theater);
  }
  const known = new Set(knownIds), seeds = new Set(seedIds);
  for (const theater of seedListings) {
    if (seeds.has(theater.id) && !history.has(theater.id)) {
      const firstSeenAt = Number.isFinite(Date.parse(seedTime)) ? seedTime : checkedAt;
      history.set(theater.id,{...theater,firstSeenAt,lastSeenAt:firstSeenAt});
    }
  }
  for (const theater of current) {
    const existing = history.get(theater.id);
    if (existing || !known.has(theater.id) || seeds.has(theater.id)) {
      const firstSeenAt = existing?.firstSeenAt ?? (seeds.has(theater.id) && Number.isFinite(Date.parse(seedTime)) ? seedTime : checkedAt);
      history.set(theater.id,{...theater,chainCode:theater.chainCode??existing?.chainCode,firstSeenAt,lastSeenAt:checkedAt});
    }
  }
  // Retain discoveries that disappear from current listings until the visitor
  // acknowledges them; publication labels them as no longer currently listed.
  return [...history.values()].sort((a,b)=>a.firstSeenAt.localeCompare(b.firstSeenAt)||a.id.localeCompare(b.id));
}
