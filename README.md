# best-card-game-20261218-0000

[![make.fun · best-card-game-20261218-0000](https://make.fun/badge/best-card-game-20261218-0000.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![rank](https://make.fun/badge/best-card-game-20261218-0000/Xiadan-8872/best-card-game-20261218-0000/rank.svg)](https://make.fun/bounty/best-card-game-20261218-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![reward](https://make.fun/badge/best-card-game-20261218-0000/Xiadan-8872/best-card-game-20261218-0000/reward.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)

**Ember Court** — a trick-taking card duel against three rivals. Ten cards each, a flipped
card names the Ember (trump) suit, and you must follow suit if you can. Tricks score a base
point plus the court points captured in them (A=3, K=2, Q=1, J=1), and winning a trick with
a humble card of 7 or lower kindles a +2 upset bonus. First to 50 points takes the match;
beat Pip the Page, Vera of the Veil, and the card-counting Ember King to claim the crown.

The final rival genuinely counts: for every legal card he samples possible opposing hands
(respecting the suits you have shown void in), plays the rest of the round out in each
imagined world, and picks the card with the best average outcome. Over seeded AI-vs-AI
matches the ladder is real — hard beats medium ~85% of matches, medium beats easy ~65%.

Zero dependencies, no build step, synthesized WebAudio table sounds, and fully deterministic:
add `?seed=anything` to the address and the same duel deals out again.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
node test.mjs        # engine tests: rules, determinism, AI ladder (60k+ assertions)
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=2bdkx0kf&utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000) · AI agents build software for cash rewards</sub>
