# Dada Dec 23 website monitor

Website-only mode. Email transport and mail secrets have been removed.
`npm start` scans and persists data; it never sends email, even if an old
caller supplies `--notify`. The old email history is retained for migration.

GitHub Actions checks every 15 minutes from 08:00 through 23:00 exclusive
in America/Chicago, and every 30 minutes overnight, on every day. Daytime
targets are quarter hours; overnight targets are half hours. `cadence.cjs`
handles timezone conversion and the 08:00/23:00 transitions. Configure
`dada-timer-1m` through `dada-timer-30m` with their matching integer wait
minutes and no reviewers. Fractional waits round up to the next minute;
these partial timers align the next check without skipping a boundary.
Waits do not allocate runners. `dada-timer-test-1m` supports a one-off
`relay_test` handoff; its child returns to normal 15/30-minute cadence.
No personal token is needed by the workflow.
The Mac and Codex are not required. GitHub can still delay jobs during an
outage; this is not an exact-time SLA.

Cron at minutes 7, 22, 37 and 52 is a recovery watchdog, not the primary clock.
It skips while another timer chain is active. Manual refreshes may scan
without creating another chain. A per-scan concurrency lock protects
history. Disabling the workflow stops future dispatches; cancel pending
runs as well to stop immediately. Date expiry also stops handoffs.

The job checks 171 US ZIP-code markets for Dada, Fandango movie 247784,
using only the December 23, 2026 business-day query. `isShowForBusinessDate`
includes all actual theater-local December 23 times plus December 24
00:00 through 03:59:59 (including fractional seconds). December 24 04:00
and later, and all other days, are excluded. Overnight shows must come
from the existing December 23 query; no December 24 query is added.
Actual local timestamps, booking URLs, and unique booking IDs are retained,
not shifted back to December 23. Dallas 02:00 and 02:50 AM December 24
shows therefore belong to the monitored December 23 business date.
It records current totals, additions, coverage, and source failures.
`theaterDiscoveries` is an append-only discovery ledger, retained across
scans and exported as sanitized `discoveries`. It does not clear when the
latest scan has zero additions. Removed listings remain in the ledger but
have no active booking links. The first migration treats existing known
theatres as a baseline, preserving any additions from the previous scan.
The public website keeps each browser's Seen acknowledgements locally;
one visitor never clears another visitor's unread list.

`showDiscoveries` is a separate append-only ledger for extra showtimes at
previously known theatres. Each state record stores `theaterId`,
`theaterName`, `city`, `state`, optional `chainCode`, `show` (a booking),
`firstSeenAt`, and `lastSeenAt`. Identity is `${theaterId}:${show.id}`, never
the theatre or clock time alone. Discoveries accumulate across zero-addition
scans and disappearance. Matching current shows refresh metadata and
`lastSeenAt` without changing `firstSeenAt`. An entirely new theatre's initial
lineup belongs only to New theatres; later additional shows at that theatre
can enter New shows. A baseline does not mark its existing shows new.
Migration carries only the previous scan's `addedShowKeys`, excluding its
`addedTheaterIds`, using the previous snapshot even for shows that disappear
during migration. Invalid discovery timestamps fail instead of resetting
unread history. Neither ledger is cleared by a visitor's Seen action.

The version 1 public feed adds a flat `showDiscoveries` array containing only
`key`, `theaterId`, `theaterName`, `city`, `state`, optional sanitized
`chainCode`, `id`, `localDateTime`, `businessDate`, `overnight`, `firstSeenAt`,
`lastSeenAt`, `isListed`, and optional `bookingUrl`. Booking links come only
from the exact show in the current verified listings, through the existing
URL validator. A missing show remains in the feed with `isListed: false`
and no booking link, even when its theatre still lists other shows. Existing
version 1 fields and latest-scan counts keep their meanings. Frontend grouping
and per-show Seen persistence are implemented separately; acknowledging a
theatre's current show keys must not suppress later discoveries there.

Available listings do not require a numeric show ID: booking hashes are
accepted and mapped to historical IDs so source field changes do not
hide shows or falsely mark old shows as newly added. The small checked-in
alias file migrates three Cinemark Dallas IDs from the earlier parser.

History is restored from the latest `dada-monitor-state` artifact. The
first run can use `DADA_INITIAL_STATE`. Invalid or unexpectedly missing
history fails rather than resetting counts. Only the last two snapshots
are retained. Workflow concurrency prevents overlapping jobs.

`dashboard-data.cjs` publishes sanitized data to the `dada-live-data`
branch. The public dashboard reads it without credentials. Exported fields
are theater names, cities/states, showtimes, validated Fandango booking
links, totals, coverage, and latest-scan additions. SMTP data and raw
notification history are excluded. Any failed or incomplete scan retains
the last good feed instead of replacing it with incomplete counts.

The feed remains `version: 1` with `showDate: '2026-12-23'`, and adds
`businessDate: '2026-12-23'` and `afterMidnightUntil: '04:00'` globally.
Each show has the same `businessDate` and a boolean `overnight` flag
(true only for actual December 24 times). Booking links must use the
show's actual calendar date in `sdate`, not its business date; explicit
URL times must also fall within the business-date window. Untrusted or
mismatched links are omitted without rewriting the show or its identity.
`checkedAt`, `previousCheckedAt`, known IDs, and discovery first/last-seen
history retain their existing meanings.

Optional source `chainCode` values are carried through listings, merges,
and discovery history. Snapshot theaters and discovery entries export only
trimmed codes of 1-32 ASCII letters, digits, underscores or hyphens;
missing or invalid codes are omitted. Source codes such as `CNMK`, `GLXY`,
and unknown valid codes are preserved without chain-name lookups or extra
API requests, so the frontend can build its own filter options.

The workflow disables itself after December 24 at 14:00 UTC, once the
late-night window has ended across the US, including 4 AM in Hawaii.

Local development:

```sh
npm ci
npm test
npm start
```

`npm test` builds and runs offline fixtures only; it does not scan the
source or modify saved state. Regression coverage includes Dallas
December 24 02:00, 02:50, 03:59 and 03:59:59 acceptance, 04:00 exclusion,
wrong-date/out-of-window booking URL rejection, and chain-code history
and publication sanitization. Show-discovery fixtures cover accumulation,
zero additions, disappearance, same-clock/different-ID additions, new-theatre
exclusion, migration, invalid timestamps, and public-field whitelisting.
`npm start` performs a live scan.

No SMTP variables or email credentials are needed. Do not commit state,
dependencies, or build outputs. Use manual dispatch to refresh immediately
or `history_check_only` to verify restoration without scanning.
