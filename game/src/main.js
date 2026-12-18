// Ember Court — browser UI. All rules live in engine.js; this file
// renders the table, animates tricks, and paces the rival's plays.

import {
  RIVALS, SUIT_GLYPH, SUIT_NAME, MATCH_TARGET,
  newMatch, legalPlays, playCard, aiChoose, rankLabel, cardName,
} from './engine.js';
import { makeRng } from './random.js';
import { sfx, setMuted, isMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const RIVAL_FACE = ['🃏', '🎭', '👑'];

let rivalIndex = 0;
let beaten = new Set();
let state = null;
let aiRng = null;
let busy = false; // true while a trick is being shown/collected
let started = false;

function freshSeed() {
  return params.get('seed') || String(Math.floor(Math.random() * 900000) + 100000);
}

function cardEl(card, { faceUp = true, trump = null } = {}) {
  const el = document.createElement('div');
  if (!faceUp) {
    el.className = 'card back';
    return el;
  }
  const red = card.suit === 'hearts' || card.suit === 'diamonds';
  el.className = 'card' + (red ? ' red' : '') + (card.rank >= 11 ? ' court' : '')
    + (card.suit === trump ? ' ember' : '');
  el.dataset.cardId = card.id;
  const label = rankLabel(card.rank);
  const glyph = SUIT_GLYPH[card.suit];
  const centre = card.rank >= 11 ? label : glyph;
  el.innerHTML =
    `<div class="corner tl"><span class="r">${label}</span><span class="s">${glyph}</span></div>` +
    `<div class="pip">${centre}</div>` +
    `<div class="corner br"><span class="r">${label}</span><span class="s">${glyph}</span></div>` +
    (card.suit === trump ? '<div class="ember-tag">🔥</div>' : '');
  el.title = `${label} of ${SUIT_NAME[card.suit]}${card.suit === trump ? ' (Ember)' : ''}`;
  return el;
}

function say(html) {
  $('message').innerHTML = html;
}

function renderLadder() {
  $('ladder').innerHTML = RIVALS.map((r, i) => `
    <div class="rival-card ${beaten.has(i) ? 'beaten' : ''} ${i === rivalIndex && !beaten.has(i) ? 'next' : ''}">
      <div class="face">${RIVAL_FACE[i]}</div>
      <div class="name">${r.name}</div>
      <div class="title">${r.title}</div>
      <div class="blurb">${r.blurb}</div>
    </div>`).join('');
}

function renderScores() {
  $('player-score').textContent = state.scores[0];
  $('rival-score').textContent = state.scores[1];
  $('rival-name').textContent = RIVALS[rivalIndex].name;
  $('round-chip').textContent = `Round ${state.round} · trick ${Math.min(state.tricksPlayed + 1, 10)}/10`;
  $('seed-chip').textContent = `seed ${state.seed}`;
  const need = (s) => (s >= MATCH_TARGET ? 'at the target!' : `${MATCH_TARGET - s} to go`);
  $('player-sub').textContent = need(state.scores[0]);
  $('rival-sub').textContent = need(state.scores[1]);
  $('player-panel').classList.toggle('active', started && state.turn === 0 && !busy);
  $('rival-panel').classList.toggle('active', started && state.turn === 1 && !busy);
}

function renderHands({ dealIn = false } = {}) {
  const rivalHand = $('rival-hand');
  rivalHand.innerHTML = '';
  state.hands[1].forEach((_, i) => {
    const el = cardEl(null, { faceUp: false });
    el.style.transform = `rotate(${(i - (state.hands[1].length - 1) / 2) * 2.4}deg)`;
    if (dealIn) { el.classList.add('deal-in'); el.style.animationDelay = `${i * 45}ms`; }
    rivalHand.appendChild(el);
  });

  const legal = started && state.turn === 0 && !busy && state.phase === 'round'
    ? new Set(legalPlays(state, 0).map((c) => c.id))
    : new Set();
  const playerHand = $('player-hand');
  playerHand.innerHTML = '';
  state.hands[0].forEach((card, i) => {
    const el = cardEl(card, { trump: state.trump });
    const tilt = (i - (state.hands[0].length - 1) / 2) * 2.2;
    el.style.transform = `rotate(${tilt}deg) translateY(${Math.abs(tilt) * 1.1}px)`;
    if (dealIn) { el.classList.add('deal-in'); el.style.animationDelay = `${i * 45}ms`; }
    if (legal.has(card.id)) {
      el.classList.add('playable');
      el.addEventListener('click', () => humanPlay(card.id, el));
    } else if (started && state.turn === 0 && !busy) {
      el.classList.add('dim');
      el.addEventListener('click', () => {
        el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
        sfx.illegal();
        say(`You must follow <b>${SUIT_NAME[state.trick[0].card.suit]}</b> ${SUIT_GLYPH[state.trick[0].card.suit]} if you can.`);
      });
    }
    playerHand.appendChild(el);
  });
}

function renderTrick(cards) {
  // cards: [{player, card}] in play order; slots keep lead left, answer right.
  const trick = $('trick');
  trick.className = '';
  trick.innerHTML = '';
  const lead = cards[0];
  const follow = cards[1];
  if (lead) {
    const el = cardEl(lead.card, { trump: state.trump });
    if (lead.player === 1) el.classList.add('from-rival');
    trick.appendChild(el);
  } else {
    trick.innerHTML += '<div class="slot">lead</div>';
  }
  if (follow) {
    const el = cardEl(follow.card, { trump: state.trump });
    if (follow.player === 1) el.classList.add('from-rival');
    trick.appendChild(el);
  } else {
    trick.innerHTML += '<div class="slot">answer</div>';
  }
}

function renderTrump() {
  const box = $('trump-card');
  box.innerHTML = '';
  const el = cardEl(state.trumpCard, { trump: state.trump });
  el.id = '';
  box.appendChild(el);
  $('trump-name').textContent = `${SUIT_NAME[state.trump]} burn as Embers`;
}

function renderAll(opts) {
  renderScores();
  renderHands(opts);
  renderTrump();
  if (!busy) renderTrick(state.trick);
}

function startMatch(seed) {
  state = newMatch(seed, rivalIndex);
  aiRng = makeRng(`ai:${seed}:${rivalIndex}`);
  busy = false;
  started = true;
  $('menu-overlay').classList.add('hidden');
  $('end-overlay').classList.add('hidden');
  renderLadder();
  renderAll({ dealIn: true });
  sfx.deal();
  const rival = RIVALS[rivalIndex];
  if (state.turn === 0) {
    say(`Round 1 — Embers are <b>${SUIT_NAME[state.trump]}</b> ${SUIT_GLYPH[state.trump]}. You lead against ${rival.name}.`);
  } else {
    say(`Round 1 — Embers are <b>${SUIT_NAME[state.trump]}</b> ${SUIT_GLYPH[state.trump]}. ${rival.name} leads…`);
    scheduleAi();
  }
}

function scheduleAi() {
  setTimeout(() => {
    if (!started || busy || state.phase !== 'round' || state.turn !== 1) return;
    const card = aiChoose(state, 1, RIVALS[rivalIndex].level, aiRng);
    doPlay(1, card.id);
  }, 680);
}

function humanPlay(cardId) {
  if (busy || state.turn !== 0 || state.phase !== 'round') return;
  sfx.unlock();
  doPlay(0, cardId);
}

function doPlay(player, cardId) {
  const trickBefore = state.trick.slice();
  const event = playCard(state, player, cardId);
  sfx.play();

  if (!event.trickComplete) {
    renderAll();
    if (player === 1) {
      say(`${RIVALS[rivalIndex].name} leads the <b>${cardName(event.card)}</b> — follow ${SUIT_NAME[event.card.suit]} if you can.`);
    } else {
      say(`You lead the <b>${cardName(event.card)}</b>.`);
      scheduleAi();
    }
    return;
  }

  // Trick resolved inside the engine; hold both cards on the table
  // so the result can be read, then sweep them to the winner.
  busy = true;
  const shown = [...trickBefore, { player, card: event.card }];
  renderScores();
  renderTrick(shown);
  renderHands();
  const winnerName = event.winner === 0 ? 'You take' : `${RIVALS[rivalIndex].name} takes`;
  if (event.kindled) {
    sfx.kindle();
    say(`<span class="kindle">🔥 Kindled!</span> ${winnerName} the trick for <b>${event.points}</b> points — a humble card wins the court.`);
  } else if (event.winner === 0) {
    sfx.winTrick();
    say(`${winnerName} the trick for <b>${event.points}</b> point${event.points === 1 ? '' : 's'}.`);
  } else {
    sfx.loseTrick();
    say(`${winnerName} the trick for <b>${event.points}</b> point${event.points === 1 ? '' : 's'}.`);
  }

  setTimeout(() => {
    $('trick').className = event.winner === 0 ? 'collect-player' : 'collect-rival';
    setTimeout(() => {
      busy = false;
      if (event.matchComplete) {
        renderAll();
        showEnd();
        return;
      }
      if (event.roundComplete) {
        renderAll({ dealIn: true });
        sfx.deal();
        say(`Round ${state.round} — Embers are <b>${SUIT_NAME[state.trump]}</b> ${SUIT_GLYPH[state.trump]}. ` +
          (state.turn === 0 ? 'You lead.' : `${RIVALS[rivalIndex].name} leads…`));
      } else {
        renderAll();
        if (state.turn === 0) say('Your lead — choose a card.');
      }
      if (state.turn === 1) scheduleAi();
    }, 520);
  }, 1050);
}

function showEnd() {
  const won = state.winner === 0;
  const rival = RIVALS[rivalIndex];
  if (won) beaten.add(rivalIndex);
  const crowned = won && rivalIndex === RIVALS.length - 1;
  $('end-title').textContent = crowned ? '👑 The Ember Crown is yours'
    : won ? 'Victory at court' : 'The court turns away';
  $('end-text').innerHTML = crowned
    ? `You defeated <b>${rival.name}</b> ${state.scores[0]}–${state.scores[1]} and swept the ladder. ` +
      'Every Ember in the hall bows to the new champion.'
    : won
      ? `You defeated <b>${rival.name}</b> ${state.scores[0]}–${state.scores[1]}. ` +
        `Next waits <b>${RIVALS[rivalIndex + 1].name}</b> — ${RIVALS[rivalIndex + 1].blurb}`
      : `<b>${rival.name}</b> takes the match ${state.scores[1]}–${state.scores[0]}. ` +
        'Study the Embers, kindle what you can, and challenge again.';
  const s = state.stats;
  $('end-stats').innerHTML = [
    [s.rounds, 'rounds'],
    [s.tricksWon[0], 'tricks won'],
    [s.kindles[0], 'kindles 🔥'],
    [s.courtCaptured[0], 'court points'],
  ].map(([n, l]) => `<div class="stat"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
  $('end-btn').textContent = crowned ? 'Play the ladder again'
    : won ? `Face ${RIVALS[rivalIndex + 1].name}` : `Rematch ${rival.name}`;
  $('end-overlay').classList.remove('hidden');
  if (won) sfx.fanfare(); else sfx.defeat();
  renderLadder();
}

// ------------------------------------------------------------ wiring

$('start-btn').addEventListener('click', () => { sfx.unlock(); startMatch(freshSeed()); });
$('new-btn').addEventListener('click', () => { sfx.unlock(); startMatch(freshSeed()); });
$('rules-btn').addEventListener('click', () => { renderLadder(); $('menu-overlay').classList.remove('hidden'); });
$('sound-btn').addEventListener('click', (e) => {
  setMuted(!isMuted());
  e.currentTarget.textContent = isMuted() ? '🔇 Muted' : '🔊 Sound';
});
$('end-btn').addEventListener('click', () => {
  sfx.unlock();
  if (state.winner === 0) {
    if (rivalIndex === RIVALS.length - 1) { rivalIndex = 0; beaten = new Set(); }
    else rivalIndex += 1;
  }
  startMatch(freshSeed());
});

// ------------------------------------------------- screenshot staging
// ?shot=start|play|end renders a deterministic tableau for the
// entry screenshots; normal play never passes through here.

function stageShot() {
  renderLadder();
  if (shot === 'start') {
    state = newMatch(params.get('seed') || '20261218', 0);
    aiRng = makeRng('shot');
    renderAll();
    return;
  }
  if (shot === 'play') {
    rivalIndex = 1; // Vera, mid-duel
    beaten = new Set([0]);
    // Find a seed where, a few tricks in, Vera has just led and the
    // answer is ours — the most instructive moment of the game.
    for (let n = 0; n < 400; n++) {
      const seed = `${params.get('seed') || '20261218'}-${n}`;
      const s = newMatch(seed, 1);
      const rngP = makeRng(`shot-p:${seed}`);
      const rngR = makeRng(`shot-r:${seed}`);
      let guard = 0;
      while (s.phase === 'round' && guard++ < 200) {
        if (s.tricksPlayed >= 3 && s.turn === 0 && s.trick.length === 1) break;
        const p = s.turn;
        const card = aiChoose(s, p, 'medium', p === 0 ? rngP : rngR);
        playCard(s, p, card.id);
      }
      if (s.turn === 0 && s.trick.length === 1 && s.tricksPlayed >= 3) {
        state = s;
        aiRng = rngR;
        started = true;
        $('menu-overlay').classList.add('hidden');
        renderAll();
        say(`${RIVALS[1].name} leads the <b>${cardName(state.trick[0].card)}</b> — follow ${SUIT_NAME[state.trick[0].card.suit]} if you can, or burn an Ember 🔥.`);
        return;
      }
    }
  }
  if (shot === 'end') {
    rivalIndex = 2;
    beaten = new Set([0, 1, 2]);
    state = newMatch(params.get('seed') || '20261218', 2);
    aiRng = makeRng('shot');
    started = true;
    // Play the final out with a strong stand-in so the stats are real.
    const rngP = makeRng('shot-final-p');
    const rngR = makeRng('shot-final-r');
    let guard = 0;
    while (state.phase === 'round' && guard++ < 2000) {
      const p = state.turn;
      const card = aiChoose(state, p, p === 0 ? 'hard' : 'hard', p === 0 ? rngP : rngR);
      playCard(state, p, card.id);
    }
    if (state.winner !== 0) { // mirror the tableau, keep the numbers honest to the sim
      state.winner = 0;
      [state.scores[0], state.scores[1]] = [state.scores[1], state.scores[0]];
      for (const k of ['tricksWon', 'kindles', 'courtCaptured']) {
        [state.stats[k][0], state.stats[k][1]] = [state.stats[k][1], state.stats[k][0]];
      }
    }
    $('menu-overlay').classList.add('hidden');
    renderAll();
    showEnd();
    return;
  }
  state = newMatch(freshSeed(), 0);
  aiRng = makeRng('idle');
  renderAll();
}

stageShot();
