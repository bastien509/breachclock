// Teamwork Graph reads, made as the signed-in user so results follow their permissions.
import { asUser } from '@forge/api';
import { InputError } from './incident.js';

async function twg(query, variables, operationName) {
  const res = await asUser().requestTeamworkGraph(query, variables, operationName);
  const body = await res.json().catch(() => null);
  // Teamwork Graph can answer HTTP 200 with errors, so both are checked.
  if (!res.ok || !body || body.errors?.length) {
    console.error('teamwork graph', operationName, res.status, body?.errors?.[0]?.message?.slice(0, 200));
    throw new InputError('Teamwork Graph is not available right now.');
  }
  return body.data;
}

/** The teams the user belongs to, from Teamwork Graph. */
export async function myTeams(accountId) {
  const data = await twg(
    `query breachclock_userTeams($userId: ID!) { atlassianUserInTeams(userId: $userId, first: 25) {
      edges { node { __typename ... on AtlassianTeam { id displayName } } } } }`,
    { userId: `ari:cloud:identity::user/${accountId}` }, 'breachclock_userTeams');
  return (data?.atlassianUserInTeams?.edges || [])
    .map((e) => e.node).filter((n) => n?.__typename === 'AtlassianTeam')
    .map((n) => ({ id: n.id, name: n.displayName }));
}

/** Members of one team, from Teamwork Graph. */
export async function teamMembers(teamAri) {
  const data = await twg(
    `query breachclock_teamMembers($teamAri: ID!) { atlassianTeamMembers(teamAri: $teamAri, first: 25) {
      edges { node { __typename ... on AtlassianUser { accountId name } } } } }`,
    { teamAri }, 'breachclock_teamMembers');
  return (data?.atlassianTeamMembers?.edges || [])
    .map((e) => e.node).filter((n) => n?.__typename === 'AtlassianUser')
    .map((n) => ({ accountId: n.accountId, name: n.name }));
}
