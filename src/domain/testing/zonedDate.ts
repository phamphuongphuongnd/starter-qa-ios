/**
 * Jest only: run code as if the phone were in another time zone. `process.env.TZ` set inside a Jest test does not
 * reach Node's own clock (the sandbox has a copy of process.env), so `Date` itself is swapped for a subclass whose
 * local-time methods and local constructor follow an IANA zone through Intl (full ICU: DST rules included).
 *
 *   withZone('America/New_York', () => localDate(new Date(...)), { now: Date.UTC(...) })
 *
 * Covered: new Date() / Date.now() (frozen at `now` when given), new Date(ms | ISO string with offset or Z),
 * new Date(y, m, d, h, mi, s, ms) as local wall time (a time skipped by DST moves forward, a repeated one takes the
 * earlier instant — as the spec says), getFullYear/Month/Date/Day/Hours/Minutes/Seconds, getTimezoneOffset.
 * Not covered: parsing a local date-time string without offset (the app never parses one).
 */
const RealDate = Date;
const formats = new Map<string, Intl.DateTimeFormat>();

interface Wall {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
  wd: number;
}

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function wall(tz: string, t: number): Wall {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    formats.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new RealDate(t))) p[x.type] = x.value;
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), s: Number(p.second), wd: WEEKDAY[p.weekday!]! };
}

/** Minutes east of UTC at instant `t` (Kathmandu +345, Honolulu −600). */
export function zoneOffset(tz: string, t: number): number {
  const base = t - (((t % 1000) + 1000) % 1000);
  const w = wall(tz, base);
  return (RealDate.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - base) / 60000;
}

/** The instant of a local wall time (given as if it were UTC). */
function wallToInstant(tz: string, wallUtc: number): number {
  const before = zoneOffset(tz, wallUtc - 86_400_000);
  const after = zoneOffset(tz, wallUtc + 86_400_000);
  const valid = [before, after].map((o) => wallUtc - o * 60000).filter((c) => wallUtc - zoneOffset(tz, c) * 60000 === c);
  if (valid.length) return Math.min(...valid); // repeated hour: the earlier instant
  return wallUtc - before * 60000; // skipped hour: read with the offset before the change (moves forward)
}

export function zonedDateClass(tz: string, now?: number): DateConstructor {
  class ZonedDate extends RealDate {
    constructor(...a: unknown[]) {
      let t: number;
      if (a.length === 0) t = now ?? RealDate.now();
      else if (a.length === 1) t = a[0] instanceof RealDate ? a[0].getTime() : new RealDate(a[0] as string | number).getTime();
      else {
        const [y, m, d = 1, h = 0, mi = 0, s = 0, ms = 0] = a as number[];
        t = wallToInstant(tz, RealDate.UTC(y!, m!, d, h, mi, s, ms));
      }
      super(t);
    }
    static override now() {
      return now ?? RealDate.now();
    }
    private w() {
      return wall(tz, this.getTime());
    }
    override getFullYear() {
      return this.w().y;
    }
    override getMonth() {
      return this.w().mo - 1;
    }
    override getDate() {
      return this.w().d;
    }
    override getDay() {
      return this.w().wd;
    }
    override getHours() {
      return this.w().h;
    }
    override getMinutes() {
      return this.w().mi;
    }
    override getSeconds() {
      return this.w().s;
    }
    override getTimezoneOffset() {
      return -zoneOffset(tz, this.getTime());
    }
  }
  return ZonedDate as unknown as DateConstructor;
}

/** Runs `fn` with `Date` following `tz` (and frozen at `opts.now` when given); restores the real Date after. */
export function withZone<T>(tz: string, fn: () => T, opts: { now?: number } = {}): T {
  const g = globalThis as { Date: DateConstructor };
  const saved = g.Date;
  g.Date = zonedDateClass(tz, opts.now);
  try {
    const out = fn();
    if (out instanceof Promise) throw new Error('withZone: use withZoneAsync for async code');
    return out;
  } finally {
    g.Date = saved;
  }
}

export async function withZoneAsync<T>(tz: string, fn: () => Promise<T>, opts: { now?: number } = {}): Promise<T> {
  const g = globalThis as { Date: DateConstructor };
  const saved = g.Date;
  g.Date = zonedDateClass(tz, opts.now);
  try {
    return await fn();
  } finally {
    g.Date = saved;
  }
}
