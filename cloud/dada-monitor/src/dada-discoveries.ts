import type {TheaterListing} from './dada-listings.js';

export type TheaterDiscovery = TheaterListing & {firstSeenAt: string; lastSeenAt: string};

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
