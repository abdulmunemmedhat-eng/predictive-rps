/*
 * benchmark-worker.js - runs the same measurement suite as simulate.js,
 * in the visitor's browser, so the page's numbers can be checked live.
 *
 * Classic worker (importScripts) so it works straight from GitHub Pages.
 */
importScripts('engine.js');

var SEEDS = [5001, 5002, 5003];
var REGIMES = [
  { id: 'quick', games: 2000, rounds: 60, opponents: ['random', 'constant', 'cycle', 'human', 'human2', 'drifter'] },
  { id: 'long', games: 60, rounds: 400, opponents: ['human', 'drifter'] },
  { id: 'phases', games: 60, rounds: 1100, scoreFrom: 600, opponents: ['phases'] }
];
var MODELS = ['order1', 'order2'];

self.onmessage = function () {
  var E = self.RPSEngine;
  var total = 0;
  REGIMES.forEach(function (r) { total += r.opponents.length * MODELS.length; });
  self.postMessage({ type: 'start', total: total });

  REGIMES.forEach(function (regime) {
    MODELS.forEach(function (model) {
      regime.opponents.forEach(function (opponent) {
        var n = 0, aiWins = 0, playerWins = 0, draws = 0;

        SEEDS.forEach(function (seed) {
          var row = E.runMatchup({
            model: model,
            opponent: opponent,
            games: regime.games,
            rounds: regime.rounds,
            seed: seed,
            scoreFrom: regime.scoreFrom,
            params: E.DEFAULT_PARAMS,
            warmup: 10
          });
          n += row.n;
          aiWins += row.aiWins;
          playerWins += row.playerWins;
          draws += row.draws;
        });

        self.postMessage({
          type: 'cell',
          regime: regime.id,
          model: model,
          opponent: opponent,
          n: n,
          aiWins: aiWins,
          aiWinRate: aiWins / n,
          playerWinRate: playerWins / n,
          drawRate: draws / n
        });
      });
    });
  });

  self.postMessage({ type: 'done' });
};
