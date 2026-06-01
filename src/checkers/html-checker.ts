import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import type { AnyNode } from "domhandler";
import * as cheerio from "cheerio";
import { AppConfig, CheckResult, WatchTarget } from "../types.js";

let browserPromise: Promise<Browser> | undefined;
const contextPromises = new Map<string, Promise<BrowserContext>>();

export class RateLimitError extends Error {
  constructor(public readonly status: number) {
    super(`Request failed with status ${status}`);
    this.name = "RateLimitError";
  }
}

function extractSeatLabel(element: AnyNode, $: cheerio.CheerioAPI): string | undefined {
  const node = $(element);
  const inputAria = node.find("input[aria-label]").attr("aria-label")?.trim();

  if (inputAria) {
    return inputAria;
  }

  const inputName = node.find("input[name]").attr("name")?.trim();
  if (inputName) {
    return inputName;
  }

  const ariaLabel = node.attr("aria-label")?.trim();

  if (ariaLabel) {
    return ariaLabel;
  }

  const title = node.attr("title")?.trim();

  if (title) {
    return title;
  }

  const srOnly = node.find(".sr-only").text().trim();

  if (srOnly) {
    return srOnly;
  }

  const info = node.attr("info")?.split(",");
  if (info && info.length >= 2) {
    return `Row ${info[0]} Seat ${info[1]}`;
  }

  return undefined;
}

interface ParsedSeat {
  row: string;
  seatNumber: number;
  label: string;
}

function getProviderSeatSelectors(target: WatchTarget): string[] {
  if (target.provider === "cinemark") {
    return [
      ...target.availability.selectors,
      "button.seatAvailable[available='True']",
      "button.seatAvailable[title*='Available Seat']",
      "button.seatAvailable[info]"
    ];
  }

  return target.availability.selectors;
}

function hasSeatMapMarkup(target: WatchTarget, $: cheerio.CheerioAPI): boolean {
  if (target.provider === "cinemark") {
    return $(
      "#ticketSeatMapSeats, button[available], .seatUnavailable, .seatAvailable, [info]"
    ).length > 0;
  }

  if (target.provider === "amc") {
    return $("[role='gridcell'], [aria-label*='Seat'], [aria-label*='Rocker']").length > 0;
  }

  return false;
}

function textIncludesAll(haystack: string, needles: string[]): boolean {
  return needles.every((needle) => haystack.includes(needle.toLowerCase()));
}

function textIncludesAny(haystack: string, needles: string[]): boolean {
  return needles.some((needle) => haystack.includes(needle.toLowerCase()));
}

function getPrimaryListingText(bodyText: string, target: WatchTarget): string {
  if (target.url.includes("movie-detail")) {
    return bodyText;
  }

  const splitMarkers = [
    "Nearby Cinemas Halls & Theatres",
    "Top Cinema Chains in India",
    "Cinema Halls and Theatres in Top Cities",
    "Movies Now Showing"
  ];
  const markerIndexes = splitMarkers
    .map((marker) => bodyText.indexOf(marker))
    .filter((index) => index > -1);

  if (markerIndexes.length === 0) {
    return bodyText;
  }

  return bodyText.slice(0, Math.min(...markerIndexes));
}

function normalizeShowtime(value: string): string {
  const match = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) {
    return `${value.trim()} IST`;
  }

  return `${match[1].padStart(2, "0")}:${match[2]} ${match[3].toUpperCase()} IST`;
}

function extractShowtimesNearTerm(bodyText: string, terms: string[]): string[] {
  const normalizedTerms = terms.filter(Boolean);
  const searchText = bodyText.toLowerCase();
  const windows: string[] = [];

  for (const term of normalizedTerms) {
    const index = searchText.indexOf(term.toLowerCase());
    if (index === -1) {
      continue;
    }

    windows.push(bodyText.slice(index, index + 900));
  }

  const sourceText = windows.length > 0 ? windows.join(" ") : bodyText;
  const matches = sourceText.match(/\b(?:0?[1-9]|1[0-2]):[0-5]\d\s*(?:AM|PM)\b/gi) ?? [];
  return Array.from(new Set(matches.map(normalizeShowtime)));
}

function checkTicketNewAvailability(
  target: WatchTarget,
  $: cheerio.CheerioAPI,
  checkedAt: string
): CheckResult {
  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const listingText = getPrimaryListingText(bodyText, target);
  const normalizedListing = listingText.toLowerCase();
  const requiredTextPhrases = target.availability.requiredTextPhrases ?? [];
  const disallowedTextPhrases = target.availability.disallowedTextPhrases ?? [];
  const alertLabel = target.availability.alertLabel ?? "TicketNew update detected";
  const movieTitle = target.availability.movieTitle;

  if (disallowedTextPhrases.length > 0 && textIncludesAny(normalizedListing, disallowedTextPhrases)) {
    return {
      target,
      available: false,
      availableSeats: [],
      availableSeatGroups: [],
      details: `Still showing blocked text: ${disallowedTextPhrases.join(" | ")}`,
      checkedAt
    };
  }

  if (requiredTextPhrases.length > 0 && !textIncludesAll(normalizedListing, requiredTextPhrases)) {
    return {
      target,
      available: false,
      availableSeats: [],
      availableSeatGroups: [],
      details: `Required text not found yet: ${requiredTextPhrases.join(" | ")}`,
      checkedAt
    };
  }

  const showtimes = extractShowtimesNearTerm(
    listingText,
    [movieTitle ?? "", ...requiredTextPhrases]
  );
  const showtimeText =
    showtimes.length > 0 ? ` Showtimes found: ${showtimes.join(", ")}` : "";

  return {
    target,
    available: true,
    availableSeats: [alertLabel],
    availableSeatGroups: [alertLabel],
    details: `TicketNew update detected for ${target.label}.${showtimeText}`,
    checkedAt,
    showtimes
  };
}

function parseSeat(element: AnyNode, $: cheerio.CheerioAPI): ParsedSeat | undefined {
  const node = $(element);
  const input = node.is("input") ? node : node.find("input").first();
  const ariaLabel = input.attr("aria-label")?.trim() ?? node.attr("aria-label")?.trim();

  if (ariaLabel) {
    if (
      /occupied/i.test(ariaLabel) ||
      /wheelchair/i.test(ariaLabel) ||
      /companion/i.test(ariaLabel)
    ) {
      return undefined;
    }

    const ariaMatch = ariaLabel.match(/(?:seat|rocker)\s+([A-Z]+)(\d+)/i);
    if (ariaMatch) {
      return {
        row: ariaMatch[1].toUpperCase(),
        seatNumber: Number(ariaMatch[2]),
        label: `Row ${ariaMatch[1].toUpperCase()} Seat ${ariaMatch[2]}`
      };
    }
  }

  const inputName = input.attr("name")?.trim();
  const nameMatch = inputName?.match(/^([A-Z]+)(\d+)$/i);
  if (nameMatch) {
    return {
      row: nameMatch[1].toUpperCase(),
      seatNumber: Number(nameMatch[2]),
      label: `Row ${nameMatch[1].toUpperCase()} Seat ${nameMatch[2]}`
    };
  }

  const info = node.attr("info")?.split(",");

  if (info && info.length >= 2) {
    const row = info[0]?.trim();
    const seatNumber = Number(info[1]);

    if (row && !Number.isNaN(seatNumber)) {
      return {
        row,
        seatNumber,
        label: `Row ${row} Seat ${seatNumber}`
      };
    }
  }

  const title = node.attr("title")?.trim();
  const titleMatch = title?.match(/Seat\s+([A-Z]+)(\d+)/i);
  if (titleMatch) {
    return {
      row: titleMatch[1].toUpperCase(),
      seatNumber: Number(titleMatch[2]),
      label: `Row ${titleMatch[1].toUpperCase()} Seat ${titleMatch[2]}`
    };
  }

  const fallbackLabel = extractSeatLabel(element, $);
  const labelMatch = fallbackLabel?.match(/Row\s+([A-Z]+)\s+Seat\s+(\d+)/i);
  if (labelMatch) {
    return {
      row: labelMatch[1].toUpperCase(),
      seatNumber: Number(labelMatch[2]),
      label: `Row ${labelMatch[1].toUpperCase()} Seat ${labelMatch[2]}`
    };
  }

  return undefined;
}

function findAdjacentSeatGroups(
  seats: ParsedSeat[],
  topRowCount: number,
  adjacentSeatCount: number,
  preferredRows?: string[],
  minSeatNumber?: number,
  maxSeatNumber?: number
): string[] {
  const orderedRows = preferredRows && preferredRows.length > 0
    ? preferredRows.map((row) => row.toUpperCase())
    : Array.from(
        new Set(
          seats
            .map((seat) => seat.row)
            .sort((left, right) => left.localeCompare(right))
        )
      ).slice(0, topRowCount);

  const groups: string[] = [];

  for (const row of orderedRows) {
    const rowSeats = seats
      .filter((seat) => {
        if (seat.row !== row) {
          return false;
        }

        if (minSeatNumber !== undefined && seat.seatNumber < minSeatNumber) {
          return false;
        }

        if (maxSeatNumber !== undefined && seat.seatNumber > maxSeatNumber) {
          return false;
        }

        return true;
      })
      .sort((left, right) => left.seatNumber - right.seatNumber);

    for (let index = 0; index <= rowSeats.length - adjacentSeatCount; index += 1) {
      const candidate = rowSeats.slice(index, index + adjacentSeatCount);
      const isAdjacent = candidate.every((seat, candidateIndex) => {
        if (candidateIndex === 0) {
          return true;
        }

        return seat.seatNumber === candidate[candidateIndex - 1].seatNumber + 1;
      });

      if (isAdjacent) {
        groups.push(candidate.map((seat) => seat.label).join(" + "));
      }
    }
  }

  return Array.from(new Set(groups));
}

async function getBrowser(executablePath: string): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      executablePath,
      channel: "chrome",
      headless: true,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--no-first-run",
        "--disable-dev-shm-usage"
      ]
    });
  }

  return browserPromise;
}

async function getContext(target: WatchTarget, executablePath: string): Promise<BrowserContext> {
  const key = target.provider;

  if (!contextPromises.has(key)) {
    contextPromises.set(
      key,
      (async () => {
        const browser = await getBrowser(executablePath);
        return browser.newContext({
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
          locale: "en-US",
          viewport: { width: 1440, height: 1100 },
                extraHTTPHeaders: {
            "accept-language": "en-US,en;q=0.9",
            referer:
              target.provider === "amc"
                ? "https://www.amctheatres.com/"
                : target.provider === "ticketnew"
                ? "https://ticketnew.com/"
                : target.provider === "district"
                ? "https://www.district.in/"
                : "https://www.cinemark.com/"
          }
        });
      })()
    );
  }

  return contextPromises.get(key)!;
}

async function loadPageHtml(
  target: WatchTarget,
  timeoutMs: number,
  executablePath: string
): Promise<string> {
  const context = await getContext(target, executablePath);
  const page = await context.newPage();

  try {
    await page.goto(target.url, {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs
    });

    const title = await page.title();
    if (title.toLowerCase().includes("too many requests")) {
      throw new RateLimitError(429);
    }

    await waitForReadyState(page, target, timeoutMs);

    const content = await page.content();
    if (content.toLowerCase().includes("too many requests")) {
      throw new RateLimitError(429);
    }

    return content;
  } finally {
    await page.close();
  }
}

async function waitForReadyState(page: Page, target: WatchTarget, timeoutMs: number): Promise<void> {
  if (target.provider === "ticketnew" || target.provider === "district") {
    await page.waitForSelector("body", { timeout: Math.min(timeoutMs, 5_000) });
    return;
  }

  try {
    await page.waitForSelector(
      "#ticketSeatMapSeats, button[available='True'], .seatUnavailable, [role='gridcell'] input[aria-label]",
      {
      timeout: timeoutMs
      }
    );
  } catch {
    const bodyText = (await page.locator("body").innerText().catch(() => "")).toLowerCase();
    if (bodyText.includes("too many requests")) {
      throw new RateLimitError(429);
    }
  }
}

export async function checkAvailability(
  target: WatchTarget,
  timeoutMs: number,
  appConfig: Pick<AppConfig, "browserExecutablePath">
): Promise<CheckResult> {
  const html = await loadPageHtml(target, timeoutMs, appConfig.browserExecutablePath);
  const $ = cheerio.load(html);
  const checkedAt = new Date().toISOString();

  if (target.provider === "ticketnew" || target.provider === "district") {
    return checkTicketNewAvailability(target, $, checkedAt);
  }

  const topRowCount = target.availability.topRowCount ?? 5;
  const adjacentSeatCount = target.availability.adjacentSeatCount ?? 2;
  const preferredRows = target.availability.preferredRows?.map((row) => row.toUpperCase());
  const minSeatNumber = target.availability.minSeatNumber;
  const maxSeatNumber = target.availability.maxSeatNumber;
  const selectors = Array.from(new Set(getProviderSeatSelectors(target)));

  for (const selector of selectors) {
    const matches = $(selector);

    if (matches.length === 0) {
      continue;
    }

    if (target.availability.keywords.length === 0) {
      const parsedSeats = matches
        .toArray()
        .map((element) => parseSeat(element, $))
        .filter((value): value is ParsedSeat => Boolean(value));
      const adjacentGroups = findAdjacentSeatGroups(
        parsedSeats,
        topRowCount,
        adjacentSeatCount,
        preferredRows,
        minSeatNumber,
        maxSeatNumber
      );
      const availableSeats = parsedSeats.map((seat) => seat.label);

      return {
        target,
        available: adjacentGroups.length > 0,
        availableSeats,
        availableSeatGroups: adjacentGroups,
        matchedSelector: selector,
        details:
          adjacentSeatCount <= 1
            ? adjacentGroups.length > 0
              ? `Found ${adjacentGroups.length} seat(s) in rows ${
                  preferredRows?.join(", ") ?? `top ${topRowCount} rows`
                }${
                  minSeatNumber !== undefined && maxSeatNumber !== undefined
                    ? ` and seat range ${minSeatNumber}-${maxSeatNumber}`
                    : ""
                }`
              : `No seat found in rows ${
                  preferredRows?.join(", ") ?? `top ${topRowCount} rows`
                }${
                  minSeatNumber !== undefined && maxSeatNumber !== undefined
                    ? ` and seat range ${minSeatNumber}-${maxSeatNumber}`
                    : ""
                }`
            : adjacentGroups.length > 0
            ? `Found ${adjacentGroups.length} adjacent seat group(s) in rows ${
                preferredRows?.join(", ") ?? `top ${topRowCount} rows`
              }${
                minSeatNumber !== undefined && maxSeatNumber !== undefined
                  ? ` and seat range ${minSeatNumber}-${maxSeatNumber}`
                  : ""
              }`
            : `No adjacent ${adjacentSeatCount}-seat group found in rows ${
                preferredRows?.join(", ") ?? `top ${topRowCount} rows`
              }${
                minSeatNumber !== undefined && maxSeatNumber !== undefined
                  ? ` and seat range ${minSeatNumber}-${maxSeatNumber}`
                  : ""
              }`,
        checkedAt
      };
    }

    for (const keyword of target.availability.keywords) {
      const loweredKeyword = keyword.toLowerCase();
      const matchingElement = matches.toArray().find((element) => {
        const node = $(element);
        const haystacks = [
          node.text(),
          node.attr("class") ?? "",
          node.attr("aria-label") ?? "",
          node.attr("title") ?? "",
          $.html(element)
        ];

        return haystacks.some((value) => value.toLowerCase().includes(loweredKeyword));
      });

      if (matchingElement) {
        const availableSeats = [extractSeatLabel(matchingElement, $)].filter(
          (value): value is string => Boolean(value)
        );

        return {
          target,
          available: true,
          availableSeats,
          availableSeatGroups: availableSeats,
          matchedSelector: selector,
          matchedKeyword: keyword,
          details: `Matched selector "${selector}" with keyword "${keyword}"`,
          checkedAt
        };
      }
    }
  }

  if (hasSeatMapMarkup(target, $)) {
    return {
      target,
      available: false,
      availableSeats: [],
      availableSeatGroups: [],
      details: "Seat map loaded, but no available seats were detected on the page",
      checkedAt
    };
  }

  return {
    target,
    available: false,
    availableSeats: [],
    availableSeatGroups: [],
    details: "No selector/keyword combination matched the current page",
    checkedAt
  };
}
