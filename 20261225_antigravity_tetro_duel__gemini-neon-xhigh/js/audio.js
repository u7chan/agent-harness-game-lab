// Procedural Web Audio API synthesizer for TETRO DUEL arcade SFX.
// Zero external asset dependencies, safe on mobile iOS/Android unlock.
(function (global) {
  'use strict';

  const STORAGE_KEY = 'tetroduel_muted_v1';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      try {
        this.muted = localStorage.getItem(STORAGE_KEY) === '1';
      } catch (e) { /* storage unavailable */ }
    }

    unlock() {
      if (this.muted) return;
      try {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return;
        if (!this.ctx) this.ctx = new AudioCtx();
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      } catch (e) { /* ignore */ }
    }

    setMuted(flag) {
      this.muted = !!flag;
      try {
        localStorage.setItem(STORAGE_KEY, this.muted ? '1' : '0');
      } catch (e) { /* ignore */ }
      if (!this.muted) this.unlock();
      return this.muted;
    }

    toggleMute() {
      return this.setMuted(!this.muted);
    }

    _tone(freq, dur, type, gainVal, delay = 0, slideTo = null) {
      if (this.muted) return;
      if (!this.ctx) this.unlock();
      if (!this.ctx || this.ctx.state !== 'running') return;
      try {
        const now = this.ctx.currentTime + delay;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type || 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        if (slideTo) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), now + dur);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(gainVal, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.015);
      } catch (e) { /* ignore */ }
    }

    move() {
      this._tone(340, 0.035, 'triangle', 0.055, 0, 410);
    }

    rotate() {
      this._tone(520, 0.055, 'sine', 0.07, 0, 740);
    }

    softDrop() {
      this._tone(210, 0.03, 'triangle', 0.04, 0, 170);
    }

    hardDrop() {
      this._tone(160, 0.09, 'triangle', 0.14, 0, 58);
      this._tone(440, 0.045, 'square', 0.045, 0, 220);
    }

    lock() {
      this._tone(190, 0.05, 'sine', 0.06, 0, 120);
    }

    hold() {
      this._tone(460, 0.06, 'sine', 0.065, 0, 620);
      this._tone(620, 0.07, 'sine', 0.055, 0.045, 760);
    }

    lineClear(lines, combo, isTSpin) {
      const base = 420 + Math.min(combo, 10) * 42;
      if (lines >= 4 || isTSpin) {
        this._tone(base, 0.14, 'triangle', 0.12, 0);
        this._tone(base * 1.25, 0.16, 'triangle', 0.12, 0.055);
        this._tone(base * 1.5, 0.18, 'square', 0.07, 0.11);
        this._tone(base * 2.0, 0.28, 'sine', 0.11, 0.16);
      } else {
        this._tone(base, 0.11, 'triangle', 0.09, 0);
        if (lines >= 2) this._tone(base * 1.25, 0.13, 'triangle', 0.09, 0.05);
        if (lines >= 3) this._tone(base * 1.5, 0.15, 'triangle', 0.09, 0.1);
      }
    }

    attack() {
      this._tone(580, 0.09, 'sawtooth', 0.06, 0, 960);
      this._tone(880, 0.12, 'triangle', 0.08, 0.06, 1240);
    }

    offset() {
      this._tone(660, 0.08, 'sine', 0.08, 0, 880);
    }

    garbageIn(lines) {
      const f = lines >= 4 ? 110 : 145;
      this._tone(f, 0.16, 'sawtooth', 0.09, 0, 65);
      this._tone(f * 0.75, 0.18, 'triangle', 0.1, 0.04, 50);
    }

    countdown(go) {
      if (go) {
        this._tone(880, 0.24, 'triangle', 0.12, 0, 1046);
      } else {
        this._tone(520, 0.11, 'sine', 0.09, 0);
      }
    }

    ko() {
      this._tone(280, 0.18, 'sawtooth', 0.12, 0, 95);
      this._tone(160, 0.26, 'square', 0.08, 0.08, 52);
    }

    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => this._tone(n, 0.24, 'triangle', 0.1, i * 0.09));
    }

    emote() {
      this._tone(700, 0.07, 'sine', 0.06, 0, 920);
    }
  }

  global.SoundEngine = SoundEngine;
})(window);
