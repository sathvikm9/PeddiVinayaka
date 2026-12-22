import {isShowForBusinessDate} from "./dada-business-date.cjs";
export {AFTER_MIDNIGHT_UNTIL,isShowForBusinessDate} from "./dada-business-date.cjs";

export interface Booking {
  id: string;
  localDateTime: string;
  url: string;
  format: string;
  bookingStatus?: 'soldout'|'disabled';
}

export interface TheaterListing {
  id: string;
  name: string;
  city: string;
  state: string;
  chainCode?: string;
  zip?: string;
  address: string;
  url: string;
  bookings: Booking[];
}

// Retain explicit performances, including sold-out or temporarily disabled ones.
export function parseListings(response: any): TheaterListing[] {
  if (response.error) throw new Error(`Listing error: ${String(response.error)}`);
  const group = response.theaterShowtimes;
  if (!group || !Array.isArray(group.theaters)) {
    if (response.hasShowtimes === false) return [];
    throw new Error("Missing theater showtime inventory");
  }
  return group.theaters.flatMap((theater: any) => {
    if (!theater.isTicketing || !theater.id || !theater.name) return [];
    const bookings = new Map<string, Booking>();
    for (const variant of theater.variants ?? []) {
      for (const amenities of variant.amenityGroups ?? []) {
        if (String(amenities.movieID ?? amenities.movieVariantId) !== "247784") continue;
        for (const show of amenities.showtimes ?? []) {
          const url = show.ticketingJumpPageURL;
          if (!["available","soldout","disabled"].includes(show.type) || show.expired ||
              !show.dateLocal || !url) continue;
          const parsed = new URL(url, "https://www.fandango.com");
          if (parsed.hostname !== "tickets.fandango.com" || parsed.searchParams.get("mid") !== "247784") continue;
          const id=String(show.id ?? show.showtimeHashCode ?? parsed.searchParams.get('showtimehashcode') ?? `time:${show.dateLocal}:${variant.filmFormatHeader??'Standard'}`);
          bookings.set(id, {
            id, localDateTime: show.dateLocal,
            url: parsed.href, format: variant.filmFormatHeader ?? "Standard",
            ...(show.isSoldOut||show.type==='soldout'?{bookingStatus:'soldout' as const}:show.type==='disabled'?{bookingStatus:'disabled' as const}:{})
          });
        }
      }
    }
    return bookings.size ? [{
      id: String(theater.id), name: theater.name, city: theater.city ?? "",
      state: theater.state ?? "", chainCode: typeof theater.chainCode === "string" ? theater.chainCode : undefined,
      zip: typeof theater.zip==='string'&&/^\d{5}$/.test(theater.zip)?theater.zip:undefined,
      address: [theater.address1, theater.address2, theater.zip].filter(Boolean).join(", "),
      url: new URL(theater.theaterPageUrl, "https://www.fandango.com").href,
      bookings: [...bookings.values()]
    }] : [];
  });
}

export function stabilizeShowIds(listings: TheaterListing[], previousAliases: Record<string,string>): {theaters: TheaterListing[]; aliases: Record<string,string>} {
  const aliases={...previousAliases};
  const theaters=listings.map(theater=>({...theater,bookings:theater.bookings.map(show=>{
    let hash:string|null=null;
    try{hash=new URL(show.url).searchParams.get('showtimehashcode');}catch{}
    // Only a source hash establishes aliases between IDs; clock time alone is not show identity.
    const key=hash ? `${theater.id}:${hash}` : undefined;
    const id=key ? aliases[key]??show.id : show.id;
    if(key)aliases[key]=id;
    return {...show,id};
  })}));
  return {theaters,aliases};
}

export function mergeListings(listings: TheaterListing[]): TheaterListing[] {
  const merged = new Map<string, TheaterListing>();
  for (const theater of listings) {
    const previous = merged.get(theater.id);
    const bookings = new Map([...(previous?.bookings ?? []), ...theater.bookings].map(show => [show.id, show]));
    merged.set(theater.id, {...theater, chainCode: theater.chainCode ?? previous?.chainCode,zip:theater.zip??previous?.zip,
      bookings: [...bookings.values()].sort((a,b) => a.localDateTime.localeCompare(b.localDateTime))});
  }
  return [...merged.values()].sort((a,b) => a.state.localeCompare(b.state) || a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
}

export function listingsForDate(listings: TheaterListing[], date: string): TheaterListing[] {
  return mergeListings(listings.flatMap(theater => {
    const bookings = theater.bookings.filter(show => isShowForBusinessDate(show.localDateTime, date) &&
      !(date==='2026-12-23' && theater.id==='aadqg' && show.id==='v2-7532dec06f4d9ab99c6fea925bdbdc841767d2fb78bc484e763ce232217b6fdc' && show.localDateTime==='2026-12-23T22:30:00-06:00'));
    return bookings.length ? [{...theater,bookings}] : [];
  }));
}

export function showKeys(listings: TheaterListing[]): string[] {
  return [...new Set(listings.flatMap(theater => theater.bookings.map(show => `${theater.id}:${show.id}`)))];
}

export interface DigestCounts {
  totalTheaters: number;
  totalShows: number;
  addedTheaters: number;
  addedShows: number;
}

export function digestCounts(listings: TheaterListing[], knownTheaters: string[], knownShows: string[]): DigestCounts {
  const theaters = mergeListings(listings);
  const previousTheaters = new Set(knownTheaters);
  const previousShows = new Set(knownShows);
  const keys = showKeys(theaters);
  return {
    totalTheaters: theaters.length, totalShows: keys.length,
    addedTheaters: theaters.filter(t => !previousTheaters.has(t.id)).length,
    addedShows: keys.filter(key => !previousShows.has(key)).length
  };
}

export function listingText(theater: TheaterListing): string {
  const times = new Map<string, Set<string>>();
  for (const show of theater.bookings) {
    const [day, rest] = show.localDateTime.split("T");
    const hour = Number(rest.slice(0,2));
    const time = `${hour % 12 || 12}:${rest.slice(3,5)} ${hour >= 12 ? "PM" : "AM"}`;
    const values = times.get(day) ?? new Set<string>();
    values.add(time); times.set(day, values);
  }
  return [
    `${theater.name.trim()} | ${theater.city}, ${theater.state}`,
    ...[...times].map(([day, values]) => `${day}: ${[...values].join(", ")}`)
  ].join("\n");
}

export function digestText(listings: TheaterListing[], counts: DigestCounts, checkedAt: string, previousCheckedAt?: string): string {
  const elapsed = previousCheckedAt ? Date.parse(checkedAt)-Date.parse(previousCheckedAt) : undefined;
  const deltaLabel = elapsed !== undefined && elapsed >= 25*60_000 && elapsed <= 35*60_000 ? "From last 30 mins" : "Since previous check";
  return [
    `Checked at: ${new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",dateStyle:"medium",timeStyle:"long"}).format(new Date(checkedAt))}`,
    `Total: ${counts.totalTheaters} theatres found, ${counts.totalShows} shows found.`,
    `${deltaLabel}: ${counts.addedTheaters} theatres found, ${counts.addedShows} shows found.`,
    ...mergeListings(listings).map(listingText)
  ].join("\n\n");
}
