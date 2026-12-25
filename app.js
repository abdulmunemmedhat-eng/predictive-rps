/* app.js - the game screen, the insights screen, the result card and the in-page benchmark. */
(function () {
  'use strict';

  var E = window.RPSEngine;
  var I = window.RPSInsights;
  var Sound = window.RPSSound;

  var MOVES_AR = { rock: 'حجر', paper: 'ورقة', scissors: 'مقص' };
  var CHALLENGE_ROUNDS = 50;

  var SOURCE_AR = {
    'order-2 context': 'آخر حركتين بتوعك',
    'reply-to-AI context': 'ردك على حركتي',
    'order-1 backoff': 'آخر حركة بس',
    'frequency fallback': 'أكتر حركة بتلعبها',
    'cold start': 'مفيش بيانات لسه',
    'easy - random': 'المستوى السهل: عشوائي',
    'easy - counter': 'المستوى السهل: بياخد باله من أكتر حركة'
  };

  // Egyptian lines, written as they are said, spread over five moments.
  var JOKES = {
    win: [
      'كسبت! الـAI قعد يراجع نفسه في غرفة تانية 🤖',
      'عاش يا وحش. الموديل وقع في الحفرة اللي حفرها 🕳️',
      'الـAI كان متأكد ٩٩٪ وطلع غلط. حصلتلي في امتحان التفاضل برضه 📉',
      'مبروك، انت رسميًا أصعب من الداتا اللي اتدرب عليها 🎓',
      'الـAI بيقول «ضربة حظ». سيبك منه، دي مهارة 😎',
      'كسبت الجولة، بس سجّلها في الـmemory. خد بالك من اللي جاي 👀',
      'الـAI دلوقتي بيعمل restart للخدمة. استنى ثانية 🔄',
      'شكلك ناوي على حاجة النهاردة. كمّل 😌'
    ],
    lose: [
      'الـAI قرا حركتك قبل ما تفكر فيها. مخيف شوية 😬',
      'خسرت. الموديل بيقول شكرًا على البيانات المجانية 🙏',
      'الـAI شاف نمطك وفهمه. غيّر خطتك يا بطل 🔄',
      'المرة دي الـAI كان أسرع من إيدك ⚡',
      'خسارة صغيرة، بس الـcounter بيزيد. صحصح! 📊',
      'الـAI بيضحك دلوقتي. بجد، افتح الـconsole وشوف 😅',
      'إنت بتقتل نفسك بنفسك يا معلم. غيّر الحركة بس 😂',
      'الـAI بيقول «تاني؟» وبيشرب شاي ☕',
      'الخسارة دي كانت مكتوبة في الـtransition table 📉'
    ],
    draw: [
      'تعادل. انتو الاتنين فكرتو نفس الحاجة، وده مش مدح 😐',
      'نفس الحركة! دماغكم على نفس الموجة 🧠',
      'تعادل، يعني الجولة دي محصلش فيها تقدم علمي ⚖️',
      'الـAI توقع صح وانت كمان. خناقة كرامة 🤝',
      'تعادل تاني؟ انتو الاتنين محتاجين تغيروا الجو ☕',
      'مفيش كسبان، بس الـmodel اتعلم حاجة جديدة 📚',
      'اتنين ورقة؟ يا جماعة الخير، فيه حركتين تانيين 🃏',
      'التعادل ده مش تعادل، ده اتفاق على نفس الغلط 😂'
    ],
    predicted: [
      'الـAI قال هتلعب كذا… وانت لعبته. حرفيًا 📖',
      'الـAI عرف حركتك قبل ما إيدك تتحرك. ده مش تطبيع، ده تحقيق 🔍',
      'توقّعك صح. الموديل بقى يعرفك أكتر من صحابك 😄',
      'الـAI كسب الرهان مع نفسه. توقّعك صح تاني 🎯',
      'حركتك دي كانت متوقعة من عشر جولات. الـAI كان مستنيها 🍿',
      'الـAI حطّك في الـtable. لازم تفاجئه بقى 🎲'
    ],
    habit: [
      'غيّرت خطتك! الـdecay لاحظ، وده اللي مخلي الموديل صاحي 👀',
      'لحظة، انت بقت تلعب غير الأول. الموديل حاسس بيك 🔄',
      'تحويل في الخطة. الـAI محتاج كام جولة يلحقك 😅',
      'برافو، غيّرت عادتك. ده أصعب حاجة على أي موديل 🎯',
      'الـAI كان متأكد من نمطك القديم. انت خربت عليه الجو 😌',
      'تغيير عادة في النص. خلي بالك، الـAI مش بينسى بسرعة ⏳'
    ]
  };

  // ------------------------------------------------------------------ storage

  var PREFIX = 'rps.v21.';

  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  function save(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (err) {
      /* private mode or file:// without storage: the game still works */
    }
  }

  var savedLevel = load('level', 'hard');
  var state = {
    mode: load('mode', 'free') === 'challenge' ? 'challenge' : 'free',
    level: ['easy', 'medium', 'hard'].indexOf(savedLevel) >= 0 ? savedLevel : 'hard',
    sound: load('sound', true) !== false,
    best: load('best', null),
    log: [],
    stats: { rounds: 0, you: 0, ai: 0, draw: 0 },
    busy: false,
    lastJoke: {},
    lastShiftAt: -99,
    lastPredictedAt: -99
  };

  var sound = Sound.create({ enabled: state.sound });
  var model = null;

  function newModel() {
    model = E.makeModel(state.level, Math.random, E.DEFAULT_PARAMS);
  }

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
    commentarySub: $('commentarySub'),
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
    modeSeg: $('modeSeg'),
    levelSeg: $('levelSeg'),
    challengeBest: $('challengeBest'),
    insightList: $('insightList'),
    insightsEmpty: $('insightsEmpty'),
    insightsCount: $('insightsCount'),
    insightsFill: $('insightsFill'),
    soundBtn: $('soundBtn'),
    resultCard: $('resultCard'),
    resultTitle: $('resultTitle'),
    resultVerdict: $('resultVerdict'),
    resultVerdictLabel: $('resultVerdictLabel'),
    resultYou: $('resultYou'),
    resultAi: $('resultAi'),
    resultDraw: $('resultDraw'),
    resultRateYou: $('resultRateYou'),
    resultRateAi: $('resultRateAi'),
    resultDelta: $('resultDelta'),
    resultExtra: $('resultExtra'),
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

  function pct(x) {
    return (x * 100).toFixed(1) + '%';
  }

  // ---------------------------------------------------------------- helpers

  function pickJoke(kind) {
    var list = JOKES[kind];
    if (!list || !list.length) return '';
    var last = state.lastJoke[kind];
    var i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === last) i = (i + 1) % list.length;
    state.lastJoke[kind] = i;
    return list[i];
  }

  function rate() {
    return state.stats.rounds ? state.stats.ai / state.stats.rounds : 0;
  }

  function challengeOn() {
    return state.mode === 'challenge';
  }

  function challengeDone() {
    return challengeOn() && state.stats.rounds >= CHALLENGE_ROUNDS;
  }

  function margin() {
    return state.stats.you - state.stats.ai;
  }

  // ---------------------------------------------------------------- rendering

  function renderStats() {
    els.roundNum.textContent = challengeOn()
      ? state.stats.rounds + ' / ' + CHALLENGE_ROUNDS
      : state.stats.rounds;
    els.scoreYou.textContent = state.stats.you;
    els.scoreAi.textContent = state.stats.ai;
    els.statRounds.textContent = state.stats.rounds;
    els.statYou.textContent = state.stats.you;
    els.statAi.textContent = state.stats.ai;
    els.statDraw.textContent = state.stats.draw;

    var r = rate();
    els.rateValue.textContent = state.stats.rounds ? pct(r) : '—';
    els.rateFill.style.width = state.stats.rounds ? Math.max(2, r * 100) + '%' : '0%';
  }

  function renderThinking(d) {
    els.prediction.textContent = d.predicted
      ? 'الـAI متوقع إنك هتلعب ' + MOVES_AR[d.predicted]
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

  function renderChallengeBest() {
    if (!challengeOn()) {
      els.challengeBest.hidden = true;
      return;
    }
    els.challengeBest.hidden = false;
    var best = state.best;
    if (!best) {
      els.challengeBest.textContent = 'أحسن نتيجة ليك لسه مش موجودة. خلّص تحدي كامل الأول.';
      return;
    }
    var m = best.margin;
    els.challengeBest.textContent = 'أحسن تحدي ليك: كسبت ' + best.you + ' · الـAI ' + best.ai +
      ' · تعادل ' + best.draw + ' (فارق ' + (m >= 0 ? '+' : '') + m + ')';
  }

  function renderInsights() {
    var report = I.analyse(state.log);
    var lines = I.phrases(report);
    els.insightsCount.textContent = report.rounds + ' جولة';
    els.insightsFill.style.width = Math.min(100, (report.rounds / report.minRounds) * 100) + '%';

    while (els.insightList.firstChild) els.insightList.removeChild(els.insightList.firstChild);

    if (!report.rounds) {
      els.insightsEmpty.hidden = false;
      els.insightsEmpty.textContent = 'لسه مفيش جولات. العب ' + report.minRounds +
        ' جولة على الأقل وبعدها هقولك حاجات حقيقية عن طريقة لعبك.';
      return;
    }

    if (!report.ready) {
      els.insightsEmpty.hidden = false;
      els.insightsEmpty.textContent = 'لسه محتاج ' + report.minRounds +
        ' جولة قبل ما أقدر أقول حاجة حقيقية. لعبت ' + report.rounds + ' لحد دلوقتي.';
      return;
    }

    if (!lines.length) {
      els.insightsEmpty.hidden = false;
      els.insightsEmpty.textContent = 'لعبت ' + report.rounds +
        ' جولة ومفيش نمط ثابت لسه. كل حاجة قريبة من العشوائي، وده أحسن حاجة ليك فعلاً.';
      return;
    }

    els.insightsEmpty.hidden = true;
    lines.slice(0, 6).forEach(function (line) {
      var li = document.createElement('li');
      var text = document.createElement('p');
      text.className = 'insight-text';
      text.textContent = line.text;
      var note = document.createElement('span');
      note.className = 'insight-note';
      note.textContent = line.note;
      li.appendChild(text);
      li.appendChild(note);
      els.insightList.appendChild(li);
    });
  }

  function setHands(playerMove, aiMove, outcome) {
    els.imgYou.src = 'assets/' + playerMove + '.png';
    els.imgAi.src = 'assets/' + aiMove + '.png';
    [els.handYou, els.handAi].forEach(function (h) {
      h.classList.remove('pop', 'winner');
      void h.offsetWidth;
      h.classList.add('pop');
    });
    if (outcome === 'ai') els.handAi.classList.add('winner');
    if (outcome === 'player') els.handYou.classList.add('winner');
  }

  function lockMoves(locked) {
    els.moves.querySelectorAll('button').forEach(function (b) {
      b.disabled = locked;
    });
  }

  // -------------------------------------------------------------------- play

  function play(move) {
    if (state.busy) return;
    if (challengeDone()) {
      openResult();
      return;
    }
    state.busy = true;
    sound.tap();

    var decision = model.predict();
    renderThinking(decision);

    els.handYou.classList.remove('shake-you');
    els.handAi.classList.remove('shake-ai');
    void els.handYou.offsetWidth;
    els.handYou.classList.add('shake-you');
    els.handAi.classList.add('shake-ai');
    lockMoves(true);
    els.banner.className = 'banner';
    els.banner.textContent = '…';
    els.commentarySub.textContent = '';

    setTimeout(function () {
      var aiMove = decision.aiMove;
      var res = E.result(move, aiMove); // scored from the AI's side

      model.observe(move, aiMove);
      state.log.push({ player: move, ai: aiMove, predicted: decision.predicted });
      state.stats.rounds += 1;
      if (res === 'ai') state.stats.ai += 1;
      else if (res === 'player') state.stats.you += 1;
      else state.stats.draw += 1;

      var kind = res === 'ai' ? 'lose' : res === 'player' ? 'win' : 'draw';
      setHands(move, aiMove, res);
      renderStats();
      renderInsights();
      sound.reveal(kind);

      els.banner.className = 'banner ' + kind + ' flash';
      els.banner.textContent = res === 'ai' ? 'الـAI كسب الجولة' : res === 'player' ? 'كسبت الجولة' : 'تعادل';
      els.commentary.textContent = pickJoke(kind);

      // a second line only when something real happened in this round
      var shift = I.habitShift(state.log, { window: 8 });
      if (shift && state.stats.rounds - state.lastShiftAt >= 12) {
        state.lastShiftAt = state.stats.rounds;
        els.commentarySub.textContent = pickJoke('habit');
        sound.habit();
      } else if (decision.predicted && decision.predicted === move &&
                 state.stats.rounds - state.lastPredictedAt >= 3) {
        state.lastPredictedAt = state.stats.rounds;
        els.commentarySub.textContent = pickJoke('predicted');
        sound.predicted();
      }

      lockMoves(false);
      state.busy = false;

      if (challengeOn() && state.stats.rounds === CHALLENGE_ROUNDS) {
        finishChallenge();
      }
    }, 430);
  }

  els.moves.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-move]');
    if (btn) play(btn.dataset.move);
  });

  // ---------------------------------------------------------------- controls

  function resetGame(message) {
    newModel();
    state.log = [];
    state.stats = { rounds: 0, you: 0, ai: 0, draw: 0 };
    state.lastShiftAt = -99;
    state.lastPredictedAt = -99;
    renderStats();
    renderInsights();
    renderChallengeBest();
    els.banner.className = 'banner';
    els.banner.textContent = message || 'ذاكرة الـAI اتمسحت';
    els.commentary.textContent = 'نسي كل حاجة. ابدأ من الأول وشوف بياخد وقت قد إيه لحد ما يمسك نمطك.';
    els.commentarySub.textContent = '';
    els.prediction.textContent = 'مفيش بيانات لسه.';
    els.sourceLabel.textContent = 'مفيش بيانات لسه';
    els.confidence.textContent = '—';
    ['rock', 'paper', 'scissors'].forEach(function (m) {
      probBars[m].bar.style.width = '33.3%';
      probBars[m].pct.textContent = '—';
    });
    [els.handYou, els.handAi].forEach(function (h) { h.classList.remove('winner'); });
    els.resultCard.hidden = true;
    lockMoves(false);
  }

  els.resetBtn.addEventListener('click', function () {
    resetGame(challengeOn() ? 'تحدي جديد من الأول' : 'ذاكرة الـAI اتمسحت');
  });

  function markSegment(seg, attr, value) {
    seg.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('active', b.dataset[attr] === value);
    });
  }

  els.modeSeg.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-mode]');
    if (!btn || btn.dataset.mode === state.mode) return;
    state.mode = btn.dataset.mode;
    save('mode', state.mode);
    markSegment(els.modeSeg, 'mode', state.mode);
    resetGame(challengeOn()
      ? 'تحدي ' + CHALLENGE_ROUNDS + ' جولة. الـAI بدأ من الأول.'
      : 'لعب حر. الـAI بدأ من الأول.');
  });

  els.levelSeg.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-level]');
    if (!btn || btn.dataset.level === state.level) return;
    state.level = btn.dataset.level;
    save('level', state.level);
    markSegment(els.levelSeg, 'level', state.level);
    resetGame('المستوى بقى ' + btn.textContent.trim() + '. الـAI بدأ من غير ذاكرة.');
  });

  els.soundBtn.addEventListener('click', function () {
    state.sound = !state.sound;
    save('sound', state.sound);
    sound.setEnabled(state.sound);
    renderSoundButton();
  });

  function renderSoundButton() {
    els.soundBtn.textContent = state.sound ? 'الصوت: شغال' : 'الصوت: مقفول';
    els.soundBtn.setAttribute('aria-pressed', String(state.sound));
    els.soundBtn.classList.toggle('is-off', !state.sound);
  }

  // audio may only start after the player has interacted with the page
  var audioUnlocked = false;
  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    sound.start();
  }
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) sound.pause();
    else if (audioUnlocked) sound.resume();
  });

  // ------------------------------------------------------------- result card

  function openResult() {
    if (!state.stats.rounds) {
      els.commentary.textContent = 'العب جولة واحدة على الأقل الأول، وبعدها نشوف النتيجة.';
      return;
    }
    var r = rate();
    // The delta belongs to the player: their own win rate against the 33.3%
    // baseline. The AI's rate gets its own cell so both are visible.
    var playerRate = state.stats.rounds ? state.stats.you / state.stats.rounds : 0;
    var delta = (playerRate - 1 / 3) * 100;

    if (challengeOn()) {
      var m = margin();
      els.resultTitle.textContent = 'نتيجة التحدي';
      els.resultVerdict.textContent = m > 0 ? 'فزت' : m < 0 ? 'خسرت' : 'تعادل';
      els.resultVerdict.className = m > 0 ? 'win' : m < 0 ? 'lose' : 'draw';
      els.resultVerdictLabel.textContent = 'من ' + CHALLENGE_ROUNDS + ' جولة';
      els.resultExtra.hidden = false;
      var best = state.best;
      if (best && best.margin === m && best.you === state.stats.you) {
        els.resultExtra.textContent = 'ده أحسن تحدي ليك لحد دلوقتي. محفوظ في المتصفح.';
      } else if (best) {
        els.resultExtra.textContent = 'أحسن تحدي ليك: كسبت ' + best.you + ' · الـAI ' + best.ai +
          ' · تعادل ' + best.draw + ' (فارق ' + (best.margin >= 0 ? '+' : '') + best.margin + ')';
      } else {
        els.resultExtra.textContent = '';
        els.resultExtra.hidden = true;
      }
    } else {
      els.resultTitle.textContent = 'نتيجتك';
      els.resultVerdict.textContent = pct(r);
      els.resultVerdict.className = '';
      els.resultVerdictLabel.textContent = 'نسبة فوز الـAI';
      els.resultExtra.hidden = false;
      els.resultExtra.textContent = 'خط الأساس للاعب العشوائي 33.3%.';
    }

    els.resultYou.textContent = state.stats.you;
    els.resultAi.textContent = state.stats.ai;
    els.resultDraw.textContent = state.stats.draw;
    els.resultRateYou.textContent = pct(playerRate);
    els.resultRateAi.textContent = pct(r);
    els.resultDelta.textContent = (delta >= 0 ? '+' : '') + delta.toFixed(1);
    els.resultDelta.style.color = delta >= 0 ? 'var(--green)' : 'var(--rose)';

    els.shareNote.textContent = '';
    els.resultCard.hidden = false;
    els.resultCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  els.resultBtn.addEventListener('click', openResult);
  els.closeResult.addEventListener('click', function () { els.resultCard.hidden = true; });

  function finishChallenge() {
    var record = {
      you: state.stats.you,
      ai: state.stats.ai,
      draw: state.stats.draw,
      margin: margin(),
      at: new Date().toISOString()
    };
    var best = state.best;
    var better = !best || record.margin > best.margin ||
      (record.margin === best.margin && record.you > best.you);
    if (better) {
      state.best = record;
      save('best', record);
    }
    renderChallengeBest();
    openResult();
  }

  function shareText() {
    var r = rate();
    var delta = (r - 1 / 3) * 100;
    var link = location.origin + location.pathname;
    if (challengeOn()) {
      var m = margin();
      return 'تحدي ' + CHALLENGE_ROUNDS + ' جولة حجر ورقة مقص ضد موديل Markov من الدرجة التانية.\n' +
        'كسبت ' + state.stats.you + ' · الـAI ' + state.stats.ai + ' · تعادل ' + state.stats.draw +
        ' (فارق ' + (m >= 0 ? '+' : '') + m + ').\n' +
        'الـAI كسب ' + pct(r) + ' من الجولات، وخط الأساس 33.3%.\n' +
        'جرّب تكسبني: ' + link;
    }
    return 'لعبت ' + state.stats.rounds + ' جولة حجر ورقة مقص ضد موديل Markov من الدرجة التانية.\n' +
      'الـAI كسب ' + pct(r) + ' من الجولات، وخط الأساس للاعب العشوائي 33.3% (فرق ' +
      (delta >= 0 ? '+' : '') + delta.toFixed(1) + ' نقطة).\n' +
      'جرّب تهزمه: ' + link;
  }

  els.shareBtn.addEventListener('click', function () {
    var text = shareText();
    function done() {
      els.shareNote.textContent = 'اتنسخ ✅';
      setTimeout(function () { els.shareNote.textContent = ''; }, 2600);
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
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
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

  // ------------------------------------------------------------------- start

  newModel();
  markSegment(els.modeSeg, 'mode', state.mode);
  markSegment(els.levelSeg, 'level', state.level);
  renderSoundButton();
  renderStats();
  renderChallengeBest();
  renderInsights();
})();
