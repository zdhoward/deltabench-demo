/**
 * DST-correct zone handling for naive timestamps: converts a wall time
 * in an IANA zone to the UTC instant, with no dependency. Two-pass
 * Intl offset iteration: guess the instant, measure the zone's offset
 * at that guess, adjust, repeat until stable.
 */

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(instant);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant of a wall time (`wall` carries UTC fields) in
 * `timeZone`. Correct across DST transitions. */
export function zonedWallTimeToUtc(wall: Date, timeZone: string): Date {
  const wallMs = Math.floor(wall.getTime() / 1000) * 1000;
  let guess = wallMs;
  for (let i = 0; i < 3; i++) {
    const offset = zoneOffsetMs(new Date(guess), timeZone);
    const next = wallMs - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}
