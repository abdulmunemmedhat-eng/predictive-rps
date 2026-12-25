/*
 * sound.js - every sound in the game is generated in the browser with the Web
 * Audio API: oscillators, a noise buffer and gain envelopes.
 *
 * No audio files, no downloads, no samples, nothing from the network. That is
 * deliberate: a public repository under a noncommercial licence must not carry
 * audio it does not own.
 *
 * The music is a quiet 2-bar loop (kick, hat, bass, pluck, bell). It stays in
 * the background and swells for a moment when a round resolves. Nothing here
 * touches the model or the simulation: this file is only called by the UI.
 */
(function (root) {
  'use strict';

  var NO_AUDIO = {
    start: function () {},
    setEnabled: function () {},
    isEnabled: function () { return false; },
    tap: function () {},
    reveal: function () {},
    predicted: function () {},
    habit: function () {},
    pause: function () {},
    resume: function () {}
  };

  function create(options) {
    options = options || {};
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return NO_AUDIO;

    var enabled = options.enabled !== false;
    var ctx = null;
    var master = null;
    var musicBus = null;
    var sfxBus = null;
    var noiseBuffer = null;
    var started = false;
    var timer = null;
    var step = 0;
    var nextNoteTime = 0;

    var BPM = 96;
    var STEPS = 32;            // two bars of sixteenths
    var MUSIC_LEVEL = 0.2;     // the music bus sits here in the background
    var MASTER_LEVEL = 1;

    function makeNoise() {
      var len = Math.floor(ctx.sampleRate * 0.4);
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      return buf;
    }

    function ensure() {
      if (!ctx) {
        try {
          ctx = new AC();
        } catch (err) {
          return false;   // no audio device: the game keeps working silently
        }
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);

        musicBus = ctx.createGain();
        musicBus.gain.value = MUSIC_LEVEL;
        musicBus.connect(master);

        sfxBus = ctx.createGain();
        sfxBus.gain.value = 0.9;
        sfxBus.connect(master);

        noiseBuffer = makeNoise();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }

    function envelope(gain, t0, peak, attack, decay) {
      var g = gain.gain;
      g.setValueAtTime(0.0001, t0);
      g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
      g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    }

    // ------------------------------------------------------------ instruments

    function kick(t, bus, peak) {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(46, t + 0.16);
      envelope(g, t, peak || 0.5, 0.006, 0.19);
      o.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + 0.32);
    }

    function hat(t, peak) {
      var src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      var hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;
      var g = ctx.createGain();
      envelope(g, t, peak || 0.05, 0.002, 0.045);
      src.connect(hp);
      hp.connect(g);
      g.connect(musicBus);
      src.start(t);
      src.stop(t + 0.1);
    }

    function bass(t, freq, decay) {
      var o = ctx.createOscillator();
      var lp = ctx.createBiquadFilter();
      var g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = freq;
      lp.type = 'lowpass';
      lp.frequency.value = 460;
      envelope(g, t, 0.2, 0.01, decay || 0.26);
      o.connect(lp);
      lp.connect(g);
      g.connect(musicBus);
      o.start(t);
      o.stop(t + (decay || 0.26) + 0.12);
    }

    function pluck(t, freq, bus, peak) {
      var o = ctx.createOscillator();
      var lp = ctx.createBiquadFilter();
      var g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, t);
      lp.frequency.exponentialRampToValueAtTime(520, t + 0.24);
      envelope(g, t, peak || 0.075, 0.005, 0.23);
      o.connect(lp);
      lp.connect(g);
      g.connect(bus || musicBus);
      o.start(t);
      o.stop(t + 0.35);
    }

    function bell(t, freq, bus, peak) {
      [1, 2.01, 3.02].forEach(function (mult, i) {
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq * mult;
        envelope(g, t, (peak || 0.1) / (i + 1.6), 0.004, 0.6 / (i + 1));
        o.connect(g);
        g.connect(bus || musicBus);
        o.start(t);
        o.stop(t + 0.8);
      });
    }

    function tone(t, freq, dur, type, bus, peak) {
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = type || 'triangle';
      o.frequency.value = freq;
      envelope(g, t, peak || 0.2, 0.008, dur);
      o.connect(g);
      g.connect(bus || sfxBus);
      o.start(t);
      o.stop(t + dur + 0.1);
    }

    // ----------------------------------------------------------------- music

    function playStep(s, t) {
      var bar = s % 16;
      var secondBar = s >= 16;
      if (bar === 0 || bar === 6 || bar === 8 || bar === 14) kick(t, musicBus, 0.42);
      if (bar % 2 === 0) hat(t, bar % 4 === 0 ? 0.05 : 0.03);
      if (bar === 0) bass(t, 110, 0.3);
      if (bar === 6) bass(t, 82.41, 0.22);
      if (bar === 8) bass(t, 110, 0.3);
      if (bar === 14) bass(t, 98, 0.22);
      if (bar === 4) pluck(t, 220);
      if (bar === 12) pluck(t, 261.63);
      if (secondBar && bar === 12) bell(t, 659.25, musicBus, 0.07);
    }

    function schedule() {
      var stepDur = 60 / BPM / 4;
      while (nextNoteTime < ctx.currentTime + 0.25) {
        playStep(step, nextNoteTime);
        step = (step + 1) % STEPS;
        nextNoteTime += stepDur;
      }
    }

    function loop() {
      if (!ctx || !enabled) return;
      schedule();
      timer = setTimeout(loop, 120);
    }

    function startMusic() {
      if (!ctx || timer) return;
      step = 0;
      nextNoteTime = ctx.currentTime + 0.06;
      loop();
    }

    function stopMusic() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    // ------------------------------------------------------------------ gain

    function rampMaster(value, seconds) {
      if (!ctx) return;
      var now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(value, now + seconds);
    }

    function swell(peak, holdSeconds) {
      if (!ctx || !enabled) return;
      var now = ctx.currentTime;
      musicBus.gain.cancelScheduledValues(now);
      musicBus.gain.setValueAtTime(musicBus.gain.value, now);
      musicBus.gain.linearRampToValueAtTime(MUSIC_LEVEL * peak, now + 0.06);
      musicBus.gain.linearRampToValueAtTime(MUSIC_LEVEL, now + 0.06 + holdSeconds);
    }

    // ------------------------------------------------------------------- api

    function start() {
      if (!ensure()) return;
      try {
        started = true;
        rampMaster(enabled ? MASTER_LEVEL : 0, 0.4);
        if (enabled) startMusic();
      } catch (err) {
        /* audio is a nicety, never a failure path */
      }
    }

    function setEnabled(value) {
      enabled = value !== false;
      if (!ctx) return;
      if (enabled) {
        if (!started) start();
        else {
          rampMaster(MASTER_LEVEL, 0.3);
          startMusic();
        }
      } else {
        rampMaster(0, 0.25);
        stopMusic();
      }
    }

    function reveal(outcome) {
      if (!ctx || !enabled) return;
      var t = ctx.currentTime + 0.01;
      if (outcome === 'win') {
        [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
          tone(t + i * 0.075, f, 0.16, 'triangle', sfxBus, 0.2);
        });
        kick(t, sfxBus, 0.5);
        swell(2.2, 0.9);
      } else if (outcome === 'lose') {
        [392, 311.13, 246.94].forEach(function (f, i) {
          tone(t + i * 0.1, f, 0.2, 'sine', sfxBus, 0.22);
        });
        kick(t, sfxBus, 0.45);
        swell(1.8, 0.8);
      } else {
        tone(t, 440, 0.12, 'triangle', sfxBus, 0.16);
        tone(t + 0.09, 440, 0.14, 'triangle', sfxBus, 0.14);
        swell(1.5, 0.6);
      }
    }

    function predicted() {
      if (!ctx || !enabled) return;
      bell(ctx.currentTime + 0.02, 1318.5, sfxBus, 0.12);
    }

    function habit() {
      if (!ctx || !enabled) return;
      var t = ctx.currentTime + 0.02;
      tone(t, 587.33, 0.13, 'triangle', sfxBus, 0.18);
      tone(t + 0.11, 880, 0.2, 'triangle', sfxBus, 0.18);
    }

    function tap() {
      if (!ctx || !enabled) return;
      var t = ctx.currentTime + 0.005;
      hat(t, 0.05);
      tone(t, 330, 0.05, 'sine', sfxBus, 0.08);
    }

    return {
      start: start,
      setEnabled: setEnabled,
      isEnabled: function () { return enabled; },
      reveal: reveal,
      predicted: predicted,
      habit: habit,
      tap: tap,
      pause: function () { if (ctx && ctx.state === 'running') ctx.suspend(); },
      resume: function () { if (ctx && ctx.state === 'suspended') ctx.resume(); }
    };
  }

  root.RPSSound = { create: create };
})(typeof window !== 'undefined' ? window : this);
