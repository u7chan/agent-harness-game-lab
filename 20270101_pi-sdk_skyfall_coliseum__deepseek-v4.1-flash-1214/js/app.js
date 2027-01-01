/* SKYFALL COLISEUM — app glue: UI, input, audio, FX, match lifecycle, QR. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const GAME = window.GAME;
  const ART = window.ART;
  const CFG = window.NET_CFG;
  const NET = window.NET;
  const KNIGHT_COLORS = ART.KNIGHT_COLORS;
  const TAU = Math.PI * 2;
  const nowMs = () => performance.now();

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }
  function palOf(color) { return KNIGHT_COLORS[color] || KNIGHT_COLORS[0]; }
  const DASH_RING_COLORS = [null, '#9ce9ff', '#b79aff', '#c86bff', '#ff6a5c', '#ff4d55'];
  function isTypingTarget(t) {
    if (!t || !t.tagName) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }
  function sanitizeName(raw) {
    const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 10);
    return s || '蒼騎';
  }
  function formatClock(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return (m > 0 ? m + ':' : '') + String(s).padStart(2, '0');
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // =========================================================================
  // APP state
  // =========================================================================
  const APP = {
    phase: 'title',              // 'title' | 'lobby' | 'playing'
    name: '蒼騎',
    color: 1,
    roomCode: '',
    roster: [],
    localId: 'local',
    difficulty: 'normal',
    G: null,                     // authoritative host/solo game
    view: null,                  // latest guest snapshot
    viewSnapAt: 0,
    hitstopT: 0,
    upgradeOpen: false,
    upgradeReadyAt: 0,
    soloOutOpen: false,
    soloOutWatch: false,
    cinematic: null,
    finaleSeen: false,
    slowFlag: false,
    localSlashPending: false,
    hostPaused: false,
    localPaused: false,
    guestPausedRemote: false,
    resumeRequested: false,
    hostLost: false,
    resultShown: false,
    resultPending: null,
    phaseMix: 0,
    nightMix: 0,
    titleStart: 0,
    lastCountdown: 30,
    fx: null,
    bannerUntil: 0,
    bannerPrio: 0,
    guestInputTimers: new Map(),
    joinBusy: false,
  };
  window.APP = APP;

  const VIEW = {
    canvas: null, ctx: null, Bw: 0, Bh: 0, K: 2, dpr: 1, rect: null,
  };
  const ATTRACT = { view: null };
  const SMOOTH = { map: new Map(), lastNow: 0 };
  function clearSmooth() { SMOOTH.map.clear(); SMOOTH.lastNow = 0; }
  function smoothXY(key, tx, ty, dt, snap) {
    let s = SMOOTH.map.get(key);
    if (!s || snap) { s = { x: tx, y: ty }; SMOOTH.map.set(key, s); return s; }
    if (dt > 0) {
      const k = 1 - Math.exp(-15 * dt);
      s.x += (tx - s.x) * k;
      s.y += (ty - s.y) * k;
      if (Math.hypot(tx - s.x, ty - s.y) > 30) { s.x = tx; s.y = ty; }
    }
    return s;
  }
  const PRED = {
    active: false, x: 0, y: 0, atkAnim: 0, atkDir: 0, atkCd: 0, atkSeq: 0,
    dashT: 0, dashCd: 0, dashDirX: 0, dashDirY: 0,
    lastAtkSeq: 0, lastDashSeq: 0, lastLocalSlash: 0, lastLocalDash: 0,
  };

  function isHostAuthority() { return NET.mode === 'host' || NET.mode === 'solo'; }
  function isGuest() { return NET.mode === 'guest'; }
  function isPaused() {
    if (isHostAuthority()) return !!APP.hostPaused;
    return !!(APP.localPaused || APP.guestPausedRemote || APP.hostLost);
  }
  function currentView() {
    if (APP.phase !== 'playing') return null;
    return isHostAuthority() ? APP.G : APP.view;
  }

  // =========================================================================
  // AUDIO (WebAudio SFX + HTMLAudio BGM / announcer)
  // =========================================================================
  const AUDIO = {
    ctx: null, master: null, comp: null, unlocked: false, muted: false,
    bgmMode: 'battle', slow: false, bgmPlaying: false, bgmTimer: 0, bgmStep: 0,
    voices: {}, last: {},
    init() {
      try { this.muted = localStorage.getItem('skyfall-muted') === '1'; } catch (e) { this.muted = false; }
    },
    _bgmStart() {
      if (this.bgmPlaying || !this.ctx || this.muted) return;
      this.bgmPlaying = true;
      clearInterval(this.bgmTimer);
      this.bgmTimer = setInterval(() => this._bgmTick(), this.slow ? 175 : 135);
    },
    _bgmStop(reset) {
      if (this.bgmTimer) clearInterval(this.bgmTimer);
      this.bgmTimer = 0; this.bgmPlaying = false;
      if (reset) this.bgmStep = 0;
    },
    _bgmTick() {
      if (!this.ctx || this.muted || !this.bgmPlaying) return;
      const fin = this.bgmMode === 'finale';
      const cfg = fin
        ? { bass: [43, 43, 46, 46, 48, 48, 50, 50], lead: [74, 77, 81, 77, 74, 72, 69, 72, 74, 76, 79, 84, 81, 79, 76, 74], wave: 'sawtooth' }
        : { bass: [45, 45, 48, 48, 43, 43, 50, 50], lead: [69, 72, 76, 72, 69, 67, 64, 67, 69, 72, 76, 79, 76, 72, 69, 67], wave: 'square' };
      const f = (m) => 440 * Math.pow(2, (m - 69) / 12);
      const i = this.bgmStep++;
      if (i % 2 === 0) this._tone(f(cfg.bass[(i >> 1) % cfg.bass.length]), 0.28, 'triangle', 0.026);
      this._tone(f(cfg.lead[i % cfg.lead.length]), 0.14, cfg.wave, 0.008);
      if (i % 4 === 0) this._noise(0.045, 0.012, 5200, 'highpass');
      else if (i % 4 === 2) this._noise(0.025, 0.007, 7000, 'highpass');
    },
    ensureBgm() {},
    unlock() {
      if (!this.unlocked) {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            this.ctx = new AC();
            this.master = this.ctx.createGain();
            this.master.gain.value = 0.56;
            // Gentle limiter/compressor keeps busy fights from clipping or sounding messy.
            try {
              if (this.ctx.createDynamicsCompressor) {
                const comp = this.ctx.createDynamicsCompressor();
                comp.threshold.value = -16;
                comp.knee.value = 16;
                comp.ratio.value = 6;
                comp.attack.value = 0.004;
                comp.release.value = 0.16;
                this.master.connect(comp);
                comp.connect(this.ctx.destination);
                this.comp = comp;
              } else {
                this.master.connect(this.ctx.destination);
              }
            } catch (e) { this.master.connect(this.ctx.destination); }
            if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
          }
        } catch (e) { this.ctx = null; }
        this.unlocked = true;
      } else if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    },
    _playActive() {
      if (!this.unlocked || this.muted) return;
      if (APP.phase !== 'playing' || isPaused()) return;
      this._bgmStart();
    },
    startBgm() { this._playActive(); },
    setBgmMode(mode) {
      const m = mode === 'finale' ? 'finale' : 'battle';
      if (this.bgmMode === m) return;
      this.bgmMode = m; this.bgmStep = 0;
      if (this.bgmPlaying) { this._bgmStop(false); this._bgmStart(); }
    },
    resetBgmMode() { this.bgmMode = 'battle'; this.bgmStep = 0; },
    setSlowmo(on) {
      on = !!on;
      if (this.slow === on) return;
      this.slow = on;
      if (this.bgmPlaying) { this._bgmStop(false); this._bgmStart(); }
    },
    pauseBgm() { this._bgmStop(false); },
    stopBgm() { this._bgmStop(true); this.slow = false; },
    resumeBgm() {
      if (!this.unlocked || this.muted) return;
      if (APP.phase !== 'playing' || isPaused()) return;
      this._playActive();
    },
    setMuted(m) {
      this.muted = !!m;
      try { localStorage.setItem('skyfall-muted', this.muted ? '1' : '0'); } catch (e) {}
      if (this.muted) this.pauseBgm();
      else if (APP.phase === 'playing' && !isPaused()) this.startBgm();
      updateMuteUI();
    },
    toggleMute() { this.unlock(); this.setMuted(!this.muted); if (!this.muted) this.sfx('click'); },
    voice(name) {
      if (!this.unlocked || this.muted || !this.ctx) return;
      if (name === 'shatter') {
        this._tone(180, 0.25, 'sawtooth', 0.07, 70);
        this._tone(520, 0.2, 'triangle', 0.05, 240, 0.05);
      } else if (name === 'respawn') {
        [523, 659, 784].forEach((f, i) => this._tone(f, 0.16, 'triangle', 0.05, null, i * 0.09));
      } else if (name === 'win') {
        [523, 659, 784, 1047].forEach((f, i) => this._tone(f, 0.25, 'square', 0.04, null, i * 0.12));
      }
    },
    _tone(freq, dur, type, vol, slideTo, delay) {
      const ctx = this.ctx;
      if (!ctx) return;
      const t0 = ctx.currentTime + (delay || 0);
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.03, dur));
      o.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + dur + 0.04);
    },
    _noise(dur, vol, cutoff, ftype, delay) {
      const ctx = this.ctx;
      if (!ctx) return;
      const t0 = ctx.currentTime + (delay || 0);
      const len = Math.max(1, Math.ceil(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len * 0.6);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = ftype || 'lowpass';
      f.frequency.value = cutoff || 1200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.0002, vol), t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0); src.stop(t0 + dur + 0.02);
    },
    sfx(kind, opts) {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = nowMs();
      const gap = {
        hit: 46, hitKnight: 60, hitDealt: 48, hitObj: 45, hurt: 120, tackle: 70, dashImpact: 70,
        orb: 30, slash: 52, dash: 120, tick: 120, block: 65, spawn: 120, wound: 140,
        kill: 45, mattack: 130, hang: 90, hangBreak: 90, climb: 90, recover: 90, bash: 90,
        justDodge: 140, upgrade: 120, rimWarn: 300, rimCollapse: 180, levelup: 160,
      }[kind] || 28;
      if (this.last[kind] && now - this.last[kind] < gap) return;
      this.last[kind] = now;
      const far = opts && opts.far ? 0.34 : 1;
      const T = (f, d, ty, v, s, dl) => this._tone(f, d, ty, v * far, s, dl);
      const N = (d, v, c, ft, dl) => this._noise(d, v * far, c, ft, dl);
      const pow = clamp((opts && opts.pow) || 100, 60, 400);
      switch (kind) {
        case 'click': T(660, 0.055, 'square', 0.05, 920); break;
        case 'tick': T(880, 0.08, 'square', 0.07, 880); break;
        case 'slash': {
          // clean sword swing: short airy whoosh + light steel sheen
          N(0.075, 0.15, 2500, 'bandpass');
          T(920, 0.07, 'triangle', 0.032, 420);
          T(1840, 0.055, 'sine', 0.022, 2520, 0.008);
          break;
        }
        case 'dash': {
          // tackle burst whoosh
          N(0.14, 0.15, 850, 'lowpass');
          T(200, 0.14, 'sawtooth', 0.045, 360);
          T(560, 0.085, 'triangle', 0.025, 820, 0.012);
          break;
        }
        case 'tackle': {
          // dedicated tackle impact (one clean meaty hit, no layered noise stack)
          N(0.12, 0.15, 620, 'lowpass');
          T(96, 0.15, 'sine', 0.075, 44);
          T(150, 0.1, 'square', 0.04, 64, 0.012);
          if (pow > 220) T(760, 0.075, 'square', 0.025, 340, 0.02);
          break;
        }
        case 'hitDealt': {
          // clean slash connect when our attack lands
          N(0.06, 0.12, 1500, 'bandpass');
          T(225, 0.065, 'square', 0.05, 105);
          T(760, 0.055, 'triangle', 0.028, 420, 0.012);
          if (pow > 210) T(112, 0.11, 'sine', 0.05, 56, 0.015);
          break;
        }
        case 'hitObj': {
          N(0.045, 0.085, 1000, 'lowpass');
          T(300, 0.05, 'triangle', 0.032, 160);
          break;
        }
        case 'hurt': {
          // distinct "I got hit" low thump + short warning blip
          N(0.09, 0.12, 520, 'lowpass');
          T(140, 0.13, 'sine', 0.08, 58);
          T(520, 0.065, 'square', 0.03, 280, 0.028);
          break;
        }
        case 'justDodge': {
          T(1320, 0.08, 'triangle', 0.045, 1980);
          T(1980, 0.12, 'sine', 0.035, 2640, 0.035);
          N(0.1, 0.055, 3000, 'highpass', 0.01);
          break;
        }
        case 'upgrade': {
          [659, 880, 1319].forEach((f, i) => T(f, 0.12, 'triangle', 0.04, null, i * 0.055));
          break;
        }
        case 'rimWarn': {
          N(0.35, 0.07, 260, 'lowpass');
          T(82, 0.45, 'sawtooth', 0.035, 55);
          break;
        }
        case 'rimCollapse': {
          N(0.55, 0.18, 430, 'lowpass');
          T(68, 0.5, 'sawtooth', 0.11, 32);
          T(110, 0.28, 'square', 0.04, 48, 0.04);
          break;
        }
        // legacy names kept as clean single-impact aliases
        case 'hit': case 'hitKnight': {
          N(0.06, 0.1, 1300, 'bandpass'); T(220, 0.065, 'square', 0.045, 100);
          break;
        }
        case 'dashImpact': {
          N(0.11, 0.13, 620, 'lowpass'); T(98, 0.14, 'sine', 0.065, 46);
          break;
        }
        case 'block': T(1240, 0.09, 'square', 0.045, 1620); T(1620, 0.06, 'triangle', 0.035, 1500, 0.03); break;
        case 'kill': T(520, 0.08, 'square', 0.05, 860); T(860, 0.12, 'square', 0.04, 1240, 0.06); N(0.07, 0.055, 1900, 'bandpass'); break;
        case 'orb': T(760 + ((opts && opts.val) || 4) * 40, 0.07, 'triangle', 0.04, 1280); break;
        case 'hang': N(0.12, 0.12, 1800, 'bandpass'); T(260, 0.18, 'square', 0.055, 180); T(520, 0.25, 'triangle', 0.045, 700, 0.06); break;
        case 'hangBreak': N(0.2, 0.18, 900, 'lowpass'); T(200, 0.28, 'sawtooth', 0.07, 70); break;
        case 'climb': T(420, 0.12, 'triangle', 0.04, 620); N(0.08, 0.05, 1500, 'bandpass', 0.05); break;
        case 'recover': T(660, 0.14, 'triangle', 0.05, 880); T(990, 0.22, 'triangle', 0.045, 1320, 0.08); break;
        case 'levelup': [523, 659, 784, 1047].forEach((f, i) => T(f, 0.13, 'square', 0.055, null, i * 0.075)); break;
        case 'shatter':
          N(0.75, 0.28, 430, 'lowpass'); N(0.35, 0.14, 2800, 'highpass');
          T(95, 0.65, 'sawtooth', 0.13, 38); T(880, 0.3, 'square', 0.045, 220, 0.05);
          T(1320, 0.35, 'triangle', 0.05, 330, 0.12); break;
        case 'blast': T(78, 0.34, 'sine', 0.15, 34); N(0.2, 0.11, 380, 'lowpass'); break;
        case 'fall': T(720, 0.48, 'triangle', 0.075, 150); N(0.25, 0.05, 900, 'lowpass', 0.05); break;
        case 'bash': {
          N(0.3, 0.14, 1300, 'bandpass');
          N(0.14, 0.095, 3400, 'highpass', 0.03);
          T(980, 0.3, 'triangle', 0.05, 130, 0.02);
          T(620, 0.16, 'square', 0.03, 110, 0.03);
          T(1480, 0.12, 'triangle', 0.03, 2240, 0.06);
          break;
        }
        case 'circle': T(660, 0.38, 'triangle', 0.05, 1320); T(990, 0.3, 'sine', 0.035, 1480, 0.05); break;
        case 'land': N(0.18, 0.18, 520, 'lowpass'); T(105, 0.18, 'sine', 0.12, 48); break;
        case 'shieldOn': T(880, 0.24, 'triangle', 0.055, 1760); T(1320, 0.3, 'sine', 0.04, 1760, 0.04); break;
        case 'spawn': T(180, 0.09, 'triangle', 0.03, 380); break;
        case 'wound': T(300, 0.085, 'square', 0.03, 430); break;
        case 'thrust': N(0.1, 0.08, 1700, 'bandpass'); T(240, 0.08, 'sawtooth', 0.035, 120); break;
        case 'mattack': T(170, 0.07, 'square', 0.04, 90); break;
        case 'mfall': T(520, 0.24, 'triangle', 0.035, 140); break;
        case 'win': [523, 659, 784, 1047, 1319].forEach((f, i) => T(f, 0.2, 'square', 0.06, null, i * 0.11)); N(0.35, 0.07, 3200, 'highpass', 0.3); break;
        default: break;
      }
    },
  };

  function updateMuteUI() {
    const t = $('title-mute');
    if (t) {
      t.textContent = AUDIO.muted ? '×' : '♪';
      t.classList.toggle('is-off', AUDIO.muted);
      t.setAttribute('aria-label', AUDIO.muted ? 'サウンドをオンにする' : 'サウンドをオフにする');
    }
    const p = $('btn-pause-mute');
    if (p) p.textContent = 'サウンド: ' + (AUDIO.muted ? 'OFF' : 'ON');
  }

  // =========================================================================
  // resize / canvas / FX helpers
  // =========================================================================
  function resize() {
    const canvas = VIEW.canvas;
    const dpr = window.devicePixelRatio || 1;
    const devW = Math.max(1, Math.round(window.innerWidth * dpr));
    const devH = Math.max(1, Math.round(window.innerHeight * dpr));
    let K = Math.max(2, Math.round(devH / 440));
    let Bw = Math.max(120, Math.floor(devW / K));
    let Bh = Math.max(160, Math.floor(devH / K));
    // keep very short/landscape buffers readable
    if (Bh < 220) K = Math.max(2, Math.round(devH / 280));
    Bw = Math.max(120, Math.floor(devW / K));
    Bh = Math.max(160, Math.floor(devH / K));
    canvas.width = Bw; canvas.height = Bh;
    canvas.style.width = (Bw * K / dpr) + 'px';
    canvas.style.height = (Bh * K / dpr) + 'px';
    VIEW.Bw = Bw; VIEW.Bh = Bh; VIEW.K = K; VIEW.dpr = dpr;
    VIEW.ctx = canvas.getContext('2d');
    if (VIEW.ctx) VIEW.ctx.imageSmoothingEnabled = false;
    ART.buildStage(Bw, Bh);
    VIEW.rect = canvas.getBoundingClientRect();
    if (APP.fx) { ['parts','shards','rings','sparks','smoke','trails','ghosts','pillars'].forEach((k) => { if (APP.fx[k]) APP.fx[k].length = 0; }); APP.fx.shake = 0; }
    if (RESULT_FX.active) resizeResultFx();
    clearNametags();
  }

  function toBuf(wx, wy) {
    const V = ART.getStage().V;
    if (!V) return { x: 0, y: 0 };
    return { x: V.cx + wx * V.sc, y: V.cy + wy * V.sc };
  }
  function spawnBurstBuf(x, y, colors, count, spMin, spMax, opts) {
    opts = opts || {};
    const fx = APP.fx; if (!fx) return;
    if (!fx.parts) fx.parts = [];
    for (let i = 0; i < count; i++) {
      const a = opts.dir != null ? opts.dir + (Math.random() - 0.5) * (opts.spread || 1.2) : Math.random() * TAU;
      const sp = spMin + Math.random() * (spMax - spMin);
      const life = (opts.life || 0.42) * (0.65 + Math.random() * 0.65);
      fx.parts.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + (opts.up || 0),
        life: life, max: life, color: colors[Math.floor(Math.random() * colors.length)],
        size: Math.random() < (opts.bigChance != null ? opts.bigChance : 0.25) ? 2 : 1,
        grav: opts.grav != null ? opts.grav : 110, big: Math.random() < 0.14,
      });
    }
    if (fx.parts.length > 460) fx.parts.splice(0, fx.parts.length - 460);
  }
  function spawnBurstWorld(wx, wy, colors, count, spMin, spMax, opts) {
    const b = toBuf(wx, wy);
    spawnBurstBuf(b.x, b.y - 4, colors, count, spMin, spMax, opts);
  }
  function spawnRing(wx, wy, r0, r1, color, life, squash) {
    const fx = APP.fx; if (!fx) return;
    const V = ART.getStage().V; const b = toBuf(wx, wy);
    if (!fx.rings) fx.rings = [];
    fx.rings.push({ x: b.x, y: b.y, r0: r0 * (V ? V.sc : 1), r1: r1 * (V ? V.sc : 1), color: color, life: life, max: life, squash: squash == null ? 1 : squash });
    if (fx.rings.length > 24) fx.rings.shift();
  }
  function fadeRingsR0(ring, r0) { ring.r0 = r0; }

  // Crisp white/yellow impact sparks.
  function spawnSparksWorld(wx, wy, opts) {
    opts = opts || {};
    const fx = APP.fx; if (!fx) return;
    if (!fx.sparks) fx.sparks = [];
    const b = toBuf(wx, wy);
    const colors = opts.colors || ['#ffffff', '#ffe27a', '#fff4bd', '#ffd35c'];
    const count = Math.max(3, Math.round(opts.count || 10));
    const pow = clamp(opts.pow || 100, 50, 420);
    const bias = opts.dir != null ? opts.dir : null;
    for (let i = 0; i < count; i++) {
      const a = bias != null
        ? bias + (Math.random() * 2 - 1) * (opts.spread != null ? opts.spread : 1.05)
        : Math.random() * TAU;
      const sp = (48 + Math.random() * 78) * (0.72 + pow / 320) * (opts.speed || 1);
      const life = (0.16 + Math.random() * 0.13 + (opts.life || 0)) * (1 + pow / 900);
      fx.sparks.push({
        x: b.x + (Math.random() - 0.5) * 4, y: b.y - 4 + (Math.random() - 0.5) * 5,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 10,
        life: life, max: life, color: colors[i % colors.length],
        len: 1 + Math.floor(Math.random() * (pow > 200 ? 4 : 3)), size: Math.random() < 0.28 ? 2 : 1,
        grav: 120 + Math.random() * 100,
      });
    }
    if (fx.sparks.length > 200) fx.sparks.splice(0, fx.sparks.length - 200);
  }

  // Soft pixel smoke puffs for launches / dodges / collapsing rim.
  function spawnSmokeWorld(wx, wy, count, opts) {
    opts = opts || {};
    const fx = APP.fx; if (!fx) return;
    if (!fx.smoke) fx.smoke = [];
    const b = toBuf(wx, wy);
    const pow = clamp(opts.pow || 100, 50, 420);
    const scale = clamp(pow / 170, 0.7, 1.85);
    const colors = opts.colors || ['#dce8ff', '#c4d6ee', '#e9effa', '#f2ede2'];
    for (let i = 0; i < count; i++) {
      const a = opts.dir != null
        ? opts.dir + (Math.random() * 2 - 1) * (opts.spread != null ? opts.spread : 0.9)
        : Math.random() * TAU;
      const sp = (18 + Math.random() * 42) * scale;
      const life = (0.34 + Math.random() * 0.26 + (opts.life || 0));
      fx.smoke.push({
        x: b.x + (Math.random() - 0.5) * 8 * scale, y: b.y - 5 + (Math.random() - 0.5) * 8 * scale,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 8 - Math.random() * 12,
        life: life, max: life,
        r0: (1.8 + Math.random() * 1.8) * scale, r1: (4.2 + Math.random() * 3.6) * scale,
        color: colors[i % colors.length], alpha: opts.alpha != null ? opts.alpha : 0.55,
      });
    }
    if (fx.smoke.length > 110) fx.smoke.splice(0, fx.smoke.length - 110);
  }

  // Persistent translucent knight afterimage (knockback / just dodge).
  function spawnGhostWorld(wx, wy, opts) {
    opts = opts || {};
    const fx = APP.fx; if (!fx) return;
    if (!fx.ghosts) fx.ghosts = [];
    const life = opts.life || 0.34;
    fx.ghosts.push({
      wx: wx, wy: wy, color: opts.color || 0, face: opts.face || 0,
      level: opts.level || 1, kind: opts.kind || 'launch',
      life: life, max: life, alpha: opts.alpha != null ? opts.alpha : 0.5,
    });
    if (fx.ghosts.length > 40) fx.ghosts.splice(0, fx.ghosts.length - 40);
  }

  // Lingering white → light-blue slash ribbon (world coordinates).
  function spawnTrailWorld(wx, wy, dir, seq, level, counter, color) {
    const fx = APP.fx; if (!fx) return;
    if (!fx.trails) fx.trails = [];
    const life = 0.24 + (counter ? 0.05 : 0);
    fx.trails.push({
      wx: wx, wy: wy, dir: dir || 0, sign: ((seq || 0) & 1) ? 1 : -1,
      level: clamp(level || 1, 1, 5), life: life, max: life,
      counter: !!counter, color: color || 0,
    });
    if (fx.trails.length > 28) fx.trails.shift();
  }

  // Colored light pillar (level-up gold beam / falling knight's color pillar).
  function spawnPillarWorld(wx, wy, color, opts) {
    opts = opts || {};
    const fx = APP.fx; if (!fx) return;
    if (!fx.pillars) fx.pillars = [];
    const life = opts.life || 0.8;
    fx.pillars.push({
      wx: wx, wy: wy, color: color || '#ffe27a', color2: opts.color2 || '#ffffff',
      style: opts.style || 'level', life: life, max: life,
      height: opts.height || 58, width: opts.width || 10,
    });
    if (fx.pillars.length > 16) fx.pillars.shift();
  }

  function spawnDebrisWorld(wx, wy, colors, count, opts) {
    opts = opts || {};
    const fx = APP.fx; if (!fx) return;
    if (!fx.shards) fx.shards = [];
    const b = toBuf(wx, wy);
    for (let i = 0; i < count; i++) {
      const a = opts.dir != null ? opts.dir + (Math.random() - 0.5) * (opts.spread || 2.2) : Math.random() * TAU;
      const sp = (opts.spMin || 22) + Math.random() * ((opts.spMax || 82) - (opts.spMin || 22));
      fx.shards.push({
        x: b.x + (Math.random() - 0.5) * 8, y: b.y - 4 + (Math.random() - 0.5) * 6,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (opts.up || 18),
        life: (opts.life || 0.65) * (0.7 + Math.random() * 0.6), grav: opts.grav != null ? opts.grav : 165,
        kind: 'dot', color: colors[Math.floor(Math.random() * colors.length)],
        size: Math.random() < 0.34 ? 3 : 2,
      });
    }
    if (fx.shards.length > 180) fx.shards.splice(0, fx.shards.length - 180);
  }

  function updateFx(dt) {
    const fx = APP.fx; if (!fx) return;
    if (fx.parts) for (let i = fx.parts.length - 1; i >= 0; i--) {
      const p = fx.parts[i];
      p.life -= dt;
      if (p.life <= 0) { fx.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += (p.grav || 0) * dt;
      p.vx *= Math.exp(-2.2 * dt);
    }
    if (fx.sparks) for (let i = fx.sparks.length - 1; i >= 0; i--) {
      const p = fx.sparks[i];
      p.life -= dt;
      if (p.life <= 0) { fx.sparks.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += (p.grav || 0) * dt;
      p.vx *= Math.exp(-1.9 * dt);
    }
    if (fx.smoke) for (let i = fx.smoke.length - 1; i >= 0; i--) {
      const m = fx.smoke[i];
      m.life -= dt;
      if (m.life <= 0) { fx.smoke.splice(i, 1); continue; }
      m.x += m.vx * dt; m.y += m.vy * dt;
      m.vx *= Math.exp(-2.4 * dt); m.vy *= Math.exp(-2.0 * dt);
    }
    if (fx.shards) for (let i = fx.shards.length - 1; i >= 0; i--) {
      const sh = fx.shards[i];
      sh.life -= dt;
      if (sh.life <= 0) { fx.shards.splice(i, 1); continue; }
      sh.x += sh.vx * dt; sh.y += sh.vy * dt; sh.vy += (sh.grav || 190) * dt; sh.vx *= Math.exp(-0.6 * dt);
      if (sh.y > VIEW.Bh + 12) sh.life = 0;
    }
    if (fx.rings) for (let i = fx.rings.length - 1; i >= 0; i--) {
      fx.rings[i].life -= dt;
      if (fx.rings[i].life <= 0) fx.rings.splice(i, 1);
    }
    if (fx.trails) for (let i = fx.trails.length - 1; i >= 0; i--) {
      fx.trails[i].life -= dt;
      if (fx.trails[i].life <= 0) fx.trails.splice(i, 1);
    }
    if (fx.ghosts) for (let i = fx.ghosts.length - 1; i >= 0; i--) {
      fx.ghosts[i].life -= dt;
      if (fx.ghosts[i].life <= 0) fx.ghosts.splice(i, 1);
    }
    if (fx.pillars) for (let i = fx.pillars.length - 1; i >= 0; i--) {
      fx.pillars[i].life -= dt;
      if (fx.pillars[i].life <= 0) fx.pillars.splice(i, 1);
    }
    fx.shake *= Math.exp(-7.5 * dt);
    if (fx.shake < 0.12) fx.shake = 0;
    fx.flash = Math.max(0, fx.flash - dt * 2.7);
    if (fx.flash <= 0) fx.flashColor = '#ffffff';
  }

  // =========================================================================
  // INPUT
  // =========================================================================
  const INPUT = {
    joyId: null, joyOX: 0, joyOY: 0, joyX: 0, joyY: 0,
    attackPtr: null, dashPtr: null,
    atkHeldBtn: false, dashHeldBtn: false,
    attackStartX: 0, attackStartY: 0, attackFlicked: false, attackHoldTimer: 0, flickTimer: 0,
    aimMode: null, flickDir: null,
    keys: new Set(),
    atkSeq: 0, dashSeq: 0,
    upPick: -1, upPickSeq: 0,
  };

  function localAimOrigin() {
    const view = currentView();
    const me = view && view.players ? view.players[APP.localId] : null;
    if (!me) return null;
    if (isGuest() && PRED.active && me.state === 'normal') return { x: PRED.x, y: PRED.y };
    return { x: me.x, y: me.y };
  }

  // Tap-to-auto-aim: softly pick the nearest enemy (players preferred slightly
  // over monsters) within a forgiving assist radius.
  function computeAutoAim() {
    const view = currentView();
    const origin = localAimOrigin();
    if (!view || !origin) return null;
    const MAXD = 50;
    let best = null, bestScore = 1e9;
    for (const id in view.players) {
      const q = view.players[id];
      if (!q || id === APP.localId || q.stocks <= 0) continue;
      if (q.state !== 'normal' && q.state !== 'hang') continue;
      if (q.state === 'normal' && q.invuln > 0) continue;
      const d = Math.hypot(q.x - origin.x, q.y - origin.y);
      if (d > MAXD || d < 0.01) continue;
      let score = d - 5 - (q.state === 'hang' ? 4 : 0);
      if (score < bestScore) { bestScore = score; best = Math.atan2(q.y - origin.y, q.x - origin.x); }
    }
    for (const m of view.monsters || []) {
      if (!m || m.dead) continue;
      const d = Math.hypot(m.x - origin.x, m.y - origin.y);
      if (d > MAXD || d < 0.01) continue;
      const score = d + 2;
      if (score < bestScore) { bestScore = score; best = Math.atan2(m.y - origin.y, m.x - origin.x); }
    }
    return best;
  }

  function getLocalInput() {
    let mx = 0, my = 0;
    if (INPUT.joyId !== null) { mx = INPUT.joyX; my = INPUT.joyY; }
    else {
      const k = INPUT.keys;
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
      const m = Math.hypot(mx, my);
      if (m > 1) { mx /= m; my /= m; }
    }
    const atk = INPUT.atkHeldBtn || INPUT.keys.has('KeyJ') || INPUT.keys.has('KeyZ');
    const dash = INPUT.dashHeldBtn || INPUT.keys.has('KeyK') || INPUT.keys.has('KeyX') || INPUT.keys.has('ShiftLeft') || INPUT.keys.has('ShiftRight') || INPUT.keys.has('Space');
    let aim = null;
    if (INPUT.aimMode === 'flick' && INPUT.flickDir != null) aim = INPUT.flickDir;
    else if (INPUT.aimMode === 'auto') {
      const aa = computeAutoAim();
      if (aa != null) aim = aa;
    }
    return {
      mx: mx, my: my, atk: atk, dash: dash, atkSeq: INPUT.atkSeq, dashSeq: INPUT.dashSeq,
      aim: aim, upPick: INPUT.upPick, upPickSeq: INPUT.upPickSeq,
    };
  }

  function queueAttack() {
    INPUT.atkSeq++;
  }
  function queueDash() {
    INPUT.dashSeq++;
  }

  function showJoystick(cx, cy, dx, dy) {
    const stick = $('joystick');
    // Dynamic stick: appears anywhere in the left half, tucked in only when
    // it would clip the screen edge.
    const halfMaxX = Math.max(26, window.innerWidth * 0.5 - 4);
    const safeT = 58, safeB = window.innerHeight - 58;
    INPUT.joyOX = clamp(cx, 20, halfMaxX);
    INPUT.joyOY = clamp(cy, safeT, Math.max(safeT, safeB));
    stick.style.left = INPUT.joyOX + 'px';
    stick.style.top = INPUT.joyOY + 'px';
    stick.classList.add('active');
    $('joy-knob').style.transform = 'translate(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px)';
  }
  function hideJoystick() {
    INPUT.joyId = null; INPUT.joyX = 0; INPUT.joyY = 0;
    const stick = $('joystick');
    if (stick) stick.classList.remove('active');
  }

  function resetInput() {
    INPUT.keys.clear();
    INPUT.atkHeldBtn = false; INPUT.dashHeldBtn = false;
    INPUT.attackPtr = null; INPUT.dashPtr = null;
    INPUT.attackFlicked = false;
    clearTimeout(INPUT.attackHoldTimer); INPUT.attackHoldTimer = 0;
    clearTimeout(INPUT.flickTimer); INPUT.flickTimer = 0;
    INPUT.aimMode = null; INPUT.flickDir = null;
    const a = $('btn-attack'), d = $('btn-dash');
    if (a) a.classList.remove('is-down');
    if (d) { d.classList.remove('is-down'); d.classList.remove('is-cooling'); }
    hideJoystick();
  }

  function canControl() {
    return APP.phase === 'playing' && !isPaused() && !APP.resultShown && !APP.hostLost && !APP.upgradeOpen && !APP.soloOutOpen;
  }

  function bindInput() {
    const canvas = VIEW.canvas;
    const joyMax = 48;

    canvas.addEventListener('pointerdown', (e) => {
      if (!canControl()) return;
      if (INPUT.joyId !== null) return;
      // The movement stick only starts from the left half of the screen.
      if (e.clientX > window.innerWidth * 0.5) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      INPUT.joyId = e.pointerId;
      INPUT.joyOX = e.clientX; INPUT.joyOY = e.clientY;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      showJoystick(e.clientX, e.clientY, 0, 0);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== INPUT.joyId) return;
      e.preventDefault();
      const max = joyMax;
      let dx = e.clientX - INPUT.joyOX, dy = e.clientY - INPUT.joyOY;
      const len = Math.hypot(dx, dy);
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      const mag = Math.hypot(dx, dy) / max;
      if (mag < 0.16) { INPUT.joyX = 0; INPUT.joyY = 0; }
      else { INPUT.joyX = dx / max; INPUT.joyY = dy / max; }
      $('joy-knob').style.transform = 'translate(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px)';
    });
    const endJoy = (e) => {
      if (e.pointerId !== INPUT.joyId) return;
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
      hideJoystick();
    };
    canvas.addEventListener('pointerup', endJoy);
    canvas.addEventListener('pointercancel', endJoy);
    canvas.addEventListener('lostpointercapture', (e) => { if (e.pointerId === INPUT.joyId) hideJoystick(); });

    // --- Attack: tap = auto-aim, flick = free direction, hold = repeat ---
    const atkBtn = $('btn-attack');
    if (atkBtn) {
      const clearAttackHold = () => { clearTimeout(INPUT.attackHoldTimer); INPUT.attackHoldTimer = 0; };
      atkBtn.addEventListener('pointerdown', (e) => {
        if (!canControl()) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        try { atkBtn.setPointerCapture(e.pointerId); } catch (err) {}
        clearTimeout(INPUT.flickTimer); INPUT.flickTimer = 0;
        INPUT.attackPtr = e.pointerId;
        INPUT.attackStartX = e.clientX; INPUT.attackStartY = e.clientY;
        INPUT.attackFlicked = false;
        INPUT.atkHeldBtn = false;
        INPUT.aimMode = 'auto'; INPUT.flickDir = null;
        atkBtn.classList.add('is-down');
        clearAttackHold();
        // If the finger stays down without flicking, fire an auto-aim slash
        // promptly and keep attacking on cooldown while held.
        INPUT.attackHoldTimer = setTimeout(() => {
          if (INPUT.attackPtr === e.pointerId && !INPUT.attackFlicked) {
            INPUT.atkHeldBtn = true;
            queueAttack();
          }
        }, 65);
      });
      atkBtn.addEventListener('pointermove', (e) => {
        if (e.pointerId !== INPUT.attackPtr) return;
        e.preventDefault();
        const dx = e.clientX - INPUT.attackStartX, dy = e.clientY - INPUT.attackStartY;
        if (Math.hypot(dx, dy) < 14) return;
        const ang = Math.atan2(dy, dx);
        if (!INPUT.attackFlicked) {
          INPUT.attackFlicked = true;
          clearAttackHold();
          INPUT.aimMode = 'flick'; INPUT.flickDir = ang;
          INPUT.atkHeldBtn = true;
          queueAttack();
        } else {
          INPUT.flickDir = ang;
        }
      });
      const endAttack = (e) => {
        if (e.pointerId !== INPUT.attackPtr) return;
        const wasFlicked = INPUT.attackFlicked;
        const wasHeld = INPUT.atkHeldBtn;
        clearAttackHold();
        try { atkBtn.releasePointerCapture(e.pointerId); } catch (err) {}
        INPUT.attackPtr = null;
        INPUT.atkHeldBtn = false;
        atkBtn.classList.remove('is-down');
        if (!wasFlicked && !wasHeld) {
          // quick tap → auto-aim slash on release
          INPUT.aimMode = 'auto'; INPUT.flickDir = null;
          queueAttack();
        }
        if (wasFlicked) {
          // keep flick aim briefly so the queued network attack keeps its direction
          clearTimeout(INPUT.flickTimer);
          INPUT.flickTimer = setTimeout(() => {
            if (INPUT.attackPtr === null) { INPUT.aimMode = 'auto'; INPUT.flickDir = null; }
          }, 260);
        }
      };
      atkBtn.addEventListener('pointerup', endAttack);
      atkBtn.addEventListener('pointercancel', endAttack);
      atkBtn.addEventListener('lostpointercapture', endAttack);
      atkBtn.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    // --- Dash button (tackle) ---
    const bindDash = (btn) => {
      if (!btn) return;
      btn.addEventListener('pointerdown', (e) => {
        if (!canControl()) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        try { btn.setPointerCapture(e.pointerId); } catch (err) {}
        INPUT.dashPtr = e.pointerId; INPUT.dashHeldBtn = true; queueDash();
        btn.classList.add('is-down');
      });
      const end = (e) => {
        if (INPUT.dashPtr !== e.pointerId) return;
        INPUT.dashPtr = null; INPUT.dashHeldBtn = false;
        btn.classList.remove('is-down');
      };
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', end);
      btn.addEventListener('lostpointercapture', end);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    bindDash($('btn-dash'));

    window.addEventListener('keydown', (e) => {
      if (isTypingTarget(e.target)) return;
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) e.preventDefault();
      if (e.repeat) return;
      if (code === 'KeyJ' || code === 'KeyZ') {
        INPUT.keys.add(code);
        clearTimeout(INPUT.flickTimer); INPUT.flickTimer = 0;
        INPUT.aimMode = 'auto'; INPUT.flickDir = null;
        queueAttack();
        return;
      }
      if (code === 'KeyK' || code === 'KeyX' || code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Space') { INPUT.keys.add(code); queueDash(); return; }
      if (code === 'Escape' || code === 'KeyP') {
        if (APP.phase === 'playing' && !APP.resultShown && !APP.hostLost) {
          if (!isPaused()) requestPause(); else resumeGame();
        }
        return;
      }
      INPUT.keys.add(code);
    });
    window.addEventListener('keyup', (e) => { INPUT.keys.delete(e.code); });
    window.addEventListener('blur', () => { handleAway(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopScanner();
        handleAway();
      }
    });
  }

  function handleAway() {
    resetInput();
    if (APP.phase !== 'playing' || APP.resultShown || APP.hostLost) return;
    if (isHostAuthority()) {
      if (APP.G && APP.G.phase !== 'over' && !APP.hostPaused) setHostPaused(true, 'blur');
    } else if (isGuest()) {
      if (!APP.guestPausedRemote && !APP.localPaused) {
        APP.localPaused = true;
        APP.resumeRequested = false;
        guestPauseReq(true);
        updatePauseOverlay();
      }
    }
  }

  // =========================================================================
  // guest local prediction
  // =========================================================================
  function initPredFrom(auth) {
    PRED.atkAnim = 0; PRED.atkCd = 0; PRED.dashT = 0; PRED.dashCd = 0;
    PRED.lastAtkSeq = INPUT.atkSeq; PRED.lastDashSeq = INPUT.dashSeq;
    PRED.lastLocalSlash = 0; PRED.lastLocalDash = 0;
    if (!auth) { PRED.active = false; PRED.x = 0; PRED.y = 0; return; }
    PRED.x = auth.x; PRED.y = auth.y;
    PRED.active = auth.state === 'normal';
    PRED.dashDirX = auth.dashDirX || 1; PRED.dashDirY = auth.dashDirY || 0;
  }

  function updateGuestPrediction(dt, now) {
    const view = APP.view;
    if (!view || !view.players) { PRED.active = false; return; }
    const a = view.players[APP.localId];
    if (!a) { PRED.active = false; return; }
    if (APP.hostLost || NET.disconnected) { PRED.active = false; return; }
    if (a.state !== 'normal') {
      PRED.active = false;
      PRED.x = a.x; PRED.y = a.y;
      PRED.atkAnim = Math.max(0, PRED.atkAnim - dt);
      return;
    }
    if (!PRED.active) {
      PRED.x = a.x; PRED.y = a.y; PRED.active = true; PRED.atkAnim = 0; PRED.dashT = 0;
      PRED.lastAtkSeq = INPUT.atkSeq; PRED.lastDashSeq = INPUT.dashSeq;
    }
    if (isPaused()) return; // freeze prediction while paused
    if ((view.slowT || 0) > 0) dt *= 0.32; // match host slow-motion finish

    PRED.atkAnim = Math.max(0, PRED.atkAnim - dt);
    PRED.atkCd = Math.max(0, PRED.atkCd - dt);
    PRED.dashT = Math.max(0, PRED.dashT - dt);
    PRED.dashCd = Math.max(0, PRED.dashCd - dt);
    const inp = getLocalInput();

    // optimistic slash visual + sound
    const wantAtk = inp.atk || inp.atkSeq > PRED.lastAtkSeq;
    if (inp.atkSeq > PRED.lastAtkSeq) PRED.lastAtkSeq = inp.atkSeq;
    if (wantAtk && PRED.atkCd <= 0 && (a.stunT || 0) <= 0.06) {
      const moving = Math.hypot(inp.mx, inp.my) > 0.16;
      const counter = (a.justCounterT || 0) > 0;
      PRED.atkDir = (inp.aim != null) ? inp.aim : (moving ? Math.atan2(inp.my, inp.mx) : a.face);
      PRED.atkAnim = 0.2; PRED.atkCd = (GAME.attackCooldown ? GAME.attackCooldown(a) : 0.34); PRED.lastLocalSlash = now;
      PRED.atkSeq = (PRED.atkSeq || 0) + 1;
      spawnTrailWorld(a.x, a.y, PRED.atkDir, PRED.atkSeq, a.level || 1, counter, a.color || 0);
      AUDIO.sfx('slash');
    }
    // optimistic dash movement + sound
    const wantDash = inp.dash || inp.dashSeq > PRED.lastDashSeq;
    if (inp.dashSeq > PRED.lastDashSeq) PRED.lastDashSeq = inp.dashSeq;
    if (wantDash && PRED.dashCd <= 0 && (a.stunT || 0) <= 0.09 && PRED.dashT <= 0) {
      const moving = Math.hypot(inp.mx, inp.my) > 0.16;
      let dx = moving ? inp.mx : Math.cos(a.face), dy = moving ? inp.my : Math.sin(a.face);
      const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      PRED.dashDirX = dx; PRED.dashDirY = dy; PRED.dashT = CFG_DASH_TIME;
      PRED.dashCd = GAME.dashCooldown ? GAME.dashCooldown(a) : 1.25;
      PRED.lastLocalDash = now;
      AUDIO.sfx('dash', { level: a.level || 1 });
    }

    const r0 = Math.hypot(PRED.x, PRED.y);
    if (r0 > 101) { PRED.x = a.x; PRED.y = a.y; }

    if ((a.stunT || 0) > 0.07) {
      // knockback / stun is authoritative — follow the host quickly
      const k = Math.min(1, dt * 11);
      PRED.x += (a.x - PRED.x) * k; PRED.y += (a.y - PRED.y) * k;
    } else if (PRED.dashT > 0) {
      PRED.x += PRED.dashDirX * CFG_DASH_SPEED * dt;
      PRED.y += PRED.dashDirY * CFG_DASH_SPEED * dt;
      const r = Math.hypot(PRED.x, PRED.y);
      const lim = view.phase === 'rune' ? 91 : 101;
      if (r > lim) { PRED.x = PRED.x / r * lim; PRED.y = PRED.y / r * lim; }
    } else {
      const moving = Math.hypot(inp.mx, inp.my) > 0.16;
      const sp = (GAME.moveSpeed ? GAME.moveSpeed(a) : GAME.CFG.BASE_SPEED * (1 + 0.035 * ((a.level || 1) - 1)));
      if (moving) {
        PRED.x += inp.mx * sp * dt; PRED.y += inp.my * sp * dt;
      } else {
        const k = Math.min(1, dt * 3.2);
        PRED.x += (a.x - PRED.x) * k; PRED.y += (a.y - PRED.y) * k;
      }
      const r = Math.hypot(PRED.x, PRED.y);
      if (view.phase === 'rune' && r > 91) { PRED.x = PRED.x / r * 91; PRED.y = PRED.y / r * 91; }
      else if (view.phase !== 'rune' && r > 104) { PRED.x = PRED.x / r * 104; PRED.y = PRED.y / r * 104; }
      const ex = PRED.x - a.x, ey = PRED.y - a.y;
      if (Math.hypot(ex, ey) > 27) { PRED.x = a.x; PRED.y = a.y; }
    }
  }
  const CFG_DASH_TIME = 0.19;
  const CFG_DASH_SPEED = 268;

  // =========================================================================
  // HUD / banner / nametags
  // =========================================================================
  const TAG = { map: new Map(), wrap: null };

  function clearNametags() {
    if (!TAG.wrap) TAG.wrap = $('nametags');
    if (TAG.wrap) TAG.wrap.textContent = '';
    TAG.map.clear();
  }

  function updateNametags(renderView) {
    const wrap = TAG.wrap || (TAG.wrap = $('nametags'));
    if (!wrap) return;
    if (wrap.classList.contains('hidden') || !renderView || !renderView.players) return;
    const V = ART.getStage().V;
    const rect = VIEW.rect;
    if (!V || !rect) return;
    const scale = rect.width / V.Bw;
    const seen = new Set();
    for (const id in renderView.players) {
      const p = renderView.players[id];
      if (!p) continue;
      seen.add(id);
      let tag = TAG.map.get(id);
      if (!tag) {
        const e = el('div', 'nametag');
        const chip = el('span', 'tag-chip');
        const you = el('span', 'tag-you', 'YOU');
        const nameEl = el('span', 'tag-name');
        const pips = el('span', 'tag-pips');
        e.append(chip, you, nameEl, pips);
        wrap.appendChild(e);
        tag = { el: e, you: you, nameEl: nameEl, pips: pips, chip: chip, name: '', color: -1, stocks: -1, local: null, state: '' };
        TAG.map.set(id, tag);
      }
      const st = p.state;
      const show = st === 'normal' || st === 'hang' || st === 'climb' || st === 'drop';
      if (!show) { tag.el.style.display = 'none'; continue; }
      tag.el.style.display = 'flex';
      const isLocal = id === APP.localId;
      const ksize = ART.knightSize ? ART.knightSize(p.level || 1) : { w: 22, h: 27 };
      let px = rect.left + (V.cx + p.x * V.sc) * scale;
      let py = rect.top + (V.cy + p.y * V.sc - ksize.h) * scale;
      if (st === 'drop') {
        // Follow the parachute canopy while the descending sprite scales up.
        const pr = clamp((p.stT || 0) / 0.95, 0, 1);
        const height = Math.pow(1 - pr, 1.15) * 86;
        const sc = 0.44 + 0.56 * Math.pow(pr, 0.85);
        const canopyTop = V.cy + p.y * V.sc - height + 4 - (ksize.h + 4) * sc;
        py = rect.top + (canopyTop - 2) * scale;
      } else if (st === 'hang') {
        py = rect.top + (V.cy + p.y * V.sc - (ksize.h + 16)) * scale;
      } else if (isLocal) {
        py -= 18 * scale; // leave room for the in-world cursor above the head
      } else {
        py -= 3 * scale; // hearts-only marker floats just above rival heads
      }
      const halfW = isLocal ? (50 + String(p.name || '').length * 3.5) : 24;
      px = clamp(px, halfW, Math.max(halfW, window.innerWidth - halfW));
      if (isLocal) py = Math.max(py, 38);
      else if (st !== 'drop') py = Math.max(py, 14);
      tag.el.style.left = Math.round(px) + 'px';
      tag.el.style.top = Math.round(py) + 'px';
      if (tag.local !== isLocal) {
        tag.local = isLocal;
        tag.el.classList.toggle('is-local', isLocal);
        tag.el.classList.toggle('is-rival', !isLocal);
        tag.you.style.display = isLocal ? '' : 'none';
      }
      if (tag.state !== st) {
        tag.state = st;
        tag.el.classList.toggle('is-hang', st === 'hang');
        tag.el.classList.toggle('is-climb', st === 'climb');
        tag.you.textContent = st === 'hang' ? 'HANG' : 'YOU';
      }
      if (tag.name !== p.name) { tag.name = p.name; tag.nameEl.textContent = p.name; tag.el.setAttribute('aria-label', p.name); }
      if (tag.color !== p.color) {
        tag.color = p.color;
        const pal = palOf(p.color);
        const c = pal.p;
        tag.el.style.setProperty('--tag-color', c);
      }
      const stocks = Math.max(0, p.stocks || 0);
      if (tag.stocks !== stocks) { tag.stocks = stocks; tag.pips.innerHTML = '<i class="heart-ico"></i>'.repeat(stocks); }
    }
    for (const [id, tag] of TAG.map) {
      if (!seen.has(id)) { tag.el.remove(); TAG.map.delete(id); }
    }
  }

  function showBanner(main, sub, kind, dur, prio) {
    const now = nowMs();
    prio = prio || 1;
    if (now < APP.bannerUntil && prio < APP.bannerPrio) return;
    const mainEl = $('banner-main');
    mainEl.textContent = main || '';
    mainEl.classList.toggle('jp', /[\u3040-\u30ff\u4e00-\u9fff]/.test(main || ''));
    $('banner-sub').textContent = sub || '';
    const b = $('banner');
    b.dataset.kind = kind || 'gold';
    b.classList.add('show');
    APP.bannerPrio = prio;
    APP.bannerUntil = now + (dur || 1700);
    clearTimeout(APP._bannerTimer);
    APP._bannerTimer = setTimeout(() => {
      if (nowMs() >= APP.bannerUntil - 40) { b.classList.remove('show'); APP.bannerPrio = 0; }
    }, dur || 1700);
  }
  function hideBanner() {
    clearTimeout(APP._bannerTimer);
    APP.bannerPrio = 0; APP.bannerUntil = 0;
    const b = $('banner');
    if (b) b.classList.remove('show');
  }

  function effectiveTimeForHud(view, now) {
    if (isHostAuthority()) return view.time;
    if (view.phase === 'over' || isPaused()) return view.time;
    return view.time + Math.max(0, (now - APP.viewSnapAt) / 1000);
  }

  function updateHud(now) {
    const view = currentView();
    if (!view) return;
    const me = view.players ? view.players[APP.localId] : null;
    const tm = effectiveTimeForHud(view, now);
    const sky = view.phase === 'skyfall' || view.phase === 'over';
    const timerPill = $('hud-timer-pill');
    const phaseLabel = $('hud-phase-label');
    const timerEl = $('hud-timer');
    if (!sky) {
      const rem = Math.max(0, 30 - tm);
      setText(phaseLabel, 'RUNE');
      setText(timerEl, rem.toFixed(1));
      timerPill.classList.remove('is-sky');
      timerPill.classList.toggle('is-warn', rem <= 5.05 && rem > 0 && view.phase === 'rune');
    } else {
      let skyT = 0;
      if (isHostAuthority()) skyT = view.skyfallT || Math.max(0, view.time - 30);
      else skyT = (view.skyfallT || 0) + ((view.phase === 'over' || isPaused()) ? 0 : Math.max(0, (now - APP.viewSnapAt) / 1000));
      setText(phaseLabel, 'SKYFALL');
      setText(timerEl, formatClock(skyT));
      timerPill.classList.add('is-sky');
      timerPill.classList.remove('is-warn');
    }

    if (me) {
      setText($('hud-level'), 'LV ' + me.level);
      const prog = GAME.levelProgress(me.level, me.xp || 0);
      const xpFill = $('hud-xp-fill');
      if (xpFill) xpFill.style.width = Math.round(prog * 100) + '%';
      const nameEl = $('hud-name');
      if (nameEl) {
        setText(nameEl, me.name || APP.name || '蒼騎');
        nameEl.parentElement.title = me.name || APP.name || '蒼騎';
      }
      // compact stock hearts (same pixel heart design as overhead markers)
      const myStocks = Math.max(0, me.stocks || 0);
      const stockPips = $('hud-stock-pips');
      if (stockPips && stockPips.dataset.v !== String(myStocks)) {
        stockPips.dataset.v = String(myStocks);
        stockPips.innerHTML = Array.from({ length: 3 }, (_, i) => '<i class="hud-heart' + (i < myStocks ? '' : ' is-off') + '"></i>').join('');
      }
      // remaining players count
      const aliveN = Object.values(view.players || {}).filter((p) => p && (p.stocks || 0) > 0).length;
      setText($('hud-alive'), '残り' + Math.max(0, aliveN) + '人');

      // BREAK: 50% yellow, 100% orange, 150%+ red
      const pct = clamp(me.breakPct || 0, 0, 250);
      const breakEl = $('hud-break');
      setText(breakEl, Math.round(pct) + '%');
      const breakCol = pct >= 150 ? '#ff6b63' : (pct >= 100 ? '#ff9b4a' : (pct >= 50 ? '#ffe27a' : '#8ff3ff'));
      if (breakEl && breakEl.style.color !== breakCol) breakEl.style.color = breakCol;
      const fill = $('hud-break-fill');
      if (fill) {
        fill.style.width = Math.round((pct / 250) * 100) + '%';
        const gaugeImg = pct < 50 ? 'cyan' : (pct < 100 ? 'gold' : (pct < 150 ? 'orange' : 'red'));
        fill.style.backgroundImage = 'url("assets/ui/gauge_' + gaugeImg + '.svg")';
        fill.style.backgroundColor = 'transparent';
      }
      const spectating = me.state === 'eliminated' || ((me.stocks || 0) <= 0 && me.state !== 'fall');
      const spTag = $('spectate-tag');
      if (spTag) {
        const showSp = spectating && !APP.soloOutOpen && !APP.resultShown && (NET.mode !== 'solo' || APP.soloOutWatch);
        spTag.classList.toggle('hidden', !showSp);
        if (showSp) setText(spTag, NET.mode === 'solo' ? '観戦中 — 最後の騎士を見届けよう' : '観戦中 — ストックを失った');
      }
      const ctrl = $('controls');
      if (spectating || APP.upgradeOpen || APP.soloOutOpen) ctrl.classList.add('hidden');
      else if (!APP.resultShown && !APP.hostLost) ctrl.classList.remove('hidden');

      // dash cooldown indicator (circular ring + legacy ready flash)
      const dashBtn = $('btn-dash');
      const cd = me.dashCd || 0;
      const cooling = cd > 0.04;
      const cdMax = Math.max(0.1, me.dashCdMax || (GAME.dashCooldown ? GAME.dashCooldown(me) : 1.35) || 1.35);
      const bar = $('dash-ct-bar');
      if (bar) {
        const off = Math.round(282.743 * clamp(cd / cdMax, 0, 1) * 100) / 100;
        if (bar.dataset.v !== String(off)) {
          bar.dataset.v = String(off);
          bar.style.strokeDashoffset = String(off);
        }
      }
      if (dashBtn.dataset.cool !== String(cooling)) {
        dashBtn.dataset.cool = String(cooling);
        dashBtn.classList.toggle('is-cooling', cooling);
        if (cooling) {
          dashBtn.classList.remove('is-ready');
        } else if (dashBtn.dataset.wasCool === '1') {
          dashBtn.classList.remove('is-ready'); void dashBtn.offsetWidth; dashBtn.classList.add('is-ready');
          clearTimeout(dashBtn._readyTimer);
          dashBtn._readyTimer = setTimeout(function () { dashBtn.classList.remove('is-ready'); }, 380);
        }
        dashBtn.dataset.wasCool = cooling ? '1' : '0';
      }
      setText($('dash-cd'), cooling ? cd.toFixed(1) + 's' : '体当たり');
    }
    setText($('hud-room'), NET.mode === 'solo' ? 'SOLO' : (NET.room ? 'ROOM ' + NET.room : ''));
    const roomEl = $('hud-room');
    if (roomEl) {
      const diff = view.difficulty || APP.difficulty || 'normal';
      const dc = (GAME.DIFFICULTIES && GAME.DIFFICULTIES[diff]) || null;
      roomEl.title = '難易度 ' + (dc ? dc.name : String(diff).toUpperCase());
    }
  }

  function checkCountdown(now) {
    const view = currentView();
    if (!view || view.phase !== 'rune') return;
    if (isPaused()) return;
    let tm;
    if (isHostAuthority()) tm = view.time;
    else tm = Math.min(29.99, view.time + Math.max(0, (now - APP.viewSnapAt) / 1000));
    const rem = 30 - tm;
    if (rem <= 10.001 && rem > 0) {
      const n = Math.ceil(rem);
      if (n !== APP.lastCountdown) {
        APP.lastCountdown = n;
        if ([10, 5, 4, 3, 2, 1].includes(n)) {
          showBanner(String(n), n >= 10 ? '柵が砕けるまで、あと10秒！' : (n >= 5 ? '柵が砕けるまで…' : 'SKYFALLまで、あと少し！'), n <= 3 ? 'red' : 'gold', 640, 1);
          AUDIO.sfx('tick');
        }
      }
    }
  }

  // =========================================================================
  // SFX / VFX event handling
  // =========================================================================
  function triggerHitstop(sec) {
    APP.hitstopT = Math.max(APP.hitstopT || 0, sec || 0.05);
  }

  function spawnLaunchFeedback(ev, pal) {
    const pow = clamp(ev.pow || 100, 50, 420);
    const nx = Number.isFinite(ev.nx) ? ev.nx : 0;
    const ny = Number.isFinite(ev.ny) ? ev.ny : 0;
    const back = Math.atan2(-ny, -nx);
    const view = currentView();
    const vp = view && view.players ? view.players[ev.id] : null;
    // white pixel smoke puffs trailing the launch, scaled by knockback force
    spawnSmokeWorld(ev.x, ev.y, Math.round(3 + clamp(pow / 95, 1, 3)), {
      dir: back, spread: 1.1, pow, alpha: 0.62,
    });
    spawnSmokeWorld(ev.x + nx * 9, ev.y + ny * 9, Math.round(1 + clamp(pow / 170, 1, 2)), {
      dir: back, spread: 0.9, pow, alpha: 0.46,
    });
    // fading knight afterimages, larger/spread further for stronger launches
    const step = 3.2 + clamp(pow / 70, 1.2, 5.0);
    const n = pow > 235 || ev.dash ? 3 : 2;
    for (let k = 0; k < n; k++) {
      spawnGhostWorld(
        ev.x + Math.cos(back) * step * (k + 0.55),
        ev.y + Math.sin(back) * step * (k + 0.55),
        {
          color: ev.color != null ? ev.color : 0,
          face: vp ? (vp.face || 0) : Math.atan2(ny, nx),
          level: ev.qLevel || (vp && vp.level) || 1,
          kind: 'launch',
          life: 0.28 + k * 0.055,
          alpha: 0.50 - k * 0.12,
        }
      );
    }
  }

  function handleEvent(ev, fromHost) {
    if (!ev || typeof ev !== 'object') return;
    if (APP.phase !== 'playing') return;
    const fx = APP.fx;
    const local = ev.id && ev.id === APP.localId;
    const pal = palOf(ev.color);
    const t = ev.t;
    switch (t) {
      case 'slash': {
        if (isGuest() && local && nowMs() - PRED.lastLocalSlash < 320) break;
        AUDIO.sfx('slash', { far: !local });
        if (ev.x != null) {
          // Lingering white → light-blue translucent slash trail (also shown on guests).
          spawnTrailWorld(ev.x, ev.y, ev.dir || 0, ev.seq || 0, ev.level || 1, !!ev.counter, ev.color || 0);
        }
        break;
      }
      case 'dash': {
        const dlv = clamp(ev.level || 1, 1, 5);
        // Guest local dash already played its SFX optimistically; still show the
        // authoritative VFX so upgraded trails/rings/sparks appear for everyone.
        const ownEcho = isGuest() && local && nowMs() - PRED.lastLocalDash < 320;
        if (!ownEcho) AUDIO.sfx('dash', { far: !local, level: dlv });
        if (ev.x != null) {
          // Level palette deliberately shifts cyan → violet → magenta → crimson/purple.
          const sets = [null,
            ['#9ce9ff', '#ffffff', '#d7f7ff', '#4fc3e8'],
            ['#b79aff', '#d68cff', '#ffffff', '#8ff3ff', '#e0b8ff'],
            ['#c86bff', '#ff6fd8', '#d68cff', '#ffffff', '#9d7bff'],
            ['#ff5ca8', '#ff6a5c', '#d66bff', '#ffffff', '#ffb06a', '#b45cff'],
            ['#ff4d55', '#ff8a3a', '#ff5ce0', '#b45cff', '#ffffff', '#ff2e6e', '#ffd35c'],
          ];
          const cols = sets[dlv];
          const back = Math.atan2(-(ev.dy || 0.001), -(ev.dx || 0.001));
          const counts = [0, 4, 6, 9, 12, 16];
          const speeds = [0, 24, 29, 34, 40, 48];
          const spreads = [0, 1.05, 1.15, 1.25, 1.45, 1.65];
          spawnBurstWorld(ev.x, ev.y, cols, counts[dlv], 20, speeds[dlv], { life: 0.22 + dlv * 0.035, dir: back, spread: spreads[dlv], up: -4, grav: 28 });
          // short white/cyan launch puff for a clean readable tackle burst
          spawnSparksWorld(ev.x, ev.y, { count: 4 + dlv, pow: 90 + dlv * 20, colors: ['#ffffff', '#bff6ff', '#9ce9ff'], dir: Math.atan2(ev.dy || 0, ev.dx || 0), spread: 0.9, life: 0.04, speed: 0.9 });
          spawnSmokeWorld(ev.x, ev.y, 2 + Math.min(4, dlv), { dir: back, spread: 0.8, alpha: 0.35 + dlv * 0.04, pow: 70 + dlv * 25, colors: ['#ffffff', '#d9f6ff', cols[1]] });
          if (dlv >= 2) {
            spawnRing(ev.x, ev.y, 4, 13 + dlv * 4.5, DASH_RING_COLORS[dlv], 0.28 + dlv * 0.025, 0.55);
          }
          if (dlv >= 3) {
            spawnRing(ev.x + (ev.dx || 0) * (10 + dlv * 2), ev.y + (ev.dy || 0) * (10 + dlv * 2), 2, 10 + dlv * 3.5, cols[1], 0.3 + dlv * 0.02, 0.55);
          }
          if (dlv >= 4) {
            spawnBurstWorld(ev.x + (ev.dx || 0) * (12 + dlv * 2), ev.y + (ev.dy || 0) * (12 + dlv * 2), cols, 3 + dlv, 24, 56, { life: 0.3 + dlv * 0.02, dir: Math.atan2(ev.dy || 0.001, ev.dx || 0.001), spread: 1.3, grav: -12 });
          }
          if (dlv >= 5) {
            spawnRing(ev.x, ev.y, 8, 38, '#ff5ca8', 0.42, 0.55);
            spawnBurstWorld(ev.x, ev.y, ['#ffffff', '#ff4d55', '#ff5ce0', '#b45cff', '#ffb06a'], 8, 30, 78, { life: 0.44, grav: -10 });
            if (fx) { fx.flash = Math.max(fx.flash, local ? 0.10 : 0.04); fx.flashColor = '#ffffff'; }
          } else if (dlv === 4) {
            if (fx) { fx.flash = Math.max(fx.flash, local ? 0.05 : 0.02); fx.flashColor = '#ffffff'; }
          }
          if (fx && (local || dlv >= 4)) fx.shake = Math.max(fx.shake, local ? 0.3 + dlv * 0.16 : 0.2 + dlv * 0.08);
        }
        break;
      }
      case 'hit': {
        const dlv = ev.dash ? clamp(ev.level || 1, 1, 5) : 0;
        const pow = clamp(ev.pow || 100, 50, 420);
        const involved = ev.by === APP.localId || ev.id === APP.localId;
        if (ev.kind === 'knight') {
          // One clean impact sound per event: slash connect vs tackle impact vs taking damage.
          if (ev.id === APP.localId) AUDIO.sfx('hurt', { pow: pow });
          else if (ev.by === APP.localId) AUDIO.sfx(dlv ? 'tackle' : 'hitDealt', { pow: pow });
          else AUDIO.sfx(dlv ? 'tackle' : 'hitDealt', { far: true, pow: pow });
          if (involved) triggerHitstop(dlv ? 0.068 : (ev.counter ? 0.060 : 0.048));
          const cp = palOf(ev.color || 0);
          // Signature white & yellow spark burst (crisp pixel streaks, short life).
          spawnSparksWorld(ev.x, ev.y, {
            count: 9 + Math.round(pow / 36) + dlv * 2 + (ev.counter ? 4 : 0),
            pow: pow, speed: 1,
            colors: ['#ffffff', '#ffe27a', '#fff4bd', '#ffd35c'],
            dir: (Number.isFinite(ev.nx) && (ev.nx || ev.ny)) ? Math.atan2(ev.ny, ev.nx) : null,
            spread: 2.6,
          });
          spawnRing(ev.x, ev.y, 2, 8 + pow * 0.032 + dlv * 1.8, '#fff7c4', 0.13, 0.95);
          // subtle colored accent tied to the victim's knight palette
          spawnBurstWorld(ev.x, ev.y, [cp.p, cp.q, '#ffe27a'], 3 + dlv * 2 + (ev.counter ? 3 : 0), 36, 88 + dlv * 8, { life: 0.25 + dlv * 0.02 });
          // Launch feedback (white smoke + fading afterimages) scales with knockback force.
          spawnLaunchFeedback(ev, cp);
          if (dlv >= 2) spawnRing(ev.x, ev.y, 4, 16 + dlv * 4, DASH_RING_COLORS[dlv], 0.3 + dlv * 0.02, 0.9);
          if (dlv >= 4) spawnRing(ev.x, ev.y, 2, 24 + dlv * 4, dlv >= 5 ? '#ff5ce0' : '#ffffff', 0.36, 0.9);
          if (ev.hang) spawnRing(ev.x, ev.y, 3, 20, '#ff9b4a', 0.26, 0.9);
          // Screen shake scales with attack power; stronger when the local knight is involved.
          if (fx) {
            if (ev.id === APP.localId) {
              fx.shake = Math.max(fx.shake, Math.min(4.2, 0.82 + pow * 0.0085 + dlv * 0.18 + (ev.counter ? 0.3 : 0)));
            } else if (ev.by === APP.localId) {
              fx.shake = Math.max(fx.shake, Math.min(3.8, 0.48 + pow * 0.0068 + dlv * 0.15 + (ev.counter ? 0.35 : 0)));
            } else {
              fx.shake = Math.max(fx.shake, Math.min(1.2, 0.12 + pow * 0.0018));
            }
          }
        } else {
          if (ev.by === APP.localId) AUDIO.sfx(dlv ? 'tackle' : 'hitObj', { pow: pow });
          else AUDIO.sfx('hitObj', { far: true });
          if (ev.by === APP.localId) {
            triggerHitstop(dlv ? 0.045 : 0.034);
            if (fx) fx.shake = Math.max(fx.shake, Math.min(2.4, 0.4 + pow * 0.006 + dlv * 0.14));
          } else if (fx) {
            fx.shake = Math.max(fx.shake, 0.1);
          }
          spawnSparksWorld(ev.x, ev.y, { count: 6 + dlv * 2, pow: Math.min(pow, 160), speed: 0.85, colors: ['#ffffff', '#ffe27a', '#fff4bd'] });
          spawnBurstWorld(ev.x, ev.y, ['#b4f57c', '#ffffff', '#ffe27a'], 3 + dlv * 2, 34, 86 + dlv * 8, { life: 0.25 + dlv * 0.02 });
          if (dlv >= 2) spawnRing(ev.x, ev.y, 4, 16 + dlv * 3, DASH_RING_COLORS[dlv], 0.3 + dlv * 0.015, 0.9);
          if (dlv >= 5) spawnRing(ev.x, ev.y, 2, 34, '#ff5ce0', 0.38, 0.9);
        }
        break;
      }
      case 'block': {
        AUDIO.sfx('block');
        spawnBurstWorld(ev.x, ev.y, ['#d6fbff', '#6fe9ff', '#ffffff'], 5, 32, 74, { life: 0.26 });
        break;
      }
      case 'justDodge': {
        AUDIO.sfx('justDodge', { far: !local });
        if (fx) {
          fx.rings.push({ x: toBuf(ev.x, ev.y).x, y: toBuf(ev.x, ev.y).y, r0: 4, r1: 34, color: '#8ff3ff', life: 0.28, max: 0.28, squash: 0.85 });
          fx.flash = Math.max(fx.flash, local ? 0.12 : 0.04);
          fx.flashColor = '#aef7ff';
        }
        if (local) triggerHitstop(0.035);
        // bright cyan afterimage burst trailing away from the incoming hit
        const view = currentView();
        const vp = view && view.players ? view.players[ev.id] : null;
        const dx = vp && vp.dashDirX ? -vp.dashDirX : (ev.nx || -1);
        const dy = vp && vp.dashDirY ? -vp.dashDirY : (ev.ny || 0);
        for (let k = 1; k <= 3; k++) {
          spawnGhostWorld(ev.x + dx * 4.5 * k, ev.y + dy * 4.5 * k, {
            color: ev.color != null ? ev.color : 0, face: vp ? (vp.face || 0) : 0,
            level: vp ? (vp.level || 1) : 1, kind: 'dodge',
            life: 0.26 + k * 0.05, alpha: 0.62 - k * 0.14,
          });
        }
        spawnSparksWorld(ev.x, ev.y, { count: 12, pow: 150, colors: ['#ffffff', '#8ff3ff', '#bff6ff', '#59dcff'], speed: 1.0, life: 0.05 });
        spawnSmokeWorld(ev.x, ev.y, 3, { dir: Math.atan2(dy, dx), spread: 0.7, pow: 110, alpha: 0.45, colors: ['#ffffff', '#c9f8ff', '#8ff3ff'] });
        if (local) {
          showBanner('JUST DODGE!', '水色の残像！ 反撃チャンスだ！', 'cyan', 1000, 4);
        }
        break;
      }
      case 'kill': {
        AUDIO.sfx('kill', { far: !(ev.by === APP.localId) });
        spawnBurstWorld(ev.x, ev.y, ['#ffffff', '#b4f57c', '#5fd45d', '#ffe27a'], 9, 40, 100, { life: 0.38 });
        spawnRing(ev.x, ev.y, 5, 22, '#ffe27a', 0.28, 0.55);
        break;
      }
      case 'orb': {
        if (ev.by === APP.localId) AUDIO.sfx('orb', { val: ev.val });
        const b = toBuf(ev.x, ev.y);
        if (fx) {
          spawnBurstBuf(b.x, b.y - 4, ev.kind === 'goblin' ? ['#ffe27a', '#ffb84d', '#ffffff'] : ['#8ff6ff', '#3fc9ee', '#ffffff'], 3, 16, 42, { life: 0.26, grav: -30 });
        }
        break;
      }
      case 'hang': {
        AUDIO.sfx('hang', { far: !local });
        const kneeX = (ev.nx || 0), kneeY = (ev.ny || 0);
        spawnBurstWorld(ev.x, ev.y, ['#ffe27a', '#ffffff', '#c9b483', pal.q], 10, 26, 74, { life: 0.46, dir: Math.atan2(-kneeY, -kneeX), spread: 1.15, up: -10, grav: 90 });
        spawnSmokeWorld(ev.x, ev.y, 3, { dir: Math.atan2(-kneeY, -kneeX), pow: 100, alpha: 0.5, colors: ['#ffffff', '#e9e3d5', '#c9b483'] });
        spawnRing(ev.x, ev.y, 4, 24, '#ffe27a', 0.36, 0.9);
        if (fx) fx.shake = Math.max(fx.shake, local ? 2.0 : 0.7);
        if (local) showBanner('HOLD ON!', '角で踏みとどまった！ 追撃を1.35秒耐えれば戻れる！', 'gold', 1350, 5);
        break;
      }
      case 'hangBreak': {
        AUDIO.sfx('hangBreak', { far: !local });
        spawnBurstWorld(ev.x, ev.y, ['#ffffff', '#c9b483', '#7a6d62', '#ffe27a'], 12, 36, 96, { life: 0.5, up: -24, grav: 120 });
        spawnRing(ev.x, ev.y, 4, 30, '#ff8a5c', 0.4, 0.9);
        if (fx) fx.shake = Math.max(fx.shake, 2.2);
        break;
      }
      case 'climb': {
        AUDIO.sfx('climb', { far: !local });
        spawnBurstWorld(ev.x, ev.y, ['#8ff3ff', '#ffffff', '#ffe27a'], 6, 18, 44, { life: 0.36, grav: -18 });
        break;
      }
      case 'recover': {
        AUDIO.sfx('recover', { far: !local });
        spawnRing(ev.x, ev.y, 4, 28, '#8ff3ff', 0.42, 0.55);
        spawnBurstWorld(ev.x, ev.y, ['#ffffff', '#8ff3ff', '#ffe27a'], 9, 24, 64, { life: 0.44, up: -18, grav: 10 });
        if (local) showBanner('RECOVERED!', '踏みとどまって、戻れた！', 'cyan', 1300, 5);
        break;
      }
      case 'levelup': {
        AUDIO.sfx('levelup', { far: !local });
        // Golden pillar rising from the feet + drifting golden particles.
        spawnPillarWorld(ev.x, ev.y, '#ffe27a', { style: 'level', color2: '#fff6c2', life: 0.95, height: 80, width: 24 });
        spawnRing(ev.x, ev.y, 6, 40, '#ffe27a', 0.6, 0.55);
        spawnRing(ev.x, ev.y, 2, 54, '#8ff3ff', 0.75, 0.55);
        spawnBurstWorld(ev.x, ev.y, ['#ffe27a', '#fff3b0', '#ffd35c', '#ffffff', '#8ff3ff'], 22, 24, 78, { life: 0.78, up: -48, grav: -24, bigChance: 0.38 });
        if (local) {
          APP.upgradeReadyAt = nowMs() + 900;
          showBanner('LEVEL UP!', 'Lv.' + ev.level + ' — 金色の力が満ちる！ 強化を選ぼう！', 'gold', 1600, 2);
        }
        break;
      }
      case 'upgrade': {
        AUDIO.sfx('upgrade', { far: !local });
        const def = (GAME.UPGRADES || []).find((u) => u.key === ev.key);
        const col = def ? def.color : '#ffe27a';
        spawnRing(ev.x, ev.y, 4, 26, col, 0.36, 0.55);
        spawnSparksWorld(ev.x, ev.y, { count: 10, pow: 150, colors: [col, '#ffffff', '#ffe27a'], speed: 0.9 });
        if (local && def) toast(def.label + 'アップ！');
        break;
      }
      case 'finalFall': {
        // Brief slow-motion zoom for the match-winning knockout.
        const view = currentView();
        const alive = view && view.players ? view.players[ev.aliveId] : null;
        APP.cinematic = { t: 0, dur: 1.25, focusId: ev.aliveId || '', wx: alive ? alive.x : ev.x, wy: alive ? alive.y : ev.y, zoom: 1.17 };
        APP.finaleSeen = true;
        AUDIO.setBgmMode('finale');
        break;
      }
      case 'shatter': {
        if (fx) {
          fx.shake = 4.6; fx.flash = 0.9; fx.flashColor = '#e8fdff';
          const V = ART.getStage().V;
          if (V) {
            fx.rings.push({ x: V.cx, y: V.cy, r0: 12 * V.sc, r1: 178 * V.sc, color: '#d8fcff', life: 0.55, max: 0.55, squash: 0.94 });
            fx.rings.push({ x: V.cx, y: V.cy, r0: 4, r1: 132 * V.sc, color: '#ffe27a', life: 0.75, max: 0.75, squash: 0.94 });
            const fr = 104.5 * V.sc;
            const rnd = GLCG((Date.now() & 0xffff) + 17);
            for (let k = 0; k < 8; k++) {
              const a = k * TAU / 8 + Math.PI / 8;
              const px0 = V.cx + Math.cos(a) * fr, py0 = V.cy + Math.sin(a) * fr;
              for (let i = 0; i < 11; i++) {
                const aa = a + (rnd() - 0.5) * 1.5;
                const sp = 28 + rnd() * 92;
                fx.shards.push({
                  x: px0 + (rnd() - 0.5) * 8, y: py0 + (rnd() - 0.5) * 8,
                  vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp * 0.75 - (20 + rnd() * 46),
                  life: 0.7 + rnd() * 0.9, grav: 150 + rnd() * 80,
                  kind: i % 3 === 0 ? 'stone' : 'rune', color: i % 2 ? '#ffe27a' : '#6ff1ff',
                });
              }
            }
            for (let i = 0; i < 34; i++) {
              const a = rnd() * TAU; const rad = Math.sqrt(rnd()) * fr;
              spawnBurstBuf(V.cx + Math.cos(a) * rad, V.cy + Math.sin(a) * rad, ['#6ff1ff', '#ffe27a', '#ffffff', '#9af4ff'], 1, 40, 130, { life: 0.75, grav: 40 });
            }
          }
        }
        AUDIO.sfx('shatter');
        AUDIO.voice('shatter');
        showBanner('SKYFALL!', 'ルーンの柵が砕けた！ 場外へはじき飛ばせ！', 'sky', 2900, 5);
        break;
      }
      case 'blast': {
        spawnRing(ev.x, ev.y, 3, 28, '#ffe27a', 0.42, 0.62);
        spawnSmokeWorld(ev.x, ev.y, 4, { dir: Math.atan2(ev.y, ev.x), spread: 0.8, pow: 170, alpha: 0.55, colors: ['#ffffff', '#fff3c9', '#ffd35c'] });
        spawnBurstWorld(ev.x, ev.y, ['#ffffff', '#ffe27a', pal.q], 7, 50, 116, { life: 0.38, dir: Math.atan2(ev.y, ev.x), spread: 1.6 });
        if (local) { AUDIO.sfx('blast'); if (fx) fx.shake = Math.max(fx.shake, 2.6); }
        break;
      }
      case 'fall': {
        AUDIO.sfx('fall', { far: !local });
        // Color-matched light pillar at the rim + scattered pixel debris.
        spawnPillarWorld(ev.x, ev.y, pal.p, { style: 'fall', color2: pal.q, life: 0.85, height: 92, width: 13 });
        spawnDebrisWorld(ev.x, ev.y, [pal.p, pal.q, pal.r, '#ffffff'], 18, { spMin: 26, spMax: 94, up: 26, life: 0.72, grav: 175 });
        spawnSmokeWorld(ev.x, ev.y, 4, { pow: ev.pow || 130, alpha: 0.55, colors: ['#ffffff', '#edf4ff', pal.q] });
        spawnBurstWorld(ev.x, ev.y, [pal.q, pal.p, '#ffffff', '#ffe27a'], 9, 24, 76, { life: 0.5, up: -44, grav: 40 });
        spawnRing(ev.x, ev.y, 4, 26, pal.q, 0.4, 0.9);
        if (local) {
          showBanner('FALL!', 'ストックを1つ失った… 魔法陣から復帰する！', 'red', 1600, 5);
          AUDIO.voice('respawn');
          if (fx) fx.shake = Math.max(fx.shake, 2.4);
        }
        break;
      }
      case 'bash': {
        // Smash-style off-screen BASHOO burst: delayed whoosh/pop + comic FX at the exit point
        AUDIO.sfx('bash', { far: !local });
        const V = ART.getStage().V;
        if (V && ART.fallPath) {
          const ep = ART.fallPath(V, ev.dx || 1, ev.dy || 0);
          const bp = ART.fallBurstPoint ? ART.fallBurstPoint(V, ep) : { x: clamp(ep.ex, 12, V.Bw - 12), y: clamp(ep.ey, 16, V.Bh - 16) };
          const bx = bp.x, by = bp.y;
          const bpow = clamp(ev.pow || 150, 100, 400);
          spawnBurstBuf(bx, by, ['#ffffff', '#ffe27a', pal.q, pal.p, '#ff9b4a'], Math.round(14 + bpow / 28), 40, 155, { life: 0.5, dir: Math.atan2(ep.vy, ep.vx), spread: 3.0, grav: 20, bigChance: 0.45 });
          if (fx) {
            fx.rings.push({ x: bx, y: by, r0: 3, r1: 26, color: '#ffffff', life: 0.22, max: 0.22, squash: 1 });
            fx.rings.push({ x: bx, y: by, r0: 4, r1: 38, color: '#ffe27a', life: 0.32, max: 0.32, squash: 1 });
            fx.rings.push({ x: bx, y: by, r0: 6, r1: 52, color: pal.q, life: 0.42, max: 0.42, squash: 1 });
            if (fx.rings.length > 24) fx.rings.splice(0, fx.rings.length - 24);
            if (ev.id === APP.localId) fx.shake = Math.max(fx.shake, 2.2);
          }
        }
        break;
      }
      case 'rimWarn': {
        AUDIO.sfx('rimWarn', { far: true });
        break;
      }
      case 'rimCollapse': {
        AUDIO.sfx('rimCollapse');
        if (fx) fx.shake = Math.max(fx.shake, 2.6);
        spawnRing(ev.x, ev.y, 4, 44, '#ff7a4a', 0.45, 0.7);
        spawnSmokeWorld(ev.x, ev.y, 7, { pow: 220, alpha: 0.58, colors: ['#ffffff', '#e6dfd2', '#c9b483', '#7a6d62'] });
        spawnDebrisWorld(ev.x, ev.y, ['#5b4a72', '#7f6a92', '#ff7a4a', '#ffd35c', '#ffffff'], 22, { spMin: 30, spMax: 112, up: 18, life: 0.8, grav: 185 });
        spawnSparksWorld(ev.x, ev.y, { count: 12, pow: 260, colors: ['#ff7a4a', '#ffd35c', '#ffffff'], speed: 1.0 });
        break;
      }
      case 'circle': {
        AUDIO.sfx('circle', { far: !local });
        spawnRing(ev.x, ev.y, 3, 26, pal.q, 0.5, 0.55);
        spawnBurstWorld(ev.x, ev.y, ['#8ff3ff', '#ffe27a', '#ffffff'], 10, 16, 46, { life: 0.7, up: -40, grav: -20 });
        break;
      }
      case 'dropStart': {
        spawnBurstWorld(ev.x, ev.y, ['#ffffff', pal.q, '#ffe27a'], 8, 20, 60, { life: 0.5, up: -50, grav: 20 });
        break;
      }
      case 'land': {
        AUDIO.sfx('land', { far: !local });
        spawnRing(ev.x, ev.y, 4, 34, '#bff7ff', 0.45, 0.55);
        spawnRing(ev.x, ev.y, 2, 24, '#ffe27a', 0.5, 0.55);
        spawnBurstWorld(ev.x, ev.y, ['#ffffff', '#bff7ff', '#ffe27a'], 12, 35, 90, { life: 0.46 });
        if (local) {
          showBanner('INVINCIBLE!', '無敵バリアで復帰！ 3秒間は弾き返す！', 'cyan', 1500, 3);
          if (fx) fx.shake = Math.max(fx.shake, 1.8);
        }
        break;
      }
      case 'shieldOn': {
        if (local) AUDIO.sfx('shieldOn');
        if (fx) fx.flash = Math.max(fx.flash, local ? 0.2 : 0.08);
        break;
      }
      case 'spawn': {
        AUDIO.sfx('spawn', { far: true });
        spawnRing(ev.x, ev.y, 2, 14, '#c9a0ff', 0.34, 0.55);
        spawnBurstWorld(ev.x, ev.y, ['#c9a0ff', '#8ff3ff', '#ffffff'], 4, 12, 34, { life: 0.34, up: -20, grav: 0 });
        break;
      }
      case 'mattack': {
        AUDIO.sfx('mattack', { far: true });
        if (ev.dir != null) spawnBurstWorld(ev.x, ev.y, ['#b4f57c', '#ffffff'], 3, 20, 44, { life: 0.24, dir: ev.dir, spread: 1.0 });
        break;
      }
      case 'goblinWind': {
        AUDIO.sfx('wound', { far: true });
        const b = toBuf(ev.x, ev.y);
        if (fx) spawnBurstBuf(b.x, b.y - 28, ['#ffe27a', '#ffffff'], 3, 10, 26, { life: 0.3, grav: -20 });
        break;
      }
      case 'goblinThrust': {
        AUDIO.sfx('thrust', { far: true });
        if (ev.dir != null) spawnBurstWorld(ev.x, ev.y, ['#ffffff', '#ffe27a'], 4, 30, 70, { life: 0.25, dir: ev.dir, spread: 0.5 });
        break;
      }
      case 'mfall': {
        AUDIO.sfx('mfall', { far: true });
        spawnBurstWorld(ev.x, ev.y, ['#b4f57c', '#ffffff', '#6fd45d'], 6, 25, 70, { life: 0.5, up: -30 });
        break;
      }
      case 'elim': {
        if (local) {
          showBanner('STOCK OUT', NET.mode === 'solo' ? '最後まで観戦するか、すぐリトライしよう' : '観戦モード — 最後の騎士を見届けよう', 'red', 2000, 4);
          if (NET.mode === 'solo') {
            showSoloOut();
          } else {
            $('spectate-tag').classList.remove('hidden');
          }
        }
        break;
      }
      case 'win': {
        AUDIO.sfx('win');
        AUDIO.voice('win');
        AUDIO.pauseBgm();
        APP.resultPending = { at: nowMs() + 1300 };
        const wname = ev.name || '騎士';
        if (local) showBanner('WINNER!', '天空の覇者は ' + wname + ' だ！', 'gold', 1800, 6);
        else showBanner('GAME OVER', '優勝は ' + wname + '！', 'gold', 1800, 6);
        resetInput();
        hideUpgradeOverlay();
        hideSoloOut();
        break;
      }
      default: break;
    }
  }

  function GLCG(seed) {
    let s = seed >>> 0;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }

  // =========================================================================
  // overlays
  // =========================================================================
  // =========================================================================
  // Result screen celebration particle background (pixel-art fireworks/confetti)
  // =========================================================================
  const RESULT_FX = {
    canvas: null, ctx: null, W: 0, H: 0, scale: 3, active: false, mode: 'win',
    confetti: [], sparks: [], rings: [], stars: [], t: 0, burstT: 0, sideT: 0,
  };
  const RESULT_COLORS = ['#ffe27a', '#ffd35c', '#fff3b0', '#8ff3ff', '#5fe3ff', '#ffffff', '#ff8fb3', '#ffb347', '#c9a0ff'];
  const RESULT_WARM = ['#ffe27a', '#ffd35c', '#fff3b0', '#ffb347', '#ffffff'];
  const RESULT_COOL = ['#8ff3ff', '#5fe3ff', '#ffffff', '#c9a0ff', '#ff8fb3'];
  const RESULT_LOSE = ['#7b96be', '#9ab1d2', '#c4d4ea', '#5f7aa6', '#dce8fb'];

  function resizeResultFx() {
    const fx = RESULT_FX;
    const c = fx.canvas || (fx.canvas = $('result-fx'));
    if (!c) return;
    fx.scale = window.innerWidth < 600 ? 3 : 4;
    const W = Math.max(48, Math.ceil(window.innerWidth / fx.scale));
    const H = Math.max(64, Math.ceil(window.innerHeight / fx.scale));
    if (W === fx.W && H === fx.H && fx.ctx) return;
    fx.W = W; fx.H = H;
    c.width = W; c.height = H;
    fx.ctx = c.getContext('2d');
    if (fx.ctx) fx.ctx.imageSmoothingEnabled = false;
    if (fx.active) seedResultFx(fx.mode === 'win');
  }

  function makeConfetti(win, spreadY) {
    const fx = RESULT_FX, W = fx.W, H = fx.H;
    const pal = win ? RESULT_COLORS : RESULT_LOSE;
    return {
      x: Math.random() * W,
      y: spreadY ? Math.random() * H : -2 - Math.random() * H * 0.32,
      vx: (Math.random() - 0.5) * (win ? 9 : 2.2),
      vy: win ? 13 + Math.random() * 18 : 2.4 + Math.random() * 4.6,
      color: pal[Math.floor(Math.random() * pal.length)],
      phase: Math.random() * TAU,
      sway: win ? 3.5 + Math.random() * 8 : 1.4 + Math.random() * 2.8,
      spin: (Math.random() - 0.5) * (win ? 13 : 4),
      long: Math.random() < 0.34,
      big: win && Math.random() < 0.18,
      kind: win ? 'confetti' : 'mote',
    };
  }

  function spawnResultBurst(x, y, colors, count, big) {
    const fx = RESULT_FX, W = fx.W, H = fx.H;
    fx.rings.push({ x: x, y: y, r: big ? 4 : 2.5, vr: big ? 24 : 18, life: 0.55, max: 0.55, color: colors[0] });
    if (big) fx.rings.push({ x: x, y: y, r: 2, vr: 13, life: 0.45, max: 0.45, color: '#ffffff' });
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = (big ? 14 : 11) + Math.random() * (big ? 22 : 17);
      const life = 0.52 + Math.random() * 0.58;
      fx.sparks.push({
        x: x, y: y, px: x, py: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: life, max: life, color: colors[Math.floor(Math.random() * colors.length)],
        size: (big && Math.random() < 0.25) || Math.random() < 0.12 ? 2 : 1,
        grav: 9 + Math.random() * 9,
      });
    }
    fx.sparks.push({ x: x, y: y, px: x, py: y, vx: 0, vy: 0, life: 0.18, max: 0.18, color: '#ffffff', size: 3, grav: 0 });
    if (fx.sparks.length > 420) fx.sparks.splice(0, fx.sparks.length - 420);
  }

  function seedResultFx(win) {
    const fx = RESULT_FX, W = fx.W, H = fx.H;
    fx.confetti.length = 0; fx.sparks.length = 0; fx.rings.length = 0; fx.stars.length = 0;
    fx.t = 0; fx.burstT = 0.26; fx.sideT = 0.65;
    if (win) {
      const n = Math.min(225, Math.round((W * H) / 560) + 95);
      for (let i = 0; i < n; i++) fx.confetti.push(makeConfetti(true, true));
      const starN = Math.min(32, 14 + Math.round((W * H) / 6500));
      for (let i = 0; i < starN; i++) {
        fx.stars.push({
          x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 2.4,
          phase: Math.random() * TAU, speed: 1.8 + Math.random() * 3.2, r: 1 + Math.floor(Math.random() * 2.4),
          color: Math.random() < 0.5 ? '#ffe27a' : (Math.random() < 0.5 ? '#8ff3ff' : '#ffffff'),
        });
      }
      spawnResultBurst(W * 0.16, H * 0.2, RESULT_WARM, 32, true);
      spawnResultBurst(W * 0.84, H * 0.24, RESULT_COOL, 30, true);
      spawnResultBurst(W * 0.5, H * 0.1, RESULT_COLORS, 26, false);
      spawnResultBurst(W * 0.11, H * 0.76, RESULT_WARM, 24, true);
      spawnResultBurst(W * 0.89, H * 0.8, RESULT_COOL, 24, true);
    } else {
      for (let i = 0; i < 38; i++) fx.confetti.push(makeConfetti(false, true));
      for (let i = 0; i < 10; i++) {
        fx.stars.push({
          x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 1.4, vy: 1 + Math.random() * 1.6,
          phase: Math.random() * TAU, speed: 1.2 + Math.random() * 1.8, r: 1 + Math.floor(Math.random() * 1.6),
          color: Math.random() < 0.5 ? '#a9bdd9' : '#dce8fb',
        });
      }
    }
  }

  function startResultFx(localWin) {
    const fx = RESULT_FX;
    const win = !!localWin;
    fx.active = false;
    fx.mode = win ? 'win' : 'lose';
    resizeResultFx();
    if (!fx.ctx) return;
    seedResultFx(win);
    fx.active = true;
    drawResultFx();
  }

  function stopResultFx() {
    const fx = RESULT_FX;
    if (!fx.active && !fx.ctx) return;
    fx.active = false;
    fx.confetti.length = 0; fx.sparks.length = 0; fx.rings.length = 0; fx.stars.length = 0;
    if (fx.ctx && fx.canvas) fx.ctx.clearRect(0, 0, fx.W, fx.H);
  }

  function updateResultFx(dt) {
    const fx = RESULT_FX;
    if (!fx.active || !fx.ctx) return;
    dt = Math.min(0.05, Math.max(0, dt || 0));
    fx.t += dt;
    const win = fx.mode === 'win', W = fx.W, H = fx.H;
    // confetti / drifting motes
    const target = win ? Math.min(225, Math.round((W * H) / 560) + 95) : 38;
    for (let i = 0; i < fx.confetti.length; i++) {
      const p = fx.confetti[i];
      p.phase += p.spin * dt;
      p.x += (p.vx + Math.sin(p.phase) * p.sway) * dt;
      p.y += p.vy * dt;
      if (win) {
        if (p.y > H + 3 || p.x < -10 || p.x > W + 10) {
          fx.confetti[i] = makeConfetti(true, false);
          fx.confetti[i].x = Math.random() * W;
        }
      } else {
        p.x += Math.sin(p.phase * 0.6) * 2 * dt;
        if (p.y > H + 2) fx.confetti[i] = makeConfetti(false, false);
      }
    }
    let guard = 0;
    while (fx.confetti.length < target && guard++ < 8) fx.confetti.push(makeConfetti(win, !win));
    // twinkling stars drift slowly
    for (const s of fx.stars) {
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.x < -4) s.x = W + 4; else if (s.x > W + 4) s.x = -4;
      if (s.y < -4) s.y = H + 4; else if (s.y > H + 4) s.y = -4;
    }
    // firework sparks
    for (let i = fx.sparks.length - 1; i >= 0; i--) {
      const p = fx.sparks[i];
      p.life -= dt;
      if (p.life <= 0) { fx.sparks.splice(i, 1); continue; }
      p.px = p.x; p.py = p.y;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += (p.grav || 0) * dt;
      const d = Math.exp(-1.15 * dt);
      p.vx *= d; p.vy *= d;
      if (p.y > H + 8) p.life = 0;
    }
    // expanding pixel rings
    for (let i = fx.rings.length - 1; i >= 0; i--) {
      const r = fx.rings[i];
      r.life -= dt;
      if (r.life <= 0) { fx.rings.splice(i, 1); continue; }
      r.r += r.vr * dt;
    }
    if (win) {
      fx.burstT -= dt;
      if (fx.burstT <= 0) {
        fx.burstT = 0.22 + Math.random() * 0.2;
        const m = Math.random();
        let x, y;
        if (m < 0.44) { x = W * (0.08 + Math.random() * 0.84); y = H * (0.05 + Math.random() * 0.17); }
        else if (m < 0.78) {
          x = Math.random() < 0.5 ? W * (0.04 + Math.random() * 0.15) : W * (0.81 + Math.random() * 0.15);
          y = H * (0.16 + Math.random() * 0.62);
        } else { x = W * (0.1 + Math.random() * 0.8); y = H * (0.82 + Math.random() * 0.11); }
        const big = Math.random() < 0.36;
        const pal = Math.random() < 0.36 ? RESULT_COOL : (Math.random() < 0.5 ? RESULT_WARM : RESULT_COLORS);
        spawnResultBurst(x, y, pal, big ? 34 : 21 + Math.floor(Math.random() * 8), big);
      }
      fx.sideT -= dt;
      if (fx.sideT <= 0) {
        fx.sideT = 1.25 + Math.random() * 0.7;
        const side = Math.random() < 0.5 ? 0 : W;
        for (let k = 0; k < 6; k++) {
          const p = makeConfetti(true, false);
          p.x = side + (Math.random() - 0.5) * 12;
          p.y = H * (0.1 + Math.random() * 0.18);
          p.vy *= 0.62; p.sway += 4;
          fx.confetti.push(p);
        }
        if (fx.confetti.length > 235) fx.confetti.splice(0, fx.confetti.length - 235);
      }
    }
  }

  function drawResultFx() {
    const fx = RESULT_FX, ctx = fx.ctx;
    if (!fx.active || !ctx) return;
    const W = fx.W, H = fx.H, t = fx.t, win = fx.mode === 'win';
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    // sweeping sunburst rays behind the victory logo
    if (win) {
      const cx = W * 0.5, cy = H * 0.36;
      const maxR = Math.hypot(W, H) * 0.82;
      for (let layer = 0; layer < 2; layer++) {
        const n = layer === 0 ? 13 : 10;
        const rot = t * (layer === 0 ? 0.13 : -0.095) + layer * 0.7;
        ctx.globalAlpha = (layer === 0 ? 0.135 : 0.085) + 0.032 * Math.sin(t * 1.7 + layer * 1.8);
        ctx.fillStyle = layer === 0 ? '#ffd35c' : '#7fe9ff';
        for (let i = 0; i < n; i++) {
          const a = rot + i * TAU / n;
          const spread = layer === 0 ? 0.19 : 0.115;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
          ctx.lineTo(cx + Math.cos(a + spread) * maxR, cy + Math.sin(a + spread) * maxR);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    // pixel rings
    for (const r of fx.rings) {
      const k = clamp(r.life / r.max, 0, 1);
      ctx.globalAlpha = Math.pow(k, 0.8);
      ctx.fillStyle = r.color;
      const steps = Math.max(12, Math.round(r.r * 2.6));
      for (let i = 0; i < steps; i += 2) {
        if ((i + Math.floor(t * 14)) % 4 === 0) continue;
        const a = (i / steps) * TAU;
        ctx.fillRect(Math.round(r.x + Math.cos(a) * r.r), Math.round(r.y + Math.sin(a) * r.r), 1, 1);
      }
    }
    // firework sparks with short pixel trails
    for (const p of fx.sparks) {
      const k = clamp(p.life / p.max, 0, 1);
      const alpha = clamp(Math.pow(k, 0.65) * 1.25, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const x = Math.round(p.x), y = Math.round(p.y);
      if (p.size >= 2) {
        ctx.fillRect(x - 1, y - 1, 2, 2);
        ctx.fillRect(Math.round(p.px), Math.round(p.py), 1, 1);
        if (k > 0.55) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); }
      } else {
        ctx.fillRect(x, y, 1, 1);
        ctx.fillRect(Math.round(p.px), Math.round(p.py), 1, 1);
        ctx.globalAlpha = alpha * 0.6;
        ctx.fillRect(Math.round(p.x - p.vx * 0.05), Math.round(p.y - p.vy * 0.05), 1, 1);
        if (k > 0.62) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); }
      }
    }
    // twinkling star glints
    for (const s of fx.stars) {
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * s.speed + s.phase));
      ctx.globalAlpha = win ? tw : tw * 0.42;
      ctx.fillStyle = s.color;
      const x = Math.round(s.x), y = Math.round(s.y), r = s.r;
      ctx.fillRect(x - r, y, 1, 1); ctx.fillRect(x + r, y, 1, 1);
      ctx.fillRect(x, y - r, 1, 1); ctx.fillRect(x, y + r, 1, 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, 1, 1);
    }
    // confetti ribbons / slow motes
    for (const p of fx.confetti) {
      const x = Math.round(p.x), y = Math.round(p.y);
      ctx.globalAlpha = p.kind === 'mote' ? 0.58 : 0.94;
      ctx.fillStyle = p.color;
      if (p.kind === 'mote') {
        ctx.fillRect(x, y, 1, 1);
        if (p.big) { ctx.fillRect(x + 1, y, 1, 1); ctx.fillRect(x, y + 1, 1, 1); }
      } else {
        const flip = Math.sin(p.phase * 1.6) > 0;
        if (p.big) {
          if (flip) { ctx.fillRect(x, y, 3, 2); ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); }
          else { ctx.fillRect(x, y, 2, 3); ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); }
        } else if (p.long) {
          if (flip) { ctx.fillRect(x, y, 3, 1); ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); }
          else { ctx.fillRect(x, y, 1, 3); ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); }
        } else {
          ctx.fillRect(x, y, flip ? 2 : 1, flip ? 1 : 2);
          if (Math.sin(p.phase * 2.1) > 0.7) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, 1, 1); }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function hideUpgradeOverlay() {
    const ov = $('overlay-upgrade');
    if (ov) ov.classList.add('hidden');
    APP.upgradeOpen = false;
  }
  function hideSoloOut() {
    const ov = $('overlay-solo-out');
    if (ov) ov.classList.add('hidden');
    APP.soloOutOpen = false;
  }
  function showSoloOut() {
    hideUpgradeOverlay();
    hideBanner();
    APP.soloOutOpen = true;
    APP.soloOutWatch = false;
    const tag = $('spectate-tag'); if (tag) tag.classList.add('hidden');
    const ctrl = $('controls'); if (ctrl) ctrl.classList.add('hidden');
    const ov = $('overlay-solo-out'); if (ov) ov.classList.remove('hidden');
    resetInput();
  }
  function hideOverlays() {
    ['overlay-pause', 'overlay-result', 'overlay-message', 'overlay-solo-out', 'overlay-upgrade'].forEach((id) => {
      const e = $(id); if (e) e.classList.add('hidden');
    });
    stopResultFx();
    APP.upgradeOpen = false;
    APP.soloOutOpen = false;
  }
  function showUpgradeOverlay(me, sig) {
    const wrap = $('upgrade-choices');
    if (!wrap) return;
    wrap.textContent = '';
    const defs = GAME.UPGRADES || [];
    const sub = $('upgrade-sub');
    if (sub) sub.textContent = NET.mode === 'solo' ? '選んで強化しよう（選択中は一時停止）' : '選んで強化しよう';
    (me.upOptions || []).forEach((key, idx) => {
      const def = defs.find((u) => u.key === key) || { label: key, desc: '', color: '#ffe27a' };
      const btn = el('button', 'btn upgrade-btn');
      btn.type = 'button';
      btn.dataset.key = key;
      const ico = el('img', 'up-ico');
      ico.src = 'assets/ui/ico_' + key + '.svg';
      ico.alt = '';
      ico.setAttribute('aria-hidden', 'true');
      ico.draggable = false;
      btn.appendChild(ico);
      const body = el('span', 'up-body');
      const cur = (me.up && me.up[key]) || 0;
      body.appendChild(el('span', 'up-title', def.label + (cur > 0 ? '  +' + cur : '')));
      body.appendChild(el('span', 'up-desc', def.desc));
      btn.appendChild(body);
      btn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        chooseUpgrade(idx);
      });
      wrap.appendChild(btn);
    });
    APP.upgradeOpen = true;
    APP.upgradeSig = sig;
    const ov = $('overlay-upgrade');
    if (ov) ov.classList.remove('hidden');
  }
  function chooseUpgrade(idx) {
    INPUT.upPick = idx;
    INPUT.upPickSeq = (INPUT.upPickSeq | 0) + 1;
    APP.upgradeChosenSig = APP.upgradeSig || '';
    AUDIO.unlock(); AUDIO.sfx('upgrade');
    hideUpgradeOverlay();
  }
  function syncUpgradeOverlay(now) {
    const view = currentView();
    const me = view && view.players ? view.players[APP.localId] : null;
    const pending = !!(me && me.state === 'normal' && (me.upPending || 0) > 0 && me.upOptions && me.upOptions.length);
    const sig = pending ? me.upOptions.join(',') + ':' + me.upPending : '';
    if (!pending) {
      APP.upgradeChosenSig = '';
      if (APP.upgradeOpen) hideUpgradeOverlay();
      return;
    }
    if (APP.upgradeChosenSig === sig) {
      if (APP.upgradeOpen) hideUpgradeOverlay();
      return;
    }
    if (APP.resultShown || APP.hostLost || APP.soloOutOpen) return;
    if (now < (APP.upgradeReadyAt || 0)) {
      if (APP.upgradeOpen) hideUpgradeOverlay();
      return;
    }
    if (!APP.upgradeOpen || APP.upgradeSig !== sig) showUpgradeOverlay(me, sig);
  }

  function updatePauseOverlay() {
    const show = APP.phase === 'playing' && !APP.resultShown && !APP.hostLost && isPaused();
    const ov = $('overlay-pause');
    ov.classList.toggle('hidden', !show);
    if (!show) return;
    const hostSide = isHostAuthority();
    if (hostSide) {
      setText($('pause-title'), '一時停止');
      setText($('pause-sub'), 'ひと息ついて、また戦おう。');
      setText($('btn-resume'), 'つづける');
    } else if (APP.guestPausedRemote) {
      setText($('pause-title'), '一時停止中');
      setText($('pause-sub'), APP.resumeRequested ? '再開をホストにリクエスト中…' : 'ホストがゲームを止めているよ。「つづける」で再開をお願いしよう。');
      setText($('btn-resume'), APP.resumeRequested ? '再開待ち…' : 'つづける');
    } else {
      setText($('pause-title'), '一時停止');
      setText($('pause-sub'), '画面が離れたので止めたよ。準備ができたら再開しよう。');
      setText($('btn-resume'), 'つづける');
    }
    setText($('btn-pause-leave'), NET.mode === 'host' ? '部屋を出る' : '退出する');
    updateMuteUI();
  }

  function requestPause() {
    if (APP.phase !== 'playing' || APP.resultShown || APP.hostLost) return;
    resetInput();
    if (isHostAuthority()) {
      if (APP.G && APP.G.phase === 'over') return;
      if (!APP.hostPaused) setHostPaused(true, 'user');
    } else {
      if (APP.guestPausedRemote) return;
      APP.localPaused = true; APP.resumeRequested = false;
      guestPauseReq(true);
      updatePauseOverlay();
    }
  }

  function setHostPaused(on, by) {
    if (!isHostAuthority() || !APP.G) return;
    if (on && APP.G.phase === 'over') return;
    APP.hostPaused = !!on;
    APP.G.paused = !!on;
    if (NET.mode === 'host') NET.sendPause(!!on, by || 'host');
    updatePauseOverlay();
    if (on) AUDIO.pauseBgm();
    else {
      AUDIO.resumeBgm();
      if (NET.mode === 'host') NET.sendState(GAME.snapshot(APP.G));
    }
  }

  function resumeGame() {
    AUDIO.unlock();
    if (isHostAuthority()) {
      if (APP.hostPaused) setHostPaused(false, 'user');
      return;
    }
    if (!isGuest()) return;
    APP.localPaused = false;
    if (APP.guestPausedRemote) {
      if (!APP.resumeRequested) { APP.resumeRequested = true; guestPauseReq(false); }
      updatePauseOverlay();
    } else {
      APP.resumeRequested = false;
      updatePauseOverlay();
      AUDIO.resumeBgm();
    }
  }

  function guestPauseReq(on) {
    if (NET.hostConn && NET.hostConn.open) {
      try { NET.hostConn.send({ t: 'pauseReq', on: !!on }); } catch (e) {}
    }
  }

  function showMessageOverlay(title, text) {
    setText($('msg-title'), title);
    setText($('msg-text'), text);
    $('overlay-message').classList.remove('hidden');
  }

  function maybeShowResult(now) {
    if (APP.phase !== 'playing' || APP.resultShown || APP.hostLost) return;
    const view = currentView();
    if (!view) return;
    if (view.phase === 'over') {
      if (!APP.resultPending) APP.resultPending = { at: now + 700 };
      if (now >= APP.resultPending.at) showResultOverlay(view);
      return;
    }
    if (APP.resultPending && now >= APP.resultPending.at + 1500) {
      // never let a lost state packet keep the result hidden forever
      showResultOverlay(view);
    }
  }

  function showResultOverlay(view) {
    APP.resultShown = true;
    APP.resultPending = null;
    resetInput();
    hideBanner();
    updatePauseOverlay();
    $('overlay-pause').classList.add('hidden');
    hideUpgradeOverlay();
    hideSoloOut();
    $('controls').classList.add('hidden');
    $('nametags').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('overlay-result').classList.remove('hidden');
    AUDIO.pauseBgm();
    AUDIO.setSlowmo(false);
    const winnerId = view.winner || (APP.resultPending && APP.resultPending.winner) || null;
    const ranked = GAME.rankPlayers(view);
    let winner = winnerId ? view.players[winnerId] : null;
    if (!winner && ranked.length) winner = ranked[0];
    if (!winner) winner = { id: '', name: '騎士', color: 0 };
    const localWin = winner.id === APP.localId;
    const card = document.querySelector('#overlay-result .result-card');
    if (card) {
      card.classList.toggle('is-victory', localWin);
      card.classList.toggle('is-defeat', !localWin);
    }
    const logo = $('result-logo');
    if (logo) {
      logo.hidden = false;
      logo.src = localWin ? 'assets/ui/victory_logo.svg' : 'assets/ui/defeat_logo.svg';
      logo.alt = localWin ? 'VICTORY' : 'DEFEAT';
    }
    setText($('result-kicker'), localWin ? 'VICTORY' : 'DEFEAT');
    setText($('result-winner'), winner.name);

    // Compact local stats line (rivals stay uncluttered).
    const localP = view.players ? view.players[APP.localId] : null;
    const subEl = $('result-sub');
    if (subEl) {
      subEl.textContent = '';
      if (localP) {
        const surv = Math.max(0, localP.surviveT || 0);
        const items = [
          ['撃破', localP.kos || 0],
          ['与ダメ', Math.round(localP.dmgDealt || 0)],
          ['被ダメ', Math.round(localP.dmgTaken || 0)],
          ['生存', Math.floor(surv / 60) + ':' + String(Math.floor(surv % 60)).padStart(2, '0')],
        ];
        subEl.appendChild(el('span', 'rstat-you', 'YOU'));
        items.forEach(([label, val]) => {
          subEl.appendChild(el('span', 'rsep', '・'));
          const sp = el('span', 'rstat-item');
          sp.append(label + ' ', el('b', '', String(val)));
          subEl.appendChild(sp);
        });
      }
    }

    const list = $('result-list');
    list.textContent = '';
    ranked.forEach((p, i) => {
      const li = el('li');
      if (p.id === winner.id) li.classList.add('is-winner');
      li.appendChild(el('span', 'rk', String(i + 1)));
      const chip = el('span', 'rchip');
      chip.style.setProperty('--c', palOf(p.color).p);
      li.appendChild(chip);
      li.appendChild(el('span', 'rname', p.name + (p.id === APP.localId ? ' (YOU)' : '')));
      const stocks = Math.max(0, p.stocks || 0);
      li.appendChild(el('span', 'rtag', '♥'.repeat(stocks) + '♡'.repeat(Math.max(0, 3 - stocks)) + ' Lv' + (p.level || 1)));
      list.appendChild(li);
    });

    const hostMode = NET.mode === 'host', solo = NET.mode === 'solo';
    $('btn-rematch').classList.toggle('hidden', !(hostMode || solo));
    $('btn-result-lobby').classList.toggle('hidden', !hostMode);
    $('btn-result-leave').classList.toggle('hidden', hostMode);
    setText($('btn-result-leave'), solo ? 'タイトルへ' : '退出する');
    setText($('result-note'), '');
    startResultFx(localWin);
  }

  // =========================================================================
  // screen switching & match lifecycle
  // =========================================================================
  function showTitle() {
    clearSmooth();
    APP.phase = 'title';
    APP.G = null; APP.view = null; APP.resultShown = false; APP.resultPending = null;
    APP.hostPaused = false; APP.localPaused = false; APP.guestPausedRemote = false; APP.resumeRequested = false;
    APP.hostLost = false; APP.lastCountdown = 30; APP.phaseMix = 0; APP.nightMix = 0;
    APP.hitstopT = 0; APP.cinematic = null; APP.finaleSeen = false; APP.slowFlag = false; APP.upgradeReadyAt = 0; APP.upgradeChosenSig = '';
    APP.titleStart = nowMs();
    resetInput(); hideBanner(); hideOverlays(); closeQrModal(); stopScanner();
    hideUpgradeOverlay(); hideSoloOut();
    AUDIO.resetBgmMode(); AUDIO.stopBgm();
    $('screen-title').classList.remove('hidden');
    $('screen-lobby').classList.add('hidden');
    $('hud').classList.add('hidden');
    $('controls').classList.add('hidden');
    $('nametags').classList.add('hidden');
    clearNametags();
    updateMuteUI();
  }

  function goTitle() {
    if (NET.mode !== 'solo' || NET.peer || NET.hostConn) NET.cleanupNet();
    showTitle();
    setJoinStatus('');
  }

  function showLobby() {
    clearSmooth();
    APP.phase = 'lobby';
    APP.resultShown = false; APP.resultPending = null;
    APP.hostPaused = false; APP.localPaused = false; APP.guestPausedRemote = false; APP.hostLost = false;
    APP.G = null; APP.view = null; APP.phaseMix = 0; APP.nightMix = 0;
    APP.hitstopT = 0; APP.cinematic = null; APP.finaleSeen = false; APP.slowFlag = false; APP.upgradeReadyAt = 0; APP.upgradeChosenSig = '';
    resetInput(); hideBanner(); hideOverlays(); stopScanner();
    hideUpgradeOverlay(); hideSoloOut();
    AUDIO.resetBgmMode(); AUDIO.stopBgm();
    $('screen-title').classList.add('hidden');
    $('screen-lobby').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('controls').classList.add('hidden');
    $('nametags').classList.add('hidden');
    clearNametags();
    renderLobby();
    setLobbyStatus('');
  }

  function beginCommonUI() {
    hideBanner(); hideOverlays();
    $('screen-title').classList.add('hidden');
    $('screen-lobby').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('controls').classList.remove('hidden');
    $('nametags').classList.remove('hidden');
    $('overlay-result').classList.add('hidden');
    $('overlay-pause').classList.add('hidden');
    $('overlay-message').classList.add('hidden');
    hideUpgradeOverlay(); hideSoloOut();
    $('spectate-tag').classList.add('hidden');
    APP.upgradeReadyAt = 0; APP.upgradeChosenSig = ''; APP.upgradeSig = '';
    APP.hitstopT = 0; APP.cinematic = null; APP.finaleSeen = false; APP.slowFlag = false;
    APP.soloOutWatch = false;
    APP.nightMix = 0;
    resetInput();
  }

  function beginMatchHost(G) {
    clearSmooth();
    APP.G = G;
    APP.localId = NET.mode === 'host' ? NET.myId : 'local';
    APP.phase = 'playing';
    APP.hostPaused = false; APP.localPaused = false; APP.guestPausedRemote = false;
    APP.hostLost = false; APP.resultShown = false; APP.resultPending = null;
    APP.lastCountdown = 30; APP.phaseMix = 0;
    APP.fx = ART.makeFx();
    INPUT.atkSeq = 0; INPUT.dashSeq = 0; INPUT.upPick = -1; INPUT.upPickSeq = 0;
    beginCommonUI();
    AUDIO.unlockPending = true;
    AUDIO.setBgmMode('battle');
    AUDIO.startBgm();
    showBanner('RUNE PHASE', '30秒しのいで、狩って、レベルを上げろ！', 'cyan', 2200, 2);
  }

  function enterMatchAsGuest(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') snapshot = { v: 1, time: 0, phase: 'rune', players: {}, playerOrder: [], monsters: [], orbs: [], skyfallT: 0, seed: 0, winner: null };
    // clone so host-provided state never shares references with the live view
    clearSmooth();
    APP.view = JSON.parse(JSON.stringify(snapshot));
    APP.viewSnapAt = nowMs();
    APP.localId = NET.myId;
    APP.phase = 'playing';
    APP.hostPaused = false; APP.localPaused = false; APP.guestPausedRemote = !!snapshot.paused; APP.resumeRequested = false;
    APP.hostLost = false; APP.resultShown = false; APP.resultPending = null;
    APP.phaseMix = (snapshot.phase === 'skyfall' || snapshot.phase === 'over') ? 1 : 0;
    APP.lastCountdown = snapshot.phase === 'rune' ? Math.ceil(Math.max(0, 30 - (snapshot.time || 0))) : -1;
    APP.fx = ART.makeFx();
    INPUT.atkSeq = 0; INPUT.dashSeq = 0; INPUT.upPick = -1; INPUT.upPickSeq = 0;
    beginCommonUI();
    initPredFrom(APP.view.players[APP.localId]);
    AUDIO.setBgmMode('battle');
    AUDIO.startBgm();
    if (snapshot.phase === 'rune') showBanner('RUNE PHASE', '30秒しのいで、狩って、レベルを上げろ！', 'cyan', 2200, 2);
    else if (snapshot.phase === 'skyfall') showBanner('SKYFALL!', 'ルーンの柵が砕けた！ 場外へはじき飛ばせ！', 'sky', 2200, 3);
    else if (snapshot.phase === 'over') { APP.resultPending = { at: nowMs() + 650 }; }
    updatePauseOverlay();
    if (APP.guestPausedRemote) AUDIO.pauseBgm();
  }

  function rosterHumans() {
    const list = [...NET.roster.values()];
    list.sort((a, b) => (Number(b.host) - Number(a.host)));
    return list.map((r) => ({ id: r.id, name: r.name, color: r.color }));
  }

  function hostStartNewMatch() {
    if (!isHostAuthority()) return;
    resetInput(); hideBanner(); hideOverlays();
    let humans;
    if (NET.mode === 'solo') humans = [{ id: 'local', name: sanitizeName(APP.name), color: 0 }];
    else humans = rosterHumans();
    if (!humans.length) humans = [{ id: NET.myId, name: sanitizeName(APP.name), color: 0 }];
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const G = GAME.createMatch(seed, humans, { difficulty: APP.difficulty });
    if (NET.mode === 'host') NET.sendStart(GAME.snapshot(G));
    beginMatchHost(G);
  }

  function hostReturnToLobby() {
    if (NET.mode !== 'host') return;
    APP.resultShown = false; APP.resultPending = null; APP.G = null; APP.hostPaused = false;
    hideOverlays(); resetInput(); hideBanner(); AUDIO.stopBgm();
    NET.sendLobbyTransition();
    showLobby();
    setLobbyStatus('ロビーにもどったよ。準備ができたら再開しよう。');
  }

  // ------------------------------------------------------------------ APP hooks for NET
  APP.getSnapshot = function () { return APP.G ? GAME.snapshot(APP.G) : null; };
  APP.isPaused = isPaused;

  APP.onNetStatus = function (text, kind) {
    if (APP.phase === 'lobby') setLobbyStatus(text, kind);
    else if (APP.phase === 'title') setJoinStatus(text, kind);
    else if (text) toast(text, kind);
  };
  APP.onJoinError = function (msg) {
    APP.joinBusy = false;
    if (APP.phase === 'title') setJoinStatus(msg, 'error');
    else if (APP.phase === 'lobby') setLobbyStatus(msg, 'error');
    else toast(msg, 'error');
    // if the scanner is open with an error of its own, keep join status visible too
  };
  APP.onRoster = function (arr) {
    APP.roster = Array.isArray(arr) ? arr.map((r) => ({ id: r.id, name: r.name, color: r.color, host: !!r.host })) : [];
    if (APP.phase === 'lobby') renderLobby();
  };
  APP.onHostReady = function (code, roster) {
    APP.joinBusy = false;
    APP.roomCode = code;
    if (roster) APP.roster = roster;
    setJoinStatus('');
    NET.mode = 'host';
    showLobby();
  };
  APP.onLobby = function () {
    APP.joinBusy = false;
    APP.roomCode = NET.room;
    setJoinStatus('');
    NET.mode = 'guest';
    showLobby();
  };
  APP.onPeerJoined = function () {};
  APP.onGuestJoined = function (entry) {
    // late join while the match is running: enrol them before NET snapshots the match
    if (!APP.G || APP.phase !== 'playing' || APP.G.phase === 'over') return;
    const players = Object.values(APP.G.players);
    if (players.length >= 6) {
      let victim = null;
      for (const p of players) {
        if (!p.isBot) continue;
        if (!victim) { victim = p; continue; }
        const a = (p.stocks || 0) * 100 + (p.kos || 0) * 10 + (p.level || 1) + (p.state === 'eliminated' ? -1000 : 0);
        const b = (victim.stocks || 0) * 100 + (victim.kos || 0) * 10 + (victim.level || 1) + (victim.state === 'eliminated' ? -1000 : 0);
        if (a < b) victim = p;
      }
      if (victim) GAME.removePlayer(APP.G, victim.id);
    }
    // keep the late joiner's roster colour even if a bot happens to wear it
    const current = Object.values(APP.G.players);
    if (current.some((p) => !p.isBot && p.color === entry.color)) {
      const used = new Set(current.map((p) => p.color));
      let free = -1;
      for (let c = 0; c < 6; c++) { if (!used.has(c) && c !== entry.color) { free = c; break; } }
      if (free >= 0) entry.color = free;
    } else {
      const conflict = current.find((p) => p.isBot && p.color === entry.color);
      if (conflict) {
        const used = new Set(current.map((p) => p.color));
        let free = -1;
        for (let c = 0; c < 6; c++) { if (!used.has(c)) { free = c; break; } }
        if (free >= 0) conflict.color = free;
      }
    }
    try {
      GAME.addPlayer(APP.G, { id: entry.id, name: entry.name, color: entry.color });
    } catch (e) { console.warn('[app] addPlayer failed', e); }
  };
  APP.onGuestLeft = function (id, info) {
    if (APP.phase !== 'playing' || !APP.G) return;
    const p = APP.G.players[id];
    if (p && !p.isBot && APP.G.phase !== 'over') {
      p.isBot = true;
      p.ai = { next: 0, strafe: 1, patrolA: 0 };
      p.input.mx = 0; p.input.my = 0; p.input.atk = false; p.input.dash = false;
      clearTimeout(APP.guestInputTimers.get(id));
      APP.guestInputTimers.delete(id);
      toast((info ? info.name : p.name) + ' が退出 — AI騎士が引き継ぐ', 'error');
    }
  };
  APP.onGuestInput = function (id, inp) {
    if (!isHostAuthority() || APP.phase !== 'playing' || !APP.G) return;
    const p = APP.G.players[id];
    if (!p || p.isBot || APP.G.phase === 'over') return;
    p.input.mx = inp.mx; p.input.my = inp.my; p.input.atk = inp.atk; p.input.dash = inp.dash;
    p.input.atkSeq = inp.atkSeq; p.input.dashSeq = inp.dashSeq;
    p.input.aim = inp.aim != null ? inp.aim : null;
    if (inp.upPick != null) p.input.upPick = inp.upPick;
    if (inp.upPickSeq != null) p.input.upPickSeq = inp.upPickSeq;
    clearTimeout(APP.guestInputTimers.get(id));
    APP.guestInputTimers.set(id, setTimeout(() => {
      const q = APP.G && APP.G.players[id];
      if (q) { q.input.mx = 0; q.input.my = 0; q.input.atk = false; q.input.dash = false; }
    }, 700));
  };
  APP.onPauseRequest = function (fromId, on) {
    if (!isHostAuthority() || APP.phase !== 'playing' || !APP.G) return;
    if (APP.G.phase === 'over') return;
    if (on) { if (!APP.hostPaused) { resetInput(); setHostPaused(true, 'guest'); } }
    else if (APP.hostPaused) setHostPaused(false, 'guest');
  };
  APP.onRemotePause = function (on, by) {
    if (!isGuest() || APP.phase !== 'playing') return;
    if (on) {
      APP.guestPausedRemote = true;
      resetInput();
      AUDIO.pauseBgm();
    } else {
      APP.guestPausedRemote = false;
      APP.localPaused = false;
      APP.resumeRequested = false;
      AUDIO.resumeBgm();
    }
    updatePauseOverlay();
  };
  APP.onHostLost = function () {
    if (APP.phase !== 'playing') return;
    APP.hostLost = true;
    APP.localPaused = false; APP.guestPausedRemote = false; APP.resumeRequested = false;
    APP.resultShown = false; APP.resultPending = null;
    resetInput(); hideBanner(); AUDIO.pauseBgm();
    $('overlay-pause').classList.add('hidden');
    $('overlay-result').classList.add('hidden');
    $('controls').classList.add('hidden');
    showMessageOverlay('ホストが退出しました', 'ホストとの接続が切れたため、この試合は再開できません。タイトルにもどって別の部屋を探そう。');
  };
  APP.onHostLeftLobby = function () {
    const msg = 'ホストが退出した。別の部屋に入ってね。';
    if (NET.mode !== 'solo' || NET.peer || NET.hostConn) NET.cleanupNet();
    showTitle();
    setJoinStatus(msg, 'error');
  };
  APP.onReturnToLobby = function () {
    if (!isGuest()) return;
    APP.resultShown = false; APP.resultPending = null; APP.view = null; APP.localPaused = false; APP.guestPausedRemote = false;
    hideOverlays(); resetInput(); hideBanner(); AUDIO.stopBgm();
    showLobby();
  };
  APP.onState = function (snapshot) {
    if (!isGuest() || APP.phase !== 'playing' || !snapshot) return;
    APP.view = snapshot;
    APP.viewSnapAt = nowMs();
    if (snapshot.phase === 'over' && !APP.resultShown && !APP.resultPending) {
      APP.resultPending = { at: nowMs() + 850, winner: snapshot.winner };
    }
  };
  APP.startFromSnapshot = function (snapshot) {
    APP.joinBusy = false;
    enterMatchAsGuest(snapshot);
  };
  APP.startMatch = function (snapshot) {
    enterMatchAsGuest(snapshot);
  };
  APP.onEvent = function (ev) { handleEvent(ev, false); };
  APP.onHostLostUnused = function () {};
  APP.getInputForNet = function () {
    if (!isGuest() || APP.hostLost || APP.phase !== 'playing') return null;
    if (isPaused() || APP.resultShown) return { mx: 0, my: 0, atk: false, dash: false, atkSeq: 0, dashSeq: 0 };
    const inp = getLocalInput();
    return inp;
  };

  // GAME.step calls emit(type, payload); turn that into one event object that
  // can be handled locally and sent to guests unchanged.
  function hostEmit(type, payload) {
    if (typeof type === 'object' && type) { handleEvent(type, true); return; }
    const ev = Object.assign({ t: type }, payload || {});
    handleEvent(ev, true);
    if (NET.mode === 'host') NET.sendEvent(ev);
  }

  function applyHostLocalInput() {
    if (!isHostAuthority() || !APP.G) return;
    const me = APP.G.players[APP.localId];
    if (!me) return;
    if (APP.G.over || APP.hostPaused) {
      me.input.mx = 0; me.input.my = 0; me.input.atk = false; me.input.dash = false;
      return;
    }
    const inp = getLocalInput();
    me.input.mx = inp.mx; me.input.my = inp.my; me.input.atk = inp.atk; me.input.dash = inp.dash;
    me.input.atkSeq = inp.atkSeq; me.input.dashSeq = inp.dashSeq;
    me.input.aim = inp.aim; me.input.upPick = inp.upPick; me.input.upPickSeq = inp.upPickSeq;
  }

  // =========================================================================
  // lobby UI
  // =========================================================================
  function setJoinStatus(text, kind) {
    const e = $('join-status'); if (!e) return;
    e.textContent = text || '';
    e.dataset.kind = kind || '';
  }
  function setLobbyStatus(text, kind) {
    const e = $('lobby-status'); if (!e) return;
    e.textContent = text || '';
    e.dataset.kind = kind || '';
  }

  function renderLobby() {
    const code = NET.room || APP.roomCode || '----';
    setText($('lobby-room-code'), code);
    setText($('qr-code'), code);
    const isHost = NET.mode === 'host';
    $('btn-start').classList.toggle('hidden', !isHost);
    $('lobby-wait').classList.toggle('hidden', isHost);
    const dc = (GAME.DIFFICULTIES && GAME.DIFFICULTIES[APP.difficulty]) || null;
    setText($('lobby-role'), isHost ? 'あなたがホスト。コードかQRで騎士を集めよう。（難易度 ' + (dc ? dc.name : String(APP.difficulty).toUpperCase()) + '）' : 'ルームに入ったよ。ホストの開始待ち。');
    const ul = $('lobby-roster');
    ul.textContent = '';
    APP.roster.forEach((r) => {
      const li = el('li');
      const chip = el('span', 'chip'); chip.style.setProperty('--chip', palOf(r.color).p);
      li.appendChild(chip);
      li.appendChild(el('span', 'rn', r.name));
      if (r.host) li.appendChild(el('span', 'rb host', 'HOST'));
      if (r.id === NET.myId) li.appendChild(el('span', 'rb you', 'YOU'));
      ul.appendChild(li);
    });
    if (APP.roster.length < 6) {
      const li = el('li', 'is-empty', 'あと ' + (6 - APP.roster.length) + ' 人まで参加OK（1人＋AIでも開始できる）');
      ul.appendChild(li);
    }
    setText($('lobby-count'), Math.min(6, APP.roster.length) + '/6');
  }

  function updateLobbyCountFromRoster() {
    if (APP.phase === 'lobby') renderLobby();
  }

  // =========================================================================
  // title / join actions
  // =========================================================================
  function setDifficultyUI() {
    document.querySelectorAll('.diff-btn').forEach((b) => {
      const on = b.dataset.diff === APP.difficulty;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function loadDifficulty() {
    let d = '';
    try { d = localStorage.getItem('skyfall-difficulty') || ''; } catch (e) { d = ''; }
    APP.difficulty = GAME.normalizeDifficulty ? GAME.normalizeDifficulty(d) : (['easy', 'normal', 'hard'].includes(d) ? d : 'normal');
    setDifficultyUI();
  }
  function setDifficulty(diff) {
    APP.difficulty = GAME.normalizeDifficulty ? GAME.normalizeDifficulty(diff) : (['easy', 'normal', 'hard'].includes(diff) ? diff : 'normal');
    try { localStorage.setItem('skyfall-difficulty', APP.difficulty); } catch (e) {}
    setDifficultyUI();
  }

  function readName() {
    const v = sanitizeName($('name-input').value);
    APP.name = v;
    $('name-input').value = v;
    try { localStorage.setItem('skyfall-name', v); } catch (e) {}
    return v;
  }
  function loadName() {
    let n = '';
    try { n = localStorage.getItem('skyfall-name') || ''; } catch (e) { n = ''; }
    if (!n) n = '蒼騎';
    APP.name = sanitizeName(n);
    $('name-input').value = APP.name;
  }

  function startSolo() {
    AUDIO.unlock(); AUDIO.sfx('click');
    const name = readName();
    if (NET.mode !== 'solo' || NET.peer || NET.hostConn) NET.cleanupNet();
    NET.mode = 'solo'; NET.myId = 'local'; NET.room = ''; APP.color = 0; APP.roomCode = '';
    APP.roster = [{ id: 'local', name: name, color: 0, host: true }];
    APP.name = name;
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const G = GAME.createMatch(seed, [{ id: 'local', name: name, color: 0 }], { difficulty: APP.difficulty });
    beginMatchHost(G);
  }

  function nextStartToken() { APP._startToken = (APP._startToken || 0) + 1; return APP._startToken; }

  function startHost() {
    AUDIO.unlock();
    if (NET.connecting) { NET.cleanupNet(); }
    const name = readName();
    APP.name = name; APP.color = 0;
    const token = nextStartToken();
    setJoinStatus('通信を準備している…');
    NET.whenSignalingReady().then(() => {
      if (APP._startToken !== token || APP.phase !== 'title') return;
      setJoinStatus('部屋を開いている…');
      const ok = NET.createRoom();
      if (!ok) { setJoinStatus('通信ライブラリを読み込めなかった。ソロで遊んでね。', 'error'); return; }
      if (NET.sameOrigin === false) {
        // Cloud signaling may be slow; keep the status text informative.
        setJoinStatus('部屋を開いている…（ネット接続を確認中）');
      }
    }).catch(() => {
      if (APP._startToken === token) setJoinStatus('通信ライブラリを読み込めなかった。ソロで遊んでね。', 'error');
    });
  }

  function startJoin() {
    AUDIO.unlock();
    const name = readName();
    APP.name = name;
    const raw = ($('join-code').value || '').trim().toUpperCase();
    const code = NET.validCode(raw);
    if (!code) {
      setJoinStatus('4文字のルームコードを入れてね（I/O/0/1は使わないよ）', 'error');
      AUDIO.sfx('click');
      return;
    }
    $('join-code').value = code;
    const token = nextStartToken();
    setJoinStatus('接続を準備している…');
    NET.whenSignalingReady().then(() => {
      if (APP._startToken !== token || APP.phase !== 'title') return;
      setJoinStatus('部屋 ' + code + ' を探している…');
      NET.joinRoom(code);
    }).catch(() => {
      if (APP._startToken === token) setJoinStatus('通信ライブラリを読み込めなかった。ソロで遊んでね。', 'error');
    });
  }

  function setScanStatus(text, error) {
    const el = $('qr-scan-status');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', !!error);
  }
  function setScanHint(text) { const el = $('qr-scan-hint'); if (el) el.textContent = text || ''; }

  // =========================================================================
  // toasts
  // =========================================================================
  function toast(text, kind) {
    const t = $('toast');
    if (!t) return;
    t.textContent = text || '';
    t.dataset.kind = kind || '';
    t.classList.add('show');
    clearTimeout(APP._toastTimer);
    APP._toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  // =========================================================================
  // QR invite / join (qrcode-generator + BarcodeDetector)
  // =========================================================================
  const QR_CFG = {
    codePattern: /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/,
    joinParam: 'join',
    keepParams: ['peerserver'],
    scheme: 'SKYFALL',
  };

  async function copyText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function makeInviteUrl(code) {
    const u = new URL(location.href);
    const keep = new URLSearchParams();
    for (const [k, v] of new URLSearchParams(location.search)) {
      if (QR_CFG.keepParams.includes(k)) keep.set(k, v);
    }
    u.search = '';
    for (const [k, v] of keep) u.searchParams.set(k, v);
    u.searchParams.set(QR_CFG.joinParam, code);
    u.hash = '';
    return u.toString();
  }

  function invitePayload(code) {
    if (location.protocol === 'file:') return QR_CFG.scheme + ':' + code;
    return makeInviteUrl(code);
  }

  function renderQr(canvas, text) {
    if (!canvas || !text) return false;
    const lib = window.qrcode;
    if (typeof lib !== 'function') return false;
    let qr = null;
    try {
      qr = lib(0, 'M');
      qr.addData(text, 'Byte');
      qr.make();
    } catch (e) {
      console.error('[qr] render failed', e);
      return false;
    }
    const count = qr.getModuleCount();
    const margin = 4; // quiet zone: 4 modules inside the canvas itself
    const size = count + margin * 2;
    canvas.width = size;
    canvas.height = size;
    const c = canvas.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, size, size);
    c.fillStyle = '#000000';
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) c.fillRect(margin + col, margin + row, 1, 1);
      }
    }
    return true;
  }

  function parseInviteText(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    const norm = (v) => {
      const c = String(v == null ? '' : v).trim().toUpperCase();
      return QR_CFG.codePattern.test(c) ? c : '';
    };
    let code = norm(s);
    if (code) return code;
    let m = new RegExp('^' + QR_CFG.scheme + ':(?:JOIN:)?([A-Z0-9]{4})$', 'i').exec(s);
    if (m) return QR_CFG.codePattern.test(m[1].toUpperCase()) ? m[1].toUpperCase() : '';
    try {
      const u = new URL(s);
      for (const key of ['join', 'room', 'code']) {
        code = norm(u.searchParams.get(key));
        if (code) return code;
      }
      if (u.hash) {
        const h = new URLSearchParams(u.hash.replace(/^#/, ''));
        for (const key of ['join', 'room', 'code']) {
          code = norm(h.get(key));
          if (code) return code;
        }
      }
    } catch (e) { /* not a URL */ }
    m = /[?&#](?:join|room|code)=([A-Za-z0-9]{4})(?:[&#]|$)/i.exec(s);
    return m ? norm(m[1]) : '';
  }

  function readJoinCodeFromLocation() {
    const q = new URLSearchParams(location.search);
    const raw = (q.get(QR_CFG.joinParam) || '').trim().toUpperCase();
    if (QR_CFG.codePattern.test(raw)) return raw;
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const rawHash = (h.get(QR_CFG.joinParam) || '').trim().toUpperCase();
    return QR_CFG.codePattern.test(rawHash) ? rawHash : '';
  }

  function stripJoinFromUrl() {
    const u = new URL(location.href);
    u.searchParams.delete(QR_CFG.joinParam);
    u.hash = '';
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }

  let autoJoinDone = false;
  async function consumeJoinLink() {
    if (autoJoinDone) return false;
    autoJoinDone = true;
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const rawPresent = q.has(QR_CFG.joinParam) || h.has(QR_CFG.joinParam);
    const code = readJoinCodeFromLocation();
    if (!rawPresent && !code) return false;
    stripJoinFromUrl();
    if (!code) {
      setJoinStatus('招待リンクのコードが正しくないみたい。4文字のコードを確認してね。', 'error');
      return false;
    }
    const input = $('join-code');
    if (input) input.value = code;
    setJoinStatus('招待リンクから部屋 ' + code + ' に入るよ…');
    try {
      await NET.whenSignalingReady();
    } catch (e) {
      setJoinStatus('接続の準備ができなかった。通信ライブラリを確認してね。', 'error');
      return false;
    }
    readName();
    if (APP.phase === 'title') joinFromInvite(code);
    return true;
  }

  function joinFromInvite(code) {
    if (APP.phase !== 'title') return;
    if (NET.mode !== 'solo' || NET.peer || NET.hostConn) NET.cleanupNet();
    setJoinStatus('招待リンクから部屋 ' + code + ' に入るよ…');
    NET.joinRoom(code);
  }

  function openQrModal() {
    const code = NET.room || APP.roomCode;
    if (!code) return;
    const payload = invitePayload(code);
    if (!renderQr($('qr-canvas'), payload)) {
      setLobbyStatus('QRを作れなかった。コードを共有してね。', 'error');
      return;
    }
    setText($('qr-code'), code);
    const st = $('qr-status'); st.textContent = '';
    setText($('qr-copy'), location.protocol === 'file:' ? 'コードをコピー' : 'リンクをコピー');
    const file = location.protocol === 'file:';
    const local = file || /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname);
    setText($('qr-note'), file ? 'この開き方ではQRのリンクを他の端末から開けないよ。コードを共有してね。' : local ? 'このURLはこの端末専用だよ。公開URLで開いているときだけ、QRから別端末で参加できる。' : '読み取るかリンクを開くと、自動でこの部屋に参加できるよ。');
    $('qr-modal').classList.remove('hidden');
  }
  function closeQrModal() {
    const m = $('qr-modal'); if (m) m.classList.add('hidden');
    const s = $('qr-status'); if (s) s.textContent = '';
  }

  // QR scanner
  const scan = { open: false, busy: false, stream: null, timer: 0, detector: null, video: null };
  function scanSupported() {
    return !!window.isSecureContext && typeof window.BarcodeDetector === 'function' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }
  function stopScanner() {
    if (scan.stream) {
      scan.stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
      scan.stream = null;
    }
    scan.open = false; scan.busy = false;
    clearTimeout(scan.timer); scan.timer = 0;
    if (scan.video) { try { scan.video.pause(); } catch (e) {} scan.video.srcObject = null; }
    scan.detector = null; scan.video = null;
    const box = $('qr-scan'); if (box) box.classList.add('hidden');
    setScanStatus('');
  }
  async function openScanner() {
    if (scan.open) return;
    if (APP.phase !== 'title') return;
    if (!scanSupported()) {
      const msg = !window.isSecureContext
        ? 'カメラはHTTPSかlocalhostで開くと使えるよ。スマホのカメラアプリで招待QRを読み取ってね（読み取ると自動で参加する）。'
        : 'この端末はアプリ内のQR読み取りに対応していないみたい。スマホのカメラアプリで招待QRを読み取ってね（読み取ると自動で参加する）。';
      setJoinStatus(msg);
      toast(msg);
      return;
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    scan.open = true; scan.busy = false; scan.detector = null; scan.video = $('qr-video');
    $('qr-scan').classList.remove('hidden');
    setScanHint('招待QRを枠内に写してね');
    setScanStatus('カメラを起動している…');
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } } });
      } catch (e) {
        if (e && e.name === 'OverconstrainedError') stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        else throw e;
      }
      if (!scan.open) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
        return;
      }
      scan.stream = stream;
      scan.video.srcObject = stream;
      await scan.video.play().catch(() => {});
      if (!scan.open) return;
      try {
        scan.detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch (e) {
        setScanStatus('この端末ではQRコードの読み取りに対応していないみたい', true);
        if (scan.stream) { scan.stream.getTracks().forEach((t) => { try { t.stop(); } catch (err) {} }); scan.stream = null; }
        return;
      }
      setScanStatus('QRコードを探している…');
      scanLoop();
    } catch (e) {
      setScanStatus(
        e && e.name === 'NotAllowedError' ? 'カメラの使用が許可されなかった。ブラウザの設定を確認してね。' :
        e && e.name === 'NotFoundError' ? 'カメラが見つからない。コードで参加してね。' :
        'カメラを起動できなかった。コードで参加してね。', true);
    }
  }
  function scanLoop() {
    if (!scan.open || !scan.detector) return;
    const tick = async () => {
      if (!scan.open || !scan.detector) return;
      const video = scan.video;
      if (!scan.busy && video && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const codes = await scan.detector.detect(video);
          if (codes && codes.length) {
            scan.busy = true;
            const ok = handleScanned(codes[0].rawValue);
            if (ok) return;
            scan.busy = false;
          }
        } catch (e) { /* ignore a single failed frame and keep scanning */ }
      }
      scan.timer = setTimeout(tick, 180);
    };
    tick();
  }
  function handleScanned(raw) {
    const code = parseInviteText(raw);
    if (!code) {
      setScanStatus('このQRは部屋の招待じゃないみたい。別のQRを写してね', true);
      return false;
    }
    stopScanner();
    const input = $('join-code'); if (input) input.value = code;
    AUDIO.unlock();
    setJoinStatus('QRから部屋 ' + code + ' に入るよ…');
    setTimeout(() => { if (APP.phase === 'title') joinFromInvite(code); }, 60);
    return true;
  }

  // =========================================================================
  // main loop / render
  // =========================================================================
  let lastTs = 0;
  let visTime = 0;
  let uiAcc = 0;

  function buildRenderView(now) {
    const view = currentView();
    if (!view) return null;
    if (!isGuest()) return view;
    let tm = view.time;
    if (view.phase !== 'over' && !isPaused()) tm = view.time + Math.max(0, (now - APP.viewSnapAt) / 1000);
    if (view.phase === 'rune') tm = Math.min(29.99, tm);
    // Interpolate remote snapshots (10Hz) so other knights, monsters and orbs
    // glide smoothly instead of stepping. Zero dt while paused keeps them frozen.
    const sdt = isPaused() ? 0 : Math.min(0.05, Math.max(0, (now - (SMOOTH.lastNow || now)) / 1000));
    SMOOTH.lastNow = now;
    const players = {};
    for (const id in view.players) {
      const src = view.players[id];
      if (!src) continue;
      if (id === APP.localId && PRED.active && src.state === 'normal' && !APP.hostLost) {
        const patk = Math.max(src.atkAnim || 0, PRED.atkAnim);
        players[id] = Object.assign({}, src, {
          x: PRED.x, y: PRED.y,
          atkAnim: patk,
          atkDir: PRED.atkAnim > 0 ? PRED.atkDir : (src.atkDir || 0),
          atkSeq: PRED.atkAnim > 0 ? (PRED.atkSeq || 0) : (src.atkSeq || 0),
          face: (PRED.atkAnim > 0 || PRED.dashT > 0) ? (PRED.atkAnim > 0 ? PRED.atkDir : Math.atan2(PRED.dashDirY, PRED.dashDirX)) : src.face,
          dashT: Math.max(src.dashT || 0, PRED.dashT),
          dashDirX: PRED.dashT > 0 ? PRED.dashDirX : (src.dashDirX || 0),
          dashDirY: PRED.dashT > 0 ? PRED.dashDirY : (src.dashDirY || 0),
        });
      } else {
        const snap = src.state !== 'normal' || (src.dashT || 0) > 0;
        const st = smoothXY('p:' + id, src.x, src.y, sdt, snap);
        players[id] = Object.assign({}, src, { x: st.x, y: st.y });
      }
    }
    const monsters = (view.monsters || []).map((m) => {
      const st = smoothXY('m:' + m.id, m.x, m.y, sdt, false);
      return Object.assign({}, m, { x: st.x, y: st.y });
    });
    const orbs = (view.orbs || []).map((o) => {
      const st = smoothXY('o:' + o.id, o.x, o.y, sdt, false);
      return Object.assign({}, o, { x: st.x, y: st.y });
    });
    return Object.assign({}, view, { time: tm, players: players, monsters: monsters, orbs: orbs });
  }

  function render(dt, cam) {
    const ctx = VIEW.ctx;
    if (!ctx) return;
    const attract = APP.phase !== 'playing';
    let view, localId = '', mixTarget = 0, nightTarget = 0;
    if (attract) {
      if (!ATTRACT.view) ATTRACT.view = ART.makeEmptyView();
      ATTRACT.view.time = 15;
      view = ATTRACT.view;
    } else {
      view = buildRenderView(nowMs());
      if (!view) return;
      localId = APP.localId;
      mixTarget = (view.phase === 'skyfall' || view.phase === 'over') ? 1 : 0;
      // Final-duel purple night sky once the match is down to two knights.
      const alive = Object.values(view.players || {}).filter((p) => p && (p.stocks || 0) > 0).length;
      if (!APP.finaleSeen && alive <= 2 && alive >= 1) {
        APP.finaleSeen = true;
        AUDIO.setBgmMode('finale');
      }
      nightTarget = APP.finaleSeen ? 1 : 0;
    }
    APP.phaseMix += (mixTarget - APP.phaseMix) * Math.min(1, dt * (mixTarget > APP.phaseMix ? 3.0 : 2.3));
    if (Math.abs(mixTarget - APP.phaseMix) < 0.002) APP.phaseMix = mixTarget;
    const nmix = attract ? 0 : APP.nightMix;
    const nTarget = attract ? 0 : nightTarget;
    APP.nightMix += (nTarget - nmix) * Math.min(1, dt * 1.9);
    if (Math.abs(nTarget - APP.nightMix) < 0.002) APP.nightMix = nTarget;
    ART.render(ctx, view, {
      time: visTime + (attract ? 2.0 : 0),
      mix: attract ? 0 : APP.phaseMix,
      night: attract ? 0 : APP.nightMix,
      fx: attract ? null : APP.fx,
      localId: localId,
      attract: attract,
      cam: attract ? null : (cam || null),
    });
  }

  function updateCinematic(dt) {
    const cin = APP.cinematic;
    if (!cin) return null;
    cin.t += dt;
    if (cin.t >= cin.dur) { APP.cinematic = null; return null; }
    const V = ART.getStage().V;
    if (!V) return null;
    const p = clamp(cin.t / cin.dur, 0, 1);
    const pulse = Math.sin(Math.PI * Math.pow(p, 0.82));
    const zoom = 1 + (cin.zoom - 1) * Math.pow(Math.max(0, pulse), 0.72);
    const view = currentView();
    const fp = view && view.players ? view.players[cin.focusId] : null;
    const wx = fp && fp.state !== 'eliminated' ? fp.x : cin.wx;
    const wy = fp && fp.state !== 'eliminated' ? fp.y : cin.wy;
    let bx = V.cx + wx * V.sc;
    let by = V.cy + wy * V.sc - 6;
    const minX = V.Bw / (2 * zoom), maxX = V.Bw - V.Bw / (2 * zoom);
    const minY = V.Bh / (2 * zoom), maxY = V.Bh - V.Bh / (2 * zoom);
    bx = clamp(bx, minX, Math.max(minX, maxX));
    by = clamp(by, minY, Math.max(minY, maxY));
    return { zoom: zoom, x: bx, y: by };
  }

  function frame(ts) {
    requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!(dt > 0)) dt = 0;
    dt = Math.min(0.05, dt);
    const now = nowMs();

    if (APP.phase === 'playing') {
      const paused = isPaused();
      const upgradePause = NET.mode === 'solo' && APP.upgradeOpen;
      if (APP.hitstopT > 0 && !paused && !upgradePause) APP.hitstopT = Math.max(0, APP.hitstopT - dt);
      const hitFrozen = APP.hitstopT > 0.0005;
      const viewNow = currentView();
      const slowNow = !!(viewNow && (viewNow.slowT || 0) > 0);
      const slowFx = slowNow || !!(APP.cinematic && APP.cinematic.t < 0.35);
      AUDIO.setSlowmo(slowNow);
      if (isHostAuthority()) {
        applyHostLocalInput();
        if (APP.G && !APP.hostPaused && !upgradePause && !hitFrozen) {
          GAME.step(APP.G, dt, hostEmit);
        }
      } else {
        if (!hitFrozen) updateGuestPrediction(dt, now);
      }
      if (!paused && !upgradePause && !hitFrozen) {
        const sdt = dt * (slowFx ? 0.36 : 1);
        visTime += sdt;
        updateFx(sdt);
        checkCountdown(now);
        maybeShowResult(now);
      } else if (hitFrozen) {
        // impact freeze: world and FX hold for a few frames
      }
      syncUpgradeOverlay(now);
      NET.update(dt);
    } else {
      visTime += dt;
      updateFx(dt);
    }

    const cam = APP.phase === 'playing' ? updateCinematic(dt) : null;
    render(dt, cam);
    if (APP.phase === 'title') {
      const logoAge = Math.max(0, (now - (APP.titleStart || now)) / 1000);
      ART.drawLogo($('title-logo'), visTime, logoAge);
    }
    if (APP.phase === 'playing') {
      updateHud(now);
      const rv = buildRenderView(now);
      if (rv && !APP.resultShown) {
        const wrap = TAG.wrap || (TAG.wrap = $('nametags'));
        if (wrap && wrap.classList.contains('hidden') && !APP.hostLost) wrap.classList.remove('hidden');
        updateNametags(rv);
      }
    }
    if (APP.resultShown) {
      updateResultFx(dt);
      drawResultFx();
    } else if (RESULT_FX.active) {
      stopResultFx();
    }
    uiAcc += dt;
    if (uiAcc > 0.25) { uiAcc = 0; updateMuteUI(); }
  }

  // =========================================================================
  // boot & event listeners
  // =========================================================================
  function bindUi() {
    // Title
    $('btn-solo').addEventListener('click', startSolo);
    $('btn-host').addEventListener('click', startHost);
    $('btn-join').addEventListener('click', startJoin);
    $('btn-scan').addEventListener('click', () => { AUDIO.unlock(); AUDIO.sfx('click'); openScanner(); });
    $('title-mute').addEventListener('click', () => AUDIO.toggleMute());
    document.querySelectorAll('.diff-btn').forEach((b) => {
      b.addEventListener('click', () => {
        AUDIO.unlock(); AUDIO.sfx('click');
        setDifficulty(b.dataset.diff);
      });
    });
    $('name-input').addEventListener('change', readName);
    $('name-input').addEventListener('blur', readName);
    $('join-code').addEventListener('input', () => {
      const e = $('join-code');
      e.value = e.value.toUpperCase().replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '').slice(0, 4);
    });
    $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); startJoin(); } });
    $('name-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });

    // Lobby
    $('btn-start').addEventListener('click', () => { AUDIO.unlock(); AUDIO.sfx('click'); hostStartNewMatch(); });
    $('btn-leave').addEventListener('click', () => { AUDIO.sfx('click'); goTitle(); });
    $('btn-copy-code').addEventListener('click', async () => {
      const code = NET.room || APP.roomCode;
      const ok = await copyText(code);
      setLobbyStatus(ok ? 'ルームコード ' + code + ' をコピーしたよ' : 'コピーできなかった。コードを直接伝えてね。', ok ? '' : 'error');
    });
    $('btn-share').addEventListener('click', async () => {
      const code = NET.room || APP.roomCode; if (!code) return;
      const url = makeInviteUrl(code);
      if (navigator.share) {
        try { await navigator.share({ title: 'SKYFALL COLISEUM', text: '天空のルーン闘技場で勝負しよう！ ルーム ' + code, url: url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const ok = await copyText(url);
      setLobbyStatus(ok ? '招待リンクをコピーしたよ' : '共有できなかった。コードを伝えてね。', ok ? '' : 'error');
    });
    $('btn-qr').addEventListener('click', () => { AUDIO.unlock(); AUDIO.sfx('click'); openQrModal(); });

    // QR modal
    $('qr-close').addEventListener('click', closeQrModal);
    $('qr-close2').addEventListener('click', closeQrModal);
    $('qr-modal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeQrModal(); });
    $('qr-copy').addEventListener('click', async () => {
      const code = NET.room || APP.roomCode;
      const file = location.protocol === 'file:';
      const text = file ? code : makeInviteUrl(code);
      const ok = await copyText(text);
      setText($('qr-status'), ok ? (file ? 'コードをコピーしたよ' : '招待リンクをコピーしたよ') : 'コピーできなかった。コードを伝えてね。');
    });
    $('qr-share').addEventListener('click', async () => {
      const code = NET.room || APP.roomCode; if (!code) return;
      const url = makeInviteUrl(code);
      if (navigator.share) {
        try { await navigator.share({ title: 'SKYFALL COLISEUM', text: 'ルーム ' + code + ' で勝負しよう！', url: url }); setText($('qr-status'), '共有したよ'); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      const ok = await copyText(url);
      setText($('qr-status'), ok ? '共有に対応していないので、リンクをコピーしたよ' : '共有できなかった。リンクをコピーして伝えてね。');
    });

    // Scanner
    $('qr-scan-close').addEventListener('click', stopScanner);
    $('qr-scan').addEventListener('click', (e) => { if (e.target === e.currentTarget) stopScanner(); });

    // Pause / overlays
    $('pause-btn').addEventListener('click', () => { AUDIO.unlock(); requestPause(); });
    $('btn-resume').addEventListener('click', resumeGame);
    $('btn-pause-mute').addEventListener('click', () => AUDIO.toggleMute());
    $('btn-pause-leave').addEventListener('click', () => { AUDIO.sfx('click'); goTitle(); });
    $('btn-msg-ok').addEventListener('click', () => {
      AUDIO.sfx('click');
      if (NET.mode !== 'solo' || NET.peer || NET.hostConn) NET.cleanupNet();
      showTitle();
      setJoinStatus('ホストが退出した。別の部屋に入ってね。', 'error');
    });
    $('btn-out-retry').addEventListener('click', () => {
      AUDIO.unlock(); AUDIO.sfx('click');
      hideSoloOut(); APP.soloOutWatch = false;
      if (NET.mode === 'solo') hostStartNewMatch();
    });
    $('btn-out-watch').addEventListener('click', () => {
      AUDIO.unlock(); AUDIO.sfx('click');
      const ov = $('overlay-solo-out'); if (ov) ov.classList.add('hidden');
      APP.soloOutOpen = false; APP.soloOutWatch = true;
      updateHud(nowMs());
    });
    $('btn-rematch').addEventListener('click', () => { AUDIO.unlock(); AUDIO.sfx('click'); if (isHostAuthority()) hostStartNewMatch(); });
    $('btn-result-lobby').addEventListener('click', () => { AUDIO.sfx('click'); hostReturnToLobby(); });
    $('btn-result-leave').addEventListener('click', () => { AUDIO.sfx('click'); goTitle(); });
  }

  function bindGuards() {
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    }
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    // Avoid iOS double-tap zoom on rapid taps
    let lastTouchEnd = 0;
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      if (now - lastTouchEnd <= 320) e.preventDefault();
      lastTouchEnd = now;
    }, { passive: false });
    window.addEventListener('pagehide', () => {
      try { stopScanner(); } catch (e) {}
      try { if (NET.peer || NET.hostConn || NET.conns.size) NET.cleanupNet(); } catch (e) {}
    });
    window.addEventListener('resize', () => { resize(); });
    window.addEventListener('orientationchange', () => { setTimeout(resize, 120); });
    // First user gesture unlocks audio for guests who arrived through an invite URL.
    const gesture = () => {
      if (!AUDIO.unlocked) {
        AUDIO.unlock();
        if (APP.phase === 'playing' && !isPaused()) AUDIO.startBgm();
      }
    };
    window.addEventListener('pointerdown', gesture, { capture: true, passive: true });
    window.addEventListener('keydown', gesture, { capture: true, passive: true });
    window.addEventListener('touchend', gesture, { capture: true, passive: true });
    window.addEventListener('click', gesture, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopScanner(); });
  }

  function boot() {
    VIEW.canvas = $('game-canvas');
    VIEW.wrap = null;
    TAG.wrap = $('nametags');
    AUDIO.init();
    ART.drawLogo($('title-logo'), 0, 0);
    resize();
    loadName();
    loadDifficulty();
    bindUi();
    bindInput();
    bindGuards();
    showTitle();
    updateMuteUI();
    // Auto-join from ?join=CODE (the URL is stripped before attempting to join)
    consumeJoinLink();
    // optional debug hooks (used by E2E tests; safe to leave in)
    window.__dbg = {
      get phase() { return APP.phase; },
      get mode() { return NET.mode; },
      get room() { return NET.room || APP.roomCode; },
      get state() { const v = currentView(); return v ? { phase: v.phase, time: v.time, seed: v.seed, winner: v.winner, skyfallT: v.skyfallT, players: v.players } : null; },
      get roster() { return APP.roster; },
      get view() { return VIEW; },
      get pred() { return PRED; },
      get pause() { return { hostPaused: APP.hostPaused, localPaused: APP.localPaused, guestPausedRemote: APP.guestPausedRemote, isPaused: isPaused() }; },
      api: {
        APP: APP, NET: NET, GAME: GAME, ART: ART, AUDIO: AUDIO, INPUT: INPUT,
        makeInviteUrl: makeInviteUrl,
        openQrModal: openQrModal,
        setHostPaused: setHostPaused,
        hostStartNewMatch: hostStartNewMatch,
        forceSkyfall: function () { if (APP.G && APP.G.phase === 'rune') { APP.G.time = 29.6; } },
        forceFall: function (id) { if (APP.G) { const p = APP.G.players[id || APP.localId]; if (p) GAME.startFall(APP.G, p, 1, 0, hostEmit); } },
        forceHang: function (id) { if (APP.G) { const p = APP.G.players[id || APP.localId]; if (p && p.state === 'normal') { const r = Math.hypot(p.x, p.y); const nx = r > 0.001 ? p.x / r : 0.707, ny = r > 0.001 ? p.y / r : 0.707; GAME._debug.startHang(APP.G, p, nx, ny, hostEmit); } } },
        addXp: function (id, val) { if (APP.G) { const p = APP.G.players[id || APP.localId]; if (p) GAME._debug.addXp(APP.G, p, val, hostEmit); } },
        currentView: currentView,
      },
    };
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
