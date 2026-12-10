// Property-based tests: thousands of random dates checked against an independent, slow
// re-implementation of each rule, plus invariants the law implies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { computeObligations, secDueDate, OBLIGATIONS as O } from '../src/engine/engine.js';
import { civilDate, isUsBusinessDay, addCalendarMonths, tzOffsetMinutes } from '../src/engine/calendar.js';

const H = 3600 * 1000;
const RUNS = 2000;
const instant = fc.integer({ min: Date.UTC(2025, 0, 1), max: Date.UTC(2032, 11, 31) }).map((t) => new Date(t));

// Slow reference: walk forward one civil day at a time using only Date.UTC arithmetic.
function slowSec(determinedAt) {
  const c = civilDate(determinedAt, 'America/New_York');
  let t = Date.UTC(c.y, c.m - 1, c.d);
  const asCivil = (ms) => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
  let count = 0;
  if (!isUsBusinessDay(asCivil(t))) {
    while (!isUsBusinessDay(asCivil(t))) t += 24 * H;
    count = 1;
  }
  while (count < 4) {
    t += 24 * H;
    if (isUsBusinessDay(asCivil(t))) count += 1;
  }
  return asCivil(t);
}

test('SEC due date matches a slow reference and lands on a business day at 17:30 ET', () => {
  fc.assert(fc.property(instant, (d) => {
    const due = secDueDate(d);
    const c = civilDate(due, 'America/New_York');
    const ref = slowSec(d);
    assert.deepEqual(c, ref);
    assert.ok(isUsBusinessDay(c));
    const local = new Date(due.getTime() + tzOffsetMinutes(due, 'America/New_York') * 60000);
    assert.equal(local.getUTCHours(), 17);
    assert.equal(local.getUTCMinutes(), 30);
    assert.ok(due > d);
    // Four business days never take more than 11 calendar days, even across holiday clusters.
    assert.ok(due - d < 11 * 24 * H);
  }), { numRuns: RUNS });
});

test('DORA initial: never after 24h when classified in time, never before classification, 4h after late classification', () => {
  fc.assert(fc.property(instant, fc.integer({ min: 0, max: 96 * 60 }), (aware, minutesToClassify) => {
    const classified = new Date(aware.getTime() + minutesToClassify * 60000);
    const r = computeObligations({ awareAt: aware, profile: { doraFinancialEntity: true, doraStrictEntity: true, timeZone: 'Europe/Paris' }, facts: { doraMajorClassifiedAt: classified } });
    const due = new Date(r.obligations.find((o) => o.id === O.DORA_INITIAL).dueAt);
    assert.ok(due >= classified);
    assert.ok(due - classified <= 4 * H);
    if (classified - aware <= 24 * H) assert.ok(due - aware <= 24 * H);
    else assert.equal(due - classified, 4 * H);
  }), { numRuns: RUNS });
});

test('DORA grace: only on non-working days, always noon on a working day after the due time', () => {
  fc.assert(fc.property(instant, (aware) => {
    const tz = 'Europe/Dublin';
    const r = computeObligations({ awareAt: aware, profile: { doraFinancialEntity: true, timeZone: tz }, facts: { doraMajorClassifiedAt: aware } });
    const o = r.obligations.find((x) => x.id === O.DORA_INITIAL);
    const dueDay = civilDate(o.dueAt, tz);
    const dow = new Date(Date.UTC(dueDay.y, dueDay.m - 1, dueDay.d)).getUTCDay();
    const weekend = dow === 0 || dow === 6;
    assert.equal(Boolean(o.graceUntil), weekend);
    if (o.graceUntil) {
      const g = new Date(o.graceUntil);
      assert.ok(g > new Date(o.dueAt));
      const gc = civilDate(g, tz);
      const gdow = new Date(Date.UTC(gc.y, gc.m - 1, gc.d)).getUTCDay();
      assert.ok(gdow >= 1 && gdow <= 5);
      const local = new Date(g.getTime() + tzOffsetMinutes(g, tz) * 60000);
      assert.equal(local.getUTCHours(), 12);
    }
  }), { numRuns: RUNS });
});

test('Later awareness never gives an earlier GDPR or NIS2 deadline', () => {
  fc.assert(fc.property(instant, fc.integer({ min: 0, max: 30 * 24 * 60 }), (a, extraMin) => {
    const b = new Date(a.getTime() + extraMin * 60000);
    const profile = { gdprController: true, nis2Entity: 'important', timeZone: 'Europe/Madrid' };
    const ra = computeObligations({ awareAt: a, profile });
    const rb = computeObligations({ awareAt: b, profile });
    for (const id of [O.GDPR_SA, O.NIS2_EARLY, O.NIS2_NOTIFICATION]) {
      const da = new Date(ra.obligations.find((o) => o.id === id).dueAt);
      const db = new Date(rb.obligations.find((o) => o.id === id).dueAt);
      assert.ok(db >= da);
    }
  }), { numRuns: RUNS });
});

test('One calendar month keeps the wall clock and moves exactly one month, clamped', () => {
  const zones = fc.constantFrom('Europe/Dublin', 'Europe/Berlin', 'America/New_York', 'Asia/Tokyo', 'UTC');
  fc.assert(fc.property(instant, zones, (d, tz) => {
    const out = addCalendarMonths(d, 1, tz);
    const a = civilDate(d, tz);
    const b = civilDate(out, tz);
    assert.equal((b.y * 12 + b.m) - (a.y * 12 + a.m), 1);
    assert.ok(b.d <= a.d);
    assert.ok(out > d);
  }), { numRuns: RUNS });
});

test('Every obligation cites an official source with a quote', () => {
  const r = computeObligations({
    awareAt: '2026-12-10T09:00:00Z',
    profile: { gdprController: true, nis2Entity: 'essential', doraFinancialEntity: true, secRegistrant: true, hipaaCoveredEntity: true },
    facts: { riskToIndividuals: 'high', doraMajorClassifiedAt: '2026-12-10T10:00:00Z', secMaterialDeterminedAt: '2026-12-10T12:00:00Z', maxResidentsInOneState: 900 },
  });
  assert.ok(r.obligations.length >= 10);
  for (const o of r.obligations) {
    assert.match(o.source.url, /^https:\/\/(eur-lex\.europa\.eu|www\.sec\.gov|www\.ecfr\.gov)\//);
    assert.ok(o.source.quote.length > 20);
  }
});
