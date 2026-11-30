import test from 'node:test';
import assert from 'node:assert/strict';
import { inPersonGame, nightPlan, resolveNight, countVote, stopEarly, start, act, endDay, tick } from '../lib/engine.mjs';

const NAMES = ['Ana', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lu', 'Mo', 'Ned', 'Oz'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => [...a].sort(() => Math.random() - .5);
const game = (roles, script = 'tb') => { const g = inPersonGame(NAMES.slice(0, roles.length), script); start(g, roles); return g; };
// What a player might pick for a prompt: any legal choice, as the phone's screen allows.
function choiceFor(g, id, q) {
  const me = g.players.find(p => p.id === id);
  const legal = g.players.filter(p => (!q.notSelf || p !== me) && (!q.aliveOnly || p.publicAlive) && (!q.deadOnly || !p.publicAlive) && p.id !== q.notId);
  if (q.optional && (Math.random() < .3 || legal.length < q.count)) return { role: q.role, skip: true };
  return { role: q.role, targets: shuffle(legal).slice(0, q.count).map(p => p.id), character: q.character ? pick(['fool', 'imp', 'po', 'chambermaid', 'goon']) : undefined };
}
const night = g => { const plan = nightPlan(g); resolveNight(g, Object.fromEntries(Object.entries(plan).map(([id, q]) => [id, choiceFor(g, id, q)]))); };

test('whole games run from the phone, for both scripts and every table size', () => {
  for (const script of ['tb', 'bmr']) for (let n = 5; n <= 15; n++) for (let k = 0; k < 12; k++) {
    const g = inPersonGame(NAMES.slice(0, n), script); start(g);
    for (let turn = 0; turn < 300 && g.phase !== 'ended'; turn++) {
      if (g.phase === 'night') { night(g); assert.notEqual(g.phase, 'night', 'every night reaches dawn'); continue; }
      assert.equal(g.phase, 'day');
      tick(g, Date.now() + 1e9);
      const alive = g.players.filter(p => p.alive), by = pick(alive), target = pick(alive.filter(p => !p.nominated));
      if (Math.random() < .8 && !by.nominator && target) {
        act(g, by.session, { type: 'nominate', target: target.id });
        if (g.nomination) countVote(g, g.players.filter(() => Math.random() < .7).map(p => p.id));
      }
      if (g.phase === 'day') endDay(g);
    }
    assert.equal(g.phase, 'ended', `${script} ${n} players`);
  }
});

test('a Ravenkeeper chooses in advance, and learns only if they die', () => {
  const g = game(['ravenkeeper', 'chef', 'empath', 'poisoner', 'imp']);
  night(g); assert.equal(g.phase, 'day'); endDay(g);
  const plan = nightPlan(g), [rk, , , pois, imp] = g.players;
  assert.deepEqual(plan[rk.id], { role: 'ravenkeeper', count: 1, ifDies: true });
  resolveNight(g, { [rk.id]: { role: 'ravenkeeper', targets: [imp.id] }, [pois.id]: { role: 'poisoner', targets: [g.players[1].id] }, [imp.id]: { role: 'imp', targets: [rk.id] } });
  assert.equal(g.phase, 'day'); assert.equal(rk.alive, false);
  assert(rk.inbox.some(i => i.text === 'Eli is the Imp.'));
});

test('a missing or broken choice falls to the Storyteller', () => {
  const g = game(['monk', 'chef', 'empath', 'poisoner', 'imp']);
  resolveNight(g, {}); assert.equal(g.phase, 'day');
  assert(g.players[3].inbox.some(i => /no choice that still worked tonight, so the Storyteller chose for you/.test(i.text)));
});

test('the keeper records hands and the count follows the rules', () => {
  const g = game(['chef', 'empath', 'soldier', 'poisoner', 'imp']); night(g);
  const [a, b, c, d, e] = g.players; c.alive = false;
  act(g, a.session, { type: 'nominate', target: e.id });
  countVote(g, [a.id, b.id, c.id, d.id]);
  assert.deepEqual(g.ballots.at(-1).count, 4); assert.equal(c.ghost, false); assert.equal(g.ballots.at(-1).qualified, true);
  // A spent ghost vote no longer counts.
  act(g, b.session, { type: 'nominate', target: d.id }); countVote(g, [c.id, b.id]);
  assert.equal(g.ballots.at(-1).count, 1);
  // No clock: the day waits for the keeper.
  assert.equal(tick(g, Date.now() + 1e9), false); assert.equal(g.phase, 'day');
  endDay(g); assert.equal(e.alive, false); assert.equal(g.phase, 'ended');
});

test('a dead player claiming the Moonchild reads the same either way', () => {
  const g = game(['moonchild', 'chambermaid', 'sailor', 'assassin', 'zombuul'], 'bmr'); night(g);
  const [m, , s] = g.players; s.alive = false;
  act(g, s.session, { type: 'moonchild', target: g.players[1].id });
  assert.equal(g.events.at(-1).text, 'Cy is the Moonchild and chooses Bo.'); assert.equal(g.moonTarget, undefined);
  m.alive = false; m.moonPending = true;
  act(g, m.session, { type: 'moonchild', target: g.players[1].id });
  assert.equal(g.events.at(-1).text, 'Ana is the Moonchild and chooses Bo.'); assert.equal(g.moonTarget.by, m.id);
});

test('stopping early reveals everything and nobody wins', () => {
  const g = game(['chef', 'empath', 'soldier', 'poisoner', 'imp']); stopEarly(g);
  assert.equal(g.phase, 'ended'); assert.equal(g.winner, null);
});
