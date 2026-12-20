// Arc Strike - Procedural Web Audio Engine (Multi-track BGM + Reverb + 22+ SFX)

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.reverb = null;
    this.noiseBuf = null;
    this.muted = false;
    this.bgmVolume = 0.52;
    this.sfxVolume = 0.78;
    this.currentTrack = null;
    this.step = 0;
    this.timer = null;
    this.nextNoteTime = 0;
    this.unlocked = false;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      this.master.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmVolume;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;

      // Soft compressor so layered battle sounds never clip
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      this.bgmGain.connect(comp);
      this.sfxGain.connect(comp);
      comp.connect(this.master);

      // Generated impulse response reverb
      this.reverb = this.createReverb(1.35, 2.8);
      const revSend = this.ctx.createGain();
      revSend.gain.value = 0.24;
      this.reverb.connect(revSend);
      revSend.connect(comp);

      // Pre-build 1s white noise buffer
      const sr = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, sr, sr);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < sr; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    if (this.currentTrack && !this.timer) {
      this.startLoop();
    }
  }

  createReverb(duration, decay) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * duration);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        out[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    const conv = this.ctx.createConvolver();
    conv.buffer = buf;
    return conv;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03);
    }
  }

  setBgmVolume(v) {
    this.bgmVolume = Math.max(0, Math.min(1, v));
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(this.bgmVolume, this.ctx.currentTime, 0.04);
    }
  }

  setSfxVolume(v) {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.04);
    }
  }

  midiToFreq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // ---------- BGM Scheduler ----------
  playBGM(track) {
    if (this.currentTrack === track && this.timer) return;
    this.currentTrack = track;
    this.stopLoop();
    if (!this.ctx || !this.unlocked) return;
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.06;
    this.startLoop();
  }

  stopBGM() {
    this.currentTrack = null;
    this.stopLoop();
  }

  stopLoop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  startLoop() {
    if (this.timer || !this.ctx || !this.currentTrack) return;
    const score = this.getScore(this.currentTrack);
    if (!score) return;
    const stepDur = 60 / score.bpm / 4; // 16th note
    this.nextNoteTime = Math.max(this.nextNoteTime, this.ctx.currentTime + 0.04);
    this.timer = setInterval(() => {
      if (!this.ctx || !this.currentTrack || this.ctx.state !== 'running') return;
      while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
        this.scheduleStep(score, this.step, this.nextNoteTime, stepDur);
        this.nextNoteTime += stepDur;
        this.step = (this.step + 1) % score.length;
      }
    }, 28);
  }

  getScore(track) {
    // MIDI note numbers. null = rest
    if (track === 'home') {
      return {
        bpm: 118,
        length: 64,
        bass: [
          48, null, null, 48, 55, null, 48, null, 45, null, null, 45, 52, null, 45, null,
          41, null, null, 41, 48, null, 41, null, 43, null, null, 43, 50, null, 43, 47,
          48, null, null, 48, 55, null, 48, null, 45, null, null, 45, 52, null, 45, null,
          41, null, 41, null, 43, null, 43, null, 48, null, 55, null, 48, null, null, null,
        ],
        chords: [
          [60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65],
        ],
        arp: [
          72, 76, 79, 83, 79, 76, 72, 79, 69, 72, 76, 79, 76, 72, 69, 76,
          65, 69, 72, 76, 72, 69, 65, 72, 67, 71, 74, 79, 74, 71, 67, 74,
          72, 76, 79, 84, 79, 76, 72, 79, 69, 72, 76, 81, 76, 72, 69, 76,
          65, 69, 72, 77, 67, 71, 74, 79, 72, 76, 79, 84, 83, 79, 76, 72,
        ],
        lead: [
          76, null, null, 79, 84, null, 83, null, 79, null, 76, null, 74, null, 72, null,
          77, null, null, 76, 72, null, 69, null, 74, null, null, 76, 79, null, null, null,
          84, null, 83, null, 79, null, 76, null, 81, null, 79, null, 76, null, 72, null,
          74, null, 77, null, 79, null, 83, null, 84, null, null, null, null, null, null, null,
        ],
        drumStyle: 'light',
      };
    }
    if (track === 'battle') {
      return {
        bpm: 144,
        length: 64,
        bass: [
          45, 45, 57, 45, 45, 45, 52, 45, 41, 41, 53, 41, 41, 41, 48, 41,
          43, 43, 55, 43, 43, 43, 50, 43, 40, 40, 52, 40, 43, 43, 47, 47,
          45, 45, 57, 45, 45, 45, 52, 45, 41, 41, 53, 41, 41, 41, 50, 48,
          38, 38, 50, 38, 40, 40, 52, 40, 45, 45, 57, 45, 52, null, 48, 47,
        ],
        chords: [
          [57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59],
        ],
        arp: [
          69, 72, 76, 81, 76, 72, 69, 76, 65, 69, 72, 77, 72, 69, 65, 72,
          67, 71, 74, 79, 74, 71, 67, 74, 64, 68, 71, 76, 71, 68, 64, 71,
          69, 72, 76, 81, 76, 72, 69, 76, 65, 69, 72, 77, 72, 69, 65, 72,
          62, 65, 69, 74, 64, 68, 71, 76, 69, 72, 76, 81, 84, 81, 76, 72,
        ],
        lead: [
          76, null, 79, 81, null, 76, 74, null, 72, null, 74, 76, null, 79, 76, null,
          74, null, 72, 71, null, 67, 71, 74, 76, null, 71, null, 72, null, 74, null,
          81, null, 84, 83, null, 81, 79, null, 77, null, 79, 81, null, 76, 72, null,
          74, null, 77, 76, 74, null, 72, 71, 69, null, null, 76, 81, null, null, null,
        ],
        drumStyle: 'drive',
      };
    }
    if (track === 'boss') {
      return {
        bpm: 158,
        length: 64,
        bass: [
          38, 38, 50, 38, 38, 50, 38, 50, 34, 34, 46, 34, 34, 46, 34, 46,
          36, 36, 48, 36, 36, 48, 36, 48, 33, 33, 45, 33, 37, 37, 49, 45,
          38, 38, 50, 38, 41, 41, 53, 41, 43, 43, 55, 43, 46, 46, 58, 46,
          45, 45, 57, 45, 44, 44, 56, 44, 45, 45, 45, 45, 49, 49, 52, 55,
        ],
        chords: [
          [50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 49, 52],
        ],
        arp: [
          74, 77, 81, 86, 81, 77, 74, 81, 70, 74, 77, 82, 77, 74, 70, 77,
          72, 76, 79, 84, 79, 76, 72, 79, 69, 73, 76, 81, 76, 73, 69, 76,
          74, 77, 81, 86, 81, 77, 74, 81, 74, 79, 82, 86, 82, 79, 74, 82,
          73, 76, 81, 85, 76, 81, 85, 88, 86, 85, 81, 77, 76, 73, 69, 73,
        ],
        lead: [
          86, null, 84, 82, 81, null, 77, null, 82, null, 81, 79, 77, null, 74, null,
          79, null, 81, 82, 84, null, 79, null, 81, null, null, 76, 73, null, null, null,
          86, null, 88, 89, null, 86, 84, null, 82, null, 81, 82, 86, null, 84, null,
          81, null, 77, 79, 81, null, 85, null, 86, null, null, null, 81, null, null, null,
        ],
        drumStyle: 'boss',
      };
    }
    if (track === 'clear') {
      return {
        bpm: 128,
        length: 32,
        bass: [48, null, 55, null, 45, null, 52, null, 41, null, 48, null, 43, null, 50, 55, 48, null, 55, null, 52, null, 59, null, 53, null, 55, null, 48, null, null, null],
        chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
        arp: [72, 76, 79, 84, 72, 76, 79, 84, 69, 72, 76, 81, 71, 74, 79, 83, 72, 76, 79, 84, 76, 79, 84, 88, 77, 81, 84, 89, 84, 79, 76, 72],
        lead: [84, null, 84, 86, 88, null, 84, null, 81, null, 79, null, 83, null, null, null, 84, null, 88, 91, 88, null, 84, null, 86, null, 83, null, 84, null, null, null],
        drumStyle: 'light',
      };
    }
    return null;
  }

  scheduleStep(score, step, t, dur) {
    // Bass
    const bNote = score.bass[step];
    if (bNote != null) {
      this.tone(this.midiToFreq(bNote), score.drumStyle === 'boss' ? 'sawtooth' : 'triangle', t, dur * 1.45, score.drumStyle === 'boss' ? 0.19 : 0.22, this.bgmGain, 520, false);
    }
    // Pad chords every 16 steps
    if (step % 16 === 0) {
      const ch = score.chords[Math.floor(step / 16) % score.chords.length];
      ch.forEach((n) => {
        this.tone(this.midiToFreq(n), 'sine', t, dur * 14, 0.055, this.bgmGain, 1400, true);
      });
    }
    // Arpeggio
    const aNote = score.arp[step];
    if (aNote != null) {
      const vol = score.drumStyle === 'light' ? 0.06 : 0.055;
      this.tone(this.midiToFreq(aNote), 'triangle', t, dur * 0.9, vol, this.bgmGain, 2600, true);
    }
    // Lead melody
    const lNote = score.lead[step];
    if (lNote != null) {
      const isBoss = score.drumStyle === 'boss';
      this.tone(this.midiToFreq(lNote), isBoss ? 'sawtooth' : 'square', t, dur * 2.1, isBoss ? 0.085 : 0.075, this.bgmGain, isBoss ? 2200 : 1900, true);
    }
    // Drums
    const ds = score.drumStyle;
    if (ds === 'light') {
      if (step % 8 === 0) this.kick(t, 0.22);
      if (step % 8 === 4) this.hat(t, 0.04);
      if (step % 16 === 12) this.snare(t, 0.09);
    } else if (ds === 'drive') {
      if (step % 4 === 0 || step % 16 === 10) this.kick(t, 0.30);
      if (step % 8 === 4) this.snare(t, 0.16);
      if (step % 2 === 1) this.hat(t, 0.055);
    } else if (ds === 'boss') {
      if (step % 4 === 0 || step % 8 === 6 || step % 16 === 14) this.kick(t, 0.36);
      if (step % 8 === 4) this.snare(t, 0.22);
      this.hat(t, step % 2 === 0 ? 0.06 : 0.045);
    }
  }

  tone(freq, type, t, dur, vol, dest, filterFreq = 4000, useRev = false) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(filterFreq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.03, dur));
    osc.connect(flt);
    flt.connect(g);
    g.connect(dest);
    if (useRev && this.reverb) g.connect(this.reverb);
    osc.start(t);
    osc.stop(t + Math.max(0.04, dur + 0.03));
  }

  kick(t, vol = 0.3) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(g);
    g.connect(this.bgmGain);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  snare(t, vol = 0.16) {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(1850, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.bgmGain);
    src.start(t);
    src.stop(t + 0.13);
  }

  hat(t, vol = 0.05) {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.setValueAtTime(6500, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.bgmGain);
    src.start(t);
    src.stop(t + 0.06);
  }

  // ---------- SFX Helpers ----------
  noiseBurst(dur = 0.18, freq = 900, type = 'bandpass', vol = 0.28) {
    if (!this.ctx || !this.noiseBuf || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(freq, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 0.28), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  sweep(f1, f2, dur, type = 'sawtooth', vol = 0.2, useRev = false) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f1, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    if (useRev && this.reverb) g.connect(this.reverb);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  // ---------- Named Game SFX ----------
  sfx(name, param = 0) {
    if (!this.unlocked) return;
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;

    switch (name) {
      case 'ui_tap':
        this.sweep(660, 880, 0.06, 'sine', 0.14);
        break;
      case 'ui_select':
        this.sweep(520, 780, 0.08, 'triangle', 0.18);
        this.tone(1040, 'sine', t + 0.04, 0.11, 0.12, this.sfxGain, 4500, true);
        break;
      case 'ui_back':
        this.sweep(480, 310, 0.07, 'triangle', 0.14);
        break;
      case 'pull_tick':
        this.sweep(240 + param * 340, 320 + param * 390, 0.04, 'sine', 0.07);
        break;
      case 'shot':
        this.sweep(180, 920, 0.14, 'sawtooth', 0.22);
        this.sweep(460, 140, 0.20, 'triangle', 0.26, true);
        this.noiseBurst(0.14, 1600, 'highpass', 0.14);
        break;
      case 'bounce_wall':
        this.sweep(290, 175, 0.055, 'triangle', 0.14);
        break;
      case 'hit_normal': {
        const pitch = Math.min(22, param) * 26;
        this.sweep(220 + pitch * 0.4, 95, 0.08, 'square', 0.15);
        this.noiseBurst(0.06, 1200 + pitch * 40, 'bandpass', 0.16);
        break;
      }
      case 'hit_effective': {
        const pitch = Math.min(22, param) * 28;
        this.sweep(340 + pitch * 0.5, 130, 0.09, 'sawtooth', 0.18);
        this.tone(880 + pitch * 1.4, 'sine', t, 0.12, 0.11, this.sfxGain, 5000, true);
        this.noiseBurst(0.07, 1900, 'highpass', 0.16);
        break;
      }
      case 'hit_weak': {
        const pitch = Math.min(18, param) * 30;
        this.sweep(520 + pitch, 1480 + pitch, 0.09, 'sawtooth', 0.18, true);
        this.tone(1320 + pitch, 'triangle', t + 0.02, 0.19, 0.18, this.sfxGain, 6000, true);
        this.tone(1760 + pitch, 'sine', t + 0.04, 0.22, 0.14, this.sfxGain, 6000, true);
        this.noiseBurst(0.1, 2800, 'highpass', 0.20);
        break;
      }
      case 'hit_resist':
        this.sweep(150, 72, 0.08, 'triangle', 0.14);
        break;
      case 'enemy_die':
        this.sweep(260, 48, 0.28, 'sawtooth', 0.24);
        this.noiseBurst(0.32, 850, 'lowpass', 0.34);
        this.tone(1040, 'triangle', t, 0.12, 0.09, this.sfxGain, 4500, true);
        break;
      case 'boss_warning':
        for (let i = 0; i < 2; i++) {
          const st = t + i * 0.36;
          const osc = this.ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, st);
          osc.frequency.linearRampToValueAtTime(140, st + 0.28);
          const flt = this.ctx.createBiquadFilter();
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(980, st);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.001, st);
          g.gain.linearRampToValueAtTime(0.26, st + 0.03);
          g.gain.exponentialRampToValueAtTime(0.001, st + 0.32);
          osc.connect(flt); flt.connect(g); g.connect(this.sfxGain); g.connect(this.reverb);
          osc.start(st); osc.stop(st + 0.34);
        }
        this.sweep(95, 36, 0.55, 'sine', 0.36);
        break;
      case 'friendship':
        this.tone(784, 'triangle', t, 0.1, 0.16, this.sfxGain, 4000, true);
        this.tone(1174, 'sine', t + 0.045, 0.16, 0.16, this.sfxGain, 5000, true);
        this.tone(1568, 'sine', t + 0.09, 0.22, 0.14, this.sfxGain, 6000, true);
        break;
      case 'laser':
        this.sweep(980, 260, 0.24, 'sawtooth', 0.16, true);
        this.noiseBurst(0.22, 2400, 'bandpass', 0.16);
        break;
      case 'explosion':
        this.sweep(150, 34, 0.38, 'sawtooth', 0.30);
        this.noiseBurst(0.42, 680, 'lowpass', 0.38);
        break;
      case 'homing':
        this.sweep(620, 1280, 0.09, 'sine', 0.09);
        break;
      case 'warp':
        this.sweep(300, 1400, 0.16, 'sine', 0.2, true);
        this.sweep(900, 280, 0.16, 'triangle', 0.14, true);
        break;
      case 'mine_boom':
        this.sweep(180, 42, 0.34, 'square', 0.28);
        this.noiseBurst(0.32, 920, 'bandpass', 0.32);
        break;
      case 'dw_zap':
        this.sweep(480, 110, 0.14, 'sawtooth', 0.24);
        this.noiseBurst(0.14, 2200, 'highpass', 0.22);
        break;
      case 'heal':
        [523, 659, 784, 1046].forEach((f, i) => {
          this.tone(f, 'sine', t + i * 0.055, 0.28, 0.13, this.sfxGain, 4500, true);
        });
        break;
      case 'buff':
        this.sweep(420, 1120, 0.22, 'triangle', 0.16, true);
        this.tone(1320, 'sine', t + 0.1, 0.24, 0.14, this.sfxGain, 5000, true);
        break;
      case 'ss_ready':
        [587, 880, 1174].forEach((f, i) => {
          this.tone(f, 'triangle', t + i * 0.06, 0.28, 0.12, this.sfxGain, 5000, true);
        });
        break;
      case 'ss_cutin':
        this.sweep(120, 60, 0.45, 'sawtooth', 0.24);
        this.sweep(440, 1760, 0.26, 'sawtooth', 0.16, true);
        [293.6, 440, 587.3, 880, 1174.6].forEach((f, i) => {
          this.tone(f, 'triangle', t + 0.03 + i * 0.025, 0.55, 0.11, this.sfxGain, 4800, true);
        });
        this.noiseBurst(0.28, 2200, 'highpass', 0.2);
        break;
      case 'boss_ko':
        this.sweep(190, 28, 0.95, 'sawtooth', 0.34, true);
        this.noiseBurst(0.85, 760, 'lowpass', 0.42);
        setTimeout(() => this.noiseBurst(0.55, 1100, 'bandpass', 0.32), 200);
        setTimeout(() => this.noiseBurst(0.6, 650, 'lowpass', 0.34), 420);
        break;
      case 'clear_fanfare': {
        const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
        const times = [0, 0.11, 0.22, 0.35, 0.52, 0.64, 0.78];
        notes.forEach((f, i) => {
          this.tone(f, 'triangle', t + times[i], i === notes.length - 1 ? 0.95 : 0.26, 0.18, this.sfxGain, 4500, true);
          this.tone(f * 0.5, 'sine', t + times[i], i === notes.length - 1 ? 0.95 : 0.26, 0.10, this.sfxGain, 2400, true);
        });
        break;
      }
      case 'chest_open':
        [659, 784, 988, 1318, 1568, 2093].forEach((f, i) => {
          this.tone(f, 'sine', t + i * 0.055, 0.35, 0.14, this.sfxGain, 6500, true);
        });
        break;
      case 'levelup':
        [523, 659, 784, 1046, 1318].forEach((f, i) => {
          this.tone(f, 'triangle', t + i * 0.07, 0.32, 0.15, this.sfxGain, 5000, true);
        });
        break;
      case 'gameover':
        [392, 349, 311, 261].forEach((f, i) => {
          this.tone(f, 'sawtooth', t + i * 0.24, 0.45, 0.12, this.sfxGain, 1100, true);
        });
        break;
      case 'enemy_attack':
        this.sweep(340, 120, 0.18, 'sawtooth', 0.20);
        this.noiseBurst(0.16, 1100, 'lowpass', 0.22);
        break;
      case 'wave_scroll':
        this.sweep(220, 880, 0.52, 'triangle', 0.14, true);
        this.noiseBurst(0.45, 1600, 'bandpass', 0.13);
        break;
      case 'enemy_pop':
        this.sweep(190, 340, 0.08, 'sine', 0.09);
        break;
    }
  }
}

export const audio = new SoundEngine();
