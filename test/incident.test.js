import { test } from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  newIncident, recordFact, markSent, unmarkSent, evaluate, normalizeFact, normalizeProfile,
  dueAlerts, withAlerted, InputError, FACTS,
} from '../src/incident.js';
import { OBLIGATIONS as O } from '../src/engine/engine.js';

const NOW = new Date('2026-12-15T12:00:00Z');
const H = 3600000;
const PROFILE = normalizeProfile({ gdprController: true, nis2Entity: true, doraFinancialEntity: true, timeZone: 'Europe/Dublin' });
const fresh = (hoursAgo = 1) => newIncident({ issueKey: 'INC-1', createdAt: new Date(NOW - hoursAgo * H), actor: 'acc-1' }, NOW);

test('a new incident starts its clock at the creation time and logs who started it', () => {
  const s = fresh(2);
  assert.equal(s.facts.awareAt, new Date(NOW - 2 * H).toISOString());
  assert.equal(s.audit[0].actor, 'acc-1');
  assert.equal(s.audit[0].what, 'clock-started');
});

test('facts are validated: unknown names, bad values and future times are refused', () => {
  assert.throws(() => normalizeFact('favouriteColour', 'red', NOW), InputError);
  assert.throws(() => normalizeFact('personalData', 'maybe', NOW), InputError);
  assert.throws(() => normalizeFact('riskToIndividuals', 'extreme', NOW), InputError);
  assert.throws(() => normalizeFact('affectedIndividuals', '-3', NOW), InputError);
  assert.throws(() => normalizeFact('affectedIndividuals', '2.5', NOW), InputError);
  assert.throws(() => normalizeFact('doraMajorClassifiedAt', new Date(NOW.getTime() + H).toISOString(), NOW), /future/);
  assert.throws(() => normalizeFact('awareAt', '', NOW), /cannot be cleared/);
  assert.equal(normalizeFact('personalData', 'YES', NOW), true);
  assert.equal(normalizeFact('personalData', false, NOW), false);
  assert.equal(normalizeFact('personalData', 'unknown', NOW), null);
  assert.equal(normalizeFact('affectedIndividuals', '1200', NOW), 1200);
});

test('every fact change is logged, and "unknown" clears the fact', () => {
  let s = recordFact(fresh(), 'personalData', 'yes', 'acc-2', NOW);
  assert.equal(s.facts.personalData, true);
  s = recordFact(s, 'personalData', 'unknown', 'acc-3', NOW);
  assert.equal('personalData' in s.facts, false);
  assert.equal(s.audit.length, 3);
  assert.deepEqual(s.audit.map((a) => a.actor), ['acc-1', 'acc-2', 'acc-3']);
});

test('state updates never mutate the previous state (safe to retry a failed save)', () => {
  const s = fresh();
  const before = JSON.stringify(s);
  recordFact(s, 'personalData', 'yes', 'a', NOW);
  markSent(s, O.GDPR_SA, null, 'a', NOW);
  assert.equal(JSON.stringify(s), before);
});

test('mark sent stops a clock, starts the next one, and undo restores it', () => {
  let s = recordFact(fresh(1), 'doraMajor', 'yes', 'a', NOW);
  s = recordFact(s, 'doraMajorClassifiedAt', new Date(NOW - 0.5 * H).toISOString(), 'a', NOW);
  s = markSent(s, O.DORA_INITIAL, null, 'a', NOW);
  let r = evaluate(s, PROFILE, NOW);
  assert.equal(r.obligations.find((o) => o.id === O.DORA_INITIAL).status, 'done');
  assert.equal(r.obligations.find((o) => o.id === O.DORA_INTERMEDIATE).status, 'running');
  s = unmarkSent(s, O.DORA_INITIAL, 'a', NOW);
  r = evaluate(s, PROFILE, NOW);
  assert.equal(r.obligations.find((o) => o.id === O.DORA_INITIAL).status, 'running');
  assert.equal(r.obligations.find((o) => o.id === O.DORA_INTERMEDIATE).status, 'waiting');
  assert.throws(() => unmarkSent(s, O.DORA_INITIAL, 'a', NOW), InputError);
  assert.throws(() => markSent(s, 'not-a-notice', null, 'a', NOW), InputError);
});

test('profile: bad time zones and bank holidays are refused; holidays are sorted and de-duplicated', () => {
  assert.throws(() => normalizeProfile({ timeZone: 'Mars/Olympus' }), InputError);
  assert.throws(() => normalizeProfile({ bankHolidays: '25/12/2026' }), InputError);
  const p = normalizeProfile({ gdprController: 'true', bankHolidays: '2026-12-26\n2026-12-25, 2026-12-26' });
  assert.equal(p.gdprController, true);
  assert.equal(p.secRegistrant, false);
  assert.deepEqual(p.bankHolidays, ['2026-12-25', '2026-12-26']);
  assert.equal(p.timeZone, 'UTC');
});

test('escalation: nothing early, one alert in the last quarter, one when overdue, never twice', () => {
  const profile = normalizeProfile({ gdprController: true });
  const s0 = newIncident({ issueKey: 'INC-9', createdAt: '2026-12-10T00:00:00Z', actor: 'a' }, new Date('2026-12-10T00:00:00Z'));
  assert.equal(dueAlerts(s0, profile, new Date('2026-12-11T00:00:00Z')).length, 0); // 48h of 72h left
  const atQuarter = new Date('2026-12-12T07:00:00Z'); // 17h left
  const a1 = dueAlerts(s0, profile, atQuarter);
  assert.equal(a1.length, 1);
  assert.equal(a1[0].level, 'quarter');
  const s1 = withAlerted(s0, a1.map((a) => a.key), atQuarter);
  assert.equal(dueAlerts(s1, profile, new Date('2026-12-12T08:00:00Z')).length, 0);
  const late = dueAlerts(s1, profile, new Date('2026-12-13T01:00:00Z'));
  assert.equal(late.length, 1);
  assert.equal(late[0].level, 'overdue');
  const s2 = withAlerted(s1, late.map((a) => a.key));
  assert.equal(dueAlerts(s2, profile, new Date('2026-12-14T00:00:00Z')).length, 0);
  const sent = markSent(s0, O.GDPR_SA, '2026-12-12T00:00:00Z', 'a', new Date('2026-12-12T00:00:00Z'));
  assert.equal(dueAlerts(sent, profile, new Date('2026-12-14T00:00:00Z')).length, 0);
});

test('escalation re-alerts when the due time moves (a corrected aware time is a new deadline)', () => {
  const profile = normalizeProfile({ gdprController: true });
  const t = new Date('2026-12-12T07:00:00Z');
  let s = newIncident({ issueKey: 'INC-9', createdAt: '2026-12-10T00:00:00Z', actor: 'a' }, new Date('2026-12-10T00:00:00Z'));
  s = withAlerted(s, dueAlerts(s, profile, t).map((a) => a.key), t);
  s = recordFact(s, 'awareAt', '2026-12-09T22:00:00Z', 'a', t);
  assert.equal(dueAlerts(s, profile, t).length, 1);
});

test('property: any sequence of valid actions keeps a consistent, fully audited state', () => {
  const keys = Object.keys(FACTS).filter((k) => FACTS[k].type === 'tri');
  const action = fc.oneof(
    fc.record({ kind: fc.constant('fact'), key: fc.constantFrom(...keys), value: fc.constantFrom('yes', 'no', 'unknown') }),
    fc.record({ kind: fc.constant('sent'), id: fc.constantFrom(...Object.values(O)) }),
  );
  fc.assert(fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
    let s = fresh(5);
    let n = 1;
    for (const a of actions) {
      s = a.kind === 'fact' ? recordFact(s, a.key, a.value, 'p', NOW) : markSent(s, a.id, null, 'p', NOW);
      n += 1;
    }
    assert.equal(s.audit.length, n);
    const r = evaluate(s, normalizeProfile({ gdprController: true, nis2Entity: true, doraFinancialEntity: true, secRegistrant: true, hipaaCoveredEntity: true }), NOW);
    for (const o of r.obligations) {
      assert.ok(['running', 'overdue', 'waiting', 'asap', 'done', 'done_late'].includes(o.status));
      if (o.dueAt && o.startEvent) assert.ok(new Date(o.dueAt) >= new Date(o.startEvent.at));
    }
  }), { numRuns: 500 });
});
