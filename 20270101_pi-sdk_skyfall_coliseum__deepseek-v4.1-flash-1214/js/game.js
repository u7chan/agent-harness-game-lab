/* SKYFALL COLISEUM — authoritative game simulation (host / solo only).
   This file is intentionally free of DOM and network access so the same rules
   can be checked with node --check and reasoned about in isolation. */
(function () {
  'use strict';

  const R = 100;
  const CFG = {
    R: R,
    RUNE_TIME: 30,
    STOCKS: 3,
    INVULN: 3.0,
    FALL_TIME: 0.95,
    FALL_BASH: 0.72,
    CIRCLE_TIME: 0.55,
    DROP_TIME: 0.95,
    HANG_CHANCE: 1 / 3,
    HANG_TIME: 1.35,
    CLIMB_TIME: 0.32,
    BASE_SPEED: 66,
    DASH_SPEED: 268,
    DASH_TIME: 0.19,
    DASH_CD: 1.35,
    ATK_CD: 0.36,
    ATK_REACH: 27,
    KNOCK_FRICTION: 5.2,
    MAX_BREAK: 250,
    MAX_LEVEL: 5,
    BOT_PATROL_R: 36,
  };

  // total XP required to REACH the level shown by the index+1.
  // level 1 starts at 0. Level 5 is the cap.
  const XP_NEED = [0, 24, 58, 104, 164, 0];

  const BOT_NAMES = {
    1: '紅のライバル',
    2: '金のライバル',
    3: '翠のライバル',
    4: '紫のライバル',
    5: '白のライバル',
  };

  // ---------- difficulty & build upgrades ----------
  // Difficulty changes ONLY reaction delay, windup/telegraph, aim error, whiff
  // rate, dash judgement and decision pauses — never raw stats.
  const DIFFICULTIES = {
    easy: {
      name: 'EASY', label: 'やさしい',
      reactMin: 0.40, reactMax: 0.50,
      windup: 0.56, aimError: 0.68, whiff: 0.50,
      dashChance: 0.03, dashMistake: 0.45,
      pauseChance: 0.36, attackReadiness: 0.50, attackPause: 0.48, postPause: 0.38,
      aggroRange: 34, enemySeek: 42, monsterSeek: 36, fleeBreak: 52,
    },
    normal: {
      name: 'NORMAL', label: 'ふつう',
      reactMin: 0.29, reactMax: 0.40,
      windup: 0.40, aimError: 0.38, whiff: 0.26,
      dashChance: 0.07, dashMistake: 0.24,
      pauseChance: 0.20, attackReadiness: 0.68, attackPause: 0.32, postPause: 0.26,
      aggroRange: 44, enemySeek: 52, monsterSeek: 44, fleeBreak: 68,
    },
    hard: {
      name: 'HARD', label: 'むずかしい',
      reactMin: 0.20, reactMax: 0.30,
      windup: 0.29, aimError: 0.16, whiff: 0.08,
      dashChance: 0.16, dashMistake: 0.08,
      pauseChance: 0.04, attackReadiness: 0.88, attackPause: 0.16, postPause: 0.14,
      aggroRange: 60, enemySeek: 72, monsterSeek: 56, fleeBreak: 82,
    },
  };
  const UPGRADES = [
    { key: 'range', label: '攻撃範囲', desc: '斬撃が届く距離アップ', color: '#8ff3ff' },
    { key: 'force', label: '吹っ飛ばし力', desc: '相手を弾き飛ばす力アップ', color: '#ff9b4a' },
    { key: 'speed', label: '移動速度', desc: '歩くスピードアップ', color: '#b4f57c' },
    { key: 'atkSpeed', label: '攻撃速度', desc: '連続攻撃の間隔を短縮', color: '#ffe27a' },
    { key: 'dashCd', label: 'DASH CT短縮', desc: 'ダッシュの再使用を早く', color: '#d6b0ff' },
  ];
  const UPGRADE_KEYS = UPGRADES.map((u) => u.key);
  const BOT_PERSONAS = ['aggressive', 'vulture', 'growth', 'evasive'];

  function normalizeDifficulty(v) {
    const k = String(v || '').toLowerCase();
    return DIFFICULTIES[k] ? k : 'normal';
  }
  function diffCfg(G) { return DIFFICULTIES[(G && G.difficulty) || 'normal'] || DIFFICULTIES.normal; }
  function moveSpeed(p) {
    return CFG.BASE_SPEED * (1 + 0.035 * ((p && p.level || 1) - 1) + 0.06 * ((p && p.up && p.up.speed) || 0));
  }
  function attackReach(p) {
    return CFG.ATK_REACH + ((p && p.level || 1) - 1) * 1.5 + 5.0 * ((p && p.up && p.up.range) || 0);
  }
  function attackCooldown(p) {
    return Math.max(0.22, (CFG.ATK_CD - ((p && p.level || 1) - 1) * 0.012) * (1 - 0.08 * ((p && p.up && p.up.atkSpeed) || 0)));
  }
  function dashCooldown(p) {
    return Math.max(0.70, (CFG.DASH_CD - ((p && p.level || 1) - 1) * 0.07) * (1 - 0.12 * ((p && p.up && p.up.dashCd) || 0)));
  }
  function forceMult(p) { return 1 + 0.13 * ((p && p.up && p.up.force) || 0); }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function r2(v) { return Math.round(v * 100) / 100; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function len(x, y) { return Math.sqrt(x * x + y * y); }
  function angDiff(a, b) {
    let d = (a - b) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function rnd(G) {
    G.rng = (Math.imul(G.rng, 1664525) + 1013904223) >>> 0;
    return G.rng / 4294967296;
  }
  function rr(G, a, b) { return a + (b - a) * rnd(G); }

  function levelFromXp(xp) {
    let lv = 1;
    while (lv < CFG.MAX_LEVEL && xp >= XP_NEED[lv]) lv++;
    return lv;
  }

  function levelProgress(level, xp) {
    if (level >= CFG.MAX_LEVEL) return 1;
    const lo = XP_NEED[level - 1];
    const hi = XP_NEED[level];
    return clamp((xp - lo) / (hi - lo), 0, 1);
  }

  function xpText(level, xp) {
    if (level >= CFG.MAX_LEVEL) return 'MAX';
    return xp + '/' + XP_NEED[level];
  }

  function sanitizeHuman(h, index) {
    const name = String(h && h.name != null ? h.name : '騎士').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 10) || '騎士';
    let color = Number.isInteger(h && h.color) ? h.color : 0;
    if (color < 0 || color > 5) color = 0;
    return { id: String(h && h.id != null ? h.id : 'p' + index), name: name, color: color, isBot: false };
  }

  function assignColors(humans) {
    const used = new Set();
    // host keeps royal blue (0) whenever possible
    humans.forEach((h, i) => {
      let c = (i === 0) ? 0 : h.color;
      if (used.has(c) || c < 0 || c > 5) {
        c = -1;
        for (let k = 0; k < 6; k++) {
          if (!used.has(k) && !(i === 0 && k !== 0)) { c = k; break; }
        }
        if (c < 0) c = i % 6;
      }
      h.color = c;
      used.add(c);
    });
    return used;
  }

  const PERSONA_BY_COLOR = ['vulture', 'aggressive', 'growth', 'vulture', 'evasive', 'aggressive'];
  function newBotAI(spec, index) {
    const col = spec && Number.isInteger(spec.color) ? spec.color : null;
    return {
      personality: col != null ? (PERSONA_BY_COLOR[col] || BOT_PERSONAS[Math.abs(index) % BOT_PERSONAS.length]) : BOT_PERSONAS[Math.abs(index) % BOT_PERSONAS.length],
      next: 0, nextThink: 0, strafe: (index % 2) ? 1 : -1, patrolA: -Math.PI / 2 + index * 1.3,
      targetId: '', targetKind: '', reactUntil: 0,
      windWhiff: false,
      pauseUntil: 0, upgradeAt: 0,
      orbitA: index * 1.7,
    };
  }

  function makePlayer(G, spec, index, total) {
    const a = -Math.PI / 2 + (index * Math.PI * 2) / Math.max(1, total);
    const rad = 44;
    const p = {
      id: spec.id,
      name: spec.name,
      color: spec.color,
      isBot: !!spec.isBot,
      x: Math.cos(a) * rad,
      y: Math.sin(a) * rad,
      kx: 0, ky: 0,
      face: a + Math.PI,
      state: 'normal', stT: 0,
      invuln: 1.0,
      breakPct: 0,
      stocks: CFG.STOCKS,
      level: 1, xp: 0,
      up: { range: 0, force: 0, speed: 0, atkSpeed: 0, dashCd: 0 },
      upPending: 0, upOptions: [],
      kills: 0, kos: 0, falls: 0,
      dmgDealt: 0, dmgTaken: 0, surviveT: 0,
      atkCd: 0, atkAnim: 0, atkDir: a + Math.PI, atkSeq: 0,
      dashT: 0, dashCd: 0, dashCdMax: CFG.DASH_CD, dashDirX: 0, dashDirY: 0, dashHits: [], dashCounter: false,
      stunT: 0, hitT: 0, walkT: 0, moving: false,
      spawnSlot: index, spawnCount: 0, spawnGraceT: 0,
      hangX: 0, hangY: 0, fallDirX: 0, fallDirY: 0, fallBash: false, fallPow: 90,
      lastHitBy: '', lastHitT: -99,
      windT: 0, windMax: 0, windDir: 0,
      justDodgeCd: 0, justCounterT: 0,
      input: { mx: 0, my: 0, atk: false, dash: false, atkSeq: 0, dashSeq: 0, aim: null,
        upPick: -1, upPickSeq: 0, lastUpPickSeq: 0, lastAtkSeq: 0, lastDashSeq: 0 },
      ai: spec.isBot ? newBotAI(spec, index) : null,
    };
    return p;
  }

  function createMatch(seed, humans, opts) {
    let s = (Number(seed) >>> 0) || 0x9e3779b9;
    const difficulty = normalizeDifficulty(opts && opts.difficulty);
    const clean = (Array.isArray(humans) && humans.length ? humans : [{ id: 'local', name: '蒼騎', color: 0 }])
      .slice(0, 6).map(sanitizeHuman);
    const used = assignColors(clean);

    const targetTotal = Math.max(3, Math.min(6, clean.length + 2));
    const bots = [];
    const botColors = [1, 2, 3, 4, 5, 0].filter((c) => !used.has(c));
    let bi = 0;
    while (clean.length + bots.length < targetTotal && bi < botColors.length) {
      const c = botColors[bi++];
      if (used.has(c)) continue;
      used.add(c);
      bots.push({ id: 'bot-' + c, name: BOT_NAMES[c] || 'ライバル', color: c, isBot: true });
    }

    const G = {
      seed: s,
      rng: s || 1,
      time: 0,
      phase: 'rune',
      paused: false,
      over: false,
      overT: 0,
      winner: null,
      difficulty: difficulty,
      slowT: 0,
      finaleShown: false,
      rim: Array.from({ length: 8 }, () => ({ state: 0, t: 0, dur: 0, sector: 0 })),
      rimTimer: 0,
      rimNext: 0,
      rimStarted: false,
      skyfallT: 0,
      spawnT: 0.85,
      nextId: 1,
      nextOrbId: 1,
      elimOrder: [],
      lastFaller: '',
      playerOrder: [],
      players: {},
      monsters: [],
      orbs: [],
    };

    const all = clean.concat(bots);
    all.forEach((spec, i) => {
      const p = makePlayer(G, spec, i, all.length);
      G.players[p.id] = p;
      G.playerOrder.push(p.id);
    });

    // opening herd: a gentle welcome, not an ambush
    for (let i = 0; i < 2; i++) spawnMonster(G, 'slime', null);
    spawnMonster(G, 'goblin', null);
    return G;
  }

  function nearestNormalPlayer(G, x, y, maxDist, opts) {
    opts = opts || {};
    let best = null, bd = maxDist == null ? Infinity : maxDist;
    for (const p of Object.values(G.players)) {
      if (p.stocks <= 0 && opts.requireStocks !== false) continue;
      if (p.state !== 'normal' && !(opts.includeHang && p.state === 'hang')) continue;
      if (opts.skipInvincible && p.invuln > 0) continue;
      const d = len(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function spawnMonster(G, type, emit, forcePos) {
    type = type || 'slime';
    const phaseSky = G.phase === 'skyfall';
    let x = 0, y = 0, ok = false;
    for (let t = 0; t < 10 && !ok; t++) {
      const a = rnd(G) * Math.PI * 2;
      const rad = phaseSky ? rr(G, 64, 86) : rr(G, 80, 91);
      x = Math.cos(a) * rad;
      y = Math.sin(a) * rad;
      ok = true;
      for (const p of Object.values(G.players)) {
        if (p.state === 'normal' && len(p.x - x, p.y - y) < 20) { ok = false; break; }
      }
    }
    if (forcePos) { x = forcePos.x; y = forcePos.y; }
    const hp = type === 'goblin' ? 5 : 2;
    const m = {
      id: 'm' + (G.nextId++),
      type: type,
      x: x, y: y, kx: 0, ky: 0,
      hp: hp, maxHp: hp,
      face: Math.atan2(-y, -x),
      hitT: 0,
      atkCd: rr(G, 0.5, 1.1),
      windup: 0, windDir: 0,
      lastHitBy: '', lastHitT: -99,
      dead: false,
      wob: rnd(G) * 6.28,
      spawnT: 0,
    };
    G.monsters.push(m);
    if (emit) emit('spawn', { id: m.id, x: r2(m.x), y: r2(m.y), type: m.type });
    return m;
  }

  function spawnOrbs(G, m) {
    const count = m.type === 'goblin' ? 3 : 2;
    const val = m.type === 'goblin' ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const a = rnd(G) * Math.PI * 2;
      const sp = rr(G, 18, 48);
      G.orbs.push({
        id: 'o' + (G.nextOrbId++),
        x: m.x + Math.cos(a) * 3,
        y: m.y + Math.sin(a) * 3,
        kx: Math.cos(a) * sp, ky: Math.sin(a) * sp,
        val: val, age: 0, dead: false, kind: m.type, wob: rnd(G) * 6.28,
      });
    }
  }

  function killMonster(G, m, killer, emit, fell) {
    if (m.dead) return;
    m.dead = true;
    if (killer && killer.id && G.players[killer.id]) {
      if (G.time - m.lastHitT < 6 && m.lastHitBy === killer.id) killer.kills++;
    }
    if (!fell) spawnOrbs(G, m);
    if (emit) {
      if (fell) emit('mfall', { x: r2(m.x), y: r2(m.y), type: m.type });
      else emit('kill', { id: m.id, x: r2(m.x), y: r2(m.y), type: m.type, by: killer ? killer.id : '' });
    }
  }

  function rollUpOptions(G, p) {
    const pool = UPGRADE_KEYS.filter((k) => ((p.up && p.up[k]) || 0) < 3);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rnd(G) * (i + 1));
      const t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    return pool.slice(0, 3);
  }

  function applyUpgrade(G, p, idx, emit) {
    if (!p || p.upPending <= 0 || !p.upOptions || !p.upOptions.length) return false;
    if (idx < 0 || idx >= p.upOptions.length) return false;
    const key = p.upOptions[idx];
    if (!key || !p.up) return false;
    p.up[key] = Math.min(3, (p.up[key] || 0) + 1);
    p.upPending = Math.max(0, p.upPending - 1);
    if (p.upPending > 0) p.upOptions = rollUpOptions(G, p);
    else p.upOptions = [];
    if (emit) emit('upgrade', { id: p.id, x: r2(p.x), y: r2(p.y), key: key, value: p.up[key], color: p.color, name: p.name, isBot: !!p.isBot });
    return true;
  }

  function addXp(G, p, val, emit) {
    if (p.level >= CFG.MAX_LEVEL) { p.xp = Math.min(p.xp + val, XP_NEED[CFG.MAX_LEVEL - 1]); return; }
    p.xp = Math.min(p.xp + val, XP_NEED[CFG.MAX_LEVEL - 1]);
    const nl = levelFromXp(p.xp);
    if (nl > p.level) {
      p.level = nl;
      p.breakPct = Math.max(0, p.breakPct - 18);
      p.upPending = Math.min(4, (p.upPending || 0) + 1);
      p.upOptions = rollUpOptions(G, p);
      if (p.isBot && p.ai) p.ai.upgradeAt = G.time + rr(G, 0.85, 1.35);
      if (emit) emit('levelup', { id: p.id, x: r2(p.x), y: r2(p.y), level: nl, color: p.color, isBot: p.isBot, choices: p.upOptions.slice() });
    }
  }

  function cancelBotWind(p) {
    if (!p) return;
    if (p.windT > 0) { p.windT = 0; p.windMax = 0; p.windDir = p.face; }
  }

  function hitKnight(G, q, amt, nx, ny, force, byId, emit, opts) {
    opts = opts || {};
    if (q.invuln > 0 || q.stocks <= 0) return false;
    if (q.state === 'hang') {
      // Follow-up hit on a knight clinging to the ledge: no second save.
      q.lastHitBy = byId || ''; q.lastHitT = G.time;
      const atkP = byId && G.players[byId];
      if (atkP && atkP.id !== q.id) { atkP.dmgDealt += 12; q.dmgTaken += 12; }
      if (emit) emit('hit', { x: r2(q.x), y: r2(q.y), kind: 'knight', pow: 120, color: q.color, by: byId || '', id: q.id, shield: false, dash: !!opts.dash, level: opts.level || 0, hang: true });
      if (emit) emit('hangBreak', { id: q.id, x: r2(q.x), y: r2(q.y), nx: r3(q.hangX || nx), ny: r3(q.hangY || ny), color: q.color });
      startFall(G, q, q.hangX || nx, q.hangY || ny, emit);
      return true;
    }
    if (q.state !== 'normal') return false;
    // --- Just dodge: a well-timed dash during the strike slips through the hit.
    if (q.dashT > 0.035) {
      if ((q.justDodgeCd || 0) <= 0) {
        q.justDodgeCd = 0.95;
        q.justCounterT = 1.20;
        cancelBotWind(q);
        if (emit) emit('justDodge', {
          id: q.id, x: r2(q.x), y: r2(q.y), color: q.color,
          nx: r3(nx), ny: r3(ny), by: byId || '', level: opts.level || 0,
        });
      }
      return false;
    }
    cancelBotWind(q);
    const prevBreak = q.breakPct || 0;
    q.breakPct = Math.min(CFG.MAX_BREAK, prevBreak + amt);
    const dealt = q.breakPct - prevBreak;
    const atkP = byId && G.players[byId];
    if (atkP && atkP.id !== q.id) { atkP.dmgDealt += amt; q.dmgTaken += amt; }
    // Higher-level knights grow sturdier and are launched less far.
    const knockResist = 1 / (1 + 0.13 * ((q.level || 1) - 1));
    q.kx += nx * force * knockResist;
    q.ky += ny * force * knockResist;
    q.stunT = Math.max(q.stunT, opts.stun != null ? opts.stun : 0.16);
    q.hitT = 0.16;
    q.atkAnim = 0;
    q.dashT = 0;
    q.lastHitBy = byId || '';
    q.lastHitT = G.time;
    // Getting hit stalls a bot's decision for a human-like beat (no instant
    // retaliation), scaled by difficulty.
    if (q.isBot && q.ai) {
      const dc = diffCfg(G);
      q.ai.reactUntil = Math.max(q.ai.reactUntil || 0, G.time + rr(G, dc.reactMin, dc.reactMax));
      q.ai.pauseUntil = Math.max(q.ai.pauseUntil || 0, G.time + rr(G, 0.08, 0.24));
    }
    if (emit) emit('hit', {
      x: r2(q.x), y: r2(q.y), kind: 'knight', pow: Math.round(force), color: q.color,
      by: byId || '', id: q.id, shield: false, dash: !!opts.dash, level: opts.level || 0,
      amt: Math.round(dealt), breakPct: r1(q.breakPct), counter: !!opts.counter,
      nx: r3(nx), ny: r3(ny), qLevel: q.level || 1, stocks: q.stocks,
    });
    return true;
  }

  // 1/3 chance to catch the ledge instead of falling. A hanging knight can be
  // finished off by any follow-up hit; otherwise they climb back in.
  function edgeFall(G, p, dirx, diry, emit) {
    if (p.state !== 'normal') return;
    const m = len(dirx, diry) || 1;
    const nx = dirx / m, ny = diry / m;
    if (rnd(G) < CFG.HANG_CHANCE) startHang(G, p, nx, ny, emit);
    else startFall(G, p, nx, ny, emit);
  }

  function startHang(G, p, nx, ny, emit) {
    p.state = 'hang';
    p.stT = 0;
    p.hangX = nx; p.hangY = ny;
    p.x = nx * (R - 1.2); p.y = ny * (R - 1.2);
    p.kx = 0; p.ky = 0;
    p.face = Math.atan2(ny, nx);
    p.atkAnim = 0; p.dashT = 0; p.stunT = 0; p.invuln = 0; p.moving = false;
    p.breakPct = Math.min(p.breakPct || 0, 60);
    if (emit) emit('hang', { id: p.id, x: r2(p.x), y: r2(p.y), nx: r3(nx), ny: r3(ny), color: p.color, name: p.name, isBot: p.isBot, stocks: p.stocks });
  }

  function startFall(G, p, dirx, diry, emit) {
    if (p.state !== 'normal' && p.state !== 'hang') return;
    p.stocks = Math.max(0, p.stocks - 1);
    const hitBy = (p.lastHitBy && G.players[p.lastHitBy] && G.time - p.lastHitT < 5) ? G.players[p.lastHitBy] : null;
    if (hitBy && hitBy.id !== p.id) hitBy.kos++;
    const launchSpeed = len(p.kx, p.ky);
    p.fallPow = clamp(launchSpeed + 80, 90, 420);
    p.state = 'fall';
    p.stT = 0;
    cancelBotWind(p);
    const fl = len(dirx, diry) || 1;
    p.fallDirX = dirx / fl; p.fallDirY = diry / fl; p.fallBash = false;
    p.kx = dirx * 40 + p.kx * 0.28;
    p.ky = diry * 40 + p.ky * 0.28;
    p.atkAnim = 0; p.dashT = 0; p.invuln = 0; p.stunT = 0; p.windT = 0; p.windMax = 0;
    p.falls++;
    p.breakPct = 0;
    // Last elimination of the match: trigger a brief slow-motion zoom finish.
    if (p.stocks <= 0) {
      G.lastFaller = p.id;
      if (!G.elimOrder.includes(p.id)) G.elimOrder.push(p.id);
      if (!G.finaleShown && G.phase !== 'over') {
        const stillAlive = Object.values(G.players).filter((o) => o.id !== p.id && o.stocks > 0);
        if (stillAlive.length === 1) {
          G.finaleShown = true;
          G.slowT = 0.95;
          if (emit) emit('finalFall', {
            id: p.id, x: r2(p.x), y: r2(p.y), dir: r3(p.fallDirX),
            aliveId: stillAlive[0].id, color: p.color, name: p.name, isBot: !!p.isBot,
          });
        }
      }
    }
    if (emit) emit('fall', { id: p.id, x: r2(p.x), y: r2(p.y), color: p.color, stocks: p.stocks, name: p.name, isBot: p.isBot, pow: Math.round(p.fallPow) });
  }

  function doAttack(G, p, ix, iy, moving, emit, aimDir) {
    const counter = (p.justCounterT || 0) > 0;
    if (counter) p.justCounterT = 0;
    const reach = attackReach(p) + (counter ? 4 : 0);
    const dir = (typeof aimDir === 'number' && isFinite(aimDir)) ? aimDir : (moving ? Math.atan2(iy, ix) : p.face);
    p.face = dir;
    p.atkDir = dir;
    p.atkAnim = 0.2;
    p.atkCd = attackCooldown(p);
    p.atkSeq = (p.atkSeq || 0) + 1;
    emit('slash', { id: p.id, x: r2(p.x), y: r2(p.y), dir: r3(dir), level: p.level, color: p.color, seq: p.atkSeq, counter: counter, aim: aimDir != null });
    const dmg = 1 + Math.floor(p.level / 2);
    const fMul = forceMult(p) * (counter ? 1.15 : 1);

    for (const m of G.monsters) {
      if (m.dead) continue;
      const dx = m.x - p.x, dy = m.y - p.y;
      const d = len(dx, dy);
      if (d > reach + (m.type === 'goblin' ? 7.5 : 6.5)) continue;
      if (d > 13 && Math.abs(angDiff(Math.atan2(dy, dx), dir)) > 1.22) continue;
      const nx = d > 0.01 ? dx / d : Math.cos(dir);
      const ny = d > 0.01 ? dy / d : Math.sin(dir);
      const force = (92 + p.level * 9) * fMul;
      m.kx += nx * force; m.ky += ny * force;
      m.hitT = 0.17;
      m.windup = 0; m.atkCd = Math.max(m.atkCd, 0.75);
      m.lastHitBy = p.id; m.lastHitT = G.time;
      m.hp -= dmg;
      const dead = m.hp <= 0;
      emit('hit', { x: r2(m.x), y: r2(m.y), kind: 'monster', pow: Math.round(force), color: p.color, by: p.id, dead: dead, counter: counter });
      if (dead) killMonster(G, m, p, emit, false);
    }

    for (const q of Object.values(G.players)) {
      if (q.id === p.id || q.stocks <= 0) continue;
      if (q.state !== 'normal' && q.state !== 'hang') continue;
      const dx = q.x - p.x, dy = q.y - p.y;
      const d = len(dx, dy);
      if (d > reach + 6.5) continue;
      if (d > 13 && Math.abs(angDiff(Math.atan2(dy, dx), dir)) > 1.22) continue;
      if (q.invuln > 0) {
        emit('block', { id: q.id, x: r2(q.x), y: r2(q.y), color: q.color });
        continue;
      }
      const nx = d > 0.01 ? dx / d : Math.cos(dir);
      const ny = d > 0.01 ? dy / d : Math.sin(dir);
      const amt = Math.round((7 + p.level * 2) * (counter ? 1.25 : 1));
      const nextBreak = Math.min(CFG.MAX_BREAK, q.breakPct + amt);
      const force = Math.min(360, (90 + nextBreak * 0.52 + p.level * 7.5) * forceMult(p) * (counter ? 1.22 : 1));
      hitKnight(G, q, amt, nx, ny, force, p.id, emit, { counter: counter });
    }
  }

  function doDash(G, p, ix, iy, moving, emit) {
    let dx, dy;
    if (moving) { dx = ix; dy = iy; }
    else { dx = Math.cos(p.face); dy = Math.sin(p.face); }
    const m = len(dx, dy) || 1;
    dx /= m; dy /= m;
    const counter = (p.justCounterT || 0) > 0;
    if (counter) p.justCounterT = 0;
    p.dashCounter = counter;
    p.dashT = CFG.DASH_TIME;
    p.dashCdMax = dashCooldown(p);
    p.dashCd = p.dashCdMax;
    p.dashDirX = dx; p.dashDirY = dy;
    p.dashHits = [];
    p.face = Math.atan2(dy, dx);
    p.atkAnim = 0;
    p.stunT = 0;
    p.kx = dx * CFG.DASH_SPEED;
    p.ky = dy * CFG.DASH_SPEED;
    emit('dash', { id: p.id, x: r2(p.x), y: r2(p.y), dx: r3(dx), dy: r3(dy), color: p.color, level: p.level, cd: r2(p.dashCdMax), counter: counter });
  }

  function dashHits(G, p, emit) {
    for (const m of G.monsters) {
      if (m.dead || p.dashHits.includes(m.id)) continue;
      const dx = m.x - p.x, dy = m.y - p.y, d = len(dx, dy);
      if (d > 16.5) continue;
      p.dashHits.push(m.id);
      const nx = d > 0.01 ? dx / d : p.dashDirX, ny = d > 0.01 ? dy / d : p.dashDirY;
      const force = (150 + p.level * 10) * forceMult(p) * (p.dashCounter ? 1.15 : 1);
      m.kx += nx * force; m.ky += ny * force;
      m.hitT = 0.22; m.windup = 0; m.atkCd = Math.max(m.atkCd, 0.8);
      m.lastHitBy = p.id; m.lastHitT = G.time;
      m.hp -= 2;
      const dead = m.hp <= 0;
      emit('hit', { x: r2(m.x), y: r2(m.y), kind: 'monster', pow: Math.round(force), color: p.color, by: p.id, dead: dead, dash: true, level: p.level, counter: !!p.dashCounter });
      if (dead) killMonster(G, m, p, emit, false);
    }
    for (const q of Object.values(G.players)) {
      if (q.id === p.id || q.stocks <= 0 || p.dashHits.includes(q.id)) continue;
      if (q.state !== 'normal' && q.state !== 'hang') continue;
      const dx = q.x - p.x, dy = q.y - p.y, d = len(dx, dy);
      if (d > 16.5) continue;
      if (q.invuln > 0) {
        if (!p.dashHits.includes('b' + q.id)) {
          p.dashHits.push('b' + q.id);
          emit('block', { id: q.id, x: r2(q.x), y: r2(q.y), color: q.color });
        }
        continue;
      }
      const nx = d > 0.01 ? dx / d : p.dashDirX, ny = d > 0.01 ? dy / d : p.dashDirY;
      const counter = !!p.dashCounter;
      const amt = Math.round((10 + p.level * 2) * (counter ? 1.15 : 1));
      const nextBreak = Math.min(CFG.MAX_BREAK, q.breakPct + amt);
      const force = Math.min(400, (142 + nextBreak * 0.72 + p.level * 9) * forceMult(p) * (counter ? 1.18 : 1));
      const hit = hitKnight(G, q, amt, nx, ny, force, p.id, emit, { stun: 0.24, dash: true, level: p.level, counter: counter });
      if (hit) p.dashHits.push(q.id);
    }
  }

  function triggerSkyfall(G, emit) {
    G.phase = 'skyfall';
    G.time = CFG.RUNE_TIME;
    G.skyfallT = 0;
    emit('shatter', { x: 0, y: 0 });
    for (const p of Object.values(G.players)) {
      if (p.state !== 'normal' || p.stocks <= 0) continue;
      const r = len(p.x, p.y);
      const a = r > 1.5 ? Math.atan2(p.y, p.x) : p.face;
      const force = 252 / (1 + 0.13 * ((p.level || 1) - 1));
      p.kx += Math.cos(a) * force;
      p.ky += Math.sin(a) * force;
      p.stunT = 0.42;
      p.atkAnim = 0;
      p.dashT = 0;
      p.atkCd = Math.max(p.atkCd, 0.35);
      emit('blast', { id: p.id, x: r2(p.x), y: r2(p.y), color: p.color });
    }
    for (const m of G.monsters) {
      if (m.dead) continue;
      const a = Math.atan2(m.y, m.x);
      m.kx += Math.cos(a) * 225;
      m.ky += Math.sin(a) * 225;
      m.hitT = 0.45;
      m.windup = 0;
    }
  }

  function checkGameOver(G, emit) {
    if (G.phase === 'over') return;
    const all = Object.values(G.players);
    const alive = all.filter((p) => p.stocks > 0);
    if (alive.length > 1) return;
    let w = alive[0] || G.players[G.lastFaller] || null;
    if (!w) {
      const ranked = rankPlayers(G);
      w = ranked[0];
    }
    if (!w) return;
    G.phase = 'over';
    G.over = true;
    G.winner = w.id;
    G.overT = 0;
    for (const p of all) {
      p.input.mx = 0; p.input.my = 0; p.input.atk = false; p.input.dash = false;
      if (p.ai) p.ai.next = G.time + 99;
    }
    emit('win', { winner: w.id, name: w.name, color: w.color, isBot: w.isBot });
  }

  function respawnPoint(G, p) {
    const n = Math.max(1, Object.keys(G.players).length);
    p.spawnCount = (p.spawnCount || 0) + 1;
    const a = (p.spawnSlot / n) * Math.PI * 2 + p.spawnCount * 0.85;
    const rad = 7 + ((p.spawnSlot + p.spawnCount) % 3) * 3.5;
    return { x: Math.cos(a) * rad, y: Math.sin(a) * rad };
  }

  const TAU = Math.PI * 2;

  function ensureBotAI(G, p) {
    if (!p.ai) p.ai = newBotAI(p, p.spawnSlot || 0);
    const ai = p.ai;
    if (!ai.personality) ai.personality = BOT_PERSONAS[Math.abs(p.spawnSlot || 0) % BOT_PERSONAS.length];
    if (ai.strafe == null || ai.strafe === 0) ai.strafe = ((p.spawnSlot || 0) % 2) ? 1 : -1;
    if (ai.patrolA == null) ai.patrolA = -Math.PI / 2 + (p.spawnSlot || 0) * 1.3;
    if (ai.orbitA == null) ai.orbitA = (p.spawnSlot || 0) * 1.67;
    if (ai.reactUntil == null) ai.reactUntil = 0;
    if (ai.pauseUntil == null) ai.pauseUntil = 0;
    if (ai.nextAttackThink == null) ai.nextAttackThink = 0;
    if (ai.nextDashThink == null) ai.nextDashThink = 0;
    if (ai.upgradeAt == null) ai.upgradeAt = 0;
    return ai;
  }

  function rimSectorOf(x, y) {
    let a = Math.atan2(y, x) + Math.PI / 2; // sector 0 starts at top
    a = ((a % TAU) + TAU) % TAU;
    return Math.floor(a / (TAU / 8)) % 8;
  }
  function chooseBotUpgrade(G, p) {
    if (!p.upOptions || !p.upOptions.length) return 0;
    const ai = p.ai || {};
    const pref = {
      aggressive: { force: 3, range: 2, atkSpeed: 2, speed: 1, dashCd: 1 },
      vulture: { range: 3, atkSpeed: 2, speed: 2, force: 1, dashCd: 1 },
      growth: { speed: 3, range: 2, force: 1, atkSpeed: 1, dashCd: 1 },
      evasive: { dashCd: 3, speed: 2, speed2: 0, range: 1, force: 1, atkSpeed: 1 },
    }[ai.personality || 'aggressive'] || { range: 1, force: 1, speed: 1, atkSpeed: 1, dashCd: 1 };
    let best = 0, bestW = -1;
    for (let i = 0; i < p.upOptions.length; i++) {
      const w = (pref[p.upOptions[i]] || 1) + rnd(G) * 0.8;
      if (w > bestW) { bestW = w; best = i; }
    }
    return best;
  }

  function updateBotInput(G, p, h, emit) {
    const ai = ensureBotAI(G, p);
    const input = p.input;
    if (p.state !== 'normal' || G.over) {
      p.windT = 0; p.windMax = 0;
      input.mx = 0; input.my = 0; input.atk = false; input.dash = false;
      return;
    }
    const dc = diffCfg(G);
    // Auto-pick level-up build for bots after a short human-like pause.
    if (p.upPending > 0 && p.upOptions && p.upOptions.length && G.time >= (ai.upgradeAt || 0)) {
      applyUpgrade(G, p, chooseBotUpgrade(G, p), emit);
      if (p.upPending > 0) ai.upgradeAt = G.time + rr(G, 0.8, 1.2);
    }

    // --- telegraphed attack windup: sword flashes orange, aim is committed ---
    if (p.windT > 0) {
      p.windT = Math.max(0, p.windT - h);
      input.mx = 0; input.my = 0; input.atk = false; input.dash = false; p.moving = false;
      p.face = p.windDir;
      if (p.stunT > 0.07 || p.hitT > 0.09 || p.dashT > 0 || p.state !== 'normal') {
        p.windT = 0; p.windMax = 0;
        ai.reactUntil = Math.max(ai.reactUntil, G.time + rr(G, dc.reactMin, dc.reactMax) * 0.7);
        return;
      }
      if (p.windT <= 0) {
        const aim = p.windDir;
        if (p.atkCd <= 0 && p.stunT <= 0.05 && G.time >= ai.reactUntil) {
          doAttack(G, p, Math.cos(aim), Math.sin(aim), true, emit, aim);
        }
        p.windMax = 0;
        ai.pauseUntil = G.time + rr(G, dc.postPause * 0.5, dc.postPause + dc.attackPause * 0.35);
      }
      return;
    }
    input.atk = false; input.dash = false;
    if (G.time < ai.pauseUntil) {
      input.mx = 0; input.my = 0;
      return;
    }

    const r = len(p.x, p.y);
    const sky = G.phase === 'skyfall';
    const rune = G.phase === 'rune';
    const sec = rimSectorOf(p.x, p.y);

    // --- choose a target: all knights & monsters are considered equally;
    // other NPCs are lightly preferred so bots brawl each other instead of
    // dog-piling the human, and freshly respawned knights are low priority. ---
    let enemy = null, enemyDist = 1e9, enemyScore = 1e9;
    for (const q of Object.values(G.players)) {
      if (q.id === p.id || q.stocks <= 0) continue;
      if (q.state !== 'normal' && q.state !== 'hang') continue;
      if (q.state === 'normal' && q.invuln > 0) continue;
      const d = len(q.x - p.x, q.y - p.y);
      let seek = dc.enemySeek;
      if (ai.personality === 'growth') seek = sky ? 48 : (q.state === 'hang' ? 38 : 26);
      else if (ai.personality === 'evasive') seek = q.state === 'hang' ? 44 : 34;
      else if (ai.personality === 'vulture') seek = 54;
      else seek = dc.aggroRange + 14;
      if (d > seek) continue;
      if (q.spawnGraceT > 0 && d > 18) continue; // respawn protection lowers target priority
      let score = d;
      if (q.isBot) score -= 8; else score += 8; // bots look for rival bots first
      if (q.spawnGraceT > 0) score += 50;
      if (q.state === 'hang') score -= ai.personality === 'vulture' ? 24 : 13;
      if (ai.personality === 'vulture' || ai.personality === 'aggressive') {
        score -= (q.breakPct || 0) * 0.16;
        if ((q.stocks || 0) <= 1) score -= 8;
      }
      if (ai.personality === 'evasive') score += 10;
      if (ai.targetKind === 'enemy' && ai.targetId === q.id) score -= 6;
      // avoid every bot piling on the exact same rival
      for (const other of Object.values(G.players)) {
        if (other.id === p.id || !other.isBot || !other.ai) continue;
        if (other.ai.targetId === q.id && other.ai.targetKind === 'enemy') score += 5;
      }
      if (score < enemyScore) { enemyScore = score; enemy = q; enemyDist = d; }
    }
    let mon = null, monDist = 1e9;
    for (const m of G.monsters) {
      if (m.dead) continue;
      const d = len(m.x - p.x, m.y - p.y);
      if (d <= dc.monsterSeek && d < monDist) { mon = m; monDist = d; }
    }

    // evasive bots back off when brittle, unless they can finish a hanging foe
    let fleeing = false;
    if (ai.personality === 'evasive' && (p.breakPct || 0) >= dc.fleeBreak && !(enemy && enemy.state === 'hang' && enemyDist < 28)) fleeing = true;

    let tgt = null, kind = '', tdist = 0;
    if (fleeing) {
      tgt = null; kind = 'flee';
    } else if (ai.personality === 'growth') {
      if (enemy && (enemy.state === 'hang' || enemyDist < 16 || (!rune && enemyDist < 30))) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
      else if (mon) { tgt = mon; kind = 'monster'; tdist = monDist; }
      else if (enemy) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
    } else if (ai.personality === 'evasive') {
      if (enemy && enemy.state === 'hang' && enemyDist < 46) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
      else if (enemy && enemyDist < 27 && ((enemy.breakPct || 0) > 42 || (enemy.stocks || 0) <= 1)) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
      else if (mon && monDist < 42) { tgt = mon; kind = 'monster'; tdist = monDist; }
      else if (enemy && enemyDist < 30) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
    } else if (ai.personality === 'vulture') {
      const juicy = enemy && (enemy.state === 'hang' || (enemy.breakPct || 0) >= 38 || (enemy.stocks || 0) <= 1);
      if (juicy) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
      else if (mon && monDist < 34) { tgt = mon; kind = 'monster'; tdist = monDist; }
      else if (enemy) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
    } else { // aggressive
      if (enemy) { tgt = enemy; kind = 'enemy'; tdist = enemyDist; }
      else if (mon) { tgt = mon; kind = 'monster'; tdist = monDist; }
    }

    const tid = tgt ? (kind === 'enemy' ? 'p:' + tgt.id : 'm:' + tgt.id) : (kind === 'flee' ? 'flee' : '');
    if (tid && (ai.targetId !== tid || ai.targetKind !== kind)) {
      ai.targetId = tid; ai.targetKind = kind;
      ai.reactUntil = G.time + rr(G, dc.reactMin, dc.reactMax);
      ai.pauseUntil = Math.max(ai.pauseUntil, G.time + rr(G, 0, 0.08));
    } else if (!tid) {
      ai.targetId = ''; ai.targetKind = '';
    }

    let gx = 0, gy = 0;
    const ox = r > 0.01 ? p.x / r : 0, oy = r > 0.01 ? p.y / r : -1;
    if (kind === 'flee') {
      // run toward a safer inner orbit away from the nearest enemy
      let fx = -p.x, fy = -p.y;
      if (enemy) { fx = p.x - enemy.x; fy = p.y - enemy.y; }
      const fl = len(fx, fy) || 1;
      gx = fx / fl + (-p.y * ai.strafe) * 0.025; gy = fy / fl + (p.x * ai.strafe) * 0.025;
    } else if (tgt) {
      const dx = tgt.x - p.x, dy = tgt.y - p.y;
      const d = tdist || len(dx, dy) || 1;
      const ux = dx / d, uy = dy / d;
      const want = kind === 'enemy' ? (ai.personality === 'evasive' ? 30 : (ai.personality === 'vulture' ? 22 : 21)) : 23;
      if (d > want) { gx = ux; gy = uy; }
      else if (d < want - 7 && ai.personality !== 'aggressive') {
        gx = -ux; gy = -uy;
      } else {
        // strafe around the target; periodically flip direction while orbiting
        gx = -uy * ai.strafe * 0.85 + ux * 0.12;
        gy = ux * ai.strafe * 0.85 + uy * 0.12;
      }
      // human-like micro hesitation / reposition mistakes
      if (G.time >= (ai.nextThink || 0)) {
        ai.nextThink = G.time + rr(G, 0.35, 0.85);
        if (rnd(G) < dc.pauseChance * 0.75) {
          ai.pauseUntil = G.time + rr(G, 0.12, 0.34);
          input.mx = 0; input.my = 0;
          return;
        }
        if (rnd(G) < 0.28) ai.strafe = -ai.strafe;
      }
    } else {
      // patrol around the centre; growth bots drift toward orbs
      if (ai.personality === 'growth' && G.orbs && G.orbs.length) {
        let bestO = null, bo = 58;
        for (const o of G.orbs) {
          if (o.dead) continue;
          const d = len(o.x - p.x, o.y - p.y);
          if (d < bo) { bo = d; bestO = o; }
        }
        if (bestO) {
          gx = bestO.x - p.x; gy = bestO.y - p.y;
        }
      }
      if (!gx && !gy) {
        ai.orbitA += h * 0.55 * ai.strafe;
        const rad = sky ? 27 : (30 + ((p.spawnSlot || 0) % 3) * 6);
        const tx = Math.cos(ai.orbitA) * rad, ty = Math.sin(ai.orbitA) * rad;
        gx = tx - p.x; gy = ty - p.y;
        if (len(gx, gy) < 7) { ai.strafe = -ai.strafe; ai.orbitA += 0.6; }
      }
    }

    // --- edge / collapsed-rim survival, deliberately imperfect ---
    let gl = len(gx, gy);
    if (gl > 1e-4) {
      gx /= gl; gy /= gl;
      const allowRush = tgt && kind === 'enemy' && (tgt.state === 'hang' || (tgt.stocks || 0) <= 1) && tdist < 30 && r < 82;
      let dangerR = sky ? 62 : 999;
      if (sky && G.rim) {
        const curRim = G.rim[sec];
        if (curRim && curRim.state > 0) dangerR = Math.min(dangerR, 52);
        const nextSec = rimSectorOf(p.x + gx * 18, p.y + gy * 18);
        if (G.rim[nextSec] && G.rim[nextSec].state > 0) dangerR = Math.min(dangerR, 46);
      }
      if (sky && r > dangerR && !allowRush) {
        const out = gx * ox + gy * oy;
        if (out > 0) {
          gx -= ox * (out + 0.55);
          gy -= oy * (out + 0.55);
          gl = len(gx, gy) || 1;
          gx /= gl; gy /= gl;
        }
      }
    } else { gx = 0; gy = 0; }

    // --- dash decisions with human-like mistakes ---
    let wantDash = false;
    if (tgt && kind !== 'flee' && p.dashCd <= 0 && p.dashT <= 0 && p.stunT <= 0.09 && G.time >= ai.reactUntil) {
      if (G.time >= (ai.nextDashThink || 0)) {
        ai.nextDashThink = G.time + rr(G, 0.75, 1.45);
        let chance = dc.dashChance;
        if (kind === 'monster') chance *= 0.35;
        if (ai.personality === 'growth') chance *= 0.45;
        if (ai.personality === 'vulture' && (tgt.state === 'hang' || (tgt.breakPct || 0) > 50)) chance *= 1.5;
        if (ai.personality === 'evasive' && fleeing) chance *= 1.4;
        const dd = tdist || len(tgt.x - p.x, tgt.y - p.y);
        if (dd > 18 && dd < 46 && rnd(G) < chance) {
          wantDash = true;
          if (rnd(G) < dc.dashMistake) {
            // misjudged tackle: wrong angle (avoid simply suiciding over the edge)
            const a0 = Math.atan2(gy, gx) + (rnd(G) < 0.5 ? -1 : 1) * rr(G, 1.1, 2.2);
            gx = Math.cos(a0); gy = Math.sin(a0);
            if (sky && r > 58) { gx *= -0.5; gy *= -0.5; }
          }
        }
      }
    }

    input.mx = gx; input.my = gy;

    // --- start telegraphed attack when in reach and reaction delay has passed ---
    if (tgt && kind !== 'flee' && p.atkCd <= 0 && p.stunT <= 0.05 && G.time >= ai.reactUntil && G.time >= ai.pauseUntil) {
      const dd = tdist || len(tgt.x - p.x, tgt.y - p.y);
      const atkRange = kind === 'enemy' ? 25.5 : 25;
      if (dd <= atkRange && !wantDash) {
        if (G.time >= (ai.nextAttackThink || 0)) {
          ai.nextAttackThink = G.time + rr(G, 0.08, 0.18);
          if (rnd(G) < dc.attackReadiness || (kind === 'enemy' && tgt.state === 'hang')) {
            const baseAim = Math.atan2(tgt.y - p.y, tgt.x - p.x);
            const finisher = kind === 'enemy' && tgt.state === 'hang';
            // deliberate whiff every now and then, even in range; ledge finishers commit cleanly
            const doWhiff = !finisher && rnd(G) < dc.whiff;
            const aimErr = dc.aimError * (finisher ? 0.22 : 1);
            let aim = baseAim + rr(G, -aimErr, aimErr);
            if (doWhiff) {
              const side = rnd(G) < 0.5 ? -1 : 1;
              aim = baseAim + side * rr(G, 1.4, 2.05);
            }
            const dur = dc.windup * rr(G, 0.9, 1.14);
            p.windT = dur; p.windMax = dur; p.windDir = aim; p.face = aim;
            ai.windWhiff = doWhiff;
            input.mx = 0; input.my = 0; input.atk = false; input.dash = false; p.moving = false;
            if (emit) emit('botWind', { id: p.id, x: r2(p.x), y: r2(p.y), dir: r3(aim), dur: r2(dur), color: p.color, level: p.level });
            return;
          }
        }
      }
    }

    // A delayed dash only fires once the reaction window has elapsed.
    if (wantDash && G.time >= ai.reactUntil) input.dash = true;
  }

  function updatePlayer(G, p, h, emit) {
    // timers that always tick
    p.invuln = Math.max(0, p.invuln - h);
    p.hitT = Math.max(0, p.hitT - h);
    p.atkAnim = Math.max(0, p.atkAnim - h);
    p.atkCd = Math.max(0, p.atkCd - h);
    p.dashCd = Math.max(0, p.dashCd - h);
    p.stunT = Math.max(0, p.stunT - h);
    p.justDodgeCd = Math.max(0, (p.justDodgeCd || 0) - h);
    p.justCounterT = Math.max(0, (p.justCounterT || 0) - h);
    p.spawnGraceT = Math.max(0, (p.spawnGraceT || 0) - h);
    if (p.stocks > 0) p.surviveT = (p.surviveT || 0) + h;

    // Human build choice (host local or network guest input).
    if (!p.isBot && p.upPending > 0 && p.upOptions && p.upOptions.length &&
        p.input.upPick != null && p.input.upPick >= 0 &&
        (p.input.upPickSeq | 0) > (p.input.lastUpPickSeq | 0)) {
      p.input.lastUpPickSeq = p.input.upPickSeq | 0;
      applyUpgrade(G, p, clamp(p.input.upPick | 0, 0, p.upOptions.length - 1), emit);
    }

    if (p.isBot) updateBotInput(G, p, h, emit);
    if (p.state === 'eliminated') { p.moving = false; return; }

    if (p.state === 'hang') {
      p.stT += h;
      p.moving = false;
      const nx = p.hangX || Math.cos(p.face), ny = p.hangY || Math.sin(p.face);
      p.x = nx * (R - 1.2); p.y = ny * (R - 1.2);
      p.kx = 0; p.ky = 0;
      if (p.stT >= CFG.HANG_TIME) {
        p.state = 'climb'; p.stT = 0;
        emit('climb', { id: p.id, x: r2(p.x), y: r2(p.y), nx: r3(nx), ny: r3(ny), color: p.color, name: p.name, isBot: p.isBot });
      }
      return;
    }
    if (p.state === 'climb') {
      p.stT += h;
      p.moving = false;
      const nx = p.hangX || Math.cos(p.face), ny = p.hangY || Math.sin(p.face);
      const pr = clamp(p.stT / CFG.CLIMB_TIME, 0, 1);
      const rr = R - 1.2 - 16.3 * pr;
      p.x = nx * rr; p.y = ny * rr;
      p.kx = 0; p.ky = 0;
      if (p.stT >= CFG.CLIMB_TIME) {
        p.x = nx * (R - 17.5); p.y = ny * (R - 17.5);
        p.state = 'normal'; p.stT = 0; p.invuln = Math.max(p.invuln, 1.15); p.stunT = 0;
        p.atkCd = 0.15; p.dashCd = Math.max(p.dashCd, 0.2); p.breakPct = Math.min(p.breakPct || 0, 45);
        emit('recover', { id: p.id, x: r2(p.x), y: r2(p.y), color: p.color, name: p.name, isBot: p.isBot });
      }
      return;
    }

    if (p.state === 'fall') {
      p.stT += h;
      p.moving = false;
      p.x += p.kx * h;
      p.y += p.ky * h;
      p.kx *= Math.exp(-1.2 * h);
      p.ky *= Math.exp(-1.2 * h);
      if (!p.fallBash && p.stT >= CFG.FALL_BASH) {
        p.fallBash = true;
        emit('bash', { id: p.id, x: r2(p.x), y: r2(p.y), dx: r3(p.fallDirX || 0), dy: r3(p.fallDirY || 0), color: p.color, name: p.name, isBot: p.isBot, pow: r1(p.fallPow || 120) });
      }
      if (p.stT >= CFG.FALL_TIME) {
        if (p.stocks > 0) {
          const sp = respawnPoint(G, p);
          p.x = sp.x; p.y = sp.y; p.kx = 0; p.ky = 0;
          p.state = 'circle'; p.stT = 0; p.atkAnim = 0; p.dashT = 0; p.moving = false;
          emit('circle', { id: p.id, x: r2(p.x), y: r2(p.y), color: p.color });
        } else {
          p.state = 'eliminated'; p.stT = 0; p.kx = 0; p.ky = 0;
          emit('elim', { id: p.id, name: p.name, color: p.color, isBot: p.isBot });
        }
      }
      return;
    }
    if (p.state === 'circle') {
      p.stT += h;
      p.moving = false;
      if (p.stT >= CFG.CIRCLE_TIME) {
        p.state = 'drop'; p.stT = 0;
        emit('dropStart', { id: p.id, x: r2(p.x), y: r2(p.y), color: p.color });
      }
      return;
    }
    if (p.state === 'drop') {
      p.stT += h;
      p.moving = false;
      if (p.stT >= CFG.DROP_TIME) {
        p.state = 'normal'; p.stT = 0;
        p.invuln = CFG.INVULN; p.breakPct = 0; p.stunT = 0; p.spawnGraceT = 6.0;
        p.atkCd = 0.12; p.dashCd = 0.25; p.dashT = 0; p.kx = 0; p.ky = 0; p.justCounterT = 0; p.windT = 0;
        emit('land', { id: p.id, x: r2(p.x), y: r2(p.y), color: p.color, name: p.name });
        emit('shieldOn', { id: p.id, x: r2(p.x), y: r2(p.y), color: p.color });
      }
      return;
    }

    // --- normal state ---
    let ix = Number(p.input.mx) || 0;
    let iy = Number(p.input.my) || 0;
    if (G.over) { ix = 0; iy = 0; }
    let im = len(ix, iy);
    if (im > 1) { ix /= im; iy /= im; im = 1; }
    const moving = im > 0.16;
    const atkSeq = (p.input.atkSeq | 0);
    const dashSeq = (p.input.dashSeq | 0);
    const wantAtk = !G.over && (!!p.input.atk || atkSeq > (p.input.lastAtkSeq | 0));
    const wantDash = !G.over && (!!p.input.dash || dashSeq > (p.input.lastDashSeq | 0));
    if (atkSeq > (p.input.lastAtkSeq | 0)) p.input.lastAtkSeq = atkSeq;
    if (dashSeq > (p.input.lastDashSeq | 0)) p.input.lastDashSeq = dashSeq;

    let aimIn = null;
    if (p.input.aim != null && p.input.aim !== '' && isFinite(Number(p.input.aim))) aimIn = Number(p.input.aim);
    if (wantAtk && p.atkCd <= 0 && p.stunT <= 0.05) doAttack(G, p, ix, iy, moving, emit, aimIn);
    if (wantDash && p.dashCd <= 0 && p.stunT <= 0.09 && p.dashT <= 0) doDash(G, p, ix, iy, moving, emit);

    let inDash = false;
    if (p.dashT > 0) {
      inDash = true;
      p.kx = p.dashDirX * CFG.DASH_SPEED;
      p.ky = p.dashDirY * CFG.DASH_SPEED;
      dashHits(G, p, emit);
      p.dashT = Math.max(0, p.dashT - h);
      if (p.dashT <= 0) {
        // keep a little exit momentum, but most of the burst is spent
        p.kx *= 0.3; p.ky *= 0.3;
      }
    }

    const slow = p.stunT > 0 ? 0.25 : 1;
    const speed = moveSpeed(p) * slow;
    let mvx = 0, mvy = 0;
    if (moving && !inDash) {
      mvx = ix * speed; mvy = iy * speed;
      if (p.atkAnim <= 0.08) p.face = Math.atan2(iy, ix);
      p.walkT += speed * h;
    }
    p.moving = moving && !inDash;
    p.x += (mvx + p.kx) * h;
    p.y += (mvy + p.ky) * h;
    // The rune fence is a hard wall during the opening phase; afterwards the
    // same knockback that pushes you around can carry you over the rim.
    const r = len(p.x, p.y);
    if (G.phase === 'rune' || G.over) {
      const lim = (G.over ? R + 8 : R - 9);
      if (r > lim) {
        const nx = p.x / r, ny = p.y / r;
        p.x = nx * lim; p.y = ny * lim;
        const out = p.kx * nx + p.ky * ny;
        if (out > 0) { p.kx -= nx * out * 1.18; p.ky -= ny * out * 1.18; }
      }
    } else if (r > R + 0.5) {
      edgeFall(G, p, p.x / r, p.y / r, emit);
      return;
    }
    if (G.phase === 'skyfall' && !G.over && G.rim && G.rim.length) {
      const rr0 = len(p.x, p.y);
      const rs = G.rim[rimSectorOf(p.x, p.y)];
      if (rs && rs.state === 2 && rr0 > R - 14) {
        edgeFall(G, p, p.x / (rr0 || 1), p.y / (rr0 || 1), emit);
        return;
      }
    }
    const kf = inDash ? 1.2 : CFG.KNOCK_FRICTION;
    p.kx *= Math.exp(-kf * h);
    p.ky *= Math.exp(-kf * h);
    if (p.breakPct > 0 && G.time - p.lastHitT > 3.0) {
      p.breakPct = Math.max(0, p.breakPct - 2.6 * h);
    }
  }

  function resolveKnightOverlap(G) {
    const list = Object.values(G.players).filter((p) => p.state === 'normal' && p.stocks > 0);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = len(dx, dy);
        const min = 10;
        if (d > 0.001 && d < min) {
          const push = (min - d) * 0.5;
          const nx = dx / d, ny = dy / d;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
        }
      }
    }
  }

  function updateMonster(G, m, h, emit) {
    if (m.dead) return;
    m.hitT = Math.max(0, m.hitT - h);
    m.atkCd = Math.max(0, m.atkCd - h);
    m.wob += h * 5;

    // knockback carried by the rune break or weapons
    m.x += m.kx * h; m.y += m.ky * h;
    m.kx *= Math.exp(-5.4 * h);
    m.ky *= Math.exp(-5.4 * h);
    const r = len(m.x, m.y);
    if (G.phase === 'rune') {
      const lim = R - 5;
      if (r > lim) {
        m.x = (m.x / r) * lim; m.y = (m.y / r) * lim;
        m.kx *= 0.2; m.ky *= 0.2;
      }
    } else if (!G.over && r > R + 2) {
      killMonster(G, m, null, emit, true);
      return;
    }
    if (m.hitT > 0) { m.windup = 0; return; }
    if (G.over) return;

    const tgt = nearestNormalPlayer(G, m.x, m.y, 500, { includeHang: true });
    if (!tgt) return;
    let dx = tgt.x - m.x, dy = tgt.y - m.y, d = len(dx, dy);
    const nx = d > 0.01 ? dx / d : 1, ny = d > 0.01 ? dy / d : 0;

    if (m.type === 'slime') {
      m.face = Math.atan2(dy, dx);
      const sp = (m.hp <= 1 ? 27 : 22.5);
      m.x += nx * sp * h; m.y += ny * sp * h;
      if (d < 14.5 && m.atkCd <= 0) {
        if (tgt.invuln <= 0) {
          hitKnight(G, tgt, 4, nx, ny, 84, '', emit, { stun: 0.14 });
          m.kx -= nx * 26; m.ky -= ny * 26;
        } else {
          emit('block', { id: tgt.id, x: r2(tgt.x), y: r2(tgt.y), color: tgt.color });
        }
        m.atkCd = 1.25;
        emit('mattack', { type: 'slime', x: r2(m.x), y: r2(m.y), dir: r3(m.face) });
      }
      return;
    }

    // goblin spear windup -> thrust
    if (m.windup > 0) {
      m.windup -= h;
      m.face = m.windDir;
      if (m.windup <= 0) {
        m.windup = 0;
        dx = tgt.x - m.x; dy = tgt.y - m.y; d = len(dx, dy);
        const ang = Math.atan2(dy, dx);
        const inCone = d < 34 && (d < 14 || Math.abs(angDiff(ang, m.windDir)) < 0.58);
        if (inCone && tgt.invuln <= 0) {
          hitKnight(G, tgt, 7, Math.cos(m.windDir), Math.sin(m.windDir), 120, '', emit, { stun: 0.2 });
        } else if (inCone && tgt.invuln > 0) {
          emit('block', { id: tgt.id, x: r2(tgt.x), y: r2(tgt.y), color: tgt.color });
        }
        m.atkCd = 1.7;
        emit('goblinThrust', { id: m.id, x: r2(m.x), y: r2(m.y), dir: r3(m.windDir), hit: inCone });
      }
      return;
    }

    m.face = Math.atan2(dy, dx);
    if (d < 32 && m.atkCd <= 0) {
      m.windDir = Math.atan2(dy, dx);
      m.face = m.windDir;
      m.windup = 0.42;
      emit('goblinWind', { id: m.id, x: r2(m.x), y: r2(m.y), dir: r3(m.windDir) });
      return;
    }
    if (d > 25) {
      const sp = 26;
      m.x += nx * sp * h; m.y += ny * sp * h;
    }
  }

  function updateOrb(G, o, h, emit) {
    if (o.dead) return;
    o.age += h;
    if (o.age > 14) { o.dead = true; return; }
    o.x += o.kx * h; o.y += o.ky * h;
    o.kx *= Math.exp(-4.0 * h); o.ky *= Math.exp(-4.0 * h);
    if (o.age < 0.28) return;
    const p = nearestNormalPlayer(G, o.x, o.y, 46);
    if (!p) return;
    const dx = p.x - o.x, dy = p.y - o.y;
    const d = len(dx, dy);
    if (d < 0.01) return;
    const sp = 96 + Math.min(80, o.age * 55);
    if (d < 8.5) {
      o.dead = true;
      emit('orb', { id: o.id, x: r2(o.x), y: r2(o.y), val: o.val, by: p.id, color: p.color, kind: o.kind });
      addXp(G, p, o.val, emit);
      return;
    }
    o.x += (dx / d) * Math.min(sp * h, d);
    o.y += (dy / d) * Math.min(sp * h, d);
  }

  const RIM_ORDER = [0, 4, 2, 6, 1, 5, 3, 7];
  const RIM_START = 10;
  const RIM_WARN = 2.7;

  function updateRim(G, h, emit) {
    if (G.phase !== 'skyfall' || G.over) return;
    if (!G.rim || !G.rim.length) return;
    if (!G.rimStarted) {
      if (G.skyfallT < RIM_START) return;
      const alive = Object.values(G.players).filter((p) => p.stocks > 0).length;
      if (alive < 2) return;
      G.rimStarted = true;
      G.rimNext = 0;
      G.rimTimer = 0;
    }
    // countdown / collapse active warning
    let activeIdx = -1;
    for (let i = 0; i < G.rim.length; i++) {
      const r = G.rim[i];
      if (r.state === 1) {
        r.t += h;
        activeIdx = i;
        if (r.t >= r.dur) {
          r.state = 2; r.t = 0;
          const mid = -Math.PI / 2 + (r.sector + 0.5) * (TAU / 8);
          const cx = Math.cos(mid) * R * 0.84, cy = Math.sin(mid) * R * 0.84;
          if (emit) emit('rimCollapse', { sector: r.sector, x: r2(cx), y: r2(cy), dir: r3(mid), color: '#ff7a4a' });
          // knights standing on the collapsing lip lose their footing
          for (const p of Object.values(G.players)) {
            if (p.stocks <= 0 || p.state !== 'normal') continue;
            const pr = len(p.x, p.y);
            if (pr > R * 0.80 && rimSectorOf(p.x, p.y) === r.sector) {
              if (pr > 0.01) edgeFall(G, p, p.x / pr, p.y / pr, emit);
            } else if (pr > R * 0.90 && rimSectorOf(p.x, p.y) === r.sector) {
              if (pr > 0.01) edgeFall(G, p, p.x / pr, p.y / pr, emit);
            }
          }
          for (const m of G.monsters) {
            if (m.dead) continue;
            const mr = len(m.x, m.y);
            if (mr > R * 0.78 && rimSectorOf(m.x, m.y) === r.sector) killMonster(G, m, null, emit, true);
          }
          G.rimTimer = 1.65;
        }
      }
    }
    if (activeIdx >= 0) return;
    if (G.rimTimer > 0) { G.rimTimer = Math.max(0, G.rimTimer - h); return; }
    if (G.rimNext >= RIM_ORDER.length) return;
    // start the next warning sector
    const sec = RIM_ORDER[G.rimNext++];
    const r = G.rim[sec];
    if (!r || r.state !== 0) return;
    r.state = 1; r.t = 0; r.dur = RIM_WARN; r.sector = sec;
    const mid = -Math.PI / 2 + (sec + 0.5) * (TAU / 8);
    if (emit) emit('rimWarn', { sector: sec, x: r2(Math.cos(mid) * R * 0.86), y: r2(Math.sin(mid) * R * 0.86), dir: r3(mid), dur: RIM_WARN });
  }

  function stepOnce(G, h, emit) {
    if (G.phase === 'over') {
      G.overT += h;
    } else {
      G.time += h;
      if (G.phase === 'skyfall') G.skyfallT += h;
      if (G.phase === 'rune' && G.time >= CFG.RUNE_TIME) triggerSkyfall(G, emit);
      updateRim(G, h, emit);
    }

    // spawn wave
    if (G.phase !== 'over') {
      G.spawnT -= h;
      const maxMon = G.phase === 'rune' ? 7 : 5;
      if (G.spawnT <= 0 && G.monsters.length < maxMon) {
        let gobChance;
        if (G.phase === 'rune') gobChance = G.time < 12 ? 0.24 : 0.48;
        else gobChance = 0.42;
        const type = rnd(G) < gobChance ? 'goblin' : 'slime';
        spawnMonster(G, type, emit);
        G.spawnT = G.phase === 'rune' ? rr(G, 0.8, 1.15) : rr(G, 1.9, 2.6);
      }
    }

    const players = Object.values(G.players);
    for (const p of players) updatePlayer(G, p, h, emit);
    resolveKnightOverlap(G);
    // After separation, a player nudged past the rim still has to fall.
    for (const p of players) {
      if (p.state === 'normal' && p.stocks > 0 && G.phase === 'skyfall' && !G.over) {
        const r = len(p.x, p.y);
        if (r > R + 0.5) edgeFall(G, p, p.x / r, p.y / r, emit);
      }
    }

    for (const m of G.monsters) updateMonster(G, m, h, emit);
    for (const o of G.orbs) updateOrb(G, o, h, emit);

    checkGameOver(G, emit);

    // compact dead entities
    if (G.monsters.some((m) => m.dead)) G.monsters = G.monsters.filter((m) => !m.dead);
    if (G.orbs.some((o) => o.dead)) G.orbs = G.orbs.filter((o) => !o.dead);
  }

  function step(G, dt, emit) {
    if (G.paused) return;
    const realDt = clamp(Number(dt) || 0, 0, 0.08);
    let simDt = realDt;
    if (G.slowT > 0) {
      G.slowT = Math.max(0, G.slowT - realDt);
      simDt = realDt * 0.32; // dramatic slow-motion finish for the final KO
    }
    let rem = simDt;
    let guard = 0;
    while (rem > 1e-5 && guard++ < 4) {
      const h = Math.min(rem, 1 / 30);
      stepOnce(G, h, emit || noop);
      rem -= h;
    }
  }

  function noop() {}

  function snapPlayer(p) {
    return {
      id: p.id, name: p.name, color: p.color, isBot: !!p.isBot,
      x: r2(p.x), y: r2(p.y), face: r3(p.face),
      fallDirX: r3(p.fallDirX || 0), fallDirY: r3(p.fallDirY || 0), fallPow: r1(p.fallPow || 0),
      state: p.state, stT: r2(p.stT), invuln: r2(p.invuln),
      breakPct: r1(p.breakPct), stocks: p.stocks, level: p.level, xp: p.xp,
      kills: p.kills, kos: p.kos, falls: p.falls,
      dmgDealt: Math.round(p.dmgDealt || 0), dmgTaken: Math.round(p.dmgTaken || 0), surviveT: r1(p.surviveT || 0),
      up: { range: (p.up && p.up.range) || 0, force: (p.up && p.up.force) || 0, speed: (p.up && p.up.speed) || 0, atkSpeed: (p.up && p.up.atkSpeed) || 0, dashCd: (p.up && p.up.dashCd) || 0 },
      upPending: p.upPending | 0, upOptions: (p.upOptions || []).slice(0, 3),
      atkAnim: r2(p.atkAnim), atkDir: r3(p.atkDir), atkSeq: p.atkSeq | 0,
      dashT: r2(p.dashT), dashCd: r2(p.dashCd), dashCdMax: r2(p.dashCdMax || dashCooldown(p)),
      dashDirX: r2(p.dashDirX), dashDirY: r2(p.dashDirY),
      windT: r2(p.windT || 0), windMax: r2(p.windMax || 0), windDir: r3(p.windDir || 0),
      justCounterT: r2(p.justCounterT || 0), spawnGraceT: r2(p.spawnGraceT || 0),
      stunT: r2(p.stunT), hitT: r2(p.hitT), walkT: r2(p.walkT),
      moving: !!p.moving, spawnSlot: p.spawnSlot,
    };
  }

  function snapshot(G) {
    const players = {};
    for (const id of G.playerOrder) {
      if (G.players[id]) players[id] = snapPlayer(G.players[id]);
    }
    return {
      v: 1,
      seed: G.seed,
      time: r2(G.time),
      phase: G.phase,
      paused: !!G.paused,
      overT: r2(G.overT),
      winner: G.winner,
      difficulty: G.difficulty || 'normal',
      slowT: r2(G.slowT || 0),
      rim: (G.rim || []).map((r) => ({ st: r.state | 0, p: r.state === 1 ? r3(clamp(r.t / (r.dur || 1), 0, 1)) : 0 })),
      skyfallT: r2(G.skyfallT),
      playerOrder: G.playerOrder.slice(),
      players: players,
      monsters: G.monsters.filter((m) => !m.dead).map((m) => ({
        id: m.id, type: m.type, x: r2(m.x), y: r2(m.y), face: r3(m.face),
        hp: m.hp, maxHp: m.maxHp, hitT: r2(m.hitT), atkCd: r2(m.atkCd),
        windup: r2(m.windup), windDir: r3(m.windDir), wob: r2(m.wob), lastHitT: r2(m.lastHitT),
      })),
      orbs: G.orbs.filter((o) => !o.dead).map((o) => ({
        id: o.id, x: r2(o.x), y: r2(o.y), val: o.val, age: r2(o.age), kind: o.kind, wob: r2(o.wob),
      })),
      elimOrder: G.elimOrder.slice(),
      lastFaller: G.lastFaller,
    };
  }

  function rankPlayers(G) {
    const all = Object.values(G.players);
    const order = {};
    G.playerOrder.forEach((id, i) => { order[id] = i; });
    return all.slice().sort((a, b) => {
      if (G.winner) {
        if (a.id === G.winner) return -1;
        if (b.id === G.winner) return 1;
      }
      if (b.stocks !== a.stocks) return b.stocks - a.stocks;
      if (b.kos !== a.kos) return b.kos - a.kos;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.level !== a.level) return b.level - a.level;
      return (order[a.id] || 0) - (order[b.id] || 0);
    });
  }

  // validate an incoming input message from a guest (host side)
  function addPlayer(G, rawSpec) {
    const raw = rawSpec || {};
    const id = String(raw.id || ('p' + Date.now()));
    if (G.players[id]) return G.players[id];
    const name = String(raw.name != null ? raw.name : '騎士').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 10) || '騎士';
    const used = new Set(Object.values(G.players).map((p) => p.color));
    let c = Number.isInteger(raw.color) && raw.color >= 0 && raw.color <= 5 && !used.has(raw.color) ? raw.color : -1;
    if (c < 0) for (let k = 0; k < 6; k++) { if (!used.has(k)) { c = k; break; } }
    if (c < 0) c = 0;
    const idx = G.playerOrder.length;
    const spec = { id: id, name: name, color: c, isBot: false };
    const p = makePlayer(G, spec, idx, idx + 2);
    const a = idx * 2.399963;
    p.x = Math.cos(a) * 12; p.y = Math.sin(a) * 12; p.face = a + Math.PI;
    p.invuln = 2.2; p.stocks = CFG.STOCKS; p.state = 'normal'; p.stT = 0; p.falls = 0; p.kos = 0; p.kills = 0;
    G.players[p.id] = p;
    G.playerOrder.push(p.id);
    return p;
  }

  function removePlayer(G, id) {
    if (!G.players[id] || G.phase === 'over') return false;
    delete G.players[id];
    G.playerOrder = G.playerOrder.filter((x) => x !== id);
    G.elimOrder = G.elimOrder.filter((x) => x !== id);
    if (G.lastFaller === id) G.lastFaller = '';
    return true;
  }

  function sanitizeInput(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const mx = Number(raw.mx), my = Number(raw.my);
    const atkSeq = Number(raw.atkSeq), dashSeq = Number(raw.dashSeq);
    const aim = Number(raw.aim), upPick = Number(raw.upPick), upPickSeq = Number(raw.upPickSeq);
    return {
      mx: Number.isFinite(mx) ? clamp(mx, -1, 1) : 0,
      my: Number.isFinite(my) ? clamp(my, -1, 1) : 0,
      atk: !!raw.atk,
      dash: !!raw.dash,
      atkSeq: Number.isFinite(atkSeq) ? clamp(Math.floor(atkSeq), 0, 1e9) : 0,
      dashSeq: Number.isFinite(dashSeq) ? clamp(Math.floor(dashSeq), 0, 1e9) : 0,
      aim: raw.aim != null && Number.isFinite(aim) ? clamp(aim, -Math.PI * 2, Math.PI * 2) : null,
      upPick: Number.isFinite(upPick) ? clamp(Math.floor(upPick), -1, 2) : -1,
      upPickSeq: Number.isFinite(upPickSeq) ? clamp(Math.floor(upPickSeq), 0, 1e9) : 0,
    };
  }

  window.GAME = {
    CFG: CFG,
    XP_NEED: XP_NEED,
    BOT_NAMES: BOT_NAMES,
    DIFFICULTIES: DIFFICULTIES,
    UPGRADES: UPGRADES,
    normalizeDifficulty: normalizeDifficulty,
    moveSpeed: moveSpeed,
    attackReach: attackReach,
    attackCooldown: attackCooldown,
    dashCooldown: dashCooldown,
    createMatch: createMatch,
    step: step,
    snapshot: snapshot,
    rankPlayers: rankPlayers,
    levelFromXp: levelFromXp,
    levelProgress: levelProgress,
    xpText: xpText,
    sanitizeInput: sanitizeInput,
    addPlayer: addPlayer,
    removePlayer: removePlayer,
    startFall: startFall,
    // exposed for tests/debug only
    _debug: {
      addXp: addXp,
      triggerSkyfall: triggerSkyfall,
      spawnMonster: spawnMonster,
      startHang: startHang,
      edgeFall: edgeFall,
      rnd: rnd,
      rr: rr,
      len: len,
    },
  };
})();
