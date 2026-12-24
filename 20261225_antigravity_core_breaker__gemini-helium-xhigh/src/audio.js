(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.noiseBuf = null;
      this.muted = false;
      this.thrusterGain = null;
      this.thrusterOsc = null;
      try {
        this.muted = localStorage.getItem('cb_muted') === '1';
      } catch (e) {
        this.muted = false;
      }
    }

    unlock() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.42;

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.005;
        comp.release.value = 0.12;
        this.master.connect(comp);
        comp.connect(this.ctx.destination);

        // Reusable white noise buffer
        const len = Math.floor(this.ctx.sampleRate * 1.5);
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this._initAmbientThruster();
      } catch (e) {
        this.ctx = null;
      }
    }

    _initAmbientThruster() {
      if (!this.ctx || !this.noiseBuf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 190;
      bp.Q.value = 0.85;

      const g = this.ctx.createGain();
      g.gain.value = 0.0;

      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start();
      this.thrusterGain = g;
      this.thrusterFilter = bp;
    }

    setThrusterLevel(level) {
      if (!this.ctx || !this.thrusterGain) return;
      const now = this.ctx.currentTime;
      const clamped = Math.max(0, Math.min(1, level));
      this.thrusterGain.gain.setTargetAtTime(clamped * 0.11, now, 0.06);
      if (this.thrusterFilter) {
        this.thrusterFilter.frequency.setTargetAtTime(160 + clamped * 480, now, 0.06);
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      try {
        localStorage.setItem('cb_muted', this.muted ? '1' : '0');
      } catch (e) {}
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
      }
      return this.muted;
    }

    _noise(duration, filterType, freqStart, freqEnd, gainVal, q = 1) {
      if (!this.ctx || !this.noiseBuf || this.muted) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;

      const flt = this.ctx.createBiquadFilter();
      flt.type = filterType;
      flt.Q.value = q;
      flt.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        flt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
      }

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainVal, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);

      src.connect(flt);
      flt.connect(g);
      g.connect(this.master);
      src.start(now, Math.random() * 0.4, duration + 0.02);
    }

    _tone(type, fStart, fEnd, duration, gainVal, delay = 0) {
      if (!this.ctx || this.muted) return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(fStart, now);
      if (fEnd !== fStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(25, fEnd), now + duration);
      }

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gainVal, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);

      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playUiClick(accent = false) {
      this.unlock();
      this._tone('square', accent ? 880 : 620, accent ? 1320 : 410, 0.06, 0.09);
      this._noise(0.03, 'highpass', 2200, 1200, 0.06);
    }

    playSortie() {
      this.unlock();
      this._tone('sawtooth', 140, 520, 0.35, 0.14);
      this._tone('square', 660, 880, 0.12, 0.09, 0.12);
      this._tone('square', 990, 1320, 0.22, 0.11, 0.26);
      this._noise(0.55, 'bandpass', 280, 1400, 0.22, 1.2);
    }

    playQuickBoost(isHeavy = false) {
      if (!this.ctx || this.muted) return;
      this._noise(isHeavy ? 0.38 : 0.28, 'bandpass', isHeavy ? 260 : 420, isHeavy ? 950 : 1650, isHeavy ? 0.42 : 0.32, 0.9);
      this._tone('sawtooth', isHeavy ? 110 : 175, isHeavy ? 48 : 65, isHeavy ? 0.26 : 0.19, 0.18);
    }

    playRanged(weaponType, isCpu = false) {
      if (!this.ctx || this.muted) return;
      const v = isCpu ? 0.52 : 1.0;
      if (weaponType === 'burst') {
        this._noise(0.09, 'bandpass', 1700, 420, 0.28 * v, 1.4);
        this._tone('sawtooth', 290, 72, 0.085, 0.18 * v);
      } else if (weaponType === 'rapid') {
        this._noise(0.06, 'highpass', 1400, 500, 0.17 * v, 1.0);
        this._tone('triangle', 840, 260, 0.065, 0.14 * v);
      } else if (weaponType === 'rail') {
        this._noise(0.32, 'bandpass', 2600, 160, 0.48 * v, 0.7);
        this._tone('sawtooth', 980, 44, 0.34, 0.32 * v);
        this._tone('sine', 160, 34, 0.42, 0.38 * v);
      } else if (weaponType === 'missile') {
        this._noise(0.24, 'bandpass', 1100, 2800, 0.22 * v, 1.3);
        this._tone('sawtooth', 320, 620, 0.16, 0.09 * v);
      }
    }

    playMeleeSwing(meleeType) {
      if (!this.ctx || this.muted) return;
      if (meleeType === 'pile') {
        this._noise(0.18, 'bandpass', 720, 180, 0.36, 0.8);
        this._tone('sawtooth', 240, 55, 0.19, 0.25);
      } else if (meleeType === 'lance') {
        this._noise(0.22, 'bandpass', 1900, 420, 0.28, 2.0);
        this._tone('sine', 1100, 220, 0.24, 0.2);
      } else {
        this._noise(0.17, 'bandpass', 2200, 340, 0.28, 1.8);
        this._tone('sawtooth', 620, 180, 0.18, 0.18);
      }
    }

    playMeleeHit(heavy = false) {
      if (!this.ctx || this.muted) return;
      this._noise(heavy ? 0.36 : 0.24, 'lowpass', 2800, 180, heavy ? 0.56 : 0.42, 1.1);
      this._tone('sawtooth', heavy ? 190 : 280, 36, heavy ? 0.32 : 0.22, heavy ? 0.36 : 0.28);
      this._tone('square', heavy ? 1120 : 1480, 320, 0.14, 0.18);
    }

    playHit(isPlayerHit = false, isHeavy = false) {
      if (!this.ctx || this.muted) return;
      const freq = isPlayerHit ? 220 : 1320;
      this._noise(isHeavy ? 0.18 : 0.08, 'bandpass', isHeavy ? 900 : 1900, 300, isHeavy ? 0.34 : 0.18, 1.2);
      this._tone('triangle', freq, freq * 0.45, isHeavy ? 0.16 : 0.07, isPlayerHit ? 0.24 : 0.12);
    }

    playRicochet() {
      if (!this.ctx || this.muted) return;
      const base = 1700 + Math.random() * 800;
      this._tone('sine', base, base * 0.6, 0.06, 0.06);
    }

    playWarning() {
      if (!this.ctx || this.muted) return;
      this._tone('square', 1180, 1180, 0.055, 0.1);
      this._tone('square', 1520, 1520, 0.07, 0.11, 0.075);
    }

    playStagger() {
      if (!this.ctx || this.muted) return;
      this._tone('sawtooth', 420, 75, 0.28, 0.26);
      this._noise(0.24, 'highpass', 1100, 260, 0.3, 1.0);
    }

    playBigExplosion(stage = 0) {
      if (!this.ctx || this.muted) return;
      if (stage === 0) {
        // Initial core rupture
        this._tone('sine', 165, 28, 0.85, 0.55);
        this._noise(0.95, 'lowpass', 2400, 120, 0.62, 0.6);
        this._tone('sawtooth', 480, 62, 0.45, 0.26);
      } else if (stage === 1) {
        // Secondary armor detonation
        this._noise(0.6, 'lowpass', 1800, 150, 0.48, 0.8);
        this._tone('triangle', 120, 32, 0.55, 0.4);
      } else {
        // Final massive core blast
        this._tone('sine', 130, 22, 1.35, 0.68);
        this._noise(1.4, 'lowpass', 3200, 95, 0.72, 0.5);
        this._tone('sawtooth', 220, 35, 0.9, 0.32);
      }
    }
  }

  CB.audio = new SoundEngine();
})(window);
