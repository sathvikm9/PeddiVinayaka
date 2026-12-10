# Dada Dec 23 website monitor

Website-only mode. Email transport and mail secrets have been removed.
`npm start` scans and persists data; it never sends email, even if an old
caller supplies `--notify`. The old email history is retained for migration.

GitHub Actions uses a 30-minute environment wait timer to hand off to the
next run. This wait does not allocate a runner. Configure `dada-timer-30m`
with a 30-minute wait and `dada-timer-test-1m` with a one-minute wait, with
no required reviewers. A `relay_test` dispatch verifies one handoff; the
child returns to the normal 30-minute timer. No personal token is needed.
The Mac and Codex are not required. GitHub can still delay jobs during an
outage; this is not an exact-time SLA.

Cron at minutes 7 and 37 is a recovery watchdog, not the primary clock.
It skips while another timer chain is active. Manual refreshes may scan
without creating another chain. A per-scan concurrency lock protects
history. Disabling the workflow stops future dispatches; cancel pending
runs as well to stop immediately. Date expiry also stops handoffs.

The job checks 171 US ZIP-code markets for Dada, Fandango movie 247784,
and only shows whose actual theater-local date is December 23, 2026.
It records current totals, additions, coverage, and source failures.
Each listed show also gets a read-only, isolated guest-browser seat check.
Verified counts include total, available, unavailable, and their own timestamp.
Unavailable is total minus available, not a claim of completed ticket sales.
Failed, restricted, invalid, or timed-out maps are explicitly unavailable;
previous counts are never reused as fresh data. No seats are selected or held.
Two workers and an eight-minute budget keep the scan bounded. A source
403/429 stops further seat-map requests. Browser installation/launch failure
does not break show discovery or publish fabricated zero counts.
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

The workflow disables itself after December 24 at 12:00 UTC, once the
monitored date has ended across the US.

Local development:

```sh
npm ci
npm test
npm start
```

No SMTP variables or email credentials are needed. Do not commit state,
dependencies, or build outputs. Use manual dispatch to refresh immediately
or `history_check_only` to verify restoration without scanning.

For local seat-map checks, run `npx playwright-core install chromium` once
or set `PLAYWRIGHT_EXECUTABLE_PATH` to an existing compatible browser.
The cloud workflow installs Chromium automatically.
The scan job pins `ubuntu-24.04`, supported by the pinned Playwright
version, instead of using the moving `ubuntu-latest` image.
