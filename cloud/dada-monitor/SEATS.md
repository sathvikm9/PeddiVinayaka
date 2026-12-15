# Dec 23 seat snapshots

The `dada-seats-dec23.yml` GitHub Actions workflow runs independently from
showtime discovery. It reads the current complete `dada.json` inventory from
`dada-live-data` and GETs Fandango's read-only `/napi/seatMap/<hash>` previews.
It does not enter checkout, select seats, make holds, send email, or purchase.
No source cookies, credentials or SVGs are published.

Schedule: daily at 3 PM and 9 PM CST (21:00 and 03:00 UTC in December).
GitHub may delay scheduled jobs. The workflow disables itself after the Dec 23
late-night window on December 24 at 14:00 UTC. It needs no running laptop.

Two workers share a ten-minute request budget. A 403 or 429 stops new requests;
transient network or server errors may retry once. Invalid or missing maps
remain unknown rather than becoming zero. Input older than three hours fails
the job without replacing the last published snapshot.

Publication changes only `dada-seats-2026-12-23.json`, preserving other files
through a base tree and non-force compare-and-swap retries. Each show retains
its listing ID, local date/time and preview hash for frontend matching.

Counts distinguish standard, wheelchair, companion and unknown seat types.
Unavailable means reserved, held, blocked or otherwise unavailable, not
confirmed ticket sales. Capacity mismatches publish availability only with
an explicit discrepancy; exact total and unavailable counts are withheld.
Per-show failure timestamps are attempt times, not evidence of successful
retrieval. The website labels unknown counts and delayed snapshots.

The first cloud test on December 15 at 05:35 UTC attempted all 290 listed
shows: 216 consistent, 18 capacity discrepancies and 56 unknown. Diagnostic
logs contain validation categories and aggregate seat types/statuses only.
The separate feed and seven-day workflow artifact make each batch auditable.
The second server scan took 21.76 seconds for all 290 maps; workflow setup and
publication add overhead. A ten-minute network budget bounds slow batches.

A second cloud run reproduced those totals. Of the 56 unknown maps, 51
included an undocumented `O` status, one disagreed with its available count,
and four returned source errors. Unknown statuses are intentionally not
interpreted as available or sold without verified semantics.
