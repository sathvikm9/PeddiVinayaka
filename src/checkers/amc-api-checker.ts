import { AppConfig, AmcApiSeat, AmcApiShowtime, CheckResult, WatchTarget } from "../types.js";

class AmcApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AmcApiError";
  }
}

function normalizeTime(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const lower = value.trim().toLowerCase();
  const match = lower.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/);
  if (!match) {
    return lower;
  }

  let hours = Number(match[1]);
  const minutes = match[2];
  const meridiem = match[3];

  if (meridiem === "pm" && hours !== 12) {
    hours += 12;
  } else if (meridiem === "am" && hours === 12) {
    hours = 0;
  }

  return `${String(hours).padStart(2, "0")}:${minutes}`;
}

function extractLocalTime(showtime: AmcApiShowtime): string | undefined {
  const local = showtime.showDateTimeLocal;
  if (!local) {
    return undefined;
  }

  const match = local.match(/T(\d{2}:\d{2})/);
  if (match) {
    return match[1];
  }

  const loose = local.match(/\b(\d{2}:\d{2})\b/);
  return loose?.[1];
}

function resolveSeatRowLabel(
  seat: AmcApiSeat,
  rowLabels?: string[]
): string {
  const seatNameMatch = seat.seatName?.match(/^([A-Z]+)\d+$/i);
  if (seatNameMatch) {
    return seatNameMatch[1].toUpperCase();
  }

  if (rowLabels && seat.row >= 1 && seat.row <= rowLabels.length) {
    return rowLabels[seat.row - 1].toUpperCase();
  }

  return String(seat.row);
}

function resolveSeatNumber(seat: AmcApiSeat): number | undefined {
  const seatNameMatch = seat.seatName?.match(/(\d+)$/);
  if (seatNameMatch) {
    return Number(seatNameMatch[1]);
  }

  if (seat.seatName && /^\d+$/.test(seat.seatName)) {
    return Number(seat.seatName);
  }

  return undefined;
}

function isReservableSeatType(seatType: string, allowedSeatTypes?: string[]): boolean {
  if (allowedSeatTypes && allowedSeatTypes.length > 0) {
    return allowedSeatTypes.includes(seatType);
  }

  return [
    "CanReserve",
    "Recliner",
    "LoveSeatLeft",
    "LoveSeatRight",
    "GeneralAdmission",
    "NA"
  ].includes(seatType);
}

async function fetchJson<T>(
  url: string,
  vendorKey: string,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      headers: {
        "X-AMC-Vendor-Key": vendorKey,
        Accept: "application/json"
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new AmcApiError(`AMC API request failed with status ${response.status} for ${url}`);
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

function findMatchingShowtime(target: WatchTarget, showtimes: AmcApiShowtime[]): AmcApiShowtime | undefined {
  const config = target.amcApi!;

  if (config.showtimeId !== undefined) {
    return showtimes.find((showtime) => showtime.id === config.showtimeId);
  }

  if (config.performanceNumber !== undefined) {
    return showtimes.find((showtime) => showtime.performanceNumber === config.performanceNumber);
  }

  return showtimes.find((showtime) => {
    if (config.movieId !== undefined && showtime.movieId !== config.movieId) {
      return false;
    }

    if (config.localTime) {
      return extractLocalTime(showtime) === normalizeTime(config.localTime);
    }

    return true;
  });
}

function findSeatGroups(
  seatLabels: { row: string; seatNumber: number; label: string }[],
  adjacentSeatCount: number,
  preferredRows?: string[],
  minSeatNumber?: number,
  maxSeatNumber?: number
): string[] {
  const rows = preferredRows?.map((row) => row.toUpperCase()) ?? [];
  const groups: string[] = [];

  for (const row of rows) {
    const rowSeats = seatLabels
      .filter((seat) => {
        if (seat.row !== row) {
          return false;
        }

        if (minSeatNumber !== undefined && seat.seatNumber < minSeatNumber) {
          return false;
        }

        if (maxSeatNumber !== undefined && seat.seatNumber > maxSeatNumber) {
          return false;
        }

        return true;
      })
      .sort((left, right) => left.seatNumber - right.seatNumber);

    if (adjacentSeatCount <= 1) {
      groups.push(...rowSeats.map((seat) => seat.label));
      continue;
    }

    for (let index = 0; index <= rowSeats.length - adjacentSeatCount; index += 1) {
      const candidate = rowSeats.slice(index, index + adjacentSeatCount);
      const isAdjacent = candidate.every((seat, candidateIndex) => {
        if (candidateIndex === 0) {
          return true;
        }

        return seat.seatNumber === candidate[candidateIndex - 1].seatNumber + 1;
      });

      if (isAdjacent) {
        groups.push(candidate.map((seat) => seat.label).join(" + "));
      }
    }
  }

  return Array.from(new Set(groups));
}

export async function checkAmcApiAvailability(
  target: WatchTarget,
  timeoutMs: number,
  appConfig: Pick<AppConfig, "amcApi">
): Promise<CheckResult> {
  const checkedAt = new Date().toISOString();
  const vendorKey = appConfig.amcApi.vendorKey;
  const config = target.amcApi;

  if (!config) {
    throw new AmcApiError(`AMC API target ${target.id} is missing amcApi config`);
  }

  if (!vendorKey) {
    throw new AmcApiError("Missing AMC_VENDOR_KEY for amc-api targets");
  }

  const showtimesUrl = new URL(
    `/v2/theatres/${config.theatreNumber}/showtimes/${config.date}`,
    appConfig.amcApi.baseUrl
  );

  if (config.movieId !== undefined) {
    showtimesUrl.searchParams.set("movie-id", String(config.movieId));
  }

  const showtimesResponse = await fetchJson<{
    _embedded?: { showtimes?: AmcApiShowtime[]; Showtimes?: AmcApiShowtime[] };
  }>(showtimesUrl.toString(), vendorKey, timeoutMs);

  const showtimes =
    showtimesResponse._embedded?.showtimes ??
    showtimesResponse._embedded?.Showtimes ??
    [];

  const matchedShowtime = findMatchingShowtime(target, showtimes);
  if (!matchedShowtime) {
    return {
      target,
      available: false,
      availableSeats: [],
      availableSeatGroups: [],
      details: "AMC API returned showtimes, but no matching showtime was found for this target",
      checkedAt
    };
  }

  const seatingLayoutLink =
    matchedShowtime._links?.["https://api.amctheatres.com/rels/v3/seating-layout"]?.href ??
    matchedShowtime._links?.["https://api.amctheatres.com/rels/v2/seating-layout"]?.href;

  const seatingLayoutUrl =
    seatingLayoutLink ??
    new URL(
      `/v3/seating-layouts/${config.theatreNumber}/${matchedShowtime.performanceNumber}`,
      appConfig.amcApi.baseUrl
    ).toString();

  const seatingLayout = await fetchJson<{
    seats?: AmcApiSeat[];
  }>(seatingLayoutUrl, vendorKey, timeoutMs);

  const availableSeats = (seatingLayout.seats ?? [])
    .filter((seat) => seat.available)
    .filter((seat) => isReservableSeatType(seat.type, config.allowedSeatTypes))
    .map((seat) => {
      const row = resolveSeatRowLabel(seat, config.rowLabels);
      const seatNumber = resolveSeatNumber(seat);

      return seatNumber === undefined
        ? undefined
        : {
            row,
            seatNumber,
            label: `Row ${row} Seat ${seatNumber}`
          };
    })
    .filter((seat): seat is { row: string; seatNumber: number; label: string } => Boolean(seat));

  const adjacentSeatCount = target.availability.adjacentSeatCount ?? 1;
  const preferredRows = target.availability.preferredRows?.map((row) => row.toUpperCase());
  const groupedSeats = findSeatGroups(
    availableSeats,
    adjacentSeatCount,
    preferredRows,
    target.availability.minSeatNumber,
    target.availability.maxSeatNumber
  );

  return {
    target,
    available: groupedSeats.length > 0,
    availableSeats: availableSeats.map((seat) => seat.label),
    availableSeatGroups: groupedSeats,
    details:
      groupedSeats.length > 0
        ? `AMC API found ${groupedSeats.length} matching seat group(s)`
        : "AMC API returned seating layout, but no seats matched the configured rules",
    checkedAt
  };
}
