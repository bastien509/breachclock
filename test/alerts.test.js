import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newIncident, recordFact, normalizeProfile, dueAlerts, withAlerted, warnBefore, alertRecipients, isAwareConfirmed, confirmAware } from '../src/incident.js';

const H = 3600000;
const PROFILE = normalizeProfile({ doraFinancialEntity: true, timeZone: 'UTC' });

// ------------------------------------------------------------ warning window

test('short clocks are warned at least 2 hours ahead, long ones in their last quarter', () => {
  assert.equal(warnBefore(4 * H), 2 * H); // DORA initial notification
  assert.equal(warnBefore(72 * H), 18 * H); // GDPR
  assert.equal(warnBefore(2 * H), 1 * H); // a very short window: half of it
});

test("DORA's 4-hour notice warns with 2 hours left, so a five-minute check never jumps straight to overdue", () => {
  const t0 = new Date('2026-12-15T09:00:00Z');
  let s = newIncident({ issueKey: 'INC-1', createdAt: t0, actor: 'a' }, t0);
  s = recordFact(s, 'doraMajor', 'yes', 'a', t0);
  s = recordFact(s, 'doraMajorClassifiedAt', t0.toISOString(), 'a', t0);
  const initial = (now) => dueAlerts(s, PROFILE, now).filter((a) => /dora/.test(a.obligation.id) && a.obligation.dueAt);
  // Find the DORA notice that is running, and check every five minutes across its window.
  const first = dueAlerts(s, PROFILE, new Date(t0.getTime() + 60000));
  assert.equal(first.length, 0, 'nothing right after classification');
  let warnedAt = null;
  for (let m = 5; m <= 6 * 60; m += 5) {
    const now = new Date(t0.getTime() + m * 60000);
    const a = initial(now).find((x) => x.level === 'quarter');
    if (a) { warnedAt = now; s = withAlerted(s, [a.key], now); break; }
  }
  assert.ok(warnedAt, 'a warning went out');
  const ob = dueAlerts(s, PROFILE, new Date(warnedAt.getTime() + 60000));
  assert.equal(ob.filter((a) => a.level === 'quarter').length, 0, 'never twice');
});

// ------------------------------------------------------------ who gets alerted

test('alerts go to the owner team first, else the Teamwork Graph response team, plus the assignee', () => {
  const owner = { name: 'Privacy Office', members: [{ accountId: 'p1', name: 'Pia' }] };
  const responders = { teams: [{ name: 'Security Operations', members: [{ accountId: 's1', name: 'Sam' }, { accountId: 's2', name: 'Sol' }] }] };
  const a = alertRecipients({ owner, responders, assigneeId: 'x1' });
  assert.deepEqual(a.people.map((p) => p.accountId), ['p1', 'x1']);
  assert.match(a.via, /owner team Privacy Office/);
  const b = alertRecipients({ owner: null, responders, assigneeId: 's1' });
  assert.deepEqual(b.people.map((p) => p.accountId), ['s1', 's2']);
  assert.match(b.via, /response team Security Operations/);
  const c = alertRecipients({ owner: null, responders: null, assigneeId: 'x1' });
  assert.deepEqual(c.people.map((p) => p.accountId), ['x1']);
  assert.equal(alertRecipients({}).people.length, 0);
});

test('alerts mention at most five people', () => {
  const owner = { name: 'Big', members: Array.from({ length: 9 }, (_, i) => ({ accountId: `m${i}` })) };
  assert.equal(alertRecipients({ owner, assigneeId: 'z' }).people.length, 5);
});

// ------------------------------------------------------------ awareness time

test('the creation time is only a first guess until someone confirms or corrects it', () => {
  const t0 = new Date('2026-12-15T09:00:00Z');
  const s = newIncident({ issueKey: 'INC-1', createdAt: t0, actor: 'a' }, t0);
  assert.equal(isAwareConfirmed(s), false);
  const confirmed = confirmAware(s, 'b', t0);
  assert.equal(isAwareConfirmed(confirmed), true);
  assert.match(confirmed.audit.at(-1).detail, /Confirmed the awareness time/);
  assert.equal(confirmAware(confirmed, 'b', t0), confirmed, 'confirming twice changes nothing');
  const earlier = recordFact(s, 'awareAt', '2026-12-15T06:30:00Z', 'c', t0);
  assert.equal(isAwareConfirmed(earlier), true);
  assert.equal(earlier.facts.awareAt, '2026-12-15T06:30:00.000Z');
});

test('incidents saved before this change count as confirmed only if the time was recorded', () => {
  const old = { facts: { awareAt: 'x' }, audit: [{ what: 'clock-started' }] };
  assert.equal(isAwareConfirmed(old), false);
  assert.equal(isAwareConfirmed({ ...old, audit: [{ what: 'fact', key: 'awareAt' }] }), true);
});
