/* =============================================================================
   夜明けまでの魔法使い — ゲームロジック（純粋・DOM / WebGL 非依存）
   Node からも require できる。描画・入力・音はここに持ち込まない。
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameLogic = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  // チートモード用の任意倍率（通常プレイでは s.cheats が無いので既定値）
  const ch = (s, k, d) => (s.cheats && s.cheats[k] != null ? s.cheats[k] : d);

  /* ------------------------------------------------------------------ 設定 */
  const CFG = {
    W: 960,
    H: 1280,
    BOUNDS: { x0: 46, x1: 914, y0: 58, y1: 1228 },
    START: { x: 480, y: 704 },

    ROUND: 180,
    BOSS_T: 132,
    DAWN_T: 180,
    CLEAR_DELAY: 2.3,

    PLAYER: {
      hp: 6, maxHpCap: 8,
      speed: 78, pickup: 34,
      atkCd: 0.62, range: 172, projSpeed: 195,
      hurtR: 6, invuln: 1.15,
      spiritHitR: 9,
    },

    // 火球：威力と連弾数
    FIRE_DMG: [0, 11, 15, 20, 25, 31],
    FIRE_CD: [0, 0.62, 0.60, 0.58, 0.55, 0.52],
    FIRE_SHOTS: [0, 1, 1, 2, 2, 3],

    // 氷結：移動速度低下
    SLOW_FACT: [0, 0.25, 0.32, 0.39, 0.46, 0.53],
    SLOW_TIME: [0, 1.6, 1.8, 2.0, 2.2, 2.4],

    // 雷撃：連鎖
    BOLT_CD: [0, 2.7, 2.4, 2.2, 2.0, 1.8],
    BOLT_DMG: [0, 10, 14, 18, 23, 29],
    BOLT_HITS: [0, 2, 3, 4, 5, 6],
    BOLT_RANGE: 138,
    BOLT_JUMP: 66,

    // 精霊：旋回
    SPIRIT_COUNT: [0, 1, 2, 2, 3, 3],
    SPIRIT_DMG: [0, 7, 9, 12, 16, 21],
    SPIRIT_R: [0, 38, 41, 44, 47, 50],
    SPIRIT_SPEED: [0, 2.2, 2.35, 2.6, 2.75, 3.0],
    SPIRIT_CD: 0.55,

    // 魔法陣：足元付近に設置し、数秒後に範囲攻撃
    RUNE_CD: [0, 5.2, 4.9, 4.6, 4.2, 3.8],
    RUNE_DMG: [0, 28, 36, 44, 54, 66],
    RUNE_R: [0, 40, 43, 46, 49, 54],
    RUNE_FUSE: [0, 2.0, 1.9, 1.8, 1.7, 1.6],
    RUNE_COUNT: [0, 1, 1, 2, 2, 3],
    RUNE_RANGE: 132,
    RUNE_MAX: 14,

    // バリア：クールタイムごとに張る防御結界（ダメージを肩代わり）
    BARRIER_CD: [0, 10.5, 9.8, 9.0, 8.0, 7.0],
    BARRIER_DUR: [0, 4.0, 4.5, 5.0, 5.5, 6.0],
    BARRIER_HP: [0, 2, 3, 4, 6, 8],
    BARRIER_START: 1.8,

    // ホーミング魔法：曲線を描いて敵を貫通し、飛距離で減衰する虹の魔弾
    HOMING_CD: [0, 2.65, 2.48, 2.32, 2.15, 1.98],
    HOMING_DMG: [0, 18, 23, 29, 36, 44],
    HOMING_COUNT: [0, 1, 2, 3, 4, 6],
    HOMING_DIST: [0, 190, 230, 275, 320, 370],
    HOMING_FALL: [0, 0.36, 0.44, 0.52, 0.62, 0.74],
    HOMING_SPEED: 168,
    HOMING_RANGE: 236,
    HOMING_SEEK: 156,
    HOMING_CURVE: 0.34,
    HOMING_R: 5,
    HOMING_START: 1.15,
    HOMING_TRAIL: 18,

    // 俊足
    SWIFT_MULT: [1, 1.12, 1.24, 1.36, 1.48, 1.60],
    // 吸引
    MAGNET_MULT: [1, 1.38, 1.80, 2.25, 2.75, 3.35],

    SKILL_CAP: 5,
    ENEMY_CAP: 76,
    ENEMY_CAP_BOSS: 42,
    BULLET_CAP: 90,
    CRYSTAL_CAP: 130,
    FX_CAP: 190,
    BOSS_HP: 1280,
    HEART_DROP_CHANCE: 0.028,
    HEART_PITY: 34,
  };

  const ETYPES = {
    slime:  { name: '月影スライム', hp: 14,  speed: 33, dmg: 1, r: 7,  xp: 1, score: 10,  frames: 2, fps: 5,  size: 18 },
    bat:    { name: '夜羽コウモリ', hp: 10,  speed: 52, dmg: 1, r: 6,  xp: 1, score: 12,  frames: 3, fps: 10, size: 16 },
    wisp:   { name: '鬼火',         hp: 18,  speed: 36, dmg: 1, r: 7,  xp: 2, score: 18,  frames: 3, fps: 8,  size: 18 },
    wolf:   { name: '影狼',         hp: 28,  speed: 62, dmg: 2, r: 8,  xp: 2, score: 26,  frames: 2, fps: 9,  size: 22 },
    thorn:  { name: '茨の小鬼',     hp: 42,  speed: 32, dmg: 1, r: 8,  xp: 3, score: 30,  frames: 2, fps: 5,  size: 24 },
    wraith: { name: '夜霧の霊',     hp: 30,  speed: 46, dmg: 2, r: 8,  xp: 3, score: 34,  frames: 2, fps: 5,  size: 26 },
    treant: { name: '古樹の魔像',   hp: 105, speed: 24, dmg: 2, r: 13, xp: 7, score: 85,  frames: 2, fps: 3,  size: 40 },
    boss:   { name: '宵闇の主 ノクス', hp: 1280, speed: 23, dmg: 2, r: 24, xp: 30, score: 1200, frames: 3, fps: 4, size: 70 },
  };

  const SKILL_IDS = ['fire', 'ice', 'lightning', 'spirit', 'homing', 'rune', 'barrier', 'swift', 'magnet'];
  const RAINBOW = ['#ff6b8b', '#ffa15c', '#ffe36e', '#9bf58b', '#6fe6ff', '#8f9dff', '#d68cff'];

  /* ------------------------------------------------------------- 小道具 */
  function nextRand(s) {
    let t = (s.rngState = (s.rngState + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function xpNeed(level) {
    return 4 + level * 3;
  }

  /* --------------------------------------------------------------- 状態 */
  function makeState(seed) {
    seed = (seed >>> 0) || 1;
    const p = CFG.PLAYER;
    const s = {
      version: 1,
      seed,
      rngState: seed | 0,
      phase: 'playing',
      result: null,
      time: 0,
      viewR: 235,
      spawnR: 250,
      player: {
        x: CFG.START.x, y: CFG.START.y,
        vx: 0, vy: 0, kx: 0, ky: 0,
        dir: 0, anim: 0, moving: false,
        hp: p.hp, maxHp: p.hp, level: 1, xp: 0, xpNeed: xpNeed(1),
        invuln: 0, hurtFlash: 0, castT: 0, atkCd: 0.35,
        barrierT: 0, barrierCd: CFG.BARRIER_START, barrierHp: 0, barrierMax: 0, barrierFlash: 0,
        targetId: 0, targetX: null, targetY: null,
      },
      skills: { fire: 1, ice: 0, lightning: 0, spirit: 0, homing: 0, rune: 0, barrier: 0, swift: 0, magnet: 0 },
      moonPicks: 0,
      upgrades: [],
      enemies: [],
      shots: [],
      homings: [],
      bullets: [],
      crystals: [],
      hearts: [],
      runes: [],
      fx: [],
      pending: [],
      events: [],
      flags: { bossSpawned: false, bossDefeated: false, dawn: false, clearing: false },
      cheats: null,
      bossId: 0,
      clearTimer: 0,
      spawnTimer: 0.8,
      nextId: 1,
      spiritAngle: 0,
      lightningCd: 0.9,
      runeCd: 1.0,
      homingCd: CFG.HOMING_START,
      shake: 0,
      heartPity: 0,
      stats: {
        kills: 0, killScore: 0, levelUps: 0, xpTotal: 0,
        damage: 0, hits: 0, playTime: 0, finalScore: 0,
        bossKilled: false, cleared: false,
      },
    };
    return s;
  }

  function pushEvent(s, type, data) {
    if (s.events.length > 48) s.events.splice(0, s.events.length - 32);
    s.events.push(Object.assign({ type }, data || {}));
  }

  function addFx(s, fx) {
    fx.t = 0;
    fx.maxLife = fx.life || fx.maxLife || 0.4;
    s.fx.push(fx);
    if (s.fx.length > CFG.FX_CAP) s.fx.splice(0, s.fx.length - CFG.FX_CAP + 24);
  }

  /* ------------------------------------------------------------- プレイヤー */
  function playerSpeed(s) {
    return CFG.PLAYER.speed * CFG.SWIFT_MULT[s.skills.swift] * ch(s, 'moveSpeedMul', 1);
  }

  function pickupRadius(s) {
    return CFG.PLAYER.pickup * CFG.MAGNET_MULT[s.skills.magnet] * ch(s, 'pickupMul', 1);
  }

  function nearestEnemy(s, x, y, maxDist, exclude) {
    let best = null, bd = maxDist * maxDist;
    for (const e of s.enemies) {
      if (e.dead) continue;
      if (exclude && exclude.has(e.id)) continue;
      const d = (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function updatePlayer(s, input, dt) {
    const p = s.player;
    const mv = (input && input.move) || { x: 0, y: 0 };
    let mx = Number(mv.x) || 0, my = Number(mv.y) || 0;
    let mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; mag = 1; }
    const spd = playerSpeed(s);
    const moving = mag > 0.08;
    const accel = 1 - Math.exp(-(moving ? 18 : 34) * dt);
    p.vx += (mx * spd - p.vx) * accel;
    p.vy += (my * spd - p.vy) * accel;
    if (!moving && Math.hypot(p.vx, p.vy) < 2.5) { p.vx = 0; p.vy = 0; }
    const drag = Math.exp(-11 * dt);
    p.kx *= drag; p.ky *= drag;
    const B = CFG.BOUNDS;
    p.x = clamp(p.x + (p.vx + p.kx) * dt, B.x0, B.x1);
    p.y = clamp(p.y + (p.vy + p.ky) * dt, B.y0, B.y1);
    p.moving = moving;
    p.anim += dt * (moving ? 10 : 3.2);
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - dt * 2.4);
    if (p.castT > 0) p.castT = Math.max(0, p.castT - dt);

    updateAutoAttack(s, dt, mx, my, moving);
  }

  function faceDir(p, dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) p.dir = dx < 0 ? 1 : 2;
    else p.dir = dy < 0 ? 3 : 0;
  }

  function updateAutoAttack(s, dt, mx, my, moving) {
    const p = s.player;
    const target = nearestEnemy(s, p.x, p.y, CFG.PLAYER.range);
    if (target) {
      p.targetId = target.id;
      p.targetX = target.x;
      p.targetY = target.y;
    } else {
      p.targetId = 0;
      p.targetX = null;
      p.targetY = null;
    }
    if (moving) faceDir(p, mx, my);
    else if (target) faceDir(p, target.x - p.x, target.y - p.y);

    p.atkCd = Math.max(0, p.atkCd - dt);
    const fireLv = s.skills.fire;
    if (fireLv <= 0) { p.atkCd = 0; return; }
    if (!target || p.atkCd > 0) return;

    const count = CFG.FIRE_SHOTS[fireLv];
    const dmg = CFG.FIRE_DMG[fireLv];
    const used = new Set([target.id]);
    const sp = CFG.PLAYER.projSpeed;
    for (let i = 0; i < count; i++) {
      let t = target;
      let angleOffset = 0;
      if (i > 0) {
        const alt = nearestEnemy(s, p.x, p.y, CFG.PLAYER.range + 26, used);
        if (alt) { t = alt; used.add(alt.id); }
        else angleOffset = i % 2 ? 0.24 : -0.24;
      }
      const dx = t.x - p.x, dy = t.y - p.y;
      const ang = Math.atan2(dy, dx) + angleOffset;
      s.shots.push({
        id: s.nextId++, x: p.x + Math.cos(ang) * 13, y: p.y - 9 + Math.sin(ang) * 9,
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
        dmg, life: 2.1, age: 0, r: 4,
        targetId: t.id,
        splash: fireLv >= 4 ? 15 : 0,
        splashMul: 0.42,
        seed: fireLv + i,
      });
    }
    p.atkCd = CFG.FIRE_CD[fireLv] / Math.max(0.05, ch(s, 'atkSpeedMul', 1));
    p.castT = 0.17;
    pushEvent(s, 'cast');
    addSparkBurst(s, p.x + 2, p.y - 14, 2, '#ffd27a', 16, 0.22, 30);
  }

  function hurtPlayer(s, dmg, srcX, srcY) {
    const p = s.player;
    if (s.phase !== 'playing' || s.flags.clearing || p.invuln > 0) return;
    if (ch(s, 'god', false)) return;
    // バリア：張っている間はダメージを肩代わりする
    if (p.barrierT > 0 && p.barrierHp > 0 && dmg > 0) {
      const absorbed = Math.min(p.barrierHp, dmg);
      p.barrierHp -= absorbed;
      dmg -= absorbed;
      p.barrierFlash = 1;
      pushEvent(s, 'barrierHit');
      addFx(s, { type: 'ring', x: p.x, y: p.y - 8, r0: 10, r1: 38, color: '#a8f4ff', life: 0.28 });
      addSparkBurst(s, p.x, p.y - 18, 5, '#c9fbff', 34, 0.3, 36);
      if (p.barrierHp <= 0.0001) {
        p.barrierHp = 0;
        p.barrierT = 0;
        pushEvent(s, 'barrierBreak');
        addFx(s, { type: 'ring', x: p.x, y: p.y - 10, r0: 12, r1: 54, color: '#fff0b0', life: 0.42 });
        addSparkBurst(s, p.x, p.y - 16, 10, '#a9f4ff', 60, 0.45, 18);
      }
      if (dmg <= 0) {
        // 完全に防いだ：連続ヒットだけ短い無敵で防ぐ
        p.invuln = Math.max(p.invuln, 0.55);
        s.shake = Math.max(s.shake, 2.4);
        return;
      }
    }
    p.hp -= dmg;
    p.invuln = CFG.PLAYER.invuln;
    p.hurtFlash = 1;
    s.shake = Math.max(s.shake, 6.5);
    s.stats.hits++;
    let dx = p.x - srcX, dy = p.y - srcY;
    const d = Math.hypot(dx, dy) || 1;
    p.kx += (dx / d) * 120;
    p.ky += (dy / d) * 120;
    pushEvent(s, 'hurt');
    addFx(s, { type: 'ring', x: p.x, y: p.y - 6, r0: 6, r1: 32, color: '#ff6b73', life: 0.32 });
    if (p.hp <= 0) {
      p.hp = 0;
      finishDead(s);
    }
  }

  function finishDead(s) {
    if (s.phase !== 'playing') return;
    s.result = 'dead';
    s.phase = 'result';
    s.stats.playTime = s.time;
    s.stats.cleared = false;
    s.stats.finalScore = computeScore(s);
    pushEvent(s, 'dead');
  }

  function finalizeResult(s, result) {
    s.result = result;
    s.phase = 'result';
    s.stats.playTime = s.time;
    s.stats.cleared = result === 'clear';
    s.stats.finalScore = computeScore(s);
    pushEvent(s, result === 'clear' ? 'clear' : 'result');
  }

  function computeScore(s) {
    const p = s.player;
    const clear = s.result === 'clear';
    return Math.max(0, Math.floor(
      s.stats.killScore + s.time * 10 + p.level * 90 +
      (clear ? 1500 : 0) + p.hp * 35
    ));
  }

  /* ------------------------------------------------------- 経験値・レベルアップ */
  function addXp(s, v) {
    const p = s.player;
    const mult = ch(s, 'xpMul', 1);
    if (mult !== 1) v = Math.round(v * mult);
    p.xp += v;
    s.stats.xpTotal += v;
    if (!s.flags.clearing && p.xp >= p.xpNeed && s.phase === 'playing') {
      startLevelUp(s);
    }
  }

  function startLevelUp(s) {
    const p = s.player;
    s.pending = [];
    let guard = 0;
    while (guard++ < 50) {
      p.xp -= p.xpNeed;
      p.level += 1;
      p.xpNeed = xpNeed(p.level);
      s.stats.levelUps++;
      s.pending = rollChoices(s);
      if (s.pending.length) break;
      // 上げるものが何もない時は画面を出さず、星の祝福の代わりにスコアだけ加算
      s.stats.killScore += 300;
      pushEvent(s, 'levelAuto');
      addFx(s, { type: 'ring', x: p.x, y: p.y - 4, r0: 8, r1: 46, color: '#ffe08a', life: 0.55 });
      addSparkBurst(s, p.x, p.y - 12, 6, '#ffe8a3', 38, 0.5, -10);
      if (p.xp < p.xpNeed) break;
    }
    if (!s.pending.length) {
      // 候補なし（全スキル最大＆HP満タン）は画面を出さず通常プレイへ戻す
      if (s.phase === 'levelup') s.phase = 'playing';
      return;
    }
    s.phase = 'levelup';
    pushEvent(s, 'levelup');
    addFx(s, { type: 'ring', x: p.x, y: p.y - 4, r0: 8, r1: 54, color: '#ffe08a', life: 0.65 });
    addFx(s, { type: 'ring', x: p.x, y: p.y - 4, r0: 3, r1: 34, color: '#7ef0e2', life: 0.5 });
    addSparkBurst(s, p.x, p.y - 12, 9, '#ffe8a3', 42, 0.6, -10);
  }

  function rollChoices(s) {
    const p = s.player;
    // 全スキル最大＆HP満タンなら、回復も伸びもない星の祝福は出さない
    if (p.hp >= p.maxHp && SKILL_IDS.every((id) => s.skills[id] >= CFG.SKILL_CAP)) return [];
    const pool = [];
    for (const id of SKILL_IDS) if (s.skills[id] < CFG.SKILL_CAP) pool.push(id);
    if ((s.moonPicks < 3 || p.hp < p.maxHp) && p.maxHp <= p.maxHpCap) pool.push('moon');
    if (p.hp < p.maxHp && !pool.includes('moon')) pool.push('moon');
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand(s) * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    const out = pool.slice(0, 3);
    // 攻撃手段が一切出ない不幸を避ける（火力が伸びないまま詰むのを防ぐ）
    const offensive = ['fire', 'lightning', 'spirit', 'homing', 'rune'];
    if (out.length === 3 && !out.some((id) => offensive.includes(id))) {
      const alt = pool.find((id) => offensive.includes(id) && !out.includes(id));
      if (alt) out[2] = alt;
    }
    while (out.length < 3) out.push('star'); // 全スキル最大時の保険
    return out;
  }

  function applyUpgrade(s, id) {
    const p = s.player;
    if (id === 'moon') {
      if (p.maxHp < CFG.PLAYER.maxHpCap) p.maxHp += 1;
      p.hp = Math.min(p.maxHp, p.hp + 2);
      s.moonPicks++;
    } else if (id === 'star') {
      p.hp = Math.min(p.maxHp, p.hp + 1);
      s.stats.killScore += 300;
    } else if (id in s.skills) {
      s.skills[id] = Math.min(CFG.SKILL_CAP, s.skills[id] + 1);
    } else {
      return false;
    }
    s.upgrades.push(id);
    return true;
  }

  function chooseUpgrade(s, idx) {
    if (s.phase !== 'levelup') return false;
    const id = s.pending[idx];
    if (!id) return false;
    if (!applyUpgrade(s, id)) return false;
    s.pending = [];
    pushEvent(s, 'choose', { id });
    const p = s.player;
    if (p.xp >= p.xpNeed) {
      startLevelUp(s);
    } else {
      s.phase = 'playing';
    }
    return true;
  }

  /* ------------------------------------------------------------- 敵・弾 */
  function scaleHp(s) {
    return 1 + Math.min(0.34, s.time * 0.0019);
  }

  function spawnEnemyAt(s, type, x, y) {
    const def = ETYPES[type];
    if (!def) return null;
    const hp = def.hp * scaleHp(s);
    const e = {
      id: s.nextId++, type, isBoss: type === 'boss',
      x, y, r: def.r,
      hp, maxHp: hp,
      speed: def.speed * (0.93 + nextRand(s) * 0.14),
      dmg: def.dmg, xp: def.xp, score: def.score,
      age: 0, anim: nextRand(s) * 4, seed: nextRand(s) * 10,
      flash: 0, slowT: 0, slowF: 0, spiritCd: 0,
      shootCd: 2.9, summonCd: 4.6,
      dead: false, kx: 0, ky: 0,
    };
    s.enemies.push(e);
    return e;
  }

  function pickSpawnPoint(s) {
    const p = s.player, B = CFG.BOUNDS;
    const early = s.time < 10;
    const R = early ? 140 : (s.spawnR || 250);
    let bx = p.x, by = p.y, bestD = -1;
    for (let i = 0; i < 9; i++) {
      const a = nextRand(s) * TAU;
      const x = clamp(p.x + Math.cos(a) * R, B.x0 + 4, B.x1 - 4);
      const y = clamp(p.y + Math.sin(a) * R, B.y0 + 4, B.y1 - 4);
      const d = (x - p.x) * (x - p.x) + (y - p.y) * (y - p.y);
      if (d > bestD) { bestD = d; bx = x; by = y; }
      if (d > (R * 0.72) * (R * 0.72)) break;
    }
    return { x: bx, y: by };
  }

  function spawnEnemy(s, type, spread) {
    const pos = pickSpawnPoint(s);
    if (spread) {
      const a = nextRand(s) * TAU;
      pos.x = clamp(pos.x + Math.cos(a) * spread, CFG.BOUNDS.x0, CFG.BOUNDS.x1);
      pos.y = clamp(pos.y + Math.sin(a) * spread, CFG.BOUNDS.y0, CFG.BOUNDS.y1);
    }
    return spawnEnemyAt(s, type, pos.x, pos.y);
  }

  function pickType(s) {
    const t = s.time;
    const prog = clamp(t / CFG.BOSS_T, 0, 1);
    const table = [
      ['slime', 10 - prog * 4.5],
      ['bat', t >= 18 ? 4 + prog * 3.5 : 0],
      ['wisp', t >= 40 ? 3.2 + prog * 3 : 0],
      ['wolf', t >= 62 ? 3.8 + prog * 2.4 : 0],
      ['thorn', t >= 82 ? 3 + prog * 2 : 0],
      ['wraith', t >= 100 ? 3 + prog * 1.8 : 0],
    ];
    let total = 0;
    for (const row of table) total += row[1];
    let r = nextRand(s) * total;
    for (const row of table) {
      r -= row[1];
      if (r <= 0) return row[0];
    }
    return 'slime';
  }

  function spawnBoss(s) {
    const p = s.player, B = CFG.BOUNDS;
    const viewH = s.viewH || 422;
    // プレイヤーのすぐ下（画面内）に姿を現す。下端に近ければ上へ。
    let off = Math.min(98, Math.max(76, viewH * 0.22 + 18));
    let bx = p.x + 8, by = p.y + off;
    if (by > B.y1 - 36) by = p.y - off;
    if (by < B.y0 + 36) {
      by = clamp(p.y + 16, B.y0 + 40, B.y1 - 40);
      bx = p.x < CFG.W / 2 ? p.x + 74 : p.x - 74;
    }
    bx = clamp(bx, B.x0 + 50, B.x1 - 50);
    by = clamp(by, B.y0 + 40, B.y1 - 40);
    const e = spawnEnemyAt(s, 'boss', bx, by);
    e.hp = e.maxHp = CFG.BOSS_HP * (1 + Math.min(0.12, s.time / CFG.ROUND * 0.06));
    e.speed = ETYPES.boss.speed;
    e.flash = 0.2;
    s.bossId = e.id;
    s.flags.bossSpawned = true;
    s.shake = Math.max(s.shake, 7);
    pushEvent(s, 'bossSpawn');
    addFx(s, { type: 'ring', x: bx, y: by, r0: 10, r1: 100, color: '#d479ff', life: 0.9 });
    addFx(s, { type: 'ring', x: bx, y: by, r0: 4, r1: 56, color: '#ff8fd0', life: 0.6 });
    addSparkBurst(s, bx, by - 10, 14, '#d99aff', 70, 0.85, -18);
    return e;
  }

  function updateSpawning(s, dt) {
    if (s.flags.dawn || s.flags.bossDefeated) return;
    const spawnMul = ch(s, 'spawnMul', 1);
    if (!(spawnMul > 0)) return;
    const bossAlive = s.flags.bossSpawned;
    const cap = bossAlive ? CFG.ENEMY_CAP_BOSS : CFG.ENEMY_CAP;
    s.spawnTimer -= dt;
    let guard = 0;
    while (s.spawnTimer <= 0 && guard++ < 10) {
      const prog = clamp(s.time / CFG.BOSS_T, 0, 1);
      let interval = lerp(1.14, 0.40, prog);
      if (bossAlive) interval *= 1.9;
      interval /= Math.max(0.05, spawnMul);
      s.spawnTimer += interval * (0.82 + nextRand(s) * 0.36);
      if (s.enemies.length >= cap) continue;
      let group = 1;
      if (s.time > 7) group += nextRand(s) < 0.14 + prog * 0.5 ? 1 : 0;
      if (s.time > 78) group += nextRand(s) < 0.12 + prog * 0.14 ? 1 : 0;
      const type = pickType(s);
      for (let k = 0; k < group && s.enemies.length < cap; k++) {
        spawnEnemy(s, type, k ? 13 : 0);
      }
      if (s.time > 104 && s.enemies.length < cap && nextRand(s) < 0.115) {
        spawnEnemy(s, 'treant', 24);
      }
    }
  }

  function updateDawn(s, dt) {
    if (s.flags.bossDefeated) return;
    if (s.time >= CFG.BOSS_T && !s.flags.bossSpawned) spawnBoss(s);
    if (s.time >= CFG.DAWN_T && !s.flags.dawn) {
      s.flags.dawn = true;
      const p = s.player;
      if (p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + 1);
      s.shake = Math.max(s.shake, 5);
      pushEvent(s, 'dawn');
      addFx(s, { type: 'ring', x: p.x, y: p.y, r0: 20, r1: 150, color: '#ffe2a0', life: 1.2 });
      // 夜明けの光で残った弾を消す
      s.bullets.length = 0;
    }
  }

  function updateEnemies(s, dt) {
    const p = s.player, B = CFG.BOUNDS;
    const dawn = s.flags.dawn;
    for (const e of s.enemies) {
      if (e.dead) continue;
      e.age += dt;
      e.anim += dt;
      if (e.flash > 0) e.flash = Math.max(0, e.flash - dt);
      if (e.spiritCd > 0) e.spiritCd = Math.max(0, e.spiritCd - dt);
      if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slowF = 0; }

      if (dawn && !e.isBoss) {
        e.hp -= e.maxHp * 0.062 * dt;
        if (e.hp <= 0) { killEnemy(s, e, true); continue; }
      }

      const dx = p.x - e.x, dy = p.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      let nx = dx / dist, ny = dy / dist;
      let spd = e.speed * ch(s, 'enemySpeedMul', 1);
      if (e.slowT > 0) spd *= 1 - e.slowF;

      if (e.type === 'slime') {
        spd *= 0.86 + 0.14 * Math.sin(s.time * 5 + e.seed * 6);
      } else if (e.type === 'bat') {
        const w = Math.sin(s.time * 6.2 + e.seed * 7) * 0.72;
        const tx = nx - ny * w, ty = ny + nx * w;
        const tl = Math.hypot(tx, ty) || 1;
        nx = tx / tl; ny = ty / tl;
      } else if (e.type === 'wisp') {
        spd *= 0.9 + 0.22 * Math.sin(s.time * 2.4 + e.seed * 4);
        const w = Math.sin(s.time * 1.8 + e.seed * 3) * 0.28;
        const tx = nx - ny * w, ty = ny + nx * w;
        nx = tx; ny = ty;
      } else if (e.type === 'wolf') {
        if (dist < 120 && Math.sin(s.time * 2.4 + e.seed * 5) > 0.78) spd *= 1.65;
      } else if (e.type === 'wraith') {
        spd *= 0.82 + 0.24 * Math.sin(s.time * 3 + e.seed * 2);
      } else if (e.isBoss) {
        updateBoss(s, e, dt, dist);
        if (e.dead) continue;
        if (dawn) spd *= 1.12;
      }

      e.x = clamp(e.x + nx * spd * dt + e.kx * dt, B.x0, B.x1);
      e.y = clamp(e.y + ny * spd * dt + e.ky * dt, B.y0, B.y1);
      const kdrag = Math.exp(-7 * dt);
      e.kx *= kdrag; e.ky *= kdrag;
    }

    // 重なりをほどく（読みやすさと囲まれ方の自然さ）
    const es = s.enemies;
    for (let i = 0; i < es.length; i++) {
      const a = es[i];
      if (a.dead) continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j];
        if (b.dead) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        const minD = a.r + b.r - 2.5;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.0001 && d2 < minD * minD) {
          const d = Math.sqrt(d2);
          const push = (minD - d) * 0.5;
          dx /= d; dy /= d;
          const wa = a.isBoss ? 0.08 : b.isBoss ? 0.92 : 0.5;
          const wb = 1 - wa;
          a.x = clamp(a.x - dx * push * wa * 2, B.x0, B.x1);
          a.y = clamp(a.y - dy * push * wa * 2, B.y0, B.y1);
          b.x = clamp(b.x + dx * push * wb * 2, B.x0, B.x1);
          b.y = clamp(b.y + dy * push * wb * 2, B.y0, B.y1);
        }
      }
    }

    // 接触ダメージ
    if (!s.flags.clearing && p.invuln <= 0) {
      for (const e of es) {
        if (e.dead) continue;
        const rr = e.r + CFG.PLAYER.hurtR - 2;
        if ((e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y) < rr * rr) {
          hurtPlayer(s, e.dmg, e.x, e.y);
          break;
        }
      }
    }

    // 死亡・画面外の掃除
    if (s.enemies.some((e) => e.dead || (!e.isBoss && (e.age > 4 && Math.hypot(e.x - p.x, e.y - p.y) > 640)))) {
      s.enemies = s.enemies.filter((e) => !e.dead && (e.isBoss || e.age <= 4 || Math.hypot(e.x - p.x, e.y - p.y) <= 640));
    }
  }

  function updateBoss(s, e, dt, dist) {
    const enraged = s.flags.dawn;
    e.shootCd -= dt;
    e.summonCd -= dt;
    const p = s.player;
    if (e.shootCd <= 0) {
      e.shootCd = enraged ? 2.05 : 3.25;
      const count = enraged ? 11 : 8;
      const offset = nextRand(s) * TAU;
      const shift = enraged ? 0.22 : 0.36;
      for (let i = 0; i < count; i++) {
        const a = offset + (i / count) * TAU;
        spawnBullet(s, e.x + Math.cos(a) * 16, e.y - 8 + Math.sin(a) * 10,
          Math.cos(a), Math.sin(a), enraged ? 50 : 45, 5.2);
      }
      // プレイヤー狙いの3方向
      const aim = Math.atan2(p.y - e.y, p.x - e.x);
      for (let k = -1; k <= 1; k++) {
        const a = aim + k * shift;
        spawnBullet(s, e.x + Math.cos(a) * 16, e.y - 8 + Math.sin(a) * 10,
          Math.cos(a), Math.sin(a), enraged ? 58 : 52, 5.4);
      }
      pushEvent(s, 'bossShoot');
      addFx(s, { type: 'ring', x: e.x, y: e.y - 6, r0: 12, r1: 46, color: '#ff7bd8', life: 0.35 });
    }
    if (e.summonCd <= 0) {
      e.summonCd = enraged ? 5.6 : 7.2;
      const cap = enraged ? 22 : 16;
      const normalCount = s.enemies.filter((x) => !x.isBoss && !x.dead).length;
      if (normalCount < cap) {
        const n = enraged ? 4 : 3;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + e.anim;
          const bx = clamp(e.x + Math.cos(a) * 36, CFG.BOUNDS.x0, CFG.BOUNDS.x1);
          const by = clamp(e.y + Math.sin(a) * 28, CFG.BOUNDS.y0, CFG.BOUNDS.y1);
          spawnEnemyAt(s, i % 2 ? 'bat' : 'slime', bx, by);
          addFx(s, { type: 'ring', x: bx, y: by, r0: 3, r1: 20, color: '#b46cff', life: 0.4 });
        }
      }
    }
    if (enraged) {
      e.hp -= e.maxHp * 0.032 * dt;
      if (e.hp <= 0) killBoss(s, e);
    }
  }

  function spawnBullet(s, x, y, dx, dy, speed, life) {
    if (s.bullets.length >= CFG.BULLET_CAP) s.bullets.shift();
    s.bullets.push({ x, y, vx: dx * speed, vy: dy * speed, r: 4, dmg: 1, life, age: 0, seed: s.nextId++ });
  }

  function updateBullets(s, dt) {
    const p = s.player, B = CFG.BOUNDS;
    for (const b of s.bullets) {
      b.age += dt;
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.life > 0 && p.invuln <= 0 && !s.flags.clearing) {
        const rr = b.r + CFG.PLAYER.hurtR - 1;
        if ((b.x - p.x) * (b.x - p.x) + (b.y - p.y) * (b.y - p.y) < rr * rr) {
          hurtPlayer(s, b.dmg, b.x - b.vx * 0.1, b.y - b.vy * 0.1);
          b.life = 0;
        }
      }
      if (b.x < B.x0 - 30 || b.x > B.x1 + 30 || b.y < B.y0 - 30 || b.y > B.y1 + 30) b.life = 0;
    }
    if (s.bullets.some((b) => b.life <= 0)) s.bullets = s.bullets.filter((b) => b.life > 0);
  }

  /* ----------------------------------------------------------- 攻撃・ダメージ */
  function applyDamage(s, e, dmg, opts) {
    if (e.dead) return 0;
    let d = dmg * ch(s, 'damageMul', 1);
    if (e.type === 'thorn') d *= 0.86;
    e.hp -= d;
    e.flash = 0.12;
    s.stats.damage += d;
    if (opts && opts.slow && s.skills.ice > 0 && !e.dead) {
      const ice = s.skills.ice;
      const wasSlowed = e.slowT > 0.25;
      const f = CFG.SLOW_FACT[ice] * (e.isBoss ? 0.42 : 1);
      e.slowF = Math.max(e.slowF || 0, f);
      e.slowT = Math.max(e.slowT || 0, CFG.SLOW_TIME[ice]);
      if (!wasSlowed) {
        addIceBurst(s, e.x, e.y - 7, ice, e.isBoss);
        pushEvent(s, 'iceFreeze');
      }
    }
    if (e.hp <= 0) {
      if (e.isBoss) killBoss(s, e);
      else killEnemy(s, e, false);
    }
    return d;
  }

  function updateShots(s, dt) {
    const B = CFG.BOUNDS;
    for (const sh of s.shots) {
      sh.age += dt;
      sh.life -= dt;
      // 僅かに追尾して、素早い敵にも当たりやすくする
      if (sh.targetId) {
        let tgt = null;
        for (const e of s.enemies) if (e.id === sh.targetId && !e.dead) { tgt = e; break; }
        if (tgt) {
          const want = Math.atan2(tgt.y - 5 - sh.y, tgt.x - sh.x);
          const cur = Math.atan2(sh.vy, sh.vx);
          let diff = want - cur;
          while (diff > Math.PI) diff -= TAU;
          while (diff < -Math.PI) diff += TAU;
          const turn = clamp(diff, -5.2 * dt, 5.2 * dt);
          const sp = Math.hypot(sh.vx, sh.vy);
          const na = cur + turn;
          sh.vx = Math.cos(na) * sp; sh.vy = Math.sin(na) * sp;
        }
      }
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;

      if (sh.life <= 0) continue;
      let hit = null;
      for (const e of s.enemies) {
        if (e.dead) continue;
        const rr = e.r + sh.r;
        if ((e.x - sh.x) * (e.x - sh.x) + (e.y - 7 - sh.y) * (e.y - 7 - sh.y) < rr * rr) { hit = e; break; }
      }
      if (hit) {
        const dealt = applyDamage(s, hit, sh.dmg, { slow: true });
        fireHitFx(s, sh.x, sh.y, hit, dealt);
        if (sh.splash > 0) {
          for (const e of s.enemies) {
            if (e.dead || e === hit) continue;
            if ((e.x - hit.x) * (e.x - hit.x) + (e.y - hit.y) * (e.y - hit.y) < sh.splash * sh.splash) {
              applyDamage(s, e, sh.dmg * sh.splashMul, { slow: true });
            }
          }
          addFx(s, { type: 'ring', x: hit.x, y: hit.y - 4, r0: 4, r1: sh.splash + 4, color: '#ffb35c', life: 0.25 });
        }
        sh.life = 0;
      } else if (sh.y < B.y0 - 60 || sh.y > B.y1 + 60 || sh.x < B.x0 - 60 || sh.x > B.x1 + 60) {
        sh.life = 0;
      }
    }
    if (s.shots.some((sh) => sh.life <= 0)) s.shots = s.shots.filter((sh) => sh.life > 0);
  }

  function fireHitFx(s, x, y, enemy, dealt) {
    pushEvent(s, 'hit');
    addSparkBurst(s, x, y, 4, '#ffbf5e', 34, 0.28, 40);
    if (dealt >= 18) addSparkBurst(s, x, y, 2, '#fff3c4', 42, 0.22, 20);
  }

  function killEnemy(s, e, quiet) {
    if (e.dead) return;
    e.dead = true;
    s.stats.kills++;
    s.stats.killScore += e.score;
    // ドロップ
    if (e.type === 'treant') {
      for (let i = 0; i < 3; i++) dropCrystal(s, e.x, e.y, Math.max(1, Math.round(e.xp / 3)), i);
    } else {
      dropCrystal(s, e.x, e.y, e.xp, 0);
    }
    const p = s.player;
    if (p.hp < p.maxHp) {
      s.heartPity++;
      if (nextRand(s) < CFG.HEART_DROP_CHANCE || s.heartPity >= CFG.HEART_PITY) {
        s.heartPity = 0;
        s.hearts.push({ x: e.x + 4, y: e.y + 2, age: 0, seed: nextRand(s) * 6 });
      }
    }
    if (!quiet) {
      const col = e.type === 'wisp' ? '#8fe9ff' : e.type === 'bat' ? '#b28cff' : e.type === 'wolf' ? '#7c9cff' : e.type === 'treant' ? '#8fd6a4' : '#a987ff';
      addSparkBurst(s, e.x, e.y - 6, e.type === 'treant' ? 12 : 6, col, e.type === 'treant' ? 64 : 38, 0.42, 30);
      addFx(s, { type: 'ring', x: e.x, y: e.y - 5, r0: 4, r1: e.r + 7, color: col, life: 0.28 });
      pushEvent(s, 'kill');
    }
  }

  function killBoss(s, e) {
    if (s.flags.bossDefeated) return;
    e.dead = true;
    s.flags.bossDefeated = true;
    s.flags.clearing = true;
    s.flags.dawn = true;
    s.clearTimer = CFG.CLEAR_DELAY;
    s.result = 'clear';
    s.stats.kills++;
    s.stats.killScore += e.score;
    s.stats.bossKilled = true;
    s.shake = 11;
    pushEvent(s, 'bossDown');
    addFx(s, { type: 'ring', x: e.x, y: e.y, r0: 12, r1: 190, color: '#ffe6a6', life: 1.1 });
    addFx(s, { type: 'ring', x: e.x, y: e.y, r0: 6, r1: 120, color: '#ff9de2', life: 0.75 });
    addSparkBurst(s, e.x, e.y - 14, 26, '#ffe9b5', 110, 1.2, -8);
    addSparkBurst(s, e.x, e.y - 14, 14, '#b68cff', 80, 1.0, 10);
    // 残った魔物と弾は夜明けの光に消える
    for (const o of s.enemies) {
      if (o === e || o.dead) continue;
      o.dead = true;
      addSparkBurst(s, o.x, o.y - 4, 3, '#cbb6ff', 28, 0.5, -20);
    }
    s.enemies.length = 0;
    s.bullets.length = 0;
    s.shots.length = 0;
    s.homings.length = 0;
    s.crystals.length = 0;
    s.hearts.length = 0;
    s.runes.length = 0;
  }

  function updateClearing(s, dt) {
    const p = s.player;
    p.vx *= Math.exp(-8 * dt); p.vy *= Math.exp(-8 * dt);
    p.kx *= Math.exp(-8 * dt); p.ky *= Math.exp(-8 * dt);
    p.x = clamp(p.x + p.vx * dt, CFG.BOUNDS.x0, CFG.BOUNDS.x1);
    p.y = clamp(p.y + p.vy * dt, CFG.BOUNDS.y0, CFG.BOUNDS.y1);
    p.anim += dt * 3;
    s.clearTimer -= dt;
    updateFx(s, dt);
    s.shake = Math.max(0, s.shake - dt * 24);
    if (s.clearTimer <= 0) finalizeResult(s, 'clear');
  }

  /* ----------------------------------------------------------- 精霊・雷撃 */
  function spiritPositions(s) {
    const lv = s.skills.spirit;
    const n = CFG.SPIRIT_COUNT[lv];
    if (!n) return [];
    const p = s.player;
    const R = CFG.SPIRIT_R[lv];
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = s.spiritAngle + (i / n) * TAU;
      out.push({ x: p.x + Math.cos(a) * R, y: p.y - 6 + Math.sin(a) * R * 0.72, a });
    }
    return out;
  }

  function updateSpirits(s, dt) {
    const lv = s.skills.spirit;
    if (!lv) return;
    s.spiritAngle = (s.spiritAngle + CFG.SPIRIT_SPEED[lv] * dt) % TAU;
    const pos = spiritPositions(s);
    const hitR = CFG.PLAYER.spiritHitR;
    const dmg = CFG.SPIRIT_DMG[lv];
    for (const e of s.enemies) {
      if (e.dead || e.spiritCd > 0) continue;
      for (const sp of pos) {
        const rr = e.r + hitR;
        if ((e.x - sp.x) * (e.x - sp.x) + (e.y - 4 - sp.y) * (e.y - 4 - sp.y) < rr * rr) {
          const dealt = applyDamage(s, e, dmg, { slow: true });
          e.spiritCd = CFG.SPIRIT_CD;
          addSparkBurst(s, sp.x, sp.y, 2, '#94fff1', 24, 0.25, 10);
          if (dealt > 0) pushEvent(s, 'spiritHit');
          break;
        }
      }
    }
  }

  function updateLightning(s, dt) {
    const lv = s.skills.lightning;
    if (!lv) return;
    s.lightningCd -= dt;
    if (s.lightningCd > 0) return;
    const p = s.player;
    const first = nearestEnemy(s, p.x, p.y, CFG.BOLT_RANGE);
    if (!first) { s.lightningCd = 0.12; return; }
    s.lightningCd = CFG.BOLT_CD[lv] / Math.max(0.05, ch(s, 'atkSpeedMul', 1));
    const hits = CFG.BOLT_HITS[lv];
    const hitSet = new Set();
    const chain = [];
    let cur = first;
    let cx = p.x, cy = p.y - 10;
    for (let i = 0; i < hits && cur; i++) {
      chain.push({ x: cur.x, y: cur.y - 6 });
      hitSet.add(cur.id);
      applyDamage(s, cur, CFG.BOLT_DMG[lv] * Math.pow(0.84, i), { slow: true });
      cx = cur.x; cy = cur.y;
      cur = nearestEnemy(s, cx, cy, CFG.BOLT_JUMP, hitSet);
    }
    const pts = [{ x: p.x + 4, y: p.y - 18 }].concat(chain);
    addFx(s, { type: 'bolt', points: pts, color: '#fff09a', life: 0.24 });
    for (const pt of chain) {
      addSparkBurst(s, pt.x, pt.y - 4, 3, '#fff0a0', 36, 0.3, 20);
      addFx(s, { type: 'ring', x: pt.x, y: pt.y, r0: 4, r1: 16, color: '#ffe37a', life: 0.22 });
    }
    pushEvent(s, 'bolt');
  }

  /* --------------------------------------------------------- ホーミング魔法 */
  function rainbowAt(hue, offset) {
    const n = RAINBOW.length;
    const i = Math.floor((((hue % 1) + 1) % 1) * n) + (offset || 0);
    return RAINBOW[((i % n) + n) % n];
  }

  function homingHue(o, s) {
    return (((o.hue0 || 0) + (o.traveled / Math.max(1, o.maxDist)) * 0.8 + s.time * 0.16) % 1 + 1) % 1;
  }

  function addHomingSparkleBurst(s, x, y, n, speed, life, hue, starBonus) {
    const bonus = starBonus || 0;
    for (let i = 0; i < n; i++) {
      const a = nextRand(s) * TAU;
      const sp = speed * (0.3 + nextRand(s) * 0.85);
      const col = rainbowAt(hue, i * 2 + 1);
      addFx(s, {
        type: 'spark', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        grav: -7, drag: 2.3,
        life: life * (0.7 + nextRand(s) * 0.65), color: col,
        size: nextRand(s) < 0.45 + bonus * 0.12 ? 2 : 1,
        glow: false,
      });
      if (i % 3 === 0) {
        addFx(s, {
          type: 'twinkle', x: x + (nextRand(s) - 0.5) * 8, y: y + (nextRand(s) - 0.5) * 8,
          vx: Math.cos(a) * sp * 0.34, vy: Math.sin(a) * sp * 0.34 - 5,
          grav: -4, drag: 2.0,
          life: life * (0.9 + nextRand(s) * 0.55),
          color: rainbowAt(hue, i * 2 + 3), size: 1 + bonus, glow: true,
        });
      }
    }
  }

  function homingHitFx(s, o, e) {
    const hue = homingHue(o, s);
    const hits = o.hit.length;
    pushEvent(s, 'homingHit');
    if (hits === 1 || hits % 2 === 0) {
      addFx(s, {
        type: 'twinkle', x: o.x, y: o.y, vx: 0, vy: -5, grav: -3, drag: 1.6,
        life: 0.3, color: rainbowAt(hue, o.id + hits + 3), size: 1 + (o.lv >= 5 ? 1 : 0), glow: true,
      });
    }
    const n = hits === 1 ? 3 + (o.lv >= 5 ? 1 : 0) : 2 + (o.lv >= 5 ? 1 : 0);
    addHomingSparkleBurst(s, o.x, o.y, n, 28 + o.lv * 4, 0.28 + o.lv * 0.02, hue, o.lv >= 5 ? 1 : 0);
  }

  function homingExpireFx(s, o) {
    const hue = homingHue(o, s);
    addFx(s, { type: 'ring', x: o.x, y: o.y, r0: 4, r1: 15 + o.lv * 2.2, color: rainbowAt(hue, o.id), life: 0.34 });
    if (o.lv >= 4) {
      addFx(s, { type: 'ring', x: o.x, y: o.y, r0: 2, r1: 11 + o.lv * 1.6, color: rainbowAt(hue, o.id + 3), life: 0.42 });
    }
    addHomingSparkleBurst(s, o.x, o.y, 3 + o.lv, 32 + o.lv * 3, 0.34 + Math.min(0.16, o.lv * 0.02), hue, o.lv >= 5 ? 1 : 0);
  }

  function startHomingSegment(s, o, target, sidePref) {
    const tx = target.x, ty = target.y - 6;
    const dx = tx - o.x, dy = ty - o.y;
    const len = Math.hypot(dx, dy) || 1;
    const px = -dy / len, py = dx / len;
    let side = sidePref || 0;
    if (!side) {
      const sp = Math.hypot(o.vx, o.vy) || 1;
      const dot = (o.vx * px + o.vy * py) / sp;
      if (Math.abs(dot) > 0.12) side = dot > 0 ? 1 : -1;
      else side = (o.id % 2) ? 1 : -1;
    }
    const bow = Math.min(len, 210) * CFG.HOMING_CURVE;
    o.p0x = o.x; o.p0y = o.y;
    o.c1x = (o.x + tx) * 0.5 + px * side * bow;
    o.c1y = (o.y + ty) * 0.5 + py * side * bow;
    o.lastTx = tx; o.lastTy = ty;
    o.targetId = target.id;
    o.mode = 'curve';
    o.t = 0;
    o.side = side;
    o.segLen = len;
    o.segDur = Math.max(0.07, (len * 1.1) / o.speed);
  }

  function acquireHomingTarget(s, o) {
    let best = null, bd = CFG.HOMING_SEEK * CFG.HOMING_SEEK;
    for (const e of s.enemies) {
      if (e.dead || o.hit.indexOf(e.id) >= 0) continue;
      const dx = e.x - o.x, dy = (e.y - 6) - o.y;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return false;
    const sp = Math.hypot(o.vx, o.vy) || o.speed;
    o.vx = (o.vx / sp) * o.speed; o.vy = (o.vy / sp) * o.speed;
    startHomingSegment(s, o, best, 0);
    return true;
  }

  function stepHoming(s, o, dt) {
    const px = o.x, py = o.y;
    if (o.mode === 'curve') {
      let tgt = null;
      for (const e of s.enemies) if (e.id === o.targetId && !e.dead) { tgt = e; break; }
      if (!tgt || o.hit.indexOf(o.targetId) >= 0) {
        o.mode = 'straight';
        o.targetId = 0;
        o.x += o.vx * dt; o.y += o.vy * dt;
      } else {
        o.lastTx = tgt.x; o.lastTy = tgt.y - 6;
        o.t += dt / Math.max(0.05, o.segDur);
        const t = Math.min(1, o.t);
        const u = 1 - t;
        const nx = u * u * o.p0x + 2 * u * t * o.c1x + t * t * o.lastTx;
        const ny = u * u * o.p0y + 2 * u * t * o.c1y + t * t * o.lastTy;
        // 終点での接線（ベジェの微分）
        let dx = 2 * u * (o.c1x - o.p0x) + 2 * t * (o.lastTx - o.c1x);
        let dy = 2 * u * (o.c1y - o.p0y) + 2 * t * (o.lastTy - o.c1y);
        const dl = Math.hypot(dx, dy) || 1;
        o.vx = (dx / dl) * o.speed;
        o.vy = (dy / dl) * o.speed;
        o.x = nx; o.y = ny;
        if (o.t >= 1) { o.mode = 'straight'; o.targetId = 0; }
      }
    } else {
      o.x += o.vx * dt; o.y += o.vy * dt;
    }
    o.age += dt;
    o.traveled += Math.hypot(o.x - px, o.y - py);
    o.trail.push({ x: o.x, y: o.y });
    if (o.trail.length > CFG.HOMING_TRAIL) o.trail.shift();
  }

  function updateHoming(s, dt) {
    const B = CFG.BOUNDS;
    if (s.homings.length) {
      for (const o of s.homings) {
        if (o.dead) continue;
        stepHoming(s, o, dt);

        // すべての敵と衝突判定。当たっても消えず、同じ敵には1回だけダメージ
        if (!s.flags.clearing) {
          for (const e of s.enemies) {
            if (e.dead || o.hit.indexOf(e.id) >= 0) continue;
            const rr = e.r + o.r;
            const dx = e.x - o.x, dy = (e.y - 6) - o.y;
            if (dx * dx + dy * dy < rr * rr) {
              o.hit.push(e.id);
              const u = clamp(o.traveled / o.maxDist, 0, 1);
              const ratio = 1 - (1 - o.minFall) * Math.pow(u, 1.3);
              applyDamage(s, e, o.baseDmg * ratio, { slow: true });
              homingHitFx(s, o, e);
            }
          }
        }
        if (s.flags.clearing) break;

        // 誘導先が消えた／当たった場合は、近くの未命中の敵を探し直す
        if (o.mode === 'curve') {
          let tgt = null;
          for (const e of s.enemies) if (e.id === o.targetId && !e.dead) { tgt = e; break; }
          if (!tgt || o.hit.indexOf(o.targetId) >= 0) {
            o.mode = 'straight';
            o.targetId = 0;
          }
        }
        if (o.mode === 'straight') acquireHomingTarget(s, o);

        if (o.traveled >= o.maxDist || o.x < B.x0 - 24 || o.x > B.x1 + 24 || o.y < B.y0 - 24 || o.y > B.y1 + 24) {
          o.dead = true;
          homingExpireFx(s, o);
        }
      }
      s.homings = s.homings.filter((o) => !o.dead);
    }

    const lv = s.skills.homing;
    if (!lv) return;
    s.homingCd -= dt;
    if (s.homingCd > 0) return;
    const p = s.player;
    const first = nearestEnemy(s, p.x, p.y, CFG.HOMING_RANGE);
    if (!first) { s.homingCd = 0.14; return; }
    s.homingCd = CFG.HOMING_CD[lv] / Math.max(0.05, ch(s, 'atkSpeedMul', 1));

    const n = CFG.HOMING_COUNT[lv];
    const baseDmg = CFG.HOMING_DMG[lv];
    const maxDist = CFG.HOMING_DIST[lv];
    const minFall = CFG.HOMING_FALL[lv];
    const aim = Math.atan2((first.y - 6) - (p.y - 12), first.x - p.x);
    const perpX = -Math.sin(aim), perpY = Math.cos(aim);
    const gap = 7.2;
    const used = new Set();
    for (let i = 0; i < n; i++) {
      const lane = i - (n - 1) / 2;
      let t = nearestEnemy(s, p.x, p.y, CFG.HOMING_RANGE, used);
      if (!t) t = first;
      used.add(t.id);
      const sx = clamp(p.x + Math.cos(aim) * 12 + perpX * lane * gap, 10, CFG.W - 10);
      const sy = clamp(p.y - 12 + Math.sin(aim) * 7 + perpY * lane * gap, 10, CFG.H - 10);
      const o = {
        id: s.nextId++, x: sx, y: sy,
        vx: Math.cos(aim) * CFG.HOMING_SPEED, vy: Math.sin(aim) * CFG.HOMING_SPEED,
        speed: CFG.HOMING_SPEED, r: CFG.HOMING_R,
        baseDmg, maxDist, minFall, traveled: 0, age: 0,
        mode: 'curve', targetId: t.id,
        p0x: sx, p0y: sy, c1x: sx, c1y: sy, lastTx: t.x, lastTy: t.y - 6,
        t: 0, segLen: 0, segDur: 0.2, side: 0,
        hit: [], trail: [{ x: sx, y: sy }],
        hue0: ((i / n + lv * 0.083) % 1), seed: nextRand(s) * TAU,
        lane, lv, dead: false,
      };
      const side = Math.abs(lane) > 0.01 ? (lane > 0 ? 1 : -1) : (i % 2 ? 1 : -1);
      startHomingSegment(s, o, t, side);
      s.homings.push(o);
    }
    p.castT = Math.max(p.castT, 0.15);
    pushEvent(s, 'homingCast');
    const hue = (p.x * 0.003 + s.time * 0.21 + lv * 0.07) % 1;
    addHomingSparkleBurst(s, p.x, p.y - 16, 2 + Math.ceil(n / 2), 34, 0.34, hue, lv >= 5 ? 1 : 0);
    addFx(s, {
      type: 'twinkle', x: p.x, y: p.y - 16, vx: 0, vy: -6, grav: -3, drag: 1.6,
      life: 0.3, color: rainbowAt(hue, lv + 1), size: 2, glow: true,
    });
  }

  /* ------------------------------------------------------- 魔法陣・バリア */
  function detonateRune(s, r) {
    let hits = 0;
    for (const e of s.enemies) {
      if (e.dead) continue;
      const dx = e.x - r.x, dy = (e.y - 4) - r.y;
      const rr = r.radius + e.r * 0.5;
      if (dx * dx + dy * dy <= rr * rr) {
        const dealt = applyDamage(s, e, r.dmg, { slow: true });
        if (dealt > 0) {
          hits++;
          const d = Math.hypot(dx, dy) || 1;
          const kb = e.isBoss ? 5 : 44;
          e.kx += (dx / d) * kb;
          e.ky += (dy / d) * kb;
        }
      }
    }
    s.shake = Math.max(s.shake, 2.6 + r.lv * 0.35);
    pushEvent(s, 'runeBoom');
    addFx(s, { type: 'runeBurst', x: r.x, y: r.y - 2, r: r.radius, life: 0.46, seed: r.seed });
    addFx(s, { type: 'ring', x: r.x, y: r.y - 2, r0: r.radius * 0.25, r1: r.radius * 1.08, color: '#a9f7ff', life: 0.36 });
    addFx(s, { type: 'ring', x: r.x, y: r.y - 2, r0: r.radius * 0.15, r1: r.radius * 0.7, color: '#ffe6a0', life: 0.28 });
    if (hits) addSparkBurst(s, r.x, r.y - 4, 8 + r.lv * 2, '#b9fbff', 62, 0.46, 18);
    addSparkBurst(s, r.x, r.y - 4, 4 + r.lv, '#fff0b0', 46, 0.38, 10);
    addSparkBurst(s, r.x, r.y - 4, 2 + r.lv, '#c9b8ff', 38, 0.5, -16);
  }

  function updateRunes(s, dt) {
    if (s.runes.length) {
      for (const r of s.runes) {
        r.age += dt;
        if (!r.done && r.age >= r.fuse) {
          r.done = true;
          detonateRune(s, r);
        }
      }
      if (s.runes.some((r) => r.done)) s.runes = s.runes.filter((r) => !r.done);
    }
    const lv = s.skills.rune;
    if (!lv) return;
    s.runeCd -= dt;
    if (s.runeCd > 0) return;
    const p = s.player;
    const target = nearestEnemy(s, p.x, p.y, CFG.RUNE_RANGE);
    if (!target) { s.runeCd = 0.18; return; }
    s.runeCd = CFG.RUNE_CD[lv] / Math.max(0.05, ch(s, 'atkSpeedMul', 1));
    const count = CFG.RUNE_COUNT[lv];
    const fuse = CFG.RUNE_FUSE[lv];
    const radius = CFG.RUNE_R[lv];
    const dmg = CFG.RUNE_DMG[lv];
    const ang0 = Math.atan2(target.y - p.y, target.x - p.x);
    const n = Math.min(count, Math.max(0, CFG.RUNE_MAX - s.runes.length));
    for (let i = 0; i < n; i++) {
      let ox, oy;
      if (n === 1) { ox = Math.cos(ang0) * 15; oy = Math.sin(ang0) * 11; }
      else {
        const a = ang0 + 0.6 + (i / n) * TAU;
        const rad = n === 2 ? 26 : 30;
        ox = Math.cos(a) * rad; oy = Math.sin(a) * rad * 0.8;
      }
      const x = clamp(p.x + ox, CFG.BOUNDS.x0 + 10, CFG.BOUNDS.x1 - 10);
      const y = clamp(p.y + oy, CFG.BOUNDS.y0 + 12, CFG.BOUNDS.y1 - 6);
      s.runes.push({ id: s.nextId++, x, y, age: 0, fuse, radius, dmg, lv, seed: nextRand(s) * TAU, done: false });
      addFx(s, { type: 'ring', x, y: y - 2, r0: 4, r1: radius * 0.55, color: '#9ff4ff', life: 0.32 });
      addSparkBurst(s, x, y - 4, 3, '#9ff4ff', 26, 0.3, -8);
    }
    if (n > 0) p.castT = Math.max(p.castT, 0.12);
    pushEvent(s, 'runeCast');
  }

  function updateBarrier(s, dt) {
    const p = s.player;
    if (p.barrierFlash > 0) p.barrierFlash = Math.max(0, p.barrierFlash - dt * 3.5);
    const lv = s.skills.barrier;
    if (!lv) {
      if (p.barrierT > 0 || p.barrierHp > 0) { p.barrierT = 0; p.barrierHp = 0; }
      return;
    }
    if (p.barrierT > 0) {
      p.barrierT -= dt;
      if (p.barrierT <= 0) {
        p.barrierT = 0;
        p.barrierHp = 0;
        pushEvent(s, 'barrierEnd');
      }
    }
    if (p.barrierCd > 0) p.barrierCd = Math.max(0, p.barrierCd - dt);
    if (p.barrierT <= 0 && p.barrierCd <= 0) {
      p.barrierMax = CFG.BARRIER_HP[lv];
      p.barrierHp = p.barrierMax;
      p.barrierT = CFG.BARRIER_DUR[lv];
      p.barrierCd = CFG.BARRIER_CD[lv];
      p.barrierFlash = 0.7;
      pushEvent(s, 'barrier');
      addFx(s, { type: 'ring', x: p.x, y: p.y - 8, r0: 8, r1: 42, color: '#9ff4ff', life: 0.42 });
      addSparkBurst(s, p.x, p.y - 16, 7, '#c9fbff', 34, 0.42, -8);
    }
  }

  /* --------------------------------------------------------- 結晶・ハート */
  function dropCrystal(s, x, y, value, idx) {
    if (s.crystals.length >= CFG.CRYSTAL_CAP) s.crystals.shift();
    const a = nextRand(s) * TAU + idx * 2.1;
    const sp = 24 + nextRand(s) * 34;
    s.crystals.push({
      x: x + (nextRand(s) - 0.5) * 10, y: y + (nextRand(s) - 0.5) * 8,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      value, age: 0, magnet: false, seed: nextRand(s) * 8,
    });
  }

  function updateCrystals(s, dt) {
    const p = s.player;
    const R = pickupRadius(s);
    const R2 = R * R;
    let collected = false;
    for (const c of s.crystals) {
      c.age += dt;
      const dx = p.x - c.x, dy = p.y - 4 - c.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < R2) c.magnet = true;
      if (c.magnet) {
        const d = Math.sqrt(d2) || 1;
        const acc = 420 + Math.min(300, c.age * 60);
        c.vx += (dx / d) * acc * dt;
        c.vy += (dy / d) * acc * dt;
        const sp = Math.hypot(c.vx, c.vy);
        const maxSp = 380;
        if (sp > maxSp) { c.vx = (c.vx / sp) * maxSp; c.vy = (c.vy / sp) * maxSp; }
        if (d < 9) {
          c.collected = true;
          collected = true;
          addXp(s, c.value);
          addSparkBurst(s, c.x, c.y, 2, '#9ef7ff', 26, 0.28, -30);
          pushEvent(s, 'pickup');
        }
      } else {
        const drag = Math.exp(-4.2 * dt);
        c.vx *= drag; c.vy *= drag;
      }
      c.x += c.vx * dt; c.y += c.vy * dt;
    }
    if (collected) s.crystals = s.crystals.filter((c) => !c.collected);
  }

  function updateHearts(s, dt) {
    const p = s.player;
    for (const h of s.hearts) {
      h.age += dt;
      const dx = p.x - h.x, dy = p.y - 4 - h.y;
      if (dx * dx + dy * dy < 15 * 15 && p.hp < p.maxHp) {
        h.collected = true;
        p.hp = Math.min(p.maxHp, p.hp + 1);
        pushEvent(s, 'heal');
        addFx(s, { type: 'ring', x: h.x, y: h.y - 4, r0: 4, r1: 26, color: '#ffd27a', life: 0.45 });
      }
    }
    if (s.hearts.some((h) => h.collected || h.age > 22)) s.hearts = s.hearts.filter((h) => !h.collected && h.age <= 22);
  }

  /* ----------------------------------------------------------------- FX */
  function addIceBurst(s, x, y, lv, big) {
    // 見た目だけの乱数はゲーム進行の乱数（rngState）を消費しない
    const n = 4 + lv + (big ? 1 : 0);
    const baseA = ((x * 0.013 + y * 0.017) % TAU + TAU) % TAU;
    for (let i = 0; i < n; i++) {
      const a = baseA + (i / n) * TAU + ((i % 2) ? 0.2 : -0.2);
      const sp = (38 + lv * 6) + ((i * 37 + lv * 13) % 31);
      const r1 = ((i * 0.6180339 + x * 0.003) % 1 + 1) % 1;
      addFx(s, {
        type: 'ice', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.75 - 26,
        grav: 150, drag: 1.35,
        life: 0.3 + r1 * 0.22,
        frame: i % 2, size: 0.9 + r1 * 0.35,
        color: i % 3 === 0 ? '#ffffff' : (i % 3 === 1 ? '#c4f2ff' : '#79d4f7'),
      });
    }
    addFx(s, { type: 'frost', x, y, life: 0.34, r: big ? 1.25 : (0.8 + lv * 0.06) });
    addFx(s, { type: 'ring', x, y: y + 4, r0: 4, r1: 12 + lv * 2 + (big ? 8 : 0), color: '#a8e8ff', life: 0.26 });
  }

  function addSparkBurst(s, x, y, n, color, speed, life, grav) {
    for (let i = 0; i < n; i++) {
      const a = nextRand(s) * TAU;
      const sp = speed * (0.35 + nextRand(s) * 0.8);
      addFx(s, {
        type: 'spark', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        grav: grav || 0, drag: 2.8,
        life: life * (0.7 + nextRand(s) * 0.6), color,
        size: nextRand(s) < 0.28 ? 2 : 1,
        glow: nextRand(s) < 0.45,
      });
    }
  }

  function updateFx(s, dt) {
    for (const f of s.fx) {
      f.t += dt;
      if (f.type === 'spark' || f.type === 'twinkle' || f.type === 'ice') {
        f.x += (f.vx || 0) * dt; f.y += (f.vy || 0) * dt;
        f.vy += (f.grav || 0) * dt;
        const drag = Math.exp(-(f.drag || 0) * dt);
        f.vx *= drag; f.vy *= drag;
      }
    }
    if (s.fx.length && s.fx[0].t >= s.fx[0].maxLife) s.fx = s.fx.filter((f) => f.t < f.maxLife);
    else if (s.fx.length) {
      // 途中の要素も寿命切れがあり得る
      let dead = false;
      for (const f of s.fx) if (f.t >= f.maxLife) { dead = true; break; }
      if (dead) s.fx = s.fx.filter((f) => f.t < f.maxLife);
    }
  }

  /* --------------------------------------------------------------- 更新 */
  function update(s, input, dt) {
    if (!s || s.phase !== 'playing') return s;
    dt = clamp(Number(dt) || 0, 0, 0.05);
    if (dt <= 0) return s;

    s.shake = Math.max(0, s.shake - dt * 24);
    if (s.flags.clearing) {
      updateClearing(s, dt);
      return s;
    }

    if (!ch(s, 'freezeTime', false)) s.time += dt;
    s.stats.playTime = s.time;

    updatePlayer(s, input, dt);
    updateDawn(s, dt);
    updateSpawning(s, dt);
    updateBarrier(s, dt);
    updateEnemies(s, dt);
    updateSpirits(s, dt);
    updateHoming(s, dt);
    updateLightning(s, dt);
    updateRunes(s, dt);
    updateShots(s, dt);
    updateBullets(s, dt);
    updateCrystals(s, dt);
    updateHearts(s, dt);
    updateFx(s, dt);

    if (s.phase === 'playing' && s.stats.bossKilled) {
      // killBoss 後は updateClearing に任せる
    }
    return s;
  }

  return {
    CFG, ETYPES, SKILL_IDS,
    xpNeed,
    makeState, update, chooseUpgrade, addXp,
    applyDamage, spawnBoss,
    // 検証・デバッグ用
    _internals: { nearestEnemy, spiritPositions, pickupRadius, playerSpeed, playerSpeedMul: (s) => CFG.SWIFT_MULT[s.skills.swift] * ch(s, 'moveSpeedMul', 1), homingRatio: (o) => 1 - (1 - o.minFall) * Math.pow(clamp(o.traveled / o.maxDist, 0, 1), 1.3), computeScore, hurtPlayer, applyUpgrade, startLevelUp, spawnEnemyAt, spawnEnemy, dropCrystal, finishDead, rollChoices },
  };
});
