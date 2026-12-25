(() => {
  'use strict';

  /* =====================================================================
   *  1. 状態 (STATE / CONSTANTS / AUDIO / HELPERS)
   * ===================================================================== */

  const CFG = {
    ARENA_RADIUS: 10.6,
    ARENA_SIDES: 12,
    PHASE1_TIME: 30.0,
    PHASE2_TIME: 60.0,
    COUNTDOWN_TIME: 2.6,
    BASE_RADIUS: 0.72,
    BASE_SPEED: 6.4,
    TACKLE_CD: 1.65,
    TACKLE_DUR: 0.28,
    TACKLE_SPEED: 15.8,
    SLASH_CD: 0.24,
    SLASH_DUR: 0.22,
    COMBO_WINDOW: 0.72,
    FALL_Y: -10.5,
    RESPAWN_DELAY: 0.85,
    RESPAWN_HEIGHT: 13.5,
    RESPAWN_DESCENT_TIME: 2.35,
    INVINCIBLE_POST_LAND: 2.8,
    CREDIT_WINDOW: 4.6,
    MAX_LEVEL: 8,
    EXP_TABLE: [0, 28, 66, 118, 185, 270, 375, 500],
    MAX_MOBS: 14,
    POWERUP_INTERVAL: 8.5,
    STICK_RADIUS: 44,
    STICK_DEAD: 0.14,
  };

  const KNIGHT_THEMES = [
    { id: 0, name: 'BLUE',   cape: 0x1d68f0, capeHi: 0x45a0ff, capeLo: 0x123e9e, plume: 0x47e3ff, armor: 0xdce8f8, trim: 0xffd647, aura: 0x47e3ff, portrait: 'assets/ui/portrait_blue.png',   ring: 0x47e3ff },
    { id: 1, name: 'RED',    cape: 0xd92b3a, capeHi: 0xff6257, capeLo: 0x8a1728, plume: 0xffb347, armor: 0xe6e0e0, trim: 0xffd666, aura: 0xff5a4d, portrait: 'assets/ui/portrait_red.png',    ring: 0xff5a4d },
    { id: 2, name: 'GREEN',  cape: 0x22b554, capeHi: 0x5ce87a, capeLo: 0x126e32, plume: 0xbaff59, armor: 0xdfeee2, trim: 0xffdf6b, aura: 0x5ce87a, portrait: 'assets/ui/portrait_green.png',  ring: 0x5ce87a },
    { id: 3, name: 'PURPLE', cape: 0x8d3de0, capeHi: 0xc27bff, capeLo: 0x541d8f, plume: 0xff8ce8, armor: 0xe6e0f2, trim: 0xffd03b, aura: 0xb975ff, portrait: 'assets/ui/portrait_purple.png', ring: 0xb975ff },
  ];

  const state = {
    mode: 'title', // 'title' | 'countdown' | 'playing' | 'paused' | 'result'
    prevMode: 'title',
    phase: 1,      // 1 = Shield/Hunt 30s, 2 = Shattered/KO 60s
    phaseTimer: CFG.PHASE1_TIME,
    countdownTimer: 0,
    lastCountdownStep: -1,
    lastWarnSec: -1,
    elapsed: 0,
    hitstop: 0,
    shake: 0,
    flash: 0,
    flashColor: '#e8fcff',
    mobSpawnTimer: 0.6,
    powerupTimer: 5.0,
    titleShowcaseTimer: 0,
    muted: false,
    audioUnlocked: false,
    bannerTimer: 0,
    bannerKey: '',
    currentBgm: '',
    fenceIntact: true,
    fencePulse: 0,
    centerBeamAlpha: 0,
    centerCircleScale: 0,
    centerCircleActive: false,
    knights: [],
    mobs: [],
    orbs: [],
    powerups: [],
    shards: [],
    particles: [],
    slashArcs: [],
    shockwaves: [],
    clouds: [],
    edgeWarningAlpha: 0,
    nextId: 1,
    bestKo: 0,
  };

  try {
    state.muted = localStorage.getItem('sra3d_muted') === '1';
    state.bestKo = parseInt(localStorage.getItem('sra3d_best_ko') || '0', 10) || 0;
  } catch { /* storage blocked */ }

  const input = {
    stickActive: false,
    stickPointerId: null,
    stickOriginX: 0,
    stickOriginY: 0,
    stickX: 0,
    stickY: 0,
    keys: new Set(),
    attackHeld: false,
    attackPointerId: null,
    attackQueued: false,
    tacklePointerId: null,
    tackleQueued: false,
    activePointers: new Set(),
  };

  /* --- Audio Manager --- */
  const SFX_NAMES = [
    'slash1', 'slash2', 'slash3', 'tackle', 'hit_mob', 'hit_knight', 'mob_ko',
    'exp', 'levelup', 'powerup', 'bounce', 'tick', 'shatter', 'ko', 'fall',
    'respawn', 'shield_block', 'start', 'victory', 'finish', 'ui',
  ];
  const audioBank = { sfx: {}, bgm1: null, bgm2: null };

  function initAudio() {
    for (const name of SFX_NAMES) {
      const a = new Audio(`assets/audio/sfx_${name}.mp3`);
      a.preload = 'auto';
      audioBank.sfx[name] = a;
    }
    audioBank.bgm1 = new Audio('assets/audio/bgm_phase1.mp3');
    audioBank.bgm1.loop = true;
    audioBank.bgm1.volume = 0.32;
    audioBank.bgm1.preload = 'auto';

    audioBank.bgm2 = new Audio('assets/audio/bgm_phase2.mp3');
    audioBank.bgm2.loop = true;
    audioBank.bgm2.volume = 0.34;
    audioBank.bgm2.preload = 'auto';
  }

  function unlockAudio() {
    if (state.audioUnlocked) return;
    state.audioUnlocked = true;
    updateBgm();
  }

  function playSfx(name, vol = 0.55, rate = 1.0) {
    if (state.muted || !state.audioUnlocked) return;
    const base = audioBank.sfx[name];
    if (!base) return;
    try {
      const inst = base.cloneNode(false);
      inst.volume = Math.max(0, Math.min(1, vol));
      inst.playbackRate = rate;
      const p = inst.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignore audio errors */ }
  }

  function updateBgm() {
    const want = (!state.muted && state.audioUnlocked && (state.mode === 'playing' || state.mode === 'countdown'))
      ? (state.phase === 1 ? 'bgm1' : 'bgm2')
      : '';
    if (want === state.currentBgm) return;
    if (audioBank.bgm1 && want !== 'bgm1') {
      try { audioBank.bgm1.pause(); } catch {}
    }
    if (audioBank.bgm2 && want !== 'bgm2') {
      try { audioBank.bgm2.pause(); } catch {}
    }
    state.currentBgm = want;
    if (want && audioBank[want]) {
      try {
        const p = audioBank[want].play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
  }

  function stopAllBgm() {
    state.currentBgm = '';
    try { audioBank.bgm1 && audioBank.bgm1.pause(); } catch {}
    try { audioBank.bgm2 && audioBank.bgm2.pause(); } catch {}
  }

  /* --- Math Helpers --- */
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function randRange(a, b) { return a + Math.random() * (b - a); }
  function angleDiff(a, b) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
  function dist2D(ax, az, bx, bz) { return Math.hypot(bx - ax, bz - az); }

  function getLevelFromExp(exp) {
    let lv = 1;
    for (let i = 1; i < CFG.EXP_TABLE.length; i++) {
      if (exp >= CFG.EXP_TABLE[i]) lv = i + 1;
    }
    return clamp(lv, 1, CFG.MAX_LEVEL);
  }

  function getExpProgress(exp, lv) {
    if (lv >= CFG.MAX_LEVEL) return 1;
    const prev = CFG.EXP_TABLE[lv - 1] || 0;
    const next = CFG.EXP_TABLE[lv] || prev + 1;
    return clamp((exp - prev) / Math.max(1, next - prev), 0, 1);
  }

  function getTier(lv) {
    if (lv >= 6) return 4;
    if (lv >= 4) return 3;
    if (lv >= 2) return 2;
    return 1;
  }

  /* =====================================================================
   *  2. 描画準備 (THREE.JS SCENE & PROCEDURAL PIXEL TEXTURES)
   * ===================================================================== */

  const dom = {
    canvas: document.getElementById('game-canvas'),
    flash: document.getElementById('fx-flash'),
    vignette: document.getElementById('fx-vignette'),
    stickZone: document.getElementById('stick-zone'),
    stickWrap: document.getElementById('stick-wrap'),
    stickKnob: document.getElementById('stick-knob'),
    titleScreen: document.getElementById('title-screen'),
    btnPlay: document.getElementById('btn-play'),
    hudLayer: document.getElementById('hud-layer'),
    hudLv: document.getElementById('hud-lv'),
    hudExpFill: document.getElementById('hud-exp-fill'),
    hudBuffIcon: document.getElementById('hud-buff-icon'),
    hudPhaseBadge: document.getElementById('hud-phase-badge'),
    hudTimer: document.getElementById('hud-timer'),
    hudKo: document.getElementById('hud-ko'),
    btnMute: document.getElementById('btn-mute'),
    imgMute: document.getElementById('img-mute'),
    btnPause: document.getElementById('btn-pause'),
    rankChips: Array.from(document.querySelectorAll('.rank-chip')),
    eventBannerWrap: document.getElementById('event-banner-wrap'),
    eventBannerImg: document.getElementById('event-banner-img'),
    respawnBadgeWrap: document.getElementById('respawn-badge-wrap'),
    btnTackle: document.getElementById('btn-tackle'),
    imgTackle: document.getElementById('img-tackle'),
    tackleCdMask: document.getElementById('tackle-cd-mask'),
    btnAttack: document.getElementById('btn-attack'),
    imgAttack: document.getElementById('img-attack'),
    pauseScreen: document.getElementById('pause-screen'),
    btnResume: document.getElementById('btn-resume'),
    btnPauseRetry: document.getElementById('btn-pause-retry'),
    btnPauseTitle: document.getElementById('btn-pause-title'),
    resultScreen: document.getElementById('result-screen'),
    resultBanner: document.getElementById('result-banner'),
    resultRank: document.getElementById('result-rank'),
    resultTable: document.getElementById('result-table'),
    btnRetry: document.getElementById('btn-retry'),
    btnResultTitle: document.getElementById('btn-result-title'),
  };

  function makeCanvasTex(sizeW, sizeH, drawFn, repeatX = 1, repeatY = 1) {
    const c = document.createElement('canvas');
    c.width = sizeW;
    c.height = sizeH;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    drawFn(ctx, sizeW, sizeH);
    const tex = new THREE.CanvasTexture(c);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    if (repeatX > 1 || repeatY > 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    tex.needsUpdate = true;
    return tex;
  }

  function createPixelTextures() {
    // Grass & ancient arena tile floor
    const grassFloor = makeCanvasTex(128, 128, (ctx, w, h) => {
      // Base sunlit limestone-rimmed meadow pattern
      const cx = w / 2, cy = h / 2;
      for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
          const dx = (x + 2 - cx) / (w / 2);
          const dy = (y + 2 - cy) / (h / 2);
          const r = Math.hypot(dx, dy);
          const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
          const n = hash - Math.floor(hash);
          let col = '#6cc957';
          if (r < 0.34) {
            // Center carved stone sanctuary plaza
            const checker = (((x >> 3) + (y >> 3)) & 1) === 0;
            col = checker ? '#cbd7e6' : '#b2c3d9';
            if (r > 0.29) col = '#e6eef7';
            if (Math.abs(r - 0.18) < 0.03) col = '#47d9ff';
          } else if (r > 0.84) {
            // Outer stone battle rim
            const checker = (((x >> 2) + (y >> 2)) & 1) === 0;
            col = checker ? '#aebccf' : '#94a5bd';
            if (r > 0.92) col = '#dbe6f2';
          } else {
            // Cross pathways leading to center
            const onCross = (Math.abs(dx) < 0.1 || Math.abs(dy) < 0.1);
            if (onCross) {
              col = n > 0.5 ? '#c4cfde' : '#aebccf';
            } else {
              // Crisp pixel meadow with tiny tufts & wildflowers
              const checker = (((x >> 3) + (y >> 3)) & 1) === 0;
              col = checker ? '#69c953' : '#5bb848';
              if (n > 0.86) col = '#7ee063';
              else if (n < 0.12) col = '#48a138';
              else if (n > 0.78 && n < 0.80) col = '#ffe975';
              else if (n > 0.80 && n < 0.815) col = '#ffffff';
            }
          }
          ctx.fillStyle = col;
          ctx.fillRect(x, y, 4, 4);
        }
      }
      // Subtle center pixel ring
      ctx.strokeStyle = '#75e8ff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 20, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Cliff stone wall side
    const cliffSide = makeCanvasTex(32, 32, (ctx, w, h) => {
      ctx.fillStyle = '#7a6354';
      ctx.fillRect(0, 0, w, h);
      // Top stone lip & grass overhang
      ctx.fillStyle = '#b4c2d4';
      ctx.fillRect(0, 0, w, 6);
      ctx.fillStyle = '#5bb848';
      ctx.fillRect(0, 0, w, 3);
      for (let y = 8; y < h; y += 6) {
        const off = (y % 12 === 0) ? 0 : 8;
        for (let x = -8; x < w + 8; x += 16) {
          ctx.fillStyle = (x + y) % 10 === 0 ? '#8c7461' : '#695446';
          ctx.fillRect(x + off, y, 14, 5);
          ctx.fillStyle = '#4f3e34';
          ctx.fillRect(x + off, y + 4, 14, 1);
        }
      }
    }, 6, 1);

    // Glowing rune fence panel (energy barrier with ancient pixel runes!)
    const runeFence = makeCanvasTex(32, 32, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      // Deep saturated translucent cyan-blue energy backing so it pops against bright sky!
      ctx.fillStyle = 'rgba(18, 132, 224, 0.42)';
      ctx.fillRect(0, 2, w, h - 4);
      // Dark thin border rail for crisp pixel silhouette
      ctx.fillStyle = 'rgba(12, 52, 118, 0.85)';
      ctx.fillRect(0, 0, w, 2);
      ctx.fillRect(0, h - 2, w, 2);
      // Horizontal bright rune rails
      ctx.fillStyle = 'rgba(130, 245, 255, 0.95)';
      ctx.fillRect(0, 2, w, 3);
      ctx.fillRect(0, h - 5, w, 3);
      ctx.fillStyle = 'rgba(65, 222, 255, 0.85)';
      ctx.fillRect(0, 14, w, 3);
      // Pixel diamond rune glyph in center
      ctx.fillStyle = 'rgba(255, 246, 178, 0.98)';
      ctx.fillRect(14, 7, 4, 2);
      ctx.fillRect(12, 9, 8, 2);
      ctx.fillRect(10, 11, 12, 2);
      ctx.fillRect(12, 13, 8, 2);
      ctx.fillRect(14, 15, 4, 2);
      ctx.fillStyle = 'rgba(24, 185, 245, 0.95)';
      ctx.fillRect(14, 11, 4, 2);
      // Vertical energy slats
      ctx.fillStyle = 'rgba(110, 240, 255, 0.72)';
      ctx.fillRect(3, 5, 2, h - 10);
      ctx.fillRect(w - 5, 5, 2, h - 10);
    });

    // Vertical soft alpha gradient for respawn sky beam (fades cleanly at top & bottom!)
    const beamAlpha = makeCanvasTex(32, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      for (let y = 0; y < h; y++) {
        const v = y / (h - 1);
        const alpha = Math.pow(v, 1.4) * (1 - Math.max(0, (v - 0.9) / 0.1));
        ctx.fillStyle = `rgba(68, 228, 255, ${(alpha * 0.36).toFixed(3)})`;
        ctx.fillRect(0, y, w, 1);
      }
      ctx.fillStyle = 'rgba(255, 248, 190, 0.22)';
      ctx.fillRect(6, 18, 2, 40);
      ctx.fillRect(22, 24, 2, 34);
    });

    // Rune pillar stone texture
    const pillarStone = makeCanvasTex(16, 32, (ctx, w, h) => {
      ctx.fillStyle = '#9aaec7';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ccd9eb';
      ctx.fillRect(1, 0, 14, 5);
      ctx.fillStyle = '#6f829c';
      ctx.fillRect(0, h - 6, w, 6);
      // Glowing cyan rune stripe down center
      ctx.fillStyle = '#24b7f0';
      ctx.fillRect(5, 7, 6, 17);
      ctx.fillStyle = '#b8faff';
      ctx.fillRect(7, 9, 2, 4);
      ctx.fillRect(6, 14, 4, 2);
      ctx.fillRect(7, 17, 2, 5);
    });

    // Magic Circle (crisp dark-haloed arcane pixel sigil!)
    const magicCircle = makeCanvasTex(128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 62);
      g.addColorStop(0, 'rgba(16, 125, 215, 0.72)');
      g.addColorStop(0.62, 'rgba(14, 72, 168, 0.56)');
      g.addColorStop(0.88, 'rgba(28, 198, 255, 0.36)');
      g.addColorStop(1, 'rgba(28, 198, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#ffd84d';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(cx, cy, 55, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#47f0ff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, 45, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 22, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#fff9c4';
      ctx.lineWidth = 3;
      for (let t = 0; t < 2; t++) {
        ctx.beginPath();
        for (let i = 0; i <= 3; i++) {
          const a = (i * Math.PI * 2) / 3 + (t * Math.PI) / 3;
          const px = cx + Math.cos(a) * 44;
          const py = cy + Math.sin(a) * 44;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.fillStyle = '#fff29c';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.fillRect(Math.round(cx + Math.cos(a) * 50 - 2), Math.round(cy + Math.sin(a) * 50 - 2), 4, 4);
      }
    });

    // Parachute canopy stripes (royal blue & warm cream pixel stripes!)
    const parachute = makeCanvasTex(64, 32, (ctx, w, h) => {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#2472f0' : '#fff3cf';
        ctx.fillRect(i * 8, 0, 8, h);
        ctx.fillStyle = i % 2 === 0 ? '#4ca3ff' : '#ffffff';
        ctx.fillRect(i * 8, 0, 8, 6);
        ctx.fillStyle = '#ffd03b';
        ctx.fillRect(i * 8, h - 5, 8, 5);
      }
    });

    // Player ground marker & facing chevron
    const playerRing = makeCanvasTex(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const cx = 32, cy = 32;
      ctx.strokeStyle = '#0e1930';
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#47f3ff';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.stroke();
      // Gold directional triangle front (+Z mapped cleanly)
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 31);
      ctx.lineTo(cx - 8, cy + 20);
      ctx.lineTo(cx + 8, cy + 20);
      ctx.closePath();
      ctx.fill();
    });

    // Overhead YOU chevron sprite above player knight (crisp integer pixels!)
    const playerMarker = makeCanvasTex(60, 44, (ctx) => {
      ctx.clearRect(0, 0, 60, 44);
      // Pill badge "YOU"
      ctx.fillStyle = '#0e1930';
      ctx.fillRect(4, 2, 52, 24);
      ctx.fillStyle = '#ffd84d';
      ctx.fillRect(6, 4, 48, 20);
      ctx.fillStyle = '#154d9c';
      ctx.fillRect(8, 6, 44, 16);
      // Bold crisp pixel YOU centered cleanly
      const you = [
        '#...#..###..#...#',
        '.#.#..#...#.#...#',
        '..#...#...#.#...#',
        '..#...#...#.#...#',
        '..#....###...###.',
      ];
      ctx.fillStyle = '#f5fdff';
      you.forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
          if (row[c] === '#') ctx.fillRect(13 + c * 2, 9 + r * 2, 2, 2);
        }
      });
      // Downward pointer arrow
      ctx.fillStyle = '#0e1930';
      ctx.fillRect(22, 26, 16, 6);
      ctx.fillRect(25, 32, 10, 5);
      ctx.fillRect(27, 37, 6, 5);
      ctx.fillStyle = '#ffd84d';
      ctx.fillRect(25, 26, 10, 5);
      ctx.fillRect(27, 31, 6, 5);
    });

    // Invincible hexagonal pixel shield dome texture
    const shieldHex = makeCanvasTex(64, 64, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(46, 212, 255, 0.24)';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(182, 252, 255, 0.9)';
      ctx.lineWidth = 2;
      for (let y = 0; y < h; y += 16) {
        const off = (y % 32 === 0) ? 0 : 8;
        for (let x = -8; x < w + 8; x += 16) {
          ctx.strokeRect(x + off + 1, y + 1, 14, 14);
        }
      }
    }, 2, 2);

    // Sky Dome vertical gradient canvas (vibrant fantasy sunlit azure!)
    const skyTex = makeCanvasTex(64, 256, (ctx, w, h) => {
      for (let y = 0; y < h; y++) {
        const t = y / (h - 1);
        let r, g, b;
        if (t < 0.42) {
          const f = t / 0.42;
          r = lerp(24, 48, f); g = lerp(88, 148, f); b = lerp(212, 245, f);
        } else if (t < 0.72) {
          const f = (t - 0.42) / 0.30;
          r = lerp(48, 118, f); g = lerp(148, 206, f); b = lerp(245, 255, f);
        } else {
          const f = (t - 0.72) / 0.28;
          r = lerp(118, 178, f); g = lerp(206, 232, f); b = lerp(255, 255, f);
        }
        const band = ((y >> 3) & 1) ? 3 : 0;
        ctx.fillStyle = `rgb(${Math.min(255, Math.round(r + band))},${Math.min(255, Math.round(g + band))},${Math.min(255, Math.round(b + band))})`;
        ctx.fillRect(0, y, w, 1);
      }
    });

    // Edge warning glow (Phase 2)
    const warnRing = makeCanvasTex(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255, 92, 48, 0.9)';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(32, 32, 28, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Soft blob shadow
    const shadowBlob = makeCanvasTex(32, 32, (ctx) => {
      ctx.clearRect(0, 0, 32, 32);
      const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
      g.addColorStop(0, 'rgba(12, 24, 48, 0.48)');
      g.addColorStop(1, 'rgba(12, 24, 48, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 32, 32);
    });

    // Knight pixel face visor texture
    const visorFace = makeCanvasTex(16, 16, (ctx) => {
      ctx.fillStyle = '#0f1b33';
      ctx.fillRect(0, 0, 16, 16);
      ctx.fillStyle = '#8ef6ff';
      ctx.fillRect(2, 5, 4, 4);
      ctx.fillRect(10, 5, 4, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, 5, 2, 2);
      ctx.fillRect(10, 5, 2, 2);
    });

    return {
      grassFloor, cliffSide, runeFence, pillarStone, magicCircle, beamAlpha,
      parachute, playerRing, playerMarker, shieldHex, skyTex, warnRing,
      shadowBlob, visorFace,
    };
  }

  /* --- Initialize Three.js Renderer & World --- */
  const renderer = new THREE.WebGLRenderer({
    canvas: dom.canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.94;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x74c2ff, 44, 112);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 160);
  const camTarget = new THREE.Vector3(0, 0.8, 0);

  const TEX = createPixelTextures();

  // Sky Dome
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(88, 24, 16),
    new THREE.MeshBasicMaterial({ map: TEX.skyTex, side: THREE.BackSide, fog: false })
  );
  scene.add(skyDome);

  // Lights
  const hemiLight = new THREE.HemisphereLight(0xc2ebff, 0x5c8c42, 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff7dc, 1.55);
  sunLight.position.set(14, 24, 16);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 60;
  sunLight.shadow.camera.left = -16;
  sunLight.shadow.camera.right = 16;
  sunLight.shadow.camera.top = 16;
  sunLight.shadow.camera.bottom = -16;
  sunLight.shadow.bias = -0.0012;
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0x63d3ff, 0.55);
  rimLight.position.set(-14, 10, -14);
  scene.add(rimLight);

  const playerBeacon = new THREE.PointLight(0x52e2ff, 1.2, 8.5);
  scene.add(playerBeacon);

  // Shared Groups
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);
  const fenceGroup = new THREE.Group();
  scene.add(fenceGroup);
  const entityGroup = new THREE.Group();
  scene.add(entityGroup);
  const fxGroup = new THREE.Group();
  scene.add(fxGroup);

  // Floating Sky Arena Island Geometry
  const topGeo = new THREE.CylinderGeometry(CFG.ARENA_RADIUS, CFG.ARENA_RADIUS + 0.15, 1.2, CFG.ARENA_SIDES);
  const topMat = new THREE.MeshLambertMaterial({ map: TEX.grassFloor });
  const sideMat = new THREE.MeshLambertMaterial({ map: TEX.cliffSide });
  const arenaTop = new THREE.Mesh(topGeo, [sideMat, topMat, sideMat]);
  arenaTop.position.y = -0.6;
  arenaTop.receiveShadow = true;
  worldGroup.add(arenaTop);

  // Outer carved stone rim blocks
  const rimStepGeo = new THREE.BoxGeometry(2.1, 0.42, 0.65);
  const rimStepMat = new THREE.MeshLambertMaterial({ color: 0xc2d2e6 });
  for (let i = 0; i < CFG.ARENA_SIDES; i++) {
    const a = ((i + 0.5) / CFG.ARENA_SIDES) * Math.PI * 2;
    const rim = new THREE.Mesh(rimStepGeo, rimStepMat);
    const rr = CFG.ARENA_RADIUS - 0.15;
    rim.position.set(Math.cos(a) * rr, -0.1, Math.sin(a) * rr);
    rim.rotation.y = -a + Math.PI / 2;
    rim.receiveShadow = true;
    worldGroup.add(rim);
  }

  // Tapered rocky floating island underside
  const cragGeo = new THREE.CylinderGeometry(CFG.ARENA_RADIUS - 0.35, 2.8, 7.6, CFG.ARENA_SIDES);
  const cragMat = new THREE.MeshLambertMaterial({ color: 0x735b49, flatShading: true });
  const arenaCrag = new THREE.Mesh(cragGeo, cragMat);
  arenaCrag.position.y = -4.9;
  worldGroup.add(arenaCrag);

  const crystalBase = new THREE.Mesh(
    new THREE.OctahedronGeometry(2.2, 0),
    new THREE.MeshBasicMaterial({ color: 0x45e8ff })
  );
  crystalBase.position.y = -9.4;
  worldGroup.add(crystalBase);

  // Small decorative corner bushes & pixel stone bollards outside center lane
  const decoBushMat = new THREE.MeshLambertMaterial({ color: 0x46b843 });
  const decoFlwMat = new THREE.MeshBasicMaterial({ color: 0xffe96b });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.22;
    const dist = CFG.ARENA_RADIUS - 1.9;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.45, 0.62), decoBushMat);
    b.position.set(Math.cos(a) * dist, 0.22, Math.sin(a) * dist);
    b.rotation.y = a;
    b.castShadow = true;
    worldGroup.add(b);
    if (i % 2 === 0) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), decoFlwMat);
      f.position.set(b.position.x, 0.5, b.position.z);
      worldGroup.add(f);
    }
  }

  // Center Magic Circle & Sky Respawn Beam (crisp NormalBlending so runes stay razor-sharp!)
  const magicCircleMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.8, 5.8),
    new THREE.MeshBasicMaterial({
      map: TEX.magicCircle, transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide,
    })
  );
  magicCircleMesh.rotation.x = -Math.PI / 2;
  magicCircleMesh.position.y = 0.06;
  worldGroup.add(magicCircleMesh);

  const magicBeamMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(1.65, 2.3, 12.5, 12, 1, true),
    new THREE.MeshBasicMaterial({
      map: TEX.beamAlpha, transparent: true, opacity: 0,
      side: THREE.DoubleSide, depthWrite: false,
    })
  );
  magicBeamMesh.position.y = 6.25;
  worldGroup.add(magicBeamMesh);

  // Phase 2 Edge Warning Ring
  const edgeWarnMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(CFG.ARENA_RADIUS * 2.08, CFG.ARENA_RADIUS * 2.08),
    new THREE.MeshBasicMaterial({
      map: TEX.warnRing, transparent: true, opacity: 0, depthWrite: false,
    })
  );
  edgeWarnMesh.rotation.x = -Math.PI / 2;
  edgeWarnMesh.position.y = 0.03;
  worldGroup.add(edgeWarnMesh);

  // Rune Fence Pillars & Energy Barrier Panels (Phase 1!)
  const fenceParts = [];
  function buildRuneFence() {
    while (fenceGroup.children.length) fenceGroup.remove(fenceGroup.children[0]);
    fenceParts.length = 0;

    const pGeo = new THREE.BoxGeometry(0.86, 2.6, 0.86);
    const pCapGeo = new THREE.OctahedronGeometry(0.42, 0);
    const pMat = new THREE.MeshLambertMaterial({ map: TEX.pillarStone });
    const capMat = new THREE.MeshBasicMaterial({ color: 0x70f3ff });
    const panelMat = new THREE.MeshBasicMaterial({
      map: TEX.runeFence, transparent: true, opacity: 0.9,
      side: THREE.DoubleSide, depthWrite: false,
    });

    const rr = CFG.ARENA_RADIUS - 0.15;
    for (let i = 0; i < CFG.ARENA_SIDES; i++) {
      const a0 = (i / CFG.ARENA_SIDES) * Math.PI * 2;
      const a1 = ((i + 1) / CFG.ARENA_SIDES) * Math.PI * 2;
      const x0 = Math.cos(a0) * rr, z0 = Math.sin(a0) * rr;
      const x1 = Math.cos(a1) * rr, z1 = Math.sin(a1) * rr;

      // Stone rune pillar
      const pillar = new THREE.Mesh(pGeo, pMat);
      pillar.position.set(x0, 1.3, z0);
      pillar.rotation.y = -a0;
      pillar.castShadow = true;
      fenceGroup.add(pillar);

      const gem = new THREE.Mesh(pCapGeo, capMat);
      gem.position.set(x0, 3.05, z0);
      fenceGroup.add(gem);
      fenceParts.push({ mesh: pillar, basePos: pillar.position.clone(), gem, type: 'pillar', angle: a0 });

      // Energy rune fence panel connecting pillar i -> i+1
      const len = Math.hypot(x1 - x0, z1 - z0);
      const panelGeo = new THREE.PlaneGeometry(len - 0.55, 1.95);
      const panel = new THREE.Mesh(panelGeo, panelMat.clone());
      panel.position.set((x0 + x1) * 0.5, 1.25, (z0 + z1) * 0.5);
      panel.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      fenceGroup.add(panel);
      fenceParts.push({ mesh: panel, basePos: panel.position.clone(), type: 'panel', angle: (a0 + a1) * 0.5 });
    }
    state.fenceIntact = true;
    fenceGroup.visible = true;
  }

  // Pixel Clouds & Distant Floating Mini-Islands
  function buildSkyEnvironment() {
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const cloudHiMat = new THREE.MeshLambertMaterial({ color: 0xf0f8ff });
    for (let i = 0; i < 18; i++) {
      const grp = new THREE.Group();
      const blocks = 2 + (i % 3);
      for (let b = 0; b < blocks; b++) {
        const sx = randRange(2.4, 4.8);
        const sy = randRange(0.9, 1.6);
        const sz = randRange(1.8, 3.6);
        const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), b % 2 ? cloudMat : cloudHiMat);
        m.position.set((b - (blocks - 1) / 2) * 1.9, randRange(-0.2, 0.35), randRange(-0.6, 0.6));
        grp.add(m);
      }
      const angle = (i / 18) * Math.PI * 2 + randRange(-0.2, 0.2);
      const rad = i < 8 ? randRange(14, 24) : randRange(24, 44);
      const y = i < 8 ? randRange(-12.5, -5.5) : randRange(-6, 9);
      grp.position.set(Math.cos(angle) * rad, y, Math.sin(angle) * rad);
      scene.add(grp);
      state.clouds.push({ grp, speed: randRange(0.25, 0.65), baseY: y, phase: randRange(0, Math.PI * 2) });
    }

    // 4 charming distant floating mini-islets
    const isletGrass = new THREE.MeshLambertMaterial({ color: 0x61c24e });
    const isletRock = new THREE.MeshLambertMaterial({ color: 0x7a6251, flatShading: true });
    const treeLeaf = new THREE.MeshLambertMaterial({ color: 0x3ea33a });
    const treeTrunk = new THREE.MeshLambertMaterial({ color: 0x6e4a30 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.65;
      const dist = 24 + (i % 2) * 5;
      const ig = new THREE.Group();
      const top = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.2, 0.6, 6), isletGrass);
      const bot = new THREE.Mesh(new THREE.ConeGeometry(2.1, 3.6, 6), isletRock);
      bot.rotation.x = Math.PI;
      bot.position.y = -2.1;
      const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.1, 0.35), treeTrunk);
      trunk.position.set(0.3, 0.8, 0);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.4), treeLeaf);
      leaf.position.set(0.3, 1.65, 0);
      ig.add(top, bot, trunk, leaf);
      ig.position.set(Math.cos(a) * dist, randRange(-4.5, 1.8), Math.sin(a) * dist);
      scene.add(ig);
      state.clouds.push({ grp: ig, speed: 0.08, baseY: ig.position.y, phase: i * 1.4, bobOnly: true });
    }
  }

  /* --- 3D Voxel Entity Builders --- */
  function createKnightMesh(theme) {
    const root = new THREE.Group();
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.65, 1.65),
      new THREE.MeshBasicMaterial({ map: TEX.shadowBlob, transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;

    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // Legs
    const legMat = new THREE.MeshLambertMaterial({ color: 0x3b4d6e });
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.3), legMat);
    legL.position.set(-0.2, 0.21, 0);
    legL.castShadow = true;
    const legR = legL.clone();
    legR.position.x = 0.2;
    bodyPivot.add(legL, legR);

    // Torso Armor
    const armorMat = new THREE.MeshLambertMaterial({ color: theme.armor });
    const trimMat = new THREE.MeshLambertMaterial({ color: theme.trim });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.68, 0.56), armorMat);
    torso.position.y = 0.72;
    torso.castShadow = true;
    bodyPivot.add(torso);

    // Tunic / Tabard stripe on front
    const tabard = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.56, 0.59),
      new THREE.MeshLambertMaterial({ color: theme.cape })
    );
    tabard.position.y = 0.68;
    bodyPivot.add(tabard);

    // Golden belt buckle
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.12, 0.6), trimMat);
    belt.position.y = 0.48;
    bodyPivot.add(belt);

    // Helmet & Visor
    const helm = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.64, 0.68), armorMat);
    helm.position.y = 1.38;
    helm.castShadow = true;
    bodyPivot.add(helm);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.26, 0.1),
      new THREE.MeshBasicMaterial({ map: TEX.visorFace })
    );
    visor.position.set(0, 1.36, 0.33);
    bodyPivot.add(visor);

    // Plume crest
    const plume = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.34, 0.52),
      new THREE.MeshLambertMaterial({ color: theme.plume })
    );
    plume.position.set(0, 1.82, -0.06);
    plume.castShadow = true;
    bodyPivot.add(plume);

    // Articulated Flapping Cape (2 segments!)
    const capeMat = new THREE.MeshLambertMaterial({ color: theme.cape });
    const capeHiMat = new THREE.MeshLambertMaterial({ color: theme.capeHi });
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 1.05, -0.28);
    const capeTop = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.48, 0.1), capeMat);
    capeTop.position.set(0, -0.24, -0.04);
    capeTop.castShadow = true;
    const capeBotPivot = new THREE.Group();
    capeBotPivot.position.set(0, -0.46, -0.04);
    const capeBot = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.52, 0.09), capeHiMat);
    capeBot.position.set(0, -0.24, -0.02);
    capeBot.castShadow = true;
    const capeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.11, 0.12), trimMat);
    capeTrim.position.set(0, -0.47, -0.02);
    capeTrim.visible = false; // unlocks Tier 3!
    capeBotPivot.add(capeBot, capeTrim);
    capePivot.add(capeTop, capeBotPivot);
    bodyPivot.add(capePivot);

    // Sword arm pivot (right side)
    const swordPivot = new THREE.Group();
    swordPivot.position.set(0.5, 0.82, 0.12);
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.32), new THREE.MeshLambertMaterial({ color: 0x6e4427 }));
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.14), trimMat);
    guard.position.z = 0.18;
    const bladeMat = new THREE.MeshLambertMaterial({ color: 0xe3f2ff, emissive: 0x102840 });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 1.05), bladeMat);
    blade.position.z = 0.72;
    blade.castShadow = true;
    const bladeAura = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.16, 1.25),
      new THREE.MeshBasicMaterial({ color: theme.aura, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending })
    );
    bladeAura.position.z = 0.76;
    bladeAura.visible = false;
    swordPivot.add(hilt, guard, blade, bladeAura);
    bodyPivot.add(swordPivot);

    // Shield arm pivot (left side)
    const shieldPivot = new THREE.Group();
    shieldPivot.position.set(-0.5, 0.78, 0.18);
    const shieldRim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.68, 0.56), trimMat);
    const shieldFace = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.54, 0.42), capeMat);
    shieldFace.position.x = -0.02;
    shieldRim.castShadow = true;
    shieldPivot.add(shieldRim, shieldFace);
    bodyPivot.add(shieldPivot);

    // --- POWER-UP EVOLUTION EXTRAS ---
    // Tier 3: Golden Pauldrons + Crown Crest
    const pauldronL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.44), trimMat);
    pauldronL.position.set(-0.48, 1.04, 0);
    const pauldronR = pauldronL.clone();
    pauldronR.position.x = 0.48;
    pauldronL.visible = false;
    pauldronR.visible = false;
    bodyPivot.add(pauldronL, pauldronR);

    const crownGroup = new THREE.Group();
    crownGroup.position.set(0, 1.72, 0);
    const cBand = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.66), trimMat);
    for (let i = -1; i <= 1; i++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.22, 0.15), trimMat);
      sp.position.set(i * 0.22, 0.16, 0.26);
      crownGroup.add(sp);
    }
    crownGroup.add(cBand);
    crownGroup.visible = false;
    bodyPivot.add(crownGroup);

    // Tier 4: Radiant Pixel Light Wings!
    const wingsGroup = new THREE.Group();
    wingsGroup.position.set(0, 0.96, -0.35);
    const wingMat = new THREE.MeshBasicMaterial({ color: 0xaef6ff, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
    const wingGoldMat = new THREE.MeshBasicMaterial({ color: 0xffe46b, transparent: true, opacity: 0.95 });
    for (const side of [-1, 1]) {
      const wg = new THREE.Group();
      const f1 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.28, 0.08), wingMat);
      f1.position.set(side * 0.48, 0.18, 0);
      f1.rotation.z = side * 0.28;
      const f2 = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.22, 0.08), wingGoldMat);
      f2.position.set(side * 0.4, -0.08, 0);
      f2.rotation.z = side * 0.1;
      wg.add(f1, f2);
      wingsGroup.add(wg);
    }
    wingsGroup.visible = false;
    bodyPivot.add(wingsGroup);

    // Orbiting Power Aura Rings (Level / Buff visual!)
    const auraRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.06, 6, 16),
      new THREE.MeshBasicMaterial({ color: theme.aura, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending })
    );
    auraRing1.rotation.x = Math.PI / 2;
    auraRing1.position.y = 0.2;
    auraRing1.visible = false;
    root.add(auraRing1);

    const auraRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.22, 0.05, 6, 16),
      new THREE.MeshBasicMaterial({ color: 0xffe46b, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending })
    );
    auraRing2.rotation.x = Math.PI / 2;
    auraRing2.position.y = 0.52;
    auraRing2.visible = false;
    root.add(auraRing2);

    // Buff Aura Sphere (Ruby Sword / Emerald Gale)
    const buffAura = new THREE.Mesh(
      new THREE.TorusGeometry(0.82, 0.09, 6, 14),
      new THREE.MeshBasicMaterial({ color: 0xff5a4d, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending })
    );
    buffAura.position.y = 0.9;
    buffAura.visible = false;
    root.add(buffAura);

    // Invincible Barrier Sphere (Respawn / Guard Star!)
    const invShield = new THREE.Mesh(
      new THREE.SphereGeometry(1.38, 12, 10),
      new THREE.MeshBasicMaterial({
        map: TEX.shieldHex, color: 0x68eaff, transparent: true, opacity: 0.44,
        side: THREE.DoubleSide, depthWrite: false,
      })
    );
    invShield.position.y = 0.98;
    invShield.visible = false;
    root.add(invShield);

    // Cute 3D Parachute Canopy + 4 cords (Respawn drop!)
    const chuteGroup = new THREE.Group();
    chuteGroup.position.y = 1.95;
    const canopyGeo = new THREE.SphereGeometry(1.42, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const canopy = new THREE.Mesh(canopyGeo, new THREE.MeshLambertMaterial({ map: TEX.parachute, side: THREE.DoubleSide }));
    canopy.position.y = 1.35;
    chuteGroup.add(canopy);
    const cordMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
    for (const [cx, cz] of [[-1, -0.7], [1, -0.7], [-1, 0.7], [1, 0.7]]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.95, 4), cordMat);
      cord.position.set(cx * 0.62, 0.82, cz * 0.62);
      cord.rotation.z = -cx * 0.42;
      cord.rotation.x = cz * 0.35;
      chuteGroup.add(cord);
    }
    chuteGroup.visible = false;
    root.add(chuteGroup);

    // Player-only unmistakable floor ring & overhead "YOU" marker!
    let playerRing = null;
    let markerSprite = null;
    if (theme.id === 0) {
      playerRing = new THREE.Mesh(
        new THREE.PlaneGeometry(2.35, 2.35),
        new THREE.MeshBasicMaterial({ map: TEX.playerRing, transparent: true, depthWrite: false })
      );
      playerRing.rotation.x = -Math.PI / 2;
      playerRing.position.y = 0.06;
      root.add(playerRing);

      const mMat = new THREE.SpriteMaterial({ map: TEX.playerMarker, transparent: true, depthTest: false });
      markerSprite = new THREE.Sprite(mMat);
      markerSprite.scale.set(1.85, 1.38, 1);
      markerSprite.position.y = 3.05;
      markerSprite.renderOrder = 20;
      root.add(markerSprite);
    }

    // Subtle colored ground ring for rivals so teams read effortlessly
    let rivalRing = null;
    if (theme.id !== 0) {
      rivalRing = new THREE.Mesh(
        new THREE.RingGeometry(0.72, 0.88, 14),
        new THREE.MeshBasicMaterial({ color: theme.ring, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
      );
      rivalRing.rotation.x = -Math.PI / 2;
      rivalRing.position.y = 0.05;
      root.add(rivalRing);
    }

    return {
      root, shadow, bodyPivot, legL, legR, capePivot, capeBotPivot, capeTrim,
      swordPivot, shieldPivot, blade, bladeMat, bladeAura, shieldRim,
      plume, pauldronL, pauldronR, crownGroup, wingsGroup,
      auraRing1, auraRing2, buffAura, invShield, chuteGroup,
      playerRing, markerSprite, rivalRing,
      flashMaterials: [armorMat, helm.material],
    };
  }

  function createMobMesh(type) {
    const root = new THREE.Group();
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(type === 'king' ? 1.8 : 1.15, type === 'king' ? 1.8 : 1.15),
      new THREE.MeshBasicMaterial({ map: TEX.shadowBlob, transparent: true, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;

    const body = new THREE.Group();
    root.add(body);
    let matBody;

    if (type === 'slime' || type === 'king') {
      const isKing = type === 'king';
      const s = isKing ? 1.4 : 0.92;
      matBody = new THREE.MeshLambertMaterial({
        color: isKing ? 0xffcb2e : 0x3ed96d,
        emissive: isKing ? 0x523200 : 0x0a3018,
      });
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.95 * s, 0.72 * s, 0.95 * s), matBody);
      cube.position.y = 0.36 * s;
      cube.castShadow = true;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.75 * s, 0.18 * s, 0.75 * s), matBody);
      top.position.y = 0.76 * s;
      // Cute dark eyes
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f1b33 });
      const eL = new THREE.Mesh(new THREE.BoxGeometry(0.14 * s, 0.2 * s, 0.1), eyeMat);
      eL.position.set(-0.22 * s, 0.42 * s, 0.46 * s);
      const eR = eL.clone();
      eR.position.x = 0.22 * s;
      body.add(cube, top, eL, eR);
      if (isKing) {
        const cr = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.56), new THREE.MeshLambertMaterial({ color: 0xffdf6b, emissive: 0x422a00 }));
        cr.position.y = 0.98 * s;
        body.add(cr);
      }
    } else {
      // Goblin with pointy ears, red bandana, wooden club!
      matBody = new THREE.MeshLambertMaterial({ color: 0x56a844 });
      const vestMat = new THREE.MeshLambertMaterial({ color: 0x7a4829 });
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.44), vestMat);
      torso.position.y = 0.48;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.52, 0.52), matBody);
      head.position.y = 0.98;
      head.castShadow = true;
      const earL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.14), matBody);
      earL.position.set(-0.4, 1.0, 0);
      const earR = earL.clone();
      earR.position.x = 0.4;
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.56), new THREE.MeshLambertMaterial({ color: 0xc92c2c }));
      band.position.y = 1.18;
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff266 });
      const eL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.08), eyeMat);
      eL.position.set(-0.14, 0.98, 0.26);
      const eR = eL.clone();
      eR.position.x = 0.14;
      const club = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.72), new THREE.MeshLambertMaterial({ color: 0x6b4126 }));
      club.position.set(0.42, 0.58, 0.28);
      club.castShadow = true;
      body.add(torso, head, earL, earR, band, eL, eR, club);
    }

    return { root, body, shadow, matBody, baseColor: matBody.color.getHex() };
  }

  /* =====================================================================
   *  3. 状態初期化 & ゲームルール更新 (UPDATE)
   * ===================================================================== */

  function clearEntities() {
    while (entityGroup.children.length) entityGroup.remove(entityGroup.children[0]);
    while (fxGroup.children.length) fxGroup.remove(fxGroup.children[0]);
    state.knights = [];
    state.mobs = [];
    state.orbs = [];
    state.powerups = [];
    state.shards = [];
    state.particles = [];
    state.slashArcs = [];
    state.shockwaves = [];
  }

  function createKnight(theme, x, z, facing) {
    const mesh = createKnightMesh(theme);
    mesh.root.position.set(x, 0, z);
    entityGroup.add(mesh.root);
    entityGroup.add(mesh.shadow);
    return {
      id: theme.id,
      theme,
      isPlayer: theme.id === 0,
      mesh,
      x, y: 0, z,
      vx: 0, vy: 0, vz: 0,
      facing,
      radius: CFG.BASE_RADIUS,
      level: 1,
      exp: 0,
      tier: 1,
      ko: 0,
      deaths: 0,
      status: 'alive', // 'alive' | 'falling' | 'respawning'
      statusTimer: 0,
      invTimer: 0,
      stunTimer: 0,
      slashTimer: 0,
      slashCd: 0,
      comboStep: 0,
      comboReset: 0,
      slashHitIds: new Set(),
      tackleTimer: 0,
      tackleCd: 0,
      tackleHitIds: new Set(),
      buffType: '', // '' | 'sword' | 'boots'
      buffTimer: 0,
      hitFlash: 0,
      lastAttackerId: -1,
      lastAttackTimer: 0,
      walkPhase: randRange(0, Math.PI * 2),
      aiThink: 0,
      aiDirX: 0,
      aiDirZ: 0,
      spawnX: x,
      spawnZ: z,
    };
  }

  function setupWorldEntities(isDemo = false) {
    clearEntities();
    buildRuneFence();

    const startR = 5.4;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.5; // player bottom-center facing arena center!
      const k = createKnight(KNIGHT_THEMES[i], Math.cos(a) * startR, Math.sin(a) * startR, -a - Math.PI * 0.5);
      if (isDemo && i === 0) {
        // Showcase Hero at Level 4 so cape trim/crown/big sword immediately pop on title!
        k.exp = 135;
        k.level = 4;
        applyKnightEvolution(k, true);
      } else if (isDemo && i === 3) {
        // Showcase parachute + magic circle + invincible barrier right on the opening title frame!
        k.status = 'respawning';
        k.statusTimer = 0;
        k.x = 0.0; k.z = -0.2; k.y = 4.6;
        k.invTimer = 99;
        k.mesh.chuteGroup.visible = true;
        k.mesh.invShield.visible = true;
        state.centerCircleActive = true;
        state.centerCircleScale = 1;
        state.centerBeamAlpha = 0.92;
      }
      state.knights.push(k);
    }

    // Spawn cheerful initial wave of slimes & goblins!
    const initialMobs = isDemo ? 9 : 9;
    for (let i = 0; i < initialMobs; i++) {
      const type = i === 0 ? 'king' : (i % 3 === 0 ? 'goblin' : 'slime');
      spawnMob(type);
    }
    if (isDemo) {
      spawnPowerup('sword', -2.8, 1.8);
      spawnPowerup('boots', 2.9, -1.6);
    }
  }

  function spawnMob(forceType) {
    if (state.mobs.length >= CFG.MAX_MOBS) return;
    const type = forceType || (Math.random() < 0.14 ? 'king' : (Math.random() < 0.42 ? 'goblin' : 'slime'));
    const a = randRange(0, Math.PI * 2);
    const r = randRange(1.4, CFG.ARENA_RADIUS - 2.2);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const mesh = createMobMesh(type);
    mesh.root.position.set(x, 0, z);
    entityGroup.add(mesh.root);
    entityGroup.add(mesh.shadow);
    const maxHp = type === 'king' ? 105 : (type === 'goblin' ? 56 : 38);
    state.mobs.push({
      id: state.nextId++,
      type,
      mesh,
      x, y: 0, z,
      vx: 0, vy: 0, vz: 0,
      radius: type === 'king' ? 0.92 : 0.62,
      hp: maxHp,
      maxHp,
      expVal: type === 'king' ? 42 : (type === 'goblin' ? 22 : 14),
      hopPhase: randRange(0, Math.PI * 2),
      aiTimer: randRange(0.2, 1.4),
      moveX: 0, moveZ: 0,
      stunTimer: 0,
      hitFlash: 0,
      facing: randRange(0, Math.PI * 2),
    });
  }

  function spawnExpOrb(x, z, value, vx = 0, vz = 0) {
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.26, 0),
      new THREE.MeshBasicMaterial({ color: value >= 18 ? 0xffdf4d : 0x52f2ff })
    );
    mesh.position.set(x, 0.55, z);
    fxGroup.add(mesh);
    state.orbs.push({
      mesh, x, y: 0.55, z,
      vx: vx || randRange(-2.6, 2.6),
      vy: randRange(3.2, 5.4),
      vz: vz || randRange(-2.6, 2.6),
      value,
      life: 16,
    });
  }

  function spawnPowerup(forceType, fx, fz) {
    if (state.powerups.length >= 2) return;
    const types = ['sword', 'boots', 'star'];
    const type = forceType || types[Math.floor(Math.random() * types.length)];
    const a = randRange(0, Math.PI * 2);
    const r = randRange(1.8, CFG.ARENA_RADIUS - 2.6);
    const x = fx !== undefined ? fx : Math.cos(a) * r;
    const z = fz !== undefined ? fz : Math.sin(a) * r;

    const color = type === 'sword' ? 0xff5a4d : (type === 'boots' ? 0x5ce87a : 0xffdf4d);
    const grp = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.48, 0),
      new THREE.MeshBasicMaterial({ color })
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.7, 0.06, 6, 12),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = Math.PI / 2;
    grp.add(core, ring);
    grp.position.set(x, 1.0, z);
    fxGroup.add(grp);

    state.powerups.push({ mesh: grp, type, x, z, life: 15, phase: randRange(0, Math.PI * 2) });
    spawnShockwave(x, 0.1, z, color, 1.8, 0.35);
  }

  function spawnParticles(x, y, z, color, count = 8, speed = 5.5, size = 0.22, gravity = 14) {
    const geo = new THREE.BoxGeometry(size, size, size);
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      fxGroup.add(m);
      const a = randRange(0, Math.PI * 2);
      const sp = randRange(speed * 0.35, speed);
      state.particles.push({
        mesh: m,
        vx: Math.cos(a) * sp,
        vy: randRange(1.8, speed * 0.9),
        vz: Math.sin(a) * sp,
        rotSpeed: randRange(-10, 10),
        life: randRange(0.26, 0.58),
        maxLife: 0.58,
        gravity,
      });
    }
  }

  function spawnShockwave(x, y, z, color, maxRadius = 2.6, dur = 0.32) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.55, 18),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    fxGroup.add(m);
    state.shockwaves.push({ mesh: m, age: 0, dur, maxRadius });
  }

  function spawnSlashArc(x, y, z, facing, radius, color, isSpin) {
    const arcAngle = isSpin ? Math.PI * 2 : Math.PI * 0.92;
    const m = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.42, radius, isSpin ? 24 : 14, 1, -arcAngle / 2, arcAngle),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = facing - Math.PI / 2;
    m.position.set(x, y, z);
    fxGroup.add(m);
    state.slashArcs.push({ mesh: m, age: 0, dur: isSpin ? 0.28 : 0.18, isSpin });
  }

  function applyKnightEvolution(k, silent = false) {
    const newTier = getTier(k.level);
    const scale = 1.0 + (k.level - 1) * 0.052;
    k.radius = CFG.BASE_RADIUS * (1 + (k.level - 1) * 0.032);
    k.mesh.root.scale.setScalar(scale);

    // Visibly transform gear by Tier!
    const m = k.mesh;
    m.blade.scale.set(1 + (newTier - 1) * 0.2, 1 + (newTier - 1) * 0.12, 1 + (newTier - 1) * 0.22);
    m.blade.position.z = 0.72 + (newTier - 1) * 0.11;
    m.bladeAura.visible = newTier >= 2;
    m.bladeAura.scale.set(1 + (newTier - 1) * 0.18, 1, 1 + (newTier - 1) * 0.22);
    m.bladeAura.position.z = m.blade.position.z;
    m.bladeMat.emissive.setHex(newTier >= 4 ? 0x20a8ff : (newTier >= 3 ? 0x1866b0 : (newTier >= 2 ? 0x104070 : 0x102840)));

    m.plume.scale.set(1 + (newTier - 1) * 0.15, 1 + (newTier - 1) * 0.28, 1 + (newTier - 1) * 0.2);
    m.shieldRim.scale.set(1, 1 + (newTier - 1) * 0.1, 1 + (newTier - 1) * 0.1);
    m.pauldronL.visible = newTier >= 3;
    m.pauldronR.visible = newTier >= 3;
    m.crownGroup.visible = newTier >= 3;
    m.capeTrim.visible = newTier >= 3;
    m.wingsGroup.visible = newTier >= 4;
    m.auraRing1.visible = newTier >= 2;
    m.auraRing2.visible = newTier >= 4;

    if (!silent) {
      spawnShockwave(k.x, 0.2, k.z, 0xffdf4d, 3.6, 0.55);
      spawnParticles(k.x, 1.2, k.z, 0xffdf4d, 16, 7.5, 0.26, 8);
      spawnParticles(k.x, 1.0, k.z, k.theme.aura, 12, 6.2, 0.22, 6);
      if (k.isPlayer) {
        state.flash = 0.24;
        state.flashColor = '#fff6b8';
        showEventBanner('assets/ui/banner_lvup.png', 1.15, 'banner');
        playSfx('levelup', 0.7);
      }
    }
    k.tier = newTier;
  }

  function grantExp(k, amount) {
    if (k.level >= CFG.MAX_LEVEL) {
      k.exp += amount;
      return;
    }
    const oldLv = k.level;
    k.exp += amount;
    const newLv = getLevelFromExp(k.exp);
    k.level = newLv;
    if (newLv > oldLv) {
      applyKnightEvolution(k, false);
    }
  }

  /* --- 30s RUNE FENCE SHATTER --- */
  function shatterFence() {
    if (!state.fenceIntact) return;
    state.fenceIntact = false;
    state.phase = 2;
    state.phaseTimer = CFG.PHASE2_TIME;
    state.hitstop = 0.16;
    state.shake = 1.05;
    state.flash = 0.88;
    state.flashColor = '#dffaff';
    state.edgeWarningAlpha = 0.85;

    for (const part of fenceParts) {
      const outX = Math.cos(part.angle);
      const outZ = Math.sin(part.angle);
      // Spawn exploding crystal/stone shards per pillar & panel
      const count = part.type === 'panel' ? 4 : 3;
      for (let i = 0; i < count; i++) {
        const isCrystal = part.type === 'panel' || i === 0;
        const shardGeo = new THREE.BoxGeometry(
          isCrystal ? randRange(0.32, 0.72) : randRange(0.45, 0.75),
          isCrystal ? randRange(0.45, 0.95) : randRange(0.45, 0.75),
          randRange(0.18, 0.42)
        );
        const shardMat = isCrystal
          ? new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x62f2ff : 0xffffff })
          : new THREE.MeshLambertMaterial({ color: 0xaabed6 });
        const sm = new THREE.Mesh(shardGeo, shardMat);
        sm.position.set(
          part.basePos.x + randRange(-0.9, 0.9),
          part.basePos.y + randRange(-0.6, 0.9),
          part.basePos.z + randRange(-0.9, 0.9)
        );
        fxGroup.add(sm);
        state.shards.push({
          mesh: sm,
          vx: outX * randRange(5.5, 13.5) + randRange(-3, 3),
          vy: randRange(3.5, 10.5),
          vz: outZ * randRange(5.5, 13.5) + randRange(-3, 3),
          rx: randRange(-10, 10),
          ry: randRange(-10, 10),
          rz: randRange(-10, 10),
          life: randRange(1.4, 2.5),
        });
      }
    }
    fenceGroup.visible = false;

    // Dramatic ring shockwave from arena edge
    spawnShockwave(0, 0.35, 0, 0x62f2ff, CFG.ARENA_RADIUS + 4.5, 0.7);
    spawnShockwave(0, 0.55, 0, 0xffb347, CFG.ARENA_RADIUS + 2.5, 0.6);

    // Subtle knock-push inward breeze warning so nobody dies unfairly on exact shatter frame
    for (const k of state.knights) {
      if (k.status !== 'alive') continue;
      const d = Math.hypot(k.x, k.z);
      if (d > CFG.ARENA_RADIUS - 1.6) {
        const s = (CFG.ARENA_RADIUS - 1.6) / Math.max(0.01, d);
        k.x *= s; k.z *= s;
      }
    }

    showEventBanner('assets/ui/banner_break.png', 1.75, 'banner');
    playSfx('shatter', 0.9);
    updateBgm();
    updateHudPhaseVisuals();
  }

  /* --- Combat Actions --- */
  function findAutoAimTarget(k, range = 5.6) {
    let best = null;
    let bestD = range;
    for (const other of state.knights) {
      if (other.id === k.id || other.status !== 'alive') continue;
      const d = dist2D(k.x, k.z, other.x, other.z);
      if (d < bestD) { bestD = d; best = other; }
    }
    if (!best) {
      for (const m of state.mobs) {
        const d = dist2D(k.x, k.z, m.x, m.z);
        if (d < bestD) { bestD = d; best = m; }
      }
    }
    return best;
  }

  function startSlash(k, allowAutoAim = true) {
    if (k.status !== 'alive' || k.slashCd > 0 || k.tackleTimer > 0) return;
    if (allowAutoAim && k.isPlayer && Math.hypot(input.stickX, input.stickY) < CFG.STICK_DEAD && getKeyboardVec().mag < 0.1) {
      const tgt = findAutoAimTarget(k, 5.4);
      if (tgt) k.facing = Math.atan2(tgt.x - k.x, tgt.z - k.z);
    }
    k.comboStep = k.comboReset > 0 ? (k.comboStep % 3) + 1 : 1;
    k.comboReset = CFG.COMBO_WINDOW;
    k.slashTimer = k.comboStep === 3 ? 0.30 : CFG.SLASH_DUR;
    k.slashCd = k.comboStep === 3 ? 0.36 : CFG.SLASH_CD;
    k.slashHitIds.clear();

    // Small heroic forward step
    const stepSp = k.comboStep === 3 ? 5.2 : 3.2;
    k.vx += Math.sin(k.facing) * stepSp;
    k.vz += Math.cos(k.facing) * stepSp;

    const isSpin = k.comboStep === 3;
    const range = (2.55 + (k.level - 1) * 0.14) * (k.buffType === 'sword' ? 1.2 : 1) * (isSpin ? 1.15 : 1);
    const arcColor = k.buffType === 'sword' ? 0xff704d : (k.tier >= 4 ? 0xffea75 : k.theme.aura);
    spawnSlashArc(k.x, 0.85, k.z, k.facing, range, arcColor, isSpin);

    if (k.isPlayer || dist2D(k.x, k.z, 0, 0) < 12) {
      playSfx(`slash${k.comboStep}`, k.isPlayer ? 0.55 : 0.22);
    }
  }

  function startTackle(k, allowAutoAim = true) {
    if (k.status !== 'alive' || k.tackleCd > 0) return;
    if (allowAutoAim && k.isPlayer && Math.hypot(input.stickX, input.stickY) < CFG.STICK_DEAD && getKeyboardVec().mag < 0.1) {
      const tgt = findAutoAimTarget(k, 6.8);
      if (tgt) k.facing = Math.atan2(tgt.x - k.x, tgt.z - k.z);
    }
    const powerMul = k.buffType === 'sword' ? 1.22 : 1;
    const spd = (CFG.TACKLE_SPEED + (k.level - 1) * 0.45) * (k.buffType === 'boots' ? 1.2 : 1);
    k.tackleTimer = CFG.TACKLE_DUR;
    k.tackleCd = CFG.TACKLE_CD * (k.buffType === 'boots' ? 0.72 : 1);
    k.tackleHitIds.clear();
    k.vx = Math.sin(k.facing) * spd;
    k.vz = Math.cos(k.facing) * spd;

    spawnShockwave(k.x, 0.4, k.z, k.buffType === 'sword' ? 0xff704d : k.theme.aura, 2.2 * powerMul, 0.28);
    spawnParticles(k.x, 0.65, k.z, 0xffffff, 6, 4.5, 0.18, 6);
    if (k.isPlayer || dist2D(k.x, k.z, 0, 0) < 12) {
      playSfx('tackle', k.isPlayer ? 0.65 : 0.24);
    }
  }

  function applyKnightHit(attacker, target, dirX, dirZ, knockForce, isHeavy) {
    if (target.status !== 'alive') return;
    if (target.invTimer > 0) {
      // Deflect off invincible respawn/star barrier!
      attacker.vx = -dirX * 8.5;
      attacker.vz = -dirZ * 8.5;
      spawnShockwave(target.x, 0.9, target.z, 0x80f6ff, 2.4, 0.25);
      spawnParticles(target.x + dirX * 0.6, 1.0, target.z + dirZ * 0.6, 0x80f6ff, 6, 5, 0.18, 4);
      if (attacker.isPlayer || target.isPlayer) playSfx('shield_block', 0.55);
      return;
    }

    const atkBonus = (1 + (attacker.level - 1) * 0.12) * (attacker.buffType === 'sword' ? 1.38 : 1);
    const defResist = 1 + (target.level - 1) * 0.05;
    const finalKnock = (knockForce * atkBonus) / defResist;

    target.vx = dirX * finalKnock;
    target.vz = dirZ * finalKnock;
    target.stunTimer = isHeavy ? 0.28 : 0.16;
    target.hitFlash = 0.16;
    target.lastAttackerId = attacker.id;
    target.lastAttackTimer = CFG.CREDIT_WINDOW;

    // Steal a little XP orb burst in Phase 1 & 2!
    if (Math.random() < (isHeavy ? 0.85 : 0.45)) {
      spawnExpOrb(target.x, target.z, 8, -dirX * 2.5 + randRange(-2, 2), -dirZ * 2.5 + randRange(-2, 2));
    }
    spawnParticles(target.x, 1.0, target.z, isHeavy ? 0xffdf4d : 0xffffff, isHeavy ? 12 : 7, 7.5, 0.22, 12);
    spawnShockwave(target.x, 0.6, target.z, isHeavy ? 0xff9b38 : 0x70f3ff, isHeavy ? 2.5 : 1.7, 0.22);

    if (attacker.isPlayer || target.isPlayer) {
      state.shake = Math.max(state.shake, isHeavy ? 0.42 : 0.18);
      if (isHeavy) state.hitstop = Math.max(state.hitstop, 0.048);
      playSfx('hit_knight', isHeavy ? 0.68 : 0.46);
    }
  }

  function applyMobHit(attacker, m, dirX, dirZ, dmg, knockForce) {
    m.hp -= dmg;
    m.vx = dirX * knockForce;
    m.vz = dirZ * knockForce;
    m.stunTimer = 0.22;
    m.hitFlash = 0.14;
    spawnParticles(m.x, 0.7, m.z, m.mesh.baseColor, 6, 5.2, 0.18, 12);

    if (m.hp <= 0) {
      // Mob KO -> generous XP orbs + instant level juice!
      const orbCount = m.type === 'king' ? 5 : (m.type === 'goblin' ? 3 : 2);
      const each = Math.ceil(m.expVal / orbCount);
      for (let i = 0; i < orbCount; i++) {
        spawnExpOrb(m.x, m.z, each, randRange(-3.4, 3.4), randRange(-3.4, 3.4));
      }
      grantExp(attacker, Math.round(m.expVal * 0.45));
      spawnParticles(m.x, 0.7, m.z, 0xffdf4d, 10, 6.2, 0.24, 10);
      entityGroup.remove(m.mesh.root);
      entityGroup.remove(m.mesh.shadow);
      m.dead = true;
      if (attacker.isPlayer) playSfx('mob_ko', 0.58);
    } else if (attacker.isPlayer) {
      playSfx('hit_mob', 0.48);
    }
  }

  function triggerFallOut(k) {
    k.status = 'falling';
    k.statusTimer = CFG.RESPAWN_DELAY;
    k.deaths++;
    k.vy = 2.0;
    k.mesh.chuteGroup.visible = false;
    k.mesh.invShield.visible = false;

    spawnParticles(k.x, 0.4, k.z, 0xffffff, 12, 6.0, 0.34, 4);

    if (k.lastAttackerId >= 0 && k.lastAttackerId !== k.id) {
      const killer = state.knights.find((x) => x.id === k.lastAttackerId);
      if (killer) {
        killer.ko++;
        grantExp(killer, 35);
        spawnShockwave(killer.x, 0.5, killer.z, 0xffdf4d, 3.2, 0.45);
        if (killer.isPlayer || k.isPlayer) {
          state.shake = Math.max(state.shake, 0.55);
          state.hitstop = Math.max(state.hitstop, 0.06);
        }
        if (killer.isPlayer) playSfx('ko', 0.8);
      }
    }
    if (k.isPlayer) {
      playSfx('fall', 0.65);
    }
  }

  /* --- AI Controller for Rival Knights & Live Title Demo --- */
  function updateKnightAI(k, dt) {
    k.aiThink -= dt;
    const distCenter = Math.hypot(k.x, k.z);

    // Phase 2 edge safety bias
    if (state.phase === 2 && distCenter > CFG.ARENA_RADIUS - 2.3) {
      k.aiDirX = -k.x / Math.max(0.01, distCenter);
      k.aiDirZ = -k.z / Math.max(0.01, distCenter);
      return;
    }

    // Check closest valuable target
    let bestTarget = null;
    let bestScore = Infinity;

    // 1. Power-up crystals
    for (const p of state.powerups) {
      const d = dist2D(k.x, k.z, p.x, p.z) * 0.62;
      if (d < bestScore) { bestScore = d; bestTarget = { x: p.x, z: p.z, kind: 'item' }; }
    }
    // 2. XP orbs
    for (const o of state.orbs) {
      const d = dist2D(k.x, k.z, o.x, o.z) * 0.82;
      if (d < bestScore && d < 5.5) { bestScore = d; bestTarget = { x: o.x, z: o.z, kind: 'orb' }; }
    }
    // 3. Mobs (higher priority in Phase 1!)
    const mobWeight = state.phase === 1 ? 0.78 : 1.35;
    for (const m of state.mobs) {
      const d = dist2D(k.x, k.z, m.x, m.z) * mobWeight;
      if (d < bestScore) { bestScore = d; bestTarget = { x: m.x, z: m.z, kind: 'mob', ref: m }; }
    }
    // 4. Rival Knights (higher priority in Phase 2!)
    const knightWeight = state.phase === 2 ? 0.72 : 1.15;
    for (const other of state.knights) {
      if (other.id === k.id || other.status !== 'alive' || other.invTimer > 0.3) continue;
      const d = dist2D(k.x, k.z, other.x, other.z) * knightWeight;
      if (d < bestScore) { bestScore = d; bestTarget = { x: other.x, z: other.z, kind: 'knight', ref: other }; }
    }

    if (bestTarget) {
      const dx = bestTarget.x - k.x;
      const dz = bestTarget.z - k.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.25) {
        k.aiDirX = dx / d;
        k.aiDirZ = dz / d;
      } else {
        k.aiDirX = 0; k.aiDirZ = 0;
      }

      if (bestTarget.kind === 'mob' || bestTarget.kind === 'knight') {
        k.facing = Math.atan2(dx, dz);
        if (d < 2.65 && k.slashCd <= 0 && Math.random() < (dt * (k.isPlayer ? 8 : 5.2))) {
          startSlash(k, false);
        } else if (d > 2.4 && d < 5.6 && k.tackleCd <= 0 && Math.random() < (dt * (state.phase === 2 ? 2.1 : 1.05))) {
          startTackle(k, false);
        }
      }
    } else if (k.aiThink <= 0) {
      k.aiThink = randRange(0.7, 1.5);
      const a = randRange(0, Math.PI * 2);
      k.aiDirX = Math.cos(a) * 0.65;
      k.aiDirZ = Math.sin(a) * 0.65;
    }
  }

  function getKeyboardVec() {
    let x = 0, y = 0;
    if (input.keys.has('KeyA') || input.keys.has('ArrowLeft')) x -= 1;
    if (input.keys.has('KeyD') || input.keys.has('ArrowRight')) x += 1;
    if (input.keys.has('KeyW') || input.keys.has('ArrowUp')) y -= 1;
    if (input.keys.has('KeyS') || input.keys.has('ArrowDown')) y += 1;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    return { x, y, mag: Math.min(1, m) };
  }

  /* --- Main Simulation Step --- */
  function updateSimulation(dt) {
    state.elapsed += dt;

    // Update sky clouds & floating crystal always for living world
    crystalBase.rotation.y += dt * 0.9;
    crystalBase.position.y = -9.4 + Math.sin(state.elapsed * 1.4) * 0.35;
    for (const c of state.clouds) {
      if (c.bobOnly) {
        c.grp.position.y = c.baseY + Math.sin(state.elapsed * 0.6 + c.phase) * 0.45;
      } else {
        c.grp.position.x += c.speed * dt;
        c.grp.position.y = c.baseY + Math.sin(state.elapsed * 0.5 + c.phase) * 0.25;
        if (c.grp.position.x > 46) c.grp.position.x = -46;
      }
    }

    if (state.mode === 'paused') return;

    // Hitstop freeze frames for crisp impact feel
    if (state.hitstop > 0) {
      state.hitstop -= dt;
      return;
    }

    // Countdown before match start
    if (state.mode === 'countdown') {
      state.countdownTimer -= dt;
      const step = state.countdownTimer > 1.8 ? 3 : (state.countdownTimer > 1.0 ? 2 : (state.countdownTimer > 0.25 ? 1 : 0));
      if (step !== state.lastCountdownStep) {
        state.lastCountdownStep = step;
        if (step > 0) {
          showEventBanner(`assets/ui/cd_${step}.png`, 0.78, 'countdown');
          playSfx('tick', 0.65);
        } else {
          showEventBanner('assets/ui/cd_go.png', 0.75, 'go');
          playSfx('start', 0.72);
        }
      }
      if (state.countdownTimer <= 0) {
        state.mode = 'playing';
        updateBgm();
      }
      updateKnightAnimations(dt);
      return;
    }

    // Title screen showcase demo keeps world vivid, lively, and immediately legible!
    if (state.mode === 'title') {
      state.titleShowcaseTimer += dt;
      const demoChuter = state.knights[3];
      if (demoChuter) {
        const cycle = (state.elapsed * 0.24) % 1;
        demoChuter.status = 'respawning';
        demoChuter.statusTimer = 0.4;
        demoChuter.x = Math.sin(state.elapsed * 1.1) * 0.45;
        demoChuter.z = -0.2;
        demoChuter.y = lerp(5.4, 2.2, cycle);
        demoChuter.invTimer = 2.5;
        demoChuter.mesh.chuteGroup.visible = true;
        demoChuter.mesh.invShield.visible = true;
        demoChuter.mesh.chuteGroup.rotation.z = Math.sin(state.elapsed * 3.8) * 0.14;
      }
    }

    // Phase Timer & 30-second Shatter!
    if (state.mode === 'playing') {
      state.phaseTimer -= dt;
      if (state.phase === 1) {
        const ceilSec = Math.ceil(state.phaseTimer);
        if (ceilSec <= 5 && ceilSec >= 1 && ceilSec !== state.lastWarnSec) {
          state.lastWarnSec = ceilSec;
          playSfx('tick', 0.6);
          state.fencePulse = 1.0;
        }
        if (state.phaseTimer <= 0) {
          shatterFence();
        }
      } else if (state.phase === 2) {
        const ceilSec = Math.ceil(state.phaseTimer);
        if (ceilSec <= 5 && ceilSec >= 1 && ceilSec !== state.lastWarnSec) {
          state.lastWarnSec = ceilSec;
          playSfx('tick', 0.6);
        }
        if (state.phaseTimer <= 0) {
          state.phaseTimer = 0;
          finishMatch();
          return;
        }
      }
    }

    // Mob & Powerup Spawning
    state.mobSpawnTimer -= dt;
    if (state.mobSpawnTimer <= 0) {
      state.mobSpawnTimer = state.phase === 1 ? 1.15 : 2.6;
      spawnMob();
      if (state.mobs.length < 5 && state.phase === 1) spawnMob();
    }
    state.powerupTimer -= dt;
    if (state.powerupTimer <= 0) {
      state.powerupTimer = CFG.POWERUP_INTERVAL;
      spawnPowerup();
    }

    // Decay VFX
    state.shake = Math.max(0, state.shake - dt * 2.5);
    state.flash = Math.max(0, state.flash - dt * 2.8);
    state.fencePulse = Math.max(0, state.fencePulse - dt * 2.2);
    if (state.bannerTimer > 0) {
      state.bannerTimer -= dt;
      if (state.bannerTimer <= 0) dom.eventBannerWrap.classList.add('is-hidden');
    }

    // Update Knights
    let anyRespawning = false;
    for (const k of state.knights) {
      k.slashCd = Math.max(0, k.slashCd - dt);
      k.comboReset = Math.max(0, k.comboReset - dt);
      k.tackleCd = Math.max(0, k.tackleCd - dt);
      k.stunTimer = Math.max(0, k.stunTimer - dt);
      k.hitFlash = Math.max(0, k.hitFlash - dt);
      k.lastAttackTimer = Math.max(0, k.lastAttackTimer - dt);
      if (k.lastAttackTimer <= 0) k.lastAttackerId = -1;
      if (k.buffTimer > 0) {
        k.buffTimer -= dt;
        if (k.buffTimer <= 0) k.buffType = '';
      }
      if (k.status === 'alive' && k.invTimer > 0) {
        k.invTimer = Math.max(0, k.invTimer - dt);
      }

      if (k.status === 'falling') {
        k.vy -= 26 * dt;
        k.y += k.vy * dt;
        k.x += k.vx * dt;
        k.z += k.vz * dt;
        k.mesh.bodyPivot.rotation.x += 8 * dt;
        k.mesh.bodyPivot.rotation.z += 5 * dt;
        k.statusTimer -= dt;
        if (k.statusTimer <= 0) {
          // Begin Magic Circle + Parachute Respawn at Arena Center!
          k.status = 'respawning';
          k.statusTimer = 0;
          k.x = 0; k.z = 0; k.y = CFG.RESPAWN_HEIGHT;
          k.vx = 0; k.vy = 0; k.vz = 0;
          k.invTimer = CFG.INVINCIBLE_POST_LAND + CFG.RESPAWN_DESCENT_TIME;
          k.mesh.bodyPivot.rotation.set(0, 0, 0);
          k.mesh.chuteGroup.visible = true;
          k.mesh.invShield.visible = true;
          if (k.isPlayer) playSfx('respawn', 0.68);
        }
        continue;
      }

      if (k.status === 'respawning') {
        anyRespawning = true;
        if (state.mode === 'title' && k.id === 3) continue; // handled smoothly by showcase loop
        k.statusTimer += dt;
        const p = clamp(k.statusTimer / CFG.RESPAWN_DESCENT_TIME, 0, 1);
        const eased = 1 - Math.pow(1 - p, 1.3);
        k.y = CFG.RESPAWN_HEIGHT * (1 - eased);
        // Gentle controllable drift while gliding under parachute
        let dx = 0, dz = 0;
        if (k.isPlayer && state.mode === 'playing') {
          const kv = getKeyboardVec();
          if (input.stickActive) { dx = input.stickX; dz = input.stickY; }
          else if (kv.mag > 0) { dx = kv.x; dz = kv.y; }
        }
        k.x = clamp(k.x + dx * 3.0 * dt, -3.2, 3.2);
        k.z = clamp(k.z + dz * 3.0 * dt, -3.2, 3.2);
        k.mesh.chuteGroup.rotation.z = Math.sin(state.elapsed * 4.5 + k.id) * 0.14;
        k.mesh.bodyPivot.rotation.z = Math.sin(state.elapsed * 4.5 + k.id) * 0.08;
        if (p >= 1) {
          k.status = 'alive';
          k.y = 0;
          k.invTimer = CFG.INVINCIBLE_POST_LAND;
          k.mesh.chuteGroup.visible = false;
          k.mesh.bodyPivot.rotation.z = 0;
          spawnShockwave(k.x, 0.18, k.z, 0x6ef5ff, 3.0, 0.45);
          spawnParticles(k.x, 2.2, k.z, 0xffffff, 10, 4.0, 0.28, 3);
        }
        continue;
      }

      // ALIVE movement & input
      let moveX = 0, moveZ = 0;
      if (k.isPlayer && state.mode === 'playing') {
        const kv = getKeyboardVec();
        if (input.stickActive) {
          moveX = input.stickX;
          moveZ = input.stickY;
        } else if (kv.mag > 0.05) {
          moveX = kv.x;
          moveZ = kv.y;
        }
        if (input.tackleQueued) {
          input.tackleQueued = false;
          startTackle(k, true);
        }
        if (input.attackQueued || input.attackHeld) {
          input.attackQueued = false;
          startSlash(k, true);
        }
      } else {
        updateKnightAI(k, dt);
        moveX = k.aiDirX;
        moveZ = k.aiDirZ;
      }

      // Speed & acceleration
      const moveSpeed = (CFG.BASE_SPEED + (k.level - 1) * 0.24) * (k.buffType === 'boots' ? 1.38 : 1);
      if (k.tackleTimer > 0) {
        k.tackleTimer -= dt;
        // Trail sparks during tackle!
        if (Math.random() < 0.7) {
          spawnParticles(k.x, 0.55, k.z, k.buffType === 'sword' ? 0xff704d : k.theme.aura, 1, 2.2, 0.18, 2);
        }
        // Tackle hit detection
        for (const other of state.knights) {
          if (other.id === k.id || other.status !== 'alive' || k.tackleHitIds.has(other.id)) continue;
          const d = dist2D(k.x, k.z, other.x, other.z);
          if (d < k.radius + other.radius + 0.55) {
            k.tackleHitIds.add(other.id);
            const nx = (other.x - k.x) / Math.max(0.01, d);
            const nz = (other.z - k.z) / Math.max(0.01, d);
            applyKnightHit(k, other, nx, nz, 18.2, true);
          }
        }
        for (const m of state.mobs) {
          if (m.dead || k.tackleHitIds.has(m.id)) continue;
          const d = dist2D(k.x, k.z, m.x, m.z);
          if (d < k.radius + m.radius + 0.5) {
            k.tackleHitIds.add(m.id);
            const nx = (m.x - k.x) / Math.max(0.01, d);
            const nz = (m.z - k.z) / Math.max(0.01, d);
            applyMobHit(k, m, nx, nz, 22 + k.level * 5, 13.5);
          }
        }
      } else if (k.stunTimer <= 0) {
        const targetVx = moveX * moveSpeed;
        const targetVz = moveZ * moveSpeed;
        // Crisp acceleration, snappy guaranteed stop when released!
        const blend = (moveX === 0 && moveZ === 0) ? 18 : 14;
        k.vx = lerp(k.vx, targetVx, clamp(blend * dt, 0, 1));
        k.vz = lerp(k.vz, targetVz, clamp(blend * dt, 0, 1));
        if (Math.hypot(moveX, moveZ) < 0.01 && Math.hypot(k.vx, k.vz) < 0.14) {
          k.vx = 0; k.vz = 0;
        }
        if (Math.hypot(moveX, moveZ) > 0.12 && k.slashTimer <= 0) {
          const tgtAng = Math.atan2(moveX, moveZ);
          k.facing += angleDiff(k.facing, tgtAng) * clamp(15 * dt, 0, 1);
        }
      } else {
        // Knockback friction while stunned
        k.vx *= Math.exp(-3.8 * dt);
        k.vz *= Math.exp(-3.8 * dt);
      }

      // Active Slash hit detection
      if (k.slashTimer > 0) {
        k.slashTimer -= dt;
        const isSpin = k.comboStep === 3;
        const range = (2.65 + (k.level - 1) * 0.14) * (k.buffType === 'sword' ? 1.2 : 1) * (isSpin ? 1.15 : 1);
        const halfArc = isSpin ? Math.PI : Math.PI * 0.56;
        const dmg = (isSpin ? 20 : 12) + k.level * 2.5;
        const knock = isSpin ? 15.8 : 11.4;

        for (const other of state.knights) {
          if (other.id === k.id || other.status !== 'alive' || k.slashHitIds.has(other.id)) continue;
          const dx = other.x - k.x, dz = other.z - k.z;
          const d = Math.hypot(dx, dz);
          if (d <= range + other.radius) {
            const ang = Math.atan2(dx, dz);
            if (isSpin || Math.abs(angleDiff(k.facing, ang)) <= halfArc) {
              k.slashHitIds.add(other.id);
              applyKnightHit(k, other, dx / Math.max(0.01, d), dz / Math.max(0.01, d), knock, isSpin);
            }
          }
        }
        for (const m of state.mobs) {
          if (m.dead || k.slashHitIds.has(m.id)) continue;
          const dx = m.x - k.x, dz = m.z - k.z;
          const d = Math.hypot(dx, dz);
          if (d <= range + m.radius) {
            const ang = Math.atan2(dx, dz);
            if (isSpin || Math.abs(angleDiff(k.facing, ang)) <= halfArc) {
              k.slashHitIds.add(m.id);
              applyMobHit(k, m, dx / Math.max(0.01, d), dz / Math.max(0.01, d), dmg, isSpin ? 12.5 : 8.2);
            }
          }
        }
      }

      // Integrate position
      k.x += k.vx * dt;
      k.z += k.vz * dt;

      // Soft knight-to-knight separation
      for (const other of state.knights) {
        if (other.id <= k.id || other.status !== 'alive') continue;
        const dx = other.x - k.x, dz = other.z - k.z;
        const d = Math.hypot(dx, dz);
        const minD = k.radius + other.radius;
        if (d > 0.001 && d < minD) {
          const push = (minD - d) * 0.5;
          const nx = dx / d, nz = dz / d;
          k.x -= nx * push; k.z -= nz * push;
          other.x += nx * push; other.z += nz * push;
        }
      }

      // Arena boundary check (Phase 1 Rune Fence BOUNCE vs Phase 2 RING OUT!)
      const distR = Math.hypot(k.x, k.z);
      if (state.fenceIntact) {
        const limit = CFG.ARENA_RADIUS - k.radius - 0.15;
        if (distR > limit) {
          const nx = k.x / distR, nz = k.z / distR;
          k.x = nx * limit; k.z = nz * limit;
          const outDot = k.vx * nx + k.vz * nz;
          if (outDot > 0) {
            k.vx -= nx * outDot * 1.65;
            k.vz -= nz * outDot * 1.65;
            spawnShockwave(nx * (CFG.ARENA_RADIUS - 0.2), 1.0, nz * (CFG.ARENA_RADIUS - 0.2), 0x62f2ff, 1.8, 0.26);
            spawnParticles(k.x, 1.0, k.z, 0x70f3ff, 5, 4.5, 0.18, 6);
            if (k.isPlayer) playSfx('bounce', 0.45);
          }
        }
      } else if (distR > CFG.ARENA_RADIUS + 0.35) {
        triggerFallOut(k);
      }

      // Tier 4 / Buff ambient sparkles
      if ((k.tier >= 4 || k.buffType) && Math.random() < 0.28) {
        const col = k.buffType === 'sword' ? 0xff704d : (k.buffType === 'boots' ? 0x5ce87a : 0xffe46b);
        spawnParticles(k.x + randRange(-0.5, 0.5), randRange(0.4, 1.6), k.z + randRange(-0.5, 0.5), col, 1, 1.5, 0.14, -2);
      }
    }

    // Center Magic Circle state smoothing
    state.centerCircleActive = anyRespawning;
    state.centerCircleScale = lerp(state.centerCircleScale, anyRespawning ? 1 : 0, clamp(dt * 6, 0, 1));
    state.centerBeamAlpha = lerp(state.centerBeamAlpha, anyRespawning ? 0.92 : 0, clamp(dt * 5, 0, 1));

    // Update Mobs (Slimes & Goblins)
    for (let i = state.mobs.length - 1; i >= 0; i--) {
      const m = state.mobs[i];
      if (m.dead) { state.mobs.splice(i, 1); continue; }
      m.hopPhase += dt * (m.type === 'goblin' ? 8.5 : 5.5);
      m.stunTimer = Math.max(0, m.stunTimer - dt);
      m.hitFlash = Math.max(0, m.hitFlash - dt);
      m.aiTimer -= dt;

      if (m.stunTimer <= 0) {
        if (m.aiTimer <= 0) {
          m.aiTimer = randRange(0.7, 1.5);
          if (m.type === 'goblin') {
            // Goblins cheekily chase nearest knight!
            let tgt = null, bd = 7.5;
            for (const k of state.knights) {
              if (k.status !== 'alive') continue;
              const d = dist2D(m.x, m.z, k.x, k.z);
              if (d < bd) { bd = d; tgt = k; }
            }
            if (tgt) {
              const a = Math.atan2(tgt.x - m.x, tgt.z - m.z);
              m.moveX = Math.sin(a) * 2.5;
              m.moveZ = Math.cos(a) * 2.5;
            } else {
              const a = randRange(0, Math.PI * 2);
              m.moveX = Math.cos(a) * 1.6; m.moveZ = Math.sin(a) * 1.6;
            }
          } else {
            const a = randRange(0, Math.PI * 2);
            m.moveX = Math.cos(a) * 1.5; m.moveZ = Math.sin(a) * 1.5;
          }
        }
        m.vx = lerp(m.vx, m.moveX, clamp(6 * dt, 0, 1));
        m.vz = lerp(m.vz, m.moveZ, clamp(6 * dt, 0, 1));
        if (Math.hypot(m.vx, m.vz) > 0.2) m.facing = Math.atan2(m.vx, m.vz);
      } else {
        m.vx *= Math.exp(-4.5 * dt);
        m.vz *= Math.exp(-4.5 * dt);
      }

      m.x += m.vx * dt;
      m.z += m.vz * dt;
      const md = Math.hypot(m.x, m.z);
      if (state.fenceIntact) {
        const lim = CFG.ARENA_RADIUS - m.radius - 0.5;
        if (md > lim) {
          m.x = (m.x / md) * lim;
          m.z = (m.z / md) * lim;
          m.vx *= -0.7; m.vz *= -0.7;
          m.moveX *= -1; m.moveZ *= -1;
        }
      } else if (md > CFG.ARENA_RADIUS + 0.5) {
        // Mob falls off island!
        entityGroup.remove(m.mesh.root);
        entityGroup.remove(m.mesh.shadow);
        state.mobs.splice(i, 1);
        continue;
      }

      // Cute bounce animation
      const hopY = Math.max(0, Math.sin(m.hopPhase)) * (m.type === 'slime' ? 0.34 : 0.2);
      const squash = 1 - Math.sin(m.hopPhase) * 0.12;
      m.mesh.root.position.set(m.x, hopY, m.z);
      m.mesh.root.rotation.y = m.facing;
      m.mesh.body.scale.set(1 / squash, squash, 1 / squash);
      m.mesh.shadow.position.set(m.x, 0.03, m.z);
      m.mesh.matBody.color.setHex(m.hitFlash > 0 ? 0xffffff : m.mesh.baseColor);
    }

    // Update XP Orbs (magnetized!)
    for (let i = state.orbs.length - 1; i >= 0; i--) {
      const o = state.orbs[i];
      o.life -= dt;
      if (o.life <= 0) { fxGroup.remove(o.mesh); state.orbs.splice(i, 1); continue; }
      o.vy -= 14 * dt;
      o.x += o.vx * dt; o.z += o.vz * dt; o.y += o.vy * dt;
      o.vx *= Math.exp(-3.5 * dt); o.vz *= Math.exp(-3.5 * dt);
      if (o.y < 0.42) { o.y = 0.42; o.vy = Math.abs(o.vy) * 0.32; }

      // Keep orbs inside intact fence
      const od = Math.hypot(o.x, o.z);
      if (state.fenceIntact && od > CFG.ARENA_RADIUS - 0.8) {
        o.x = (o.x / od) * (CFG.ARENA_RADIUS - 0.8);
        o.z = (o.z / od) * (CFG.ARENA_RADIUS - 0.8);
      }

      // Magnetize toward nearest alive knight
      let nearest = null, bd = 3.2;
      for (const k of state.knights) {
        if (k.status !== 'alive') continue;
        const d = dist2D(o.x, o.z, k.x, k.z);
        if (d < bd) { bd = d; nearest = k; }
      }
      if (nearest) {
        o.x = lerp(o.x, nearest.x, clamp(10 * dt, 0, 1));
        o.z = lerp(o.z, nearest.z, clamp(10 * dt, 0, 1));
        if (bd < 1.05) {
          grantExp(nearest, o.value);
          if (nearest.isPlayer) playSfx('exp', 0.35);
          fxGroup.remove(o.mesh);
          state.orbs.splice(i, 1);
          continue;
        }
      }
      o.mesh.position.set(o.x, o.y + Math.sin(state.elapsed * 6 + i) * 0.08, o.z);
      o.mesh.rotation.y += dt * 4.5;
    }

    // Update Powerup Crystals
    for (let i = state.powerups.length - 1; i >= 0; i--) {
      const p = state.powerups[i];
      p.life -= dt;
      p.phase += dt * 3.5;
      p.mesh.position.y = 0.95 + Math.sin(p.phase) * 0.24;
      p.mesh.rotation.y += dt * 2.4;
      if (p.life <= 0) { fxGroup.remove(p.mesh); state.powerups.splice(i, 1); continue; }
      for (const k of state.knights) {
        if (k.status !== 'alive') continue;
        if (dist2D(p.x, p.z, k.x, k.z) < k.radius + 0.85) {
          if (p.type === 'star') {
            k.invTimer = Math.max(k.invTimer, 4.5);
          } else {
            k.buffType = p.type;
            k.buffTimer = 7.5;
          }
          grantExp(k, 16);
          spawnShockwave(p.x, 0.3, p.z, 0xffdf4d, 3.0, 0.45);
          spawnParticles(p.x, 1.0, p.z, 0xffffff, 12, 6.5, 0.24, 6);
          if (k.isPlayer) {
            showEventBanner('assets/ui/banner_powerup.png', 1.1, 'banner');
            playSfx('powerup', 0.72);
          }
          fxGroup.remove(p.mesh);
          state.powerups.splice(i, 1);
          break;
        }
      }
    }

    // Update Shattered Fence Shards
    for (let i = state.shards.length - 1; i >= 0; i--) {
      const s = state.shards[i];
      s.life -= dt;
      s.vy -= 18 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;
      if (s.life <= 0.4) s.mesh.scale.setScalar(Math.max(0.01, s.life / 0.4));
      if (s.life <= 0) { fxGroup.remove(s.mesh); state.shards.splice(i, 1); }
    }

    // Update Particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.rotSpeed * dt;
      p.mesh.rotation.y += p.rotSpeed * dt;
      const sc = clamp(p.life / p.maxLife, 0.01, 1);
      p.mesh.scale.setScalar(sc);
      if (p.life <= 0) { fxGroup.remove(p.mesh); state.particles.splice(i, 1); }
    }

    // Update Slash Arcs
    for (let i = state.slashArcs.length - 1; i >= 0; i--) {
      const s = state.slashArcs[i];
      s.age += dt;
      const t = s.age / s.dur;
      s.mesh.material.opacity = Math.max(0, 1 - t);
      s.mesh.scale.setScalar(1 + t * 0.22);
      if (s.isSpin) s.mesh.rotation.z += dt * 16;
      if (s.age >= s.dur) { fxGroup.remove(s.mesh); state.slashArcs.splice(i, 1); }
    }

    // Update Shockwaves
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      const w = state.shockwaves[i];
      w.age += dt;
      const t = w.age / w.dur;
      w.mesh.scale.setScalar(0.5 + t * w.maxRadius * 1.45);
      w.mesh.material.opacity = Math.max(0, 1 - t);
      if (w.age >= w.dur) { fxGroup.remove(w.mesh); state.shockwaves.splice(i, 1); }
    }

    updateKnightAnimations(dt);
    dom.respawnBadgeWrap.classList.toggle('is-hidden', !state.knights[0] || state.knights[0].status !== 'respawning');
  }

  function updateKnightAnimations(dt) {
    for (const k of state.knights) {
      const m = k.mesh;
      const spd = Math.hypot(k.vx, k.vz);
      m.root.position.set(k.x, k.y, k.z);
      m.root.rotation.y = k.facing;

      // Shadow stays pinned on island floor (fades if falling off or way up high!)
      const onIsland = Math.hypot(k.x, k.z) < CFG.ARENA_RADIUS + 0.1;
      m.shadow.visible = onIsland && k.status !== 'falling';
      m.shadow.position.set(k.x, 0.035, k.z);
      const sFade = clamp(1 - k.y / 18, 0.25, 1);
      m.shadow.scale.setScalar(sFade * (1 + (k.level - 1) * 0.05));

      // Walk & bob
      if (k.status === 'alive') {
        if (spd > 0.45) {
          k.walkPhase += dt * (8 + spd * 1.15);
          m.legL.rotation.x = Math.sin(k.walkPhase) * 0.72;
          m.legR.rotation.x = -Math.sin(k.walkPhase) * 0.72;
          m.bodyPivot.position.y = Math.abs(Math.sin(k.walkPhase)) * 0.14;
          m.bodyPivot.rotation.x = k.tackleTimer > 0 ? 0.36 : 0.08;
        } else {
          m.legL.rotation.x = lerp(m.legL.rotation.x, 0, clamp(12 * dt, 0, 1));
          m.legR.rotation.x = lerp(m.legR.rotation.x, 0, clamp(12 * dt, 0, 1));
          m.bodyPivot.position.y = Math.sin(state.elapsed * 3.2 + k.id) * 0.04;
          m.bodyPivot.rotation.x = lerp(m.bodyPivot.rotation.x, 0, clamp(10 * dt, 0, 1));
        }

        // Dynamic flapping royal cape!
        const flap = Math.sin(state.elapsed * (6 + spd * 1.6) + k.id) * (0.14 + spd * 0.025);
        m.capePivot.rotation.x = 0.22 + clamp(spd * 0.075, 0, 0.78) + flap;
        m.capeBotPivot.rotation.x = 0.16 + flap * 1.25;

        // Sword swing & shield thrust pose
        if (k.slashTimer > 0) {
          const swingP = 1 - k.slashTimer / (k.comboStep === 3 ? 0.30 : CFG.SLASH_DUR);
          const swingAng = k.comboStep === 2 ? lerp(-1.35, 1.55, swingP) : lerp(1.55, -1.45, swingP);
          m.swordPivot.rotation.y = swingAng;
          m.swordPivot.rotation.x = 0.15;
          m.swordPivot.position.z = 0.34;
        } else {
          m.swordPivot.rotation.y = lerp(m.swordPivot.rotation.y, 0.12, clamp(12 * dt, 0, 1));
          m.swordPivot.rotation.x = lerp(m.swordPivot.rotation.x, -0.3, clamp(12 * dt, 0, 1));
          m.swordPivot.position.z = lerp(m.swordPivot.position.z, 0.12, clamp(12 * dt, 0, 1));
        }

        if (k.tackleTimer > 0) {
          m.shieldPivot.position.set(-0.22, 0.78, 0.56);
          m.shieldPivot.rotation.y = 1.4;
        } else {
          m.shieldPivot.position.x = lerp(m.shieldPivot.position.x, -0.5, clamp(12 * dt, 0, 1));
          m.shieldPivot.position.z = lerp(m.shieldPivot.position.z, 0.18, clamp(12 * dt, 0, 1));
          m.shieldPivot.rotation.y = lerp(m.shieldPivot.rotation.y, 0, clamp(12 * dt, 0, 1));
        }
      }

      // Evolution aura rings & light wings flutter
      if (m.auraRing1.visible) m.auraRing1.rotation.z += dt * 2.2;
      if (m.auraRing2.visible) {
        m.auraRing2.rotation.z -= dt * 3.1;
        m.auraRing2.position.y = 0.55 + Math.sin(state.elapsed * 4 + k.id) * 0.15;
      }
      if (m.wingsGroup.visible) {
        const wf = Math.sin(state.elapsed * 7 + k.id) * 0.18;
        m.wingsGroup.children[0].rotation.y = -0.25 - wf;
        m.wingsGroup.children[1].rotation.y = 0.25 + wf;
      }
      if (k.buffType) {
        m.buffAura.visible = true;
        m.buffAura.rotation.y += dt * 5.2;
        m.buffAura.rotation.x = Math.sin(state.elapsed * 4) * 0.5;
        m.buffAura.material.color.setHex(k.buffType === 'sword' ? 0xff5a4d : 0x5ce87a);
      } else {
        m.buffAura.visible = false;
      }

      // Invincible Barrier Sphere pulse
      if (k.invTimer > 0 && k.status !== 'falling') {
        m.invShield.visible = true;
        m.invShield.rotation.y += dt * 1.9;
        const blink = k.invTimer < 0.85 ? (Math.sin(state.elapsed * 28) > 0 ? 0.65 : 0.16) : 0.54;
        m.invShield.material.opacity = blink;
      } else {
        m.invShield.visible = false;
      }

      // Hit flash
      const isFlash = k.hitFlash > 0;
      for (const mat of m.flashMaterials) {
        mat.emissive.setHex(isFlash ? 0xffffff : 0x000000);
        mat.emissiveIntensity = isFlash ? 0.85 : 0;
      }

      // Unmistakable player marker bob (floats above parachute canopy during respawn!)
      if (m.markerSprite) {
        const baseH = k.status === 'respawning' ? 5.15 : 3.05;
        m.markerSprite.position.y = baseH + Math.sin(state.elapsed * 5.5) * 0.22;
      }
      if (m.playerRing) {
        m.playerRing.rotation.z = 0;
      }
    }
  }

  /* =====================================================================
   *  4. 描画 (THREE.JS RENDER & CAMERA)
   * ===================================================================== */

  function resizeRenderer() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function renderFrame(dt) {
    // Animate fence shimmer during Phase 1
    if (state.fenceIntact) {
      const warn = state.phase === 1 && state.phaseTimer <= 5.5;
      for (const part of fenceParts) {
        if (part.type === 'panel') {
          const pulse = 0.72 + Math.sin(state.elapsed * (warn ? 18 : 3.2) + part.angle * 2) * 0.16;
          part.mesh.material.opacity = pulse;
          part.mesh.material.color.setHex(warn && Math.sin(state.elapsed * 18) > 0 ? 0xff9b66 : 0xffffff);
        } else {
          part.gem.rotation.y += dt * 2.2;
          part.gem.position.y = 3.05 + Math.sin(state.elapsed * 3.5 + part.angle) * 0.1;
          part.gem.material.color.setHex(warn ? 0xffc64d : 0x70f3ff);
        }
      }
    }

    // Center Magic Circle & Sky Beam animation
    magicCircleMesh.material.opacity = state.centerCircleScale * 0.92;
    magicCircleMesh.scale.setScalar(0.35 + state.centerCircleScale * 0.85);
    magicCircleMesh.rotation.z += dt * 1.45;
    magicBeamMesh.material.opacity = state.centerBeamAlpha * (0.85 + Math.sin(state.elapsed * 9) * 0.15);

    // Phase 2 Edge Warning Glow
    const wantWarn = state.phase === 2 ? 0.52 + Math.sin(state.elapsed * 5.2) * 0.2 : 0;
    state.edgeWarningAlpha = lerp(state.edgeWarningAlpha, wantWarn, clamp(dt * 4, 0, 1));
    edgeWarnMesh.material.opacity = state.edgeWarningAlpha;
    edgeWarnMesh.rotation.z -= dt * 0.18;

    // Player subtle rim beacon
    const p0 = state.knights[0];
    if (p0) {
      playerBeacon.position.set(p0.x, p0.y + 2.4, p0.z + 0.5);
    }

    // Responsive Elevated Top-Down Camera Framing (portrait phone vs wide PC!)
    const isPortrait = camera.aspect < 0.85;
    const baseDist = isPortrait ? 36.2 / Math.max(0.45, camera.aspect * 1.06) : 26.0;
    const camDist = clamp(baseDist, 25.0, 46.5);
    const pitch = isPortrait ? 0.80 : 0.76; // Clear top-down diorama showing all pillars & sky!

    let targetX = 0, targetZ = 0, targetY = 0.6;
    if (state.mode === 'title') {
      const orbit = Math.sin(state.elapsed * 0.24) * 0.34;
      camera.position.set(
        Math.sin(orbit) * camDist * 0.96,
        Math.sin(pitch) * camDist * 0.92,
        Math.cos(orbit) * Math.cos(pitch) * camDist * 1.24
      );
      camTarget.set(0, 0.85, 0);
      camera.lookAt(camTarget);
    } else {
      if (p0 && p0.status !== 'falling') {
        targetX = lerp(0, p0.x, 0.28);
        targetZ = lerp(0, p0.z, 0.28);
        targetY = p0.status === 'respawning' ? lerp(0.8, 3.0, clamp(p0.y / 14, 0, 1)) : 0.6;
      }
      const zoomOut = state.phase === 2 ? 1.07 : 1.0;
      const sx = (Math.random() - 0.5) * state.shake * 1.2;
      const sy = (Math.random() - 0.5) * state.shake * 1.2;

      camTarget.x = lerp(camTarget.x, targetX, clamp(6 * dt, 0, 1));
      camTarget.y = lerp(camTarget.y, targetY, clamp(5 * dt, 0, 1));
      camTarget.z = lerp(camTarget.z, targetZ, clamp(6 * dt, 0, 1));

      camera.position.set(
        camTarget.x + sx,
        Math.sin(pitch) * camDist * zoomOut + sy,
        camTarget.z + Math.cos(pitch) * camDist * zoomOut * 1.22
      );
      camera.lookAt(camTarget);
    }

    // Screen FX flash
    if (state.flash > 0.01) {
      dom.flash.style.backgroundColor = state.flashColor;
      dom.flash.style.opacity = String(clamp(state.flash, 0, 0.9));
    } else {
      dom.flash.style.opacity = '0';
    }

    renderer.render(scene, camera);
  }

  /* =====================================================================
   *  5. 入力 (INPUT: FLOATING POINTER STICK / MULTI-TOUCH / KEYBOARD / BLUR)
   * ===================================================================== */

  function resetAllInputs() {
    input.stickActive = false;
    input.stickPointerId = null;
    input.stickX = 0;
    input.stickY = 0;
    input.attackHeld = false;
    input.attackPointerId = null;
    input.attackQueued = false;
    input.tacklePointerId = null;
    input.tackleQueued = false;
    input.keys.clear();
    input.activePointers.clear();

    dom.stickWrap.classList.add('is-hidden');
    dom.stickKnob.style.transform = 'translate(0px, 0px)';
    dom.btnAttack.classList.remove('is-pressed');
    dom.imgAttack.src = 'assets/ui/btn_attack.png';
    dom.btnTackle.classList.remove('is-pressed');
    dom.imgTackle.src = 'assets/ui/btn_tackle.png';
  }

  function releaseStick(pointerId) {
    if (!input.stickActive) return;
    if (pointerId !== undefined && input.stickPointerId !== pointerId) return;
    input.stickActive = false;
    input.stickPointerId = null;
    input.stickX = 0;
    input.stickY = 0;
    dom.stickWrap.classList.add('is-hidden');
    dom.stickKnob.style.transform = 'translate(0px, 0px)';
  }

  function updateStickPosition(clientX, clientY) {
    const dx = clientX - input.stickOriginX;
    const dy = clientY - input.stickOriginY;
    const dist = Math.hypot(dx, dy);
    const maxR = CFG.STICK_RADIUS;
    const clamped = Math.min(dist, maxR);
    const nx = dist > 0.001 ? dx / dist : 0;
    const ny = dist > 0.001 ? dy / dist : 0;
    const knobX = nx * clamped;
    const knobY = ny * clamped;
    dom.stickKnob.style.transform = `translate(${knobX.toFixed(1)}px, ${knobY.toFixed(1)}px)`;
    const mag = clamped / maxR;
    if (mag < CFG.STICK_DEAD) {
      input.stickX = 0;
      input.stickY = 0;
    } else {
      const scaled = (mag - CFG.STICK_DEAD) / (1 - CFG.STICK_DEAD);
      input.stickX = nx * scaled;
      input.stickY = ny * scaled;
    }
  }

  function bindInputs() {
    // Prevent pinch zoom, double-tap zoom, long-press context menu
    const prevent = (e) => { if (e.cancelable) e.preventDefault(); };
    document.addEventListener('gesturestart', prevent, { passive: false });
    document.addEventListener('gesturechange', prevent, { passive: false });
    document.addEventListener('gestureend', prevent, { passive: false });
    document.addEventListener('contextmenu', prevent);
    document.addEventListener('dblclick', prevent);
    document.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches.length > 1) prevent(e);
    }, { passive: false });
    document.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches.length > 1) prevent(e);
    }, { passive: false });

    // Floating Virtual Joystick Zone (pointerId + setPointerCapture!)
    dom.stickZone.addEventListener('pointerdown', (e) => {
      unlockAudio();
      if (state.mode !== 'playing') return;
      if (e.cancelable) e.preventDefault();
      input.activePointers.add(e.pointerId);
      if (input.stickActive) return; // keep first thumb driving stick
      input.stickActive = true;
      input.stickPointerId = e.pointerId;
      input.stickOriginX = e.clientX;
      input.stickOriginY = e.clientY;
      dom.stickWrap.style.left = `${e.clientX}px`;
      dom.stickWrap.style.top = `${e.clientY}px`;
      dom.stickWrap.classList.remove('is-hidden');
      updateStickPosition(e.clientX, e.clientY);
      try { dom.stickZone.setPointerCapture(e.pointerId); } catch {}
    });

    dom.stickZone.addEventListener('pointermove', (e) => {
      if (!input.stickActive || e.pointerId !== input.stickPointerId) return;
      if (e.cancelable) e.preventDefault();
      updateStickPosition(e.clientX, e.clientY);
    });

    const onStickEnd = (e) => {
      input.activePointers.delete(e.pointerId);
      releaseStick(e.pointerId);
      try {
        if (dom.stickZone.hasPointerCapture(e.pointerId)) dom.stickZone.releasePointerCapture(e.pointerId);
      } catch {}
    };
    dom.stickZone.addEventListener('pointerup', onStickEnd);
    dom.stickZone.addEventListener('pointercancel', onStickEnd);
    dom.stickZone.addEventListener('lostpointercapture', onStickEnd);

    // Attack Button (pointerId + setPointerCapture!)
    dom.btnAttack.addEventListener('pointerdown', (e) => {
      unlockAudio();
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (state.mode !== 'playing') return;
      input.attackPointerId = e.pointerId;
      input.attackHeld = true;
      input.attackQueued = true;
      dom.btnAttack.classList.add('is-pressed');
      dom.imgAttack.src = 'assets/ui/btn_attack_down.png';
      try { dom.btnAttack.setPointerCapture(e.pointerId); } catch {}
    });
    const onAttackEnd = (e) => {
      if (input.attackPointerId !== null && e.pointerId !== input.attackPointerId) return;
      input.attackHeld = false;
      input.attackPointerId = null;
      dom.btnAttack.classList.remove('is-pressed');
      dom.imgAttack.src = 'assets/ui/btn_attack.png';
      try {
        if (dom.btnAttack.hasPointerCapture(e.pointerId)) dom.btnAttack.releasePointerCapture(e.pointerId);
      } catch {}
    };
    dom.btnAttack.addEventListener('pointerup', onAttackEnd);
    dom.btnAttack.addEventListener('pointercancel', onAttackEnd);
    dom.btnAttack.addEventListener('lostpointercapture', onAttackEnd);

    // Tackle Button (pointerId + setPointerCapture!)
    dom.btnTackle.addEventListener('pointerdown', (e) => {
      unlockAudio();
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (state.mode !== 'playing') return;
      input.tacklePointerId = e.pointerId;
      input.tackleQueued = true;
      dom.btnTackle.classList.add('is-pressed');
      dom.imgTackle.src = 'assets/ui/btn_tackle_down.png';
      try { dom.btnTackle.setPointerCapture(e.pointerId); } catch {}
    });
    const onTackleEnd = (e) => {
      if (input.tacklePointerId !== null && e.pointerId !== input.tacklePointerId) return;
      input.tacklePointerId = null;
      dom.btnTackle.classList.remove('is-pressed');
      dom.imgTackle.src = 'assets/ui/btn_tackle.png';
      try {
        if (dom.btnTackle.hasPointerCapture(e.pointerId)) dom.btnTackle.releasePointerCapture(e.pointerId);
      } catch {}
    };
    dom.btnTackle.addEventListener('pointerup', onTackleEnd);
    dom.btnTackle.addEventListener('pointercancel', onTackleEnd);
    dom.btnTackle.addEventListener('lostpointercapture', onTackleEnd);

    // Window fallback safety so stick NEVER gets stuck on release anywhere!
    window.addEventListener('pointerup', (e) => {
      if (e.pointerId === input.stickPointerId) releaseStick(e.pointerId);
      if (e.pointerId === input.attackPointerId) onAttackEnd(e);
      if (e.pointerId === input.tacklePointerId) onTackleEnd(e);
    });
    window.addEventListener('pointercancel', (e) => {
      if (e.pointerId === input.stickPointerId) releaseStick(e.pointerId);
      if (e.pointerId === input.attackPointerId) onAttackEnd(e);
      if (e.pointerId === input.tacklePointerId) onTackleEnd(e);
    });

    // Keyboard Support (PC)
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      unlockAudio();
      input.keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyZ') {
        if (state.mode === 'playing') { input.attackQueued = true; input.attackHeld = true; }
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK' || e.code === 'KeyX') {
        if (state.mode === 'playing') input.tackleQueued = true;
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        if (state.mode === 'playing') pauseGame();
        else if (state.mode === 'paused') resumeGame();
      } else if (e.code === 'KeyM') {
        toggleMute();
      } else if (e.code === 'Enter') {
        if (state.mode === 'title' || state.mode === 'result') startMatch();
      }
    });
    window.addEventListener('keyup', (e) => {
      input.keys.delete(e.code);
      if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyZ') {
        input.attackHeld = false;
      }
    });

    // Mandatory Blur & Visibility Pause!
    window.addEventListener('blur', () => {
      resetAllInputs();
      if (state.mode === 'playing' || state.mode === 'countdown') {
        pauseGame();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        resetAllInputs();
        if (state.mode === 'playing' || state.mode === 'countdown') {
          pauseGame();
        }
      }
    });
    window.addEventListener('resize', resizeRenderer);
  }

  /* =====================================================================
   *  6. UI (100% IMAGE-BASED HUD & SCREEN FLOW)
   * ===================================================================== */

  const hudCache = { lv: '', ko: '', timer: '', urgent: false, buff: '', phase: 0, chips: ['', '', '', ''] };

  function preloadUiImages() {
    const pals = ['w', 'g', 'r', 'c'];
    const glyphs = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'colon', 'slash', 'plus', 'minus', 'bang', 'hash'];
    for (const p of pals) {
      for (const g of glyphs) {
        const im = new Image();
        im.src = `assets/ui/d_${p}_${g}.png`;
      }
    }
    const extras = [
      'banner_phase1.png', 'banner_phase2.png', 'banner_break.png', 'banner_lvup.png',
      'banner_powerup.png', 'banner_win.png', 'banner_finish.png', 'banner_paused.png',
      'cd_3.png', 'cd_2.png', 'cd_1.png', 'cd_go.png',
      'btn_attack_down.png', 'btn_tackle_down.png', 'btn_sound_off.png',
      'icon_sword_buff.png', 'icon_boots.png', 'icon_star.png', 'icon_parachute.png',
      'rank_1.png', 'rank_2.png', 'rank_3.png', 'rank_4.png',
    ];
    for (const f of extras) {
      const im = new Image();
      im.src = `assets/ui/${f}`;
    }
  }

  function renderDigitsInto(el, str, pal = 'w') {
    const s = String(str);
    while (el.children.length > s.length) el.removeChild(el.lastChild);
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      let key = ch;
      if (ch === ':') key = 'colon';
      else if (ch === '/') key = 'slash';
      else if (ch === '+') key = 'plus';
      else if (ch === '-') key = 'minus';
      else if (ch === '!') key = 'bang';
      else if (ch === '#') key = 'hash';
      const src = `assets/ui/d_${pal}_${key}.png`;
      let img = el.children[i];
      if (!img) {
        img = document.createElement('img');
        img.className = 'pix';
        img.alt = '';
        img.draggable = false;
        el.appendChild(img);
      }
      if (img.getAttribute('src') !== src) img.src = src;
    }
  }

  function showEventBanner(src, duration, kind = 'banner') {
    dom.eventBannerImg.src = src;
    dom.eventBannerImg.classList.remove('is-countdown', 'is-go');
    if (kind === 'countdown') dom.eventBannerImg.classList.add('is-countdown');
    if (kind === 'go') dom.eventBannerImg.classList.add('is-go');
    dom.eventBannerWrap.classList.remove('is-hidden');
    // Re-trigger pop animation
    void dom.eventBannerImg.offsetWidth;
    dom.eventBannerImg.style.animation = 'none';
    void dom.eventBannerImg.offsetWidth;
    dom.eventBannerImg.style.animation = '';
    state.bannerTimer = duration;
  }

  function updateHudPhaseVisuals() {
    if (hudCache.phase === state.phase) return;
    hudCache.phase = state.phase;
    dom.hudPhaseBadge.src = state.phase === 1 ? 'assets/ui/banner_phase1.png' : 'assets/ui/banner_phase2.png';
    dom.vignette.classList.toggle('is-phase2', state.phase === 2);
  }

  function syncHud() {
    if (state.mode !== 'playing' && state.mode !== 'countdown' && state.mode !== 'paused') return;
    const p = state.knights[0];
    if (!p) return;

    updateHudPhaseVisuals();

    const lvStr = String(p.level);
    if (hudCache.lv !== lvStr) {
      hudCache.lv = lvStr;
      renderDigitsInto(dom.hudLv, lvStr, p.level >= CFG.MAX_LEVEL ? 'g' : 'w');
    }
    dom.hudExpFill.style.width = `${(getExpProgress(p.exp, p.level) * 100).toFixed(1)}%`;

    const buffKey = p.status === 'respawning' ? 'parachute' : (p.buffType || (p.invTimer > 0 ? 'star' : ''));
    if (hudCache.buff !== buffKey) {
      hudCache.buff = buffKey;
      if (!buffKey) {
        dom.hudBuffIcon.classList.add('is-hidden');
      } else {
        dom.hudBuffIcon.classList.remove('is-hidden');
        dom.hudBuffIcon.src = buffKey === 'sword'
          ? 'assets/ui/icon_sword_buff.png'
          : (buffKey === 'boots' ? 'assets/ui/icon_boots.png' : (buffKey === 'parachute' ? 'assets/ui/icon_parachute.png' : 'assets/ui/icon_star.png'));
      }
    }

    const koStr = String(p.ko);
    if (hudCache.ko !== koStr) {
      hudCache.ko = koStr;
      renderDigitsInto(dom.hudKo, koStr, 'g');
    }

    const sec = Math.max(0, Math.ceil(state.phaseTimer));
    const tStr = sec < 10 ? `0${sec}` : String(sec);
    const urgent = sec <= 5 && state.mode === 'playing';
    const pal = urgent ? 'r' : (state.phase === 1 ? 'c' : 'g');
    const tKey = `${tStr}_${pal}`;
    if (hudCache.timer !== tKey) {
      hudCache.timer = tKey;
      renderDigitsInto(dom.hudTimer, tStr, pal);
    }
    if (hudCache.urgent !== urgent) {
      hudCache.urgent = urgent;
      dom.hudTimer.classList.toggle('is-urgent', urgent);
    }

    // Tackle cooldown overlay mask
    const cdFrac = clamp(p.tackleCd / CFG.TACKLE_CD, 0, 1);
    dom.tackleCdMask.style.height = cdFrac > 0.01 ? `${(cdFrac * 88).toFixed(1)}%` : '0%';

    // Mini 4-Knight Score Strip
    const maxKo = Math.max(1, ...state.knights.map((k) => k.ko));
    for (let i = 0; i < 4; i++) {
      const k = state.knights[i];
      const chip = dom.rankChips[i];
      if (!k || !chip) continue;
      const cs = `${k.ko}`;
      if (hudCache.chips[i] !== cs) {
        hudCache.chips[i] = cs;
        renderDigitsInto(chip.querySelector('.chip-ko'), cs, k.ko >= maxKo && k.ko > 0 ? 'g' : 'w');
      }
      chip.classList.toggle('is-leading', k.ko >= maxKo && k.ko > 0);
    }
  }

  function startMatch() {
    unlockAudio();
    playSfx('ui', 0.55);
    resetAllInputs();
    state.mode = 'countdown';
    state.phase = 1;
    state.phaseTimer = CFG.PHASE1_TIME;
    state.countdownTimer = CFG.COUNTDOWN_TIME;
    state.lastCountdownStep = -1;
    state.lastWarnSec = -1;
    state.hitstop = 0;
    state.shake = 0;
    state.flash = 0;
    state.mobSpawnTimer = 1.6;
    state.powerupTimer = 6.0;
    state.centerCircleActive = false;
    state.centerCircleScale = 0;
    state.centerBeamAlpha = 0;
    state.edgeWarningAlpha = 0;
    hudCache.lv = ''; hudCache.ko = ''; hudCache.timer = ''; hudCache.buff = ''; hudCache.phase = 0;
    hudCache.chips = ['', '', '', ''];

    setupWorldEntities(false);

    dom.titleScreen.classList.add('is-hidden');
    dom.pauseScreen.classList.add('is-hidden');
    dom.resultScreen.classList.add('is-hidden');
    dom.hudLayer.classList.remove('is-hidden');
    dom.stickZone.classList.remove('is-hidden');
    dom.vignette.classList.remove('is-phase2');
    dom.respawnBadgeWrap.classList.add('is-hidden');
    updateHudPhaseVisuals();
    syncHud();
  }

  function pauseGame() {
    if (state.mode !== 'playing' && state.mode !== 'countdown') return;
    resetAllInputs();
    state.prevMode = state.mode;
    state.mode = 'paused';
    dom.pauseScreen.classList.remove('is-hidden');
    dom.stickZone.classList.add('is-hidden');
    stopAllBgm();
  }

  function resumeGame() {
    if (state.mode !== 'paused') return;
    playSfx('ui', 0.5);
    state.mode = state.prevMode === 'countdown' ? 'countdown' : 'playing';
    dom.pauseScreen.classList.add('is-hidden');
    dom.stickZone.classList.remove('is-hidden');
    updateBgm();
  }

  function returnToTitle() {
    playSfx('ui', 0.5);
    resetAllInputs();
    stopAllBgm();
    state.mode = 'title';
    state.phase = 1;
    state.phaseTimer = CFG.PHASE1_TIME;
    state.titleShowcaseTimer = 0;
    dom.hudLayer.classList.add('is-hidden');
    dom.pauseScreen.classList.add('is-hidden');
    dom.resultScreen.classList.add('is-hidden');
    dom.stickZone.classList.add('is-hidden');
    dom.eventBannerWrap.classList.add('is-hidden');
    dom.respawnBadgeWrap.classList.add('is-hidden');
    dom.vignette.classList.remove('is-phase2');
    dom.titleScreen.classList.remove('is-hidden');
    setupWorldEntities(true);
  }

  function finishMatch() {
    resetAllInputs();
    stopAllBgm();
    state.mode = 'result';
    dom.stickZone.classList.add('is-hidden');
    dom.eventBannerWrap.classList.add('is-hidden');
    dom.respawnBadgeWrap.classList.add('is-hidden');

    // Rank by KO desc, then Level desc, then Deaths asc, then Player tie-break
    const ranked = [...state.knights].sort((a, b) =>
      (b.ko - a.ko) || (b.level - a.level) || (a.deaths - b.deaths) || (a.id - b.id)
    );
    const playerRank = ranked.findIndex((k) => k.isPlayer) + 1;
    const p = state.knights[0];
    if (p && p.ko > state.bestKo) {
      state.bestKo = p.ko;
      try { localStorage.setItem('sra3d_best_ko', String(state.bestKo)); } catch {}
    }

    dom.resultBanner.src = playerRank === 1 ? 'assets/ui/banner_win.png' : 'assets/ui/banner_finish.png';
    dom.resultRank.src = `assets/ui/rank_${playerRank}.png`;

    dom.resultTable.textContent = '';
    ranked.forEach((k, idx) => {
      const row = document.createElement('div');
      row.className = 'result-row' + (k.isPlayer ? ' is-player' : '');

      const left = document.createElement('div');
      left.className = 'result-row-left';
      const rkImg = document.createElement('img');
      rkImg.className = 'rank-mini pix';
      rkImg.src = `assets/ui/rank_${idx + 1}.png`;
      rkImg.alt = '';
      const port = document.createElement('img');
      port.className = 'port-mini pix';
      port.src = k.theme.portrait;
      port.alt = '';
      left.append(rkImg, port);

      const right = document.createElement('div');
      right.className = 'result-row-right';

      const koG = document.createElement('div');
      koG.className = 'stat-group';
      const koL = document.createElement('img');
      koL.className = 'stat-lbl pix';
      koL.src = 'assets/ui/lbl_ko.png';
      koL.alt = '';
      const koD = document.createElement('span');
      koD.className = 'digit-row';
      renderDigitsInto(koD, String(k.ko), idx === 0 ? 'g' : 'w');
      koG.append(koL, koD);

      const lvG = document.createElement('div');
      lvG.className = 'stat-group';
      const lvL = document.createElement('img');
      lvL.className = 'stat-lbl pix';
      lvL.src = 'assets/ui/lbl_lv.png';
      lvL.alt = '';
      const lvD = document.createElement('span');
      lvD.className = 'digit-row';
      renderDigitsInto(lvD, String(k.level), 'c');
      lvG.append(lvL, lvD);

      right.append(koG, lvG);
      row.append(left, right);
      dom.resultTable.appendChild(row);
    });

    dom.resultScreen.classList.remove('is-hidden');
    playSfx(playerRank === 1 ? 'victory' : 'finish', 0.78);
  }

  function toggleMute() {
    state.muted = !state.muted;
    try { localStorage.setItem('sra3d_muted', state.muted ? '1' : '0'); } catch {}
    dom.imgMute.src = state.muted ? 'assets/ui/btn_sound_off.png' : 'assets/ui/btn_sound_on.png';
    updateBgm();
  }

  function bindUiButtons() {
    dom.imgMute.src = state.muted ? 'assets/ui/btn_sound_off.png' : 'assets/ui/btn_sound_on.png';
    dom.btnPlay.addEventListener('click', startMatch);
    dom.btnPause.addEventListener('click', pauseGame);
    dom.btnMute.addEventListener('click', () => { unlockAudio(); toggleMute(); });
    dom.btnResume.addEventListener('click', resumeGame);
    dom.btnPauseRetry.addEventListener('click', startMatch);
    dom.btnPauseTitle.addEventListener('click', returnToTitle);
    dom.btnRetry.addEventListener('click', startMatch);
    dom.btnResultTitle.addEventListener('click', returnToTitle);
  }

  /* --- Main Loop --- */
  let lastTs = performance.now();
  function tick(ts) {
    const rawDt = (ts - lastTs) / 1000;
    lastTs = ts;
    const dt = clamp(rawDt, 0.001, 0.05);

    updateSimulation(dt);
    syncHud();
    renderFrame(dt);
    requestAnimationFrame(tick);
  }

  // Read-only state snapshot for automated verification
  Object.defineProperty(window, '__SKY_RUNE_STATE__', {
    enumerable: false,
    get() {
      const p = state.knights[0];
      return {
        mode: state.mode,
        phase: state.phase,
        phaseTimer: Number(state.phaseTimer.toFixed(2)),
        fenceIntact: state.fenceIntact,
        stickActive: input.stickActive,
        stickX: Number(input.stickX.toFixed(3)),
        stickY: Number(input.stickY.toFixed(3)),
        player: p ? {
          x: Number(p.x.toFixed(2)),
          y: Number(p.y.toFixed(2)),
          z: Number(p.z.toFixed(2)),
          vx: Number(p.vx.toFixed(2)),
          vz: Number(p.vz.toFixed(2)),
          level: p.level,
          tier: p.tier,
          ko: p.ko,
          status: p.status,
        } : null,
        mobs: state.mobs.length,
        shards: state.shards.length,
      };
    },
  });

  /* --- Bootstrap --- */
  preloadUiImages();
  initAudio();
  buildSkyEnvironment();
  resizeRenderer();
  bindInputs();
  bindUiButtons();
  setupWorldEntities(true);
  requestAnimationFrame(tick);
})();
