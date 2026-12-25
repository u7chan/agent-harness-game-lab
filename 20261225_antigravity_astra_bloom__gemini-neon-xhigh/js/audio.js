// Procedural Celestial Celesta & Glass-Marimba Web Audio Synthesizer
// Zero external audio dependencies; unlocks cleanly on first user gesture.

const PENTATONIC_HZ = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66,// D6
  1318.51,// E6
  1567.98,// G6
  1760.0, // A6
  2093.0, // C7
];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try {
      this.muted = localStorage.getItem('astra_bloom_muted') === '1';
    } catch {
      /* ignore */
    }
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem('astra_bloom_muted', this.muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (!this.muted) {
      this.unlock();
      this.playTap();
    }
    return this.muted;
  }

  _ready() {
    if (this.muted) return false;
    if (!this.ctx) this.unlock();
    return Boolean(this.ctx && this.ctx.state !== 'closed');
  }

  _bell(freq, startOffset = 0, duration = 0.24, gainPeak = 0.12, type = 'sine') {
    if (!this._ready()) return;
    const now = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const overGain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2.0, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    overGain.gain.setValueAtTime(0.0001, now);
    overGain.gain.exponentialRampToValueAtTime(gainPeak * 0.28, now + 0.01);
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.55);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + duration + 0.02);
    overtone.stop(now + duration + 0.02);
  }

  playTap() {
    this._bell(659.25, 0, 0.14, 0.07, 'sine');
  }

  playLink(stepIndex, isPrism = false) {
    const idx = Math.min(stepIndex, PENTATONIC_HZ.length - 1);
    const hz = PENTATONIC_HZ[idx];
    this._bell(hz, 0, 0.22, 0.11, 'sine');
    if (isPrism) {
      this._bell(hz * 1.25, 0.03, 0.26, 0.08, 'triangle');
      this._bell(hz * 1.5, 0.06, 0.3, 0.07, 'sine');
    }
  }

  playBacktrack(stepIndex) {
    const idx = Math.max(0, Math.min(stepIndex, PENTATONIC_HZ.length - 1));
    this._bell(PENTATONIC_HZ[idx] * 0.85, 0, 0.11, 0.06, 'triangle');
  }

  playCancel() {
    this._bell(280, 0, 0.1, 0.05, 'triangle');
    this._bell(220, 0.04, 0.12, 0.045, 'triangle');
  }

  playLoopLock() {
    // Shimmering celestial harp chord when closing a loop!
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((hz, i) => {
      this._bell(hz, i * 0.035, 0.42, 0.1, 'sine');
    });
  }

  playHarvest(count, isLoop = false) {
    const pops = Math.min(count, 9);
    for (let i = 0; i < pops; i++) {
      const hz = PENTATONIC_HZ[Math.min(i + (isLoop ? 2 : 0), PENTATONIC_HZ.length - 1)];
      this._bell(hz, i * 0.038, 0.24, 0.095, 'sine');
    }
    if (isLoop) {
      this._bell(261.63, 0, 0.55, 0.14, 'triangle');
      this._bell(1567.98, 0.12, 0.55, 0.11, 'sine');
    }
  }

  playSunburst() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    // Warm resonant sub-boom + sparkling burst
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.34);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);

    [783.99, 1046.5, 1318.51, 1567.98].forEach((hz, i) => {
      this._bell(hz, 0.02 + i * 0.03, 0.35, 0.09, 'triangle');
    });
  }

  playFrostCrack() {
    this._bell(1920, 0, 0.12, 0.06, 'triangle');
    this._bell(2480, 0.025, 0.14, 0.05, 'sine');
  }

  playBudBloom() {
    [659.25, 880, 1174.66, 1567.98].forEach((hz, i) => {
      this._bell(hz, i * 0.045, 0.36, 0.09, 'sine');
    });
  }

  playKeyAltar() {
    [523.25, 783.99, 1046.5, 1567.98].forEach((hz, i) => {
      this._bell(hz, i * 0.055, 0.45, 0.11, 'triangle');
    });
  }

  playLumiBlessing() {
    [587.33, 783.99, 987.77, 1174.66, 1567.98, 1975.53].forEach((hz, i) => {
      this._bell(hz, i * 0.04, 0.44, 0.1, 'sine');
    });
  }

  playVictory() {
    const melody = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    melody.forEach((hz, i) => {
      this._bell(hz, i * 0.075, 0.52, 0.11, 'sine');
    });
  }

  playDefeat() {
    const notes = [440, 392, 349.23, 293.66];
    notes.forEach((hz, i) => {
      this._bell(hz, i * 0.11, 0.38, 0.08, 'triangle');
    });
  }
}
