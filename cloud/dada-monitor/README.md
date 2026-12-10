# Dada Dec 23 website monitor

Website-only mode. Email transport and mail secrets have been removed.
`npm start` scans and persists data; it never sends email, even if an old
caller supplies `--notify`. The old email history is retained for migration.

GitHub Actions is configured for minutes 7 and 37 each hour on standard
hosted Linux runners. The Mac and Codex are not required. GitHub cron is
best-effort and can be delayed or missed. Check run history for actual
`schedule` events instead of assuming an active workflow has executed.

The job checks 171 US ZIP-code markets for Dada, Fandango movie 247784,
and only shows whose actual theater-local date is December 23, 2026.
It records current totals, additions, coverage, and source failures.

History is restored from the latest `dada-monitor-state` artifact. The
first run can use `DADA_INITIAL_STATE`. Invalid or unexpectedly missing
history fails rather than resetting counts. Only the last two snapshots
are retained. Workflow concurrency prevents overlapping jobs.

`dashboard-data.cjs` publishes sanitized data to the `dada-live-data`
branch. The public dashboard reads it without credentials. Exported fields
are theater names, cities/states, showtimes, validated Fandango booking
links, totals, coverage, and latest-scan additions. SMTP data and raw
notification history are excluded. Failed scans with no verified markets
retain the last good feed instead of replacing it with zero bookings.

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
