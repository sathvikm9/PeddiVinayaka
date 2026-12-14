# Geographic Coverage

The old 175 markets were a manually selected city sample. Successful queries
did not mean exhaustive US coverage; Gainesville, Ocala, Royal Palm Beach and
Bellingham demonstrated the gaps. Other dates also missed Regal Royal Park.

The generated plan now contains 1,308 geographic ZIP search centers across
the 50 states and DC. Keeping the original core markets, the generator adds
centers until each of the 40,977 US postal centroids in the input dataset is
within 40 miles of a selected center. This is a geographic sampling rule,
NOT an asserted Fandango search radius or proof of complete cinema coverage.
Large ZIP areas, estimated coordinates, source limits and non-Fandango venues
can still leave gaps. A licensed nationwide feed would be needed to substantiate
an exhaustive-coverage claim. The dashboard explicitly says this.

Each date scans the full generated plan at its existing cadence. Any theatre
ZIP discovered in current or historical results is remembered and searched in
future scans, even when its shows temporarily disappear. Old state artifacts
migrate using the address ZIP. Counts still include only available booking
listings for the selected business date, including next-day times before 04:00.
Sold-out, unbookable and non-source shows are not counted.

Failures or access restrictions stop publication of an incomplete sweep;
the previous verified snapshot stays visible with its original timestamp.
No retries bypass HTTP 403/429. Larger sweeps take longer and service/GitHub
delays can cause overdue updates; no exact-time or all-theatres guarantee is made.

## Rebuild

Download https://download.geonames.org/export/zip/US.zip and run:

```sh
node tools/build-coverage.mjs /path/to/US.zip
npm test
```

The deterministic output records input SHA-256 and coverage geometry in
`coverage-plan.json`; the original city seeds are in `dada-core-markets.json`.
`coverage-overrides.json` records search centers that Fandango could not service;
the generator substitutes nearby centers and rechecks all original centroids.
For Apache Junction and Arizona City, Fandango accepts the older 852xx ZIP
equivalents rather than the current 851xx codes. Explicit, request-tested aliases
preserve their geographic search points; the same mapping applies to remembered
theatre ZIPs. These aliases do not change any theatre's displayed address.
Postal coordinates: GeoNames, CC BY 4.0, https://www.geonames.org/.
