/* =============================================================================
   夜明けまでの魔法使い — 起動・入力・画面遷移・HUD
   logic.js（純粋）／art.js（絵）／engine.js（WebGL2）／render.js（描画）を束ねる。
   ========================================================================== */
(function () {
  'use strict';

  const CFG = GameLogic.CFG;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  const SKILL_INFO = {
    fire: { name: '火球', color: '#ffb257', icon: 'icon_fire' },
    ice: { name: '氷結', color: '#93e9ff', icon: 'icon_ice' },
    lightning: { name: '雷撃', color: '#ffe26a', icon: 'icon_lightning' },
    spirit: { name: '精霊', color: '#86f2e4', icon: 'icon_spirit' },
    homing: { name: 'ホーミング魔法', color: '#c9b8ff', icon: 'icon_homing' },
    rune: { name: '魔法陣', color: '#8ff6ff', icon: 'icon_rune' },
    barrier: { name: 'バリア', color: '#9fd2ff', icon: 'icon_barrier' },
    swift: { name: '俊足', color: '#b2f2c7', icon: 'icon_swift' },
    magnet: { name: '吸引', color: '#9bd7ff', icon: 'icon_magnet' },
    moon: { name: '月光', color: '#ffe6a6', icon: 'icon_moon' },
    star: { name: '星の祝福', color: '#fff1b0', icon: 'icon_star' },
  };

  const KEY_BEST = 'yoake_mahou_best_v1';
  const KEY_MUTE = 'yoake_mahou_mute_v1';
  const ORIENT = 'portrait';

  /* ------------------------------------------------------------ チート設定 */
  const CHEAT_SKILLS = ['fire', 'ice', 'lightning', 'spirit', 'homing', 'rune', 'barrier', 'swift', 'magnet'];
  const CHEAT_DEFAULT_SKILLS = { fire: 1, ice: 0, lightning: 0, spirit: 0, homing: 0, rune: 0, barrier: 0, swift: 0, magnet: 0 };
  const CHEAT_DEFAULTS = {
    god: false, maxHp: 6, hp: 6, level: 1,
    damageMul: 1, atkSpeedMul: 1, moveSpeedMul: 1, pickupMul: 1, xpMul: 1, timeScale: 1,
    time: 0, spawnMul: 1, enemySpeedMul: 1, freezeTime: false, lowFx: false,
  };
  function makeCheatCfg() {
    return Object.assign({}, CHEAT_DEFAULTS, { skills: Object.assign({}, CHEAT_DEFAULT_SKILLS) });
  }
  // スライダー → 設定キー → 表示要素 の対応
  const CHEAT_RANGES = [
    ['ch-maxhp', 'maxHp', 'out-maxhp'],
    ['ch-hp', 'hp', 'out-hp'],
    ['ch-level', 'level', 'out-level'],
    ['ch-damage', 'damageMul', 'out-damage'],
    ['ch-atkspeed', 'atkSpeedMul', 'out-atkspeed'],
    ['ch-movespeed', 'moveSpeedMul', 'out-movespeed'],
    ['ch-pickup', 'pickupMul', 'out-pickup'],
    ['ch-xp', 'xpMul', 'out-xp'],
    ['ch-timescale', 'timeScale', 'out-timescale'],
    ['ch-time', 'time', 'out-time'],
    ['ch-spawnmul', 'spawnMul', 'out-spawnmul'],
    ['ch-enemyspeed', 'enemySpeedMul', 'out-enemyspeed'],
  ];
  const CHEAT_OUT = {
    maxHp: 'out-maxhp', hp: 'out-hp', level: 'out-level',
    damageMul: 'out-damage', atkSpeedMul: 'out-atkspeed', moveSpeedMul: 'out-movespeed',
    pickupMul: 'out-pickup', xpMul: 'out-xp', timeScale: 'out-timescale',
    time: 'out-time', spawnMul: 'out-spawnmul', enemySpeedMul: 'out-enemyspeed',
  };
  let cheatCfg = makeCheatCfg();
  let cheatActive = false;
  let cheatOpen = false;
  let cheatMode = 'title'; // 'title' | 'live'
  let cheatTab = 'power';
  let cheatTapCount = 0, cheatTapLast = 0, cheatTapTimer = 0;

  let els = {};
  let art = null, scenery = null, eng = null, renderer = null, input = null;
  let state = null;
  let uiPhase = null;
  let lastTime = 0;
  let worldT = 0;
  let hintTimer = 0, bannerTimer = 0;
  let bestScore = 0, muted = false;
  let lowFx = false, forcedHq = false;
  let debugMode = false, forcedSeed = 0;
  let view = { cssW: 390, cssH: 844, dpr: 1, k: 2, worldW: 195, worldH: 422, cssPerWorld: 2 };
  const cam = { x: 0, y: 0 };
  const ui = {
    screen: null, heartsKey: '', maxHp: -1, heartEls: [],
    lv: -1, xpPct: -1, clock: '', clockLabel: '', clockBarPct: -1, clockDawn: null,
    bossShown: false, bossPct: -1, bossState: '', cardsKey: '', cheatFab: null,
  };
  const perf = { acc: 0, frames: 0, slowWindows: 0, rawLast: 0 };

  /* ------------------------------------------------------------ 保存 */
  function loadBest() {
    try {
      const v = parseInt(localStorage.getItem(KEY_BEST) || '0', 10);
      return Number.isFinite(v) && v > 0 ? v : 0;
    } catch (err) { return 0; }
  }
  function saveBest(v) {
    try { localStorage.setItem(KEY_BEST, String(v)); } catch (err) { /* 保存不可でも遊べる */ }
  }
  function loadMuted() {
    try { return localStorage.getItem(KEY_MUTE) === '1'; } catch (err) { return false; }
  }
  function saveMuted(m) {
    try { localStorage.setItem(KEY_MUTE, m ? '1' : '0'); } catch (err) { /* noop */ }
  }

  /* ------------------------------------------------------------ 小道具 */
  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + String(s).padStart(2, '0');
  }
  function formatNum(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function setClass(node, name, on) {
    if (node) node.classList.toggle(name, !!on);
  }

  /* ------------------------------------------------------------ ビュー */
  function computeView() {
    const cssW = Math.max(1, Math.round(window.innerWidth));
    const cssH = Math.max(1, Math.round(window.innerHeight));
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const portrait = cssH >= cssW;
    let k;
    if (portrait) {
      // 縦画面：高さ 480 段を基準に、整数倍率で少し広めに見せる
      k = Math.max(2, Math.round((cssH * dpr) / 480));
      const maxW = 430;
      if ((cssW * dpr) / k > maxW) k = Math.max(k, Math.ceil((cssW * dpr) / maxW));
    } else {
      // 横画面・PC：高さ 380 段を基準に視界を広く取る（16:9 の PC でも縦に窮屈にならない）
      k = Math.max(1, Math.round((cssH * dpr) / 380));
    }
    k = Math.max(1, Math.min(9, k));
    const worldW = Math.max(150, Math.round((cssW * dpr) / k));
    const worldH = Math.max(150, Math.round((cssH * dpr) / k));
    return { cssW, cssH, dpr, k, worldW, worldH, cssPerWorld: cssW / worldW };
  }
  function applyView() {
    view = computeView();
    if (eng) eng.resize(view.worldW, view.worldH);
    if (state) {
      const sr = clamp(Math.hypot(view.worldW / 2, view.worldH / 2) + 26, 195, 560);
      state.spawnR = sr;
      state.viewR = sr;
      state.viewW = view.worldW;
      state.viewH = view.worldH;
    }
    if (state) snapCam();
  }
  function snapCam() {
    if (!state) return;
    const t = camTarget();
    cam.x = t.x; cam.y = t.y;
  }
  function camTarget() {
    const maxX = Math.max(0, CFG.W - view.worldW);
    const maxY = Math.max(0, CFG.H - view.worldH);
    if (state.phase === 'title') {
      const cx = 524 + Math.sin(worldT * 0.06) * 16;
      const cy = state.player.y - view.worldH * 0.36 + Math.cos(worldT * 0.08) * 6;
      return { x: clamp(cx - view.worldW / 2, 0, maxX), y: clamp(cy, 0, maxY) };
    }
    const p = state.player;
    return {
      x: clamp(p.x + p.vx * 0.1 - view.worldW / 2, 0, maxX),
      y: clamp(p.y + p.vy * 0.06 - view.worldH / 2 - 2, 0, maxY),
    };
  }
  function updateCam(dt) {
    if (dt <= 0) return;
    const t = camTarget();
    const rate = state.phase === 'title' ? 2.2 : state.phase === 'playing' ? 7.5 : 3;
    const k = 1 - Math.exp(-rate * dt);
    cam.x += (t.x - cam.x) * k;
    cam.y += (t.y - cam.y) * k;
  }

  /* ------------------------------------------------------------ 入力 */
  function createInput(canvasEl) {
    const keys = new Set();
    let ptr = null;

    function backing(clientX, clientY) {
      const r = canvasEl.getBoundingClientRect();
      const rx = canvasEl.width / Math.max(1, r.width);
      const ry = canvasEl.height / Math.max(1, r.height);
      return { x: (clientX - r.left) * rx, y: (clientY - r.top) * ry, scale: rx };
    }
    function onDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (ptr) return;
      const p = backing(e.clientX, e.clientY);
      const maxCss = clamp(Math.min(window.innerWidth, window.innerHeight) * 0.12, 36, 52);
      ptr = {
        id: e.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y,
        maxB: maxCss * p.scale, dz: 6 * p.scale,
      };
      try { canvasEl.setPointerCapture(e.pointerId); } catch (err) { /* 合成入力では失敗し得る */ }
      e.preventDefault();
    }
    function onMove(e) {
      if (!ptr || e.pointerId !== ptr.id) return;
      const p = backing(e.clientX, e.clientY);
      ptr.x = p.x; ptr.y = p.y;
      e.preventDefault();
    }
    function onUp(e) {
      if (!ptr || e.pointerId !== ptr.id) return;
      ptr = null;
      e.preventDefault();
    }
    function onKeyDown(e) {
      if (cheatOpen) return;
      if (e.target && e.target.closest && e.target.closest('input, select, textarea')) return;
      if (e.code === 'Space' && e.target && e.target.closest && e.target.closest('button')) return;
      keys.add(e.code);
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
      }
    }
    function onKeyUp(e) { keys.delete(e.code); }
    function clear() { ptr = null; keys.clear(); }

    canvasEl.addEventListener('pointerdown', onDown);
    canvasEl.addEventListener('pointermove', onMove);
    canvasEl.addEventListener('pointerup', onUp);
    canvasEl.addEventListener('pointercancel', onUp);
    canvasEl.addEventListener('lostpointercapture', (e) => { if (ptr && e.pointerId === ptr.id) ptr = null; });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clear);

    function poll() {
      let mx = 0, my = 0, joy = null;
      if (ptr) {
        const dx = ptr.x - ptr.ox, dy = ptr.y - ptr.oy;
        const len = Math.hypot(dx, dy);
        const cl = Math.min(len, ptr.maxB);
        let kx = 0, ky = 0;
        if (len > 0.0001) { kx = dx * (cl / len); ky = dy * (cl / len); }
        if (len > ptr.dz) {
          const mag = Math.min(1, (len - ptr.dz) / Math.max(1, ptr.maxB - ptr.dz));
          mx = (dx / len) * mag;
          my = (dy / len) * mag;
        }
        joy = { active: true, ox: ptr.ox, oy: ptr.oy, kx, ky, maxB: ptr.maxB };
      } else {
        let x = 0, y = 0;
        if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
        if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
        if (keys.has('ArrowUp') || keys.has('KeyW')) y -= 1;
        if (keys.has('ArrowDown') || keys.has('KeyS')) y += 1;
        if (x || y) { const l = Math.hypot(x, y); mx = x / l; my = y / l; }
      }
      return { move: { x: mx, y: my }, joy };
    }
    return { poll, clear };
  }

  /* ------------------------------------------------------------ 画面 */
  function setScreen(name) {
    if (ui.screen === name) return;
    ui.screen = name;
    const map = {
      title: els['screen-title'], pause: els['screen-pause'],
      result: els['screen-result'], levelup: els['screen-levelup'],
    };
    for (const k of Object.keys(map)) setClass(map[k], 'hidden', k !== name);
    document.body.classList.toggle('modal', !!name);
    if (name) document.body.dataset.screen = name;
    else delete document.body.dataset.screen;
  }

  function updateSoundBtn() {
    if (!els['btn-sound']) return;
    els['btn-sound'].textContent = '音：' + (muted ? 'OFF' : 'ON');
    els['btn-sound'].setAttribute('aria-pressed', muted ? 'true' : 'false');
  }

  function showBanner(text, kind) {
    if (!els.banner) return;
    window.clearTimeout(bannerTimer);
    els['banner-text'].textContent = text;
    els.banner.className = 'banner' + (kind ? ' ' + kind : '');
    const span = els['banner-text'];
    span.style.animation = 'none';
    void span.offsetWidth;
    span.style.animation = '';
    bannerTimer = window.setTimeout(() => { els.banner.classList.add('hidden'); }, 2600);
  }
  function hideBanner() {
    window.clearTimeout(bannerTimer);
    if (els.banner) els.banner.classList.add('hidden');
  }
  function showHint() {
    window.clearTimeout(hintTimer);
    if (debugMode) return;
    els.hint.classList.add('show');
    hintTimer = window.setTimeout(() => els.hint.classList.remove('show'), 4200);
  }

  function updateTitleBest() {
    if (!els['title-best']) return;
    els['title-best'].hidden = bestScore <= 0;
    els['title-best-score'].textContent = formatNum(bestScore);
  }

  function sceneForAudio() {
    if (!state) return 'title';
    if (state.phase === 'title') return 'title';
    if (state.phase === 'result') return 'result';
    if (state.flags.dawn) return 'dawn';
    if (state.flags.bossSpawned && !state.flags.bossDefeated) return 'boss';
    return 'playing';
  }

  function onPhaseChange(prev, next) {
    if (input) input.clear();
    if (next === 'title') {
      setScreen('title');
      updateTitleBest();
      hideBanner();
    } else if (next === 'playing') {
      setScreen('');
      Snd.setScene(sceneForAudio());
    } else if (next === 'pause') {
      setScreen('pause');
      Snd.sfx('pause');
    } else if (next === 'levelup') {
      setScreen('levelup');
      buildLevelUp();
    } else if (next === 'result') {
      enterResult();
    }
  }

  function syncUI(force) {
    if (!state) return;
    if (uiPhase !== state.phase) {
      const prev = uiPhase;
      uiPhase = state.phase;
      onPhaseChange(prev, state.phase);
    }
    updateHud(force);
    updateBossBar();
    if (state.phase === 'levelup') buildLevelUp();
    Snd.setScene(sceneForAudio());
    syncCheatFab();
  }

  function updateHud(force) {
    const p = state.player;
    // ハート
    const heartsKey = p.maxHp + '|' + p.hp;
    if (force || ui.heartsKey !== heartsKey) {
      ui.heartsKey = heartsKey;
      if (ui.maxHp !== p.maxHp) {
        ui.maxHp = p.maxHp;
        const wrap = els['hud-hearts'];
        wrap.textContent = '';
        ui.heartEls = [];
        for (let i = 0; i < p.maxHp; i++) {
          const sp = document.createElement('span');
          sp.className = 'heart';
          wrap.appendChild(sp);
          ui.heartEls.push(sp);
        }
      }
      for (let i = 0; i < ui.heartEls.length; i++) setClass(ui.heartEls[i], 'lost', i >= p.hp);
      els['hud-hearts'].setAttribute('aria-label', '体力 ' + p.hp + ' / ' + p.maxHp);
    }
    // レベル・経験値
    if (ui.lv !== p.level) {
      ui.lv = p.level;
      els['hud-level'].textContent = String(p.level);
    }
    const pct = Math.round(clamp(p.xp / Math.max(1, p.xpNeed), 0, 1) * 100);
    if (force || ui.xpPct !== pct) {
      ui.xpPct = pct;
      els['hud-xp'].style.width = pct + '%';
    }
    // 残り時間
    let label, clockText, barPct, isDawn;
    if ((state.phase === 'result' && state.result === 'clear') || state.flags.clearing) {
      label = '夜明け'; clockText = '夜明け'; barPct = 100; isDawn = true;
    } else if (state.flags.dawn && state.time >= CFG.DAWN_T) {
      label = '夜明け'; clockText = '+' + formatTime(state.time - CFG.DAWN_T); barPct = 100; isDawn = true;
    } else {
      label = '夜明けまで';
      clockText = formatTime(Math.ceil(Math.max(0, CFG.DAWN_T - state.time)));
      barPct = clamp(state.time / CFG.DAWN_T, 0, 1) * 100;
      isDawn = state.flags.dawn || state.time >= CFG.DAWN_T - 12;
    }
    if (ui.clockLabel !== label) { ui.clockLabel = label; els['hud-clock-label'].textContent = label; }
    if (ui.clock !== clockText) { ui.clock = clockText; els['hud-clock'].textContent = clockText; }
    const bp = Math.round(barPct);
    if (force || ui.clockBarPct !== bp) {
      ui.clockBarPct = bp;
      els['hud-clockbar'].style.width = bp + '%';
    }
    if (force || ui.clockDawn !== isDawn) {
      ui.clockDawn = isDawn;
      els['hud-clock-box'].classList.toggle('dawn', isDawn);
      els['hud-orb'].classList.toggle('sun', isDawn);
      els['hud-orb'].classList.toggle('moon', !isDawn);
    }
  }

  function updateBossBar() {
    let boss = null;
    if (state.bossId && state.enemies) {
      for (const e of state.enemies) if (e.isBoss && !e.dead) { boss = e; break; }
    }
    const show = !!boss && state.phase !== 'title' && state.phase !== 'result';
    if (ui.bossShown !== show) {
      ui.bossShown = show;
      setClass(els['boss-bar'], 'hidden', !show);
    }
    if (!boss) return;
    const enr = !!state.flags.dawn;
    setClass(els['boss-bar'], 'enraged', enr);
    const pct = Math.round(clamp(boss.hp / Math.max(1, boss.maxHp), 0, 1) * 1000) / 10;
    if (ui.bossPct !== pct) {
      ui.bossPct = pct;
      els['boss-fill'].style.width = pct + '%';
    }
    const txt = enr ? '夜明けの光に灼かれる' : (boss.hp / boss.maxHp < 0.5 ? '深淵の怒り' : '');
    if (ui.bossState !== txt) {
      ui.bossState = txt;
      els['boss-state'].textContent = txt;
    }
  }

  function buildLevelUp() {
    if (!state || state.phase !== 'levelup') return;
    const key = state.player.level + '|' + state.pending.join(',');
    if (ui.cardsKey === key) return;
    ui.cardsKey = key;
    els['levelup-lv'].textContent = 'Lv.' + state.player.level;
    const wrap = els['levelup-cards'];
    wrap.textContent = '';
    state.pending.forEach((id, i) => {
      const info = upgradeInfo(id, state);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fate-card';
      btn.dataset.index = String(i);
      btn.style.setProperty('--fate', info.color);
      btn.setAttribute('aria-label', info.name + ' ' + info.lvText + '。' + info.desc + '。' + info.detail);

      const icon = document.createElement('span');
      icon.className = 'fate-icon';
      const cvs = document.createElement('canvas');
      const fr = renderer ? renderer.frameOf(info.iconFrame) : null;
      if (fr) {
        cvs.width = fr.w; cvs.height = fr.h;
        const cg = cvs.getContext('2d');
        cg.imageSmoothingEnabled = false;
        cg.drawImage(art.atlas, fr.x, fr.y, fr.w, fr.h, 0, 0, fr.w, fr.h);
      }
      icon.appendChild(cvs);

      const body = document.createElement('span');
      body.className = 'fate-body';
      const nm = document.createElement('span');
      nm.className = 'fate-name';
      const nameTxt = document.createElement('span');
      nameTxt.textContent = info.name;
      nm.appendChild(nameTxt);
      if (info.lvText) {
        const lv = document.createElement('span');
        lv.className = 'fate-lv';
        lv.textContent = info.lvText;
        nm.appendChild(lv);
      }
      if (info.pips) {
        const pw = document.createElement('span');
        pw.className = 'fate-pips';
        for (let k = 0; k < 5; k++) {
          const pip = document.createElement('i');
          pip.className = 'pip' + (k < info.pips ? ' on' : '');
          pw.appendChild(pip);
        }
        nm.appendChild(pw);
      }
      const desc = document.createElement('span');
      desc.className = 'fate-desc';
      desc.textContent = info.desc;
      const detail = document.createElement('span');
      detail.className = 'fate-detail';
      detail.textContent = info.detail;
      body.appendChild(nm);
      body.appendChild(desc);
      body.appendChild(detail);

      const keyEl = document.createElement('span');
      keyEl.className = 'fate-key';
      keyEl.textContent = String(i + 1);
      btn.appendChild(icon);
      btn.appendChild(body);
      btn.appendChild(keyEl);
      wrap.appendChild(btn);
    });
    requestAnimationFrame(() => {
      if (!state || state.phase !== 'levelup') return;
      const first = wrap.querySelector('.fate-card');
      if (first) { try { first.focus({ preventScroll: true }); } catch (err) { first.focus(); } }
    });
  }

  function upgradeInfo(id, s) {
    const lvl = id in s.skills ? s.skills[id] : 0;
    const n = Math.min(CFG.SKILL_CAP, lvl + 1);
    const p = s.player;
    const info = SKILL_INFO[id] || SKILL_INFO.star;
    const out = { name: info.name, color: info.color, iconFrame: info.icon, lvText: '', pips: 0, desc: '', detail: '' };
    if (id === 'fire') {
      out.desc = '火球の威力アップ';
      out.detail = '威力 ' + CFG.FIRE_DMG[lvl] + ' → ' + CFG.FIRE_DMG[n] + ((n === 3 || n === 5) ? '／連弾が増える' : '');
      out.lvText = 'Lv.' + lvl + ' → ' + n; out.pips = n;
    } else if (id === 'ice') {
      out.desc = '当てた敵の動きを鈍らせる';
      out.detail = '移動速度 −' + Math.round(CFG.SLOW_FACT[n] * 100) + '%／持続 ' + CFG.SLOW_TIME[n].toFixed(1) + '秒';
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'lightning') {
      out.desc = '複数の敵へ雷が連鎖する';
      out.detail = '連鎖 ' + CFG.BOLT_HITS[n] + '体／威力 ' + CFG.BOLT_DMG[n] + '／' + CFG.BOLT_CD[n].toFixed(1) + '秒ごと';
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'spirit') {
      out.desc = '周囲を巡り、触れた敵を討つ';
      out.detail = '精霊 ' + CFG.SPIRIT_COUNT[n] + '体／威力 ' + CFG.SPIRIT_DMG[n];
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'homing') {
      out.desc = '曲線を描いて敵を貫通する虹の魔弾';
      out.detail = lvl
        ? '弾 ' + CFG.HOMING_COUNT[lvl] + '→' + CFG.HOMING_COUNT[n] + '本／飛距離 ' + CFG.HOMING_DIST[lvl] + '→' + CFG.HOMING_DIST[n] + '／減衰下限 ' + Math.round(CFG.HOMING_FALL[lvl] * 100) + '→' + Math.round(CFG.HOMING_FALL[n] * 100) + '%'
        : '弾 ' + CFG.HOMING_COUNT[n] + '本／飛距離 ' + CFG.HOMING_DIST[n] + '／減衰下限 ' + Math.round(CFG.HOMING_FALL[n] * 100) + '%';
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'rune') {
      out.desc = '足元に魔法陣を設置し、数秒後に範囲攻撃';
      out.detail = lvl
        ? '威力 ' + CFG.RUNE_DMG[lvl] + ' → ' + CFG.RUNE_DMG[n] + (CFG.RUNE_COUNT[n] > CFG.RUNE_COUNT[lvl] ? '／陣が' + CFG.RUNE_COUNT[n] + '個に増える' : '／爆発 ' + CFG.RUNE_FUSE[n].toFixed(1) + '秒後')
        : '威力 ' + CFG.RUNE_DMG[n] + '／爆発 ' + CFG.RUNE_FUSE[n].toFixed(1) + '秒後／陣 ' + CFG.RUNE_COUNT[n] + '個';
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'barrier') {
      out.desc = 'クールタイム制の防御結界を張る';
      out.detail = lvl
        ? '耐久 ' + CFG.BARRIER_HP[lvl] + ' → ' + CFG.BARRIER_HP[n] + '／CT ' + CFG.BARRIER_CD[n].toFixed(1) + '秒／' + CFG.BARRIER_DUR[n].toFixed(1) + '秒持続'
        : '耐久 ' + CFG.BARRIER_HP[n] + '／CT ' + CFG.BARRIER_CD[n].toFixed(1) + '秒／' + CFG.BARRIER_DUR[n].toFixed(1) + '秒持続';
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'swift') {
      out.desc = '移動速度アップ';
      out.detail = '移動速度 +' + Math.round((CFG.SWIFT_MULT[lvl] - 1) * 100) + '% → +' + Math.round((CFG.SWIFT_MULT[n] - 1) * 100) + '%／残像が強まる';
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'magnet') {
      out.desc = '結晶を引き寄せる範囲アップ';
      out.detail = '回収範囲 +' + Math.round((CFG.MAGNET_MULT[lvl] - 1) * 100) + '% → +' + Math.round((CFG.MAGNET_MULT[n] - 1) * 100) + '%';
      out.lvText = lvl ? 'Lv.' + lvl + ' → ' + n : 'Lv.' + n; out.pips = n;
    } else if (id === 'moon') {
      out.desc = 'HPを2回復し、最大HPを1上げる';
      out.detail = '最大HP ' + p.maxHp + ' → ' + Math.min(CFG.PLAYER.maxHpCap, p.maxHp + 1) + '／HP ' + p.hp + ' → ' + Math.min(p.maxHp + 1, p.hp + 2);
      out.lvText = '祈り';
    } else {
      if (p.hp >= p.maxHp) {
        out.desc = 'スコアを300加える';
        out.detail = 'HPは満タン／スコア +300';
      } else {
        out.desc = 'HPを1回復し、スコアを300加える';
        out.detail = 'HP ' + p.hp + ' → ' + Math.min(p.maxHp, p.hp + 1);
      }
      out.lvText = '';
    }
    return out;
  }

  function skillSummary(s) {
    const parts = [];
    for (const id of ['fire', 'ice', 'lightning', 'spirit', 'homing', 'rune', 'barrier', 'swift', 'magnet']) {
      const lv = s.skills[id];
      if (lv > 0) parts.push(SKILL_INFO[id].name + '\u00a0Lv.' + lv);
    }
    if (s.moonPicks > 0) parts.push('月光\u00a0×' + s.moonPicks);
    return parts.join(' ・ ');
  }


  /* ------------------------------------------------------------ チート */
  function fmtMul(v) {
    return '×' + (Math.round(Number(v) * 100) / 100);
  }
  function fmtCheatValue(key, v) {
    if (key === 'time') return formatTime(v);
    if (key === 'maxHp' || key === 'hp' || key === 'level' || key.startsWith('skill.')) return String(v);
    return fmtMul(v);
  }
  function setCheatStatus(text, warn) {
    const el = $('cheat-status');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('warn', !!warn);
  }
  function applyCheatConfigToState(s, c) {
    const baseCheats = { god: false, damageMul: 1, atkSpeedMul: 1, moveSpeedMul: 1, pickupMul: 1, xpMul: 1, timeScale: 1, spawnMul: 1, enemySpeedMul: 1, freezeTime: false };
    s.cheats = Object.assign({}, baseCheats, {
      god: !!c.god,
      damageMul: clamp(Number(c.damageMul) || 1, 0.05, 100),
      atkSpeedMul: clamp(Number(c.atkSpeedMul) || 1, 0.05, 20),
      moveSpeedMul: clamp(Number(c.moveSpeedMul) || 1, 0.05, 20),
      pickupMul: clamp(Number(c.pickupMul) || 1, 0.05, 50),
      xpMul: clamp(Number(c.xpMul) || 1, 1, 100),
      timeScale: clamp(Number(c.timeScale) || 1, 0.1, 4),
      spawnMul: c.spawnMul == null ? 1 : clamp(Number(c.spawnMul), 0, 20),
      enemySpeedMul: c.enemySpeedMul == null ? 1 : clamp(Number(c.enemySpeedMul), 0, 10),
      freezeTime: !!c.freezeTime,
    });
    if (!Number.isFinite(s.cheats.spawnMul)) s.cheats.spawnMul = 1;
    if (!Number.isFinite(s.cheats.enemySpeedMul)) s.cheats.enemySpeedMul = 1;
    s.player.maxHp = clamp(Math.round(Number(c.maxHp) || 6), 1, 8);
    s.player.hp = clamp(Math.round(Number(c.hp) || s.player.maxHp), 1, s.player.maxHp);
    s.player.level = clamp(Math.round(Number(c.level) || 1), 1, 30);
    s.player.xpNeed = GameLogic.xpNeed(s.player.level);
    s.player.xp = 0;
    for (const id of CHEAT_SKILLS) {
      const dv = CHEAT_DEFAULT_SKILLS[id];
      const v = c.skills && c.skills[id] != null ? c.skills[id] : dv;
      s.skills[id] = clamp(Math.round(Number(v) || 0), 0, 5);
    }
    s.time = clamp(Number(c.time) || 0, 0, 240);
    s.stats.playTime = s.time;
    lowFx = !!c.lowFx;
    document.body.dataset.quality = lowFx ? 'low' : 'high';
  }
  function writeCheatCfgFromState(s) {
    const c = s.cheats || {};
    const sk = s.skills || CHEAT_DEFAULT_SKILLS;
    cheatCfg = {
      god: !!c.god,
      maxHp: s.player.maxHp,
      hp: s.player.hp,
      level: s.player.level,
      damageMul: c.damageMul == null ? 1 : c.damageMul,
      atkSpeedMul: c.atkSpeedMul == null ? 1 : c.atkSpeedMul,
      moveSpeedMul: c.moveSpeedMul == null ? 1 : c.moveSpeedMul,
      pickupMul: c.pickupMul == null ? 1 : c.pickupMul,
      xpMul: c.xpMul == null ? 1 : c.xpMul,
      timeScale: c.timeScale == null ? 1 : c.timeScale,
      skills: { fire: sk.fire, ice: sk.ice, lightning: sk.lightning, spirit: sk.spirit, homing: sk.homing || 0, rune: sk.rune, barrier: sk.barrier, swift: sk.swift, magnet: sk.magnet },
      time: clamp(s.time, 0, 240),
      spawnMul: c.spawnMul == null ? 1 : c.spawnMul,
      enemySpeedMul: c.enemySpeedMul == null ? 1 : c.enemySpeedMul,
      freezeTime: !!c.freezeTime,
      lowFx: !!lowFx,
    };
  }
  function syncCheatUI() {
    const c = cheatCfg;
    const setChecked = (id, on) => { const el = $(id); if (el) el.checked = !!on; };
    setChecked('ch-god', c.god);
    for (const [inId, key, outId] of CHEAT_RANGES) {
      const el = $(inId), out = $(outId);
      let v = c[key];
      if (key === 'maxHp') v = clamp(c.maxHp, 1, 8);
      else if (key === 'hp') { v = clamp(c.hp, 1, c.maxHp); if (el) el.max = String(c.maxHp); }
      else if (key === 'level') v = clamp(c.level, 1, 30);
      else if (key === 'damageMul') v = clamp(c.damageMul, 0.5, 20);
      else if (key === 'atkSpeedMul') v = clamp(c.atkSpeedMul, 0.25, 5);
      else if (key === 'moveSpeedMul') v = clamp(c.moveSpeedMul, 0.5, 5);
      else if (key === 'pickupMul') v = clamp(c.pickupMul, 1, 10);
      else if (key === 'xpMul') v = clamp(c.xpMul, 1, 20);
      else if (key === 'timeScale') v = clamp(c.timeScale, 0.25, 4);
      else if (key === 'time') v = clamp(c.time, 0, 240);
      else if (key === 'spawnMul') v = clamp(c.spawnMul, 0, 5);
      else if (key === 'enemySpeedMul') v = clamp(c.enemySpeedMul, 0, 3);
      if (el) el.value = String(v);
      if (out) out.textContent = fmtCheatValue(key, v);
    }
    for (const id of CHEAT_SKILLS) {
      const v = clamp(Number(c.skills[id]) || 0, 0, 5);
      const el = $('ch-skill-' + id), out = $('out-skill-' + id);
      if (el) el.value = String(v);
      if (out) out.textContent = String(v);
    }
    setChecked('ch-freezetime', c.freezeTime);
    setChecked('ch-lowfx', c.lowFx);
    const live = cheatMode === 'live';
    if (els['cheat-primary']) els['cheat-primary'].textContent = live ? 'ゲームにもどる' : 'チートで開始';
    document.querySelectorAll('.cheat-live-only').forEach((el) => { el.disabled = !live; });
    document.querySelectorAll('.title-only-note').forEach((el) => { el.hidden = live; });
  }
  function setCheatTab(tab) {
    cheatTab = tab;
    document.querySelectorAll('.cheat-tab').forEach((btn) => {
      const on = btn.dataset.tab === tab;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.cheat-panel').forEach((p) => p.classList.toggle('on', p.dataset.panel === tab));
  }
  function applyLiveCheatField(key, v) {
    if (!(cheatMode === 'live' && cheatActive && state)) return;
    const s = state;
    if (!s.cheats) s.cheats = { god: false, damageMul: 1, atkSpeedMul: 1, moveSpeedMul: 1, pickupMul: 1, xpMul: 1, timeScale: 1, spawnMul: 1, enemySpeedMul: 1, freezeTime: false };
    switch (key) {
      case 'god': s.cheats.god = !!v; break;
      case 'maxHp':
        s.player.maxHp = clamp(Math.round(v), 1, 8);
        if (s.player.hp > s.player.maxHp) s.player.hp = s.player.maxHp;
        break;
      case 'hp': s.player.hp = clamp(Math.round(v), 1, s.player.maxHp); break;
      case 'level':
        s.player.level = clamp(Math.round(v), 1, 30);
        s.player.xpNeed = GameLogic.xpNeed(s.player.level);
        s.player.xp = 0;
        break;
      case 'damageMul': s.cheats.damageMul = v; break;
      case 'atkSpeedMul': s.cheats.atkSpeedMul = v; break;
      case 'moveSpeedMul': s.cheats.moveSpeedMul = v; break;
      case 'pickupMul': s.cheats.pickupMul = v; break;
      case 'xpMul': s.cheats.xpMul = v; break;
      case 'timeScale': s.cheats.timeScale = v; break;
      case 'time': s.time = clamp(v, 0, 240); s.stats.playTime = s.time; break;
      case 'spawnMul': s.cheats.spawnMul = v; break;
      case 'enemySpeedMul': s.cheats.enemySpeedMul = v; break;
      case 'freezeTime': s.cheats.freezeTime = !!v; break;
      case 'lowFx':
        lowFx = !!v;
        document.body.dataset.quality = lowFx ? 'low' : 'high';
        break;
      default:
        if (key.indexOf('skill.') === 0) {
          const id = key.slice(6);
          if (id in s.skills) {
            s.skills[id] = clamp(Math.round(v), 0, 5);
            if (id === 'homing' && s.skills[id] > 0) s.homingCd = Math.min(s.homingCd, 0.04);
          }
        }
        break;
    }
  }
  function onCheatRange(key, rawValue) {
    let value = Number(rawValue);
    if (!Number.isFinite(value)) return;
    if (key === 'maxHp') {
      value = clamp(Math.round(value), 1, 8);
      cheatCfg.maxHp = value;
      if (cheatCfg.hp > value) cheatCfg.hp = value;
      const hpEl = $('ch-hp');
      if (hpEl) { hpEl.max = String(value); hpEl.value = String(cheatCfg.hp); }
      applyLiveCheatField('maxHp', value);
      applyLiveCheatField('hp', cheatCfg.hp);
      if (cheatMode === 'live' && state && state.player.hp < cheatCfg.hp) cheatCfg.hp = state.player.hp;
      const outMax = $('out-maxhp'); if (outMax) outMax.textContent = String(value);
      const outHp = $('out-hp'); if (outHp) outHp.textContent = String(cheatCfg.hp);
      return;
    }
    if (key === 'hp') {
      value = clamp(Math.round(value), 1, cheatCfg.maxHp);
      cheatCfg.hp = value;
    } else if (key === 'level') {
      value = clamp(Math.round(value), 1, 30);
      cheatCfg.level = value;
    } else if (key.indexOf('skill.') === 0) {
      const id = key.slice(6);
      value = clamp(Math.round(value), 0, 5);
      cheatCfg.skills[id] = value;
    } else {
      cheatCfg[key] = value;
    }
    applyLiveCheatField(key, value);
    const outId = key.indexOf('skill.') === 0 ? 'out-skill-' + key.slice(6) : CHEAT_OUT[key];
    const out = outId ? $(outId) : null;
    if (out) out.textContent = fmtCheatValue(key, value);
  }
  function onCheatToggle(key, checked) {
    cheatCfg[key] = !!checked;
    applyLiveCheatField(key, !!checked);
  }
  function setAllSkills(n) {
    n = clamp(Math.round(n), 0, 5);
    for (const id of CHEAT_SKILLS) {
      cheatCfg.skills[id] = n;
      const el = $('ch-skill-' + id), out = $('out-skill-' + id);
      if (el) el.value = String(n);
      if (out) out.textContent = String(n);
      if (cheatMode === 'live' && cheatActive && state) {
        state.skills[id] = n;
        if (id === 'homing' && n > 0) state.homingCd = Math.min(state.homingCd, 0.04);
      }
    }
    setCheatStatus(n > 0 ? '全スキルを最大にしました。' : '全スキルを0にしました。');
  }
  function resetCheat() {
    if (cheatMode === 'live' && cheatActive && state) {
      state.cheats = { god: false, damageMul: 1, atkSpeedMul: 1, moveSpeedMul: 1, pickupMul: 1, xpMul: 1, timeScale: 1, spawnMul: 1, enemySpeedMul: 1, freezeTime: false };
      lowFx = false;
      document.body.dataset.quality = 'high';
      writeCheatCfgFromState(state);
      syncCheatUI();
      setCheatStatus('倍率とトグルを初期値に戻しました。');
    } else {
      cheatCfg = makeCheatCfg();
      syncCheatUI();
      setCheatStatus('初期値に戻しました。');
    }
  }
  function syncCheatFab() {
    if (!els['btn-cheat']) return;
    const show = !!(cheatActive && state && !cheatOpen && ((state.phase === 'playing' && !state.flags.clearing) || state.phase === 'pause'));
    if (ui.cheatFab !== show) {
      ui.cheatFab = show;
      els['btn-cheat'].classList.toggle('hidden', !show);
    }
  }
  function openCheatPanel() {
    if (!state || cheatOpen) return;
    if (state.phase === 'title') cheatMode = 'title';
    else if (cheatActive && ((state.phase === 'playing' && !state.flags.clearing) || state.phase === 'pause')) cheatMode = 'live';
    else return;
    if (cheatMode === 'live') writeCheatCfgFromState(state);
    cheatOpen = true;
    document.body.classList.add('cheat-open');
    els['screen-cheat'].classList.remove('hidden');
    window.clearTimeout(hintTimer);
    els.hint.classList.remove('show');
    if (input) input.clear();
    setCheatTab(cheatTab || 'power');
    syncCheatUI();
    syncCheatFab();
    Snd.sfx('ui');
    setCheatStatus(cheatMode === 'title' ? '「チートで開始」で、この設定のまま夜へ出ます。' : '変更はすぐ反映されます（ゲームは止まっています）。');
    const focusTarget = document.querySelector('.cheat-tab.on');
    if (focusTarget) { try { focusTarget.focus({ preventScroll: true }); } catch (err) { focusTarget.focus(); } }
  }
  function hideCheatPanelDom() {
    cheatOpen = false;
    document.body.classList.remove('cheat-open');
    if (els['screen-cheat']) els['screen-cheat'].classList.add('hidden');
  }
  function closeCheatPanel() {
    if (!cheatOpen) return;
    const wasLive = cheatMode === 'live';
    hideCheatPanelDom();
    if (input) input.clear();
    lastTime = 0;
    if (wasLive && cheatActive && state) writeCheatCfgFromState(state);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    syncUI(true);
    syncCheatFab();
  }
  function startCheatRun() {
    if (!state || state.phase !== 'title') return;
    Snd.init();
    Snd.resume();
    if (cheatOpen) hideCheatPanelDom();
    startRun(undefined, true);
  }
  function cheatAction(name) {
    if (cheatMode !== 'live' || !cheatActive || !state) return;
    const s = state;
    const I = GameLogic._internals;
    switch (name) {
      case 'heal':
        s.player.hp = s.player.maxHp;
        cheatCfg.hp = s.player.hp;
        syncCheatUI();
        setCheatStatus('HPを全回復しました。');
        break;
      case 'levelup':
        if (s.phase !== 'playing' || s.flags.clearing) { setCheatStatus('いまはレベルアップ画面を出せません。', true); break; }
        s.player.xp = Math.max(s.player.xp, s.player.xpNeed);
        I.startLevelUp(s);
        drainEvents();
        syncUI(true);
        if (s.phase !== 'levelup') setCheatStatus('全スキル最大＆HP満タンのため、星の祝福は出ません（ボーナスのみ）。', true);
        else setCheatStatus('レベルアップ画面を出しました。閉じると表示されます。');
        break;
      case 'boss':
        if (s.flags.clearing) { setCheatStatus('夜明けの演出中です。', true); break; }
        if (s.enemies.some((e) => e.isBoss)) { setCheatStatus('すでにボスがいます。', true); break; }
        if (s.phase === 'result') { setCheatStatus('いまは出現させられません。', true); break; }
        GameLogic.spawnBoss(s);
        drainEvents();
        syncUI(true);
        setCheatStatus('ボスを出現させました。閉じると戦闘が始まります。');
        break;
      case 'dawn':
        if (s.phase === 'result' || s.flags.clearing) { setCheatStatus('いまは夜明けにできません。', true); break; }
        s.time = Math.max(s.time, CFG.DAWN_T);
        cheatCfg.time = clamp(s.time, 0, 240);
        syncCheatUI();
        setCheatStatus('夜明けを迎えます。閉じると光が満ちます。');
        break;
      case 'killboss': {
        if (s.flags.clearing) { setCheatStatus('すでに夜明けの演出中です。', true); break; }
        if (s.phase === 'result') { setCheatStatus('いまは討ち取れません。', true); break; }
        let b = s.enemies.find((e) => e.isBoss && !e.dead);
        if (!b) {
          GameLogic.spawnBoss(s);
          b = s.enemies.find((e) => e.isBoss && !e.dead);
        }
        if (b) {
          GameLogic.applyDamage(s, b, b.hp + 999999, {});
          drainEvents();
          syncUI(true);
          setCheatStatus('ボスを討ち取りました。閉じると夜明けの演出のあとリザルトになります。');
        }
        break;
      }
      case 'die':
        if (s.flags.clearing) { setCheatStatus('夜明けの演出中は倒れません。', true); break; }
        if (s.phase === 'result') { setCheatStatus('すでにリザルトです。', true); break; }
        s.player.hp = 0;
        s.player.invuln = 0;
        if (s.phase === 'pause') s.phase = 'playing';
        I.finishDead(s);
        drainEvents();
        syncUI(true);
        setCheatStatus('ゲームオーバーにしました。閉じるとリザルトが表示されます。');
        break;
      case 'score':
        if (s.phase === 'result') { setCheatStatus('いまは加算できません。', true); break; }
        s.stats.killScore += 1000;
        setCheatStatus('スコアを +1000 しました（討伐スコアに加算）。');
        break;
      case 'spawn': {
        if (s.phase === 'result' || s.flags.clearing) { setCheatStatus('いまは魔物を出せません。', true); break; }
        const sel = $('ch-enemy-type');
        const num = $('ch-enemy-count');
        const kind = sel ? sel.value : 'mix';
        const count = clamp(parseInt(num && num.value, 10) || 1, 1, 30);
        const kinds = kind === 'mix' ? ['slime', 'bat', 'wisp', 'wolf', 'thorn', 'wraith', 'treant'] : [kind];
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + 0.35;
          const rad = 72 + (i % 5) * 13;
          const x = clamp(s.player.x + Math.cos(a) * rad, CFG.BOUNDS.x0 + 10, CFG.BOUNDS.x1 - 10);
          const y = clamp(s.player.y + Math.sin(a) * rad * 0.82, CFG.BOUNDS.y0 + 10, CFG.BOUNDS.y1 - 10);
          I.spawnEnemyAt(s, kinds[i % kinds.length], x, y);
        }
        setCheatStatus('魔物を ' + count + ' 体 出現させました。閉じると動き出します。');
        break;
      }
      case 'clearenemies':
        s.enemies = s.enemies.filter((e) => e.isBoss && !e.dead);
        s.bullets.length = 0;
        setCheatStatus('雑魚と敵の弾を消しました。');
        break;
      default: break;
    }
  }
  function registerCheatTap(e) {
    if (e) e.preventDefault();
    if (!state || state.phase !== 'title' || cheatOpen) return;
    const now = performance.now();
    if (now - cheatTapLast > 2600) cheatTapCount = 0;
    cheatTapLast = now;
    cheatTapCount++;
    window.clearTimeout(cheatTapTimer);
    cheatTapTimer = window.setTimeout(() => { cheatTapCount = 0; cheatTapLast = 0; }, 2700);
    if (cheatTapCount >= 5) {
      cheatTapCount = 0;
      cheatTapLast = 0;
      window.clearTimeout(cheatTapTimer);
      openCheatPanel();
    }
  }
  function bindCheatUI() {
    if (els['cheat-corner-l']) els['cheat-corner-l'].addEventListener('click', registerCheatTap);
    if (els['cheat-corner-r']) els['cheat-corner-r'].addEventListener('click', registerCheatTap);
    if (els['btn-cheat']) els['btn-cheat'].addEventListener('click', (e) => { e.preventDefault(); openCheatPanel(); });
    if (els['screen-cheat']) els['screen-cheat'].addEventListener('click', (e) => { if (e.target === els['screen-cheat']) closeCheatPanel(); });
    if (els['cheat-close']) els['cheat-close'].addEventListener('click', (e) => { e.preventDefault(); closeCheatPanel(); });
    document.querySelectorAll('.cheat-tab').forEach((btn) => {
      btn.addEventListener('click', (e) => { e.preventDefault(); setCheatTab(btn.dataset.tab); });
    });
    for (const [inId, key] of CHEAT_RANGES) {
      const el = $(inId);
      if (!el) continue;
      el.addEventListener('input', () => onCheatRange(key, Number(el.value)));
    }
    for (const pair of [['ch-god', 'god'], ['ch-freezetime', 'freezeTime'], ['ch-lowfx', 'lowFx']]) {
      const el = $(pair[0]);
      if (!el) continue;
      el.addEventListener('change', () => onCheatToggle(pair[1], el.checked));
    }
    for (const id of CHEAT_SKILLS) {
      const el = $('ch-skill-' + id);
      if (!el) continue;
      el.addEventListener('input', () => onCheatRange('skill.' + id, Number(el.value)));
    }
    if ($('cheat-skill-max')) $('cheat-skill-max').addEventListener('click', (e) => { e.preventDefault(); setAllSkills(5); });
    if ($('cheat-skill-zero')) $('cheat-skill-zero').addEventListener('click', (e) => { e.preventDefault(); setAllSkills(0); });
    const actions = {
      'act-heal': 'heal', 'act-levelup': 'levelup', 'act-boss': 'boss', 'act-dawn': 'dawn',
      'act-killboss': 'killboss', 'act-die': 'die', 'act-score': 'score',
      'act-spawn': 'spawn', 'act-clearenemies': 'clearenemies',
    };
    for (const id of Object.keys(actions)) {
      const el = $(id);
      if (!el) continue;
      el.addEventListener('click', (e) => { e.preventDefault(); cheatAction(actions[id]); });
    }
    if (els['cheat-reset']) els['cheat-reset'].addEventListener('click', (e) => { e.preventDefault(); resetCheat(); });
    if (els['cheat-primary']) els['cheat-primary'].addEventListener('click', (e) => {
      e.preventDefault();
      if (cheatMode === 'title') startCheatRun(); else closeCheatPanel();
    });
  }

  function enterTitle() {
    if (cheatOpen) hideCheatPanelDom();
    cheatActive = false;
    cheatTapCount = 0;
    cheatTapLast = 0;
    window.clearTimeout(cheatTapTimer);
    state = GameLogic.makeState(12345);
    state.phase = 'title';
    state.result = null;
    lowFx = false;
    document.body.dataset.quality = 'high';
    if (renderer) renderer.resetSmoothing();
    uiPhase = null;
    ui.screen = null;
    ui.cardsKey = '';
    lastTime = 0;
    worldT = 0;
    hideBanner();
    applyView();
    Snd.setScene('title');
    if (input) input.clear();
    syncUI(true);
    syncCheatFab();
  }

  function startRun(seed, useCheat) {
    Snd.init();
    Snd.resume();
    if (!seed) seed = forcedSeed || (((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1;
    state = GameLogic.makeState(seed);
    state.phase = 'playing';
    cheatActive = !!useCheat;
    if (cheatActive) {
      applyCheatConfigToState(state, cheatCfg);
    } else {
      lowFx = false;
      document.body.dataset.quality = 'high';
    }
    Snd.sfx('start');
    if (renderer) renderer.resetSmoothing();
    uiPhase = null;
    ui.screen = null;
    ui.cardsKey = '';
    ui.bossShown = false;
    ui.bossPct = -1;
    ui.bossState = '';
    els['boss-bar'].classList.add('hidden');
    els['boss-bar'].classList.remove('enraged');
    lastTime = 0;
    worldT = 0;
    applyView();
    snapCam();
    if (input) input.clear();
    if (cheatActive) {
      window.clearTimeout(hintTimer);
      els.hint.classList.remove('show');
    } else {
      showHint();
    }
    Snd.setScene('playing');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    syncUI(true);
    syncCheatFab();
  }

  function pauseGame() {
    if (!state || state.phase !== 'playing' || state.flags.clearing) return;
    state.phase = 'pause';
    syncUI(false);
  }
  function resumeGame() {
    if (!state || state.phase !== 'pause') return;
    state.phase = 'playing';
    lastTime = 0;
    syncUI(false);
  }

  function enterResult() {
    const s = state;
    hideBanner();
    const clear = s.result === 'clear';
    const score = s.stats.finalScore;
    // チート実行のスコアはランキング（ハイスコア）に混ぜない
    const isNew = !cheatActive && score > bestScore;
    if (isNew) { bestScore = score; saveBest(bestScore); }
    els['result-kicker'].textContent = cheatActive ? 'チート・' + (clear ? '夜明けの記録' : '夜の記憶') : '';
    els['result-kicker'].hidden = !cheatActive;
    els['result-heading'].textContent = clear ? '夜明けの森' : '夜は明けなかった';
    els['result-sub'].textContent = clear ? '宵闇の主を討ち、朝が訪れた。' : 'それでも、星はまだ消えていない。';
    els['result-time'].textContent = formatTime(Math.max(0, s.stats.playTime));
    els['result-kills'].textContent = String(s.stats.kills);
    els['result-skills'].textContent = skillSummary(s) || 'なし';
    els['result-score'].textContent = formatNum(score);
    els['result-best'].textContent = formatNum(bestScore);
    els['result-new'].hidden = !(isNew && score > 0);
    setScreen('result');
    Snd.setScene('result');
    Snd.sfx(clear ? 'clear' : 'dead');
  }

  function handleChoose(index) {
    if (!state || state.phase !== 'levelup') return;
    const ok = GameLogic.chooseUpgrade(state, index);
    if (!ok) return;
    drainEvents();
    lastTime = 0;
    if (state.phase === 'levelup') {
      ui.cardsKey = '';
      buildLevelUp();
      if (input) input.clear();
    } else {
      if (input) input.clear();
      // 次フレームで syncUI が画面を閉じる
    }
  }

  /* ------------------------------------------------------------ イベント */
  function drainEvents() {
    if (!state || !state.events || !state.events.length) return;
    const evs = state.events;
    state.events = [];
    for (const ev of evs) {
      switch (ev.type) {
        case 'cast': Snd.sfx('cast'); break;
        case 'hit': Snd.sfx('hit'); break;
        case 'kill': Snd.sfx('kill'); break;
        case 'pickup': Snd.sfx('pickup'); break;
        case 'spiritHit': Snd.sfx('spiritHit'); break;
        case 'iceFreeze': Snd.sfx('iceFreeze'); break;
        case 'homingCast': Snd.sfx('homingCast'); break;
        case 'homingHit': Snd.sfx('homingHit'); break;
        case 'runeCast': Snd.sfx('runeCast'); break;
        case 'runeBoom': Snd.sfx('runeBoom'); break;
        case 'barrier': Snd.sfx('barrier'); break;
        case 'barrierHit': Snd.sfx('barrierHit'); break;
        case 'barrierBreak': Snd.sfx('barrierBreak'); break;
        case 'levelAuto': Snd.sfx('levelAuto'); break;
        case 'levelup': Snd.sfx('levelup'); break;
        case 'choose': Snd.sfx('choose'); break;
        case 'hurt':
          Snd.sfx('hurt');
          if (navigator.vibrate) { try { navigator.vibrate(18); } catch (err) { /* noop */ } }
          break;
        case 'heal': Snd.sfx('heal'); break;
        case 'bolt': Snd.sfx('bolt'); break;
        case 'bossSpawn':
          Snd.sfx('bossSpawn');
          if (state.phase === 'playing' && !state.flags.clearing) showBanner('宵闇の主 ノクス 現る', 'boss');
          break;
        case 'bossShoot': Snd.sfx('bossShoot'); break;
        case 'bossDown':
          Snd.sfx('bossDown');
          showBanner('夜明けを呼んだ', 'dawn');
          break;
        case 'dawn':
          Snd.sfx('dawn');
          showBanner('夜明けが訪れた', 'dawn');
          break;
        case 'dead':
          break;
        case 'clear':
          break;
        default: break;
      }
    }
  }

  /* ------------------------------------------------------------ 低スペック対応 */
  function trackPerf(rawDt) {
    if (forcedHq || debugMode || !state || state.phase !== 'playing') return;
    if (rawDt <= 0 || rawDt > 0.5) return;
    perf.acc += rawDt;
    perf.frames++;
    if (perf.acc >= 2.5) {
      const fps = perf.frames / perf.acc;
      if (fps < 42) perf.slowWindows++; else perf.slowWindows = Math.max(0, perf.slowWindows - 1);
      if (perf.slowWindows >= 2 && !lowFx) {
        lowFx = true;
        document.body.dataset.quality = 'low';
      }
      perf.acc = 0;
      perf.frames = 0;
    }
  }

  /* ------------------------------------------------------------ フレーム */
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!state) return;
    const rawDt = lastTime ? (ts - lastTime) / 1000 : 0;
    const dt = rawDt > 0 ? Math.min(rawDt, 0.05) : 0;
    lastTime = ts;

    // デバッグ画面を開いている間は世界を止める（描画だけ続ける）
    if (cheatOpen) {
      renderer.draw({
        state, cam, worldT, dt: 0,
        title: state.phase === 'title',
        lowFx, joy: null,
      });
      syncUI(false);
      return;
    }

    if (dt > 0) worldT += dt;
    trackPerf(rawDt);

    const inp = input.poll();
    if (state.phase === 'playing') {
      const tsMul = state.cheats && state.cheats.timeScale ? state.cheats.timeScale : 1;
      let remain = dt * tsMul;
      let guard = 0;
      while (remain > 0.00001 && guard++ < 12) {
        const step = Math.min(0.05, remain);
        GameLogic.update(state, inp, step);
        drainEvents();
        remain -= step;
        if (state.phase !== 'playing') break;
      }
    }
    updateCam(dt);
    renderer.draw({
      state, cam, worldT, dt,
      title: state.phase === 'title',
      lowFx, joy: inp.joy,
    });
    syncUI(false);
    Snd.tick();
  }

  /* ------------------------------------------------------------ 起動 */
  function cacheEls() {
    const ids = [
      'game', 'hud', 'hud-hearts', 'hud-level', 'hud-xp', 'hud-clock', 'hud-clock-label',
      'hud-clockbar', 'hud-orb', 'hud-clock-box', 'btn-pause', 'boss-bar', 'boss-fill', 'boss-state',
      'banner', 'banner-text', 'hint',
      'screen-title', 'screen-pause', 'screen-result', 'screen-levelup',
      'levelup-lv', 'levelup-cards',
      'btn-start', 'btn-resume', 'btn-sound', 'btn-quit', 'btn-retry', 'btn-home',
      'title-best', 'title-best-score',
      'result-kicker', 'result-heading', 'result-sub', 'result-time', 'result-kills',
      'result-skills', 'result-score', 'result-best', 'result-new',
      'cheat-corner-l', 'cheat-corner-r', 'btn-cheat', 'screen-cheat', 'cheat-close',
      'cheat-status', 'cheat-primary', 'cheat-reset',
      'fatal', 'fatal-msg',
    ];
    for (const id of ids) els[id] = $(id);
    els['hud-clock-box'] = document.querySelector('.clock');
  }

  function bindUI() {
    const unlock = () => { Snd.init(); Snd.resume(); };
    document.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest && e.target.closest('button') && !e.target.closest('.cheat-hotspot')) unlock();
    }, { passive: true });

    els['btn-start'].addEventListener('click', (e) => { e.preventDefault(); unlock(); if (state.phase === 'title' || state.phase === 'result') startRun(undefined, false); });
    els['btn-resume'].addEventListener('click', (e) => { e.preventDefault(); unlock(); resumeGame(); });
    els['btn-quit'].addEventListener('click', (e) => { e.preventDefault(); Snd.sfx('ui'); enterTitle(); });
    els['btn-retry'].addEventListener('click', (e) => { e.preventDefault(); unlock(); startRun(undefined, cheatActive); });
    els['btn-home'].addEventListener('click', (e) => { e.preventDefault(); Snd.sfx('ui'); enterTitle(); });
    els['btn-pause'].addEventListener('click', (e) => { e.preventDefault(); pauseGame(); });
    els['btn-sound'].addEventListener('click', (e) => {
      e.preventDefault();
      muted = !muted;
      saveMuted(muted);
      Snd.setMuted(muted);
      updateSoundBtn();
      if (!muted) Snd.sfx('ui');
    });

    els['levelup-cards'].addEventListener('click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.fate-card') : null;
      if (!card) return;
      handleChoose(Number(card.dataset.index));
    });

    window.addEventListener('keydown', (e) => {
      if (cheatOpen) {
        if (e.code === 'Escape') { e.preventDefault(); closeCheatPanel(); }
        return;
      }
      if (e.target && e.target.closest && e.target.closest('input, select, textarea')) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!state) return;
        if (state.phase === 'playing') { e.preventDefault(); pauseGame(); }
        else if (state.phase === 'pause') { e.preventDefault(); resumeGame(); }
      } else if (state && state.phase === 'levelup' && (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Numpad1' || e.code === 'Numpad2' || e.code === 'Numpad3')) {
        const idx = e.code.endsWith('1') ? 0 : e.code.endsWith('2') ? 1 : 2;
        e.preventDefault();
        handleChoose(idx);
      } else if ((e.code === 'Enter' || e.code === 'Space') && state && (state.phase === 'title' || state.phase === 'result')) {
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
        e.preventDefault();
        unlock();
        startRun(undefined, state.phase === 'result' ? cheatActive : false);
      }
    });

    // ズーム・長押しメニュー・選択の誤爆を潰す
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    }
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('selectstart', (e) => {
      if (e.target && e.target.closest && e.target.closest('input, textarea, .selectable')) return;
      e.preventDefault();
    });
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => { applyView(); }, 40);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => {
      window.setTimeout(() => { applyView(); }, 260);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => { applyView(); }, 80); });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (state && state.phase === 'playing' && !state.flags.clearing) {
          state.phase = 'pause';
          syncUI(false);
        }
        Snd.suspend();
      } else {
        if (Snd.unlocked) Snd.resume();
        lastTime = 0;
        perf.acc = 0; perf.frames = 0; perf.rawLast = 0;
      }
    });
    window.addEventListener('pagehide', () => { Snd.suspend(); });
    window.addEventListener('blur', () => { if (input) input.clear(); });
  }

  function setupDebug() {
    debugMode = true;
    const dbg = {
      get state() { return state; },
      get cam() { return cam; },
      get view() { return view; },
      get lowFx() { return lowFx; },
      get cheatOpen() { return cheatOpen; },
      get cheatActive() { return cheatActive; },
      get cheatCfg() { return cheatCfg; },
      afterimage() { return renderer && renderer.afterInfo ? renderer.afterInfo() : null; },
      homingInfo() {
        if (!state || !state.homings) return [];
        return state.homings.map((o) => ({
          id: o.id, x: Math.round(o.x), y: Math.round(o.y), mode: o.mode, targetId: o.targetId,
          traveled: Math.round(o.traveled), maxDist: o.maxDist,
          ratio: Math.round((1 - (1 - o.minFall) * Math.pow(clamp(o.traveled / o.maxDist, 0, 1), 1.3)) * 100) / 100,
          hits: o.hit.length, trail: o.trail.length, lv: o.lv, lane: o.lane,
        }));
      },
      logic: GameLogic,
      start(seed) { startRun(seed || 24680, false); },
      openCheat() { openCheatPanel(); },
      closeCheat() { closeCheatPanel(); },
      title() { enterTitle(); },
      pause() { pauseGame(); },
      resume() { resumeGame(); },
      choose(i) { handleChoose(i); },
      hideHint() { window.clearTimeout(hintTimer); els.hint.classList.remove('show'); },
      hideBanner() { hideBanner(); },
      setTime(t) { if (state) state.time = t; },
      setHp(hp) { if (state) state.player.hp = clamp(hp, 0, state.player.maxHp); },
      setXp(f) { if (state) state.player.xp = Math.floor(state.player.xpNeed * f); },
      setSkills(obj) { if (state) Object.assign(state.skills, obj); },
      setMaxHp(n) { if (state) { state.player.maxHp = clamp(n, 1, 8); state.player.hp = state.player.maxHp; } },
      goto(x, y) { if (state) { state.player.x = x; state.player.y = y; snapCam(); } },
      xp(n) { if (state) { GameLogic.addXp(state, n == null ? 999 : n); drainEvents(); syncUI(true); } },
      levelUp() { if (state) { GameLogic.addXp(state, Math.max(1, state.player.xpNeed - state.player.xp)); drainEvents(); syncUI(true); } },
      boss() {
        if (!state) return;
        if (!state.flags.bossSpawned) {
          state.time = Math.max(state.time, CFG.BOSS_T);
          GameLogic.spawnBoss(state);
          drainEvents();
        }
      },
      killBoss() {
        if (!state) return;
        let b = state.enemies.find((e) => e.isBoss);
        if (!b) { dbg.boss(); b = state.enemies.find((e) => e.isBoss); }
        if (b) { GameLogic.applyDamage(state, b, b.hp + 999999, {}); drainEvents(); }
      },
      hurt(n) {
        if (!state) return;
        GameLogic._internals.hurtPlayer(state, n == null ? 1 : n, state.player.x + 12, state.player.y);
        drainEvents();
      },
      die() { if (state) { state.player.hp = 1; GameLogic._internals.hurtPlayer(state, 5, state.player.x + 12, state.player.y); drainEvents(); } },
      forceDawn() { if (state) state.time = Math.max(state.time, CFG.DAWN_T); },
      lowFx(v) { lowFx = !!v; forcedHq = false; document.body.dataset.quality = lowFx ? 'low' : 'high'; },
      hq() { lowFx = false; forcedHq = true; document.body.dataset.quality = 'high'; },
      render() { syncUI(true); },
      spawn(type, count) {
        if (!state) return;
        const I = GameLogic._internals;
        const total = count || 1;
        const kinds = Array.isArray(type) ? type : String(type || 'slime,bat,wolf,thorn,treant').split(',');
        for (let i = 0; i < total; i++) {
          const a = (i / total) * Math.PI * 2 + 0.3;
          const rad = 78 + (i % 4) * 14;
          const x = clamp(state.player.x + Math.cos(a) * rad, CFG.BOUNDS.x0 + 10, CFG.BOUNDS.x1 - 10);
          const y = clamp(state.player.y + Math.sin(a) * rad * 0.8, CFG.BOUNDS.y0 + 10, CFG.BOUNDS.y1 - 10);
          I.spawnEnemyAt(state, kinds[i % kinds.length], x, y);
        }
      },
      advance(seconds) {
        if (!state) return;
        const steps = Math.min(3600, Math.round((seconds || 1) * 60));
        for (let i = 0; i < steps; i++) {
          if (state.phase !== 'playing') break;
          GameLogic.update(state, { move: { x: 0, y: 0 } }, 1 / 60);
          state.events.length = 0;
        }
        syncUI(true);
      },
      drain() { drainEvents(); },
    };
    window.__dbg = dbg;
  }

  function showFatal(err) {
    if (els.fatal) {
      els.fatal.classList.remove('hidden');
      els['fatal-msg'].textContent = 'WebGL2 を初期化できませんでした。対応ブラウザ（iOS Safari 15+ / Android Chrome）でお試しください。';
    }
    console.error('[夜明けまでの魔法使い] 初期化に失敗しました:', err);
  }

  function boot() {
    cacheEls();
    bestScore = loadBest();
    muted = loadMuted();
    debugMode = /[?&]debug/.test(location.search);
    forcedHq = /[?&]hq/.test(location.search) || debugMode;
    const seedParam = new URLSearchParams(location.search).get('seed');
    if (seedParam && /^\d+$/.test(seedParam)) forcedSeed = (Number(seedParam) >>> 0) || 1;

    try {
      art = Art.build(CFG);
      scenery = Art.buildScenery(CFG.W, CFG.H);
      eng = Lumen.create(els.game);
      eng.loadArt(art);
      renderer = Renderer.create(eng, art, scenery, GameLogic);
    } catch (err) {
      showFatal(err);
      return;
    }
    input = createInput(els.game);
    document.body.dataset.quality = 'high';
    Snd.setMuted(muted);
    updateSoundBtn();
    bindUI();
    bindCheatUI();
    enterTitle();
    if (debugMode) setupDebug();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
