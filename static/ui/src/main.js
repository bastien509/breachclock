// Breach Clock panel and admin page (Forge Custom UI). Design C: checklist first.
// All text goes through text nodes (never innerHTML), so incident data cannot inject markup.
import { backend } from './backend.js';

const $app = document.getElementById('app');
let state = null;
let ctx = null;
let busy = false;
const names = new Map();

// ---------------------------------------------------------------- tiny DOM helper

function h(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(tag === 'svg' || tag === 'circle' ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// ---------------------------------------------------------------- time formatting

const UTC_FMT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hourCycle: 'h23' });
const LOCAL_FMT = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const SHORT_FMT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hourCycle: 'h23' });
const utc = (iso) => `${UTC_FMT.format(new Date(iso))} UTC`;
const local = (iso) => LOCAL_FMT.format(new Date(iso));

function left(ms) {
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const hh = Math.floor((abs % 86400000) / 3600000);
  const mm = Math.floor((abs % 3600000) / 60000);
  const s = d >= 2 ? `${d}d ${hh}h` : d === 1 ? `1d ${hh}h ${mm}m` : `${hh}h ${String(mm).padStart(2, '0')}m`;
  return ms < 0 ? `${s} over` : s;
}

function toLocalInput(iso) {
  const d = iso ? new Date(iso) : new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// ---------------------------------------------------------------- ring

function limitOf(o) { return o.graceUntil || o.dueAt; }

function ringParts(o, now) {
  if (o.status === 'done' || o.status === 'done_late') return { frac: 1, tone: o.status === 'done' ? 'done' : 'late', label: '✓' };
  if (!o.dueAt) return { frac: 0, tone: o.status === 'asap' ? 'asap' : 'wait', label: o.status === 'asap' ? '!' : '…' };
  const end = new Date(limitOf(o)).getTime();
  const start = new Date(o.startEvent.at).getTime();
  const ms = end - now;
  const frac = Math.max(0, Math.min(1, ms / Math.max(1, end - start)));
  const tone = ms <= 0 ? 'over' : frac <= 0.25 ? 'hot' : frac <= 0.5 ? 'warm' : 'ok';
  return { frac, tone, ms };
}

function ring(o, now, size = 44) {
  const { frac, tone, label } = ringParts(o, now);
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  return h('div', { class: `bc-ring bc-tone-${tone}`, style: `width:${size}px;height:${size}px`, 'aria-hidden': 'true' },
    h('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size },
      h('circle', { class: 'bc-ring-track', cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': 4 }),
      h('circle', {
        class: 'bc-ring-fill', cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': 4, 'stroke-linecap': 'round',
        'stroke-dasharray': c.toFixed(2), 'stroke-dashoffset': (c * (1 - frac)).toFixed(2), transform: `rotate(-90 ${size / 2} ${size / 2})`,
      })),
    label ? h('span', { class: 'bc-ring-label' }, label) : null);
}

// ---------------------------------------------------------------- actions

async function call(name, payload) {
  if (busy) return;
  busy = true;
  render();
  try {
    const r = await backend.invoke(name, payload);
    if (!r.ok) { toast(r.error); return; }
    if (name === 'setProfile') { ctx.profile = r.data; toast('Saved. Every incident now uses this profile.', 'ok'); }
    else if (name === 'postTimeline') toast('Timeline posted as an internal note on this incident.', 'ok');
    else state = r.data;
  } catch {
    toast('Could not reach Breach Clock. Try again.');
  } finally {
    busy = false;
    render();
  }
}

let toastTimer;
function toast(msg, tone = 'err') {
  ctx.toast = { msg, tone };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { ctx.toast = null; render(); }, 6000);
  render();
}

// ---------------------------------------------------------------- panel

const STATUS = {
  running: 'Running', overdue: 'Overdue', waiting: 'Waiting', asap: 'Without undue delay', done: 'Sent', done_late: 'Sent late',
};

function obligationRow(o, now) {
  const parts = ringParts(o, now);
  const open = o.status === 'running' || o.status === 'overdue' || o.status === 'asap';
  const sent = o.status === 'done' || o.status === 'done_late';
  const due = sent
    ? h('div', { class: 'bc-due' }, h('span', { class: 'bc-muted' }, o.dueAt ? `${o.status === 'done' ? 'On time' : 'Late'}: due ${utc(limitOf(o))}` : 'Sent'))
    : o.dueAt
    ? h('div', { class: 'bc-due' },
      h('strong', {}, o.status === 'running' || o.status === 'overdue' ? left(parts.ms) : utc(limitOf(o))),
      h('span', { class: 'bc-muted' }, o.status === 'running' || o.status === 'overdue' ? `due ${utc(limitOf(o))}` : ''))
    : h('div', { class: 'bc-due' }, h('span', { class: 'bc-muted' }, o.waitingFor || 'No fixed hour limit'));
  return h('li', { class: `bc-row bc-row-${o.status}`, 'data-ob': o.id },
    ring(o, now),
    h('div', { class: 'bc-row-main' },
      h('div', { class: 'bc-row-title' },
        h('span', { class: `bc-chip bc-chip-${o.regime.toLowerCase()}` }, o.regime),
        h('span', {}, o.title)),
      h('div', { class: 'bc-muted bc-small' }, `To: ${o.recipient}`,
        ownerText(o.regime),
        o.submittedAt ? ` · sent ${utc(o.submittedAt)}` : '',
        o.graceUntil && !o.submittedAt ? ' · weekend relief applied' : ''),
      h('details', { class: 'bc-why', 'data-fold': `why-${o.id}` },
        h('summary', {}, 'Why this deadline'),
        h('blockquote', {}, `“${o.source.quote}”`),
        h('a', { href: o.source.url, target: '_blank', rel: 'noopener noreferrer' }, o.source.law),
        o.startEvent ? h('p', { class: 'bc-small' }, `Clock started: ${o.startEvent.label}, ${utc(o.startEvent.at)}.`) : null,
        ...(o.notes || []).map((n) => h('p', { class: 'bc-small' }, n)))),
    due,
    h('div', { class: 'bc-row-act' },
      h('span', { class: `bc-lozenge bc-lz-${o.status}` }, STATUS[o.status] || o.status),
      ctx.canEdit && open
        ? h('button', { class: 'bc-btn', disabled: busy, onclick: () => call('setSent', { id: o.id }) }, 'Mark sent')
        : null,
      ctx.canEdit && (o.status === 'done' || o.status === 'done_late')
        ? h('button', { class: 'bc-btn bc-btn-subtle', disabled: busy, onclick: () => call('setSent', { id: o.id, sent: false }) }, 'Undo')
        : null));
}

/** "Owner: Privacy Office (Aoife, Marco)" from the team chosen in settings (Teamwork Graph). */
function ownerText(regime) {
  const o = state?.profile?.owners?.[regime];
  if (!o) {
    const t = state?.responders?.teams?.[0];
    return t ? ` · Alerts: ${t.name} (response team)` : '';
  }
  const people = o.members.slice(0, 3).map((m) => m.name.split(' ')[0]).join(', ');
  return ` · Owner: ${o.name}${people ? ` (${people}${o.members.length > 3 ? ` +${o.members.length - 3}` : ''})` : ''}`;
}

/** "stopped NIS2: Send the early warning" from an audit entry's recorded effect. */
function effectText(e) {
  if (!e) return '';
  const name = (id) => {
    const o = state?.obligations?.find((x) => x.id === id);
    return o ? `${o.regime}: ${o.title}` : id.split('-')[0].toUpperCase();
  };
  const part = (verb, ids) => (ids?.length ? `${verb} ${ids.map(name).join('; ')}` : null);
  return [part('started', e.started), part('stopped', e.stopped), part('moved', e.moved), part('ruled out', e.dropped)].filter(Boolean).join(' · ');
}

const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g;
const readable = (text) => String(text).replace(ISO, (iso) => utc(iso));

const QUESTIONS = [
  { regime: 'gdprController', key: 'personalData', q: 'Is personal data affected?', type: 'tri' },
  { regime: 'gdprController', key: 'riskToIndividuals', q: 'Risk to the people affected?', type: 'enum', options: [['unlikely', 'Unlikely'], ['risk', 'Some risk'], ['high', 'High']] },
  { regime: 'nis2Entity', key: 'nis2Significant', q: 'Significant incident under NIS2?', type: 'tri' },
  { regime: 'doraFinancialEntity', key: 'doraMajor', q: 'Major ICT-related incident under DORA?', type: 'tri' },
  { regime: 'doraFinancialEntity', key: 'doraMajorClassifiedAt', q: 'When was it classified as major?', type: 'time', when: (f) => f.doraMajor === true },
  { regime: 'secRegistrant', key: 'secMaterial', q: 'Material for investors (SEC)?', type: 'tri' },
  { regime: 'secRegistrant', key: 'secMaterialDeterminedAt', q: 'When was materiality determined?', type: 'time', when: (f) => f.secMaterial === true },
  { regime: 'hipaaCoveredEntity', key: 'phi', q: 'Unsecured health information affected?', type: 'tri' },
  { regime: 'hipaaCoveredEntity', key: 'hipaaDiscoveredAt', q: 'When was it discovered (if not the aware time)?', type: 'time', when: (f) => f.phi === true },
  { regime: 'hipaaCoveredEntity', key: 'affectedIndividuals', q: 'How many people are affected?', type: 'int', when: (f) => f.phi === true },
  { regime: 'hipaaCoveredEntity', key: 'maxResidentsInOneState', q: 'Most people in any one U.S. state?', type: 'int', when: (f) => f.phi === true },
];

// ---------------------------------------------------------------- what-if

const shortDue = (iso) => (iso ? SHORT_FMT.format(new Date(iso)) : '');

/** What happens after a yes that only opens a follow-up question. */
const FOLLOW_UP = {
  doraMajor: { yes: 'asks when it was classified; the 4-hour clock runs from then' },
  secMaterial: { yes: 'asks when materiality was determined; 4 business days from then' },
  phi: { yes: 'asks for discovery time and head counts' },
};

/** Plain words for what one answer would do to the clocks. */
function whatIfText(p, key) {
  if (!p) return '';
  const parts = [];
  const regimes = (list) => [...new Set(list.map((o) => o.regime))].join(', ');
  const n = (k, list) => `${k} ${list.length} ${regimes(list)} notice${list.length > 1 ? 's' : ''}`;
  if (p.stopped.length) parts.push(n('stops', p.stopped));
  if (p.dropped.length) parts.push(`${p.stopped.length ? 'and ' : 'rules out '}${p.dropped.length} waiting`);
  if (p.started.length) parts.push(`starts ${p.started.map((o) => `${o.regime}: ${o.title}${o.dueAt ? ` (due ${shortDue(o.dueAt)} UTC)` : ''}`).join('; ')}`);
  if (p.moved.length) parts.push(`moves ${p.moved.map((o) => `${o.regime} to ${shortDue(o.to)} UTC`).join('; ')}`);
  if (!parts.length) return FOLLOW_UP[key]?.[p.value] || 'no change';
  return parts.join(', ');
}

/** Marks the rows an answer would change, without redrawing the panel. */
function highlight(p) {
  for (const el of $app.querySelectorAll('[data-ob]')) el.classList.remove('bc-would-stop', 'bc-would-move');
  if (!p) return;
  for (const o of [...p.stopped, ...p.dropped]) $app.querySelector(`[data-ob="${o.id}"]`)?.classList.add('bc-would-stop');
  for (const o of p.moved) $app.querySelector(`[data-ob="${o.id}"]`)?.classList.add('bc-would-move');
}

function seg(key, value, options) {
  const previews = state?.whatIf?.[key];
  const opts = options.filter(([v]) => previews?.[v]);
  const effects = previews ? h('p', { class: 'bc-whatif', id: `bc-wi-${key}` }, opts.flatMap(([v, label], i) => [
    i ? ' · ' : '', h('strong', {}, label), ' ', whatIfText(previews[v], key)])) : null;
  const group = h('div', { class: 'bc-seg', role: 'group', 'aria-describedby': previews ? `bc-wi-${key}` : undefined },
    options.map(([v, label]) => h('button', {
      class: `bc-seg-btn${value === v ? ' is-on' : ''}`, 'aria-pressed': value === v ? 'true' : 'false',
      disabled: busy || !ctx.canEdit, onclick: () => call('setFact', { key, value: v }),
      onmouseenter: () => highlight(previews?.[v]), onfocus: () => highlight(previews?.[v]),
      onmouseleave: () => highlight(null), onblur: () => highlight(null),
    }, label)));
  return previews ? [group, effects] : group;
}

function timeField(key, value, label) {
  const input = h('input', { type: 'datetime-local', value: value ? toLocalInput(value) : '', max: toLocalInput(), 'aria-label': label, disabled: !ctx.canEdit });
  const save = () => input.value && call('setFact', { key, value: new Date(input.value).toISOString() });
  return h('div', { class: 'bc-time' }, input,
    h('button', { class: 'bc-btn', disabled: busy || !ctx.canEdit, onclick: save }, 'Save'),
    h('button', { class: 'bc-btn bc-btn-subtle', disabled: busy || !ctx.canEdit, onclick: () => call('setFact', { key, value: new Date().toISOString() }) }, 'Now'));
}

function intField(key, value, label) {
  const input = h('input', { type: 'number', min: 0, step: 1, value: value ?? '', 'aria-label': label, disabled: !ctx.canEdit, inputmode: 'numeric' });
  return h('div', { class: 'bc-time' }, input,
    h('button', { class: 'bc-btn', disabled: busy || !ctx.canEdit, onclick: () => input.value !== '' && call('setFact', { key, value: input.value }) }, 'Save'));
}

function question(qd, f) {
  const v = f[qd.key];
  let control;
  if (qd.type === 'tri') control = seg(qd.key, v === true ? 'yes' : v === false ? 'no' : 'unknown', [['yes', 'Yes'], ['no', 'No'], ['unknown', 'Not sure']]);
  if (qd.type === 'enum') control = seg(qd.key, v || 'unknown', [...qd.options, ['unknown', 'Not sure']]);
  if (qd.type === 'time') control = timeField(qd.key, v, qd.q);
  if (qd.type === 'int') control = intField(qd.key, v, qd.q);
  return h('div', { class: 'bc-q' }, h('div', { class: 'bc-q-label' }, qd.q), control);
}

function personName(id) {
  if (!id || id === 'app' || id === 'rovo') return id === 'rovo' ? 'Rovo' : 'Breach Clock';
  if (names.has(id)) return names.get(id);
  names.set(id, 'a teammate');
  backend.userName(id).then((n) => { if (n) { names.set(id, n); render(); } });
  return names.get(id);
}

function panel() {
  const now = Date.now();
  const s = state;
  const profile = s.profile || {};
  const anyRegime = ['gdprController', 'nis2Entity', 'doraFinancialEntity', 'secRegistrant', 'hipaaCoveredEntity'].some((k) => profile[k]);
  const order = { overdue: 0, running: 1, asap: 2, waiting: 3, done_late: 4, done: 5 };
  const rows = [...s.obligations].sort((a, b) => (order[a.status] - order[b.status]) || (new Date(limitOf(a) || 8.64e15) - new Date(limitOf(b) || 8.64e15)));
  const next = s.nextDue && s.obligations.find((o) => o.id === s.nextDue.id);
  const questions = QUESTIONS.filter((q) => profile[q.regime] && (!q.when || q.when(s.facts)));
  const firstAudit = s.audit[s.audit.length - 1];
  const open = questions.filter((q) => (q.type === 'tri' || q.type === 'enum') && s.facts[q.key] == null).length;
  const factsFirst = open > 0;
  const factsBox = questions.length ? h('section', { class: `bc-facts${factsFirst ? ' bc-facts-first' : ''}` },
    h('h3', {}, factsFirst ? `Answer these first (${open} open)` : 'Facts that set the clocks'),
    h('p', { class: 'bc-muted bc-small' }, 'Not sure yet? The clock keeps running until you rule a law out.'),
    questions.map((q) => question(q, s.facts))) : null;

  return h('div', { class: 'bc' },
    ctx.toast ? h('div', { class: `bc-toast bc-toast-${ctx.toast.tone}`, role: 'status' }, ctx.toast.msg) : null,
    !anyRegime ? h('div', { class: 'bc-banner' },
      h('strong', {}, 'Set up your organisation first. '),
      'A Jira admin chooses which laws apply (GDPR, NIS2, DORA, SEC, HIPAA) in Jira settings → Apps → Breach Clock.') : null,

    next ? h('section', { class: `bc-hero bc-tone-${ringParts(next, now).tone}` },
      ring(next, now, 72),
      h('div', { class: 'bc-hero-main' },
        h('div', { class: 'bc-eyebrow' }, next.status === 'overdue' ? 'Overdue' : 'Next deadline'),
        h('div', { class: 'bc-hero-time' }, left(new Date(limitOf(next)).getTime() - now)),
        h('div', {}, h('span', { class: `bc-chip bc-chip-${next.regime.toLowerCase()}` }, next.regime), ' ', next.title),
        h('div', { class: 'bc-muted bc-small' }, `Due ${utc(limitOf(next))} · your time ${local(limitOf(next))}`)))
      : anyRegime ? h('section', { class: 'bc-hero bc-tone-done' }, h('div', { class: 'bc-hero-main' },
        h('div', { class: 'bc-eyebrow' }, 'No clock running'),
        h('div', {}, s.counts.waiting ? `${s.counts.waiting} notice(s) wait for a decision below.` : 'Nothing is owed on what is known so far.'))) : null,

    s.awareConfirmed === false ? h('section', { class: 'bc-banner bc-banner-warn', role: 'alert' },
      h('strong', {}, 'When did your team become aware? '),
      `Every clock starts at ${utc(s.facts.awareAt)}, when this ticket was created. If you knew earlier, every deadline is earlier than shown.`,
      ctx.canEdit ? h('div', { class: 'bc-banner-act' },
        h('button', { class: 'bc-btn', disabled: busy, onclick: () => call('confirmAware') }, 'Yes, that is right'),
        h('details', { class: 'bc-inline', 'data-fold': 'aware-early' }, h('summary', {}, 'We knew earlier'), timeField('awareAt', s.facts.awareAt, 'Became aware'))) : null) : null,

    h('section', { class: 'bc-aware' },
      h('span', {}, 'Aware since ', h('strong', {}, utc(s.facts.awareAt)), s.awareConfirmed === false ? h('span', { class: 'bc-muted' }, ' (not confirmed)') : null),
      h('span', { class: 'bc-muted' }, firstAudit ? ` · recorded by ${personName(firstAudit.actor)}` : ''),
      ctx.canEdit ? h('details', { class: 'bc-inline', 'data-fold': 'aware' }, h('summary', {}, 'Change'), timeField('awareAt', s.facts.awareAt, 'Became aware')) : null),

    s.responders?.teams?.length ? h('section', { class: 'bc-team' },
      h('h3', {}, 'Response team', h('span', { class: 'bc-muted bc-small' }, ' · from Teamwork Graph')),
      h('ul', {}, s.responders.teams.map((t) => h('li', {},
        h('strong', {}, t.name), t.via ? h('span', { class: 'bc-muted' }, ` (${t.via}'s team)`) : null,
        t.members.length ? `: ${t.members.slice(0, 6).join(', ')}${t.members.length > 6 ? ` +${t.members.length - 6}` : ''}` : ''))),
      h('p', { class: 'bc-muted bc-small' }, 'Alerts go to the owner team set for each law, or to this team when none is set, with an email from Jira.')) : null,

    factsFirst ? factsBox : null,

    ...[
      ['Act now', ['overdue', 'running', 'asap']],
      ['Starts later', ['waiting']],
      ['Sent', ['done', 'done_late']],
    ].map(([label, sts]) => {
      const group = rows.filter((o) => sts.includes(o.status));
      if (!group.length) return null;
      return h('section', { class: 'bc-group' },
        h('h3', { class: 'bc-group-title' }, label, h('span', { class: 'bc-count' }, String(group.length))),
        h('ol', { class: `bc-list${sts.includes('waiting') ? ' bc-list-quiet' : ''}`, 'aria-label': label }, group.map((o) => obligationRow(o, now))));
    }),


    factsFirst ? null : factsBox,

    s.skipped.length ? h('details', { class: 'bc-fold', 'data-fold': 'skipped' },
      h('summary', {}, `Not applicable (${s.skipped.length})`),
      h('ul', {}, s.skipped.map((x) => h('li', {}, h('strong', {}, x.regime), ' — ', x.reason)))) : null,

    h('details', { class: 'bc-fold', 'data-fold': 'timeline' },
      h('summary', {}, `Decision timeline (${s.audit.length})`),
      h('p', { class: 'bc-muted bc-small' }, 'Who decided what, when, and which notices it changed. Keep it for GDPR Article 33(5) and for regulators who ask how the incident was handled.'),
      h('ul', { class: 'bc-audit' }, s.audit.map((a) => h('li', {},
        h('span', { class: 'bc-muted' }, utc(a.at)), ' ', personName(a.actor), ': ', readable(a.detail),
        effectText(a.effect) ? h('span', { class: 'bc-effect' }, ' → ', effectText(a.effect)) : null))),
      ctx.canEdit ? h('button', { class: 'bc-btn', disabled: busy, onclick: () => call('postTimeline') }, 'Post timeline to the incident (internal note)') : null),

    h('footer', { class: 'bc-foot bc-muted bc-small' }, 'Deadlines follow the cited official text. Breach Clock is not legal advice.'));
}

// ---------------------------------------------------------------- sidebar glance

/** The sidebar view: what is due, in the order it is due. Actions live in the full panel. */
function glance() {
  if (state.notIncident) return h('p', { class: 'bc-muted bc-small' }, 'Breach Clock tracks incidents. Open the Breach Clock panel to start a clock on this work item.');
  const now = Date.now();
  const s = state;
  const open = s.obligations
    .filter((o) => o.status === 'overdue' || o.status === 'running' || o.status === 'asap')
    .sort((a, b) => (new Date(limitOf(a) || 8.64e15) - new Date(limitOf(b) || 8.64e15)));
  const unanswered = QUESTIONS.filter((q) => s.profile?.[q.regime] && (q.type === 'tri' || q.type === 'enum') && s.facts[q.key] == null).length;
  const next = open[0];
  return h('div', { class: 'bc bc-glance' },
    next ? h('div', { class: `bc-hero bc-tone-${ringParts(next, now).tone}` },
      ring(next, now, 48),
      h('div', { class: 'bc-hero-main' },
        h('div', { class: 'bc-eyebrow' }, next.status === 'overdue' ? 'Overdue' : 'Next deadline'),
        h('div', { class: 'bc-glance-time' }, next.dueAt ? left(new Date(limitOf(next)).getTime() - now) : 'Without undue delay'),
        h('div', { class: 'bc-small' }, h('span', { class: `bc-chip bc-chip-${next.regime.toLowerCase()}` }, next.regime), ' ', next.title)))
      : h('p', { class: 'bc-muted bc-small' }, 'No notice is running on what is known so far.'),
    open.length > 1 ? h('ul', { class: 'bc-glance-list' }, open.slice(1, 5).map((o) => h('li', {},
      h('span', { class: `bc-chip bc-chip-${o.regime.toLowerCase()}` }, o.regime), ' ', o.title,
      h('span', { class: `bc-glance-left bc-lz-${o.status}` }, o.dueAt ? left(new Date(limitOf(o)).getTime() - now) : 'ASAP')))) : null,
    unanswered ? h('p', { class: 'bc-glance-hint' }, `${unanswered} ${unanswered > 1 ? 'questions decide' : 'question decides'} which laws apply. Answer them in the Breach Clock panel.`) : null,
    h('p', { class: 'bc-muted bc-small' }, `Aware since ${utc(s.facts.awareAt)}${s.awareConfirmed === false ? ' (not confirmed)' : ''}`));
}

// ---------------------------------------------------------------- admin

const ROLES = [
  ['gdprController', 'GDPR controller', 'You decide why and how personal data of people in the EU is processed.'],
  ['nis2Entity', 'NIS2 essential or important entity', 'Energy, transport, banking, health, digital infrastructure, ICT services and more.'],
  ['nis2TrustService', 'Trust service provider (NIS2)', '24 hours for the incident notification instead of 72.'],
  ['doraFinancialEntity', 'DORA financial entity', 'Banks, insurers, investment firms, payment and crypto-asset service providers.'],
  ['doraStrictEntity', 'Credit institution, central counterparty or trading venue', 'No weekend relief for initial and intermediate DORA reports.'],
  ['secRegistrant', 'SEC registrant', 'Files reports with the U.S. Securities and Exchange Commission.'],
  ['hipaaCoveredEntity', 'HIPAA covered entity', 'U.S. health plan, health care clearinghouse or provider.'],
];

const OWNER_REGIMES = [['GDPR', 'GDPR notices'], ['NIS2', 'NIS2 notices'], ['DORA', 'DORA reports'], ['SEC', 'SEC 8-K'], ['HIPAA', 'HIPAA notices']];

function ownersFieldset(p) {
  const teams = ctx.teams;
  const owners = p.owners || {};
  // Owner routing needs Teamwork Graph access; without it the section stays out of the way.
  if (ctx.teamsError && !Object.keys(owners).length) return null;
  return h('fieldset', {}, h('legend', {}, 'Who owns each notice'),
    h('p', { class: 'bc-muted bc-small' }, teams == null
      ? 'Loading your teams from Teamwork Graph…'
      : ctx.teamsError
        ? `${ctx.teamsError} An organisation admin approves Teamwork Graph access for Breach Clock under Administration → Apps.`
        : teams.length
        ? 'Teams come from Teamwork Graph. Owners are shown on every incident, and overdue warnings @mention them.'
        : 'No teams found. Create a team in Atlassian Teams and join it, then reload this page.'),
    OWNER_REGIMES.map(([r, label]) => h('label', { class: 'bc-field bc-field-row' },
      h('strong', {}, label),
      h('select', { name: `owner-${r}`, disabled: !teams?.length },
        h('option', { value: '' }, 'No owner'),
        (teams || []).map((t) => h('option', { value: t.id, selected: owners[r]?.teamAri === t.id }, t.name)),
        owners[r] && !(teams || []).some((t) => t.id === owners[r].teamAri)
          ? h('option', { value: owners[r].teamAri, selected: true }, `${owners[r].name} (not in your teams)`) : null))));
}

function admin() {
  const p = ctx.profile || {};
  const form = h('form', { class: 'bc-admin', onsubmit: (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const out = { timeZone: fd.get('timeZone'), bankHolidays: fd.get('bankHolidays') };
    for (const [k] of ROLES) out[k] = fd.get(k) === 'on';
    out.owners = Object.fromEntries(OWNER_REGIMES.map(([r]) => [r, fd.get(`owner-${r}`) || '']));
    call('setProfile', out);
  } },
  h('h2', {}, 'Breach Clock: your organisation'),
  h('p', { class: 'bc-muted' }, 'Choose what your organisation is. Breach Clock uses this to decide which notices each incident owes. Ask your legal team if unsure.'),
  h('fieldset', {}, h('legend', {}, 'Which laws apply'),
    ROLES.map(([k, label, hint]) => h('label', { class: 'bc-check' },
      h('input', { type: 'checkbox', name: k, checked: !!p[k] }),
      h('span', {}, h('strong', {}, label), h('br'), h('span', { class: 'bc-muted bc-small' }, hint))))),
  h('label', { class: 'bc-field' }, h('strong', {}, 'Main time zone'),
    h('span', { class: 'bc-muted bc-small' }, 'Used for DORA working days and one-month deadlines.'),
    h('input', { name: 'timeZone', value: p.timeZone || 'UTC', list: 'bc-zones' }),
    h('datalist', { id: 'bc-zones' }, (Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : ['UTC']).map((z) => h('option', { value: z })))),
  h('label', { class: 'bc-field' }, h('strong', {}, 'Bank holidays in your Member State'),
    h('span', { class: 'bc-muted bc-small' }, 'One date per line, like 2026-12-25. Used for DORA weekend relief.'),
    h('textarea', { name: 'bankHolidays', rows: 5 }, (p.bankHolidays || []).join('\n'))),
  ownersFieldset(p),
  h('button', { class: 'bc-btn bc-btn-primary', type: 'submit', disabled: busy }, busy ? 'Saving…' : 'Save'));
  return h('div', { class: 'bc' }, ctx.toast ? h('div', { class: `bc-toast bc-toast-${ctx.toast.tone}`, role: 'status' }, ctx.toast.msg) : null, form);
}

// ---------------------------------------------------------------- boot

function render() {
  if (!ctx) return;
  const active = document.activeElement;
  const keep = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && $app.contains(active);
  if (keep) return; // never wipe what someone is typing; the next action redraws
  // Redraws keep what the reader opened: the 30-second tick must not fold sections shut.
  const open = new Set([...$app.querySelectorAll('details[data-fold][open]')].map((d) => d.dataset.fold));
  $app.replaceChildren(ctx.mode === 'admin' ? admin() : !state ? h('p', { class: 'bc-muted' }, 'Loading the clocks…') : ctx.mode === 'glance' ? glance() : panel());
  for (const d of $app.querySelectorAll('details[data-fold]')) if (open.has(d.dataset.fold)) d.open = true;
}

async function boot() {
  try {
    ctx = await backend.context();
    if (ctx.mode === 'admin') {
      const r = await backend.invoke('getProfile');
      ctx.profile = r.ok ? r.data : {};
      backend.invoke('listTeams').then((t) => { ctx.teams = t.ok ? t.data : []; ctx.teamsError = t.ok ? null : t.error; render(); });
    } else {
      const r = await backend.invoke('getIncident');
      if (!r.ok) { $app.replaceChildren(h('p', { class: 'bc-banner' }, r.error)); return; }
      state = r.data;
    }
    render();
    setInterval(() => { if (!busy) render(); }, 30000);
  } catch {
    $app.replaceChildren(h('p', { class: 'bc-banner' }, 'Breach Clock could not start. Reload the page.'));
  }
}

boot();
