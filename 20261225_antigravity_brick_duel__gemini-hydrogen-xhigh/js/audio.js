// Procedural Web Audio API sound effects for BRICK DUEL
(function (global) {
  'use strict';

  const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0];

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      try {
        this.muted = localStorage.getItem('brickduel_muted') === '1';
      } catch (e) { /* ignore */ }
    }

    setMuted(m) {
      this.muted = !!m;
      try {
        localStorage.setItem('brickduel_muted', this.muted ? '1' : '0');
      } catch (e) { /* ignore */ }
    }

    unlock() {
      if (this.muted) return;
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        try {
          this.ctx = new AC();
        } catch (e) {
          return;
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    _tone(freq, type, dur, vol, slideTo) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + dur);
      }
      gain.gain.setValueAtTime(Math.max(0.0001, vol), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    }

    _noise(dur, vol, cutoff) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff || 900, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now);
    }

    paddle(smash) {
      if (smash) {
        this._tone(240, 'sawtooth', 0.14, 0.11, 760);
        this._tone(480, 'triangle', 0.12, 0.09, 980);
      } else {
        this._tone(310, 'triangle', 0.065, 0.08, 440);
      }
    }

    wall() {
      this._tone(200, 'sine', 0.04, 0.04, 160);
    }

    brickHit() {
      this._tone(540, 'square', 0.045, 0.045, 380);
    }

    brickBreak(combo) {
      const idx = Math.min(PENTATONIC.length - 1, Math.max(0, (combo - 1) | 0));
      const f = PENTATONIC[idx];
      this._tone(f, 'triangle', 0.11, 0.085, f * 1.18);
    }

    bomb() {
      this._noise(0.24, 0.16, 650);
      this._tone(130, 'sawtooth', 0.22, 0.12, 42);
    }

    powerup() {
      this._tone(523.25, 'sine', 0.08, 0.08, 659.25);
      setTimeout(() => this._tone(783.99, 'triangle', 0.12, 0.08, 1046.5), 55);
    }

    laser() {
      this._tone(880, 'sawtooth', 0.06, 0.04, 340);
    }

    smashWave() {
      this._tone(210, 'sine', 0.13, 0.09, 640);
    }

    attackSend() {
      this._tone(420, 'sawtooth', 0.11, 0.08, 920);
    }

    attackWarn() {
      this._tone(680, 'square', 0.07, 0.055, 520);
    }

    counter() {
      this._tone(587.33, 'triangle', 0.08, 0.09, 880);
      setTimeout(() => this._tone(880, 'triangle', 0.11, 0.08, 1174.66), 50);
    }

    damage() {
      this._noise(0.18, 0.12, 500);
      this._tone(210, 'sawtooth', 0.22, 0.1, 72);
    }

    waveClear() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        setTimeout(() => this._tone(f, 'triangle', 0.16, 0.085), i * 65);
      });
    }

    countdown(go) {
      this._tone(go ? 880 : 440, 'triangle', go ? 0.18 : 0.09, 0.085);
    }

    victory() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        setTimeout(() => this._tone(f, 'triangle', 0.22, 0.09), i * 85);
      });
    }

    ko() {
      [320, 240, 170, 110].forEach((f, i) => {
        setTimeout(() => this._tone(f, 'sawtooth', 0.18, 0.09, f * 0.8), i * 85);
      });
    }
  }

  global.SoundEngine = SoundEngine;
})(window);
