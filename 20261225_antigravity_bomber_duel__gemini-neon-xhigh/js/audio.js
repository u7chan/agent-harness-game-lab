// Procedural Web Audio API SFX Engine for BOMBER DUEL.
// Zero external audio files, mobile iOS/Android safe unlock.
(function (global) {
  'use strict';

  const STORAGE_KEY = 'bomberduel_muted_v1';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.noiseBuf = null;
      this.muted = false;
      try {
        this.muted = localStorage.getItem(STORAGE_KEY) === '1';
      } catch (e) { /* ignore */ }
    }

    unlock() {
      if (this.muted) return;
      try {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return;
        if (!this.ctx) {
          this.ctx = new AudioCtx();
          this._buildNoise();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      } catch (e) { /* ignore */ }
    }

    _buildNoise() {
      if (!this.ctx) return;
      const len = Math.floor(this.ctx.sampleRate * 0.45);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuf = buf;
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
          osc.frequency.exponentialRampToValueAtTime(Math.max(25, slideTo), now + dur);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(gainVal, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      } catch (e) { /* ignore */ }
    }

    _noise(dur, gainVal, filterFreq = 700, delay = 0) {
      if (this.muted) return;
      if (!this.ctx) this.unlock();
      if (!this.ctx || this.ctx.state !== 'running' || !this.noiseBuf) return;
      try {
        const now = this.ctx.currentTime + delay;
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(filterFreq, now);
        filter.frequency.exponentialRampToValueAtTime(90, now + dur);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(gainVal, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + dur + 0.02);
      } catch (e) { /* ignore */ }
    }

    plant() {
      this._tone(210, 0.09, 'sine', 0.13, 0, 95);
      this._tone(480, 0.04, 'triangle', 0.05, 0.01, 320);
    }

    kick() {
      this._tone(180, 0.08, 'triangle', 0.11, 0, 520);
    }

    explode(big = false) {
      this._noise(big ? 0.38 : 0.28, big ? 0.22 : 0.16, big ? 1100 : 850);
      this._tone(big ? 115 : 130, big ? 0.34 : 0.24, 'sawtooth', 0.13, 0, 32);
      this._tone(75, 0.28, 'sine', 0.15, 0, 28);
    }

    pickup() {
      this._tone(587.3, 0.08, 'triangle', 0.09, 0, 740);
      this._tone(880, 0.14, 'sine', 0.1, 0.06, 1174);
    }

    crusher() {
      this._noise(0.14, 0.12, 420);
      this._tone(120, 0.15, 'square', 0.08, 0, 48);
    }

    ko() {
      this._tone(340, 0.15, 'sawtooth', 0.11, 0, 110);
      this._tone(190, 0.26, 'square', 0.08, 0.09, 55);
    }

    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => this._tone(n, 0.24, 'triangle', 0.11, i * 0.09));
    }

    countdown(go) {
      if (go) this._tone(880, 0.24, 'triangle', 0.12, 0, 1046);
      else this._tone(520, 0.11, 'sine', 0.09, 0);
    }

    emote() {
      this._tone(700, 0.07, 'sine', 0.06, 0, 960);
    }
  }

  global.SoundEngine = SoundEngine;
})(window);
