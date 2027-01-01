/* =============================================================================
   夜明けまでの魔法使い — プロシージャル音（Web Audio / 音声アセット無し）
   最初のユーザー操作で解錠する。音が鳴らない環境でもゲームは成立する。
   ========================================================================== */
(function (global) {
  'use strict';

  const Snd = {
    ac: null, master: null, musicBus: null, sfxBus: null, noiseBuf: null,
    muted: false, unlocked: false, scene: 'title',
    lastSfx: {}, nextNote: 0, step: 0, drones: [], wind: null, musicT: 0,
    droneTargets: null,

    get supported() {
      return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
    },

    init() {
      if (this.ac || !this.supported) return this.ac;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        this.ac = ac;
        this.master = ac.createGain();
        this.master.gain.value = this.muted ? 0 : 0.55;
        this.master.connect(ac.destination);
        this.musicBus = ac.createGain();
        this.musicBus.gain.value = 0.24;
        this.musicBus.connect(this.master);
        this.sfxBus = ac.createGain();
        this.sfxBus.gain.value = 0.65;
        this.sfxBus.connect(this.master);

        // ノイズバッファ（風・打撃・雷）
        const len = Math.floor(ac.sampleRate * 1.2);
        const buf = ac.createBuffer(1, len, ac.sampleRate);
        const data = buf.getChannelData(0);
        let last = 0;
        let seed = 0x1234abcd;
        for (let i = 0; i < len; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
          const white = ((seed >>> 8) & 0xffff) / 32768 - 1;
          last = last * 0.55 + white * 0.45;
          data[i] = last;
        }
        this.noiseBuf = buf;

        // 夜の drone（静かな和音）
        this.makeDrone(73.42, 'sine', 0.075);      // D2
        this.makeDrone(110.0, 'triangle', 0.045);  // A2
        this.makeDrone(146.83, 'sine', 0.028);     // D3
        this.makeWind();
        this.nextNote = ac.currentTime + 0.3;
        return ac;
      } catch (err) {
        this.ac = null;
        return null;
      }
    },

    makeDrone(freq, type, gain) {
      const ac = this.ac;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.value = gain;
      // ゆっくりした呼吸
      const lfo = ac.createOscillator();
      const lg = ac.createGain();
      lfo.frequency.value = 0.07 + Math.random() * 0.05;
      lg.gain.value = gain * 0.35;
      lfo.connect(lg); lg.connect(g.gain);
      o.connect(g); g.connect(this.musicBus);
      o.start(); lfo.start();
      this.drones.push({ o, g, base: gain });
    },

    makeWind() {
      const ac = this.ac;
      const src = ac.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filt = ac.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 420;
      filt.Q.value = 0.7;
      const g = ac.createGain();
      g.gain.value = 0.024;
      const lfo = ac.createOscillator();
      const lg = ac.createGain();
      lfo.frequency.value = 0.11;
      lg.gain.value = 160;
      lfo.connect(lg); lg.connect(filt.frequency);
      const lfo2 = ac.createOscillator();
      const lg2 = ac.createGain();
      lfo2.frequency.value = 0.17;
      lg2.gain.value = 0.011;
      lfo2.connect(lg2); lg2.connect(g.gain);
      src.connect(filt); filt.connect(g); g.connect(this.musicBus);
      src.start(); lfo.start(); lfo2.start();
      this.wind = { src, g, filt };
    },

    resume() {
      if (!this.ac) this.init();
      if (this.ac && this.ac.state === 'suspended') this.ac.resume().catch(() => {});
      this.unlocked = true;
    },

    suspend() {
      if (this.ac && this.ac.state === 'running') this.ac.suspend().catch(() => {});
    },

    setMuted(m) {
      this.muted = !!m;
      if (this.master) {
        const t = this.ac.currentTime;
        this.master.gain.cancelScheduledValues(t);
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, t, 0.05);
      }
    },

    setScene(scene) {
      if (this.scene === scene) return;
      this.scene = scene;
      if (!this.ac) return;
      const t = this.ac.currentTime;
      const targets = {
        title: { music: 0.26, wind: 0.026 },
        playing: { music: 0.23, wind: 0.022 },
        boss: { music: 0.3, wind: 0.012 },
        dawn: { music: 0.22, wind: 0.01 },
        result: { music: 0.2, wind: 0.02 },
      }[scene] || { music: 0.22, wind: 0.02 };
      this.musicBus.gain.setTargetAtTime(targets.music, t, 0.6);
      if (this.wind) this.wind.g.gain.setTargetAtTime(targets.wind, t, 0.8);
    },

    /* 毎フレーム呼ぶ。現在の scene に合わせて疎らに音を置く。 */
    tick() {
      if (!this.ac || !this.unlocked || this.ac.state !== 'running') return;
      const ac = this.ac;
      const now = ac.currentTime;
      if (this.nextNote < now) this.nextNote = now + 0.12;
      const horizon = now + 0.18;
      const scene = this.scene;
      if (scene === 'result') { this.nextNote = Math.max(this.nextNote, now + 0.25); return; }
      // 音階：D マイナー・ペンタトニック（和風にも響く）
      const scale = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 783.99];
      const bossScale = [146.83, 174.61, 196.0, 220.0, 261.63];
      let guard = 0;
      while (this.nextNote < horizon && guard++ < 6) {
        const step = this.step++;
        const beat = scene === 'boss' ? 0.27 : 0.44;
        const skip = scene === 'title' ? 0.4 : scene === 'boss' ? 0.2 : 0.3;
        if ((step * 0.731 + 0.17) % 1 > skip) {
          let freq;
          if (scene === 'boss') {
            freq = bossScale[(step * 3 + Math.floor(step / 4)) % bossScale.length] / 2;
            if (step % 4 === 0) this.pluck(freq, 0.5, 0.035, 'triangle', this.nextNote);
            else this.pluck(freq * 2, 0.22, 0.024, 'sawtooth', this.nextNote);
          } else {
            const idx = (step * 3 + Math.floor(step / 5) * 2) % scale.length;
            freq = scale[idx] * (scene === 'dawn' ? 1.5 : 1);
            const gain = scene === 'title' ? 0.027 : 0.024;
            this.pluck(freq, 0.7, gain, scene === 'dawn' ? 'sine' : 'triangle', this.nextNote);
            if (step % 7 === 0) this.pluck(freq * 2, 0.5, gain * 0.35, 'sine', this.nextNote + 0.08);
          }
        }
        this.nextNote += beat * (0.92 + ((step * 37) % 13) / 130);
      }
    },

    pluck(freq, dur, gain, type, when) {
      const ac = this.ac;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), when + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      o.connect(g); g.connect(this.musicBus);
      o.start(when); o.stop(when + dur + 0.06);
    },

    tone(freq, freq2, dur, type, gain, when, bus) {
      const ac = this.ac; if (!ac) return;
      const t0 = when == null ? ac.currentTime : when;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'triangle';
      o.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (freq2 && freq2 !== freq) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.02, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(bus || this.sfxBus);
      o.start(t0); o.stop(t0 + dur + 0.04);
    },

    noise(dur, gain, filterType, f0, f1, q, when) {
      const ac = this.ac; if (!ac) return;
      const t0 = when == null ? ac.currentTime : when;
      const src = ac.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = ac.createBiquadFilter();
      filt.type = filterType || 'bandpass';
      filt.frequency.setValueAtTime(f0 || 800, t0);
      if (f1) filt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
      filt.Q.value = q == null ? 1 : q;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filt); filt.connect(g); g.connect(this.sfxBus);
      const maxStart = Math.max(0, this.noiseBuf.duration - dur - 0.05);
      src.start(t0, Math.random() * maxStart, dur + 0.05);
    },

    sfx(name) {
      const ac = this.ac;
      if (!ac || !this.unlocked || this.muted || ac.state !== 'running') return;
      const now = ac.currentTime;
      const last = this.lastSfx[name] || -10;
      const th = { cast: 0.07, hit: 0.045, kill: 0.05, pickup: 0.035, spiritHit: 0.06, iceFreeze: 0.07, homingCast: 0.16, homingHit: 0.055, runeCast: 0.12, runeBoom: 0.12, barrier: 0.3, barrierHit: 0.12, barrierBreak: 0.22, levelAuto: 0.18, bossShoot: 0.12, heal: 0.2, ui: 0.05 }[name] || 0.02;
      if (now - last < th) return;
      this.lastSfx[name] = now;
      switch (name) {
        case 'cast':
          this.noise(0.16, 0.075, 'bandpass', 700, 1900, 0.9);
          this.tone(620, 940, 0.12, 'triangle', 0.085);
          break;
        case 'hit':
          this.tone(230, 120, 0.07, 'triangle', 0.08);
          this.noise(0.05, 0.04, 'highpass', 1200, 600, 0.8);
          break;
        case 'kill':
          this.tone(320, 150, 0.1, 'triangle', 0.075);
          this.noise(0.09, 0.045, 'bandpass', 900, 400, 0.8);
          break;
        case 'pickup': {
          const notes = [880, 987.77, 1174.66, 1318.51];
          const f = notes[Math.floor(now * 7) % notes.length];
          this.tone(f, f * 1.02, 0.1, 'sine', 0.075);
          this.tone(f * 2, f * 2, 0.06, 'sine', 0.024);
          break;
        }
        case 'spiritHit':
          this.tone(1320, 1560, 0.06, 'sine', 0.04);
          break;
        case 'iceFreeze':
          this.tone(1568, 2093, 0.1, 'triangle', 0.045);
          this.tone(2637, 2637, 0.07, 'sine', 0.028, now + 0.025);
          this.noise(0.09, 0.02, 'highpass', 3600, 5200, 1.2);
          break;
        case 'homingCast':
          this.tone(523.25, 783.99, 0.24, 'sine', 0.055);
          this.tone(1046.5, 1318.51, 0.2, 'triangle', 0.034, now + 0.04);
          this.noise(0.22, 0.02, 'bandpass', 2400, 4200, 1.5);
          break;
        case 'homingHit':
          this.tone(1320, 1760, 0.09, 'sine', 0.045);
          this.noise(0.06, 0.018, 'highpass', 3200, 5200, 1.0);
          break;
        case 'runeCast':
          this.tone(392, 587.33, 0.22, 'sine', 0.06);
          this.tone(783.99, 987.77, 0.18, 'triangle', 0.035);
          this.noise(0.18, 0.025, 'bandpass', 1800, 3600, 1.6);
          break;
        case 'runeBoom':
          this.noise(0.34, 0.10, 'lowpass', 1600, 260, 0.9);
          this.tone(156, 52, 0.38, 'sine', 0.14);
          this.tone(880, 1318.51, 0.2, 'triangle', 0.05);
          break;
        case 'barrier':
          [523.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, f * 1.01, 0.3, 'sine', 0.055, now + i * 0.035));
          this.noise(0.25, 0.025, 'bandpass', 2600, 4200, 1.4);
          break;
        case 'barrierHit':
          this.tone(1240, 880, 0.11, 'triangle', 0.075);
          this.noise(0.1, 0.045, 'highpass', 2200, 3200, 0.9);
          break;
        case 'barrierBreak':
          this.noise(0.26, 0.085, 'highpass', 1800, 3600, 1.0);
          [1046.5, 783.99, 523.25].forEach((f, i) => this.tone(f, f * 0.78, 0.16, 'triangle', 0.065, now + i * 0.045));
          break;
        case 'levelAuto':
          this.tone(1046.5, 1318.51, 0.18, 'sine', 0.055);
          this.tone(1567.98, 1567.98, 0.12, 'sine', 0.025, now + 0.07);
          break;
        case 'levelup':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, f, 0.34, 'sine', 0.11, now + i * 0.075));
          this.noise(0.4, 0.03, 'bandpass', 2400, 4200, 1.4);
          break;
        case 'choose':
          this.tone(587.33, 880, 0.15, 'triangle', 0.1);
          break;
        case 'hurt':
          this.tone(170, 72, 0.28, 'sawtooth', 0.16);
          this.noise(0.2, 0.11, 'lowpass', 700, 180, 0.8);
          break;
        case 'heal':
          [659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, f, 0.26, 'sine', 0.09, now + i * 0.06));
          break;
        case 'bolt':
          this.noise(0.16, 0.11, 'highpass', 2400, 900, 1.0);
          this.tone(1500, 420, 0.14, 'square', 0.055);
          break;
        case 'bossSpawn':
          this.tone(82, 42, 1.5, 'sawtooth', 0.2);
          this.tone(123, 61, 1.3, 'triangle', 0.12);
          this.noise(1.3, 0.09, 'lowpass', 520, 130, 1.0);
          break;
        case 'bossShoot':
          this.tone(250, 120, 0.18, 'triangle', 0.075);
          this.noise(0.14, 0.045, 'bandpass', 500, 240, 1.0);
          break;
        case 'bossDown':
          this.noise(1.6, 0.13, 'lowpass', 1900, 160, 0.8);
          this.tone(196, 49, 1.5, 'sawtooth', 0.14);
          break;
        case 'dawn':
          [293.66, 369.99, 440.0, 587.33, 739.99].forEach((f, i) => {
            this.tone(f, f, 2.0, 'sine', 0.075, now + i * 0.11, this.musicBus);
            this.tone(f * 2, f * 2, 1.2, 'sine', 0.022, now + 0.25 + i * 0.11, this.musicBus);
          });
          break;
        case 'clear':
          [587.33, 739.99, 880.0, 1174.66, 1479.98].forEach((f, i) => {
            this.tone(f, f, 0.8, 'triangle', 0.13, now + i * 0.11, this.musicBus);
          });
          break;
        case 'dead':
          [440, 349.23, 293.66, 220].forEach((f, i) => this.tone(f, f * 0.94, 0.55, 'triangle', 0.11, now + i * 0.16));
          break;
        case 'ui':
          this.tone(720, 900, 0.07, 'triangle', 0.07);
          break;
        case 'start':
          [392, 587.33, 880].forEach((f, i) => this.tone(f, f, 0.4, 'triangle', 0.09, now + i * 0.08));
          break;
        case 'pause':
          this.tone(440, 330, 0.14, 'triangle', 0.06);
          break;
        default:
          break;
      }
    },
  };

  global.Snd = Snd;
})(typeof window !== 'undefined' ? window : globalThis);
