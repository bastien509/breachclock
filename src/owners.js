// Who owns each kind of notice. Teams come from Teamwork Graph; this file holds the pure
// rules (validation, lookups, mentions) so they are tested without Forge.
import { InputError } from './incident.js';

export const REGIMES = ['GDPR', 'NIS2', 'DORA', 'SEC', 'HIPAA'];
const TEAM_ARI = /^ari:cloud:identity::team\/[0-9a-f-]{36}$/i;
const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const MAX_MEMBERS = 25;
const MAX_MENTIONS = 5;

/** Reads the admin form's choice: { GDPR: teamAri | '' , ... }. Anything else is refused. */
export function parseOwnerChoice(raw = {}) {
  const out = {};
  for (const regime of REGIMES) {
    const v = raw?.[regime];
    if (v == null || v === '') continue;
    if (typeof v !== 'string' || !TEAM_ARI.test(v)) throw new InputError(`The ${regime} owner is not a valid team.`);
    out[regime] = v;
  }
  return out;
}

/**
 * Turns a checked choice into stored owners. `teams` is what Teamwork Graph says the admin
 * can see; a team the admin cannot see is refused, so a crafted request cannot name one.
 */
export function buildOwners(choice, teams, membersByTeam) {
  const known = new Map(teams.map((t) => [t.id, t.name]));
  const owners = {};
  for (const [regime, ari] of Object.entries(choice)) {
    if (!known.has(ari)) throw new InputError(`You can only choose a team you can see in Atlassian Teams (${regime}).`);
    const members = (membersByTeam[ari] || [])
      .filter((m) => m && ACCOUNT_ID.test(m.accountId || ''))
      .slice(0, MAX_MEMBERS)
      .map((m) => ({ accountId: m.accountId, name: String(m.name || '').slice(0, 100) }));
    owners[regime] = { teamAri: ari, name: String(known.get(ari)).slice(0, 100), members };
  }
  return owners;
}

export function ownerFor(profile, regime) {
  return profile?.owners?.[regime] || null;
}

/** ADF mention nodes for the owner team, so an escalation notifies the right people. */
export function mentionNodes(owner) {
  if (!owner?.members?.length) return [];
  const nodes = [];
  owner.members.slice(0, MAX_MENTIONS).forEach((m, i) => {
    if (i) nodes.push({ type: 'text', text: ' ' });
    nodes.push({ type: 'mention', attrs: { id: m.accountId, text: `@${m.name || 'owner'}` } });
  });
  return nodes;
}
