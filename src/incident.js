// Incident state for Breach Clock: the facts that start each legal clock, who recorded them,
// and an append-only audit trail. Pure functions, so they are tested without Forge.
import { computeObligations, OBLIGATIONS } from './engine/engine.js';

const TRI = ['yes', 'no', 'unknown'];

/** Every fact the panel, Rovo and MCP can record. Anything else is refused. */
export const FACTS = {
  awareAt: { type: 'time', label: 'Became aware' },
  personalData: { type: 'tri', label: 'Personal data affected' },
  riskToIndividuals: { type: 'enum', values: ['unlikely', 'risk', 'high', 'unknown'], label: 'Risk to people' },
  nis2Significant: { type: 'tri', label: 'Significant incident (NIS2)' },
  doraMajor: { type: 'tri', label: 'Major ICT incident (DORA)' },
  doraMajorClassifiedAt: { type: 'time', label: 'Classified as major (DORA)' },
  secMaterial: { type: 'tri', label: 'Material (SEC)' },
  secMaterialDeterminedAt: { type: 'time', label: 'Materiality determined (SEC)' },
  secAttorneyGeneralDelayDays: { type: 'int', min: 0, max: 120, label: 'Attorney General delay, days (SEC)' },
  phi: { type: 'tri', label: 'Protected health information (HIPAA)' },
  hipaaDiscoveredAt: { type: 'time', label: 'Discovered (HIPAA)' },
  affectedIndividuals: { type: 'int', min: 0, max: 1e10, label: 'People affected' },
  maxResidentsInOneState: { type: 'int', min: 0, max: 1e10, label: 'Most people in one U.S. state' },
};

export const PROFILE_FIELDS = {
  gdprController: 'bool', nis2Entity: 'bool', nis2TrustService: 'bool', doraFinancialEntity: 'bool',
  doraStrictEntity: 'bool', secRegistrant: 'bool', hipaaCoveredEntity: 'bool', timeZone: 'tz', bankHolidays: 'dates',
};

const OBLIGATION_IDS = new Set(Object.values(OBLIGATIONS));
const MAX_AUDIT = 500;

export class InputError extends Error {}

function parseTime(v, now) {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new InputError('Not a valid date and time.');
  // A legal start in the future is a typo, and it would hide a running clock.
  if (d.getTime() > new Date(now).getTime() + 5 * 60 * 1000) throw new InputError('That time is in the future.');
  if (d.getUTCFullYear() < 2000) throw new InputError('That time is too far in the past.');
  return d.toISOString();
}

/** Turns a raw value from the UI, Rovo or MCP into the stored value, or throws InputError. */
export function normalizeFact(key, raw, now = new Date()) {
  const spec = FACTS[key];
  if (!spec) throw new InputError(`Unknown fact "${key}".`);
  if (raw === null || raw === undefined || raw === '' || raw === 'unknown') {
    if (key === 'awareAt') throw new InputError('The awareness time cannot be cleared: it starts every clock.');
    return null;
  }
  switch (spec.type) {
    case 'time':
      return parseTime(raw, now);
    case 'tri': {
      const v = typeof raw === 'boolean' ? (raw ? 'yes' : 'no') : String(raw).toLowerCase();
      if (!TRI.includes(v)) throw new InputError('Answer yes, no or unknown.');
      return v === 'yes';
    }
    case 'enum': {
      const v = String(raw).toLowerCase();
      if (!spec.values.includes(v)) throw new InputError(`Choose one of: ${spec.values.join(', ')}.`);
      return v;
    }
    case 'int': {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) throw new InputError(`Enter a whole number from ${spec.min} to ${spec.max}.`);
      return n;
    }
    default:
      throw new InputError('Unsupported fact.');
  }
}

export function normalizeProfile(raw = {}) {
  const out = {};
  for (const [k, type] of Object.entries(PROFILE_FIELDS)) {
    const v = raw[k];
    if (type === 'bool') out[k] = v === true || v === 'true';
    if (type === 'tz') {
      const tz = typeof v === 'string' && v ? v : 'UTC';
      try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { throw new InputError(`Unknown time zone "${tz}".`); }
      out[k] = tz;
    }
    if (type === 'dates') {
      const list = Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/);
      const dates = list.map((s) => String(s).trim()).filter(Boolean);
      for (const d of dates) if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new InputError(`Bank holiday "${d}" must look like 2026-12-25.`);
      out[k] = [...new Set(dates)].sort().slice(0, 200);
    }
  }
  return out;
}

export function newIncident({ issueKey, createdAt, actor }, now = new Date()) {
  const at = new Date(now).toISOString();
  const awareAt = createdAt ? new Date(createdAt).toISOString() : at;
  return {
    v: 1,
    issueKey,
    facts: { awareAt },
    submissions: {},
    alerted: {},
    audit: [{ at, actor, what: 'clock-started', detail: `Clock started at ${awareAt} (incident created).` }],
  };
}

function withAudit(state, entry) {
  const audit = [...state.audit, entry];
  return { ...state, audit: audit.length > MAX_AUDIT ? audit.slice(-MAX_AUDIT) : audit };
}

export function recordFact(state, key, raw, actor, now = new Date()) {
  const value = normalizeFact(key, raw, now);
  const facts = { ...state.facts };
  if (value === null) delete facts[key]; else facts[key] = value;
  return withAudit({ ...state, facts }, {
    at: new Date(now).toISOString(), actor, what: 'fact', key, value,
    detail: `${FACTS[key].label}: ${value === null ? 'not known' : value === true ? 'yes' : value === false ? 'no' : value}`,
  });
}

export function markSent(state, obligationId, sentAt, actor, now = new Date()) {
  if (!OBLIGATION_IDS.has(obligationId)) throw new InputError(`Unknown notice "${obligationId}".`);
  const at = sentAt ? parseTime(sentAt, now) : new Date(now).toISOString();
  return withAudit({ ...state, submissions: { ...state.submissions, [obligationId]: at } }, {
    at: new Date(now).toISOString(), actor, what: 'sent', key: obligationId, value: at, detail: `Marked sent at ${at}.`,
  });
}

export function unmarkSent(state, obligationId, actor, now = new Date()) {
  if (!state.submissions[obligationId]) throw new InputError('That notice is not marked as sent.');
  const submissions = { ...state.submissions };
  delete submissions[obligationId];
  return withAudit({ ...state, submissions }, {
    at: new Date(now).toISOString(), actor, what: 'unsent', key: obligationId, detail: 'Sent mark removed.',
  });
}

/** Converts stored facts into what the engine expects (tri-state booleans, aware time). */
export function engineInput(state, profile) {
  const f = { ...state.facts };
  const facts = {
    personalData: f.personalData,
    riskToIndividuals: f.riskToIndividuals,
    nis2Significant: f.nis2Significant,
    doraMajor: f.doraMajor,
    doraMajorClassifiedAt: f.doraMajorClassifiedAt,
    secMaterial: f.secMaterial,
    secMaterialDeterminedAt: f.secMaterialDeterminedAt,
    secAttorneyGeneralDelayDays: f.secAttorneyGeneralDelayDays,
    phi: f.phi,
    hipaaDiscoveredAt: f.hipaaDiscoveredAt,
    affectedIndividuals: f.affectedIndividuals,
    maxResidentsInOneState: f.maxResidentsInOneState,
  };
  return { awareAt: f.awareAt, profile, facts, submissions: state.submissions };
}

export function evaluate(state, profile, now = new Date()) {
  const r = computeObligations(engineInput(state, profile), now);
  const counts = { running: 0, overdue: 0, waiting: 0, asap: 0, done: 0, done_late: 0 };
  for (const o of r.obligations) counts[o.status] = (counts[o.status] || 0) + 1;
  return { ...r, counts, facts: state.facts, now: new Date(now).toISOString() };
}

/**
 * Which obligations need an escalation comment now: under a quarter of their time left, or
 * overdue. Each level is posted once per obligation, so a scheduled run never repeats itself.
 */
export function dueAlerts(state, profile, now = new Date()) {
  const { obligations } = evaluate(state, profile, now);
  const alerts = [];
  for (const o of obligations) {
    if (o.status !== 'running' && o.status !== 'overdue') continue;
    const limit = new Date(o.graceUntil || o.dueAt).getTime();
    const start = new Date(o.startEvent.at).getTime();
    const left = limit - new Date(now).getTime();
    const level = left <= 0 ? 'overdue' : left <= (limit - start) / 4 ? 'quarter' : null;
    if (!level) continue;
    const key = `${o.id}:${level}:${o.dueAt}`;
    if (state.alerted && state.alerted[key]) continue;
    alerts.push({ key, level, obligation: o });
  }
  return alerts;
}

export function withAlerted(state, keys, now = new Date()) {
  const alerted = { ...(state.alerted || {}) };
  for (const k of keys) alerted[k] = new Date(now).toISOString();
  return { ...state, alerted };
}

// ---------------------------------------------------------------- what-if

const LIVE = new Set(['running', 'overdue', 'asap']);

/**
 * What one answer would change, before anyone records it: which notices start, which stop,
 * and which move their due time. Pure, so the panel, Rovo and MCP all show the same answer.
 */
export function previewFact(state, profile, key, raw, now = new Date()) {
  const value = normalizeFact(key, raw, now);
  const before = evaluate(state, profile, now).obligations;
  const after = evaluate({ ...state, facts: { ...state.facts, [key]: value } }, profile, now).obligations;
  const byId = (list) => new Map(list.map((o) => [o.id, o]));
  const b = byId(before);
  const a = byId(after);
  const brief = (o) => ({ id: o.id, regime: o.regime, title: o.title, dueAt: o.graceUntil || o.dueAt || null });
  const started = [];
  const stopped = [];
  const moved = [];
  for (const [id, o] of a) {
    const was = b.get(id);
    const liveNow = LIVE.has(o.status);
    const liveBefore = was ? LIVE.has(was.status) : false;
    if (liveNow && !liveBefore) started.push(brief(o));
    else if (liveNow && liveBefore) {
      const from = was.graceUntil || was.dueAt || null;
      const to = o.graceUntil || o.dueAt || null;
      if (from !== to) moved.push({ ...brief(o), from, to });
    }
  }
  const dropped = [];
  for (const [id, o] of b) {
    const now2 = a.get(id);
    if (LIVE.has(o.status)) {
      if (!now2 || !LIVE.has(now2.status)) stopped.push(brief(o));
    } else if (o.status === 'waiting' && !now2) dropped.push(brief(o));
  }
  const unchanged = !started.length && !stopped.length && !moved.length && !dropped.length;
  return { key, value: raw, started, stopped, moved, dropped, unchanged };
}

/** Choices worth previewing for each open yes/no or risk question that applies to this profile. */
export const PREVIEW_CHOICES = {
  personalData: { regime: 'gdprController', values: ['yes', 'no'] },
  riskToIndividuals: { regime: 'gdprController', values: ['unlikely', 'risk', 'high'] },
  nis2Significant: { regime: 'nis2Entity', values: ['yes', 'no'] },
  doraMajor: { regime: 'doraFinancialEntity', values: ['yes', 'no'] },
  secMaterial: { regime: 'secRegistrant', values: ['yes', 'no'] },
  phi: { regime: 'hipaaCoveredEntity', values: ['yes', 'no'] },
};

/** Every preview the panel needs, for questions that are still unanswered. */
export function previewOpenQuestions(state, profile, now = new Date()) {
  const out = {};
  for (const [key, spec] of Object.entries(PREVIEW_CHOICES)) {
    if (!profile[spec.regime] || state.facts[key] != null) continue;
    out[key] = Object.fromEntries(spec.values.map((v) => [v, previewFact(state, profile, key, v, now)]));
  }
  return out;
}
