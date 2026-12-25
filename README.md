# Predictive Rock-Paper-Scissors

A Rock-Paper-Scissors opponent that models how *you* play, with every claim in this
README backed by a measured run.

**Play it:** https://abdulmunemmedhat-eng.github.io/predictive-rps/

The original project was a Tkinter game whose AI kept a first-order transition table:
it looked at your last move, predicted your next one, and played the counter. When the
table had no data or a tie, it played at random. It had never been measured, so there
was no evidence the "AI" beat anything.

This version keeps the idea and fixes the parts that were guesses: a richer model, a
real benchmark against seven opponent types, and a browser build where anyone can rerun
the measurement.

---

## The model

`engine.js` runs unchanged in the browser and in Node, so the game, the in-page
benchmark and the CLI harness all use the same code.

Four Markov contexts are estimated from your play, and the next move is predicted by
averaging them in proportion to their evidence:

| context | what it captures |
| --- | --- |
| `(your last two moves)` | second-order history: sequences, not just single moves |
| `(AI's last move, your last move)` | how you *reply to what the AI just played* |
| `(your last move)` | first-order history, the original model's only signal |
| `(your overall frequencies)` | a prior with fixed weight, so a thin context cannot outvote a rich one |

Details that matter:

- **Laplace smoothing** (`alpha = 0.5`) on every context, so an unseen move keeps a
  non-zero probability instead of being treated as impossible.
- **Decay** (`decay = 0.97` per round): every stored count is multiplied down each
  round, so old observations fade. This is what lets the model follow a player who
  changes how they play (measured below: 29.6% → 96.2%).
- **Evidence weighting** (`gamma = 1`) and a **prior weight** (`prior = 1`) decide how
  much each context counts. The overall-frequency context is a prior, not a
  competitor: its mass grows every round, and without the fixed weight it drowns the
  specific contexts.
- **Gated exploration** (`epsilon = 0.05` while confidence < `0.8`): the AI occasionally
  plays at random *only while it is unsure*. Exploring on a confident prediction just
  gives away points to a predictable player.
- **Decision rule**: counter the most likely move (`policy = 'counter'`).

The values were chosen by `tune.js` on seeds 11–12 and are measured on a disjoint set
(seeds 5001–5003). Tuning maximises the mean win rate against the opponents that have
structure to exploit, subject to no collapse against the deterministic ones. The search
grid, the constraints and the runner-up configurations are in `tune.js`.

---

## What the page does (version 2.1)

Everything below runs in the browser with the same `engine.js` the benchmark uses.
None of it changes the model: `node simulate.js` reproduces regimes A–C byte for byte
from version 2.

- **«الـAI عرف عنك إيه» (what the AI has learned about you).** After every round the
  page re-reads your own round log and prints statements such as *"when you lose you
  switch move 62% of the time, and mostly to paper"*. Each statement is computed from
  the rounds actually played and carries its sample size ("من 21 خسارة"). Nothing is
  canned: below 20 rounds the panel says there is not enough data yet, and a player
  with no stable pattern gets told exactly that. The analysis lives in `insights.js`
  and is covered by tests, so a sentence cannot drift from the numbers behind it.
- **Challenge mode.** 50 rounds, you win if you win more rounds than the AI. The best
  run is kept in `localStorage` and shown before the next attempt.
- **Three difficulty levels.** `easy` is mostly random with a minority of frequency
  counters, `medium` is the original order-1 model, `hard` is the tuned model and the
  default. Regime D below measures all three.
- **Generated sound.** Music, drum and bell are built from Web Audio oscillators, a
  noise buffer and gain envelopes in `sound.js`: no audio files, nothing downloaded,
  nothing to license. Audio starts only after the first tap (autoplay rules), the mute
  button remembers its state, and the music stays quiet in the background and swells
  when a round resolves. The engine and the simulation never call into it.
- **More Egyptian lines.** Lines for a win, a loss, a draw, for the moment the model
  predicts you correctly, and for the moment you change your habit; never the same
  line twice in a row.

---

## How it was measured

Seven synthetic opponents, chosen to bracket how people actually play:

| opponent | behaviour |
| --- | --- |
| Random | uniform, the 33.3% baseline |
| Constant | always rock |
| Fixed cycle | rock → paper → scissors, forever |
| Human-like (adaptive) | win-stay / lose-shift: repeats when winning, counters the AI's last move when losing, with noise and a rock bias |
| Human-like (mild) | the same shape with weaker adaptation and more noise: nearly unpredictable play |
| Strategy-switching | swaps its whole policy every 15–35 rounds |
| Habit change | plays one pattern for 600 rounds, then switches to the reverse for good |

Three regimes, 3 seeds each, all with Wilson 95% intervals:

- **A. Quick games** — 2,000 games × 60 rounds, every opponent. `n = 360,000` per cell.
- **B. Long sessions** — 60 games × 400 rounds. `n = 72,000` per cell.
- **C. Habit change** — 60 games × 1,100 rounds, scoring only the 500 rounds after the
  switch. `n = 90,000` per cell.
- **D. Difficulty ladder** — 500 games × 60 rounds, the three levels the page offers.
  `n = 90,000` per cell.

Each game starts with an empty memory, the way a real session does. Raw output:
`results/measurements.json`. Reproduce with `node simulate.js`.

### A. Quick games (n = 360,000 per cell)

| opponent | original (order-1) | this model (order-2) | change |
| --- | ---: | ---: | ---: |
| Random | 33.4% | 33.3% | −0.0 |
| Constant (always rock) | 97.8% | 99.7% | +2.0 |
| Fixed cycle | 95.5% | 94.0% | −1.5 |
| Human-like (adaptive) | 31.7% | **44.0%** | **+12.3** |
| Human-like (mild) | 32.2% | 36.8% | +4.7 |
| Strategy-switching | 71.3% | 75.4% | +4.1 |

### B. Long sessions (n = 72,000 per cell)

| opponent | original | this model | change |
| --- | ---: | ---: | ---: |
| Human-like (adaptive) | 35.2% | **52.2%** | **+17.0** |
| Strategy-switching | 60.7% | 74.9% | +14.1 |

### C. Habit change (n = 90,000 per cell, scored after the switch)

| opponent | original | this model | change |
| --- | ---: | ---: | ---: |
| New pattern after 600 rounds | 0.0% | **96.2%** | **+96.2** |

### D. Difficulty ladder (n = 90,000 per cell)

The levels are measured, not asserted. Same seeds as everything else:

| opponent | easy | medium | hard |
| --- | ---: | ---: | ---: |
| Random | 33.1% | 33.2% | 33.3% |
| Constant (always rock) | 50.0% | 97.8% | 99.8% |
| Fixed cycle | 32.9% | 95.6% | 94.0% |
| Human-like (adaptive) | 32.6% | 31.7% | 44.0% |
| Human-like (mild) | 33.3% | 32.5% | 36.8% |
| Strategy-switching | 39.6% | 70.8% | 75.9% |

`easy` sits at the random baseline against anything with structure, `medium` is the
original model, and `hard` is the tuned one. That is the intended shape: the page's
default is the model every other number in this README was measured with.

---

## What the numbers say

- **Against an adaptive player the model wins 44.0% of rounds** (95% CI 43.8–44.1,
  n = 360,000) where a random player wins 33.3% and the original model won 31.7%.
  Over 400-round sessions it reaches 52.2% (CI 51.8–52.5, n = 72,000) against 35.2%
  for the original. A player who adapts gives the model something to learn.
- **The original model loses to an adaptive player**: 31.7% is below the 33.3% baseline,
  because a deterministic counter of a first-order prediction is easy to play against.
- **Forgetting is what survives a habit change.** When the player switches pattern after
  600 rounds, the original model draws 100% of the following rounds and wins none: it
  keeps predicting the pattern that no longer exists. With decay the model tracks the
  new pattern and wins 96.2%. With decay switched off (`decay = 1`) it falls to
  29.6% on the same seeds: the same experiment is the regression test in `test.js`.
- **No edge is invented where none exists.** Against near-unpredictable play the model
  wins 33.3%, which is the theoretical ceiling; the mild human is 36.8% against 32.2%,
  the difference coming from the little structure that is left.
- **The cost is a fixed cycle**: 94.0% instead of 95.5% (−1.5 points). Exploration and
  forgetting cost a little against a player who never changes. That trade was taken
  deliberately; `tune.js` records it as a constraint rather than hiding it.

### Limitations, stated plainly

- The opponents are synthetic. They are a stress test, not a measurement of real people;
  a human who randomises perfectly caps any predictor at 33.3%, and one who counters
  deliberately can beat this model.
- The model is deterministic in its choice (`policy = 'counter'`). Against an opponent
  that models *it* in turn, that is exploitable; the gated exploration only softens it.
- Win rates are round-level, not game-level, and assume the opponent's policy is
  stationary within a session apart from the habit-change case.
- The tuning set is small (2 seeds). Parameters were picked for robustness across
  regimes, not to squeeze the last decimal on any one cell.

---

## Repository layout

```
engine.js            the model, the opponents and the simulation harness (browser + Node)
index.html           the game, in Arabic with an RTL layout
styles.css           its styling
app.js               game screen, challenge mode, result card, share button, benchmark runner
insights.js          turns your round log into statements about how you play (with n)
sound.js             music, drum and bell generated with the Web Audio API, no files
benchmark-worker.js  runs the measurement suite in the browser
tune.js              hyperparameter search (tuning seeds only)
simulate.js          the measurement behind every number above
test.js              16 checks: the rules, the model, the decay regression, the insight
                     statements and the difficulty levels
results/             raw measurement output
assets/              the original hand-drawn artwork, cleaned and renamed
```

## Run it

```bash
node test.js        # 16 correctness checks
node simulate.js    # reproduce the tables above, writes results/measurements.json
node tune.js        # rerun the hyperparameter search (takes ~35s)
```

Open `index.html` for the game, or `python3 -m http.server` in the folder and visit
`localhost:8000` to use the in-page benchmark (a worker needs `http://`, not `file://`).

## License

[PolyForm Noncommercial 1.0.0](LICENSE). Copyright 2026 Abdulmunem Medhat.
