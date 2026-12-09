export interface Booking {
  id: string;
  localDateTime: string;
  url: string;
  format: string;
}

export interface TheaterListing {
  id: string;
  name: string;
  city: string;
  state: string;
  address: string;
  url: string;
  bookings: Booking[];
}

// Only positive booking evidence counts; a movie title or a calendar date does not.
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
          if (show.type !== "available" || show.expired || show.isSoldOut ||
              !show.id || !show.dateLocal || !url) continue;
          const parsed = new URL(url, "https://www.fandango.com");
          if (parsed.hostname !== "tickets.fandango.com" || parsed.searchParams.get("mid") !== "247784") continue;
          bookings.set(String(show.id), {
            id: String(show.id), localDateTime: show.dateLocal,
            url: parsed.href, format: variant.filmFormatHeader ?? "Standard"
          });
        }
      }
    }
    return bookings.size ? [{
      id: String(theater.id), name: theater.name, city: theater.city ?? "",
      state: theater.state ?? "", address: [theater.address1, theater.address2, theater.zip].filter(Boolean).join(", "),
      url: new URL(theater.theaterPageUrl, "https://www.fandango.com").href,
      bookings: [...bookings.values()]
    }] : [];
  });
}

export function mergeListings(listings: TheaterListing[]): TheaterListing[] {
  const merged = new Map<string, TheaterListing>();
  for (const theater of listings) {
    const previous = merged.get(theater.id);
    const bookings = new Map([...(previous?.bookings ?? []), ...theater.bookings].map(show => [show.id, show]));
    merged.set(theater.id, {...theater, bookings: [...bookings.values()].sort((a,b) => a.localDateTime.localeCompare(b.localDateTime))});
  }
  return [...merged.values()].sort((a,b) => a.state.localeCompare(b.state) || a.city.localeCompare(b.city) || a.name.localeCompare(b.name));
}

export function listingsForDate(listings: TheaterListing[], date: string): TheaterListing[] {
  return mergeListings(listings.flatMap(theater => {
    const bookings = theater.bookings.filter(show => show.localDateTime.slice(0,10) === date);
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
