# Ticket Availability Emailer

This app polls ticket sources and sends an email when a watched target exposes seats that match your rules.

## What it does

- Loads a `watchlist.json` file with provider-specific targets.
- Supports HTML/browser checks for Cinemark/Fandango and a first-class `amc-api` provider scaffold.
- Checks configured selectors or API seat layouts for signs that tickets are available.
- Sends a single email when a target changes from unavailable to available.
- Persists last-known state in `state/ticket-state.json`.

## Limitations

HTML/browser targets can still break when theatre sites change markup. The `amc-api` path is more reliable, but it requires an AMC vendor key and confirmed permission to use seating-layout endpoints.

## Setup

1. Copy `.env.example` to `.env`.
2. Copy `watchlist.example.json` to `watchlist.json`.
3. Fill in SMTP credentials and recipient addresses in `.env`.
4. If using AMC's official API, set `AMC_VENDOR_KEY` in `.env`.
5. Update each watch target with the exact movie/showtime page or AMC API target you care about.
5. Install dependencies with `npm install`.

## Run

```bash
npm run dev
```

Build for production:

```bash
npm run build
npm start
```

## Watchlist format

HTML/browser target example:

```json
[
  {
    "id": "cinemark-example",
    "provider": "cinemark",
    "label": "Cinemark Example Movie",
    "url": "https://www.cinemark.com/movies/example",
    "availability": {
      "selectors": ["[data-testid='showtime']", ".showtime"],
      "keywords": ["tickets", "buy tickets", "available"]
    }
  }
]
```

AMC API target example:

```json
[
  {
    "id": "amc-lincoln-square-example",
    "provider": "amc-api",
    "label": "AMC Lincoln Square 13 | Example Movie | March 22, 2026 7:00 PM EDT",
    "url": "https://www.amctheatres.com/showtimes/140840700/seats",
    "availability": {
      "selectors": [],
      "keywords": [],
      "preferredRows": ["F", "G", "H", "J", "K", "L", "M"],
      "adjacentSeatCount": 1,
      "minSeatNumber": 8,
      "maxSeatNumber": 34
    },
    "amcApi": {
      "theatreNumber": 210,
      "date": "03-22-2026",
      "movieId": 12345,
      "localTime": "7:00 PM",
      "allowedSeatTypes": ["CanReserve", "Recliner", "LoveSeatLeft", "LoveSeatRight"],
      "rowLabels": ["A", "B", "C", "D", "E", "F", "G", "H", "J", "K", "L", "M"]
    }
  }
]
```

## Next step I recommend

For AMC, prefer the official API route once you have a vendor key. For Cinemark/Fandango, Playwright remains the more robust path when HTML-only checks stop matching.

## Oracle Deployment

For an always-on free deployment, use Oracle Cloud Always Free with the guide in [docs/oracle-always-free.md](/Users/sathvikmarpuri/Documents/Playground%202/docs/oracle-always-free.md).
