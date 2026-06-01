export type Provider = "cinemark" | "fandango" | "amc" | "amc-api" | "ticketnew" | "district";

export interface AvailabilityRule {
  selectors: string[];
  keywords: string[];
  rateLimitBackoffMs?: number;
  topRowCount?: number;
  adjacentSeatCount?: number;
  preferredRows?: string[];
  minSeatNumber?: number;
  maxSeatNumber?: number;
  requiredTextPhrases?: string[];
  disallowedTextPhrases?: string[];
  alertLabel?: string;
  movieTitle?: string;
  dateLabel?: string;
  subject?: string;
}

export interface AmcApiTargetConfig {
  theatreNumber: number;
  date: string;
  movieId?: number;
  performanceNumber?: number;
  showtimeId?: number;
  localTime?: string;
  allowedSeatTypes?: string[];
  rowLabels?: string[];
}

export interface WatchTarget {
  id: string;
  provider: Provider;
  label: string;
  url: string;
  availability: AvailabilityRule;
  amcApi?: AmcApiTargetConfig;
}

export interface CheckResult {
  target: WatchTarget;
  available: boolean;
  availableSeats: string[];
  availableSeatGroups: string[];
  matchedSelector?: string;
  matchedKeyword?: string;
  details: string;
  checkedAt: string;
  showtimes?: string[];
}

export interface AppConfig {
  pollIntervalMs: number;
  pollIntervalMinMs: number;
  pollIntervalMaxMs: number;
  requestTimeoutMs: number;
  staggerMs: number;
  jitterMs: number;
  browserExecutablePath: string;
  amcApi: {
    baseUrl: string;
    vendorKey?: string;
  };
  stopAtIso?: string;
  watchlistPath: string;
  statePath: string;
  heartbeatPath: string;
  watchdogStatePath: string;
  watchdogStaleMs: number;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
    to: string;
  };
}

export interface StoredResult {
  available: boolean;
  checkedAt: string;
  consecutiveRateLimits?: number;
  nextAttemptAt?: string;
}

export interface AmcApiShowtime {
  id: number;
  performanceNumber: number;
  movieId?: number;
  movieName?: string;
  showDateTimeLocal?: string;
  isSoldOut?: boolean;
  isAlmostSoldOut?: boolean;
  purchaseUrl?: string;
  _links?: Record<string, { href: string; templated?: boolean }>;
}

export interface AmcApiSeat {
  available: boolean;
  row: number;
  column: number;
  seatName: string;
  type: string;
  seatTier?: string;
  seatStatus?: string;
}

export interface HeartbeatState {
  updatedAt: string;
  phase: "starting" | "running" | "stopped";
  pid: number;
}
