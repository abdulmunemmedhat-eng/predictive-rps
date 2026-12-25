/*
 * engine.js - the predictive Rock-Paper-Scissors model.
 *
 * Runs unchanged in the browser (window.RPSEngine) and in Node (module.exports),
 * so the numbers in the README, the in-page benchmark and the CLI harness all
 * come from the same code path.
 *
 * Models
 *   Order1Model : a faithful replica of the original project's algorithm.
 *                 A first-order transition table, integer counts, no smoothing,
 *                 no decay; on a tie it plays uniformly at random.
 *   Order2Model : Markov contexts with Laplace smoothing, exponential decay of
 *                 old observations, and Bayesian model averaging over them:
 *                   (player's last two moves)      second-order history
 *                   (AI's last move, player's last) how the player replies to us
 *                   (player's last move)           first-order history
 *                   (player's overall frequencies) the fallback
 *                 Each context contributes in proportion to its evidence mass,
 *                 so a thin context cannot outvote a well-supported one.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RPSEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MOVES = ['rock', 'paper', 'scissors'];
  var BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  var COUNTER = { rock: 'paper', paper: 'scissors', scissors: 'rock' };

  // ---------------------------------------------------------------- utilities

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function uniform(rand) {
    return MOVES[Math.min(2, Math.floor(rand() * 3))];
  }

  function weighted(rand, weights) {
    var total = 0, i;
    for (i = 0; i < MOVES.length; i++) total += weights[MOVES[i]];
    var r = rand() * total;
    for (i = 0; i < MOVES.length; i++) {
      r -= weights[MOVES[i]];
      if (r <= 0) return MOVES[i];
    }
    return MOVES[MOVES.length - 1];
  }

  function laplace(counts, alpha) {
    var total = 0, i;
    for (i = 0; i < MOVES.length; i++) total += counts[MOVES[i]];
    var denom = total + alpha * MOVES.length;
    var out = {};
    for (i = 0; i < MOVES.length; i++) out[MOVES[i]] = (counts[MOVES[i]] + alpha) / denom;
    return out;
  }

  function sum(counts) {
    return counts.rock + counts.paper + counts.scissors;
  }

  function emptyCounts() {
    return { rock: 0, paper: 0, scissors: 0 };
  }

  function argmax(probs, tiebreak) {
    var best = -1, bestMove = MOVES[0];
    for (var i = 0; i < MOVES.length; i++) {
      var m = MOVES[i];
      if (probs[m] > best + 1e-12) {
        best = probs[m];
        bestMove = m;
      } else if (Math.abs(probs[m] - best) <= 1e-12 && tiebreak && tiebreak[m] > tiebreak[bestMove]) {
        bestMove = m;
      }
    }
    return bestMove;
  }

  // Scored from the AI's side: 'ai' the AI won, 'player' the player won, 'draw'.
  function result(playerMove, aiMove) {
    if (playerMove === aiMove) return 'draw';
    return BEATS[aiMove] === playerMove ? 'ai' : 'player';
  }

  // ------------------------------------------------------- original algorithm

  function Order1Model(rand) {
    this.rand = rand;
    this.reset();
  }

  Order1Model.prototype.reset = function () {
    this.table = {};
    for (var i = 0; i < MOVES.length; i++) this.table[MOVES[i]] = emptyCounts();
    this.prev = null;
  };

  Order1Model.prototype.predict = function () {
    if (this.prev !== null) {
      var row = this.table[this.prev];
      var total = sum(row);
      if (total > 0) {
        var best = Math.max(row.rock, row.paper, row.scissors);
        var top = [];
        for (var i = 0; i < MOVES.length; i++) if (row[MOVES[i]] === best) top.push(MOVES[i]);
        if (top.length === 1) {
          var probs = {};
          for (var j = 0; j < MOVES.length; j++) probs[MOVES[j]] = row[MOVES[j]] / total;
          return {
            aiMove: COUNTER[top[0]],
            predicted: top[0],
            probs: probs,
            confidence: best / total,
            source: 'order-1 table'
          };
        }
        return { aiMove: uniform(this.rand), predicted: null, probs: null, confidence: 0, source: 'tie - random' };
      }
    }
    return { aiMove: uniform(this.rand), predicted: null, probs: null, confidence: 0, source: 'no data - random' };
  };

  Order1Model.prototype.observe = function (playerMove) {
    if (this.prev !== null) this.table[this.prev][playerMove] += 1;
    this.prev = playerMove;
  };

  // ------------------------------------------------------------ easy level

  // The "easy" difficulty: mostly random, with a minority of frequency counters
  // so a player who hammers one single move still gets punished now and then.
  // It looks at no history and no context: it cannot predict a sequence.
  function EasyModel(rand, params) {
    this.rand = rand;
    this.randomShare = params && params.randomShare != null ? params.randomShare : 0.75;
    this.reset();
  }

  EasyModel.prototype.reset = function () {
    this.glob = emptyCounts();
  };

  EasyModel.prototype.predict = function () {
    if (sum(this.glob) === 0 || this.rand() < this.randomShare) {
      return { aiMove: uniform(this.rand), predicted: null, probs: null, confidence: 0, source: 'easy - random' };
    }
    var probs = laplace(this.glob, 0.5);
    var predicted = argmax(probs, this.glob);
    return {
      aiMove: COUNTER[predicted],
      predicted: predicted,
      probs: probs,
      confidence: probs[predicted],
      source: 'easy - counter'
    };
  };

  EasyModel.prototype.observe = function (playerMove) {
    this.glob[playerMove] += 1;
  };

  // -------------------------------------------------------- new model, order 2

  // Chosen by tune.js on a seed range that is disjoint from the measurement seeds.
  var DEFAULT_PARAMS = {
    alpha: 0.5,       // Laplace smoothing strength per context
    decay: 0.97,      // per-round multiplier on older observations (1 = never forget)
    gamma: 1,         // sharpness of the evidence weighting between contexts
    prior: 1.0,       // weight of the overall-frequency prior against the contexts
    epsilon: 0.05,    // probability of a deliberate random move while unsure
    epsilonGate: 0.8, // explore only while confidence is below this value
    policy: 'counter' // 'counter' = counter the likeliest move, 'ev' = best expected payoff
  };


  function Order2Model(rand, params) {
    this.rand = rand;
    this.params = {};
    for (var k in DEFAULT_PARAMS) this.params[k] = params && params[k] != null ? params[k] : DEFAULT_PARAMS[k];
    this.reset();
  }

  Order2Model.prototype.reset = function () {
    this.ctx2 = {};     // "p1>p2"     -> counts of the player's next move
    this.ctxMix = {};   // "ai|player" -> counts of the player's next move
    this.ctx1 = {};     // "p1"        -> counts of the player's next move
    this.glob = emptyCounts();
    this.hist = [];     // the player's moves, oldest first
    this.aiHist = [];   // the AI's moves, oldest first
    this.round = 0;
  };

  Order2Model.prototype._decayAll = function () {
    var d = this.params.decay;
    if (d === 1) return;
    var key, i;
    for (key in this.ctx2) for (i = 0; i < MOVES.length; i++) this.ctx2[key][MOVES[i]] *= d;
    for (key in this.ctxMix) for (i = 0; i < MOVES.length; i++) this.ctxMix[key][MOVES[i]] *= d;
    for (key in this.ctx1) for (i = 0; i < MOVES.length; i++) this.ctx1[key][MOVES[i]] *= d;
    for (i = 0; i < MOVES.length; i++) this.glob[MOVES[i]] *= d;
  };

  Order2Model.prototype.predict = function () {
    var p = this.params;
    var n = this.hist.length;
    var cands = [];

    function add(counts, label) {
      if (!counts) return;
      var mass = sum(counts);
      if (mass > 0) cands.push({ counts: counts, mass: mass, label: label });
    }

    if (n >= 2) add(this.ctx2[this.hist[n - 2] + '>' + this.hist[n - 1]], 'order-2 context');
    if (n >= 1 && this.aiHist.length >= 1) add(this.ctxMix[this.aiHist[n - 1] + '|' + this.hist[n - 1]], 'reply-to-AI context');
    if (n >= 1) add(this.ctx1[this.hist[n - 1]], 'order-1 backoff');

    var probs = emptyCounts();
    var source = 'cold start';
    var bestWeight = -1;

    if (!cands.length) {
      // Nothing specific yet: the player's overall frequencies are all we have,
      // and they are exactly what the smart fallback should exploit.
      if (sum(this.glob) > 0) {
        probs = laplace(this.glob, p.alpha);
        source = 'frequency fallback';
      } else {
        probs = { rock: 1 / 3, paper: 1 / 3, scissors: 1 / 3 };
      }
    } else {
      // The overall distribution enters as a prior with a fixed weight, not as a
      // competitor: otherwise its ever-growing mass would drown the specific
      // contexts and the model would never predict anything sharper than the
      // player's average.
      var gp = laplace(this.glob, p.alpha);
      var W = p.prior;
      for (var k = 0; k < MOVES.length; k++) probs[MOVES[k]] += p.prior * gp[MOVES[k]];
      for (var c = 0; c < cands.length; c++) {
        var w = Math.pow(cands[c].mass, p.gamma);
        var cp = laplace(cands[c].counts, p.alpha);
        for (var m = 0; m < MOVES.length; m++) probs[MOVES[m]] += w * cp[MOVES[m]];
        W += w;
        if (w > bestWeight) {
          bestWeight = w;
          source = cands[c].label;
        }
      }
      for (var j = 0; j < MOVES.length; j++) probs[MOVES[j]] /= W;
    }

    var predicted = argmax(probs, this.glob);
    var confidence = probs[predicted];
    var aiMove;
    if (p.policy === 'counter') {
      aiMove = COUNTER[predicted];
    } else {
      // Expected payoff of each move against the predicted distribution.
      // +1 for beating the player's move, -1 for losing to it, 0 for a draw.
      aiMove = MOVES[0];
      var bestEV = -Infinity;
      for (var i = 0; i < MOVES.length; i++) {
        var m = MOVES[i];
        var ev = probs[BEATS[m]] - probs[COUNTER[m]];
        if (ev > bestEV + 1e-12) {
          bestEV = ev;
          aiMove = m;
        }
      }
    }
    // Explore only while the model is unsure: throwing away a confident
    // prediction costs wins against predictable players for no gain.
    if (p.epsilon > 0 && confidence < p.epsilonGate && this.rand() < p.epsilon) {
      aiMove = uniform(this.rand);
      source = source + ' + explore';
    }

    return {
      aiMove: aiMove,
      predicted: predicted,
      probs: probs,
      confidence: confidence,
      source: source
    };
  };

  Order2Model.prototype.observe = function (playerMove, aiMove) {
    var n = this.hist.length;
    this._decayAll();

    if (n >= 1) {
      var k1 = this.hist[n - 1];
      if (!this.ctx1[k1]) this.ctx1[k1] = emptyCounts();
      this.ctx1[k1][playerMove] += 1;

      if (aiMove) {
        var km = this.aiHist[n - 1] + '|' + k1;
        if (!this.ctxMix[km]) this.ctxMix[km] = emptyCounts();
        this.ctxMix[km][playerMove] += 1;
      }
    }
    if (n >= 2) {
      var k2 = this.hist[n - 2] + '>' + this.hist[n - 1];
      if (!this.ctx2[k2]) this.ctx2[k2] = emptyCounts();
      this.ctx2[k2][playerMove] += 1;
    }

    this.glob[playerMove] += 1;
    this.hist.push(playerMove);
    if (aiMove) this.aiHist.push(aiMove);
    this.round += 1;
  };

  // ----------------------------------------------------------------- opponents

  var HUMAN_MOVE_BIAS = { rock: 0.38, paper: 0.32, scissors: 0.30 };

  var OPPONENT_LABELS = {
    random: 'Random',
    constant: 'Constant (always rock)',
    cycle: 'Fixed pattern (rock -> paper -> scissors)',
    human: 'Human-like (adaptive)',
    human2: 'Human-like (mild)',
    drifter: 'Strategy-switching (changes policy mid-game)',
    phases: 'Habit change (new pattern after 600 rounds)'
  };

  function makeOpponent(type, rand) {
    switch (type) {
      case 'random':
        return { type: type, name: OPPONENT_LABELS[type], next: function () { return uniform(rand); } };
      case 'constant':
        return { type: type, name: OPPONENT_LABELS[type], next: function () { return 'rock'; } };
      case 'cycle':
        return { type: type, name: OPPONENT_LABELS[type], next: function (history) { return MOVES[history.length % 3]; } };
      case 'human':
        // Win-stay / lose-shift with repetition bias, a rock bias and noise:
        // the shape of play a person actually produces.
        return {
          type: type,
          name: OPPONENT_LABELS[type],
          next: function (history) {
            if (history.length === 0) return weighted(rand, HUMAN_MOVE_BIAS);
            var last = history[history.length - 1];
            if (last.result === 'player') return rand() < 0.75 ? last.player : weighted(rand, HUMAN_MOVE_BIAS);
            if (last.result === 'draw') return rand() < 0.6 ? COUNTER[last.ai] : weighted(rand, HUMAN_MOVE_BIAS);
            return rand() < 0.65 ? COUNTER[last.ai] : weighted(rand, HUMAN_MOVE_BIAS);
          }
        };
      case 'drifter': {
        // Switches its whole policy at random intervals: constant, cycling,
        // repeating and win-stay/lose-shift. The case exponential decay exists for.
        var policy = null;
        var nextSwitch = 0;
        var fixedMove = 'rock';
        var step = 0;
        var policies = ['constant', 'cycle', 'repeat', 'human'];
        function reseed() {
          policy = policies[Math.floor(rand() * policies.length)];
          fixedMove = MOVES[Math.floor(rand() * 3)];
          step = 0;
        }
        return {
          type: type,
          name: OPPONENT_LABELS[type],
          next: function (history) {
            if (policy === null || history.length >= nextSwitch) {
              reseed();
              nextSwitch = history.length + 15 + Math.floor(rand() * 20);
            }
            step += 1;
            if (policy === 'constant') return fixedMove;
            if (policy === 'cycle') return MOVES[(step - 1) % 3];
            if (policy === 'repeat') return history.length ? history[history.length - 1].player : fixedMove;
            if (history.length === 0) return weighted(rand, HUMAN_MOVE_BIAS);
            var last = history[history.length - 1];
            if (last.result === 'player') return rand() < 0.8 ? last.player : weighted(rand, HUMAN_MOVE_BIAS);
            return rand() < 0.7 ? COUNTER[last.ai] : weighted(rand, HUMAN_MOVE_BIAS);
          }
        };
      }
      case 'human2':
        // A milder person: repeats when winning, counters only now and then,
        // and misses more often. Brackets the strongly adaptive opponent above.
        return {
          type: type,
          name: OPPONENT_LABELS[type],
          next: function (history) {
            if (history.length === 0) return weighted(rand, HUMAN_MOVE_BIAS);
            var last = history[history.length - 1];
            if (last.result === 'player') return rand() < 0.55 ? last.player : weighted(rand, HUMAN_MOVE_BIAS);
            if (last.result === 'draw') return rand() < 0.35 ? COUNTER[last.ai] : weighted(rand, HUMAN_MOVE_BIAS);
            return rand() < 0.35 ? COUNTER[last.ai] : weighted(rand, HUMAN_MOVE_BIAS);
          }
        };
      case 'phases': {
        // Plays one fixed cycle, then switches to the reverse cycle for good.
        // A deterministic opponent a model can only track if it forgets.
        var switchAt = 600;
        var forward = { rock: 'paper', paper: 'scissors', scissors: 'rock' };
        var backward = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
        return {
          type: type,
          name: OPPONENT_LABELS[type],
          next: function (history) {
            if (history.length === 0) return 'rock';
            var table = history.length < switchAt ? forward : backward;
            return table[history[history.length - 1].player];
          }
        };
      }
      default:
        throw new Error('unknown opponent: ' + type);
    }
  }

  var OPPONENTS = ['random', 'constant', 'cycle', 'human', 'human2', 'drifter', 'phases'];

  // ---------------------------------------------------------------- simulation

  function wilson(wins, n) {
    if (n === 0) return [0, 0];
    var z = 1.959963984540054;
    var phat = wins / n;
    var denom = 1 + (z * z) / n;
    var centre = phat + (z * z) / (2 * n);
    var margin = z * Math.sqrt((phat * (1 - phat)) / n + (z * z) / (4 * n * n));
    return [(centre - margin) / denom, (centre + margin) / denom];
  }

  // The three difficulties offered in the UI. 'hard' is the tuned model and the
  // one every number in the README was measured with.
  var LEVELS = ['easy', 'medium', 'hard'];
  var LEVEL_LABELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

  function makeModel(kind, rand, params) {
    if (kind === 'easy') return new EasyModel(rand, params);
    if (kind === 'order1' || kind === 'medium') return new Order1Model(rand);
    return new Order2Model(rand, params);
  }

  /**
   * Play `games` independent games of `rounds` rounds each against one opponent.
   * The model's memory is wiped between games, the way a real player restarts.
   */
  function runMatchup(opts) {
    var kind = opts.model || 'order2';
    var opponent = opts.opponent || 'random';
    var games = opts.games == null ? 2000 : opts.games;
    var rounds = opts.rounds == null ? 60 : opts.rounds;
    var seed = opts.seed == null ? 1 : opts.seed;
    var warmup = opts.warmup == null ? 10 : opts.warmup;
    // Rounds before `scoreFrom` are played but not counted (e.g. a habit change
    // at round 600 is only judged on the rounds after it).
    var scoreFrom = opts.scoreFrom == null ? 0 : opts.scoreFrom;

    var rand = mulberry32(seed);

    var aiWins = 0, playerWins = 0, draws = 0, n = 0;
    var lateAiWins = 0, lateN = 0;

    for (var g = 0; g < games; g++) {
      var model = makeModel(kind, rand, opts.params);
      // A fresh opponent each game: a new session, not a continuation.
      var opp = makeOpponent(opponent, rand);
      var history = [];
      for (var r = 0; r < rounds; r++) {
        var playerMove = opp.next(history);
        var decision = model.predict();
        var aiMove = decision.aiMove;
        var res = result(playerMove, aiMove);
        history.push({ player: playerMove, ai: aiMove, result: res });
        model.observe(playerMove, aiMove);

        if (r < scoreFrom) continue;

        n += 1;
        if (res === 'ai') aiWins += 1;
        else if (res === 'player') playerWins += 1;
        else draws += 1;

        if (r >= warmup) {
          lateN += 1;
          if (res === 'ai') lateAiWins += 1;
        }
      }
    }

    var ci = wilson(aiWins, n);
    return {
      model: kind,
      opponent: opponent,
      games: games,
      rounds: rounds,
      n: n,
      aiWins: aiWins,
      playerWins: playerWins,
      draws: draws,
      aiWinRate: aiWins / n,
      playerWinRate: playerWins / n,
      drawRate: draws / n,
      ci95: ci,
      postWarmupWinRate: lateN ? lateAiWins / lateN : null,
      postWarmupN: lateN,
      params: kind === 'order2' || kind === 'hard' ? (opts.params || DEFAULT_PARAMS) : null,
      seed: seed
    };
  }

  function runSuite(opts) {
    opts = opts || {};
    var out = [];
    var seeds = opts.seeds || [1001];
    var models = opts.models || ['order1', 'order2'];
    for (var m = 0; m < models.length; m++) {
      for (var o = 0; o < OPPONENTS.length; o++) {
        for (var s = 0; s < seeds.length; s++) {
          out.push(runMatchup({
            model: models[m],
            opponent: OPPONENTS[o],
            games: opts.games,
            rounds: opts.rounds,
            seed: seeds[s],
            params: opts.params,
            warmup: opts.warmup,
            scoreFrom: opts.scoreFrom
          }));
        }
      }
    }
    return out;
  }

  return {
    MOVES: MOVES,
    BEATS: BEATS,
    COUNTER: COUNTER,
    OPPONENTS: OPPONENTS,
    OPPONENT_LABELS: OPPONENT_LABELS,
    LEVELS: LEVELS,
    LEVEL_LABELS: LEVEL_LABELS,
    DEFAULT_PARAMS: DEFAULT_PARAMS,
    mulberry32: mulberry32,
    result: result,
    Order1Model: Order1Model,
    EasyModel: EasyModel,
    Order2Model: Order2Model,
    makeOpponent: makeOpponent,
    makeModel: makeModel,
    runMatchup: runMatchup,
    runSuite: runSuite,
    wilson: wilson
  };
});
