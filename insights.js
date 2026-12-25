/*
 * insights.js - turns the player's own round log into statements about how they
 * play: "when you lose you switch move 62% of the time, and mostly to paper".
 *
 * Every statement is computed from the rounds actually played, and each one
 * carries the number of rounds it was computed from. There are no canned
 * sentences: if a pattern is not in the data, the statement is not produced.
 *
 * Runs in the browser (window.RPSInsights) and in Node (module.exports), so
 * test.js can check the numbers behind the sentences.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RPSInsights = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MOVES = ['rock', 'paper', 'scissors'];
  var BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  var MOVE_AR = { rock: 'حجر', paper: 'ورقة', scissors: 'مقص' };

  // Below this many rounds there is nothing honest to say yet.
  var MIN_ROUNDS = 20;

  // Per-statement sample floors. Each one is the count the statement is about:
  // a bias statement needs 20 rounds, a "after you lose" statement needs 8 losses.
  var MIN = {
    bias: 20,
    loseSwitch: 8,
    winRepeat: 8,
    drawRepeat: 8,
    sequence: 6,
    reply: 6,
    streak: 4,
    hit: 20
  };

  // A "switched to move X" claim needs at least this many switches behind it.
  var MIN_TARGET = 5;

  function score(playerMove, aiMove) {
    if (playerMove === aiMove) return 'draw';
    return BEATS[aiMove] === playerMove ? 'ai' : 'player';
  }

  function emptyCounts() {
    return { rock: 0, paper: 0, scissors: 0 };
  }

  function total(counts) {
    return counts.rock + counts.paper + counts.scissors;
  }

  function topMove(counts) {
    var best = MOVES[0];
    for (var i = 1; i < MOVES.length; i++) if (counts[MOVES[i]] > counts[best]) best = MOVES[i];
    return best;
  }

  // ------------------------------------------------------------------ analyse

  /**
   * @param {Array} log  rounds as {player, ai, predicted?} in the order played.
   * @returns {Object}   {rounds, minRounds, ready, insights: [...]}
   */
  function analyse(log) {
    var rows = [];
    var raw = log || [];
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (!r || MOVES.indexOf(r.player) < 0 || MOVES.indexOf(r.ai) < 0) continue;
      rows.push({
        player: r.player,
        ai: r.ai,
        result: score(r.player, r.ai),
        predicted: MOVES.indexOf(r.predicted) >= 0 ? r.predicted : null
      });
    }

    var n = rows.length;
    var report = { rounds: n, minRounds: MIN_ROUNDS, ready: n >= MIN_ROUNDS, insights: [] };
    if (n === 0) return report;
    // Nothing is claimed before the overall floor: the panel says "not enough
    // rounds yet" instead of producing a confident sentence from four losses.
    if (!report.ready) return report;

    var i, j, key, rec;

    // 1. which move the player leans on
    var counts = emptyCounts();
    for (i = 0; i < n; i++) counts[rows[i].player] += 1;
    var favourite = topMove(counts);
    var favouriteShare = counts[favourite] / n;
    if (n >= MIN.bias && favouriteShare >= 0.4) {
      report.insights.push({
        id: 'bias',
        move: favourite,
        share: favouriteShare,
        n: n,
        counts: counts
      });
    }

    // 2. what happens right after a loss, a win and a draw
    var after = {
      lose: { n: 0, switched: 0, targets: emptyCounts() },
      win: { n: 0, repeated: 0 },
      draw: { n: 0, repeated: 0 }
    };
    for (i = 1; i < n; i++) {
      var prev = rows[i - 1];
      var cur = rows[i];
      if (prev.result === 'ai') {
        after.lose.n += 1;
        if (cur.player !== prev.player) {
          after.lose.switched += 1;
          after.lose.targets[cur.player] += 1;
        }
      } else if (prev.result === 'player') {
        after.win.n += 1;
        if (cur.player === prev.player) after.win.repeated += 1;
      } else {
        after.draw.n += 1;
        if (cur.player === prev.player) after.draw.repeated += 1;
      }
    }

    if (after.lose.n >= MIN.loseSwitch) {
      var target = topMove(after.lose.targets);
      var targetN = after.lose.targets[target];
      report.insights.push({
        id: 'loseSwitch',
        n: after.lose.n,
        switchRate: after.lose.switched / after.lose.n,
        topTarget: targetN >= MIN_TARGET ? target : null,
        topTargetShare: targetN >= MIN_TARGET ? targetN / after.lose.switched : null,
        topTargetN: targetN
      });
    }

    if (after.win.n >= MIN.winRepeat) {
      report.insights.push({ id: 'winRepeat', n: after.win.n, repeatRate: after.win.repeated / after.win.n });
    }

    // 3. the two-move sequence the model has the most evidence about
    var pairs = {};
    for (i = 2; i < n; i++) {
      key = rows[i - 2].player + '>' + rows[i - 1].player;
      rec = pairs[key] || (pairs[key] = { n: 0, next: emptyCounts() });
      rec.n += 1;
      rec.next[rows[i].player] += 1;
    }
    var bestPair = null;
    for (key in pairs) {
      if (!bestPair || pairs[key].n > pairs[bestPair].n) bestPair = key;
    }
    if (bestPair && pairs[bestPair].n >= MIN.sequence) {
      var seqRec = pairs[bestPair];
      var seqNext = topMove(seqRec.next);
      var seqRate = seqRec.next[seqNext] / seqRec.n;
      if (seqRate >= 0.5) {
        report.insights.push({
          id: 'sequence',
          seq: bestPair.split('>'),
          next: seqNext,
          rate: seqRate,
          n: seqRec.n,
          nextN: seqRec.next[seqNext]
        });
      }
    }

    // 4. how the player answers what the AI just played
    var replies = {};
    for (i = 0; i < n - 1; i++) {
      key = rows[i].ai;
      rec = replies[key] || (replies[key] = { n: 0, next: emptyCounts() });
      rec.n += 1;
      rec.next[rows[i + 1].player] += 1;
    }
    var bestReply = null;
    for (key in replies) {
      if (!bestReply || replies[key].n > replies[bestReply].n) bestReply = key;
    }
    if (bestReply && replies[bestReply].n >= MIN.reply) {
      var repRec = replies[bestReply];
      var repMove = topMove(repRec.next);
      var repRate = repRec.next[repMove] / repRec.n;
      if (repRate >= 0.5) {
        report.insights.push({
          id: 'reply',
          aiMove: bestReply,
          playerMove: repMove,
          rate: repRate,
          n: repRec.n,
          nextN: repRec.next[repMove]
        });
      }
    }

    if (after.draw.n >= MIN.drawRepeat) {
      report.insights.push({ id: 'drawRepeat', n: after.draw.n, repeatRate: after.draw.repeated / after.draw.n });
    }

    // 5. longest run of the same move
    var run = 1;
    var bestRun = { move: rows[0].player, length: 1 };
    for (i = 1; i < n; i++) {
      run = rows[i].player === rows[i - 1].player ? run + 1 : 1;
      if (run > bestRun.length) bestRun = { move: rows[i].player, length: run };
    }
    if (bestRun.length >= MIN.streak) {
      report.insights.push({ id: 'streak', move: bestRun.move, length: bestRun.length, n: bestRun.length });
    }

    // 6. how often the model's prediction was right
    var predicted = 0;
    var correct = 0;
    for (i = 0; i < n; i++) {
      if (!rows[i].predicted) continue;
      predicted += 1;
      if (rows[i].predicted === rows[i].player) correct += 1;
    }
    if (predicted >= MIN.hit) {
      report.insights.push({ id: 'hit', n: predicted, rate: correct / predicted, correct: correct });
    }

    return report;
  }

  /**
   * Compare the player's last `window` rounds with the `window` before them and
   * report a change of habit when both windows are dominated by a different move.
   * Used only to time a line ("you changed your habit"); it claims nothing that
   * the two windows do not show.
   */
  function habitShift(log, opts) {
    var w = (opts && opts.window) || 8;
    var rows = log || [];
    if (rows.length < w * 2) return null;

    function windowCounts(from, to) {
      var c = emptyCounts();
      for (var k = from; k < to; k++) {
        if (MOVES.indexOf(rows[k].player) >= 0) c[rows[k].player] += 1;
      }
      var top = topMove(c);
      return { counts: c, move: top, share: total(c) ? c[top] / total(c) : 0, n: total(c) };
    }

    var before = windowCounts(rows.length - w * 2, rows.length - w);
    var now = windowCounts(rows.length - w, rows.length);
    if (!before.n || !now.n) return null;
    if (before.move === now.move) return null;
    if (before.share < 0.5 || now.share < 0.5) return null;
    return {
      from: before.move,
      to: now.move,
      fromShare: before.share,
      toShare: now.share,
      window: w
    };
  }

  // ------------------------------------------------------------------ phrases

  // Numbers and Latin words are isolated so an RTL paragraph cannot reorder
  // them (45% must not render as %45).
  function L(s) {
    return '\u2066' + s + '\u2069';
  }

  function pct(x) {
    return L(Math.round(x * 100) + '%');
  }

  /** Turn an analyse() report into Arabic sentences, each with its sample size. */
  function phrases(report) {
    var out = [];
    if (!report) return out;
    (report.insights || []).forEach(function (s) {
      var text = null;
      var note = null;
      switch (s.id) {
        case 'bias':
          text = 'بتلعب ' + MOVE_AR[s.move] + ' أكتر من التانيين: ' + pct(s.share) + ' من جولاتك.';
          note = 'من ' + L(s.n) + ' جولة';
          break;
        case 'loseSwitch':
          text = 'لما بتخسر بتغيّر حركتك في ' + pct(s.switchRate) + ' من المرات';
          text += s.topTarget
            ? '، وأكتر حاجة بتروح ليها ' + MOVE_AR[s.topTarget] + ' (' + pct(s.topTargetShare) + ' من التغييرات).'
            : '.';
          note = 'من ' + L(s.n) + ' خسارة';
          break;
        case 'winRepeat':
          text = 'لما بتكسب بتكرر نفس الحركة في ' + pct(s.repeatRate) + ' من المرات.';
          note = 'من ' + L(s.n) + ' فوز';
          break;
        case 'drawRepeat':
          text = 'بعد التعادل بتكرر نفس الحركة في ' + pct(s.repeatRate) + ' من المرات.';
          note = 'من ' + L(s.n) + ' تعادل';
          break;
        case 'sequence':
          text = 'بعد ' + MOVE_AR[s.seq[0]] + ' ← ' + MOVE_AR[s.seq[1]] + ' بتيجي ' +
            MOVE_AR[s.next] + ' في ' + pct(s.rate) + ' من المرات.';
          note = 'من ' + L(s.n) + ' مرة';
          break;
        case 'reply':
          text = 'لما الـAI يلعب ' + MOVE_AR[s.aiMove] + '، بترد بعدها بـ' + MOVE_AR[s.playerMove] +
            ' في ' + pct(s.rate) + ' من المرات.';
          note = 'من ' + L(s.n) + ' مرة';
          break;
        case 'streak':
          text = 'أطول سلسلة ليك كانت ' + MOVE_AR[s.move] + ' ' + L(s.length) + ' جولات ورا بعض.';
          note = 'أطول سلسلة';
          break;
        case 'hit':
          text = 'الـAI عرف حركتك قبل ما تلعبها في ' + pct(s.rate) + ' من ' + L(s.n) +
            ' جولة. العشوائي بياخد ' + pct(1 / 3) + '.';
          note = 'من ' + L(s.n) + ' توقع';
          break;
        default:
          return;
      }
      out.push({ id: s.id, text: text, note: note, n: s.n });
    });
    return out;
  }

  return {
    MIN_ROUNDS: MIN_ROUNDS,
    MIN: MIN,
    MOVE_AR: MOVE_AR,
    analyse: analyse,
    phrases: phrases,
    habitShift: habitShift,
    score: score
  };
});
