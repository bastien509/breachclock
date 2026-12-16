import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newIncident, recordFact, markSent, withEffect, timelineText } from '../src/incident.js';

const NOW = new Date('2026-12-16T04:00:00Z');
const AWARE = '2026-12-16T01:00:00Z';
const EU = { gdprController: true, nis2Entity: true, doraFinancialEntity: true, timeZone: 'Europe/Dublin', bankHolidays: [] };
const start = () => recordFact(newIncident({ issueKey: 'INC-7', createdAt: AWARE, actor: 'app' }, NOW), 'awareAt', AWARE, 'u1', NOW);

test('A decision is stamped with the notices it changed', () => {
  const s0 = start();
  const s1 = withEffect(s0, recordFact(s0, 'nis2Significant', 'no', 'u2', NOW), EU, NOW);
  const last = s1.audit.at(-1);
  assert.equal(last.key, 'nis2Significant');
  assert.ok(last.effect.stopped.length >= 2);
  assert.ok(last.effect.stopped.every((id) => id.startsWith('nis2-')));
});

test('A decision that changes nothing gets no effect', () => {
  const s0 = start();
  const s1 = withEffect(s0, recordFact(s0, 'personalData', 'yes', 'u2', NOW), EU, NOW);
  assert.equal(s1.audit.at(-1).effect, undefined);
});

test('Marking a notice sent records the follow-up it started', () => {
  let s = start();
  s = withEffect(s, recordFact(s, 'nis2Significant', 'yes', 'u2', NOW), EU, NOW);
  const s2 = withEffect(s, markSent(s, 'nis2-early-warning', null, 'u2', NOW), EU, NOW);
  assert.ok(s2.audit.at(-1).effect?.stopped.includes('nis2-early-warning'));
});

test('The timeline names people, shows effects in order and ends with status and disclaimer', () => {
  let s = start();
  s = withEffect(s, recordFact(s, 'nis2Significant', 'no', 'u2', NOW), EU, NOW);
  const text = timelineText(s, EU, { u1: 'Aoife Byrne', u2: 'Marco Rossi' }, NOW);
  const lines = text.split('\n');
  assert.match(lines[0], /INC-7/);
  assert.ok(lines.some((l) => /Marco Rossi: Significant incident \(NIS2\): no -> stopped NIS2 "Send the early warning"/.test(l)), text);
  assert.ok(text.includes('Status now:'));
  assert.ok(!/done_late|: asap|: waiting/.test(text), text);
  assert.ok(text.includes('NIS2: not applicable'));
  assert.match(lines.at(-1), /Not legal advice/);
  const at = lines.filter((l) => /^\d{4}-/.test(l)).map((l) => l.slice(0, 24));
  assert.deepEqual(at, [...at].sort());
});
