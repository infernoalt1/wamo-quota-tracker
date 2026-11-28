// In-person games: one phone deals the characters, then a human Storyteller runs the game with their own grimoire.
// Everything here runs in the browser; nothing is sent to the server.
import { ROLES, COUNTS } from './characters.mjs';

const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const pick = a => a[Math.floor(rand() * a.length)];
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const TYPES = ['townsfolk', 'outsider', 'minion', 'demon'];

export const MIN_PLAYERS = 5, MAX_PLAYERS = 15;
// A script's characters, optionally of one type, in the script's order.
export const charactersOf = (script, type) => Object.keys(ROLES).filter(id => ROLES[id].script === script && (!type || ROLES[id].type === type));
export const isEvil = id => ['minion', 'demon'].includes(ROLES[id]?.type);

// How many of each type a table of `n` should have, given the characters chosen so far. The Baron swaps two Townsfolk
// for Outsiders; the Godfather means one more or one fewer Outsider, so it allows two counts.
export function countsFor(n, chosen = []) {
  const [t, o, m] = COUNTS[n] || [0, 0, 0];
  let out = [o];
  if (chosen.includes('baron')) out = [o + 2];
  if (chosen.includes('godfather')) out = (o === 0 ? [1] : [o - 1, o + 1]);
  return { townsfolk: out.map(x => t + o - x), outsider: out, minion: [m], demon: [1] };
}
// Whether a chosen set of characters matches the standard counts.
export function standardSetup(n, chosen) {
  const want = countsFor(n, chosen), have = Object.fromEntries(TYPES.map(type => [type, chosen.filter(id => ROLES[id].type === type).length]));
  const i = want.outsider.indexOf(have.outsider);
  return i >= 0 && have.townsfolk === want.townsfolk[i] && have.minion === want.minion[0] && have.demon === 1;
}

// A random legal set of characters for `n` players.
export function randomCharacters(script, n) {
  const [, , m] = COUNTS[n], minions = shuffle(charactersOf(script, 'minion')).slice(0, m);
  const want = countsFor(n, minions), k = Math.floor(rand() * want.outsider.length), o = want.outsider[k], t = want.townsfolk[k];
  // A lone Townsfolk Washerwoman would have nobody to learn about (as in the online game).
  const townsfolk = shuffle(charactersOf(script, 'townsfolk').filter(r => t > 1 || r !== 'washerwoman')).slice(0, t);
  return [...townsfolk, ...shuffle(charactersOf(script, 'outsider')).slice(0, o), ...minions, pick(charactersOf(script, 'demon'))];
}

// Three characters not in play, for the Demon to claim. Nobody bluffs Drunk or Lunatic, and an Outsider bluff
// gives the game away at a table that should have no Outsiders.
function bluffsFor(script, n, taken) {
  const outsiders = COUNTS[n][1] > 0 ? charactersOf(script, 'outsider').filter(r => r !== 'drunk' && r !== 'lunatic') : [];
  return shuffle([...charactersOf(script, 'townsfolk'), ...outsiders].filter(r => !taken.includes(r))).slice(0, 3);
}

// Hand out `characters` to `names` (in seating order). `pins` maps a player's index to the character they must get;
// the rest are shuffled among everyone else. Returns the whole setup, for the Storyteller and for each player's look.
export function deal({ script, names, characters, pins = {} }) {
  const n = names.length;
  if (!COUNTS[n]) throw Error(`In-person games need ${MIN_PLAYERS}–${MAX_PLAYERS} players.`);
  if (characters.length !== n) throw Error(`Choose exactly ${n} characters, one for each player.`);
  if (new Set(characters).size !== n || characters.some(id => ROLES[id]?.script !== script)) throw Error('Each character can only be used once.');
  const pinned = Object.entries(pins).filter(([, id]) => id);
  if (pinned.some(([i, id]) => !names[i] || !characters.includes(id)) || new Set(pinned.map(([, id]) => id)).size !== pinned.length) throw Error('A character can only be given to one player.');
  const rest = shuffle(characters.filter(id => !pinned.some(([, p]) => p === id)));
  const roles = names.map((_, i) => pins[i] || rest.pop());
  const demon = roles.find(id => ROLES[id].type === 'demon');
  const players = names.map((name, i) => ({ name, role: roles[i], shown: roles[i] }));
  for (const p of players) {
    if (p.role === 'drunk') p.shown = pick(charactersOf(script, 'townsfolk').filter(r => !roles.includes(r)));
    if (p.role === 'lunatic') p.shown = demon || pick(charactersOf(script, 'demon'));
  }
  const setup = { script, players, bluffs: [], lunatic: null };
  setup.bluffs = bluffsFor(script, n, players.flatMap(p => [p.role, p.shown]));
  // The Lunatic believes they are the Demon, so they get a made-up version of the Demon's first-night information.
  const lunatic = players.find(p => p.role === 'lunatic');
  if (lunatic) setup.lunatic = { minions: shuffle(players.filter(p => p !== lunatic).map(p => p.name)).slice(0, roles.filter(id => ROLES[id].type === 'minion').length), bluffs: shuffle(bluffsFor(script, n, [])).slice(0, 3) };
  return setup;
}

// The Storyteller changes who the Drunk thinks they are. A bluff that now clashes is replaced.
export function setDrunkShown(setup, shown) {
  const players = setup.players.map(p => p.role === 'drunk' ? { ...p, shown } : p);
  const taken = players.flatMap(p => [p.role, p.shown]);
  let bluffs = setup.bluffs.filter(b => !taken.includes(b));
  if (bluffs.length < 3) bluffs = [...bluffs, ...bluffsFor(setup.script, players.length, [...taken, ...bluffs])].slice(0, 3);
  return { ...setup, players, bluffs };
}

// What a player learns when they look: their character (the Drunk and Lunatic see who they think they are) and,
// at seven or more players, the evil team's introductions.
export function lookFor(setup, i) {
  const p = setup.players[i], n = setup.players.length, others = setup.players.filter(x => x !== p);
  const look = { name: p.name, role: p.shown, info: [] };
  if (n < 7) return look;
  const minions = others.filter(x => ROLES[x.role].type === 'minion').map(x => x.name), demon = others.find(x => ROLES[x.role].type === 'demon');
  const names = ids => ids.map(id => ROLES[id].name).join(', ');
  if (ROLES[p.role].type === 'demon') {
    look.info.push(['Your Minions', minions.join(', ')], ['Bluffs (not in play)', names(setup.bluffs)]);
    const lunatic = others.find(x => x.role === 'lunatic');
    if (lunatic) look.info.push(['The Lunatic', `${lunatic.name} thinks they are the Demon`]);
  } else if (ROLES[p.role].type === 'minion') {
    look.info.push(['Your Demon', demon?.name || 'nobody'], ['Other Minions', minions.join(', ') || 'none']);
  } else if (p.role === 'lunatic') {
    look.info.push(['Your Minions', setup.lunatic.minions.join(', ')], ['Bluffs (not in play)', names(setup.lunatic.bluffs)]);
  }
  return look;
}
