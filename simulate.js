/*
 * simulate.js - the measurement harness behind every number in the README.
 *
 *   node simulate.js
 *
 * Compares the original first-order model against the new model on identical
 * matchups and seeds:
 *
 *   A  Quick games    2,000 games x  60 rounds   six opponents
 *   B  Long sessions     60 games x 400 rounds   the two opponents that change
 *                                                behaviour mid-game
 *   C  Habit change      60 games x 1,100 rounds  only the 500 rounds after the
 *                                                player switches pattern count
 *   D  Difficulty ladder 500 games x  60 rounds  easy / medium / hard, so the
 *                                                levels are measured, not claimed
 *
 * Seeds here are disjoint from the seeds tune.js used to pick the parameters.
 * Writes results/measurements.json and prints the tables.
 */
const fs = require('fs');
const path = require('path');
const E = require('./engine.js');

const PARAMS = E.DEFAULT_PARAMS;
const SEEDS = [5001, 5002, 5003];
const REGIMES = [
  {
    id: 'quick',
    label: 'A. Quick games',
    note: '2,000 games x 60 rounds',
    games: 2000,
    rounds: 60,
    opponents: ['random', 'constant', 'cycle', 'human', 'human2', 'drifter']
  },
  {
    id: 'long',
    label: 'B. Long sessions',
    note: '60 games x 400 rounds',
    games: 60,
    rounds: 400,
    opponents: ['human', 'drifter']
  },
  {
    id: 'phases',
    label: 'C. Habit change',
    note: '60 games x 1,100 rounds, scored after round 600',
    games: 60,
    rounds: 1100,
    scoreFrom: 600,
    opponents: ['phases']
  },
  {
    // The three difficulties offered in the page, measured on the same seeds so
    // "easy" can be shown to be easier instead of asserted.
    id: 'levels',
    label: 'D. Difficulty ladder',
    note: '500 games x 60 rounds, the three levels the page offers',
    games: 500,
    rounds: 60,
    models: ['easy', 'medium', 'hard'],
    opponents: ['random', 'constant', 'cycle', 'human', 'human2', 'drifter']
  }
];

function aggregate(cells, games, rounds) {
  const n = cells.reduce((a, c) => a + c.n, 0);
  const aiWins = cells.reduce((a, c) => a + c.aiWins, 0);
  const playerWins = cells.reduce((a, c) => a + c.playerWins, 0);
  const draws = cells.reduce((a, c) => a + c.draws, 0);
  const lateN = cells.reduce((a, c) => a + c.postWarmupN, 0);
  const lateWins = cells.reduce((a, c) => a + c.postWarmupWinRate * c.postWarmupN, 0);
  return {
    games: games * SEEDS.length,
    roundsPerGame: rounds,
    n,
    aiWins,
    playerWins,
    draws,
    aiWinRate: aiWins / n,
    playerWinRate: playerWins / n,
    drawRate: draws / n,
    ci95: E.wilson(aiWins, n),
    postWarmupWinRate: lateN ? lateWins / lateN : null,
    postWarmupN: lateN
  };
}

const pct = (x) => (x * 100).toFixed(1) + '%';
const report = { params: PARAMS, seeds: SEEDS, regimes: {} };

for (const regime of REGIMES) {
  const models = regime.models || ['order1', 'order2'];
  const rows = E.runSuite({
    models: models,
    games: regime.games,
    rounds: regime.rounds,
    seeds: SEEDS,
    params: PARAMS,
    warmup: 10,
    scoreFrom: regime.scoreFrom
  });

  const cells = [];
  for (const model of models) {
    for (const opponent of regime.opponents) {
      const subset = rows.filter((r) => r.model === model && r.opponent === opponent);
      cells.push(Object.assign({ model, opponent, name: E.OPPONENT_LABELS[opponent] }, aggregate(subset, regime.games, regime.rounds)));
    }
  }

  const nCell = cells[0].n;
  console.log(`\n=== ${regime.label} - ${regime.note} x ${SEEDS.length} seeds | n = ${nCell.toLocaleString('en-US')} per cell ===`);
  console.log(
    'opponent'.padEnd(42),
    'model'.padEnd(7),
    'AI win'.padStart(8),
    '95% CI'.padStart(17),
    'draw'.padStart(7),
    'you win'.padStart(8),
    'after warm-up'.padStart(14)
  );
  for (const c of cells) {
    console.log(
      c.name.padEnd(42),
      c.model.padEnd(7),
      pct(c.aiWinRate).padStart(8),
      `[${pct(c.ci95[0])}, ${pct(c.ci95[1])}]`.padStart(17),
      pct(c.drawRate).padStart(7),
      pct(c.playerWinRate).padStart(8),
      pct(c.postWarmupWinRate).padStart(14)
    );
  }

  const entry = {
    label: regime.label,
    note: regime.note,
    games: regime.games * SEEDS.length,
    roundsPerGame: regime.rounds,
    scoreFrom: regime.scoreFrom || 0,
    warmupRounds: 10,
    cells
  };

  if (models.includes('order1') && models.includes('order2')) {
    const gain = {};
    for (const opponent of regime.opponents) {
      const a = cells.find((c) => c.model === 'order1' && c.opponent === opponent);
      const b = cells.find((c) => c.model === 'order2' && c.opponent === opponent);
      gain[opponent] = {
        order1: a.aiWinRate,
        order2: b.aiWinRate,
        deltaPoints: (b.aiWinRate - a.aiWinRate) * 100,
        n: b.n
      };
    }
    console.log('\norder-2 minus order-1, percentage points:');
    for (const [k, v] of Object.entries(gain)) {
      console.log('  ' + k.padEnd(10), (v.deltaPoints >= 0 ? '+' : '') + v.deltaPoints.toFixed(1) + ' pts');
    }
    entry.gain = gain;
  } else {
    const ladder = {};
    for (const opponent of regime.opponents) {
      ladder[opponent] = { n: cells[0].n };
      for (const model of models) {
        const c = cells.find((x) => x.model === model && x.opponent === opponent);
        ladder[opponent][model] = c.aiWinRate;
      }
    }
    console.log('\nwin rate by level (n = ' + cells[0].n.toLocaleString('en-US') + ' per cell):');
    for (const [k, v] of Object.entries(ladder)) {
      console.log('  ' + k.padEnd(10), models.map((m) => m + ' ' + pct(v[m])).join('   '));
    }
    entry.ladder = ladder;
  }

  report.regimes[regime.id] = entry;
}

const outDir = path.join(__dirname, 'results');
fs.mkdirSync(outDir, { recursive: true });
report.generatedAt = new Date().toISOString();
report.node = process.version;
fs.writeFileSync(path.join(outDir, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
console.log('\nwrote results/measurements.json');
