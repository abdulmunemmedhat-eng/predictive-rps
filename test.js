/*
 * test.js - correctness checks for the engine. Run: node test.js
 */
const assert = require('assert');
const E = require('./engine.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok  ' + name);
}

check('rules: paper beats rock, scissors beats paper, rock beats scissors', () => {
  assert.strictEqual(E.result('rock', 'paper'), 'ai');
  assert.strictEqual(E.result('paper', 'rock'), 'player');
  assert.strictEqual(E.result('rock', 'rock'), 'draw');
  assert.strictEqual(E.result('scissors', 'scissors'), 'draw');
  assert.strictEqual(E.COUNTER.rock, 'paper');
  assert.strictEqual(E.BEATS.paper, 'rock');
});

check('a matchup is reproducible from its seed', () => {
  const opts = { model: 'order2', opponent: 'human', games: 40, rounds: 50, seed: 77 };
  const a = E.runMatchup(opts);
  const b = E.runMatchup(opts);
  assert.strictEqual(a.aiWins, b.aiWins);
  assert.strictEqual(a.playerWins, b.playerWins);
  assert.strictEqual(a.draws, b.draws);
});

check('the model never sees the current round before predicting', () => {
  const model = new E.Order2Model(E.mulberry32(3), { epsilon: 0 });
  model.observe('rock', 'paper');
  model.observe('rock', 'paper');
  const first = model.predict();
  const second = model.predict();
  assert.strictEqual(first.aiMove, second.aiMove);
  assert.strictEqual(first.predicted, 'rock');
});

check('predictions are a probability distribution', () => {
  const model = new E.Order2Model(E.mulberry32(9));
  ['rock', 'paper', 'rock', 'scissors'].forEach((m, i) => model.observe(m, ['rock', 'paper', 'scissors'][i % 3]));
  const d = model.predict();
  const total = d.probs.rock + d.probs.paper + d.probs.scissors;
  assert.ok(Math.abs(total - 1) < 1e-9, 'probabilities sum to 1, got ' + total);
  assert.ok(d.confidence > 0 && d.confidence <= 1);
});

check('with no history the model has nothing to exploit', () => {
  const model = new E.Order2Model(E.mulberry32(1));
  const d = model.predict();
  assert.strictEqual(d.source, 'cold start');
  assert.ok(Math.abs(d.probs.rock - 1 / 3) < 1e-9);
});

check('the smart fallback targets the most frequent move', () => {
  const model = new E.Order2Model(E.mulberry32(1), { decay: 1 });
  // player hammers rock; with no usable pair context the frequency fallback rules
  for (let i = 0; i < 6; i++) model.observe('rock', 'paper');
  model.hist = [];        // wipe the sequence so only the overall frequency is left
  model.ctx1 = {};
  model.ctx2 = {};
  model.ctxMix = {};
  const d = model.predict();
  assert.strictEqual(d.source, 'frequency fallback');
  assert.strictEqual(d.predicted, 'rock');
  assert.strictEqual(d.aiMove, 'paper');
});

check('beats a constant player (>95% over 20k rounds)', () => {
  const r = E.runMatchup({ model: 'order2', opponent: 'constant', games: 400, rounds: 50, seed: 21 });
  assert.ok(r.aiWinRate > 0.95, 'got ' + (r.aiWinRate * 100).toFixed(1) + '%');
});

check('beats the original model against an adaptive human (20k rounds)', () => {
  const o1 = E.runMatchup({ model: 'order1', opponent: 'human', games: 400, rounds: 50, seed: 31 });
  const o2 = E.runMatchup({ model: 'order2', opponent: 'human', games: 400, rounds: 50, seed: 31 });
  assert.ok(o2.aiWinRate > o1.aiWinRate, `order2 ${o2.aiWinRate} vs order1 ${o1.aiWinRate}`);
});

check('does not invent an edge against unpredictable play', () => {
  const r = E.runMatchup({ model: 'order2', opponent: 'random', games: 400, rounds: 50, seed: 41 });
  assert.ok(r.aiWinRate > 0.31 && r.aiWinRate < 0.36, 'got ' + (r.aiWinRate * 100).toFixed(1) + '%');
});

check('forgetting old observations is what survives a habit change', () => {
  const base = { alpha: 0.5, gamma: 1, prior: 1, policy: 'counter', epsilon: 0.05, epsilonGate: 0.8 };
  const never = E.runMatchup({
    model: 'order2', opponent: 'phases', games: 20, rounds: 1100, seed: 55,
    scoreFrom: 600, params: Object.assign({}, base, { decay: 1 })
  });
  const decayed = E.runMatchup({
    model: 'order2', opponent: 'phases', games: 20, rounds: 1100, seed: 55,
    scoreFrom: 600, params: Object.assign({}, base, { decay: 0.97 })
  });
  assert.ok(never.aiWinRate < 0.5, 'no decay should struggle, got ' + (never.aiWinRate * 100).toFixed(1) + '%');
  assert.ok(decayed.aiWinRate > 0.9, 'decay should recover, got ' + (decayed.aiWinRate * 100).toFixed(1) + '%');
});

console.log('\n' + passed + ' checks passed');
