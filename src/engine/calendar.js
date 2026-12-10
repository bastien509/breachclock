// Calendar helpers for Breach Clock. Pure functions, no dependencies, so the same code runs
// inside Forge and in the test suite.
//
// Dates come in two shapes:
//   - an instant: a JS Date (or ISO string) in UTC, used for hour-based clocks (24h, 72h)
//   - a civil date: { y, m, d } in a named time zone, used for day-based rules
//     (business days, "noon of the next working day", calendar months)

const DAY_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;

export function toDate(value) {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${value}`);
  return d;
}

export function addHours(instant, hours) {
  return new Date(toDate(instant).getTime() + hours * HOUR_MS);
}

/** Offset in minutes of `timeZone` at `instant` (east of UTC is positive). */
export function tzOffsetMinutes(instant, timeZone) {
  const d = toDate(instant);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
}

/** The civil date of `instant` in `timeZone`. */
export function civilDate(instant, timeZone) {
  const d = toDate(instant);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/** The instant at which the wall clock in `timeZone` shows civil date `c` at hh:mm:ss. */
export function zonedInstant(c, hh, mm, ss, timeZone) {
  const guess = Date.UTC(c.y, c.m - 1, c.d, hh, mm, ss);
  // Two passes handle offsets that change across the guess (DST edges).
  let t = guess - tzOffsetMinutes(new Date(guess), timeZone) * 60000;
  t = guess - tzOffsetMinutes(new Date(t), timeZone) * 60000;
  return new Date(t);
}

export function civilKey(c) {
  return `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`;
}

export function addCivilDays(c, n) {
  const t = Date.UTC(c.y, c.m - 1, c.d) + n * DAY_MS;
  const d = new Date(t);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

/** 0 = Sunday ... 6 = Saturday */
export function weekday(c) {
  return new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay();
}

export function isWeekend(c) {
  const w = weekday(c);
  return w === 0 || w === 6;
}

function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Add calendar months to an instant, keeping the wall-clock time in `timeZone`.
 * The day is clamped to the end of a shorter month (Jan 31 + 1 month = Feb 28/29).
 */
export function addCalendarMonths(instant, months, timeZone) {
  const d = toDate(instant);
  const c = civilDate(d, timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const total = c.y * 12 + (c.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const day = Math.min(c.d, daysInMonth(y, m));
  return zonedInstant({ y, m, d: day }, get('hour'), get('minute'), get('second'), timeZone);
}

/** Add calendar days to an instant, keeping the wall-clock time in `timeZone`. */
export function addCalendarDays(instant, days, timeZone) {
  const d = toDate(instant);
  const c = addCivilDays(civilDate(d, timeZone), days);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  return zonedInstant(c, get('hour'), get('minute'), get('second'), timeZone);
}

// ---------------------------------------------------------------- US federal holidays
// The days the SEC is closed. 5 U.S.C. 6103 lists the legal public holidays; when one falls on a
// Saturday it is observed the Friday before, on a Sunday the Monday after.

function nthWeekday(y, m, wd, n) {
  const first = weekday({ y, m, d: 1 });
  return { y, m, d: 1 + ((wd - first + 7) % 7) + (n - 1) * 7 };
}

function lastWeekday(y, m, wd) {
  const last = daysInMonth(y, m);
  const lw = weekday({ y, m, d: last });
  return { y, m, d: last - ((lw - wd + 7) % 7) };
}

function observed(c) {
  const w = weekday(c);
  if (w === 6) return addCivilDays(c, -1);
  if (w === 0) return addCivilDays(c, 1);
  return c;
}

export function usFederalHolidays(y) {
  const list = [
    observed({ y, m: 1, d: 1 }), // New Year's Day
    nthWeekday(y, 1, 1, 3), // Birthday of Martin Luther King, Jr.
    nthWeekday(y, 2, 1, 3), // Washington's Birthday
    lastWeekday(y, 5, 1), // Memorial Day
    observed({ y, m: 6, d: 19 }), // Juneteenth
    observed({ y, m: 7, d: 4 }), // Independence Day
    nthWeekday(y, 9, 1, 1), // Labor Day
    nthWeekday(y, 10, 1, 2), // Columbus Day
    observed({ y, m: 11, d: 11 }), // Veterans Day
    nthWeekday(y, 11, 4, 4), // Thanksgiving Day
    observed({ y, m: 12, d: 25 }), // Christmas Day
  ];
  // New Year's Day of the next year can be observed on Dec 31 of this year.
  const nextNewYear = observed({ y: y + 1, m: 1, d: 1 });
  if (nextNewYear.y === y) list.push(nextNewYear);
  return new Set(list.map(civilKey));
}

/** A business-day predicate built from a holiday function and extra closed dates. */
export function businessDayChecker(holidaysForYear, extraClosed = []) {
  const cache = new Map();
  const extra = new Set(extraClosed);
  return (c) => {
    if (isWeekend(c)) return false;
    const key = civilKey(c);
    if (extra.has(key)) return false;
    if (!cache.has(c.y)) cache.set(c.y, holidaysForYear(c.y));
    return !cache.get(c.y).has(key);
  };
}

export const isUsBusinessDay = businessDayChecker(usFederalHolidays);

/** The first business day on or after civil date `c`. */
export function nextBusinessDayOnOrAfter(c, isBusinessDay) {
  let cur = c;
  for (let i = 0; i < 30; i += 1) {
    if (isBusinessDay(cur)) return cur;
    cur = addCivilDays(cur, 1);
  }
  throw new Error('No business day found within 30 days');
}
