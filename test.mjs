// Ember Court engine tests — run with `node test.mjs`.
// Covers dealing, suit-following, trick resolution, scoring and the
// kindle bonus, determinism, and the AI ladder ordering (a stronger
// rival must actually beat a weaker one over many seeded matches).

import assert from 'node:assert/strict';
import {
  SUITS, HAND_SIZE, MATCH_TARGET, RIVALS,
  buildDeck, courtPoints, beats, trickPoints,
  newMatch, legalPlays, isLegal, playCard, aiChoose, simulateMatch,
} from './game/src/engine.js';
import { makeRng, hashSeed } from './game/src/random.js';

let checks = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  checks += 1;
}
function eq(a, b, msg) {
  assert.equal(a, b, msg);
  checks += 1;
}

// ---- deck & points -------------------------------------------------
{
  const deck = buildDeck();
  eq(deck.length, 52, 'deck has 52 cards');
  eq(new Set(deck.map((c) => c.id)).size, 52, 'card ids unique');
  for (const suit of SUITS) eq(deck.filter((c) => c.suit === suit).length, 13, `${suit} has 13`);
  eq(courtPoints({ rank: 14 }), 3, 'ace is 3');
  eq(courtPoints({ rank: 13 }), 2, 'king is 2');
  eq(courtPoints({ rank: 12 }), 1, 'queen is 1');
  eq(courtPoints({ rank: 11 }), 1, 'jack is 1');
  eq(courtPoints({ rank: 10 }), 0, 'ten is 0');
  eq(courtPoints({ rank: 2 }), 0, 'two is 0');
}

// ---- trick resolution ----------------------------------------------
{
  const c = (suit, rank) => ({ id: `${suit}-${rank}`, suit, rank });
  ok(beats(c('hearts', 5), c('hearts', 4), 'spades'), 'higher of led suit wins');
  ok(!beats(c('hearts', 4), c('hearts', 5), 'spades'), 'lower of led suit loses');
  ok(beats(c('spades', 2), c('hearts', 14), 'spades'), 'lowest Ember trumps the ace');
  ok(!beats(c('clubs', 14), c('hearts', 2), 'spades'), 'off-suit ace cannot win');
  ok(beats(c('spades', 14), c('spades', 13), 'spades'), 'Ember ace beats Ember king');
  ok(!beats(c('hearts', 14), c('spades', 2), 'spades'), 'side ace cannot beat a led Ember');

  // scoring: base 1 + court captured + kindle for humble winners
  eq(trickPoints(c('hearts', 14), c('hearts', 13), c('hearts', 14)), 1 + 3 + 2, 'ace captures king');
  eq(trickPoints(c('hearts', 9), c('hearts', 8), c('hearts', 9)), 1, 'plain trick is 1');
  eq(trickPoints(c('hearts', 14), c('spades', 2), c('spades', 2)), 1 + 3 + 2, 'kindled trump upset');
  eq(trickPoints(c('hearts', 7), c('hearts', 6), c('hearts', 7)), 1 + 2, 'seven kindles');
  eq(trickPoints(c('hearts', 8), c('hearts', 6), c('hearts', 8)), 1, 'eight does not kindle');
}

// ---- dealing & legality over many seeds ----------------------------
for (let seed = 1; seed <= 300; seed++) {
  const s = newMatch(seed, seed % 3);
  eq(s.hands[0].length, HAND_SIZE, 'player dealt 10');
  eq(s.hands[1].length, HAND_SIZE, 'rival dealt 10');
  const dealt = [...s.hands[0], ...s.hands[1], s.trumpCard];
  eq(new Set(dealt.map((c) => c.id)).size, dealt.length, 'no duplicate dealt cards');
  eq(s.trump, s.trumpCard.suit, 'trump is the flipped suit');
  eq(s.turn, s.leader, 'leader to move');
  eq(legalPlays(s, s.turn).length, HAND_SIZE, 'leader may play anything');

  // play the whole match with the first legal card; invariants hold
  let guard = 0;
  while (s.phase === 'round' && guard++ < 3000) {
    const p = s.turn;
    const legal = legalPlays(s, p);
    ok(legal.length >= 1, 'always a legal play');
    if (s.trick.length === 1) {
      const led = s.trick[0].card.suit;
      const hasLed = s.hands[p].some((c) => c.suit === led);
      if (hasLed) ok(legal.every((c) => c.suit === led), 'must follow suit when able');
      else eq(legal.length, s.hands[p].length, 'void in led suit may play anything');
    }
    const before = s.scores[0] + s.scores[1];
    const ev = playCard(s, p, legal[0].id);
    if (ev.trickComplete) {
      eq(s.scores[0] + s.scores[1], before + ev.points, 'trick points land in scores');
      ok(ev.points >= 1 && ev.points <= 1 + 3 + 2 + 2, 'trick points in range');
    }
  }
  eq(s.phase, 'match-end', 'match terminates');
  ok(s.winner === 0 || s.winner === 1, 'someone wins');
  ok(s.scores[s.winner] >= MATCH_TARGET, 'winner reached the target');
  ok(s.scores[s.winner] > s.scores[1 - s.winner], 'winner ahead on points');
}

// ---- illegal plays are refused --------------------------------------
{
  const s = newMatch('illegal', 0);
  const other = 1 - s.turn;
  assert.throws(() => playCard(s, other, s.hands[other][0].id), /turn/);
  checks += 1;
  assert.throws(() => playCard(s, s.turn, 'spades-99'), /not in hand/);
  checks += 1;
  // force a follow-suit violation if the deal allows one
  const leader = s.turn;
  const leadCard = s.hands[leader][0];
  playCard(s, leader, leadCard.id);
  const follower = s.turn;
  const offSuit = s.hands[follower].find((c) => c.suit !== leadCard.suit);
  const hasLed = s.hands[follower].some((c) => c.suit === leadCard.suit);
  if (offSuit && hasLed) {
    eq(isLegal(s, follower, offSuit.id), false, 'off-suit is illegal while holding led suit');
    assert.throws(() => playCard(s, follower, offSuit.id), /follow suit/);
    checks += 1;
  }
}

// ---- determinism -----------------------------------------------------
{
  const a = simulateMatch('ember-42', 'medium', 'hard');
  const b = simulateMatch('ember-42', 'medium', 'hard');
  eq(a.plays, b.plays, 'same seed, same number of plays');
  eq(a.state.scores.join('-'), b.state.scores.join('-'), 'same seed, same score');
  eq(a.state.winner, b.state.winner, 'same seed, same winner');
  const c = simulateMatch('ember-43', 'medium', 'hard');
  ok(c.state.scores.join('-') !== a.state.scores.join('-') || c.plays !== a.plays,
    'different seed, different duel');
  eq(hashSeed('court'), hashSeed('court'), 'seed hashing stable');
  const rng = makeRng(7);
  const shuffled = rng.shuffle(buildDeck());
  eq(new Set(shuffled.map((x) => x.id)).size, 52, 'shuffle is a permutation');
}

// ---- AI always plays legally, at every level -------------------------
for (const level of ['easy', 'medium', 'hard']) {
  for (let seed = 0; seed < (level === 'hard' ? 20 : 60); seed++) {
    const s = newMatch(`ai-${level}-${seed}`, 0);
    const rng = makeRng(seed * 31 + 7);
    let guard = 0;
    while (s.phase === 'round' && guard++ < 3000) {
      const p = s.turn;
      const card = aiChoose(s, p, level, rng);
      ok(isLegal(s, p, card.id), `${level} AI plays legally`);
      playCard(s, p, card.id);
    }
    eq(s.phase, 'match-end', `${level} match terminates`);
  }
}

// ---- the ladder is real: stronger AI beats weaker --------------------
function winRate(levelA, levelB, matches, tag) {
  let wins = 0;
  for (let i = 0; i < matches; i++) {
    const { state } = simulateMatch(`${tag}-${i}`, levelA, levelB);
    if (state.winner === 0) wins += 1;
  }
  return wins / matches;
}
{
  const hardVsEasy = winRate('hard', 'easy', 60, 'ladder-he');
  const mediumVsEasy = winRate('medium', 'easy', 80, 'ladder-me');
  const hardVsMedium = winRate('hard', 'medium', 80, 'ladder-hm');
  const easyMirror = winRate('easy', 'easy', 200, 'mirror-easy');
  console.log(`AI ladder: hard>easy ${(hardVsEasy * 100).toFixed(0)}%, ` +
    `medium>easy ${(mediumVsEasy * 100).toFixed(0)}%, ` +
    `hard>medium ${(hardVsMedium * 100).toFixed(0)}%, ` +
    `easy mirror ${(easyMirror * 100).toFixed(0)}%`);
  ok(hardVsEasy > 0.62, 'the Ember King crushes Pip');
  ok(mediumVsEasy > 0.58, 'Vera beats Pip');
  ok(hardVsMedium > 0.52, 'the Ember King edges Vera');
  ok(easyMirror > 0.32 && easyMirror < 0.68, 'mirror match is roughly fair');
  eq(RIVALS.length, 3, 'three rivals on the ladder');
  eq(RIVALS.map((r) => r.level).join(','), 'easy,medium,hard', 'ladder ascends');
}

console.log(`All Ember Court tests passed (${checks} assertions).`);
