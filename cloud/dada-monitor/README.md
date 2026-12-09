# Dada Dec 23 cloud digest

GitHub Actions runs a standard hosted Linux job at minutes 7 and 37 each
hour. No laptop, browser, always-on VM, or Codex session is required.
GitHub schedules can be delayed under load; this is not a real-time SLA.

The job checks 171 US ZIP-code markets for Dada, Fandango movie 247784,
and only showtimes whose theater-local date is December 23, 2026. The digest
includes current theater/show totals, additions since the previous scan,
and all theater names grouped in state order with local showtimes. No links
or UTC offsets are included in email.

All credentials and the single recipient are configured with repository
Actions secrets prefixed `DADA_`. The code never stores SMTP credentials
in state or logs. It runs only on schedule or manual workflow dispatch;
untrusted pull requests cannot trigger this workflow.

History is restored from the most recent `dada-monitor-state` artifact.
Manual dispatch can set `history_check_only` to verify this restoration
without scanning or sending an extra email.
The first run starts from `DADA_INITIAL_STATE`, the prior local baseline.
Invalid or unexpectedly missing history fails instead of resetting counts.
The last two state artifacts are retained, with 30-day expiration. This
keeps storage very small. Workflow concurrency prevents overlapping jobs.

Source failures remain failures and HTTP 403/429 stops further requests.
A failed scan does not turn into a zero-bookings email. Failed runs are
visible in GitHub Actions and use the account's GitHub notification settings.

After December 24, 2026 at 12:00 UTC (when Dec 23 has ended across the US),
the workflow disables itself. It does not send a stopped-watching email.

Local development:

```sh
npm ci
npm test
EMAIL_TO=recipient@example.com npm start
```

SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and EMAIL_FROM must
also be set. Do not commit `.env`, state, build outputs or dependencies.

## Dashboard feed

After each scan, `dashboard-data.cjs` publishes a sanitized `dada.json` to
the separate `dada-live-data` branch. The dashboard polls this public data
without any credentials. Only theater names, cities, states, dates/times,
counts, coverage and latest-scan addition flags are exported. Validated
Fandango booking URLs are included for each showtime. Mail data,
credentials and raw history are excluded. This writer needs
the workflow's `contents: write` permission; it never rewrites the default
branch. Failed scans with no verified markets keep the last good feed.
