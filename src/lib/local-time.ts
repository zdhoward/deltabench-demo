/**
 * Local calendar parts of a UTC instant in an IANA timezone (SPEC F2):
 * DST-correct local date and hour derived at read time — the stored
 * UTC columns are never the user's local day. Formatters are cached
 * per timezone; trade lists call this per row.
 */

export interface LocalParts {
  /** local calendar date, YYYY-MM-DD */
  date: string;
  /** local hour, 0-23 (hourCycle h23 — midnight is 0, not 24) */
  hour: number;
  /** local minute, 0-59 */
  minute: number;
  /** 0 = Sunday … 6 = Saturday */
  dayOfWeek: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  const existing = formatters.get(timeZone);
  if (existing) return existing;
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  formatters.set(timeZone, fmt);
  return fmt;
}

export function localParts(ts: Date, timeZone: string): LocalParts {
  const parts = formatter(timeZone).formatToParts(ts);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  const weekday = WEEKDAYS.indexOf(
    get("weekday").slice(0, 3) as (typeof WEEKDAYS)[number],);
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    dayOfWeek: weekday === -1 ? 0 : weekday,
  };
}
