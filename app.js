/* app.js - the game screen, the result card and the in-page benchmark. */
(function () {
  'use strict';

  var E = window.RPSEngine;
  var MOVES_AR = { rock: 'حجر', paper: 'ورقة', scissors: 'مقص' };

  var SOURCE_AR = {
    'order-2 context': 'آخر حركتين بتوعك',
    'reply-to-AI context': 'ردك على حركتي',
    'order-1 backoff': 'آخر حركة بس',
    'frequency fallback': 'أكتر حركة بتلعبها',
    'cold start': 'مفيش بيانات لسه'
  };

  // 18 Egyptian lines, six per outcome.
  var JOKES = {
    win: [
      'كسبت! الـAI دلوقتي بيعيد حساباته في غرفة تانية 🤖',
      'عاش يا وحش، الموديل وقع في الحفرة اللي حفرها 🕳️',
      'الـAI كان متأكد ٩٩٪ وطلع غلط. حصلتلي في امتحان الرياضة برضه 📉',
      'مبروك، انت رسميًا أصعب من الداتا اللي اتدرب عليها 🎓',
      'الـAI بيقول «ضربة حظ». سيبك منه، دي مهارة 😎',
      'كسبت الجولة، بس الموديل سجّلها في الـmemory. خد بالك 👀'
    ],
    lose: [
      'الـAI قرا حركتك قبل ما تفكر فيها. مخيف شوية 😬',
      'خسرت. الموديل بيقول شكرًا على البيانات المجانية 🙏',
      'الـAI شاف نمطك وفهمه. غيّر خطتك يا بطل 🔄',
      'المرة دي الـAI كان أسرع من إيدك ⚡',
      'خسارة صغيرة، بس الـcounter بيزيد. صحصح! 📊',
      'الـAI بيضحك دلوقتي. بجد، افتح الـconsole وشوف 😅'
    ],
    draw: [
      'تعادل. انتو الاتنين فكرتو نفس الحاجة، وده مش مدح 😐',
      'نفس الحركة! دماغكم على نفس الموجة 🧠',
      'تعادل، يعني الجولة دي محصلش فيها تقدم علمي ⚖️',
      'الـAI توقع صح وانت كمان. خناقة كرامة 🤝',
      'تعادل تاني؟ انتو الاتنين محتاجين تغيروا الجو ☕',
      'مفيش كسبان، بس الـmodel اتعلم حاجة جديدة 📚'
    ]
  };

  var model = new E.Order2Model(Math.random, E.DEFAULT_PARAMS);
  var stats = { rounds: 0, you: 0, ai: 0, draw: 0 };
  var busy = false;
  var lastJoke = { win: -1, lose: -1, draw: -1 };

  var $ = function (id) { return document.getElementById(id); };
  var els = {
    roundNum: $('roundNum'),
    imgYou: $('imgYou'),
    imgAi: $('imgAi'),
    handYou: $('handYou'),
    handAi: $('handAi'),
    scoreYou: $('scoreYou'),
    scoreAi: $('scoreAi'),
    banner: $('banner'),
    commentary: $('commentary'),
    moves: $('moves'),
    resetBtn: $('resetBtn'),
    resultBtn: $('resultBtn'),
    statRounds: $('statRounds'),
    statYou: $('statYou'),
    statAi: $('statAi'),
    statDraw: $('statDraw'),
    rateValue: $('rateValue'),
    rateFill: $('rateFill'),
    prediction: $('prediction'),
    sourceLabel: $('sourceLabel'),
    confidence: $('confidence'),
    resultCard: $('resultCard'),
    closeResult: $('closeResult'),
    shareBtn: $('shareBtn'),
    shareNote: $('shareNote'),
    runBench: $('runBench'),
    progressWrap: $('progressWrap'),
    progressFill: $('progressFill'),
    progressText: $('progressText'),
    tables: $('tables')
  };

  var probBars = {};
  ['rock', 'paper', 'scissors'].forEach(function (m) {
    probBars[m] = {
      bar: document.querySelector('.prob-track i[data-move="' + m + '"]'),
      pct: document.querySelector('[data-pct="' + m + '"]')
    };
  });

  function pct(x) { return (x * 100).toFixed(1) + '%'; }

  function pickJoke(kind) {
    var list = JOKES[kind];
    var i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === lastJoke[kind]) i = (i + 1) % list.length;
    lastJoke[kind] = i;
    return list[i];
  }

  function rate() {
    return stats.rounds ? stats.ai / stats.rounds : 0;
  }

  function renderStats() {
    els.roundNum.textContent = stats.rounds;
    els.scoreYou.textContent = stats.you;
    els.scoreAi.textContent = stats.ai;
    els.statRounds.textContent = stats.rounds;
    els.statYou.textContent = stats.you;
    els.statAi.textContent = stats.ai;
    els.statDraw.textContent = stats.draw;

    var r = rate();
    els.rateValue.textContent = stats.rounds ? pct(r) : '—';
    els.rateFill.style.width = stats.rounds ? Math.max(2, r * 100) + '%' : '0%';
  }

  function renderThinking(d) {
    var names = { rock: 'حجر', paper: 'ورقة', scissors: 'مقص' };
    els.prediction.textContent = d.predicted
      ? 'الـAI متوقع إنك هتلعب ' + names[d.predicted]
      : 'الـAI مش عارف يتوقع حاجة';

    ['rock', 'paper', 'scissors'].forEach(function (m) {
      var p = d.probs ? d.probs[m] : 1 / 3;
      probBars[m].bar.style.width = (p * 100).toFixed(1) + '%';
      probBars[m].pct.textContent = d.probs ? (p * 100).toFixed(0) + '%' : '—';
    });

    var label = SOURCE_AR[d.source] || d.source;
    if (d.source.indexOf(' + explore') >= 0) label += ' + استكشاف';
    els.sourceLabel.textContent = label;
    els.confidence.textContent = d.probs ? (d.confidence * 100).toFixed(0) + '%' : '—';
  }

  function setHands(playerMove, aiMove) {
    els.imgYou.src = 'assets/' + playerMove + '.png';
    els.imgAi.src = 'assets/' + aiMove + '.png';
    [els.handYou, els.handAi].forEach(function (h) {
      h.classList.remove('pop');
      void h.offsetWidth;
      h.classList.add('pop');
    });
  }

  function play(move) {
    if (busy) return;
    busy = true;

    var decision = model.predict();
    renderThinking(decision);

    els.handYou.classList.remove('shake-you');
    els.handAi.classList.remove('shake-ai');
    void els.handYou.offsetWidth;
    els.handYou.classList.add('shake-you');
    els.handAi.classList.add('shake-ai');
    els.moves.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    els.banner.className = 'banner';
    els.banner.textContent = '…';

    setTimeout(function () {
      var aiMove = decision.aiMove;
      var res = E.result(move, aiMove); // 'ai' | 'player' | 'draw'

      model.observe(move, aiMove);
      stats.rounds += 1;
      if (res === 'ai') stats.ai += 1;
      else if (res === 'player') stats.you += 1;
      else stats.draw += 1;

      setHands(move, aiMove);
      renderStats();

      var kind = res === 'ai' ? 'lose' : res === 'player' ? 'win' : 'draw';
      els.banner.className = 'banner ' + kind + ' flash';
      els.banner.textContent = res === 'ai' ? 'الـAI كسب الجولة' : res === 'player' ? 'كسبت الجولة' : 'تعادل';
      els.commentary.textContent = pickJoke(kind);

      els.moves.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
      busy = false;
    }, 430);
  }

  els.moves.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-move]');
    if (btn) play(btn.dataset.move);
  });

  els.resetBtn.addEventListener('click', function () {
    model.reset();
    stats = { rounds: 0, you: 0, ai: 0, draw: 0 };
    renderStats();
    els.banner.className = 'banner';
    els.banner.textContent = 'ذاكرة الـAI اتمسحت';
    els.commentary.textContent = 'نسي كل حاجة. ابدأ من الأول وشوف بياخد وقت قد إيه لحد ما يمسك نمطك.';
    els.prediction.textContent = 'مفيش بيانات لسه.';
    els.sourceLabel.textContent = 'مفيش بيانات لسه';
    els.confidence.textContent = '—';
    ['rock', 'paper', 'scissors'].forEach(function (m) {
      probBars[m].bar.style.width = '33.3%';
      probBars[m].pct.textContent = '—';
    });
    els.resultCard.hidden = true;
  });

  // ------------------------------------------------------------- result card

  function openResult() {
    if (!stats.rounds) {
      els.commentary.textContent = 'العب جولة واحدة على الأقل الأول، وبعدها نشوف النتيجة.';
      return;
    }
    var r = rate();
    $('resultRate').textContent = pct(r);
    $('resultRounds').textContent = stats.rounds;
    $('resultYou').textContent = stats.you;
    $('resultAi').textContent = stats.ai;
    var delta = (r - 1 / 3) * 100;
    $('resultDelta').textContent = (delta >= 0 ? '+' : '') + delta.toFixed(1);
    $('resultDelta').setAttribute('dir', 'ltr');
    $('resultRate').setAttribute('dir', 'ltr');
    $('resultDelta').style.color = delta >= 0 ? 'var(--green)' : 'var(--rose)';
    els.shareNote.textContent = '';
    els.resultCard.hidden = false;
    els.resultCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  els.resultBtn.addEventListener('click', openResult);
  els.closeResult.addEventListener('click', function () { els.resultCard.hidden = true; });

  function shareText() {
    var r = rate();
    var delta = (r - 1 / 3) * 100;
    return 'لعبت ' + stats.rounds + ' جولة حجر ورقة مقص ضد موديل Markov من الدرجة التانية.\n' +
      'الـAI كسب ' + pct(r) + ' من الجولات، وخط الأساس للاعب العشوائي 33.3% (فرق ' +
      (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' نقطة).\n' +
      'جرّب تهزمه: ' + location.origin + location.pathname;
  }

  els.shareBtn.addEventListener('click', function () {
    var text = shareText();
    function done() {
      els.shareNote.textContent = 'اتنسخ ✅';
      setTimeout(function () { els.shareNote.textContent = ''; }, 2600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (err) {
        els.shareNote.textContent = 'منع النسخ من المتصفح، اكتب اللينك بنفسك.';
      }
      document.body.removeChild(ta);
    }
  });

  // --------------------------------------------------------------- benchmark

  var REGIME_LABEL = {
    quick: 'جولات قصيرة: 2,000 × 60 جولة',
    long: 'جولات طويلة: 60 × 400 جولة',
    phases: 'تغيير عادة: 1,100 جولة، بيتحسب بعد الـ600'
  };

  var OPP_AR = {
    random: 'عشوائي',
    constant: 'ثابت (حجر دائمًا)',
    cycle: 'نمط ثابت (حجر ← ورقة ← مقص)',
    human: 'زي إنسان (بيتأقلم)',
    human2: 'زي إنسان (هادئ)',
    drifter: 'بيغيّر خطته في النص',
    phases: 'بيغيّر عادته بعد 600 جولة'
  };

  var benchRunning = false;

  els.runBench.addEventListener('click', function () {
    if (benchRunning) return;
    benchRunning = true;
    els.runBench.disabled = true;
    els.tables.innerHTML = '';
    els.progressWrap.hidden = false;
    els.progressFill.style.width = '0%';
    els.progressText.textContent = 'بيبدأ…';

    var collected = {};
    var total = 0;
    var doneCells = 0;

    var worker;
    try {
      worker = new Worker('benchmark-worker.js');
    } catch (err) {
      els.progressText.textContent = 'المتصفح منع تشغيل الـworker. الأرقام موجودة في الـREADME.';
      benchRunning = false;
      els.runBench.disabled = false;
      return;
    }

    worker.onmessage = function (ev) {
      var msg = ev.data;
      if (msg.type === 'start') {
        total = msg.total;
        els.progressText.textContent = '0 / ' + total;
      } else if (msg.type === 'cell') {
        doneCells += 1;
        collected[msg.regime + '|' + msg.model + '|' + msg.opponent] = msg;
        els.progressFill.style.width = ((doneCells / total) * 100).toFixed(1) + '%';
        els.progressText.textContent = doneCells + ' / ' + total + ' · ' + (OPP_AR[msg.opponent] || msg.opponent);
      } else if (msg.type === 'done') {
        renderBench(collected);
        els.progressFill.style.width = '100%';
        els.progressText.textContent = 'خلص. كل الأرقام من تشغيل حقيقي في المتصفح.';
        els.runBench.disabled = false;
        els.runBench.textContent = 'شغّله تاني';
        benchRunning = false;
        worker.terminate();
      }
    };

    worker.onerror = function () {
      els.progressText.textContent = 'حصلت مشكلة في التشغيل. الأرقام موجودة في الـREADME.';
      els.runBench.disabled = false;
      benchRunning = false;
    };

    worker.postMessage({ run: true });
  });

  function renderBench(cells) {
    var regimes = ['quick', 'long', 'phases'];
    var html = '';

    regimes.forEach(function (regime) {
      var opponents = [];
      Object.keys(cells).forEach(function (k) {
        if (k.indexOf(regime + '|') !== 0) return;
        var opp = k.split('|')[2];
        if (opponents.indexOf(opp) < 0) opponents.push(opp);
      });

      // keep a stable order
      var order = ['random', 'constant', 'cycle', 'human', 'human2', 'drifter', 'phases'];
      opponents.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
      if (!opponents.length) return;

      html += '<div class="table-block"><h3>' + REGIME_LABEL[regime] +
        ' <small>· n = ' + cells[regime + '|order2|' + opponents[0]].n.toLocaleString('en-US') + ' لكل خلية</small></h3>';
      html += '<table><thead><tr><th>الخصم</th><th class="num">القديم (order-1)</th><th class="num">الجديد (order-2)</th><th class="num">الفرق</th><th class="num">n</th></tr></thead><tbody>';

      opponents.forEach(function (opp) {
        var a = cells[regime + '|order1|' + opp];
        var b = cells[regime + '|order2|' + opp];
        if (!a || !b) return;
        var diff = (b.aiWinRate - a.aiWinRate) * 100;
        var cls = diff > 0.5 ? 'up' : diff < -0.5 ? 'down' : 'flat';
        html += '<tr><td>' + (OPP_AR[opp] || opp) + '</td>' +
          '<td class="num">' + pct(a.aiWinRate) + '</td>' +
          '<td class="num">' + pct(b.aiWinRate) + '</td>' +
          '<td class="num ' + cls + '">' + (diff >= 0 ? '+' : '') + diff.toFixed(1) + '</td>' +
          '<td class="num">' + b.n.toLocaleString('en-US') + '</td></tr>';
      });

      html += '</tbody></table></div>';
    });

    els.tables.innerHTML = html || '<p class="bench-note">مفيش نتايج.</p>';
  }

  renderStats();
})();
