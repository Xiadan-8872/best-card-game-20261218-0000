// Ember Court — pure game engine (no DOM, no timers).
//
// A two-player trick-taking duel. Each round both duelists hold ten
// cards and a flipped card names the Ember (trump) suit. You must
// follow the led suit if you can; the highest Ember wins the trick,
// otherwise the highest card of the led suit. Tricks are worth a base
// point plus the court points captured in them (A=3, K=2, Q=1, J=1),
// and winning a trick with a humble card (7 or lower) kindles a
// +2 bonus — the court's favourite upset. First to 50 points takes
// the match; three rivals wait on the ladder.
//
// The engine is deterministic: a seed fixes every shuffle, and the
// AI only ever consults the rng it is handed.

import { makeRng } from './random.js';

export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
export const SUIT_GLYPH = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
export const SUIT_NAME = { spades: 'Spades', hearts: 'Hearts', diamonds: 'Diamonds', clubs: 'Clubs' };
export const RANK_LABEL = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const HAND_SIZE = 10;
export const MATCH_TARGET = 50;
export const KINDLE_MAX_RANK = 7;
export const KINDLE_BONUS = 2;

export const RIVALS = [
  {
    name: 'Pip the Page',
    title: 'First rival · gentle',
    level: 'easy',
    blurb: 'A cheerful page who plays by feel and forgets the trump count.',
  },
  {
    name: 'Vera of the Veil',
    title: 'Second rival · cunning',
    level: 'medium',
    blurb: 'She ducks cheap tricks, hoards her Embers, and strikes for court points.',
  },
  {
    name: 'The Ember King',
    title: 'Final rival · ruthless',
    level: 'hard',
    blurb: 'He counts every card that has fallen and spends nothing without profit.',
  },
];

export function rankLabel(rank) {
  return RANK_LABEL[rank] ?? String(rank);
}

export function cardName(card) {
  return `${rankLabel(card.rank)}${SUIT_GLYPH[card.suit]}`;
}

export function courtPoints(card) {
  if (card.rank === 14) return 3;
  if (card.rank === 13) return 2;
  if (card.rank === 12 || card.rank === 11) return 1;
  return 0;
}

export function buildDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ id: `${suit}-${rank}`, suit, rank });
    }
  }
  return deck;
}

// Does `follow` beat `lead` given the Ember suit?
export function beats(follow, lead, trump) {
  if (follow.suit === lead.suit) return follow.rank > lead.rank;
  return follow.suit === trump;
}

// Points a completed trick awards its winner.
export function trickPoints(leadCard, followCard, winningCard) {
  let pts = 1 + courtPoints(leadCard) + courtPoints(followCard);
  if (winningCard.rank <= KINDLE_MAX_RANK) pts += KINDLE_BONUS;
  return pts;
}

export function newMatch(seed, rivalIndex = 0) {
  const state = {
    seed: String(seed),
    rivalIndex,
    scores: [0, 0], // [player, rival]
    round: 0,
    phase: 'round', // 'round' | 'match-end'
    winner: null,
    stats: { tricksWon: [0, 0], kindles: [0, 0], courtCaptured: [0, 0], rounds: 0 },
    rngState: null,
  };
  const rng = makeRng(`ember-court:${state.seed}:${rivalIndex}`);
  state._rng = rng;
  startRound(state);
  return state;
}

export function startRound(state) {
  const rng = state._rng;
  const deck = rng.shuffle(buildDeck());
  state.round += 1;
  state.stats.rounds = state.round;
  state.hands = [deck.slice(0, HAND_SIZE), deck.slice(HAND_SIZE, HAND_SIZE * 2)];
  state.trumpCard = deck[HAND_SIZE * 2];
  state.trump = state.trumpCard.suit;
  state.unseen = deck.slice(HAND_SIZE * 2 + 1); // never dealt; counting is partial
  state.leader = state.round % 2 === 1 ? 0 : 1; // alternate the first lead
  state.turn = state.leader;
  state.trick = []; // [{player, card}]
  state.played = []; // every card played this round, in order
  state.voids = [[], []]; // suits each player has shown void in
  state.tricksPlayed = 0;
  state.roundPoints = [0, 0];
  state.lastTrick = null;
  sortHand(state.hands[0], state.trump);
  sortHand(state.hands[1], state.trump);
  return state;
}

export function sortHand(hand, trump) {
  const suitOrder = (s) => (s === trump ? 0 : 1 + SUITS.indexOf(s));
  hand.sort((a, b) => suitOrder(a.suit) - suitOrder(b.suit) || b.rank - a.rank);
  return hand;
}

export function legalPlays(state, player) {
  const hand = state.hands[player];
  if (state.trick.length === 0) return hand.slice();
  const led = state.trick[0].card.suit;
  const following = hand.filter((c) => c.suit === led);
  return following.length > 0 ? following : hand.slice();
}

export function isLegal(state, player, cardId) {
  return legalPlays(state, player).some((c) => c.id === cardId);
}

// Play a card. Returns an event describing what happened; throws on
// an illegal play so UI bugs surface instead of corrupting a match.
export function playCard(state, player, cardId) {
  if (state.phase !== 'round') throw new Error('match is over');
  if (state.turn !== player) throw new Error(`not player ${player}'s turn`);
  const hand = state.hands[player];
  const idx = hand.findIndex((c) => c.id === cardId);
  if (idx < 0) throw new Error(`card ${cardId} not in hand`);
  if (!isLegal(state, player, cardId)) throw new Error(`card ${cardId} does not follow suit`);
  const [card] = hand.splice(idx, 1);
  if (state.trick.length === 1 && card.suit !== state.trick[0].card.suit
      && !state.voids[player].includes(state.trick[0].card.suit)) {
    state.voids[player].push(state.trick[0].card.suit); // shown void: public information
  }
  state.trick.push({ player, card });
  state.played.push(card);
  const event = { type: 'play', player, card, trickComplete: false };

  if (state.trick.length < 2) {
    state.turn = 1 - player;
    return event;
  }

  const [lead, follow] = state.trick;
  const followWins = beats(follow.card, lead.card, state.trump);
  const winner = followWins ? follow.player : lead.player;
  const winningCard = followWins ? follow.card : lead.card;
  const pts = trickPoints(lead.card, follow.card, winningCard);
  const kindled = winningCard.rank <= KINDLE_MAX_RANK;
  state.roundPoints[winner] += pts;
  state.scores[winner] += pts;
  state.stats.tricksWon[winner] += 1;
  if (kindled) state.stats.kindles[winner] += 1;
  state.stats.courtCaptured[winner] += courtPoints(lead.card) + courtPoints(follow.card);
  state.tricksPlayed += 1;
  state.lastTrick = {
    lead: lead.card,
    follow: follow.card,
    leader: lead.player,
    winner,
    points: pts,
    kindled,
  };
  state.trick = [];
  state.leader = winner;
  state.turn = winner;
  event.trickComplete = true;
  event.winner = winner;
  event.points = pts;
  event.kindled = kindled;

  if (state.hands[0].length === 0) {
    event.roundComplete = true;
    const [a, b] = state.scores;
    if ((a >= MATCH_TARGET || b >= MATCH_TARGET) && a !== b) {
      state.phase = 'match-end';
      state.winner = a > b ? 0 : 1;
      event.matchComplete = true;
    } else {
      startRound(state);
      event.nextRound = state.round;
    }
  }
  return event;
}

// ---------------------------------------------------------------- AI

function handBySuit(hand) {
  const by = { spades: [], hearts: [], diamonds: [], clubs: [] };
  for (const c of hand) by[c.suit].push(c);
  for (const s of SUITS) by[s].sort((a, b) => b.rank - a.rank);
  return by;
}

function shedValue(card, trump) {
  // What it costs me to throw this card away: court points handed to
  // the opponent, plus the future value of a high card or an Ember.
  let v = courtPoints(card) * 3 + Math.max(0, card.rank - 9);
  if (card.suit === trump) v += 7;
  return v;
}

function winCost(card, trump) {
  // What winning with this card spends.
  let v = card.rank;
  if (card.suit === trump) v += 9; // Embers are precious
  v += courtPoints(card) * 2;
  return v;
}

export function aiChoose(state, player, level, rng) {
  const legal = legalPlays(state, player);
  if (legal.length === 1) return legal[0];
  if (level === 'easy') return easyChoose(state, player, legal, rng);
  if (level === 'hard') return monteCarloChoose(state, player, legal, rng);
  return thinkingChoose(state, player, legal, rng);
}

// The Ember King counts. For each legal card he imagines many
// possible opposing hands — every card he has not seen, respecting
// the suits the opponent has shown void in — plays the rest of the
// round out against a cunning (medium) opponent in each imagined
// world, and chooses the card with the best average outcome. The
// undealt stock means he never knows; he plays the odds, exactly
// like a strong human card-counter.
function cloneForSim(state, opponentHand) {
  return {
    seed: state.seed,
    rivalIndex: state.rivalIndex,
    scores: state.scores.slice(),
    round: state.round,
    phase: state.phase,
    winner: state.winner,
    stats: {
      tricksWon: state.stats.tricksWon.slice(),
      kindles: state.stats.kindles.slice(),
      courtCaptured: state.stats.courtCaptured.slice(),
      rounds: state.stats.rounds,
    },
    _rng: makeRng('sim-stock'),
    hands: [state.hands[0].slice(), state.hands[1].slice()],
    trumpCard: state.trumpCard,
    trump: state.trump,
    unseen: [],
    leader: state.leader,
    turn: state.turn,
    trick: state.trick.slice(),
    played: state.played.slice(),
    voids: [state.voids[0].slice(), state.voids[1].slice()],
    tricksPlayed: state.tricksPlayed,
    roundPoints: state.roundPoints.slice(),
    lastTrick: state.lastTrick,
  };
}

function monteCarloChoose(state, player, legal, rng) {
  const opponent = 1 - player;
  const seen = new Set(state.played.map((c) => c.id));
  for (const c of state.hands[player]) seen.add(c.id);
  seen.add(state.trumpCard.id);
  const voidSuits = new Set(state.voids[opponent]);
  const unknown = buildDeck().filter((c) => !seen.has(c.id) && !voidSuits.has(c.suit));
  const oppCount = state.hands[opponent].length;
  const worlds = 28;
  let best = legal[0];
  let bestValue = -Infinity;
  for (const candidate of legal) {
    let total = 0;
    for (let w = 0; w < worlds; w++) {
      const imagined = rng.shuffle(unknown).slice(0, oppCount);
      const sim = cloneForSim(state, imagined);
      sim.hands[opponent] = imagined;
      sortHand(sim.hands[opponent], sim.trump);
      const simRng = makeRng(rng.int(1 << 30));
      let event = playCard(sim, player, candidate.id);
      let guard = 0;
      while (!event.roundComplete && sim.phase === 'round' && guard++ < 40) {
        const p = sim.turn;
        const card = thinkingChoose(sim, p, legalPlays(sim, p), simRng);
        event = playCard(sim, p, card.id);
      }
      let value = sim.scores[player] - sim.scores[opponent];
      if (event.matchComplete) value += sim.winner === player ? 25 : -25;
      total += value;
    }
    const mean = total / worlds;
    if (mean > bestValue) {
      bestValue = mean;
      best = candidate;
    }
  }
  return best;
}

function easyChoose(state, player, legal, rng) {
  // Pip: often just plays something, sometimes remembers to try.
  if (rng.chance(0.5)) return rng.pick(legal);
  if (state.trick.length === 1) {
    const lead = state.trick[0].card;
    const winners = legal.filter((c) => beats(c, lead, state.trump));
    if (winners.length && rng.chance(0.7)) {
      return winners.sort((a, b) => a.rank - b.rank)[0];
    }
  }
  return legal.slice().sort((a, b) => a.rank - b.rank)[0];
}

function thinkingChoose(state, player, legal, rng) {
  const trump = state.trump;
  const hand = state.hands[player];
  const tricksLeft = hand.length;

  if (state.trick.length === 1) {
    // ---- following ----
    const lead = state.trick[0].card;
    const atStake = 1 + courtPoints(lead); // before my card's court points
    const winners = legal
      .filter((c) => beats(c, lead, trump))
      .sort((a, b) => winCost(a, trump) - winCost(b, trump));
    const losers = legal
      .filter((c) => !beats(c, lead, trump))
      .sort((a, b) => shedValue(a, trump) - shedValue(b, trump));

    if (winners.length) {
      const cheapest = winners[0];
      const gain = trickPoints(lead, cheapest, cheapest);
      const spendsTrump = cheapest.suit === trump && lead.suit !== trump;
      // Kindle hunting: a humble winner is worth reaching for.
      const kindle = cheapest.rank <= KINDLE_MAX_RANK;
      let want = false;
      if (kindle) want = true;
      else if (!spendsTrump && cheapest.rank <= 11) want = true;
      else if (gain >= 5) want = true;
      else if (spendsTrump && gain >= 4 && cheapest.rank <= 9) want = true;
      else if (tricksLeft <= 2) want = true;
      else if (!spendsTrump && atStake >= 3) want = true;
      // Behind in the race, fight harder for every trick.
      if (state.scores[player] < state.scores[1 - player] - 12) want = true;
      if (want) return cheapest;
    }
    if (losers.length) {
      // Duck: give away the least valuable card. If forced to follow
      // with a court card, at least keep the higher one for later.
      return losers[0];
    }
    // Every legal card wins (e.g. only Embers left): win as cheaply
    // as possible, preferring a kindle.
    return winners[0];
  }

  // ---- leading ----
  const by = handBySuit(hand);
  const trumps = by[trump];
  const sideSuits = SUITS.filter((s) => s !== trump && by[s].length > 0);

  // Vera sometimes leads her ace, sometimes probes low.
  for (const s of sideSuits) {
    if (by[s][0].rank === 14 && rng.chance(0.65)) return by[s][0];
  }

  // Default lead: lowest card of the longest side suit; keep Embers
  // and court cards back. Only lead trump when nothing else remains.
  if (sideSuits.length) {
    const suit = sideSuits.slice().sort((a, b) => by[b].length - by[a].length)[0];
    const cards = by[suit];
    const low = cards[cards.length - 1];
    // Avoid leading a bare king/queen into a possible ace if a
    // humbler suit exists.
    if (low.rank >= 12 && sideSuits.length > 1) {
      const alt = sideSuits
        .map((s) => by[s][by[s].length - 1])
        .sort((a, b) => a.rank - b.rank)[0];
      return alt;
    }
    return low;
  }
  return trumps.slice().sort((a, b) => a.rank - b.rank)[0];
}

// Play a whole match AI-vs-AI. Used by the tests to prove the ladder
// is ordered (hard beats easy) and that matches always terminate.
export function simulateMatch(seed, levelA, levelB, maxPlays = 4000) {
  const state = newMatch(seed, 0);
  const rngA = makeRng(`sim-a:${seed}`);
  const rngB = makeRng(`sim-b:${seed}`);
  let plays = 0;
  while (state.phase === 'round' && plays < maxPlays) {
    const p = state.turn;
    const card = aiChoose(state, p, p === 0 ? levelA : levelB, p === 0 ? rngA : rngB);
    playCard(state, p, card.id);
    plays += 1;
  }
  return { state, plays };
}
