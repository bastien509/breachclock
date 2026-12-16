import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newIncident, recordFact, previewFact, previewOpenQuestions, evaluate } from '../src/incident.js';

const NOW = new Date('2026-12-16T04:00:00Z');
const AWARE = '2026-12-16T03:00:00Z';
const EU = { gdprController: true, nis2Entity: true, doraFinancialEntity: true, timeZone: 'Europe/Dublin', bankHolidays: [] };
const base = () => recordFact(newIncident({ issueKey: 'INC-9', createdAt: AWARE, actor: 'u1' }, NOW), 'awareAt', AWARE, 'u1', NOW);

test('No personal data stops both GDPR notices and changes nothing else', () => {
  const p = previewFact(base(), EU, 'personalData', 'no', NOW);
  assert.ok(p.stopped.length >= 1);
  assert.ok(p.stopped.every((o) => o.regime === 'GDPR'));
  assert.equal(p.started.length, 0);
});

test('Answering yes to a question whose clock already runs changes nothing', () => {
  const p = previewFact(base(), EU, 'nis2Significant', 'yes', NOW);
  assert.equal(p.unchanged, true);
});

test('NIS2 not significant stops every NIS2 notice', () => {
  const p = previewFact(base(), EU, 'nis2Significant', 'no', NOW);
  assert.ok(p.stopped.length >= 2);
  assert.ok(p.stopped.every((o) => o.regime === 'NIS2'));
});

test('A preview never changes the stored state', () => {
  const s = base();
  const snapshot = JSON.stringify(s);
  previewFact(s, EU, 'doraMajor', 'no', NOW);
  previewOpenQuestions(s, EU, NOW);
  assert.equal(JSON.stringify(s), snapshot);
});

test('Preview equals what recording the answer actually does', () => {
  for (const [key, v] of [['personalData', 'no'], ['nis2Significant', 'no'], ['doraMajor', 'no'], ['riskToIndividuals', 'unlikely'], ['riskToIndividuals', 'high']]) {
    const s = base();
    const p = previewFact(s, EU, key, v, NOW);
    const live = (st) => new Set(evaluate(st, EU, NOW).obligations.filter((o) => ['running', 'overdue', 'asap'].includes(o.status)).map((o) => o.id));
    const before = live(s);
    const after = live(recordFact(s, key, v, 'u1', NOW));
    for (const o of p.stopped) assert.ok(before.has(o.id) && !after.has(o.id), `${key}=${v} stopped ${o.id}`);
    for (const o of p.started) assert.ok(!before.has(o.id) && after.has(o.id), `${key}=${v} started ${o.id}`);
    const expectedStops = [...before].filter((id) => !after.has(id)).length;
    assert.equal(p.stopped.length, expectedStops, `${key}=${v}`);
  }
});

test('Only open questions for laws in the profile are previewed', () => {
  const s = recordFact(base(), 'personalData', 'yes', 'u1', NOW);
  const all = previewOpenQuestions(s, { ...EU, doraFinancialEntity: false }, NOW);
  assert.ok(!('personalData' in all));
  assert.ok(!('doraMajor' in all));
  assert.ok('nis2Significant' in all);
  assert.ok(!('secMaterial' in all));
});

test('A bad value is refused, not previewed', () => {
  assert.throws(() => previewFact(base(), EU, 'personalData', 'maybe', NOW));
  assert.throws(() => previewFact(base(), EU, 'notAFact', 'yes', NOW));
});

test('DORA not major removes the DORA notices that were waiting', () => {
  const p = previewFact(base(), EU, 'doraMajor', 'no', NOW);
  assert.ok(p.dropped.length >= 1);
  assert.ok(p.dropped.every((o) => o.regime === 'DORA'));
  assert.equal(p.unchanged, false);
});
