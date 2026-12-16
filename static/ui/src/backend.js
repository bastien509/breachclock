// One interface, two backends: Forge (inside Jira) or a local demo that runs the same engine
// in the browser, so the panel can be previewed and screenshotted without a Jira site.
import { newIncident, recordFact, markSent, unmarkSent, evaluate, normalizeProfile, previewOpenQuestions, withEffect, FACTS, InputError, isAwareConfirmed, confirmAware } from '../../../src/incident.js';

const isDemo = typeof location !== 'undefined'
  && (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || new URLSearchParams(location.search).has('demo'));

// Loaded only inside Jira: the bridge throws when there is no Forge host around it.
const bridge = () => import('@forge/bridge');

const forge = {
  async context() {
    const { view, requestJira } = await bridge();
    const c = await view.getContext();
    view.theme?.enable?.().catch(() => {});
    const mode = c.moduleKey === 'breach-clock-admin' ? 'admin' : c.moduleKey === 'breach-clock-glance' ? 'glance' : 'panel';
    let canEdit = false;
    if (mode === 'panel' && c.extension?.issue?.key) {
      try {
        const res = await requestJira(`/rest/api/3/mypermissions?issueKey=${encodeURIComponent(c.extension.issue.key)}&permissions=EDIT_ISSUES`);
        canEdit = !!(await res.json())?.permissions?.EDIT_ISSUES?.havePermission;
      } catch { canEdit = false; }
    }
    return { mode, canEdit };
  },
  invoke: async (name, payload) => (await bridge()).invoke(name, payload),
  async userName(accountId) {
    try {
      const { requestJira } = await bridge();
      const res = await requestJira(`/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`);
      return res.ok ? (await res.json()).displayName : null;
    } catch { return null; }
  },
};

const DEMO_TEAMS = [
  { id: 'ari:cloud:identity::team/00000000-0000-4000-8000-000000000001', name: 'Privacy Office', members: [{ accountId: 'u-aoife', name: 'Aoife Byrne' }, { accountId: 'u-marco', name: 'Marco Rossi' }] },
  { id: 'ari:cloud:identity::team/00000000-0000-4000-8000-000000000002', name: 'Security Operations', members: [{ accountId: 'u-sam', name: 'Sam Okafor' }] },
];

function demoBackend() {
  const H = 3600000;
  const now = Date.now();
  const params = new URLSearchParams(location.search);
  let profile = normalizeProfile({
    gdprController: true, nis2Entity: true, doraFinancialEntity: true, timeZone: 'Europe/Dublin', bankHolidays: ['2026-12-25', '2026-12-26'],
  });
  const own = (t) => ({ teamAri: t.id, name: t.name, members: t.members });
  profile.owners = { GDPR: own(DEMO_TEAMS[0]), NIS2: own(DEMO_TEAMS[1]), DORA: own(DEMO_TEAMS[1]) };
  let state = newIncident({ issueKey: 'INC-42', createdAt: new Date(now - 31 * H - 14 * 60000).toISOString(), actor: 'u-aoife' }, new Date(now - 31 * H));
  const at = (h) => new Date(now - h * H);
  state = withEffect(state, recordFact(state, 'personalData', 'yes', 'u-marco', at(30)), profile, at(30));
  state = withEffect(state, recordFact(state, 'riskToIndividuals', 'high', 'u-marco', at(29)), profile, at(29));
  state = withEffect(state, recordFact(state, 'nis2Significant', 'yes', 'u-aoife', at(28)), profile, at(28));
  state = withEffect(state, markSent(state, 'nis2-early-warning', at(9).toISOString(), 'u-aoife', at(9)), profile, at(9));
  state = withEffect(state, recordFact(state, 'doraMajor', 'yes', 'u-sam', at(3)), profile, at(3));
  state = withEffect(state, recordFact(state, 'doraMajorClassifiedAt', at(2.5).toISOString(), 'u-sam', at(2.5)), profile, at(2.5));
  if (params.has('fresh')) state = newIncident({ issueKey: 'INC-43', createdAt: at(0.2).toISOString(), actor: 'u-aoife' }, at(0.2));
  const people = { 'u-aoife': 'Aoife Byrne', 'u-marco': 'Marco Rossi', 'u-sam': 'Sam Okafor' };

  const view = () => {
    const r = evaluate(state, profile);
    return {
      issueKey: state.issueKey, profile, facts: state.facts, obligations: r.obligations, skipped: r.skipped,
      nextDue: r.nextDue, counts: r.counts, audit: state.audit.slice(-50).reverse(), now: r.now,
      factLabels: Object.fromEntries(Object.entries(FACTS).map(([k, v]) => [k, v.label])),
      whatIf: previewOpenQuestions(state, profile),
      awareConfirmed: isAwareConfirmed(state),
      responders: { at: new Date(now).toISOString(), teams: [{ name: DEMO_TEAMS[1].name, via: 'Sam Okafor', members: DEMO_TEAMS[1].members.map((m) => m.name) }] },
    };
  };
  const wrap = (fn) => { try { return { ok: true, data: fn() }; } catch (e) { return { ok: false, error: e instanceof InputError ? e.message : 'Something went wrong.' }; } };
  const handlers = {
    getIncident: () => view(),
    setFact: (p) => { state = withEffect(state, recordFact(state, p.key, p.value, 'u-aoife'), profile); return view(); },
    setSent: (p) => { state = withEffect(state, p.sent === false ? unmarkSent(state, p.id, 'u-aoife') : markSent(state, p.id, p.at, 'u-aoife'), profile); return view(); },
    confirmAware: () => { state = confirmAware(state, 'u-aoife'); return view(); },
    postTimeline: () => ({ posted: true }),
    getProfile: () => profile,
    listTeams: () => DEMO_TEAMS,
    setProfile: (p) => {
      const next = normalizeProfile(p);
      next.owners = Object.fromEntries(Object.entries(p.owners || {}).filter(([, v]) => v).map(([r, ari]) => {
        const t = DEMO_TEAMS.find((x) => x.id === ari);
        return [r, { teamAri: ari, name: t.name, members: t.members }];
      }));
      profile = next;
      return profile;
    },
  };
  return {
    async context() { return { mode: params.has('admin') ? 'admin' : params.has('glance') ? 'glance' : 'panel', canEdit: true }; },
    async invoke(name, payload) { await new Promise((r) => setTimeout(r, 120)); return wrap(() => handlers[name](payload || {})); },
    async userName(id) { return people[id] || null; },
  };
}

export const backend = isDemo ? demoBackend() : forge;
