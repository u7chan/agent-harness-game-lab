// Web Audio API レトロポップ効果音 & BGM エンジン
(function () {
  const NOTE = {
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0, B5: 987.77,
    C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98,
    C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
    Bb4: 466.16, Eb5: 622.25, Fs4: 369.99, Fs5: 739.99, Gs4: 415.30, Gs5: 830.61,
  };

  function safeGet(key) {
    try { return window.localStorage ? window.localStorage.getItem(key) : null; } catch (_) { return null; }
  }
  function safeSet(key, val) {
    try { if (window.localStorage) window.localStorage.setItem(key, val); } catch (_) {}
  }

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = safeGet('poko_muted') === '1';
      this.bgmTimer = null;
      this.bgmStep = 0;
      this.bgmMode = 'none'; // 'none' | 'main' | 'star'
      this.master = null;
    }

    ensure() {
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          this.ctx = new AC();
          this.master = this.ctx.createGain();
          this.master.gain.value = this.muted ? 0 : 0.32;
          this.master.connect(this.ctx.destination);
        }
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return this.ctx;
      } catch (_) {
        return null;
      }
    }

    unlock() {
      this.ensure();
    }

    toggleMute() {
      this.muted = !this.muted;
      safeSet('poko_muted', this.muted ? '1' : '0');
      try {
        if (this.master && this.ctx) {
          this.master.gain.setValueAtTime(this.muted ? 0 : 0.32, this.ctx.currentTime);
        }
      } catch (_) {}
      return this.muted;
    }

    tone(freq, dur, type = 'square', gain = 0.25, freqEnd = null, delay = 0) {
      if (this.muted) return;
      try {
        const ctx = this.ensure();
        if (!ctx || !this.master) return;
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t0);
        if (freqEnd !== null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
        }
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      } catch (_) {}
    }

    noise(dur, gain = 0.14, delay = 0) {
      if (this.muted) return;
      try {
        const ctx = this.ensure();
        if (!ctx || !this.master) return;
        const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const filter = ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = 1800;
        const g = ctx.createGain();
        const t0 = ctx.currentTime + delay;
        g.gain.setValueAtTime(gain, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(filter);
        filter.connect(g);
        g.connect(this.master);
        src.start(t0);
      } catch (_) {}
    }

    jump(big = false) {
      this.tone(big ? 220 : 290, 0.13, 'square', 0.2, big ? 580 : 720);
      this.tone(big ? 330 : 420, 0.11, 'triangle', 0.16, big ? 760 : 900, 0.02);
    }

    coin() {
      this.tone(NOTE.B5, 0.075, 'square', 0.2, null, 0);
      this.tone(NOTE.E6, 0.26, 'square', 0.22, null, 0.065);
    }

    bump() {
      this.tone(150, 0.09, 'triangle', 0.32, 70);
    }

    brickBreak() {
      this.noise(0.14, 0.22, 0);
      this.tone(240, 0.07, 'square', 0.2, 95, 0);
      this.tone(190, 0.09, 'square', 0.18, 70, 0.04);
    }

    spawnItem() {
      this.tone(330, 0.07, 'triangle', 0.2, 440, 0);
      this.tone(440, 0.07, 'triangle', 0.2, 660, 0.06);
      this.tone(660, 0.12, 'triangle', 0.2, 880, 0.12);
    }

    powerUp() {
      const notes = [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6, NOTE.G5, NOTE.C6];
      notes.forEach((n, i) => this.tone(n, 0.09, 'square', 0.2, null, i * 0.055));
    }

    oneUp() {
      const notes = [NOTE.E5, NOTE.G5, NOTE.E6, NOTE.C6, NOTE.D6, NOTE.G6];
      notes.forEach((n, i) => this.tone(n, 0.09, 'triangle', 0.28, null, i * 0.06));
    }

    stomp(combo = 0) {
      const boost = Math.min(combo, 5) * 45;
      this.tone(210 + boost, 0.07, 'square', 0.24, 520 + boost, 0);
      this.tone(320 + boost, 0.09, 'triangle', 0.2, 160, 0.03);
    }

    kick() {
      this.tone(190, 0.08, 'square', 0.26, 420);
      this.noise(0.06, 0.16);
    }

    hurt() {
      const notes = [NOTE.E5, NOTE.D5, NOTE.C5, NOTE.G4];
      notes.forEach((n, i) => this.tone(n, 0.09, 'sawtooth', 0.16, n * 0.85, i * 0.065));
    }

    flag() {
      const notes = [NOTE.G4, NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6];
      notes.forEach((n, i) => this.tone(n, 0.14, 'square', 0.2, null, i * 0.085));
    }

    stageClear() {
      this.stopBgm();
      const seq = [
        [NOTE.C5, 0.1], [NOTE.E5, 0.1], [NOTE.G5, 0.1],
        [NOTE.C6, 0.22], [NOTE.G5, 0.1], [NOTE.C6, 0.42],
      ];
      let t = 0;
      for (const [n, d] of seq) {
        this.tone(n, d * 0.92, 'square', 0.22, null, t);
        this.tone(n / 2, d * 0.92, 'triangle', 0.24, null, t);
        t += d + 0.02;
      }
    }

    gameOver() {
      this.stopBgm();
      const seq = [
        [NOTE.E5, 0.18], [NOTE.C5, 0.18], [NOTE.G4, 0.22],
        [NOTE.A4, 0.16], [NOTE.G4, 0.16], [NOTE.Fs4, 0.18], [NOTE.G4, 0.42],
      ];
      let t = 0;
      for (const [n, d] of seq) {
        this.tone(n, d * 0.9, 'triangle', 0.28, null, t);
        t += d + 0.02;
      }
    }

    startBgm(mode = 'main') {
      if (this.bgmMode === mode && this.bgmTimer) return;
      this.stopBgm();
      this.bgmMode = mode;
      this.bgmStep = 0;

      // 明るく軽快なオリジナルチップチューンメロディ
      const mainLead = [
        NOTE.E5, 0, NOTE.E5, NOTE.G5, NOTE.A5, 0, NOTE.G5, NOTE.E5,
        NOTE.D5, 0, NOTE.C5, NOTE.D5, NOTE.E5, 0, 0, 0,
        NOTE.F5, 0, NOTE.E5, NOTE.D5, NOTE.C5, 0, NOTE.E5, NOTE.G5,
        NOTE.A5, 0, NOTE.G5, NOTE.F5, NOTE.E5, 0, NOTE.D5, 0,
      ];
      const mainBass = [
        NOTE.C3, 0, NOTE.G3, 0, NOTE.C3, 0, NOTE.G3, 0,
        NOTE.G3, 0, NOTE.D3, 0, NOTE.C3, 0, NOTE.G3, 0,
        NOTE.F3, 0, NOTE.C3, 0, NOTE.C3, 0, NOTE.G3, 0,
        NOTE.F3, 0, NOTE.G3, 0, NOTE.C3, 0, NOTE.G3, 0,
      ];

      const starLead = [
        NOTE.C6, NOTE.G5, NOTE.E5, NOTE.C6, NOTE.D6, NOTE.A5, NOTE.F5, NOTE.D6,
        NOTE.E6, NOTE.C6, NOTE.G5, NOTE.E6, NOTE.G6, NOTE.E6, NOTE.C6, NOTE.G5,
      ];
      const starBass = [
        NOTE.C4, NOTE.G3, NOTE.C4, NOTE.G3, NOTE.D4, NOTE.A3, NOTE.D4, NOTE.A3,
        NOTE.E4, NOTE.C4, NOTE.E4, NOTE.C4, NOTE.G4, NOTE.D4, NOTE.G4, NOTE.D4,
      ];

      const tempoMs = mode === 'star' ? 112 : 168;
      this.bgmTimer = setInterval(() => {
        if (this.muted) return;
        const lead = mode === 'star' ? starLead : mainLead;
        const bass = mode === 'star' ? starBass : mainBass;
        const i = this.bgmStep % lead.length;
        const ln = lead[i];
        const bn = bass[i];
        if (ln) this.tone(ln, (tempoMs / 1000) * 0.85, 'square', mode === 'star' ? 0.1 : 0.085);
        if (bn) this.tone(bn, (tempoMs / 1000) * 1.15, 'triangle', 0.14);
        if (i % 2 === 1 && mode === 'star') this.noise(0.03, 0.05);
        else if (i % 4 === 2) this.noise(0.025, 0.03);
        this.bgmStep++;
      }, tempoMs);
    }

    stopBgm() {
      if (this.bgmTimer) {
        clearInterval(this.bgmTimer);
        this.bgmTimer = null;
      }
      this.bgmMode = 'none';
    }
  }

  window.Sound = new SoundEngine();
})();
