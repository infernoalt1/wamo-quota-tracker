import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, COUNTS } from '../lib/characters.mjs';
import { countsFor, standardSetup, randomCharacters, deal, lookFor, setDrunkShown, charactersOf, isEvil } from '../lib/deal.mjs';

const names = n => ['Ana', 'Bo', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lu', 'Mo', 'Ned', 'Oz'].slice(0, n);
const typeOf = id => ROLES[id].type;

test('counts follow the table size, with the Baron and Godfather changing the Outsiders', () => {
  assert.deepEqual(countsFor(7), { townsfolk: [5], outsider: [0], minion: [1], demon: [1] });
  assert.deepEqual(countsFor(7, ['baron']), { townsfolk: [3], outsider: [2], minion: [1], demon: [1] });
  assert.deepEqual(countsFor(8, ['godfather']).outsider, [0, 2]);
  assert.deepEqual(countsFor(7, ['godfather']), { townsfolk: [4], outsider: [1], minion: [1], demon: [1] });
  assert.equal(standardSetup(5, ['chef', 'empath', 'monk', 'poisoner', 'imp']), true);
  assert.equal(standardSetup(5, ['chef', 'empath', 'butler', 'poisoner', 'imp']), false);
});

test('a random deal is always a standard setup, for both scripts and every table size', () => {
  for (const script of ['tb', 'bmr']) for (let n = 5; n <= 15; n++) for (let k = 0; k < 40; k++) {
    const chars = randomCharacters(script, n);
    assert.equal(chars.length, n);assert.equal(new Set(chars).size, n);
    assert(chars.every(id => ROLES[id].script === script), `${script} only`);
    assert(standardSetup(n, chars), `${script} ${n}: ${chars.join(',')}`);
  }
});

test('everyone gets one character, pinned players get theirs, and the Drunk sees a Townsfolk not in play', () => {
  const chars = ['chef', 'empath', 'monk', 'fortune_teller', 'slayer', 'drunk', 'poisoner', 'imp'];
  for (let k = 0; k < 50; k++) {
    const s = deal({ script: 'tb', names: names(8), characters: chars, pins: { 2: 'imp', 0: 'chef' } });
    assert.deepEqual(s.players.map(p => p.role).sort(), [...chars].sort());
    assert.equal(s.players[2].role, 'imp');assert.equal(s.players[0].role, 'chef');
    const drunk = s.players.find(p => p.role === 'drunk');
    assert.equal(typeOf(drunk.shown), 'townsfolk');assert(!chars.includes(drunk.shown));
    // Bluffs are three characters nobody has or thinks they have; Outsider bluffs only when Outsiders belong at this size.
    assert.equal(s.bluffs.length, 3);
    assert(s.bluffs.every(b => !chars.includes(b) && b !== drunk.shown && b !== 'drunk'));
  }
  for (let k = 0; k < 30; k++) assert(deal({ script: 'tb', names: names(7), characters: ['chef', 'empath', 'monk', 'slayer', 'virgin', 'poisoner', 'imp'] }).bluffs.every(b => typeOf(b) === 'townsfolk'));
});

test('bad deals are refused', () => {
  const chars = ['chef', 'empath', 'monk', 'poisoner', 'imp'];
  assert.throws(() => deal({ script: 'tb', names: names(4), characters: chars.slice(0, 4) }), /5–15/);
  assert.throws(() => deal({ script: 'tb', names: names(5), characters: chars.slice(0, 4) }), /exactly 5/);
  assert.throws(() => deal({ script: 'tb', names: names(5), characters: ['chef', 'chef', 'monk', 'poisoner', 'imp'] }), /once/);
  assert.throws(() => deal({ script: 'bmr', names: names(5), characters: chars }), /once/);
  assert.throws(() => deal({ script: 'tb', names: names(5), characters: chars, pins: { 0: 'imp', 1: 'imp' } }), /one player/);
  assert.throws(() => deal({ script: 'tb', names: names(5), characters: chars, pins: { 0: 'baron' } }), /one player/);
});

test('players see only their own character, and evil players meet at seven or more', () => {
  const chars = ['chef', 'empath', 'monk', 'slayer', 'virgin', 'poisoner', 'imp'];
  const s = deal({ script: 'tb', names: names(7), characters: chars, pins: { 0: 'imp', 1: 'poisoner', 2: 'chef' } });
  assert.deepEqual(lookFor(s, 2), { name: 'Cy', role: 'chef', info: [] });
  const demon = lookFor(s, 0);assert.equal(demon.role, 'imp');
  assert.deepEqual(demon.info[0], ['Your Minions', 'Bo']);assert.equal(demon.info[1][0], 'Bluffs (not in play)');
  assert.deepEqual(lookFor(s, 1).info, [['Your Demon', 'Ana'], ['Other Minions', 'none']]);
  // Five or six players: no introductions.
  const small = deal({ script: 'tb', names: names(5), characters: ['chef', 'empath', 'monk', 'poisoner', 'imp'], pins: { 0: 'imp' } });
  assert.deepEqual(lookFor(small, 0).info, []);
});

test('the Lunatic thinks they are the Demon and gets made-up information; the Demon learns who they are', () => {
  const chars = ['grandmother', 'sailor', 'exorcist', 'innkeeper', 'gambler', 'lunatic', 'assassin', 'zombuul'];
  const s = deal({ script: 'bmr', names: names(8), characters: chars, pins: { 0: 'lunatic', 1: 'zombuul', 2: 'assassin' } });
  const l = lookFor(s, 0);assert.equal(l.role, 'zombuul');
  assert.equal(l.info[0][0], 'Your Minions');assert.equal(l.info[0][1].split(', ').length, 1);
  assert.deepEqual(lookFor(s, 1).info.at(-1), ['The Lunatic', 'Ana thinks they are the Demon']);
});

test('the Storyteller can choose who the Drunk thinks they are, and a clashing bluff is replaced', () => {
  const chars = ['chef', 'empath', 'monk', 'slayer', 'drunk', 'poisoner', 'imp', 'virgin'];
  let s = deal({ script: 'tb', names: names(8), characters: chars });
  const target = s.bluffs.find(b => typeOf(b) === 'townsfolk') || charactersOf('tb', 'townsfolk').find(r => !chars.includes(r));
  s = setDrunkShown(s, target);
  assert.equal(s.players.find(p => p.role === 'drunk').shown, target);
  assert.equal(s.bluffs.length, 3);assert(!s.bluffs.includes(target));
});

test('the counts table covers every size the in-person mode allows', () => { for (let n = 5; n <= 15; n++) assert(COUNTS[n]); });
