# Dada December 23–27

Coverage: 175 ZIP-code markets. A December 13 audit against the owner's
147-theatre / 237-show reference located four missing theatres in Gainesville,
Ocala, Royal Palm Beach, and Bellingham. Their markets are now explicit scan
targets. ZIP-based discovery is still not a guarantee of every US cinema.

All updates are website-only. Each workflow restores and preserves its own
discovery history, publishes its own feed on `dada-live-data`, and stops after
its business day has ended in every US timezone. Browser Seen history is also
namespaced by date.

| Date | Central-time update cadence | Workflow |
| --- | --- | --- |
| December 23 | 15 minutes 08:00–23:00; 30 minutes overnight | dada-digest.yml |
| December 24 | Hourly | dada-dec24.yml |
| December 25 | Every two hours | dada-dec25.yml |
| December 26 | Every two hours | dada-dec26.yml |
| December 27 | Every two hours | dada-dec27.yml |

GitHub environment timers `dada-timer-1m` through `dada-timer-120m`
align subsequent checks to Central clock slots without using a waiting runner.
Cron is a recovery watchdog, not an extra scan stream. GitHub scheduling and
source access can delay updates; failed/incomplete scans retain the last
verified feed. The page reports overdue updates instead of claiming real-time data.

Fandango's business-date results include next-calendar-day times before 04:00
theatre-local. These keep their original timestamps and booking links.
Publishing uses a parent tree and bounded non-force retries, preserving all
other dates even when workflows finish together. Never restore a December 23
baseline into another date.
