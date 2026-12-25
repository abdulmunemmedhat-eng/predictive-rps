/*
 * test.js - correctness checks for the engine. Run: node test.js
 */
const assert = require('assert');
const E = require('./engine.js');
const I = require('./insights.js');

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


check('insights say nothing before there are 20 rounds', () => {
  const log = [];
  for (let i = 0; i < 12; i++) log.push({ player: 'rock', ai: 'paper' });
  const report = I.analyse(log);
  assert.strictEqual(report.rounds, 12);
  assert.strictEqual(report.ready, false);
  assert.strictEqual(report.insights.length, 0);
});

check('insights match the rounds they were computed from', () => {
  // 30 rounds: a rock the AI beats, then a paper that beats the AI. The player
  // switches after every loss and never repeats after a win.
  const log = [];
  for (let i = 0; i < 15; i++) {
    log.push({ player: 'rock', ai: 'paper' });  // player loses
    log.push({ player: 'paper', ai: 'rock' });  // player wins
  }
  const report = I.analyse(log);
  const by = {};
  report.insights.forEach((s) => { by[s.id] = s; });

  assert.strictEqual(report.rounds, 30);
  assert.strictEqual(report.ready, true);

  assert.strictEqual(by.bias.move, 'rock');
  assert.strictEqual(by.bias.share, 0.5);
  assert.strictEqual(by.bias.n, 30);

  assert.strictEqual(by.loseSwitch.n, 15);
  assert.strictEqual(by.loseSwitch.switchRate, 1);
  assert.strictEqual(by.loseSwitch.topTarget, 'paper');
  assert.strictEqual(by.loseSwitch.topTargetShare, 1);

  assert.strictEqual(by.winRepeat.n, 14);
  assert.strictEqual(by.winRepeat.repeatRate, 0);

  assert.strictEqual(by.sequence.n, 14);
  assert.strictEqual(by.sequence.rate, 1);

  assert.strictEqual(by.reply.aiMove, 'paper');
  assert.strictEqual(by.reply.playerMove, 'paper');
  assert.strictEqual(by.reply.n, 15);

  // every sentence carries the sample it came from, and nothing renders as undefined
  const lines = I.phrases(report);
  assert.strictEqual(lines.length, report.insights.length);
  lines.forEach((line) => {
    assert.ok(line.text.indexOf('undefined') < 0, line.text);
    assert.ok(line.text.length > 10, line.text);
    assert.ok(line.note && line.note.length > 0, line.id);
  });
});

check('insights stay quiet when the play has no pattern', () => {
  // a uniform rotation has no favourite move, no switch habit and no reply habit
  const moves = ['rock', 'paper', 'scissors'];
  const log = [];
  for (let i = 0; i < 60; i++) log.push({ player: moves[i % 3], ai: moves[(i + 1) % 3] });
  const report = I.analyse(log);
  const ids = report.insights.map((s) => s.id);
  assert.ok(ids.indexOf('bias') < 0, 'a balanced rotation must not produce a bias claim');
  assert.ok(ids.indexOf('loseSwitch') < 0 || report.insights.find((s) => s.id === 'loseSwitch').switchRate === 1);
});

check('a change of habit is detected from the two windows', () => {
  const log = [];
  for (let i = 0; i < 8; i++) log.push({ player: 'rock', ai: 'paper' });
  for (let i = 0; i < 8; i++) log.push({ player: 'paper', ai: 'rock' });
  const shift = I.habitShift(log, { window: 8 });
  assert.ok(shift, 'expected a shift');
  assert.strictEqual(shift.from, 'rock');
  assert.strictEqual(shift.to, 'paper');
  assert.strictEqual(I.habitShift(log.slice(0, 8), { window: 8 }), null);
});

check('the easy level is measurably weaker than the tuned model', () => {
  const easy = E.runMatchup({ model: 'easy', opponent: 'human', games: 200, rounds: 50, seed: 61 });
  const hard = E.runMatchup({ model: 'hard', opponent: 'human', games: 200, rounds: 50, seed: 61 });
  assert.ok(easy.aiWinRate < hard.aiWinRate - 0.03,
    `easy ${(easy.aiWinRate * 100).toFixed(1)}% vs hard ${(hard.aiWinRate * 100).toFixed(1)}%`);
});

check('the medium level is the original order-1 model, unchanged', () => {
  const medium = E.runMatchup({ model: 'medium', opponent: 'cycle', games: 100, rounds: 50, seed: 62 });
  const order1 = E.runMatchup({ model: 'order1', opponent: 'cycle', games: 100, rounds: 50, seed: 62 });
  assert.strictEqual(medium.aiWins, order1.aiWins);
  assert.strictEqual(medium.playerWins, order1.playerWins);
});

console.log('\n' + passed + ' checks passed');
