import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeObligations, secDueDate, OBLIGATIONS as O } from '../src/engine/engine.js';
import { usFederalHolidays } from '../src/engine/calendar.js';

const H = 3600 * 1000;
const find = (r, id) => r.obligations.find((o) => o.id === id);
const at = (s) => new Date(s).toISOString();

const EU = { gdprController: true, timeZone: 'Europe/Dublin' };

test('GDPR: 72 hours from awareness, cited', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:14:00Z', profile: EU, facts: { personalData: true, riskToIndividuals: 'risk' } }, '2026-12-10T10:00:00Z');
  const o = find(r, O.GDPR_SA);
  assert.equal(o.dueAt, at('2026-12-13T09:14:00Z'));
  assert.equal(o.status, 'running');
  assert.match(o.source.law, /Article 33/);
  assert.equal(find(r, O.GDPR_SUBJECTS), undefined);
});

test('GDPR: unknown facts still start the clock, with a note', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:14:00Z', profile: EU }, '2026-12-10T10:00:00Z');
  const o = find(r, O.GDPR_SA);
  assert.ok(o);
  assert.ok(o.notes.some((n) => /not confirmed/.test(n)));
});

test('GDPR: high risk adds the data subject notice with no fixed hour limit', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:14:00Z', profile: EU, facts: { personalData: true, riskToIndividuals: 'high' } });
  const o = find(r, O.GDPR_SUBJECTS);
  assert.equal(o.dueAt, null);
  assert.equal(o.status, 'asap');
});

test('GDPR: unlikely risk is skipped with the reason', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:14:00Z', profile: EU, facts: { personalData: true, riskToIndividuals: 'unlikely' } });
  assert.equal(find(r, O.GDPR_SA), undefined);
  assert.ok(r.skipped.some((s) => s.regime === 'GDPR' && /33\(5\)/.test(s.reason)));
});

test('NIS2: 24h early warning, 72h notification, final waits for the notification', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:00:00Z', profile: { nis2Entity: 'essential', timeZone: 'Europe/Berlin' } });
  assert.equal(find(r, O.NIS2_EARLY).dueAt, at('2026-12-11T09:00:00Z'));
  assert.equal(find(r, O.NIS2_NOTIFICATION).dueAt, at('2026-12-13T09:00:00Z'));
  assert.equal(find(r, O.NIS2_FINAL).status, 'waiting');
});

test('NIS2: final report one calendar month after the notification, same wall clock', () => {
  const r = computeObligations({
    awareAt: '2026-12-10T09:00:00Z',
    profile: { nis2Entity: 'important', timeZone: 'Europe/Berlin' },
    submissions: { [O.NIS2_NOTIFICATION]: '2027-01-31T15:00:00Z' },
  });
  // Jan 31 16:00 Berlin + 1 month clamps to Feb 28 16:00 Berlin = 15:00 UTC.
  assert.equal(find(r, O.NIS2_FINAL).dueAt, at('2027-02-28T15:00:00Z'));
});

test('NIS2: trust service providers get 24 hours for the notification', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:00:00Z', profile: { nis2Entity: 'essential', nis2TrustService: true } });
  assert.equal(find(r, O.NIS2_NOTIFICATION).dueAt, at('2026-12-11T09:00:00Z'));
});

const DORA = { doraFinancialEntity: true, timeZone: 'Europe/Dublin' };

test('DORA: waits for the major classification', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:00:00Z', profile: DORA });
  assert.equal(find(r, O.DORA_INITIAL).status, 'waiting');
});

test('DORA: classified early, 4 hours from classification', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:00:00Z', profile: DORA, facts: { doraMajorClassifiedAt: '2026-12-10T11:00:00Z' } });
  assert.equal(find(r, O.DORA_INITIAL).dueAt, at('2026-12-10T15:00:00Z'));
});

test('DORA: classified at hour 22, the 24 hour cap wins', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:00:00Z', profile: DORA, facts: { doraMajorClassifiedAt: '2026-12-11T07:00:00Z' } });
  assert.equal(find(r, O.DORA_INITIAL).dueAt, at('2026-12-11T09:00:00Z'));
});

test('DORA: classified after 24 hours, 4 hours from classification (Article 5(2))', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:00:00Z', profile: DORA, facts: { doraMajorClassifiedAt: '2026-12-11T15:00:00Z' } });
  const o = find(r, O.DORA_INITIAL);
  assert.equal(o.dueAt, at('2026-12-11T19:00:00Z'));
  assert.match(o.source.law, /5\(2\)/);
});

test('DORA: deadline on a Saturday moves to noon Monday, but not for banks', () => {
  // Saturday 2026-12-12 10:00 Dublin.
  const facts = { doraMajorClassifiedAt: '2026-12-12T06:00:00Z' };
  const r = computeObligations({ awareAt: '2026-12-12T05:00:00Z', profile: DORA, facts });
  const o = find(r, O.DORA_INITIAL);
  assert.equal(o.dueAt, at('2026-12-12T10:00:00Z'));
  assert.equal(o.graceUntil, at('2026-12-14T12:00:00Z'));
  const bank = computeObligations({ awareAt: '2026-12-12T05:00:00Z', profile: { ...DORA, doraStrictEntity: true }, facts });
  assert.equal(find(bank, O.DORA_INITIAL).graceUntil, null);
});

test('DORA: bank holidays configured by the admin also move the deadline', () => {
  // Friday 2026-12-25 is a bank holiday in Ireland; Saturday and Sunday follow, Monday 28 also a holiday.
  const r = computeObligations({
    awareAt: '2026-12-25T08:00:00Z',
    profile: { ...DORA, bankHolidays: ['2026-12-25', '2026-12-28'] },
    facts: { doraMajorClassifiedAt: '2026-12-25T09:00:00Z' },
  });
  assert.equal(find(r, O.DORA_INITIAL).graceUntil, at('2026-12-29T12:00:00Z'));
});

test('DORA: intermediate 72h after initial, final 1 month after intermediate', () => {
  const r = computeObligations({
    awareAt: '2026-12-10T09:00:00Z',
    profile: { ...DORA, doraStrictEntity: true },
    facts: { doraMajorClassifiedAt: '2026-12-10T10:00:00Z' },
    submissions: { [O.DORA_INITIAL]: '2026-12-10T13:00:00Z', [O.DORA_INTERMEDIATE]: '2026-12-12T09:00:00Z' },
  });
  assert.equal(find(r, O.DORA_INTERMEDIATE).dueAt, at('2026-12-13T13:00:00Z'));
  assert.equal(find(r, O.DORA_INTERMEDIATE).status, 'done');
  assert.equal(find(r, O.DORA_FINAL).dueAt, at('2027-01-12T09:00:00Z'));
});

test('SEC: determined on a Thursday, four business days later at 17:30 ET', () => {
  // Thu 2026-12-10 -> Fri 11, Mon 14, Tue 15, Wed 16.
  assert.equal(secDueDate('2026-12-10T15:00:00Z').toISOString(), at('2026-12-16T22:30:00Z'));
});

test('SEC: determined on a Saturday, the first business day counts as day one', () => {
  // Sat 2026-12-12 -> Mon 14 (day 1), 15, 16, Thu 17.
  assert.equal(secDueDate('2026-12-12T15:00:00Z').toISOString(), at('2026-12-17T22:30:00Z'));
});

test('SEC: federal holidays are skipped (Christmas 2026 is a Friday)', () => {
  // Wed 2026-12-23 -> Thu 24, (Fri 25 holiday), Mon 28, Tue 29, Wed 30.
  assert.equal(secDueDate('2026-12-23T15:00:00Z').toISOString(), at('2026-12-30T22:30:00Z'));
});

test('SEC: observed holidays (Juneteenth 2027 falls on Saturday, observed Friday)', () => {
  assert.ok(usFederalHolidays(2027).has('2027-06-18'));
  assert.ok(usFederalHolidays(2026).has('2026-11-26')); // Thanksgiving
});

test('SEC: Attorney General delay pushes the date', () => {
  const r = computeObligations({ awareAt: '2026-12-10T09:00:00Z', profile: { secRegistrant: true }, facts: { secMaterialDeterminedAt: '2026-12-10T15:00:00Z', secAttorneyGeneralDelayDays: 30 } });
  assert.equal(find(r, O.SEC_8K).dueAt, at('2027-01-15T22:30:00Z'));
});

test('HIPAA: 60 calendar days from discovery; 500+ adds HHS and media', () => {
  const r = computeObligations({
    awareAt: '2026-12-10T15:00:00Z',
    profile: { hipaaCoveredEntity: true },
    facts: { phi: true, affectedIndividuals: 1200, maxResidentsInOneState: 800 },
  });
  const due = at('2027-02-09T04:59:59Z'); // Feb 8 2027 23:59:59 ET
  assert.equal(find(r, O.HIPAA_INDIVIDUALS).dueAt, due);
  assert.equal(find(r, O.HIPAA_MEDIA).dueAt, due);
  assert.equal(find(r, O.HIPAA_HHS).dueAt, due);
});

test('HIPAA: under 500 people, HHS log is due 60 days after the year ends', () => {
  const r = computeObligations({
    awareAt: '2026-12-10T15:00:00Z',
    profile: { hipaaCoveredEntity: true },
    facts: { phi: true, affectedIndividuals: 40, maxResidentsInOneState: 40 },
  });
  assert.equal(find(r, O.HIPAA_HHS).dueAt, at('2027-03-02T04:59:59Z')); // Mar 1 2027 end of day ET
  assert.equal(find(r, O.HIPAA_MEDIA), undefined);
});

test('statuses: overdue and sent late', () => {
  const inc = { awareAt: '2026-12-10T09:00:00Z', profile: EU, facts: { personalData: true, riskToIndividuals: 'risk' } };
  assert.equal(find(computeObligations(inc, '2026-12-14T00:00:00Z'), O.GDPR_SA).status, 'overdue');
  const sent = { ...inc, submissions: { [O.GDPR_SA]: '2026-12-13T10:00:00Z' } };
  assert.equal(find(computeObligations(sent), O.GDPR_SA).status, 'done_late');
});

test('nextDue picks the most urgent open clock', () => {
  const r = computeObligations({
    awareAt: '2026-12-10T09:00:00Z',
    profile: { ...EU, nis2Entity: 'essential', ...DORA },
    facts: { personalData: true, riskToIndividuals: 'risk', doraMajorClassifiedAt: '2026-12-10T10:00:00Z' },
  }, '2026-12-10T09:30:00Z');
  assert.equal(r.nextDue.id, O.DORA_INITIAL);
  assert.equal(r.nextDue.msLeft, 4.5 * H);
});

test('awareAt is required', () => {
  assert.throws(() => computeObligations({}), /awareAt/);
});

test('HIPAA boundaries: exactly 500 people is "500 or more" for HHS; media needs more than 500 in one state', () => {
  const run = (n, s) => computeObligations({ awareAt: '2026-12-10T15:00:00Z', profile: { hipaaCoveredEntity: true }, facts: { phi: true, affectedIndividuals: n, maxResidentsInOneState: s } });
  assert.equal(find(run(500, 500), O.HIPAA_HHS).title, 'Notify the HHS Secretary');
  assert.equal(find(run(499, 499), O.HIPAA_HHS).title, 'Log it and report to HHS');
  assert.equal(find(run(500, 500), O.HIPAA_MEDIA), undefined);
  assert.ok(find(run(501, 501), O.HIPAA_MEDIA));
});
