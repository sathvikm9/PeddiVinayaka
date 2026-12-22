# Dec 23 seat snapshots

The `dada-seats-dec23.yml` GitHub Actions workflow runs independently from
showtime discovery. It reads the current complete `dada.json` inventory from
`dada-live-data` and GETs Fandango's read-only `/napi/seatMap/<hash>` previews.
It does not enter checkout, select seats, make holds, send email, or purchase.
No source cookies, credentials or SVGs are published.

## Explicit manual backup

`manual-seat-fallbacks.cjs` stores the user's sold-out confirmation for Regal
Commerce Center (`aamac`), show `574717699`, December 23 at 5 PM EST:
128 booked / 128 seats, USD $1,977.60 gross. This is user-reported data,
not a successful seat-map response or a derived ticket-price assumption.
It also stores the user's Screen 1 count for AMC South Barrington 24
(`aadqg`), December 23 at 10:30 PM CST: 33 booked / 33 seats, including
two wheelchair and two companion spaces, at the user-confirmed $21.05
base price, or $694.65. This is a manual estimate, not a current map or
confirmed paid sales.
Two separately user-reported, unlisted Regal Downingtown performances are
also held for December 23 at 6:30 PM EST: Screen 13 has 141 seats and Screen
16 has 76 seats. Both are treated as sold out. Gross uses the $16.99 adult
base fare observed on the theatre's listed Dada show, giving $2,395.59 and
$1,291.24 respectively. These are manual estimates, not Fandango listings
or verified paid sales. If any actual 6:30 PM listing appears, both unlisted
entries are suspended pending screen-to-show reconciliation to avoid a
possible duplicate. They are never given fabricated booking URLs or maps.
After the normal scan and bounded retry, only an unavailable result for that
exact currently listed movie/date/theatre/show/time gets `manualFallback`.
Readable maps (including explicitly inconsistent maps) always take priority.
Source-backed automatic sold-out recovery also takes priority over this backup.
No listing is resurrected and no other show or date inherits these figures.
The failed source status/reason and attempt timestamp remain intact; the
manual report timestamp is fixed, never renewed by a failed future scan.
The website and report include these figures in totals and label the manual
backup. They do not invent standard/wheelchair breakdowns or a source price.
An entirely failed source sweep still cannot replace a saved snapshot. The
only all-unavailable exception is an inventory where every show has an
explicit sold-out API confirmation plus validated automatic history.

## Sold-out and disabled performances

Showtime discovery retains explicit `available`, `soldout` and `disabled`
performances; expired, unknown-type and other-movie entries remain excluded.
`bookingStatus` distinguishes sold-out/disabled entries from bookable ones.
Same-clock performances are separate when their IDs/hashes differ.

Fandango can return HTTP 410 `PerformanceSoldOut` instead of a map. This is
an explicit `sold-out` reason, not a generic error and not worth repeatedly
retrying. A compact `seatHistory` ledger retains the last consistent verified
capacity, booked/available/non-sale counts, uniform adult/base price and map
timestamp for each exact theatre/hash/local-time identity. It survives later
failed scans. Migration may read at most ten saved GitHub seat-feed commits
to recover a missing prior map; it does not increase source request volume.

When the current listing or map API explicitly confirms sold out and a map
fails, `soldOutFallback` estimates booked = verified total minus non-sale
positions. Occupancy retains full verified capacity. Gross uses that booked
estimate times the prior verified uniform all-seat base price; absent or
ambiguous prices remain unknown. This is not a fresh map or confirmed paid
sales. The website/report label this estimate and retain both timestamps.
Readable current maps always win. Generic errors, disabled listings alone,
different hashes, missing listings and unexplained historical discrepancies
cannot establish a sold-out estimate. The approved manual backup is only a
last resort when automatic historical recovery is not possible.

A historical discrepancy is eligible only when reported availability matches
mapped availability and reported capacity equals mapped positions minus all
explicit non-sale positions. The ledger records `capacityBasis`, original
`mappedTotal` and `excludedMapPositions`; it uses the provider's sellable
capacity, not an arbitrary corrected number. Regal Commerce Center is the
regression case: 129 mapped positions minus one non-sale position equals 128
provider seats; its uniform listed base price is $15.45. No theatre-specific
capacity or gross is used by the automatic calculation. Other unexplained
discrepancies still fail closed. Report-only corrections retain `checkedAt`
and per-map timestamps, adding a separate `revisedAt` so browser caches can
accept a corrected snapshot without pretending that seats were rescanned.

## Scope and future movies

### Approved Frisco Square exclusion

`seat-exclusions.cjs` applies only to the Dec 23, 7:20 PM Cinemark Frisco
Square and XD performance, matched by theatre, preview hash and local time.
The user confirmed A1-A16 are blocked/non-sale. The source reports 79 seats
but includes 95 map positions, marking those 16 front-row positions as R.
For this confirmed exception, omit the 16 positions entirely before counting
and area-pricing. Capacity is 79, not 95; 57 available means 22 booked, not
41. At $18.40 base price this saved snapshot's estimated gross is $404.80.

Saved aggregate snapshots receive the same audited, idempotent correction
only when the exact known capacity/category pattern matches. Fresh maps
verify every approved seat ID, row, column, type and non-available status.
Changed layouts or released seats fail closed for review. Unknown mixed-area
prices remain unknown in aggregate-only corrections. Inflated historical
capacity is discarded; sold-out recovery cannot reintroduce these 16 seats.
Other shows/dates and other theatres' front rows are not excluded by a
heuristic. This show-specific rule stays until removed or the show expires.

There is no theatre or chain allowlist for automatic sold-out recovery.
Every normal Dec 23 and Dec 24 seat cycle updates its own durable history,
applies eligible recovery, then uses those records in the published website
and every report aggregate (show, theatre, state, chain and overall). The same
path runs again on subsequent scans; no manual re-addition is needed.

The reusable functions in `seat-history.cjs` match `data.movieId` rather than
a fixed Dada ID, support valid future business dates and stamp history entries
with the movie ID. Different movie/date histories cannot supply a recovery.
Legacy entries inherit only their validated parent feed's movie identity.
For a future movie, configure discovery/checking with that movie's Fandango
ID and dates, preserve exact theatre/hash/local-time identities and prices,
and call `withSeatHistory({data, previous, github, context, core, historyFile})`
using that movie/date's separate JSON filename. Persist the returned
`seatHistory`, render totals from the returned records and publish both
atomically. The Dada-specific publisher, scheduler, booking URL checks and
dashboard still need to be configured for the new movie; this change does
not silently start monitoring any unrequested movie.

A sold-out status without reliable capacity remains unknown. Missing or
ambiguous historical prices remain unknown gross, never a guessed zero.
Readable current maps always take precedence, including reopened shows.

Schedule: daily at 11 AM, 4 PM and 9 PM CST (17:00, 22:00 and 03:00 UTC in December).
GitHub may delay scheduled jobs. The workflow disables itself after the Dec 23
late-night window on December 24 at 14:00 UTC. It needs no running laptop.

Two workers share a twelve-minute request budget with request starts paced
at least one second apart. After the full first pass, all shows with missing
seat data or incomplete prices get one recheck following a thirty-second
cooldown, subject to the shared deadline. There is no theatre-specific filter
or twenty-show cutoff. Already validated counts survive a failed price-only
retry. A 403 or 429 stops new requests and the retry pass entirely;
transient network or server errors may retry once. Invalid or missing maps
remain unknown rather than becoming zero. Input older than three hours fails
the job without replacing the last published snapshot.

Publication changes only `dada-seats-2026-12-23.json`, preserving other files
through a base tree and non-force compare-and-swap retries. Each show retains
its listing ID, local date/time and preview hash for frontend matching.

Counts distinguish standard, wheelchair, companion and unknown seat types.
Fandango's public `shared/seatMap/constants` module (December 15 version
`chunk-CF4ZFS4S.js`) classifies A/H as available and O/R/X as unavailable.
The parser keeps R as a reserved/held proxy and O/X separately, never treating
the latter as booked or including them in estimated gross. Dashboard occupancy
now uses R / (A + H + R + O + X) across standard, wheelchair, companion and
other seat categories. Non-sale places stay in mapped auditorium capacity,
but not in reserved counts or estimated revenue. The all-seat numerator and
denominator use the same seat-category scope.
This is not confirmed ticket sales. Capacity or availability mismatches keep
map-derived category counts with explicit discrepancies; these are not
silently reconciled to the provider's aggregate totals.

Prices come from `areas[].ticketInfo`: a unique adult base price is preferred,
otherwise a uniform single-admission base price may be used. Reserved
positions across all seat types are priced by their own area in integer cents. Missing
or ambiguous prices remain unknown. Estimates exclude service fees, taxes,
surcharges, discounts, refunds and ticket-category mix. No price assumption
is required from the user. The frontend's concise "booked" label is explained
as a reserved-seat proxy, never a verified sales ledger.

`allSeatPricing` is the all-seat estimate. The old standard-only `pricing`
field remains for compatibility with older clients, but the dashboard uses
the inclusive field. A legacy record without that field must not claim a
complete all-seat gross when reserved non-standard places are present.
Regal Mall of Georgia is a regression case: 106 reserved / 271 mapped
places = 39.1%, rather than 106 / 261 standard seats = 40.6%.
AMC Concord Mills is another: 353 / 958 mapped places = 36.8%, rather than
353 / 912 after incorrectly removing non-sale positions from capacity.
Per-show failure timestamps are attempt times, not evidence of successful
retrieval. The website labels unknown counts and delayed snapshots.

The first cloud test on December 15 at 05:35 UTC attempted all 290 listed
shows: 216 consistent, 18 capacity discrepancies and 56 unknown. Diagnostic
logs contain validation categories and aggregate seat types/statuses only.
The separate feed and seven-day workflow artifact make each batch auditable.
The second unpaced server scan took 21.76 seconds for all 290 maps; workflow
setup and publication add overhead. Paced scans of roughly 300 maps should
take around five minutes, plus a retry cooldown and failed-map requests.

A second cloud run reproduced those totals. Of the 56 unknown maps, 51
included an undocumented `O` status, one disagreed with its available count,
and four returned source errors. Unknown statuses are intentionally not
interpreted as available or sold without verified semantics.

Subsequent investigation verified the status constants in Fandango's own
public renderer and added the documented categories above. The expanded
293-show batch yielded 219 matching aggregates and 70 map-derived results.
The four remaining maps are source-declared unsupported: three general-
admission shows (AMC CLASSIC Pensacola 18, AMC South Barrington 24 and Galaxy
Monroe) and missing auditorium geometry at Regal Augusta Exchange. These
retain explicit reasons, never fabricated seat counts. Base fares named
General Admission or General (VIP Seats) are recognized alongside Adult,
without using discounted Child/Senior prices as the adult estimate.
