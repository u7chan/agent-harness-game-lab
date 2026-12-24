// IRON ECLIPSE — Web Audio Engine (Preloaded Studio MP3/WAV Assets + Mobile Autoplay Unlock)

const AUDIO_FILES = {
  bgm_garage: 'assets/audio/bgm_garage.mp3',
  bgm_battle: 'assets/audio/bgm_battle.mp3',
  jingle_victory: 'assets/audio/jingle_victory.mp3',
  jingle_defeat: 'assets/audio/jingle_defeat.mp3',
  se_boost_loop: 'assets/audio/se_boost_loop.wav',
  se_quick_boost: 'assets/audio/se_quick_boost.mp3',
  se_assault_boost: 'assets/audio/se_assault_boost.mp3',
  se_melee_swing: 'assets/audio/se_melee_swing.mp3',
  se_melee_hit: 'assets/audio/se_melee_hit.mp3',
  se_pile_bunker: 'assets/audio/se_pile_bunker.mp3',
  se_rifle_shot: 'assets/audio/se_rifle_shot.mp3',
  se_bazooka_shot: 'assets/audio/se_bazooka_shot.mp3',
  se_laser_shot: 'assets/audio/se_laser_shot.mp3',
  se_hit_metal: 'assets/audio/se_hit_metal.mp3',
  se_lockon: 'assets/audio/se_lockon.mp3',
  se_ap_low: 'assets/audio/se_ap_low.mp3',
  se_explosion: 'assets/audio/se_explosion.mp3',
  se_ui_cursor: 'assets/audio/se_ui_cursor.mp3',
  se_ui_confirm: 'assets/audio/se_ui_confirm.mp3',
  se_countdown_tick: 'assets/audio/se_countdown_tick.mp3',
  se_countdown_go: 'assets/audio/se_countdown_go.mp3',
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.bgmGain = null;
    this.seGain = null;
    this.rawBytes = new Map();
    this.buffers = new Map();
    this.unlocked = false;
    this.muted = false;
    this.currentBgmKey = null;
    this.currentBgmNode = null;
    this.currentBgmNodeGain = null;
    this.boostNode = null;
    this.boostGain = null;
    this.lastPlayedAt = new Map();

    try {
      this.muted = localStorage.getItem('iron_eclipse_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  getAssetList() {
    return Object.entries(AUDIO_FILES);
  }

  async preloadRaw(onItemLoaded) {
    const entries = Object.entries(AUDIO_FILES);
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await res.arrayBuffer();
          this.rawBytes.set(key, buf);
        } catch (err) {
          console.warn(`[Audio] Failed to fetch ${url}:`, err);
        } finally {
          if (onItemLoaded) onItemLoaded(key);
        }
      })
    );
  }

  ensureContext() {
    if (this.ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.88;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.44;
      this.bgmGain.connect(this.masterGain);

      this.seGain = this.ctx.createGain();
      this.seGain.gain.value = 0.85;
      this.seGain.connect(this.masterGain);
      return true;
    } catch (err) {
      console.warn('[Audio] Context creation failed:', err);
      return false;
    }
  }

  async unlock() {
    if (!this.ensureContext()) return;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore resume rejection outside gesture
      }
    }
    if (!this.unlocked) {
      this.unlocked = true;
      await this.decodeAll();
      if (this.currentBgmKey && !this.currentBgmNode) {
        const pending = this.currentBgmKey;
        this.currentBgmKey = null;
        this.playBGM(pending);
      }
    }
  }

  async decodeAll() {
    if (!this.ctx) return;
    const tasks = [];
    for (const [key, ab] of this.rawBytes.entries()) {
      if (this.buffers.has(key)) continue;
      tasks.push(
        this.ctx
          .decodeAudioData(ab.slice(0))
          .then((decoded) => {
            this.buffers.set(key, decoded);
          })
          .catch((e) => {
            console.warn(`[Audio] Decode error for ${key}:`, e);
          })
      );
    }
    await Promise.all(tasks);
  }

  setMuted(muted) {
    this.muted = !!muted;
    try {
      localStorage.setItem('iron_eclipse_muted', this.muted ? '1' : '0');
    } catch {
      // ignore
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.88, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  playBGM(key, fadeSeconds = 0.6) {
    if (this.currentBgmKey === key && this.currentBgmNode) return;
    this.currentBgmKey = key;
    if (!this.ctx || !this.unlocked) return;

    const buffer = this.buffers.get(key);
    if (!buffer) return;

    const now = this.ctx.currentTime;
    // Crossfade out old BGM
    if (this.currentBgmNode && this.currentBgmNodeGain) {
      const oldNode = this.currentBgmNode;
      const oldGain = this.currentBgmNodeGain;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(oldGain.gain.value, now);
        oldGain.gain.linearRampToValueAtTime(0.0001, now + fadeSeconds);
        oldNode.stop(now + fadeSeconds + 0.05);
      } catch {
        // ignore
      }
      this.currentBgmNode = null;
      this.currentBgmNodeGain = null;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    // Trim tiny MP3 encoder silence (~0.025s) for tighter seamless loop
    if (buffer.duration > 2.0) {
      src.loopStart = 0.024;
      src.loopEnd = Math.max(1.0, buffer.duration - 0.036);
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(1.0, now + fadeSeconds);
    src.connect(g);
    g.connect(this.bgmGain);
    src.start(now, src.loopStart || 0);

    this.currentBgmNode = src;
    this.currentBgmNodeGain = g;
  }

  stopBGM(fadeSeconds = 0.4) {
    this.currentBgmKey = null;
    if (!this.ctx || !this.currentBgmNode || !this.currentBgmNodeGain) return;
    const now = this.ctx.currentTime;
    const oldNode = this.currentBgmNode;
    const oldGain = this.currentBgmNodeGain;
    try {
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(oldGain.gain.value, now);
      oldGain.gain.linearRampToValueAtTime(0.0001, now + fadeSeconds);
      oldNode.stop(now + fadeSeconds + 0.05);
    } catch {
      // ignore
    }
    this.currentBgmNode = null;
    this.currentBgmNodeGain = null;
  }

  playJingle(type) {
    this.stopBGM(0.35);
    const key = type === 'victory' ? 'jingle_victory' : 'jingle_defeat';
    this.playSE(key, { volume: 0.72, jitter: 0 });
  }

  playSE(key, { volume = 0.8, pitch = 1.0, jitter = 0.04, minInterval = 0.035 } = {}) {
    if (!this.ctx || !this.unlocked || this.muted) return;
    const buf = this.buffers.get(key);
    if (!buf) return;

    const nowMs = performance.now();
    const prev = this.lastPlayedAt.get(key) || 0;
    if (minInterval > 0 && nowMs - prev < minInterval * 1000) return;
    this.lastPlayedAt.set(key, nowMs);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const rate = pitch * (1.0 + (Math.random() * 2 - 1) * jitter);
    src.playbackRate.value = Math.max(0.4, Math.min(2.2, rate));

    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.seGain);
    src.start(0);
  }

  startBoostLoop() {
    if (!this.ctx || !this.unlocked) return;
    if (this.boostNode) return;
    const buf = this.buffers.get('se_boost_loop');
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = 0.0;
    src.connect(g);
    g.connect(this.seGain);
    src.start(0);
    this.boostNode = src;
    this.boostGain = g;
  }

  updateBoostLoop(intensity, speedNorm) {
    if (!this.ctx || !this.unlocked) return;
    if (!this.boostNode && intensity > 0.02) {
      this.startBoostLoop();
    }
    if (!this.boostNode || !this.boostGain) return;
    const now = this.ctx.currentTime;
    const targetGain = Math.max(0, Math.min(0.28, intensity * 0.24));
    const targetPitch = 0.78 + Math.max(0, Math.min(1.4, speedNorm)) * 0.65;
    this.boostGain.gain.setTargetAtTime(targetGain, now, 0.06);
    this.boostNode.playbackRate.setTargetAtTime(targetPitch, now, 0.08);
  }

  stopBoostLoop() {
    if (!this.boostNode) return;
    try {
      this.boostNode.stop();
    } catch {
      // ignore
    }
    this.boostNode = null;
    this.boostGain = null;
  }
}
