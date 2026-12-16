// Forge entry points: the panel resolver, the admin settings, Rovo / MCP actions,
// the incident-created trigger and the five-minute escalation run.
// Named imports only: these packages are CommonJS, and Forge's bundler does not unwrap their
// default export for ES modules ("Resolver is not a constructor" on the first deploy).
import { makeResolver } from '@forge/resolver';
import { asUser, asApp, route } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import { myTeams, teamMembers } from './graph.js';
import { parseOwnerChoice, buildOwners, mentionNodes, ownerFor } from './owners.js';
import {
  InputError, newIncident, recordFact, markSent, unmarkSent, evaluate, normalizeProfile, previewFact, previewOpenQuestions, withEffect, timelineText,
  dueAlerts, withAlerted, FACTS, alertRecipients, isAwareConfirmed, confirmAware,
} from './incident.js';
import { OBLIGATIONS } from './engine/engine.js';

const PROFILE_KEY = 'profile';
const incidentKey = (issueKey) => `incident:${issueKey}`;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,30}-[1-9][0-9]{0,9}$/;

class Forbidden extends Error {}

// ---------------------------------------------------------------- access checks (server side)

function checkIssueKey(issueKey) {
  if (typeof issueKey !== 'string' || !ISSUE_KEY.test(issueKey)) throw new InputError('Give a Jira issue key such as INC-12.');
  return issueKey;
}

/** The person asking must be able to see the issue; Jira decides, as that person. */
async function issueAsUser(issueKey) {
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=created,issuetype,summary,assignee,reporter`);
  if (res.status === 404 || res.status === 403 || res.status === 401) throw new Forbidden('You cannot see this issue.');
  if (!res.ok) throw new Error(`Jira answered ${res.status}`);
  return res.json();
}

async function requireEdit(issueKey) {
  const res = await asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`);
  const body = res.ok ? await res.json() : null;
  if (!body?.permissions?.EDIT_ISSUES?.havePermission) throw new Forbidden('You need permission to edit this issue.');
}

async function requireJiraAdmin() {
  const res = await asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  const body = res.ok ? await res.json() : null;
  if (!body?.permissions?.ADMINISTER?.havePermission) throw new Forbidden('Only Jira admins can change the organisation profile.');
}

// ---------------------------------------------------------------- storage

async function getProfile() {
  return (await kvs.get(PROFILE_KEY)) || normalizeProfile({});
}

async function loadIncident(issueKey, issue, actor) {
  const existing = await kvs.get(incidentKey(issueKey));
  if (existing) return existing;
  const fresh = newIncident({ issueKey, createdAt: issue?.fields?.created, actor });
  await kvs.set(incidentKey(issueKey), fresh);
  return fresh;
}

const save = (state) => kvs.set(incidentKey(state.issueKey), state);

const RESPONDERS_TTL = 60 * 60 * 1000;

/**
 * The incident's response team, from Teamwork Graph: the Atlassian teams of the people on the
 * incident (assignee and reporter) and their members. Read as the person viewing, and kept on the
 * incident so the five-minute escalation run (which has no user) can route alerts to them.
 */
async function responseTeam(issue) {
  const people = [issue?.fields?.assignee, issue?.fields?.reporter].filter((u) => u?.accountId);
  const seen = new Map();
  for (const person of people) {
    for (const t of (await myTeams(person.accountId)).slice(0, 3)) {
      if (!seen.has(t.id)) seen.set(t.id, { id: t.id, name: t.name, via: person.displayName || null });
    }
  }
  const teams = [...seen.values()].slice(0, 3);
  for (const t of teams) t.members = (await teamMembers(t.id)).slice(0, 10);
  return { at: new Date().toISOString(), teams };
}

async function withResponders(state, issue) {
  const fresh = state.responders && Date.now() - new Date(state.responders.at).getTime() < RESPONDERS_TTL
    && state.responders.assigneeId === (issue?.fields?.assignee?.accountId || null);
  if (fresh) return state;
  try {
    const responders = { ...(await responseTeam(issue)), assigneeId: issue?.fields?.assignee?.accountId || null };
    const next = { ...state, responders };
    await save(next);
    return next;
  } catch (e) {
    console.warn('Teamwork Graph response team not available:', e?.message);
    return state;
  }
}

async function viewFor(issueKey, actor) {
  const issue = await issueAsUser(issueKey);
  const state = await withResponders(await loadIncident(issueKey, issue, actor), issue);
  const profile = await getProfile();
  return { state, profile, result: evaluate(state, profile) };
}

/** Errors the caller may see: plain words, never stack traces or Jira bodies. */
function safe(fn) {
  return async (...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (e) {
      if (e instanceof InputError || e instanceof Forbidden) return { ok: false, error: e.message };
      console.error('breach-clock failure', e?.message);
      return { ok: false, error: 'Something went wrong. Try again.' };
    }
  };
}

const publicView = ({ state, profile, result }) => ({
  issueKey: state.issueKey,
  profile,
  facts: state.facts,
  obligations: result.obligations,
  skipped: result.skipped,
  nextDue: result.nextDue,
  counts: result.counts,
  audit: state.audit.slice(-50).reverse(),
  factLabels: Object.fromEntries(Object.entries(FACTS).map(([k, v]) => [k, v.label])),
  whatIf: previewOpenQuestions(state, profile),
  awareConfirmed: isAwareConfirmed(state),
  responders: state.responders?.teams ? { at: state.responders.at, teams: state.responders.teams.map((t) => ({ name: t.name, via: t.via, members: (t.members || []).map((m) => m.name) })) } : null,
  now: result.now,
});

// ---------------------------------------------------------------- panel + admin resolver

const definitions = {};

definitions.getIncident = (safe(async ({ context }) => {
  const issueKey = checkIssueKey(context.extension?.issue?.key);
  if (context.moduleKey === 'breach-clock-glance' && !(await kvs.get(incidentKey(issueKey)))) {
    // The sidebar glance never starts a clock by itself: only incidents, or someone opening the panel.
    const issue = await issueAsUser(issueKey);
    if (!INCIDENT_TYPE.test(issue?.fields?.issuetype?.name || '')) return { notIncident: true };
  }
  return publicView(await viewFor(issueKey, context.accountId));
}));

definitions.setFact = (safe(async ({ payload, context }) => {
  const issueKey = checkIssueKey(context.extension?.issue?.key);
  await requireEdit(issueKey);
  const v = await viewFor(issueKey, context.accountId);
  const next = withEffect(v.state, recordFact(v.state, payload.key, payload.value, context.accountId), v.profile);
  await save(next);
  return publicView({ ...v, state: next, result: evaluate(next, v.profile) });
}));

definitions.setSent = (safe(async ({ payload, context }) => {
  const issueKey = checkIssueKey(context.extension?.issue?.key);
  await requireEdit(issueKey);
  const v = await viewFor(issueKey, context.accountId);
  const next = withEffect(v.state, payload.sent === false
    ? unmarkSent(v.state, payload.id, context.accountId)
    : markSent(v.state, payload.id, payload.at, context.accountId), v.profile);
  await save(next);
  return publicView({ ...v, state: next, result: evaluate(next, v.profile) });
}));

/** Someone confirms that the team became aware when the ticket was created. */
definitions.confirmAware = (safe(async ({ context }) => {
  const issueKey = checkIssueKey(context.extension?.issue?.key);
  await requireEdit(issueKey);
  const v = await viewFor(issueKey, context.accountId);
  const next = confirmAware(v.state, context.accountId);
  await save(next);
  return publicView({ ...v, state: next, result: evaluate(next, v.profile) });
}));

definitions.getProfile = (safe(async () => getProfile()));

/** Teams the admin can pick as notice owners, read from Teamwork Graph. */
definitions.listTeams = (safe(async ({ context }) => {
  await requireJiraAdmin();
  return myTeams(context.accountId);
}));

definitions.setProfile = (safe(async ({ payload, context }) => {
  await requireJiraAdmin();
  const profile = normalizeProfile(payload);
  const choice = parseOwnerChoice(payload?.owners);
  profile.owners = {};
  if (Object.keys(choice).length) {
    // Checked on the server against Teamwork Graph: only teams this admin can see.
    const teams = await myTeams(context.accountId);
    const members = {};
    for (const ari of new Set(Object.values(choice))) {
      if (teams.some((t) => t.id === ari)) members[ari] = await teamMembers(ari);
    }
    profile.owners = buildOwners(choice, teams, members);
  }
  await kvs.set(PROFILE_KEY, profile);
  return profile;
}));

/** Display names for the people in the audit trail, looked up once each. */
async function namesFor(state) {
  const ids = [...new Set(state.audit.map((e) => e.actor))].filter((id) => id && id !== 'app' && id !== 'rovo').slice(0, 20);
  const names = {};
  await Promise.all(ids.map(async (id) => {
    const res = await asApp().requestJira(route`/rest/api/3/user?accountId=${id}`);
    if (res.ok) names[id] = (await res.json()).displayName;
  }));
  return names;
}

async function timelineFor(v) {
  return timelineText(v.state, v.profile, await namesFor(v.state));
}

/** Posts the decision timeline on the incident as an internal note, for the record. */
definitions.postTimeline = (safe(async ({ context }) => {
  const issueKey = checkIssueKey(context.extension?.issue?.key);
  await requireEdit(issueKey);
  const v = await viewFor(issueKey, context.accountId);
  const text = await timelineFor(v);
  const res = await asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      body: { type: 'doc', version: 1, content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Breach Clock decision timeline', marks: [{ type: 'strong' }] }] },
        { type: 'codeBlock', content: [{ type: 'text', text }] },
      ] },
      properties: [{ key: 'sd.public.comment', value: { internal: true } }],
    }),
  });
  if (!res.ok) throw new Error(`timeline comment ${res.status}`);
  return { posted: true };
}));

export const handler = makeResolver(definitions);

// ---------------------------------------------------------------- Rovo + MCP actions

function issueFromAction(payload) {
  return checkIssueKey(String(payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase());
}

function brief(result, profile, state = null) {
  const owner = (regime) => {
    const o = ownerFor(profile, regime);
    return o ? { team: o.name, people: o.members.map((m) => m.name) } : null;
  };
  return {
    nextDue: result.nextDue && { id: result.nextDue.id, title: result.nextDue.title, regime: result.nextDue.regime, dueAt: result.nextDue.graceUntil || result.nextDue.dueAt },
    obligations: result.obligations.map((o) => ({
      id: o.id, regime: o.regime, title: o.title, recipient: o.recipient, status: o.status,
      dueAt: o.dueAt, graceUntil: o.graceUntil, startEvent: o.startEvent, waitingFor: o.waitingFor,
      submittedAt: o.submittedAt, notes: o.notes, owner: owner(o.regime), source: { law: o.source.law, url: o.source.url, quote: o.source.quote },
    })),
    notApplicable: result.skipped,
    facts: result.facts,
    awarenessTimeConfirmed: state ? isAwareConfirmed(state) : undefined,
    responseTeam: state?.responders?.teams?.length ? state.responders.teams.map((t) => ({ team: t.name, people: (t.members || []).map((m) => m.name) })) : undefined,
    disclaimer: 'Deadlines come from fixed rules with the official source attached. This is not legal advice.',
  };
}

async function runAction(fn) {
  const r = await safe(fn)();
  return r.ok ? r.data : { error: r.error };
}

export const getObligationsAction = (payload, context) => runAction(async () => {
  const issueKey = issueFromAction(payload);
  const { result, profile, state } = await viewFor(issueKey, context?.principal?.accountId || payload?.context?.accountId);
  return brief(result, profile, state);
});

export const recordFactAction = (payload, context) => runAction(async () => {
  const issueKey = issueFromAction(payload);
  await requireEdit(issueKey);
  const actor = context?.principal?.accountId || 'rovo';
  const v = await viewFor(issueKey, actor);
  const next = withEffect(v.state, recordFact(v.state, String(payload.fact || ''), payload.value, actor), v.profile);
  await save(next);
  return brief(evaluate(next, v.profile), v.profile, next);
});

export const getTimelineAction = (payload, context) => runAction(async () => {
  const issueKey = issueFromAction(payload);
  const v = await viewFor(issueKey, context?.principal?.accountId || 'rovo');
  return { timeline: await timelineFor(v) };
});

export const previewFactAction = (payload, context) => runAction(async () => {
  const issueKey = issueFromAction(payload);
  const { state, profile } = await viewFor(issueKey, context?.principal?.accountId || 'rovo');
  const p = previewFact(state, profile, String(payload.fact || ''), payload.value);
  return { ...p, note: 'Nothing was saved. Use record-fact to record this answer.' };
});

export const markSentAction = (payload, context) => runAction(async () => {
  const issueKey = issueFromAction(payload);
  await requireEdit(issueKey);
  const actor = context?.principal?.accountId || 'rovo';
  const v = await viewFor(issueKey, actor);
  const next = withEffect(v.state, markSent(v.state, String(payload.obligationId || ''), payload.sentAt, actor), v.profile);
  await save(next);
  return brief(evaluate(next, v.profile), v.profile, next);
});

// ---------------------------------------------------------------- automation

const INCIDENT_TYPE = /incident|breach|security/i;

/** Starts the clock the moment an incident is created, even if nobody opens the panel. */
export async function onIssueCreated(event) {
  const issue = event?.issue;
  if (!issue?.key || !INCIDENT_TYPE.test(issue.fields?.issuetype?.name || '')) return;
  if (await kvs.get(incidentKey(issue.key))) return;
  await kvs.set(incidentKey(issue.key), newIncident({ issueKey: issue.key, createdAt: issue.fields?.created, actor: event?.atlassianId || 'app' }));
}

function adfComment(text, url, mentions = []) {
  return {
    body: {
      type: 'doc', version: 1,
      content: [{ type: 'paragraph', content: [
        ...(mentions.length ? [...mentions, { type: 'text', text: ' ' }] : []),
        { type: 'text', text },
        ...(url ? [{ type: 'text', text: ' Source', marks: [{ type: 'link', attrs: { href: url } }] }] : []),
      ] }],
    },
    // Jira Service Management: an internal note, never shown to customers on the portal.
    properties: [{ key: 'sd.public.comment', value: { internal: true } }],
  };
}

function fmtLeft(ms) {
  const h = Math.floor(Math.abs(ms) / 3600000);
  const m = Math.floor((Math.abs(ms) % 3600000) / 60000);
  return h >= 48 ? `${Math.floor(h / 24)} days` : `${h} h ${m} min`;
}

const UTC_TEXT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', hourCycle: 'h23' });

/** The assignee, or else the reporter, read as the app: someone to @mention when no team is known yet. */
async function personOnIssue(issueKey) {
  try {
    const res = await asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=assignee,reporter`);
    if (!res.ok) return null;
    const f = (await res.json()).fields || {};
    return f.assignee?.accountId || f.reporter?.accountId || null;
  } catch {
    return null;
  }
}

/**
 * A real alert, not only a note: Jira emails the assignee, the watchers and the people the alert
 * is routed to. Failure is logged and does not block the comment.
 */
async function emailAlert(issueKey, subject, text, people) {
  const res = await asApp().requestJira(route`/rest/api/3/issue/${issueKey}/notify`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      subject: subject.slice(0, 250),
      textBody: text,
      htmlBody: `<p>${text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</p>`,
      to: { assignee: true, watchers: true, users: people.map((p) => ({ accountId: p.accountId })) },
    }),
  });
  if (!res.ok) console.warn('email alert not sent', issueKey, res.status);
  return res.ok;
}

/**
 * Every five minutes: posts one alert when a clock enters its warning window (the last quarter,
 * and never less than 2 hours) and one when it is overdue. Each alert is an internal comment that
 * @mentions the owner team or the Teamwork Graph response team, plus an email from Jira.
 */
export async function escalate() {
  const profile = await getProfile();
  let cursor;
  let checked = 0;
  let sent = 0;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith('incident:')).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const { value: state } of page.results) {
      checked += 1;
      const alerts = dueAlerts(state, profile);
      if (!alerts.length) continue;
      const posted = [];
      for (const a of alerts) {
        const o = a.obligation;
        const limit = o.graceUntil || o.dueAt;
        const ms = new Date(limit) - Date.now();
        const when = UTC_TEXT.format(new Date(limit)) + ' UTC';
        const unconfirmed = isAwareConfirmed(state) ? '' : ' The awareness time is not confirmed yet: if the team knew earlier, this is due earlier.';
        const text = (a.level === 'overdue'
          ? `Breach Clock: "${o.title}" (${o.regime}) is overdue by ${fmtLeft(ms)}. It was due ${when}. If you send it now, record why it is late.`
          : `Breach Clock: "${o.title}" (${o.regime}) has ${fmtLeft(ms)} left, due ${when}. Recipient: ${o.recipient}.`) + unconfirmed;
        const route_ = alertRecipients({ owner: ownerFor(profile, o.regime), responders: state.responders, assigneeId: state.responders?.assigneeId || await personOnIssue(state.issueKey) });
        const mentions = route_.people.length ? mentionNodes({ members: route_.people.map((p) => ({ accountId: p.accountId, name: p.name === 'assignee' ? 'assignee' : p.name })) }) : [];
        const res = await asApp().requestJira(route`/rest/api/3/issue/${state.issueKey}/comment`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(adfComment(text, o.source.url, mentions)),
        });
        if (res.ok) {
          posted.push(a.key);
          const subject = a.level === 'overdue' ? `${state.issueKey}: ${o.regime} notice overdue` : `${state.issueKey}: ${o.regime} notice due in ${fmtLeft(ms)}`;
          await emailAlert(state.issueKey, subject, `${text} Routed to ${route_.via}.`, route_.people).catch((e) => console.warn('email alert failed', e?.message));
        } else if (res.status === 404) posted.push(a.key); // issue deleted: nothing to retry
        else console.error('comment failed', state.issueKey, res.status);
      }
      sent += posted.length;
      // Only what was really posted is marked, so a failed alert is tried again on the next run.
      if (posted.length) await save(withAlerted(state, posted));
    }
    cursor = page.nextCursor;
  } while (cursor);
  console.log('escalation run', JSON.stringify({ checked, sent }));
  return { checked, sent };
}

export { OBLIGATIONS };
