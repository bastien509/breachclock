import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOwnerChoice, buildOwners, mentionNodes, ownerFor } from '../src/owners.js';

const PRIV = 'ari:cloud:identity::team/d3759cde-a19f-478f-9db2-c27ee3663630';
const SEC = 'ari:cloud:identity::team/73888050-c21c-486f-a0fa-00466869776d';
const teams = [{ id: PRIV, name: 'Privacy Office' }, { id: SEC, name: 'Security Operations' }];

test('A valid choice is kept and empty ones are dropped', () => {
  assert.deepEqual(parseOwnerChoice({ GDPR: PRIV, NIS2: '', DORA: SEC, Other: PRIV }), { GDPR: PRIV, DORA: SEC });
});

test('Anything that is not a team ARI is refused', () => {
  for (const bad of ['Privacy', 'ari:cloud:identity::user/abc', `${PRIV}" OR 1`, 42]) {
    assert.throws(() => parseOwnerChoice({ GDPR: bad }));
  }
});

test('A team the admin cannot see is refused', () => {
  const other = 'ari:cloud:identity::team/00000000-0000-0000-0000-000000000000';
  assert.throws(() => buildOwners({ GDPR: other }, teams, {}), /can see/);
});

test('Owners keep the team name and clean members', () => {
  const o = buildOwners({ GDPR: PRIV }, teams, { [PRIV]: [{ accountId: '712020:abc', name: 'Aoife' }, { accountId: 'bad id<script>', name: 'x' }] });
  assert.equal(o.GDPR.name, 'Privacy Office');
  assert.deepEqual(o.GDPR.members, [{ accountId: '712020:abc', name: 'Aoife' }]);
  assert.equal(ownerFor({ owners: o }, 'GDPR').teamAri, PRIV);
  assert.equal(ownerFor({}, 'GDPR'), null);
});

test('Mentions name at most five people', () => {
  const members = Array.from({ length: 8 }, (_, i) => ({ accountId: `id${i}`, name: `P${i}` }));
  const nodes = mentionNodes({ members });
  assert.equal(nodes.filter((n) => n.type === 'mention').length, 5);
  assert.deepEqual(mentionNodes(null), []);
});
