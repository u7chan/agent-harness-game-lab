(() => {
  'use strict';

  /* ============================================================
     DOM
     ============================================================ */
  const $ = (sel) => document.querySelector(sel);
  const app = $('#app');
  const canvas = $('#stage');
  const hud = $('#hud');
  const hudPill = $('#hud-pill');
  const hudCount = $('#hud-count');
  const btnMute = $('#btn-mute');
  const muteUse = $('#mute-use');
  const screenTitle = $('#screen-title');
  const screenReward = $('#screen-reward');
  const btnPlay = $('#btn-play');
  const btnReplay = $('#btn-replay');
  const btnHome = $('#btn-home');
  const rewardCard = $('#reward-card');
  const rewardTitle = $('#reward-title');
  const rewardEarned = $('#reward-earned');
  const rewardTotal = $('#reward-total');
  const rewardNote = $('#reward-note');
  const stickerStrip = $('#sticker-strip');
  const timebar = $('#timebar');
  const timeFill = $('#timebar-fill');
  const timeKnob = $('#timebar-knob');
  const toyGridWrap = $('#toy-grid-wrap');
  const toyGrid = $('#toy-grid');
  const openLeft = $('#open-left');
  const openHintMain = $('#open-hint-main');
  const openSubPre = $('#open-sub-pre');
  const openSubPost = $('#open-sub-post');
  const rewardReveal = $('#reward-reveal');

  /* ============================================================
     Constants
     ============================================================ */
  const SAVE_KEY = 'xmas-catch-save-v1';
  const MUTE_KEY = 'xmas-catch-mute-v1';
  const ROUND_SECONDS = 38;
  const HALF_H = 4.7;
  const CAM_FOV = 40;
  const GROUND_Y = -4.02;
  const DEER_Z = 0.85;
  const PRESENT_Z = 1.95; // in front of the reindeer (whose nose reaches z ~= 1.65)
  const TREE_Z = -2.3;
  const CATCH_Y = GROUND_Y + 1.3;
  const MAX_PRESENTS = 6;
  const STICKERS = [
    { id: 'st-star', name: 'ほし' },
    { id: 'st-gift', name: 'プレゼント' },
    { id: 'st-bell', name: 'ベル' },
    { id: 'st-tree', name: 'ツリー' },
    { id: 'st-snowman', name: 'ゆきだるま' },
    { id: 'st-reindeer', name: 'トナカイ' },
  ];
  // Level 0 is extra easy: presents drift toward the reindeer, so standing still works.
  // 3 catches in a row -> one step harder. 2 misses in a row -> one step easier.
  const LEVELS = [
    { speed: 1.30, catchW: 1.00, span: 0.80, interval: 1.40, homing: 0.58, maxActive: 4 },
    { speed: 1.50, catchW: 0.94, span: 0.98, interval: 1.24, homing: 0.38, maxActive: 5 },
    { speed: 1.72, catchW: 0.89, span: 1.10, interval: 1.10, homing: 0.24, maxActive: 5 },
    { speed: 1.93, catchW: 0.85, span: 1.22, interval: 0.98, homing: 0.12, maxActive: 6 },
    { speed: 2.15, catchW: 0.81, span: 1.32, interval: 0.88, homing: 0.00, maxActive: 6 },
  ];
  const TIERS = [
    { r: 1.72, h: 1.95, base: GROUND_Y + 0.48 },
    { r: 1.44, h: 1.90, base: GROUND_Y + 1.88 },
    { r: 1.14, h: 1.85, base: GROUND_Y + 3.30 },
    { r: 0.84, h: 1.75, base: GROUND_Y + 4.55 },
  ];
  const TREE_GREENS = ['#1f6f4d', '#237a53', '#288459', '#2e8f61'];
  const GIFT_SCHEMES = [
    { box: '#e63946', ribbon: '#ffe7b0', bow: '#ffd166' },
    { box: '#2a9d6f', ribbon: '#ffd166', bow: '#fff0b8' },
    { box: '#3a7bd5', ribbon: '#ffffff', bow: '#ffd166' },
    { box: '#ef7fa9', ribbon: '#fff6e4', bow: '#ffe08a' },
    { box: '#8e6bd8', ribbon: '#ffd166', bow: '#fff0b8' },
    { box: '#f4a23e', ribbon: '#1fb3a6', bow: '#fff6e4' },
  ];
  // 6 unique stickers: each round unlocks the next shape, in this order.
  const STICKER_ORDER = [0, 1, 2, 3, 4, 5];
  // Toys that pop out of the opened presents (1 toy per caught present).
  const TOYS = [
    { id: 'bear', name: 'くまのぬいぐるみ' },
    { id: 'bunny', name: 'うさぎのぬいぐるみ' },
    { id: 'robot', name: 'ロボット' },
    { id: 'car', name: 'くるま' },
    { id: 'train', name: 'でんしゃ' },
    { id: 'rocket', name: 'ロケット' },
    { id: 'dino', name: 'きょうりゅう' },
    { id: 'ball', name: 'ボール' },
    { id: 'blocks', name: 'つみき' },
    { id: 'drum', name: 'たいこ' },
    { id: 'top', name: 'こま' },
    { id: 'capsule', name: 'たまごカプセル' },
  ];
  const TOY_TINTS = ['#ffe0e6', '#fff1c9', '#dff4e4', '#e2ecff', '#f0e3ff', '#ffe7d1', '#dff6f8', '#fde8f3'];
  const SANTA_Z = -3.0;
  const SANTA_Y = 3.12;
  const RAINBOW_VALUE = 2;

  /* ============================================================
     Small utilities
     ============================================================ */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
  const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const easeOutBack = (x) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  };
  function restartAnim(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  /* ============================================================
     Sound (Web Audio, everything is synthesized)
     ============================================================ */
  const Sound = (() => {
    let ctx = null;
    let master = null;
    let muted = false;
    let noiseBuf = null;
    const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];

    function ensure() {
      if (ctx) return ctx;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.55;
        master.connect(ctx.destination);
        const len = Math.floor(ctx.sampleRate * 0.25);
        noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      } catch (e) {
        ctx = null;
        return null;
      }
      return ctx;
    }
    function unlock() {
      const c = ensure();
      if (c && c.state === 'suspended') c.resume().catch(() => {});
    }
    function ready() {
      return !muted && ensure() && ctx.state !== 'closed';
    }
    function tone(freq, delay, dur, type, vol) {
      if (!ready()) return;
      try {
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g);
        g.connect(master);
        osc.start(t0);
        osc.stop(t0 + dur + 0.04);
      } catch (e) { /* audio is optional */ }
    }
    function bell(freq, delay, dur, vol) {
      tone(freq, delay, dur, 'sine', vol);
      tone(freq * 2.005, delay, dur * 0.6, 'sine', vol * 0.28);
      tone(freq * 3.01, delay, dur * 0.3, 'triangle', vol * 0.09);
    }
    function puff(delay) {
      if (!ready() || !noiseBuf) return;
      try {
        const t0 = ctx.currentTime + delay;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.setValueAtTime(850, t0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
        src.connect(flt);
        flt.connect(g);
        g.connect(master);
        src.start(t0);
        src.stop(t0 + 0.2);
      } catch (e) { /* audio is optional */ }
    }
    return {
      setMuted(m) {
        muted = !!m;
        if (master) master.gain.value = muted ? 0 : 0.55;
      },
      unlock,
      tap() {
        unlock();
        tone(880, 0, 0.09, 'sine', 0.09);
      },
      start() {
        unlock();
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, i * 0.085, 0.42, 0.15));
      },
      catchNote(combo) {
        const n = SCALE[combo % SCALE.length];
        bell(n, 0, 0.42, 0.19);
        bell(n * 2, 0.055, 0.26, 0.065);
        tone(n * 0.5, 0, 0.32, 'sine', 0.08);
      },
      miss() {
        puff(0);
      },
      reward() {
        [523.25, 659.25, 783.99, 1046.5, 1318.51, 1046.5, 1318.51, 1567.98].forEach((f, i) => {
          bell(f, i * 0.11, i === 7 ? 0.7 : 0.36, i === 7 ? 0.19 : 0.15);
        });
      },
      sticker() {
        bell(1318.51, 0, 0.3, 0.15);
        bell(1567.98, 0.11, 0.3, 0.15);
        bell(2093.0, 0.22, 0.5, 0.15);
      },
      santa() {
        unlock();
        [1567.98, 2093.0, 1567.98, 2093.0, 2637.02, 2093.0].forEach((f, i) => {
          bell(f, i * 0.09, 0.28, 0.07);
        });
      },
      santaDrop() {
        bell(1318.51, 0, 0.3, 0.13);
        bell(1567.98, 0.07, 0.3, 0.13);
        bell(2093.0, 0.14, 0.45, 0.14);
      },
      opening() {
        unlock();
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, i * 0.07, 0.36, 0.12));
      },
      toyPop(idx) {
        const n = SCALE[idx % SCALE.length];
        tone(n, 0, 0.14, 'triangle', 0.09);
        bell(n * 2, 0.01, 0.22, 0.055);
      },
      rainbow() {
        unlock();
        [880, 1046.5, 1318.51, 1567.98, 2093.0, 2637.02].forEach((f, i) => bell(f, i * 0.055, 0.38, 0.15));
        tone(1318.51, 0, 0.35, 'triangle', 0.08);
      },
    };
  })();

  /* ============================================================
     Save data (localStorage, all guarded)
     ============================================================ */
  function loadSave() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        const stars = Number.isFinite(raw.stars) ? Math.max(0, Math.floor(raw.stars)) : 0;
        const list = Array.isArray(raw.stickers)
          ? Array.from(new Set(raw.stickers.filter((i) => Number.isInteger(i) && i >= 0 && i < STICKERS.length)))
          : [];
        return { stars, stickers: list };
      }
    } catch (e) { /* private mode etc. */ }
    return { stars: 0, stickers: [] };
  }
  function persistSave() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ }
  }
  const save = loadSave();

  let muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* ignore */ }
  Sound.setMuted(muted);

  function applyMuteUI() {
    muteUse.setAttribute('href', muted ? '#ico-sound-off' : '#ico-sound-on');
    btnMute.setAttribute('aria-pressed', String(muted));
    btnMute.setAttribute('aria-label', muted ? 'おとをだす' : 'おとをけす');
  }

  /* ============================================================
     Sticker strip
     ============================================================ */
  const stripEls = [];
  function buildStickerStrip() {
    const NS = 'http://www.w3.org/2000/svg';
    STICKERS.forEach((st, i) => {
      const slot = document.createElement('div');
      slot.className = 'strip-slot is-locked';
      slot.dataset.index = String(i);
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 64 64');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(NS, 'use');
      use.setAttribute('href', '#' + st.id);
      svg.appendChild(use);
      slot.appendChild(svg);
      stickerStrip.appendChild(slot);
      stripEls.push(slot);
    });
  }

  /* ============================================================
     Game state
     ============================================================ */
  const state = {
    screen: 'title',
    time: 0,
    spawned: 0,
    caught: 0,
    streak: 0,
    missStreak: 0,
    level: 0,
    spawnTimer: 0.5,
    ending: false,
    endTimer: 0,
    comboIndex: 0,
    deerX: 0,
    targetX: 0,
  };
  const keys = new Set();
  let dragging = false;
  let dragId = null;
  const santa = { active: false, progress: 0, duration: 6, dir: 1, startX: 0, endX: 0, dropped: false, trailT: 0, timer: 8 };
  const openState = { cells: [], total: 0, revealed: 0, timer: 0, done: false, finishDelay: 0, lastToy: -1 };
  let pendingReward = { earned: 0, newIdx: -1, note: '', title: 'やったね！' };
  let lastGaugeSec = ROUND_SECONDS;

  /* ============================================================
     Three.js scene
     ============================================================ */
  let renderer = null;
  let scene = null;
  let camera = null;
  let camZ = 13;
  let halfW = 2.2;
  let deerLimit = 1.5;
  let clock = 0;
  let lastFrame = 0;
  let SPHERE = null;

  let snowTex = null;
  let sparkleTex = null;
  let streakTex = null;
  let starDust = null;
  let starSparkle = null;
  let shootingStar = null;
  let snowPts = null;
  let snowGeo = null;
  let snowData = [];
  let snowCount = 0;

  let treeGroup = null;
  let treeStar = null;
  let starGlow = null;
  let starLight = null;
  let bulbs = [];
  let glowMats = [];

  let deer = null;

  const PRESENT = {};
  let presentPool = [];
  let activePresents = [];
  let presentSerial = 0;
  let sparkles = [];
  let santaGroup = null;
  let santaPull = null;
  let santaLegs = [];
  let rainbowMesh = null;
  let rainbowGlow = null;

  let TOON_GRADIENT = null;
  let OUTLINE_MAT = null;
  let HULL_MAT = null;
  const OUTLINE_T = 0.026;

  const C = (hex) => new THREE.Color(hex);

  function outlineMaterial() {
    if (!OUTLINE_MAT) {
      OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: C('#1c1238'), side: THREE.BackSide });
    }
    return OUTLINE_MAT;
  }

  // Inverted-hull outline for geometries that cannot use the sphere/capsule helpers.
  // Raw sRGB colour on purpose: ShaderMaterial output is not colour-managed.
  function hullMaterial() {
    if (!HULL_MAT) {
      HULL_MAT = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color('#1c1238') },
          uThickness: { value: OUTLINE_T * 0.9 },
        },
        vertexShader: [
          'uniform float uThickness;',
          'void main() {',
          '  vec3 p = position + normalize(normal) * uThickness;',
          '  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);',
          '}',
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor;',
          'void main() {',
          '  gl_FragColor = vec4(uColor, 1.0);',
          '}',
        ].join('\n'),
        side: THREE.BackSide,
      });
    }
    return HULL_MAT;
  }

  function addHull(mesh, parent) {
    const o = new THREE.Mesh(mesh.geometry, hullMaterial());
    o.position.copy(mesh.position);
    o.quaternion.copy(mesh.quaternion);
    o.scale.copy(mesh.scale);
    (parent || mesh.parent).add(o);
    return o;
  }

  // Cel shading: every lit material is a MeshToonMaterial with a 3-step ramp.
  function mat(hex, extra) {
    const opts = Object.assign({}, extra || {});
    delete opts.roughness;
    delete opts.metalness;
    return new THREE.MeshToonMaterial(Object.assign({ color: C(hex), gradientMap: TOON_GRADIENT }, opts));
  }
  function basic(hex, extra) {
    return new THREE.MeshBasicMaterial(Object.assign({ color: C(hex) }, extra || {}));
  }

  function envelopeRadius(y) {
    let r = 0;
    for (let i = 0; i < TIERS.length; i += 1) {
      const tr = TIERS[i];
      if (y >= tr.base && y <= tr.base + tr.h) {
        r = Math.max(r, tr.r * (1 - (y - tr.base) / tr.h));
      }
    }
    return r;
  }

  function makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.22, 'rgba(255,255,255,.88)');
    grad.addColorStop(0.5, 'rgba(255,255,255,.32)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeSkyTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#0a1b58');
    grad.addColorStop(0.34, '#153296');
    grad.addColorStop(0.6, '#2a49c2');
    grad.addColorStop(0.81, '#5c58d4');
    grad.addColorStop(1, '#a57ae2');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 512);
    const rg = g.createRadialGradient(128, 446, 8, 128, 446, 230);
    rg.addColorStop(0, 'rgba(255,206,152,.46)');
    rg.addColorStop(1, 'rgba(255,206,152,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 256, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeSparkleTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    const halo = g.createRadialGradient(64, 64, 0, 64, 64, 60);
    halo.addColorStop(0, 'rgba(255,255,255,.95)');
    halo.addColorStop(0.22, 'rgba(255,255,255,.42)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const rad = i % 2 === 0 ? 62 : 8;
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const x = 64 + Math.cos(a) * rad;
      const y = 64 + Math.sin(a) * rad;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
    const core = g.createRadialGradient(64, 64, 0, 64, 64, 20);
    core.addColorStop(0, 'rgba(255,255,255,1)');
    core.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeStreakTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 32;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 128, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, 'rgba(190,225,255,.5)');
    grad.addColorStop(0.92, 'rgba(255,255,255,.95)');
    grad.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(64, 16, 62, 6, 0, 0, Math.PI * 2);
    g.fill();
    const halo = g.createRadialGradient(108, 16, 0, 108, 16, 16);
    halo.addColorStop(0, 'rgba(255,255,255,1)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, 128, 32);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeStarField(o) {
    const pos = new Float32Array(o.count * 3);
    const col = new Float32Array(o.count * 3);
    const size = new Float32Array(o.count);
    const phase = new Float32Array(o.count);
    const speed = new Float32Array(o.count);
    for (let i = 0; i < o.count; i += 1) {
      pos[i * 3] = rand(-o.xRange, o.xRange);
      pos[i * 3 + 1] = rand(o.yMin, o.yMax);
      pos[i * 3 + 2] = rand(o.zMin, o.zMax);
      // Raw sRGB components: the custom shader writes straight to the framebuffer.
      const hex = o.palette[Math.floor(Math.random() * o.palette.length)];
      const num = parseInt(hex.slice(1), 16);
      col[i * 3] = ((num >> 16) & 255) / 255;
      col[i * 3 + 1] = ((num >> 8) & 255) / 255;
      col[i * 3 + 2] = (num & 255) / 255;
      size[i] = rand(o.sizeMin, o.sizeMax);
      phase[i] = rand(0, Math.PI * 2);
      speed[i] = rand(o.speedMin, o.speedMax);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: o.texture },
        uScale: { value: 1 },
        uAmp: { value: o.amp },
      },
      vertexShader: [
        'attribute float aSize;',
        'attribute float aPhase;',
        'attribute float aSpeed;',
        'attribute vec3 aColor;',
        'uniform float uTime;',
        'uniform float uScale;',
        'uniform float uAmp;',
        'varying vec3 vColor;',
        'varying float vTw;',
        'void main() {',
        '  vColor = aColor;',
        '  float tw = 0.5 + 0.5 * sin(uTime * aSpeed + aPhase);',
        '  vTw = tw;',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  gl_PointSize = aSize * uScale * mix(1.0 - uAmp, 1.0 + uAmp * 0.8, tw);',
        '  gl_Position = projectionMatrix * mv;',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap;',
        'varying vec3 vColor;',
        'varying float vTw;',
        'void main() {',
        '  float alpha = texture2D(uMap, gl_PointCoord).a;',
        '  gl_FragColor = vec4(vColor * (0.9 + 0.35 * vTw), alpha * mix(0.5, 1.0, vTw));',
        '}',
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, material);
    points.frustumCulled = false;
    return points;
  }

  function updateShootingStar(dt) {
    if (!shootingStar) return;
    if (!shootingStar.active) {
      shootingStar.timer -= dt;
      if (shootingStar.timer <= 0) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        const hw = (halfW || 2.2) * ((camZ + 4.8) / camZ);
        const y0 = rand(4.25, 5.05);
        const x0 = dir * hw * rand(0.6, 0.92);
        shootingStar.fromX = x0;
        shootingStar.fromY = y0;
        shootingStar.toX = x0 - dir * hw * rand(0.75, 1.05);
        shootingStar.toY = y0 - rand(1.15, 1.8);
        shootingStar.t = 0;
        shootingStar.active = true;
        shootingStar.mat.rotation = Math.atan2(shootingStar.toY - shootingStar.fromY, shootingStar.toX - shootingStar.fromX);
        shootingStar.sprite.position.z = -4.8;
        shootingStar.sprite.visible = true;
        shootingStar.mat.opacity = 0;
      }
      return;
    }
    shootingStar.t += dt;
    const k = shootingStar.t / shootingStar.dur;
    if (k >= 1) {
      shootingStar.active = false;
      shootingStar.sprite.visible = false;
      shootingStar.timer = rand(4.5, 9.5);
      return;
    }
    const e = k * 0.55 + easeOutCubic(k) * 0.45;
    shootingStar.sprite.position.x = lerp(shootingStar.fromX, shootingStar.toX, e);
    shootingStar.sprite.position.y = lerp(shootingStar.fromY, shootingStar.toY, e);
    shootingStar.mat.opacity = Math.sin(Math.PI * k) * 0.95;
    shootingStar.sprite.scale.set(2.5 + 1.5 * Math.sin(Math.PI * k), 0.36, 1);
  }

  function ellipsoid(material, sx, sy, sz, x, y, z, parent) {
    const m = new THREE.Mesh(SPHERE, material);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    const maxR = Math.max(Math.abs(sx), Math.abs(sy), Math.abs(sz));
    if (material.isMeshToonMaterial && !material.userData.noOutline && maxR > 0.09) {
      const o = new THREE.Mesh(SPHERE, outlineMaterial());
      o.scale.set(Math.abs(sx) + OUTLINE_T * 0.85, Math.abs(sy) + OUTLINE_T * 0.85, Math.abs(sz) + OUTLINE_T * 0.85);
      o.position.set(x, y, z);
      parent.add(o);
    }
    return m;
  }

  function beam(ax, ay, az, bx, by, bz, r, material, parent) {
    const a = new THREE.Vector3(ax, ay, az);
    const b = new THREE.Vector3(bx, by, bz);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const geo = new THREE.CapsuleGeometry(r, Math.max(0.02, len - r * 2), 4, 8);
    const m = new THREE.Mesh(geo, material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.castShadow = true;
    parent.add(m);
    if (material.isMeshToonMaterial && !material.userData.noOutline) {
      const ogeo = new THREE.CapsuleGeometry(r + OUTLINE_T * 0.8, Math.max(0.01, len - r * 2), 4, 8);
      const o = new THREE.Mesh(ogeo, outlineMaterial());
      o.position.copy(m.position);
      o.quaternion.copy(m.quaternion);
      parent.add(o);
    }
    return m;
  }

  function starShape(outer, inner) {
    const shape = new THREE.Shape();
    const n = 10;
    for (let i = 0; i < n; i += 1) {
      const r = i % 2 === 0 ? outer : inner;
      // Start at the top so the star's single tip points up.
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    return shape;
  }

  /* ---------- Ground, sky, snow ---------- */
  function buildSkyAndSnow() {
    sparkleTex = makeSparkleTexture();
    streakTex = makeStreakTexture();
    starDust = makeStarField({
      count: 190, sizeMin: 1.8, sizeMax: 4.2, xRange: 8.6, yMin: 0.3, yMax: 7.6, zMin: -7.2, zMax: -4.4,
      texture: snowTex, palette: ['#ffffff', '#fff3c9', '#ffe39a', '#cfe6ff', '#ffd0e8'],
      speedMin: 1.0, speedMax: 3.2, amp: 0.4,
    });
    scene.add(starDust);
    starSparkle = makeStarField({
      count: 36, sizeMin: 8, sizeMax: 18, xRange: 7.5, yMin: 0.7, yMax: 7.4, zMin: -6.8, zMax: -4.2,
      texture: sparkleTex, palette: ['#ffffff', '#fff2b8', '#ffe27a', '#bfe4ff', '#ffc4e2'],
      speedMin: 1.5, speedMax: 4.0, amp: 0.5,
    });
    scene.add(starSparkle);

    const ssMat = new THREE.SpriteMaterial({
      map: streakTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const ss = new THREE.Sprite(ssMat);
    ss.visible = false;
    scene.add(ss);
    shootingStar = { sprite: ss, mat: ssMat, active: false, timer: rand(2.2, 4.8), t: 0, dur: 0.85, fromX: 0, fromY: 0, toX: 0, toY: 0 };

    snowCount = 150;
    snowGeo = new THREE.BufferGeometry();
    const sp = new Float32Array(snowCount * 3);
    snowData = [];
    for (let i = 0; i < snowCount; i += 1) {
      const s = {
        x: rand(-6, 6), y: rand(GROUND_Y, 5.0), z: rand(-2.6, 3.2),
        speed: rand(0.35, 0.85), phase: rand(0, Math.PI * 2), amp: rand(0.08, 0.22),
      };
      snowData.push(s);
      sp[i * 3] = s.x;
      sp[i * 3 + 1] = s.y;
      sp[i * 3 + 2] = s.z;
    }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    snowPts = new THREE.Points(snowGeo, new THREE.PointsMaterial({
      color: C('#ffffff'), size: 0.15, map: snowTex, transparent: true, opacity: 0.9, depthWrite: false,
    }));
    scene.add(snowPts);
  }

  function buildGround() {
    const snowMat = mat('#e8f0ff', { roughness: 0.92 });
    const ground = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), snowMat);
    ground.scale.set(16, 1.1, 7.5);
    ground.position.set(0, GROUND_Y - 1.1, -1.2);
    ground.receiveShadow = true;
    scene.add(ground);

    const hills = [
      [-4.8, -2.05, -8.4, 3.0, 1.9, 1.8],
      [4.4, -1.65, -9.0, 3.4, 2.2, 2.0],
      [0.2, -2.6, -10.5, 6.0, 2.6, 2.2],
    ];
    hills.forEach(([x, y, z, sx, sy, sz]) => {
      const h = new THREE.Mesh(SPHERE, snowMat);
      h.scale.set(sx, sy, sz);
      h.position.set(x, y, z);
      scene.add(h);
    });

    const pineGreen = mat('#1c5c54', { roughness: 0.9 });
    const pineSnow = mat('#eef5ff', { roughness: 0.9 });
    const pineTrunk = mat('#6b4630', { roughness: 0.9 });
    const pines = [[-3.05, -5.9, 1.15, 0.2], [3.1, -6.2, 1.3, -0.25], [-2.55, -7.8, 0.8, 0.5]];
    pines.forEach(([x, z, s, ry]) => {
      const g = new THREE.Group();
      g.position.set(x, GROUND_Y, z);
      g.scale.setScalar(s);
      g.rotation.y = ry;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.5, 8), pineTrunk);
      trunk.position.y = 0.25;
      g.add(trunk);
      [[0.95, 1.15, 0.75], [0.74, 1.05, 1.4], [0.52, 0.95, 1.98]].forEach(([r, h, cy]) => {
        const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 12), pineGreen);
        c.position.y = cy;
        const rim = new THREE.Mesh(new THREE.ConeGeometry(r + 0.055, h + 0.05, 12), outlineMaterial());
        rim.position.y = cy;
        g.add(rim);
        g.add(c);
        const cap = new THREE.Mesh(SPHERE, pineSnow);
        cap.scale.set(r * 0.5, 0.085, r * 0.5);
        cap.position.y = cy + h * 0.47;
        g.add(cap);
      });
      const tip = new THREE.Mesh(SPHERE, pineSnow);
      tip.scale.set(0.15, 0.15, 0.15);
      tip.position.y = 2.5;
      g.add(tip);
      scene.add(g);
    });
  }

  /* ---------- Presents ---------- */
  function roundedBoxGeo(w, h, d, r) {
    const s = new THREE.Shape();
    const x = -w / 2;
    const y = -h / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y);
    s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r);
    s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);
    s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);
    s.quadraticCurveTo(x, y, x + r, y);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: d, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 2, curveSegments: 4,
    });
    geo.translate(0, 0, -d / 2);
    return geo;
  }

  function buildPresentAssets() {
    PRESENT.body = roundedBoxGeo(0.5, 0.46, 0.42, 0.07);
    PRESENT.bandV = new THREE.BoxGeometry(0.11, 0.58, 0.54);
    PRESENT.bandH = new THREE.BoxGeometry(0.58, 0.11, 0.54);
    PRESENT.top1 = new THREE.BoxGeometry(0.11, 0.035, 0.55);
    PRESENT.top2 = new THREE.BoxGeometry(0.55, 0.035, 0.11);
    PRESENT.mats = GIFT_SCHEMES.map((s) => ({
      box: mat(s.box, { roughness: 0.46, metalness: 0.04 }),
      ribbon: mat(s.ribbon, { roughness: 0.5, emissive: C(s.ribbon), emissiveIntensity: 0.14 }),
      bow: mat(s.bow, { roughness: 0.42, emissive: C(s.bow), emissiveIntensity: 0.14 }),
    }));
  }

  function createPresentMesh(schemeIdx) {
    const g = new THREE.Group();
    const m = PRESENT.mats[((schemeIdx % PRESENT.mats.length) + PRESENT.mats.length) % PRESENT.mats.length];
    const body = new THREE.Mesh(PRESENT.body, m.box);
    body.castShadow = true;
    g.add(body);
    const bodyOutline = new THREE.Mesh(PRESENT.body, outlineMaterial());
    bodyOutline.scale.set(1.07, 1.06, 1.07);
    g.add(bodyOutline);
    const v = new THREE.Mesh(PRESENT.bandV, m.ribbon);
    g.add(v);
    const h = new THREE.Mesh(PRESENT.bandH, m.ribbon);
    g.add(h);
    const t1 = new THREE.Mesh(PRESENT.top1, m.ribbon);
    t1.position.y = 0.275;
    g.add(t1);
    const t2 = new THREE.Mesh(PRESENT.top2, m.ribbon);
    t2.position.y = 0.275;
    g.add(t2);
    [-1, 1].forEach((s) => {
      const loop = new THREE.Mesh(SPHERE, m.bow);
      loop.scale.set(0.13, 0.075, 0.06);
      loop.position.set(s * 0.115, 0.355, 0);
      loop.rotation.z = s * 0.45;
      g.add(loop);
    });
    const knot = new THREE.Mesh(SPHERE, m.bow);
    knot.scale.setScalar(0.06);
    knot.position.set(0, 0.36, 0.02);
    g.add(knot);
    return g;
  }

  function acquirePresent() {
    if (presentPool.length > 0) return presentPool.pop();
    presentSerial += 1;
    const mesh = createPresentMesh((presentSerial - 1) % GIFT_SCHEMES.length);
    scene.add(mesh);
    return mesh;
  }

  /* ---------- Tree ---------- */
  function buildTree() {
    treeGroup = new THREE.Group();
    treeGroup.position.set(0, 0, TREE_Z);
    scene.add(treeGroup);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.36, 1.1, 16), mat('#7a4a2c', { roughness: 0.9 }));
    trunk.position.y = GROUND_Y + 0.42;
    trunk.castShadow = true;
    treeGroup.add(trunk);
    addHull(trunk, treeGroup);

    const snowCapMat = mat('#f3f8ff');
    snowCapMat.userData.noOutline = true;
    const ornMats = [
      mat('#ff4d5a', { roughness: 0.3, emissive: C('#ff2b3c'), emissiveIntensity: 0.35 }),
      mat('#ffd166', { roughness: 0.28, metalness: 0.25, emissive: C('#ffb703'), emissiveIntensity: 0.35 }),
      mat('#5fb8ff', { roughness: 0.3, emissive: C('#3d9bff'), emissiveIntensity: 0.3 }),
      mat('#ff92c2', { roughness: 0.35, emissive: C('#ff6fae'), emissiveIntensity: 0.3 }),
      mat('#fff4dc', { roughness: 0.4, emissive: C('#ffe8b8'), emissiveIntensity: 0.25 }),
    ];

    TIERS.forEach((tr, ti) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(tr.r, tr.h, 40, 1), mat(TREE_GREENS[ti], { emissive: C(TREE_GREENS[ti]), emissiveIntensity: 0.12 }));
      cone.position.y = tr.base + tr.h / 2;
      cone.castShadow = true;
      const coneOutline = new THREE.Mesh(new THREE.ConeGeometry(tr.r + 0.055, tr.h + 0.05, 40, 1), outlineMaterial());
      coneOutline.position.y = cone.position.y;
      treeGroup.add(coneOutline);
      treeGroup.add(cone);

      // snow sitting on the branch rims
      const rimCount = 7;
      for (let i = 0; i < rimCount; i += 1) {
        const a = -1.65 + (i / (rimCount - 1)) * 3.3 + rand(-0.08, 0.08);
        const rr = tr.r * 0.9;
        const blob = new THREE.Mesh(SPHERE, snowCapMat);
        blob.scale.set(rand(0.16, 0.24), rand(0.055, 0.08), rand(0.11, 0.15));
        blob.position.set(Math.sin(a) * rr, tr.base + 0.045 + (i % 2) * 0.03, Math.cos(a) * rr);
        blob.rotation.y = a;
        treeGroup.add(blob);
      }

      // baubles
      const nOrn = 6;
      for (let i = 0; i < nOrn; i += 1) {
        const a = -1.3 + (i / (nOrn - 1)) * 2.6 + rand(-0.16, 0.16);
        const f = ti === 3 ? rand(0.2, 0.72) : rand(0.2, 0.62);
        const rr = tr.r * (1 - f) + 0.05;
        const orn = new THREE.Mesh(SPHERE, ornMats[(i + ti * 2 + Math.floor(rand(0, 3))) % ornMats.length]);
        orn.scale.setScalar(rand(0.085, 0.125));
        orn.position.set(Math.sin(a) * rr, tr.base + f * tr.h, Math.cos(a) * rr);
        orn.castShadow = true;
        treeGroup.add(orn);
      }
    });

    // spiral string lights
    bulbs = [];
    glowMats = [];
    const bulbColors = ['#ff5d6c', '#ffd166', '#74e6ff', '#ff9ad0', '#9dffb0'];
    bulbColors.forEach((hex) => {
      glowMats.push(new THREE.SpriteMaterial({
        map: snowTex, color: C(hex), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
    });
    const bulbCount = 46;
    for (let i = 0; i < bulbCount; i += 1) {
      const u = i / (bulbCount - 1);
      const y = GROUND_Y + 0.72 + u * 4.72;
      const R = Math.max(0.12, envelopeRadius(y)) + 0.07;
      const a = 0.4 + u * Math.PI * 2 * 2.35;
      const ci = i % bulbColors.length;
      const b = new THREE.Mesh(SPHERE, basic(bulbColors[ci]));
      b.position.set(Math.sin(a) * R, y, Math.cos(a) * R);
      b.scale.setScalar(0.06);
      treeGroup.add(b);
      const glow = new THREE.Sprite(glowMats[ci]);
      glow.position.copy(b.position);
      glow.scale.setScalar(0.36);
      treeGroup.add(glow);
      bulbs.push({ mesh: b, glow, phase: rand(0, Math.PI * 2) });
    }

    // star topper
    const starGeo = new THREE.ExtrudeGeometry(starShape(0.47, 0.2), {
      depth: 0.16, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.045, bevelSegments: 2,
    });
    starGeo.translate(0, 0, -0.08);
    treeStar = new THREE.Mesh(starGeo, mat('#ffd45c', {
      roughness: 0.3, metalness: 0.35, emissive: C('#ffb703'), emissiveIntensity: 0.6,
    }));
    treeStar.position.set(0, 2.68, 0.06);
    treeGroup.add(treeStar);
    const starOutline = new THREE.Mesh(starGeo, outlineMaterial());
    starOutline.position.set(0, 2.68, 0.045);
    starOutline.scale.set(1.13, 1.13, 0.72);
    treeGroup.add(starOutline);

    starGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: snowTex, color: C('#ffd98a'), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    starGlow.position.set(0, 2.68, 0);
    starGlow.scale.setScalar(2.3);
    treeGroup.add(starGlow);

    starLight = new THREE.PointLight(C('#ffd98a'), 0.9, 7.5);
    starLight.position.set(0, 2.5, 1.3);
    treeGroup.add(starLight);

    // wrapped gifts waiting under the tree
    const g1 = createPresentMesh(1);
    g1.position.set(-1.2, GROUND_Y + 0.25, 1.5);
    g1.scale.setScalar(0.86);
    g1.rotation.y = 0.35;
    treeGroup.add(g1);
    const g2 = createPresentMesh(0);
    g2.position.set(1.18, GROUND_Y + 0.23, 1.55);
    g2.scale.setScalar(0.8);
    g2.rotation.y = -0.4;
    treeGroup.add(g2);
    const g3 = createPresentMesh(2);
    g3.position.set(0.68, GROUND_Y + 0.19, 1.92);
    g3.scale.setScalar(0.66);
    g3.rotation.y = 0.15;
    treeGroup.add(g3);
  }

  /* ---------- Reindeer ---------- */
  function createReindeer() {
    const root = new THREE.Group();
    root.position.set(0, GROUND_Y, DEER_Z);
    const rig = new THREE.Group();
    root.add(rig);

    const fur = mat('#b97d52', { roughness: 0.85 });
    const cream = mat('#f8e6cf', { roughness: 0.9 });
    const hoof = mat('#6e4529', { roughness: 0.7 });
    const scarfMat = mat('#e63946', { roughness: 0.7 });
    const scarfDark = mat('#c92a3a', { roughness: 0.7 });
    const antlerMat = mat('#ecd09b', { roughness: 0.75 });
    const pink = mat('#ff9aa8', { roughness: 0.8 });
    const eyeBlack = basic('#2a1a12');
    const white = basic('#ffffff');
    const noseMat = mat('#ff3344', { roughness: 0.3, emissive: C('#ff2233'), emissiveIntensity: 0.55 });

    // feet
    [[-0.3, 0.14, 0.2], [0.3, 0.14, 0.2], [-0.32, 0.14, -0.18], [0.32, 0.14, -0.18]].forEach(([x, y, z]) => {
      ellipsoid(hoof, 0.17, 0.14, 0.21, x, y, z, rig);
      ellipsoid(fur, 0.115, 0.24, 0.115, x, y + 0.22, z, rig);
    });

    // body, belly, tail
    ellipsoid(fur, 0.58, 0.56, 0.48, 0, 0.86, 0, rig);
    ellipsoid(cream, 0.34, 0.32, 0.24, 0, 0.68, 0.28, rig);
    ellipsoid(cream, 0.17, 0.16, 0.15, 0, 0.82, -0.48, rig);

    // arms holding the sack
    beam(-0.46, 1.0, 0.2, -0.52, 0.84, 0.5, 0.1, fur, rig);
    beam(0.46, 1.0, 0.2, 0.52, 0.84, 0.5, 0.1, fur, rig);

    // scarf
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.09, 12, 28), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 1.3, 0.04);
    scarf.castShadow = true;
    rig.add(scarf);
    addHull(scarf, rig);
    const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.42, 0.08), scarfDark);
    scarfTail.position.set(0.24, 1.06, 0.4);
    scarfTail.rotation.set(0.18, 0, -0.16);
    scarfTail.castShadow = true;
    rig.add(scarfTail);
    addHull(scarfTail, rig);

    // head
    const head = new THREE.Group();
    head.position.set(0, 1.44, 0.06);
    rig.add(head);
    ellipsoid(fur, 0.52, 0.49, 0.46, 0, 0.4, 0.02, head);
    ellipsoid(cream, 0.34, 0.26, 0.2, 0, 0.29, 0.36, head);
    ellipsoid(pink, 0.085, 0.06, 0.035, -0.34, 0.34, 0.385, head);
    ellipsoid(pink, 0.085, 0.06, 0.035, 0.34, 0.34, 0.385, head);
    ellipsoid(noseMat, 0.15, 0.13, 0.15, 0, 0.38, 0.6, head);
    ellipsoid(white, 0.045, 0.032, 0.02, 0.05, 0.43, 0.735, head);

    const eyes = [];
    [-0.21, 0.21].forEach((x) => {
      const eg = new THREE.Group();
      eg.position.set(x, 0.53, 0.415);
      head.add(eg);
      ellipsoid(eyeBlack, 0.078, 0.092, 0.055, 0, 0, 0, eg);
      ellipsoid(white, 0.03, 0.03, 0.02, 0.025, 0.035, 0.04, eg);
      eyes.push(eg);
    });

    // ears
    [-1, 1].forEach((s) => {
      const ear = new THREE.Group();
      ear.position.set(s * 0.5, 0.6, 0);
      ear.rotation.z = -s * 0.62;
      head.add(ear);
      ellipsoid(fur, 0.17, 0.1, 0.075, s * 0.08, 0.06, 0, ear);
      ellipsoid(pink, 0.11, 0.058, 0.04, s * 0.08, 0.06, 0.045, ear);
    });

    // antlers
    const antlers = [
      [0.25, 0.82, 0, 0.4, 1.36, -0.02],
      [0.32, 1.08, 0, 0.64, 1.26, 0.02],
      [0.38, 1.28, 0, 0.34, 1.56, 0],
      [0.56, 1.24, 0.02, 0.58, 1.46, 0.02],
    ];
    antlers.forEach(([ax, ay, az, bx, by, bz]) => {
      beam(ax, ay, az, bx, by, bz, 0.055, antlerMat, head);
      beam(-ax, ay, az, -bx, by, bz, 0.055, antlerMat, head);
    });

    // catching sack (open top, tilted a little toward the sky so the opening is visible)
    const sack = new THREE.Group();
    sack.position.set(0, 0.78, 0.55);
    sack.rotation.x = -0.6;
    rig.add(sack);
    const sackMat = mat('#e63946', { roughness: 0.62 });
    ellipsoid(sackMat, 0.56, 0.48, 0.44, 0, -0.06, 0, sack);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 12, 32), cream);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 0.41, 0);
    rim.castShadow = true;
    sack.add(rim);
    addHull(rim, sack);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.37, 28), basic('#6d1220', { side: THREE.DoubleSide }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(0, 0.43, 0);
    sack.add(hole);
    const emblem = new THREE.Mesh(new THREE.ShapeGeometry(starShape(0.105, 0.05)), basic('#ffd166'));
    emblem.position.set(0, -0.14, 0.444);
    sack.add(emblem);

    return {
      root, rig, head, eyes, sack, scarfTail,
      catchT: 0, cheerT: 0, blinkT: rand(1.6, 3.4), blinkAnim: 0,
    };
  }

  /* ---------- Santa & the rainbow present ---------- */
  function buildSanta() {
    const g = new THREE.Group();
    const red = mat('#e63946', { roughness: 0.66 });
    const redDark = mat('#c92a3a', { roughness: 0.7 });
    const white = mat('#fff6ea', { roughness: 0.85 });
    const gold = mat('#ffd166', { roughness: 0.4, metalness: 0.25, emissive: C('#ffb703'), emissiveIntensity: 0.32 });
    const skin = mat('#ffcfae', { roughness: 0.8 });
    const dark = basic('#2a1a12');
    const pink = mat('#ff7f86', { roughness: 0.8 });
    const brown = mat('#b97d52', { roughness: 0.85 });
    const cream = mat('#f8e6cf', { roughness: 0.9 });
    const antlerMat = mat('#ecd09b', { roughness: 0.75 });

    function sbox(w, h, d, x, y, z, material, parent) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      if (material.isMeshToonMaterial && !material.userData.noOutline) {
        const o = new THREE.Mesh(new THREE.BoxGeometry(w + OUTLINE_T * 1.7, h + OUTLINE_T * 1.7, d + OUTLINE_T * 1.7), outlineMaterial());
        o.position.set(x, y, z);
        parent.add(o);
      }
      return mesh;
    }

    // sleigh
    const sleigh = new THREE.Group();
    g.add(sleigh);
    sbox(1.0, 0.28, 0.34, -0.05, 0.38, 0, red, sleigh);
    ellipsoid(red, 0.26, 0.24, 0.17, 0.5, 0.48, 0, sleigh);
    sbox(0.1, 0.5, 0.34, -0.55, 0.58, 0, red, sleigh);
    sbox(0.16, 0.07, 0.38, -0.55, 0.86, 0, gold, sleigh);
    sbox(0.2, 0.05, 0.36, 0.52, 0.73, 0, gold, sleigh);
    [-0.2, 0.2].forEach((z) => {
      sbox(1.5, 0.06, 0.06, 0.08, 0.0, z, gold, sleigh);
      sbox(0.06, 0.26, 0.06, -0.4, 0.16, z, gold, sleigh);
      sbox(0.06, 0.26, 0.06, 0.45, 0.16, z, gold, sleigh);
      ellipsoid(gold, 0.1, 0.1, 0.05, 0.86, 0.1, z, sleigh);
    });
    // sack of presents behind Santa
    ellipsoid(cream, 0.3, 0.28, 0.24, -0.3, 0.68, 0, sleigh);
    ellipsoid(redDark, 0.17, 0.1, 0.18, -0.3, 0.93, 0, sleigh);
    sbox(0.16, 0.16, 0.16, -0.44, 0.84, 0.07, mat('#5fb8ff', { roughness: 0.5 }), sleigh);
    sbox(0.05, 0.17, 0.17, -0.44, 0.84, 0.07, gold, sleigh);

    // Santa
    const man = new THREE.Group();
    man.position.set(0.1, 0.5, 0);
    g.add(man);
    ellipsoid(red, 0.26, 0.3, 0.26, 0, 0.2, 0, man);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.265, 0.07, 16), dark);
    belt.position.set(0, 0.09, 0);
    man.add(belt);
    addHull(belt, man);
    sbox(0.07, 0.09, 0.1, 0.255, 0.09, 0.03, gold, man);
    beam(0.12, 0.3, 0.16, 0.44, 0.28, 0.14, 0.07, red, man);
    ellipsoid(white, 0.075, 0.06, 0.075, 0.46, 0.28, 0.14, man);
    ellipsoid(skin, 0.165, 0.16, 0.155, 0.06, 0.56, 0, man);
    ellipsoid(white, 0.16, 0.19, 0.16, 0.16, 0.44, 0.02, man);
    ellipsoid(white, 0.09, 0.085, 0.1, 0.2, 0.545, 0.07, man);
    ellipsoid(pink, 0.048, 0.042, 0.048, 0.275, 0.575, 0.08, man);
    ellipsoid(dark, 0.022, 0.027, 0.022, 0.215, 0.63, 0.135, man);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.165, 0.36, 12), red);
    hat.position.set(0.0, 0.86, 0);
    hat.rotation.z = 0.5;
    man.add(hat);
    addHull(hat, man);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.045, 8, 16), white);
    brim.rotation.x = Math.PI / 2;
    brim.position.set(0.08, 0.675, 0);
    man.add(brim);
    addHull(brim, man);
    ellipsoid(white, 0.07, 0.07, 0.07, -0.115, 1.04, 0, man);

    // reindeer pulling the sleigh
    const pull = new THREE.Group();
    g.add(pull);
    const rx = 1.22;
    const ry = 0.62;
    ellipsoid(brown, 0.3, 0.21, 0.19, rx, ry, 0, pull);
    ellipsoid(cream, 0.16, 0.13, 0.14, rx + 0.14, ry + 0.25, 0, pull);
    ellipsoid(cream, 0.1, 0.075, 0.085, rx + 0.27, ry + 0.2, 0.03, pull);
    ellipsoid(pink, 0.042, 0.042, 0.042, rx + 0.35, ry + 0.21, 0.06, pull);
    ellipsoid(dark, 0.022, 0.026, 0.022, rx + 0.2, ry + 0.31, 0.115, pull);
    ellipsoid(brown, 0.075, 0.045, 0.04, rx + 0.08, ry + 0.37, 0.07, pull);
    ellipsoid(brown, 0.07, 0.07, 0.06, rx - 0.3, ry + 0.08, 0, pull);
    beam(rx + 0.13, ry + 0.36, 0, rx + 0.1, ry + 0.6, 0, 0.028, antlerMat, pull);
    beam(rx + 0.11, ry + 0.48, 0, rx - 0.03, ry + 0.56, 0, 0.024, antlerMat, pull);
    beam(rx + 0.16, ry + 0.36, 0, rx + 0.24, ry + 0.58, 0, 0.028, antlerMat, pull);
    beam(rx + 0.2, ry + 0.47, 0, rx + 0.33, ry + 0.54, 0, 0.024, antlerMat, pull);
    santaLegs = [];
    [-0.18, 0.16].forEach((dx, i) => {
      [-0.12, 0.12].forEach((dz) => {
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.3, 4, 8), brown);
        leg.position.set(rx + dx, ry - 0.32, dz);
        pull.add(leg);
        santaLegs.push({ mesh: leg, phase: i * Math.PI + (dz > 0 ? 0.5 : 0) });
      });
    });
    beam(0.62, 0.42, 0, rx - 0.24, ry + 0.02, 0, 0.022, gold, g);

    g.visible = false;
    scene.add(g);
    santaGroup = g;
    santaPull = pull;
  }

  function startSanta() {
    if (!santaGroup) return;
    santa.active = true;
    santa.progress = 0;
    santa.duration = 6.0;
    santa.dropped = false;
    santa.trailT = 0;
    santa.dir = Math.random() < 0.5 ? 1 : -1;
    const halfWAtZ = halfW * ((camZ - SANTA_Z) / camZ);
    const margin = 2.7;
    santa.startX = -santa.dir * (halfWAtZ + margin);
    santa.endX = santa.dir * (halfWAtZ + margin);
    santaGroup.visible = true;
    santaGroup.rotation.set(0, santa.dir === 1 ? 0 : Math.PI, 0);
    santaGroup.position.set(santa.startX, SANTA_Y, SANTA_Z);
    Sound.santa();
  }

  function stopSanta() {
    santa.active = false;
    santa.dropped = false;
    if (santaGroup) santaGroup.visible = false;
  }

  function updateSanta(dt) {
    if (!santa.active || !santaGroup) return;
    santa.progress += dt / santa.duration;
    if (santa.progress >= 1) {
      santa.active = false;
      santaGroup.visible = false;
      if (state.screen === 'playing' && !state.ending) santa.timer = rand(9.8, 14.5);
      return;
    }
    const x = lerp(santa.startX, santa.endX, santa.progress);
    const wave = santa.progress * Math.PI * 2 * 3.4;
    santaGroup.position.set(x, SANTA_Y + Math.sin(wave) * 0.06, SANTA_Z);
    santaGroup.rotation.z = Math.sin(wave + 0.7) * 0.035;
    for (let i = 0; i < santaLegs.length; i += 1) {
      const l = santaLegs[i];
      l.mesh.rotation.z = Math.sin(santa.progress * Math.PI * 2 * 13 + l.phase) * 0.55;
    }
    if (santaPull) santaPull.position.y = Math.abs(Math.sin(santa.progress * Math.PI * 2 * 6.5)) * 0.06;

    santa.trailT -= dt;
    if (santa.trailT <= 0 && santa.progress > 0.08 && santa.progress < 0.93) {
      santa.trailT = 0.075;
      const tx = x - santa.dir * 1.15 + rand(-0.15, 0.15);
      const ty = SANTA_Y + 0.35 + rand(-0.25, 0.3);
      burst(tx, ty, SANTA_Z + 0.2, ['#ffd166', '#fff3c4', '#ffc2d1', '#bfe6ff'], 1, 0.3, 0.3, 0.9, 0.2);
    }

    if (!santa.dropped && state.screen === 'playing' && !state.ending && santa.progress >= 0.5) {
      santa.dropped = true;
      spawnRainbowPresent(clamp(x, -0.7, 0.7), SANTA_Y - 0.2, SANTA_Z + 0.7);
    }
  }

  function spawnRainbowPresent(x0, y0, z0) {
    if (activePresents.some((p) => p.special)) return null;
    const maxX = Math.max(0.55, Math.min(1.3, halfW - 0.55));
    const spawnX = clamp(x0, -maxX, maxX);
    const startY = y0;
    const speed = 1.85;
    const dur = Math.max(0.8, (startY - GROUND_Y) / speed);
    const targetX = clamp(state.deerX + rand(-0.3, 0.3), -maxX, maxX);
    const endX = clamp(
      targetX + (clamp(state.deerX, -deerLimit, deerLimit) - targetX) * 0.7,
      -deerLimit - 0.15, deerLimit + 0.15
    );
    const group = acquireRainbowMesh();
    const size = 1.14;
    group.visible = true;
    group.position.set(spawnX, startY, z0);
    group.scale.setScalar(0.001);
    group.rotation.set(0, rand(0, Math.PI * 2), 0);
    activePresents.push({
      group, spawnX, endX, spawnZ: z0, startY, dur, size, t: 0, state: 'fall', special: true, value: RAINBOW_VALUE,
      sway: 0.06, phase: rand(0, Math.PI * 2), spin: 0.9, baseRot: rand(0, Math.PI * 2),
      caughtT: 0, fromX: 0, fromY: 0, fromZ: 0, trailT: 0,
    });
    Sound.santaDrop();
    burst(spawnX, startY, z0 + 0.2, ['#ff8fa3', '#ffd166', '#9be7ff', '#b8f2c9', '#d7b6ff', '#ffffff'], 8, 1.6, 0.36, 0.6, 1.2);
    return group;
  }

  function createRainbowMesh() {
    const g = new THREE.Group();
    const cols = ['#ff5d68', '#ffa14a', '#ffe066', '#6fdc8c', '#5fb8ff', '#a78bfa'];
    const bandH = 0.46 / 6;
    cols.forEach((c, i) => {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, bandH + 0.004, 0.46),
        mat(c, { roughness: 0.42, emissive: C(c), emissiveIntensity: 0.28 })
      );
      m.position.y = -0.23 + bandH * (i + 0.5);
      g.add(m);
    });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.56, 0.54), outlineMaterial());
    g.add(hull);
    const ribbonMat = mat('#fff8e8', { roughness: 0.4, emissive: C('#fff3c4'), emissiveIntensity: 0.35 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.55, 0.5), ribbonMat));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.12, 0.5), ribbonMat));
    const top1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 0.5), ribbonMat);
    top1.position.y = 0.255;
    g.add(top1);
    const top2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.035, 0.12), ribbonMat);
    top2.position.y = 0.255;
    g.add(top2);
    const bowMat = mat('#ffd166', { roughness: 0.35, emissive: C('#ffb703'), emissiveIntensity: 0.4 });
    [-1, 1].forEach((s) => {
      const loop = new THREE.Mesh(SPHERE, bowMat);
      loop.scale.set(0.13, 0.075, 0.06);
      loop.position.set(s * 0.115, 0.33, 0);
      loop.rotation.z = s * 0.45;
      g.add(loop);
    });
    const knot = new THREE.Mesh(SPHERE, bowMat);
    knot.scale.setScalar(0.06);
    knot.position.set(0, 0.335, 0.02);
    g.add(knot);
    const glowMat = new THREE.SpriteMaterial({
      map: snowTex, color: C('#fff0b8'), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    rainbowGlow = new THREE.Sprite(glowMat);
    rainbowGlow.scale.setScalar(1.45);
    rainbowGlow.position.set(0, 0.05, 0.1);
    g.add(rainbowGlow);
    g.visible = false;
    scene.add(g);
    return g;
  }

  function acquireRainbowMesh() {
    if (!rainbowMesh) rainbowMesh = createRainbowMesh();
    rainbowMesh.visible = true;
    return rainbowMesh;
  }

  /* ---------- Sparkles ---------- */
  function initSparkleSprites() {
    sparkles = [];
    const N = 64;
    for (let i = 0; i < N; i += 1) {
      const material = new THREE.SpriteMaterial({
        map: snowTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      scene.add(sprite);
      sparkles.push({
        sprite, material, active: false, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, size: 0.3, gravity: 2,
      });
    }
  }

  function burst(x, y, z, colors, count, power, sizeBase, lifeBase, gravity) {
    let spawned = 0;
    for (let i = 0; i < sparkles.length && spawned < count; i += 1) {
      const s = sparkles[i];
      if (s.active) continue;
      spawned += 1;
      const a = Math.random() * Math.PI * 2;
      const sp = power * rand(0.4, 1.15);
      s.active = true;
      s.life = 0;
      s.maxLife = lifeBase * rand(0.7, 1.25);
      s.sprite.position.set(x + rand(-0.26, 0.26), y + rand(-0.16, 0.16), z);
      s.vx = Math.cos(a) * sp;
      s.vy = Math.abs(Math.sin(a)) * sp * 1.1 + power * 0.3;
      s.vz = rand(-0.15, 0.4);
      s.size = sizeBase * rand(0.65, 1.4);
      s.gravity = gravity;
      s.material.color.copy(C(colors[Math.floor(Math.random() * colors.length)]));
      s.material.opacity = 1;
      s.sprite.scale.setScalar(s.size);
      s.sprite.visible = true;
    }
  }

  function updateSparkles(dt) {
    for (let i = 0; i < sparkles.length; i += 1) {
      const s = sparkles[i];
      if (!s.active) continue;
      s.life += dt;
      const k = s.life / s.maxLife;
      if (k >= 1) {
        s.active = false;
        s.sprite.visible = false;
        continue;
      }
      s.vy -= s.gravity * dt;
      s.sprite.position.x += s.vx * dt;
      s.sprite.position.y += s.vy * dt;
      s.sprite.position.z += s.vz * dt;
      const grow = Math.min(1, s.life / 0.12);
      const sc = s.size * (0.5 + 0.7 * grow) * (1 - k * 0.5);
      s.sprite.scale.setScalar(Math.max(0.001, sc));
      s.material.opacity = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
    }
  }

  /* ---------- Init ---------- */
  function initThree() {
    SPHERE = new THREE.SphereGeometry(1, 24, 18);
    camZ = HALF_H / Math.tan(THREE.MathUtils.degToRad(CAM_FOV / 2));
    camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.1, 80);
    camera.position.set(0, 0, camZ);
    camera.lookAt(0, 0, 0);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // 3-step cel-shading ramp (shadow / mid / light)
    TOON_GRADIENT = new THREE.DataTexture(new Uint8Array([76, 76, 166, 255]), 4, 1, THREE.RedFormat);
    TOON_GRADIENT.minFilter = THREE.NearestFilter;
    TOON_GRADIENT.magFilter = THREE.NearestFilter;
    TOON_GRADIENT.generateMipmaps = false;
    TOON_GRADIENT.needsUpdate = true;

    scene = new THREE.Scene();
    scene.background = makeSkyTexture();
    scene.fog = new THREE.FogExp2(C('#4f63cf'), 0.007);

    const hemi = new THREE.HemisphereLight(C('#eef4ff'), C('#8a7ae6'), 1.05);
    scene.add(hemi);
    const ambient = new THREE.AmbientLight(C('#b9c8ff'), 0.28);
    scene.add(ambient);

    const key = new THREE.DirectionalLight(C('#fff4dc'), 1.95);
    key.position.set(4, 7.5, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -6;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 30;
    key.shadow.bias = -0.0006;
    scene.add(key);

    const fill = new THREE.DirectionalLight(C('#9cc8ff'), 0.7);
    fill.position.set(-6, 4, 6);
    scene.add(fill);

    const frontLight = new THREE.PointLight(C('#ffefd6'), 0.6, 28);
    frontLight.position.set(0, 1.2, 8.5);
    scene.add(frontLight);

    snowTex = makeGlowTexture();
    buildSkyAndSnow();
    buildGround();
    buildPresentAssets();
    buildTree();
    deer = createReindeer();
    scene.add(deer.root);
    buildSanta();
    initSparkleSprites();
    resize();

    window.addEventListener('resize', resize);
    if (window.ResizeObserver) {
      try {
        new ResizeObserver(resize).observe(app);
      } catch (e) { /* ignore */ }
    }
  }

  function resize() {
    if (!renderer || !camera) return;
    const w = app.clientWidth || 1;
    const h = app.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    halfW = HALF_H * camera.aspect;
    const starScale = renderer.getPixelRatio() * Math.max(0.72, h / 844);
    if (starDust) starDust.material.uniforms.uScale.value = starScale;
    if (starSparkle) starSparkle.material.uniforms.uScale.value = starScale;
    // keep the whole reindeer (which sits slightly closer to the camera) on screen
    deerLimit = Math.max(0.6, halfW * ((camZ - DEER_Z) / camZ) - 0.74);
    state.targetX = clamp(state.targetX, -deerLimit, deerLimit);
    state.deerX = clamp(state.deerX, -deerLimit, deerLimit);
    if (deer) deer.root.position.x = state.deerX;
    if (openState.cells.length) layoutToyGrid();
  }

  /* ============================================================
     Present spawning & gameplay
     ============================================================ */
  function spawnPresent(forceX, forceY) {
    if (activePresents.length >= MAX_PRESENTS) return null;
    const lv = LEVELS[state.level];
    const maxX = Math.max(0.55, Math.min(1.3, halfW - 0.55));
    const startY = typeof forceY === 'number' ? forceY : rand(-0.55, 1.55);
    const envR = Math.max(0.22, envelopeRadius(startY) * 0.82);
    const spawnX = typeof forceX === 'number' ? clamp(forceX, -maxX, maxX) : rand(-1, 1) * envR;

    let targetX;
    if (state.spawned < 2 && state.level === 0) {
      targetX = state.deerX + rand(-0.22, 0.22);
    } else {
      targetX = rand(-1, 1) * Math.min(lv.span, maxX);
    }
    targetX = clamp(targetX, -maxX, maxX);
    const endX = clamp(
      targetX + (clamp(state.deerX, -deerLimit, deerLimit) - targetX) * lv.homing,
      -deerLimit - 0.15, deerLimit + 0.15
    );
    const speed = lv.speed * rand(0.94, 1.06);
    const dur = Math.max(0.5, (startY - GROUND_Y) / speed);

    const group = acquirePresent();
    const size = rand(0.9, 1.1);
    group.visible = true;
    group.position.set(spawnX, startY, -1.5);
    group.scale.setScalar(0.001);
    group.rotation.set(0, rand(0, Math.PI * 2), 0);

    activePresents.push({
      group, spawnX, endX, spawnZ: -1.5, startY, dur, size, t: 0,
      state: 'fall', special: false, value: 1, trailT: 0,
      sway: rand(0.05, 0.11), phase: rand(0, Math.PI * 2),
      spin: rand(0.6, 1.1) * (Math.random() < 0.45 ? -1 : 1),
      baseRot: rand(0, Math.PI * 2), caughtT: 0, fromX: 0, fromY: 0, fromZ: 0,
    });
    state.spawned += 1;
    return group;
  }

  function releasePresent(index) {
    const p = activePresents[index];
    if (!p) return;
    p.group.visible = false;
    if (!p.special) presentPool.push(p.group);
    activePresents.splice(index, 1);
  }

  function clearPresents() {
    for (let i = activePresents.length - 1; i >= 0; i -= 1) {
      const p = activePresents[i];
      p.group.visible = false;
      if (!p.special) presentPool.push(p.group);
    }
    activePresents.length = 0;
  }

  function catchPresent(p, x, y, z) {
    p.state = 'caught';
    p.caughtT = 0;
    p.fromX = x;
    p.fromY = y;
    p.fromZ = z;

    state.caught += p.special ? RAINBOW_VALUE : 1;
    state.streak += 1;
    state.missStreak = 0;
    if (state.streak >= 3) {
      state.streak = 0;
      state.level = Math.min(LEVELS.length - 1, state.level + 1);
    }

    hudCount.textContent = String(state.caught);
    restartAnim(hudPill, 'pop');
    deer.catchT = 0.36;
    if (p.special) {
      burst(state.deerX, CATCH_Y + 0.22, PRESENT_Z - 0.05, ['#ff5d68', '#ffa14a', '#ffe066', '#6fdc8c', '#5fb8ff', '#a78bfa', '#ff9ad0'], 20, 3.1, 0.42, 0.8, 3.6);
      burst(state.deerX, CATCH_Y + 0.4, PRESENT_Z, ['#fff3c4', '#ffffff'], 8, 2.0, 0.34, 0.6, 2.5);
      Sound.rainbow();
    } else {
      burst(state.deerX, CATCH_Y + 0.22, PRESENT_Z - 0.05, ['#ffd166', '#fff3c4', '#ff9fb2', '#9fe8ff'], 12, 2.7, 0.34, 0.62, 4.2);
      Sound.catchNote(state.comboIndex);
    }
    state.comboIndex += 1;
  }

  function missPresent(x) {
    state.streak = 0;
    state.missStreak += 1;
    if (state.missStreak >= 2) {
      state.missStreak = 0;
      state.level = Math.max(0, state.level - 1);
    }
    // gentle encouragement: reindeer does a tiny hop, snow puff, soft sound
    if (deer.catchT <= 0) deer.cheerT = 0.36;
    burst(x, GROUND_Y + 0.12, PRESENT_Z - 0.1, ['#ffe6b8', '#d7ecff', '#ffffff'], 6, 1.0, 0.26, 0.5, 1.6);
    Sound.miss();
  }

  function updatePresents(dt) {
    const lv = LEVELS[state.level];
    for (let i = activePresents.length - 1; i >= 0; i -= 1) {
      const p = activePresents[i];
      const g = p.group;
      p.t += dt;

      if (p.state === 'caught') {
        p.caughtT += dt;
        const k = clamp(p.caughtT / 0.24, 0, 1);
        const e = k * k * (3 - 2 * k);
        g.position.x = lerp(p.fromX, state.deerX, e);
        g.position.y = lerp(p.fromY, CATCH_Y - 0.3, e) + Math.sin(Math.PI * k) * 0.12;
        g.position.z = lerp(p.fromZ, PRESENT_Z - 0.33, e);
        g.rotation.y += dt * 9;
        g.scale.setScalar(Math.max(0.001, p.size * lerp(1, 0.22, e)));
        if (k >= 1) releasePresent(i);
        continue;
      }

      const u = clamp(p.t / p.dur, 0, 1);
      const y = p.startY - (p.startY - GROUND_Y) * Math.pow(u, 1.08);
      const drift = easeOutCubic(clamp(p.t / 0.75, 0, 1));
      const x = lerp(p.spawnX, p.endX, drift) + p.sway * Math.sin(p.t * 1.9 + p.phase) * clamp(p.t / 0.7, 0, 1);
      const z = lerp(p.spawnZ, PRESENT_Z, easeInOutCubic(clamp(p.t / 0.8, 0, 1)));
      g.position.set(x, y, z);
      const pop = easeOutBack(clamp(p.t / 0.24, 0, 1));
      g.scale.setScalar(Math.max(0.001, p.size * pop));
      g.rotation.set(
        Math.sin(p.t * 2.1 + p.phase) * 0.24,
        p.baseRot + p.t * p.spin,
        Math.cos(p.t * 1.7 + p.phase) * 0.2
      );

      if (p.special) {
        p.trailT -= dt;
        if (p.trailT <= 0 && p.state === 'fall') {
          p.trailT = 0.085;
          burst(x + rand(-0.1, 0.1), y + rand(-0.05, 0.2), z + 0.08, ['#ff8fa3', '#ffd166', '#9be7ff', '#b8f2c9', '#d7b6ff'], 1, 0.2, 0.3, 0.65, 0.2);
        }
      }

      if (p.state === 'fall' && y <= CATCH_Y) {
        if (Math.abs(x - state.deerX) <= lv.catchW + 0.06) {
          catchPresent(p, x, y, z);
        } else {
          p.state = 'drop';
        }
      } else if (p.state === 'drop' && y <= GROUND_Y + 0.06) {
        missPresent(x);
        releasePresent(i);
      }
    }
  }

  /* ============================================================
     Reindeer animation
     ============================================================ */
  function updateDeer(dt, t) {
    let keyDir = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) keyDir -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) keyDir += 1;
    if (keyDir !== 0 && state.screen === 'playing') {
      state.targetX = clamp(state.targetX + keyDir * 4.2 * dt, -deerLimit, deerLimit);
    }

    const dx = state.targetX - state.deerX;
    state.deerX = clamp(state.deerX + dx * (1 - Math.exp(-16 * dt)), -deerLimit, deerLimit);
    deer.root.position.x = state.deerX;

    let hop = 0;
    let sy = 1;
    let sx = 1;
    let headZ = 0;

    if (deer.catchT > 0) {
      deer.catchT = Math.max(0, deer.catchT - dt);
      const u = 1 - deer.catchT / 0.36;
      hop += Math.sin(Math.PI * u) * 0.2;
      sy = 1 + Math.sin(Math.PI * 2 * u) * 0.075;
      sx = 1 - Math.sin(Math.PI * 2 * u) * 0.05;
      headZ += Math.sin(Math.PI * u) * 0.08;
    }
    if (deer.cheerT > 0) {
      deer.cheerT = Math.max(0, deer.cheerT - dt);
      const k = deer.cheerT / 0.36;
      hop += Math.abs(Math.sin(deer.cheerT * 13)) * 0.09 * k;
    }

    // blinking eyes
    deer.blinkT -= dt;
    if (deer.blinkT <= 0) {
      deer.blinkT = rand(2.2, 4.6);
      deer.blinkAnim = 0.14;
    }
    let eyeY = 1;
    if (deer.blinkAnim > 0) {
      deer.blinkAnim = Math.max(0, deer.blinkAnim - dt);
      const b = 1 - deer.blinkAnim / 0.14;
      eyeY = 0.12 + 0.88 * Math.abs(b * 2 - 1);
    }
    deer.eyes.forEach((e) => { e.scale.y = eyeY; });

    // idle bob + squash & stretch
    deer.rig.position.y = Math.sin(t * 2.4) * 0.022 + hop;
    deer.rig.scale.set(sx, sy, sx);

    // look toward the lowest present
    let look = 0;
    if (state.screen === 'playing') {
      let best = null;
      for (let i = 0; i < activePresents.length; i += 1) {
        const p = activePresents[i];
        if (p.state !== 'fall' && p.state !== 'drop') continue;
        if (!best || p.group.position.y < best.group.position.y) best = p;
      }
      if (best) look = clamp((best.group.position.x - state.deerX) * 0.32, -0.24, 0.24);
    }
    headZ += -look;
    deer.head.rotation.z += (headZ - deer.head.rotation.z) * Math.min(1, dt * 10);
    deer.head.rotation.x = Math.sin(t * 1.6) * 0.025;

    const lean = clamp(-dx * 0.1, -0.12, 0.12);
    deer.rig.rotation.z += (lean - deer.rig.rotation.z) * Math.min(1, dt * 10);
    deer.scarfTail.rotation.x = 0.18 + Math.sin(t * 2.2) * 0.08;
  }

  /* ============================================================
     Ambient animation
     ============================================================ */
  function updateAmbient(dt, t) {
    const pos = snowGeo.attributes.position.array;
    for (let i = 0; i < snowCount; i += 1) {
      const s = snowData[i];
      s.y -= s.speed * dt;
      s.x += Math.sin(t * 0.9 + s.phase) * s.amp * dt;
      if (s.y < GROUND_Y + 0.02) {
        s.y = 5.0 + rand(0, 0.6);
        s.x = rand(-6, 6);
      }
      pos[i * 3] = s.x;
      pos[i * 3 + 1] = s.y;
      pos[i * 3 + 2] = s.z;
    }
    snowGeo.attributes.position.needsUpdate = true;

    if (starDust) starDust.material.uniforms.uTime.value = t;
    if (starSparkle) starSparkle.material.uniforms.uTime.value = t;
    updateShootingStar(dt);

    treeStar.position.y = 2.68 + Math.sin(t * 1.8) * 0.035;
    treeStar.rotation.y = -0.1 + Math.sin(t * 0.9) * 0.34;
    starGlow.position.y = treeStar.position.y;
    starGlow.scale.setScalar(2.3 + Math.sin(t * 2.4) * 0.18);
    starLight.intensity = 0.9 + Math.sin(t * 2.4) * 0.12;

    for (let i = 0; i < bulbs.length; i += 1) {
      const b = bulbs[i];
      const k = Math.max(0.45, 0.74 + 0.34 * Math.sin(t * 2.7 + b.phase));
      b.mesh.scale.setScalar(0.06 * k);
      b.glow.scale.setScalar(0.36 * k);
    }
    if (rainbowGlow && rainbowMesh && rainbowMesh.visible) {
      rainbowGlow.scale.setScalar(1.45 + Math.sin(t * 6) * 0.18);
    }
  }

  /* ============================================================
     Screens & round lifecycle
     ============================================================ */
  function setScreen(name) {
    state.screen = name;
    const isTitle = name === 'title';
    const isPlaying = name === 'playing';
    const isReward = name === 'reward' || name === 'opening';
    screenTitle.classList.toggle('is-hidden', !isTitle);
    screenTitle.setAttribute('aria-hidden', String(!isTitle));
    hud.classList.toggle('is-hidden', !isPlaying);
    hud.setAttribute('aria-hidden', String(!isPlaying));
    screenReward.classList.toggle('is-hidden', !isReward);
    screenReward.setAttribute('aria-hidden', String(!isReward));
    btnMute.classList.toggle('is-hidden', isTitle);
    if (treeGroup) treeGroup.visible = !isTitle;
  }

  function updateGaugeUI(remain) {
    timeFill.style.width = (remain * 100).toFixed(2) + '%';
    timeKnob.style.left = 'calc(13px + (100% - 26px) * ' + remain.toFixed(4) + ')';
    const secLeft = Math.ceil(ROUND_SECONDS * remain);
    if (secLeft !== lastGaugeSec) {
      lastGaugeSec = secLeft;
      timebar.setAttribute('aria-valuenow', String(secLeft));
    }
  }

  function resetRound() {
    clearPresents();
    stopSanta();
    santa.timer = rand(6.5, 10);
    state.time = 0;
    state.spawned = 0;
    state.caught = 0;
    state.streak = 0;
    state.missStreak = 0;
    state.level = 0;
    state.spawnTimer = 0.45;
    state.ending = false;
    state.endTimer = 0;
    state.comboIndex = 0;
    state.deerX = 0;
    state.targetX = 0;
    lastGaugeSec = ROUND_SECONDS;
    updateGaugeUI(1);
    openState.done = true;
    openState.cells = [];
    openState.total = 0;
    openState.revealed = 0;
    openState.finishDelay = 0;
    rewardCard.classList.remove('is-complete');
    if (deer) {
      deer.root.position.x = 0;
      deer.catchT = 0;
      deer.cheerT = 0;
      deer.head.rotation.z = 0;
      deer.rig.rotation.z = 0;
    }
    hudCount.textContent = '0';
  }

  function startRound() {
    Sound.start();
    resetRound();
    deer.root.visible = true;
    setScreen('playing');
  }

  /* ---------- Present opening time ---------- */
  function layoutToyGrid() {
    const n = openState.cells.length;
    if (!n || !toyGridWrap) return;
    const w = toyGridWrap.clientWidth;
    const h = toyGridWrap.clientHeight;
    if (w < 20 || h < 20) return;
    const gap = w < 290 ? 4 : 6;
    let best = null;
    const maxCols = Math.min(8, n);
    for (let cols = 1; cols <= maxCols; cols += 1) {
      const rows = Math.ceil(n / cols);
      const cw = (w - (cols - 1) * gap) / cols;
      const ch = (h - (rows - 1) * gap) / rows;
      const cell = Math.min(cw, ch, 104);
      if (cell <= 0) continue;
      const balance = Math.abs(cols - rows);
      if (
        !best ||
        cell > best.cell + 0.01 ||
        (Math.abs(cell - best.cell) <= 0.01 && (balance < best.balance || (balance === best.balance && cols > best.cols)))
      ) {
        best = { cols, cell, gap, balance };
      }
    }
    if (!best) best = { cols: Math.min(n, 5), cell: 36, gap: 4 };
    const px = Math.max(16, Math.floor(best.cell));
    toyGrid.style.gridTemplateColumns = 'repeat(' + best.cols + ', ' + px + 'px)';
    toyGrid.style.gap = best.gap + 'px';
    toyGrid.style.setProperty('--cell', px + 'px');
  }

  function startOpening() {
    const count = Math.max(1, Math.min(60, state.caught));
    openState.cells = [];
    openState.total = count;
    openState.revealed = 0;
    openState.timer = -0.05;
    openState.done = false;
    openState.finishDelay = 0;
    openState.lastToy = -1;
    rewardCard.classList.remove('is-complete');
    rewardTitle.textContent = 'あけちゃおう！';
    rewardTitle.classList.remove('title-pop');
    openHintMain.textContent = 'タップで あける';
    openSubPre.textContent = 'のこり ';
    openSubPre.hidden = false;
    openLeft.hidden = false;
    openSubPost.hidden = false;
    openLeft.textContent = String(count);
    toyGrid.innerHTML = '';
    for (let i = 0; i < count; i += 1) {
      const cell = document.createElement('div');
      cell.className = 'toy-cell is-closed' + (i === 0 ? ' is-next' : '');
      cell.innerHTML = '<div class="toy-inner"><svg class="toy-icon" viewBox="0 0 64 64" aria-hidden="true"><use href="#ico-gift"></use></svg></div>';
      toyGrid.appendChild(cell);
      openState.cells.push(cell);
    }
    setScreen('opening');
    layoutToyGrid();
    restartAnim(rewardCard, 'pop');
    Sound.opening();
  }

  function revealNextToy() {
    if (state.screen !== 'opening' || openState.done || openState.revealed >= openState.total) return;
    const idx = openState.revealed;
    const cell = openState.cells[idx];
    if (!cell) return;
    let ti = Math.floor(Math.random() * TOYS.length);
    if (ti === openState.lastToy && TOYS.length > 1) ti = (ti + 1 + Math.floor(Math.random() * (TOYS.length - 1))) % TOYS.length;
    openState.lastToy = ti;
    const toy = TOYS[ti];
    cell.classList.remove('is-closed', 'is-next');
    cell.classList.add('is-open');
    cell.style.setProperty('--tint', TOY_TINTS[Math.floor(Math.random() * TOY_TINTS.length)]);
    cell.innerHTML =
      '<span class="cell-burst" aria-hidden="true"></span>' +
      '<span class="cell-spark cs1" aria-hidden="true"><svg viewBox="0 0 32 32"><use href="#ico-sparkle"></use></svg></span>' +
      '<span class="cell-spark cs2" aria-hidden="true"><svg viewBox="0 0 32 32"><use href="#ico-sparkle"></use></svg></span>' +
      '<span class="cell-spark cs3" aria-hidden="true"><svg viewBox="0 0 32 32"><use href="#ico-sparkle"></use></svg></span>' +
      '<div class="toy-pop"><svg class="toy-icon" viewBox="0 0 64 64" role="img" aria-label="' + toy.name + '"><use href="#toy-' + toy.id + '"></use></svg></div>';
    openState.revealed += 1;
    openState.timer = 0;
    if (idx + 1 < openState.total) openState.cells[idx + 1].classList.add('is-next');
    Sound.toyPop(idx);
    if (openState.revealed >= openState.total) {
      openState.done = true;
      openState.finishDelay = 0.65;
      openHintMain.textContent = 'やったね！';
      openSubPre.textContent = 'ぜんぶ あいたよ！';
      openLeft.hidden = true;
      openSubPost.hidden = true;
    } else {
      openLeft.textContent = String(openState.total - openState.revealed);
    }
  }

  function updateStickerStrip(newIdx) {
    stripEls.forEach((el, i) => {
      el.classList.remove('is-new', 'is-owned', 'is-locked');
      const owned = save.stickers.includes(i);
      el.classList.add(owned ? 'is-owned' : 'is-locked');
      const old = el.querySelector('.new-badge');
      if (old) old.remove();
      if (i === newIdx) {
        el.classList.add('is-new');
        const badge = document.createElement('span');
        badge.className = 'new-badge';
        badge.textContent = 'NEW';
        el.appendChild(badge);
      }
    });
  }

  function completeOpening() {
    if (state.screen !== 'opening') return;
    setScreen('reward');
    rewardCard.classList.add('is-complete');
    rewardTitle.textContent = pendingReward.title;
    rewardTitle.classList.remove('title-pop');
    void rewardTitle.offsetWidth;
    rewardTitle.classList.add('title-pop');
    rewardEarned.textContent = String(pendingReward.earned);
    rewardTotal.textContent = 'ほし ぜんぶで ' + save.stars + ' こ';
    rewardNote.textContent = pendingReward.note;
    updateStickerStrip(pendingReward.newIdx);
    restartAnim(rewardReveal, 'reveal-pop');
    Sound.reward();
    if (pendingReward.newIdx >= 0) {
      window.setTimeout(() => {
        if (state.screen === 'reward') Sound.sticker();
      }, 760);
    }
  }

  function updateOpening(dt) {
    if (!openState.done) {
      openState.timer += dt;
      const interval = Math.max(0.16, 0.34 - openState.revealed * 0.005);
      if (openState.timer >= interval) revealNextToy();
    } else if (openState.finishDelay > 0) {
      openState.finishDelay -= dt;
      if (openState.finishDelay <= 0) completeOpening();
    }
  }

  function finishRound() {
    if (state.screen !== 'playing') return;
    clearPresents();
    stopSanta();
    const caught = state.caught;
    let earned = Math.max(1, caught);
    let note = '';
    let newIdx = -1;

    if (save.stickers.length < STICKER_ORDER.length) {
      newIdx = STICKER_ORDER.find((i) => !save.stickers.includes(i));
      save.stickers.push(newIdx);
      save.stickers.sort((a, b) => a - b);
    } else {
      earned += 3;
      note = 'シール ぜんぶ あつめたね！ ＋ほし3こ';
    }
    save.stars += earned;
    persistSave();

    pendingReward = {
      earned,
      newIdx,
      note,
      title: caught >= 16 ? 'すごい！' : caught >= 8 ? 'じょうず！' : 'やったね！',
    };
    startOpening();
  }

  function goTitle() {
    clearPresents();
    stopSanta();
    openState.done = true;
    openState.finishDelay = 0;
    deer.root.visible = false;
    setScreen('title');
  }

  /* ============================================================
     Input
     ============================================================ */
  function clientToWorldX(clientX) {
    const rect = app.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    return clamp(nx * halfW, -deerLimit, deerLimit);
  }

  function bindInput() {
    app.addEventListener('pointerdown', (e) => {
      if (state.screen !== 'playing') return;
      if (e.target && e.target.closest && e.target.closest('button')) return;
      if (dragId !== null) return;
      dragId = e.pointerId;
      dragging = true;
      state.targetX = clientToWorldX(e.clientX);
      try { app.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    app.addEventListener('pointermove', (e) => {
      if (state.screen !== 'playing') return;
      if (e.pointerType === 'mouse' || (dragging && e.pointerId === dragId)) {
        state.targetX = clientToWorldX(e.clientX);
      }
    });
    const stopDrag = (e) => {
      if (e && e.pointerId !== undefined && dragId !== null && e.pointerId !== dragId) return;
      dragging = false;
      dragId = null;
    };
    app.addEventListener('pointerup', stopDrag);
    app.addEventListener('pointercancel', stopDrag);
    app.addEventListener('lostpointercapture', stopDrag);

    window.addEventListener('keydown', (e) => {
      if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(e.code)) {
        keys.add(e.code);
        if (state.screen === 'playing') e.preventDefault();
      } else if ((e.code === 'Space' || e.code === 'Enter') && state.screen === 'opening') {
        const tag = e.target && e.target.tagName;
        if (tag !== 'BUTTON') {
          e.preventDefault();
          revealNextToy();
        }
      }
    });
    window.addEventListener('keyup', (e) => { keys.delete(e.code); });
    window.addEventListener('blur', () => { keys.clear(); dragging = false; dragId = null; });

    document.addEventListener('touchmove', (e) => {
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());

    screenReward.addEventListener('pointerdown', (e) => {
      if (state.screen !== 'opening') return;
      if (e.target && e.target.closest && e.target.closest('button')) return;
      e.preventDefault();
      revealNextToy();
    });

    btnPlay.addEventListener('click', () => { startRound(); });
    btnReplay.addEventListener('click', () => { startRound(); });
    btnHome.addEventListener('click', () => {
      Sound.tap();
      goTitle();
    });
    btnMute.addEventListener('click', () => {
      muted = !muted;
      Sound.setMuted(muted);
      applyMuteUI();
      try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) { /* ignore */ }
      if (!muted) Sound.tap();
    });
  }

  /* ============================================================
     Main loop
     ============================================================ */
  function update(dt, t) {
    updateAmbient(dt, t);
    updateSparkles(dt);

    if (state.screen === 'playing') {
      state.time += dt;
      const remain = clamp(1 - state.time / ROUND_SECONDS, 0, 1);
      updateGaugeUI(remain);
      if (!state.ending) {
        if (state.time >= ROUND_SECONDS) {
          state.ending = true;
          state.endTimer = 0;
          updateGaugeUI(0);
        } else {
          state.spawnTimer -= dt;
          if (state.spawnTimer <= 0 && activePresents.length < LEVELS[state.level].maxActive) {
            spawnPresent();
            state.spawnTimer = LEVELS[state.level].interval * rand(0.86, 1.14);
          }
          if (santa.active) {
            updateSanta(dt);
          } else {
            santa.timer -= dt;
            if (santa.timer <= 0 && state.time < ROUND_SECONDS - 4.2) startSanta();
          }
        }
      } else {
        if (santa.active) updateSanta(dt);
        state.endTimer += dt;
        if (activePresents.length === 0 || state.endTimer > 3.6) {
          finishRound();
          return;
        }
      }
      updateDeer(dt, t);
      updatePresents(dt);
    } else if (state.screen === 'opening') {
      updateOpening(dt);
    } else if (state.screen === 'reward') {
      updateDeer(dt, t);
    }
  }

  function frame(now) {
    window.requestAnimationFrame(frame);
    if (!lastFrame) lastFrame = now;
    const dt = Math.min(0.12, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    clock += dt;
    update(dt, clock);
    renderer.render(scene, camera);
  }

  /* ============================================================
     Boot
     ============================================================ */
  buildStickerStrip();
  applyMuteUI();
  initThree();
  bindInput();
  setScreen('title');
  deer.root.visible = false;
  window.requestAnimationFrame(frame);

  // Small debug hook used for automated checks (not used by the game itself).
  window.__xmasDebug = {
    state,
    save: () => save,
    start: startRound,
    end: () => {
      if (state.screen === 'playing') {
        state.ending = true;
        state.endTimer = 99;
        finishRound();
      }
    },
    forceFinish: finishRound,
    finishOpening: () => {
      if (state.screen !== 'opening') return;
      while (openState.revealed < openState.total) revealNextToy();
      openState.done = true;
      openState.finishDelay = 0;
      completeOpening();
    },
    spawnAt: (x, y) => spawnPresent(x, y),
    spawnRainbow: (x, y, z) => spawnRainbowPresent(typeof x === 'number' ? x : 0, typeof y === 'number' ? y : 3.0, typeof z === 'number' ? z : -1.2),
    startSanta: () => { if (!santa.active && state.screen === 'playing') startSanta(); },
    goTitle,
    setDeerX: (x) => { state.targetX = x; state.deerX = clamp(x, -deerLimit, deerLimit); },
    getLevel: () => state.level,
    getPresents: () => activePresents.map((p) => ({
      x: p.group.position.x, y: p.group.position.y, z: p.group.position.z, state: p.state,
      special: !!p.special, value: p.value || 1,
    })),
    getOpen: () => ({ total: openState.total, revealed: openState.revealed, done: openState.done }),
    getSanta: () => ({ active: santa.active, progress: +santa.progress.toFixed(3), dir: santa.dir, dropped: santa.dropped, timer: +santa.timer.toFixed(2) }),
    getMetrics: () => ({ halfW, deerLimit, catchY: CATCH_Y, groundY: GROUND_Y, camZ, santaY: SANTA_Y, santaZ: SANTA_Z, presentZ: PRESENT_Z }),
    shootNow: () => { if (shootingStar) { shootingStar.timer = 0.01; return true; } return false; },
    fxBurst: (x, y, z) => burst(x, y, z, ['#ffd166', '#fff3c4', '#ff9fb2', '#9fe8ff'], 18, 2.7, 0.42, 1.6, 3.4),
  };
})();
