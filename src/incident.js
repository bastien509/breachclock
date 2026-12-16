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
    // The creation time is only a first guess: teams often knew earlier. Until someone confirms or
    // corrects it, the panel, the agent and every escalation say so.
    awareConfirmed: false,
    submissions: {},
    alerted: {},
    audit: [{ at, actor, what: 'clock-started', detail: `Clock started at ${awareAt} (incident created; awareness time not confirmed yet).` }],
  };
}

/** True once someone has confirmed or set the awareness time. Older incidents count it as confirmed if it was ever recorded. */
export function isAwareConfirmed(state) {
  if (state.awareConfirmed === true) return true;
  if (state.awareConfirmed === false) return false;
  return (state.audit || []).some((e) => e.what === 'fact' && e.key === 'awareAt');
}

/** Someone confirms that the team became aware when the ticket was created. */
export function confirmAware(state, actor, now = new Date()) {
  if (isAwareConfirmed(state)) return state;
  return withAudit({ ...state, awareConfirmed: true }, {
    at: new Date(now).toISOString(), actor, what: 'fact', key: 'awareConfirmed', value: state.facts.awareAt,
    detail: `Confirmed the awareness time: ${state.facts.awareAt}`,
  });
}

function withAudit(state, entry) {
  const audit = [...state.audit, entry];
  return { ...state, audit: audit.length > MAX_AUDIT ? audit.slice(-MAX_AUDIT) : audit };
}

export function recordFact(state, key, raw, actor, now = new Date()) {
  const value = normalizeFact(key, raw, now);
  const facts = { ...state.facts };
  if (value === null) delete facts[key]; else facts[key] = value;
  const next = key === 'awareAt' ? { ...state, facts, awareConfirmed: true } : { ...state, facts };
  return withAudit(next, {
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

const HOUR = 3600000;

/**
 * How long before the limit the warning goes out: the last quarter of the window, but never
 * less than 2 hours (or half of a very short window). DORA's 4-hour notice is warned 2 hours
 * ahead, GDPR's 72 hours 18 hours ahead.
 */
export function warnBefore(windowMs) {
  return Math.min(Math.max(windowMs / 4, 2 * HOUR), windowMs / 2);
}

/**
 * Which obligations need an escalation now: inside the warning window, or overdue. Each level is
 * posted once per obligation and due time, so the five-minute run never repeats itself.
 */
export function dueAlerts(state, profile, now = new Date()) {
  const { obligations } = evaluate(state, profile, now);
  const alerts = [];
  for (const o of obligations) {
    if (o.status !== 'running' && o.status !== 'overdue') continue;
    const limit = new Date(o.graceUntil || o.dueAt).getTime();
    const start = new Date(o.startEvent.at).getTime();
    const left = limit - new Date(now).getTime();
    const level = left <= 0 ? 'overdue' : left <= warnBefore(limit - start) ? 'quarter' : null;
    if (!level) continue;
    const key = `${o.id}:${level}:${o.dueAt}`;
    if (state.alerted && state.alerted[key]) continue;
    alerts.push({ key, level, obligation: o });
  }
  return alerts;
}

/**
 * Who an escalation goes to, in order: the owner team an admin chose for that law (Teamwork
 * Graph), else the incident's response team (the Teamwork Graph teams of its assignee and
 * reporter), else the assignee. At most `max` people, each once.
 */
export function alertRecipients({ owner, responders, assigneeId }, max = 5) {
  const out = [];
  const add = (p) => { if (p?.accountId && !out.some((x) => x.accountId === p.accountId)) out.push({ accountId: p.accountId, name: p.name || '' }); };
  let via = 'assignee';
  if (owner?.members?.length) { owner.members.forEach(add); via = `owner team ${owner.name}`; }
  else if (responders?.teams?.length) { responders.teams.flatMap((t) => t.members || []).forEach(add); via = `response team ${responders.teams.map((t) => t.name).join(', ')}`; }
  if (assigneeId) add({ accountId: assigneeId, name: 'assignee' });
  return { people: out.slice(0, max), via };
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
/** What changed between two evaluations: notices started, stopped, moved or ruled out. */
export function diffObligations(before, after) {
  const b = new Map(before.map((o) => [o.id, o]));
  const a = new Map(after.map((o) => [o.id, o]));
  const brief = (o) => ({ id: o.id, regime: o.regime, title: o.title, dueAt: o.graceUntil || o.dueAt || null });
  const started = [];
  const stopped = [];
  const moved = [];
  const dropped = [];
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
  for (const [id, o] of b) {
    const now2 = a.get(id);
    if (LIVE.has(o.status)) {
      if (!now2 || !LIVE.has(now2.status)) stopped.push(brief(o));
    } else if (o.status === 'waiting' && !now2) dropped.push(brief(o));
  }
  const unchanged = !started.length && !stopped.length && !moved.length && !dropped.length;
  return { started, stopped, moved, dropped, unchanged };
}

/**
 * What one answer would change, before anyone records it: which notices start, which stop,
 * and which move their due time. Pure, so the panel, Rovo and MCP all show the same answer.
 */
export function previewFact(state, profile, key, raw, now = new Date()) {
  const value = normalizeFact(key, raw, now);
  const before = evaluate(state, profile, now).obligations;
  const after = evaluate({ ...state, facts: { ...state.facts, [key]: value } }, profile, now).obligations;
  return { key, value: raw, ...diffObligations(before, after) };
}

/**
 * Stamps the newest audit entry with what it changed, so the timeline shows each decision
 * next to its effect ("NIS2 ruled out: stopped 2 notices"). Called after every write.
 */
export function withEffect(prev, next, profile, now = new Date()) {
  const d = diffObligations(evaluate(prev, profile, now).obligations, evaluate(next, profile, now).obligations);
  if (d.unchanged) return next;
  const ids = (list) => list.map((o) => o.id);
  const effect = { started: ids(d.started), stopped: ids(d.stopped), moved: ids(d.moved), dropped: ids(d.dropped) };
  const audit = [...next.audit];
  audit[audit.length - 1] = { ...audit[audit.length - 1], effect };
  return { ...next, audit };
}

const STATUS_WORDS = {
  running: 'running', overdue: 'OVERDUE', waiting: 'not started yet', asap: 'owed without undue delay', done: 'sent on time', done_late: 'sent late',
};

const TITLES = {};
function titleOf(id, obligations) {
  if (!TITLES[id]) {
    const o = obligations.find((x) => x.id === id);
    if (o) TITLES[id] = `${o.regime} "${o.title}"`;
  }
  return TITLES[id] || id;
}

/**
 * A plain-text record of who decided what, when, and which notices it changed: the record
 * GDPR Article 33(5) asks controllers to keep, and a base for regulators' "timeline" fields.
 */
export function timelineText(state, profile, names = {}, now = new Date()) {
  const r = evaluate(state, profile, now);
  const all = computeObligations({ ...engineInput(state, profile), facts: {} }, now).obligations.concat(r.obligations);
  const who = (id) => names[id] || (id === 'app' ? 'Breach Clock' : id === 'rovo' ? 'Rovo' : 'a teammate');
  const lines = [];
  lines.push(`Breach Clock timeline for ${state.issueKey}`);
  lines.push(`Aware since ${state.facts.awareAt}. Generated ${new Date(now).toISOString()}.`);
  lines.push('');
  for (const e of state.audit) {
    let line = `${e.at}  ${who(e.actor)}: ${e.detail}`;
    if (e.effect) {
      const part = (verb, ids) => (ids?.length ? `${verb} ${ids.map((id) => titleOf(id, all)).join(', ')}` : null);
      const fx = [part('started', e.effect.started), part('stopped', e.effect.stopped), part('moved', e.effect.moved), part('ruled out', e.effect.dropped)].filter(Boolean);
      if (fx.length) line += ` -> ${fx.join('; ')}`;
    }
    lines.push(line);
  }
  lines.push('');
  lines.push('Status now:');
  for (const o of r.obligations) {
    const due = o.graceUntil || o.dueAt;
    lines.push(`- ${o.regime} ${o.title}: ${STATUS_WORDS[o.status] || o.status}${o.submittedAt ? `, sent ${o.submittedAt}` : due ? `, due ${due}` : ''}`);
  }
  for (const x of r.skipped) lines.push(`- ${x.regime}: not applicable. ${x.reason}`);
  lines.push('');
  lines.push('Deadlines follow the cited official texts. Not legal advice.');
  return lines.join('\n');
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
