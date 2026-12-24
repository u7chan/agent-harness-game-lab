// Procedural Web Audio API synthesizer for Bomberman SFX & arcade groove
(function () {
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.bgmTimer = null;
      this.bgmStep = 0;
      this.bgmActive = false;
      this.noiseBuffer = null;

      try {
        this.muted = localStorage.getItem('bomber_spark_muted') === '1';
      } catch (_) {
        this.muted = false;
      }
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const len = Math.floor(this.ctx.sampleRate * 0.5);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buf;
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = !!muted;
      try {
        localStorage.setItem('bomber_spark_muted', this.muted ? '1' : '0');
      } catch (_) {}
      if (this.muted) {
        this.stopBgm();
      } else {
        this.ensureContext();
      }
      return this.muted;
    }

    toggleMute() {
      return this.setMuted(!this.muted);
    }

    tone(freq, endFreq, duration, type = 'square', gainVal = 0.12, delay = 0) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
      }
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(gainVal, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    }

    noise(duration, filterFreq = 900, gainVal = 0.22, delay = 0) {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const t = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, t);
      filter.frequency.exponentialRampToValueAtTime(120, t + duration);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(gainVal, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
      src.stop(t + duration + 0.02);
    }

    placeBomb() {
      this.tone(240, 120, 0.09, 'triangle', 0.14);
    }

    kick() {
      this.tone(180, 320, 0.08, 'sine', 0.14);
    }

    explode(big = false) {
      this.noise(big ? 0.42 : 0.28, big ? 1300 : 1000, big ? 0.3 : 0.22);
      this.tone(big ? 140 : 115, 34, big ? 0.38 : 0.24, 'sawtooth', big ? 0.18 : 0.13);
    }

    pickup() {
      this.tone(523, 523, 0.07, 'triangle', 0.12, 0);
      this.tone(659, 659, 0.07, 'triangle', 0.12, 0.055);
      this.tone(880, 988, 0.13, 'triangle', 0.13, 0.11);
    }

    enemyHit() {
      this.tone(380, 160, 0.1, 'square', 0.11);
    }

    enemyKill() {
      this.tone(340, 760, 0.14, 'square', 0.11);
    }

    playerHurt() {
      this.tone(280, 85, 0.25, 'sawtooth', 0.16);
      this.noise(0.14, 700, 0.15);
    }

    portalOpen() {
      [440, 554, 659, 880].forEach((f, idx) => {
        this.tone(f, f, 0.14, 'triangle', 0.11, idx * 0.06);
      });
    }

    bossWarn() {
      this.tone(720, 540, 0.12, 'sawtooth', 0.11, 0);
      this.tone(720, 540, 0.12, 'sawtooth', 0.11, 0.14);
    }

    bossHit() {
      this.tone(200, 90, 0.16, 'square', 0.16);
      this.noise(0.12, 1200, 0.16);
    }

    stageClear() {
      [523, 659, 784, 1046].forEach((f, i) => {
        this.tone(f, f, 0.16, 'triangle', 0.13, i * 0.09);
      });
    }

    victory() {
      const notes = [523, 659, 784, 659, 784, 1046, 1318];
      notes.forEach((f, i) => {
        this.tone(f, f, i === notes.length - 1 ? 0.45 : 0.14, 'triangle', 0.14, i * 0.1);
      });
    }

    gameOver() {
      [392, 349, 311, 261].forEach((f, i) => {
        this.tone(f, f * 0.96, 0.22, 'sawtooth', 0.1, i * 0.16);
      });
    }

    startBgm(isBoss = false) {
      this.stopBgm();
      if (this.muted) return;
      this.bgmActive = true;
      this.bgmStep = 0;

      const normalBass = [130.8, 0, 130.8, 155.6, 174.6, 0, 155.6, 146.8];
      const normalLead = [523.2, 0, 622.3, 587.3, 523.2, 392.0, 466.2, 523.2];
      const bossBass = [110, 110, 146.8, 110, 130.8, 110, 164.8, 155.6];
      const bossLead = [440, 523.2, 659.3, 587.3, 440, 622.3, 587.3, 523.2];

      const intervalMs = isBoss ? 155 : 190;

      this.bgmTimer = setInterval(() => {
        if (!this.bgmActive || this.muted) return;
        const idx = this.bgmStep % 8;
        const bass = isBoss ? bossBass[idx] : normalBass[idx];
        const lead = isBoss ? bossLead[idx] : normalLead[idx];
        if (bass > 0) this.tone(bass, bass, 0.11, 'triangle', 0.042);
        if (lead > 0 && (this.bgmStep % 2 === 0 || isBoss)) {
          this.tone(lead, lead, 0.09, 'square', 0.022);
        }
        this.bgmStep++;
      }, intervalMs);
    }

    stopBgm() {
      this.bgmActive = false;
      if (this.bgmTimer) {
        clearInterval(this.bgmTimer);
        this.bgmTimer = null;
      }
    }
  }

  window.SoundEngine = new SoundEngine();
})();
