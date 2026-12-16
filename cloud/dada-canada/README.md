# DADA Canadian server feasibility collector

This is an independently packaged, manual-only server test for York, Albion, Woodside and
Central Parkway, for December 23 and 24, 2026. It does not modify USA feeds,
send emails, publish the website, or add a recurring schedule.

## Server execution

The `Dada Canada server test - HTTP only` GitHub Actions workflow uses Ubuntu,
Node 22, built-in fetch and Cheerio. No Chrome, Playwright, browser session,
user login, saved cookie, laptop process or secret is required.

```sh
cd cloud/dada-canada
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Run both dates on GitHub:

```sh
gh workflow run dada-canada-server-test.yml \
  --repo sathvikm9/PeddiVinayaka --ref PeddiVinayaka -f only_date=both
```

The resulting `dada-canada-server-results` artifact contains public seat-level
inventory, capacity, available/occupied/blocked counts, listed prices, estimates,
check times, diagnostics and an explicit completeness flag. Failures remain
unknown rather than zero. Cookies, CSRF tokens and request bodies are not saved.

Dependencies, tests and generated state belong to `cloud/dada-canada`, not
`cloud/dada-monitor`. USA schedules must never need Canada's HTML parser or
discover its tests. The offline monitor-package CI installs each package in
isolation so an unrelated root-level node_modules cannot hide missing dependencies.

## Normal website flow, not an undocumented inventory API

1. GET `/THEATRE/?schdate=YYYY-MM-DD` and parse `gMovieData` as JSON, not eval.
2. Discover DADA Telugu performance IDs and reserved/general admission mode.
3. Start a fresh in-memory cookie session for each reserved performance.
4. GET `?schdate=YYYY-MM-DD&perfix=PERFORMANCE_ID` and parse that session's form.
5. Submit the site's ordinary one-adult-ticket-count form to
   `index.php?main_page=shopping_cart`, preserving the fresh CSRF field,
   cookies, form Content-Type, Origin and Referer.
6. Follow the normal redirect to `?seats=1` and read the server-rendered HTML.
7. Read the site's status CSS to confirm occupied versus house/blocked markers.
8. Leave via the same GET destination as Cancel. Never select any physical seat
   or submit seat selections, customer information, payment or a purchase.

This is not GET-only: it temporarily initializes the site's ticket-count/cart
step. No seat hold is requested by the collector. It has a hard guard against
seat-selection POSTs and follows neither cross-origin nor other-theatre redirects.
No credentials are reused from the user's browser. HTTP 401/403/429 stops the
whole scan, without challenges, proxy rotation or other access bypasses.

There is one sequential bounded pass, modest pacing, no failed-map retry loop,
and a hard inventory-size limit. Do not enable frequent scheduled cart traffic
without considering provider policy and confirming an acceptable cadence.

## Counting and price rules

- Each `td` with a unique `Row ... Seat ...` title is a physical map position.
- Enabled, unchecked Av/WCh/Cp/Lt/Rt checkboxes are available places.
- `ow-sp` is occupied only when the source stylesheet maps it to `Oc.png`.
- `ow-hs` is blocked/non-sale only when the stylesheet maps it to `Hs.png`.
- Wheelchair and companion availability count in total capacity and availability.
- The source's remaining counter may exclude accessible spaces. Reconcile against
  both the full and non-accessible available counts, not capacity minus counter.
- Occupancy is occupied / mapped capacity, including accessible map positions.
- Unavailable is occupied + blocked. Blocked seats do not contribute to gross.
- Adult net/base price, tax and inclusive price are separate integer-cent fields.
- Gross is an estimate: occupied count times listed adult price. Actual paid
  category mix, holds, refunds, discounts and fees are not known.
- A dollar sign alone is not treated as verified CAD. Currency stays null pending
  explicit verification; these figures are never merged into USA/USD totals.

York's RIO and RIO RECLINERS use separate performance IDs. Their sampled seat
labels did not overlap. Retain both inventory sections but do not present those
two same-time ticket options as two independently verified physical screenings.

The earlier local headless-browser audit stopped at `error=14`. A normal browser
and then a fresh plain-HTTP cookie/form session successfully returned maps. That
earlier diagnostic is not proof that the seat data is inaccessible from a server.
The decisive feasibility check is the GitHub runner artifact, not the laptop test.
