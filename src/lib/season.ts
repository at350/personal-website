const SEASONS = ["WINTER", "SPRING", "SUMMER", "FALL"] as const;

/** The cover's dateline, read off the visitor's own clock so it never needs a
    hand edit. Meteorological seasons: winter is December through February,
    spring March through May, and so on. The year is the calendar year, so
    December 2026 is WINTER 2026 and January 2027 is WINTER 2027. */
export function seasonDateline(now: Date = new Date()): string {
  const season = SEASONS[Math.floor(((now.getMonth() + 1) % 12) / 3)];
  return `${season} ${now.getFullYear()}`;
}
