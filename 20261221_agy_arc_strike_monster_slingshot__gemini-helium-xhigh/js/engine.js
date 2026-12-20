// Arc Strike - Battle Physics Engine, Turn Manager, Combos, SS & Gimmicks

import { WORLD, ELEMENTS, HERO_MAP, getElementMultiplier, getHeroStats } from './data.js';
import { audio } from './audio.js';

const SUBSTEPS = 6;

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

function pointToSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export class BattleEngine {
  constructor(callbacks) {
    this.cb = callbacks || {};
    this.resetState();
  }

  resetState() {
    this.phase = 'idle'; // idle | aim | moving | post_shot | enemy_turn | wave_clear | boss_ko | victory | defeat
    this.quest = null;
    this.waveIndex = 0;
    this.allies = [];
    this.enemies = [];
    this.activeIdx = 0;
    this.hp = 100000;
    this.displayHp = 100000;
    this.maxHp = 100000;
    this.turn = 1;
    this.elapsedSec = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.totalShotDmg = 0;
    this.maxSingleDmg = 0;
    this.continuesUsed = 0;

    // Gimmicks & items
    this.dwWalls = []; // ['left','right','top','bottom']
    this.warps = [];
    this.mines = [];
    this.items = [];

    // Effects
    this.particles = [];
    this.floats = [];
    this.beams = [];
    this.rings = [];
    this.projectiles = []; // homing/spread/enemy shots
    this.clones = []; // shadow clone SS allies
    this.shake = 0;
    this.flash = 0;
    this.flashColor = '#ffffff';
    this.hitStop = 0;
    this.timeScale = 1;
    this.phaseTimer = 0;
    this.banner = null; // { text, sub, color, life, maxLife }
    this.callout = null; // friendship popup banner
    this.waveTrans = null; // seamless camera scroll transition state

    // Aiming & SS
    this.aiming = false;
    this.aimStart = { x: 0, y: 0 };
    this.aimCur = { x: 0, y: 0 };
    this.aimPower = 0;
    this.aimDir = { x: 0, y: -1 };
    this.ssArmed = false;
    this.ssActiveThisTurn = null;
    this.markedEnemies = new Set(); // for meteor/lightning SS
    this.lastPullTick = 0;

    // Enemy turn queue
    this.enemyQueue = [];
    this.enemyAtkTimer = 0;
    this.bossStarted = false;
    this.noDmgTaken = true;
    this.ambientTime = 0;
    this.koBurstTimer = 0;
  }

  startQuest(quest, partyIds, heroLevels = {}) {
    this.resetState();
    this.quest = quest;
    this.waveIndex = 0;

    const startPositions = [
      { x: 112, y: 492 },
      { x: 196, y: 522 },
      { x: 284, y: 522 },
      { x: 368, y: 492 },
    ];

    let totalHp = 0;
    this.allies = partyIds.map((id, i) => {
      const hero = HERO_MAP[id];
      const lv = heroLevels[id] || 50;
      const stats = getHeroStats(hero, lv);
      totalHp += stats.hp;
      return {
        idx: i,
        hero,
        stats,
        x: startPositions[i].x,
        y: startPositions[i].y,
        vx: 0,
        vy: 0,
        r: WORLD.ALLY_RADIUS,
        ssCd: hero.ss.turn,
        ssMax: hero.ss.turn,
        atkBuffTurns: 0,
        spdBuffTurns: 0,
        minesHeld: 0,
        friendTriggered: false,
        hitCooldowns: new Map(),
        dwCooldown: 0,
        warpCooldown: 0,
        trail: [],
        flash: 0,
        pulse: Math.random() * Math.PI * 2,
      };
    });

    this.maxHp = totalHp;
    this.hp = totalHp;
    this.displayHp = totalHp;
    this.activeIdx = 0;
    this.loadWave(0);
    audio.playBGM('battle');
    this.emitUI();
  }

  buildWaveData(idx) {
    const wave = this.quest.waves[idx];
    return {
      wave,
      dwWalls: wave.dwWalls ? [...wave.dwWalls] : [],
      warps: (wave.warps || []).map((w, i) => ({
        id: i + idx * 20,
        x: w.x,
        y: w.y,
        r: 25,
        rot: Math.random() * Math.PI * 2,
      })),
      mines: (wave.mines || []).map((m, i) => ({
        id: Date.now() + i + idx * 50,
        x: m.x,
        y: m.y,
        r: 18,
        cd: m.cd || 3,
        dmg: this.quest.mineDamage || 8500,
        pulse: Math.random() * 6,
      })),
      enemies: wave.enemies.map((e, i) => ({
        id: i + 1 + idx * 100,
        kind: e.kind,
        name: e.name,
        element: e.element,
        x: e.x,
        y: e.y,
        baseX: e.x,
        baseY: e.y,
        r: e.r,
        hp: e.hp,
        displayHp: e.hp,
        maxHp: e.hp,
        atk: e.atk,
        cd: e.cd,
        maxCd: e.maxCd || 3,
        pattern: e.pattern,
        gb: e.gb || 0,
        weakAngle: e.weakAngle !== undefined ? e.weakAngle : null,
        weakTimer: 0,
        flash: 0,
        shake: 0,
        alive: true,
        dying: 0,
        bob: Math.random() * Math.PI * 2,
        spawnScale: 1,
        bossImg: e.kind === 'boss' ? this.quest.bossImg : null,
      })),
    };
  }

  computeAllyTargets(nextEnemies) {
    return this.allies.map((a) => {
      let tx = clamp(a.x, WORLD.WALL + a.r + 4, WORLD.W - WORLD.WALL - a.r - 4);
      let ty = clamp(a.y, WORLD.WALL + a.r + 4, WORLD.H - WORLD.WALL - a.r - 4);
      for (const en of nextEnemies) {
        const d = dist(tx, ty, en.x, en.y);
        const minD = a.r + en.r + 14;
        if (d < minD) {
          const ang = Math.atan2(ty - en.y, tx - en.x) || Math.PI * 0.5;
          tx = clamp(en.x + Math.cos(ang) * minD, WORLD.WALL + a.r + 4, WORLD.W - WORLD.WALL - a.r - 4);
          ty = clamp(en.y + Math.sin(ang) * minD, WORLD.WALL + a.r + 4, WORLD.H - WORLD.WALL - a.r - 4);
        }
      }
      return { x: tx, y: ty };
    });
  }

  startWaveTransition() {
    const nextIdx = this.waveIndex + 1;
    const nextData = this.buildWaveData(nextIdx);
    const allyFrom = this.allies.map((a) => ({ x: a.x, y: a.y }));
    const allyTo = this.computeAllyTargets(nextData.enemies);

    // Clear moving allies / projectiles cleanly so allies rush seamlessly upward
    this.allies.forEach((a) => {
      a.vx = 0;
      a.vy = 0;
      a.friendTriggered = false;
      a.hitCooldowns.clear();
      a.dwCooldown = 0;
      a.warpCooldown = 0;
      this.spawnRing(a.x, a.y, 12, 48, '#6effa0', 0.44);
    });
    this.projectiles = [];
    this.clones = [];
    this.markedEnemies.clear();

    const speedLines = Array.from({ length: 24 }, () => ({
      x: Math.random() * WORLD.W,
      y: Math.random() * WORLD.H,
      len: 46 + Math.random() * 90,
      speed: 780 + Math.random() * 680,
      alpha: 0.25 + Math.random() * 0.45,
      w: 1.5 + Math.random() * 2.5,
    }));

    this.waveTrans = {
      stage: 'clear', // clear -> scroll -> land
      t: 0,
      clearDur: 0.42,
      scrollDur: nextData.wave.isBoss ? 0.94 : 0.78,
      landDur: nextData.wave.isBoss ? 0.36 : 0.26,
      progress: 0,
      gimmickScale: 0,
      oldDwWalls: [...this.dwWalls],
      oldWarps: this.warps.map((w) => ({ ...w })),
      oldMines: this.mines.map((m) => ({ ...m })),
      oldItems: this.items.map((it) => ({ ...it })),
      oldEnemies: this.enemies.map((e) => ({ ...e })),
      nextIdx,
      nextData,
      nextIsBoss: Boolean(nextData.wave.isBoss),
      allyFrom,
      allyTo,
      speedLines,
      scrollSoundPlayed: false,
    };

    // Heal allies right on stage clear!
    this.healTeam(Math.round(this.maxHp * 0.14));
    this.showBanner('STAGE CLEAR!', `${nextData.wave.label} ▸`, '#6effd3', 0.78);
    audio.sfx('buff');
    this.phase = 'wave_clear';
    this.ssArmed = false;
    this.emitUI();
  }

  loadWave(idx) {
    this.waveIndex = idx;
    const wave = this.quest.waves[idx];
    this.dwWalls = wave.dwWalls ? [...wave.dwWalls] : [];
    this.warps = (wave.warps || []).map((w, i) => ({
      id: i,
      x: w.x,
      y: w.y,
      r: 25,
      rot: Math.random() * Math.PI * 2,
    }));
    this.mines = (wave.mines || []).map((m, i) => ({
      id: Date.now() + i,
      x: m.x,
      y: m.y,
      r: 18,
      cd: m.cd || 3,
      dmg: this.quest.mineDamage || 8500,
      pulse: Math.random() * 6,
    }));

    this.enemies = wave.enemies.map((e, i) => ({
      id: i + 1 + idx * 100,
      kind: e.kind,
      name: e.name,
      element: e.element,
      x: e.x,
      y: e.y,
      baseX: e.x,
      baseY: e.y,
      r: e.r,
      hp: e.hp,
      displayHp: e.hp,
      maxHp: e.hp,
      atk: e.atk,
      cd: e.cd,
      maxCd: e.maxCd || 3,
      pattern: e.pattern,
      gb: e.gb || 0,
      weakAngle: e.weakAngle !== undefined ? e.weakAngle : null,
      weakTimer: 0,
      flash: 0,
      shake: 0,
      alive: true,
      dying: 0,
      bob: Math.random() * Math.PI * 2,
      spawnScale: 1,
      bossImg: e.kind === 'boss' ? this.quest.bossImg : null,
    }));

    // Keep items only occasionally? Clear projectiles & clones
    this.projectiles = [];
    this.clones = [];
    this.beams = [];
    this.markedEnemies.clear();
    this.allies.forEach((a) => {
      a.vx = 0;
      a.vy = 0;
      a.trail = [];
      a.friendTriggered = false;
      a.hitCooldowns.clear();
      a.dwCooldown = 0;
      a.warpCooldown = 0;
      // Keep allies softly inside lower half if they got pushed near top? No, keep Monst style position!
      a.x = clamp(a.x, WORLD.WALL + a.r + 4, WORLD.W - WORLD.WALL - a.r - 4);
      a.y = clamp(a.y, WORLD.WALL + a.r + 4, WORLD.H - WORLD.WALL - a.r - 4);
      // Avoid overlapping new enemies
      for (const en of this.enemies) {
        const d = dist(a.x, a.y, en.x, en.y);
        const minD = a.r + en.r + 12;
        if (d < minD) {
          const ang = Math.atan2(a.y - en.y, a.x - en.x) || Math.PI * 0.5;
          a.x = clamp(en.x + Math.cos(ang) * minD, WORLD.WALL + a.r + 4, WORLD.W - WORLD.WALL - a.r - 4);
          a.y = clamp(en.y + Math.sin(ang) * minD, WORLD.WALL + a.r + 4, WORLD.H - WORLD.WALL - a.r - 4);
        }
      }
    });

    if (wave.isBoss) {
      if (!this.bossStarted) {
        this.bossStarted = true;
        audio.playBGM('boss');
      }
      audio.sfx('boss_warning');
      this.showBanner('WARNING!', `BOSS: ${this.quest.bossName}`, '#ff4343', 1.85);
      this.flash = 0.35;
      this.flashColor = '#ff2a2a';
    } else {
      this.showBanner(wave.label, this.quest.name, '#ffd54f', 1.25);
    }

    // Spawn 1 helpful item on new wave (50% heart or buff)
    if (this.items.length < 2 && idx > 0) {
      this.spawnRandomItem();
    }
    this.phase = 'aim';
    this.ssArmed = false;
    this.emitUI();
  }

  showBanner(text, sub, color = '#ffd54f', duration = 1.4) {
    this.banner = { text, sub, color, life: duration, maxLife: duration };
  }

  showCallout(text, color = '#ffd54f') {
    this.callout = { text, color, life: 1.05, maxLife: 1.05 };
  }

  emitUI() {
    if (this.cb.onHUDUpdate) {
      this.cb.onHUDUpdate(this.getHUDSnapshot());
    }
  }

  getHUDSnapshot() {
    const wave = this.quest ? this.quest.waves[this.waveIndex] : null;
    const boss = this.enemies.find((e) => (e.kind === 'boss' || e.kind === 'miniboss') && e.alive);
    return {
      phase: this.phase,
      quest: this.quest,
      waveIndex: this.waveIndex,
      waveCount: this.quest ? this.quest.waves.length : 0,
      waveLabel: wave ? wave.label : '',
      isBossWave: Boolean(wave && wave.isBoss),
      turn: this.turn,
      speedTurn: this.quest ? this.quest.speedTurn : 20,
      hp: Math.max(0, Math.round(this.hp)),
      maxHp: this.maxHp,
      activeIdx: this.activeIdx,
      ssArmed: this.ssArmed,
      combo: this.combo,
      totalShotDmg: Math.round(this.totalShotDmg),
      elapsedSec: this.elapsedSec,
      boss: boss
        ? {
            name: boss.name,
            element: boss.element,
            hp: Math.max(0, Math.round(boss.hp)),
            maxHp: boss.maxHp,
            kind: boss.kind,
          }
        : null,
      allies: this.allies.map((a) => ({
        idx: a.idx,
        id: a.hero.id,
        name: a.hero.name,
        element: a.hero.element,
        img: a.hero.img,
        shotType: a.hero.shotType,
        ssCd: Math.max(0, a.ssCd),
        ssMax: a.ssMax,
        ssReady: a.ssCd <= 0,
        ssName: a.hero.ss.name,
        atkBuffTurns: a.atkBuffTurns,
        spdBuffTurns: a.spdBuffTurns,
        minesHeld: a.minesHeld,
      })),
    };
  }

  // ---------- Input: Pull & Release ----------
  pointerDown(wx, wy) {
    if (this.phase !== 'aim') return;
    this.aiming = true;
    this.aimStart = { x: wx, y: wy };
    this.aimCur = { x: wx, y: wy };
    this.aimPower = 0;
    this.lastPullTick = 0;
  }

  pointerMove(wx, wy) {
    if (!this.aiming || this.phase !== 'aim') return;
    this.aimCur = { x: wx, y: wy };
    const dx = this.aimStart.x - this.aimCur.x;
    const dy = this.aimStart.y - this.aimCur.y;
    const d = Math.hypot(dx, dy);
    this.aimPower = clamp((d - 16) / 118, 0, 1);
    if (d > 16) {
      this.aimDir = { x: dx / d, y: dy / d };
      const tickBucket = Math.floor(this.aimPower * 6);
      if (tickBucket > this.lastPullTick) {
        this.lastPullTick = tickBucket;
        audio.sfx('pull_tick', this.aimPower);
      }
    }
  }

  pointerUp() {
    if (!this.aiming || this.phase !== 'aim') {
      this.aiming = false;
      return;
    }
    this.aiming = false;
    if (this.aimPower < 0.08) {
      this.aimPower = 0;
      return;
    }
    this.launchActiveAlly();
  }

  toggleSS() {
    if (this.phase !== 'aim') return;
    const active = this.allies[this.activeIdx];
    if (!active || active.ssCd > 0) return;
    this.ssArmed = !this.ssArmed;
    if (this.ssArmed) {
      audio.sfx('ss_cutin');
      if (this.cb.onSSCutin) {
        this.cb.onSSCutin(active.hero);
      }
    } else {
      audio.sfx('ui_back');
    }
    this.emitUI();
  }

  continueBattle() {
    if (this.phase !== 'defeat') return;
    this.continuesUsed += 1;
    this.hp = this.maxHp;
    this.displayHp = this.maxHp;
    this.allies.forEach((a) => {
      a.ssCd = Math.max(0, a.ssCd - 2);
      a.atkBuffTurns = Math.max(a.atkBuffTurns, 2);
    });
    audio.sfx('heal');
    audio.playBGM(this.bossStarted ? 'boss' : 'battle');
    this.showBanner('REVIVE!', '全味方HP全回復！', '#4de1ff', 1.4);
    this.phase = 'aim';
    this.emitUI();
  }

  launchActiveAlly() {
    const active = this.allies[this.activeIdx];
    if (!active) return;

    this.combo = 0;
    this.totalShotDmg = 0;
    this.markedEnemies.clear();
    this.allies.forEach((a) => {
      a.friendTriggered = false;
      a.hitCooldowns.clear();
      a.trail = [];
    });

    const isSS = this.ssArmed && active.ssCd <= 0;
    this.ssActiveThisTurn = isSS ? active.hero.ss : null;
    this.ssArmed = false;

    const spdStat = active.stats.spd;
    const spdBuff = active.spdBuffTurns > 0 ? 1.32 : 1.0;
    const isPierceBase = active.hero.shotType === 'pierce';
    let speed = (isPierceBase ? 640 : 610) + (spdStat / 340) * 340;
    speed *= (0.42 + this.aimPower * 0.62) * spdBuff;

    if (isSS) {
      active.ssCd = active.ssMax;
      this.triggerLaunchSS(active, active.hero.ss, speed);
      if (active.hero.ss.type === 'weak_pierce' || active.hero.ss.type === 'rush_lightning') {
        speed *= 1.36;
      }
      if (active.hero.ss.type === 'command') {
        speed *= 1.24;
      }
    }

    active.vx = this.aimDir.x * speed;
    active.vy = this.aimDir.y * speed;
    this.spawnRing(active.x, active.y, 14, isSS ? 88 : 54, isSS ? '#ffe57f' : ELEMENTS[active.hero.element].color, 0.34);
    this.spawnBurst(active.x, active.y, isSS ? '#ffe066' : ELEMENTS[active.hero.element].light, isSS ? 20 : 10, 220);
    audio.sfx('shot');
    this.phase = 'moving';
    this.phaseTimer = 0;
    this.emitUI();
  }

  triggerLaunchSS(active, ss, speed) {
    this.showCallout(`SS: ${ss.name}!`, '#ffe066');
    this.flash = 0.28;
    this.flashColor = ELEMENTS[active.hero.element].light;
    this.shake = Math.max(this.shake, 7);

    if (ss.type === 'command') {
      // Launch all other allies toward nearest enemies!
      const liveEnemies = this.enemies.filter((e) => e.alive);
      this.allies.forEach((a) => {
        if (a.idx === active.idx) return;
        let tx = WORLD.W * 0.5;
        let ty = WORLD.H * 0.3;
        if (liveEnemies.length) {
          const target = liveEnemies[Math.floor(Math.random() * liveEnemies.length)];
          tx = target.x;
          ty = target.y;
        }
        const ang = Math.atan2(ty - a.y, tx - a.x);
        const s = (520 + (a.stats.spd / 320) * 280) * 1.1;
        a.vx = Math.cos(ang) * s;
        a.vy = Math.sin(ang) * s;
        this.spawnRing(a.x, a.y, 10, 48, '#ffd54f', 0.28);
      });
    } else if (ss.type === 'wave_laser') {
      // Giant piercing beam in aim direction
      audio.sfx('laser');
      this.fireBeam(
        active.x,
        active.y,
        this.aimDir.x,
        this.aimDir.y,
        54,
        ELEMENTS[active.hero.element].color,
        active.stats.atk * 18.5 * ss.mult,
        active.hero.element,
        true
      );
      this.shake = 12;
    } else if (ss.type === 'shadow_clone') {
      // Spawn 2 shadow clone balls flying in slight fan angle
      const baseAng = Math.atan2(this.aimDir.y, this.aimDir.x);
      [-0.36, 0.36].forEach((offset) => {
        const ang = baseAng + offset;
        this.clones.push({
          x: active.x,
          y: active.y,
          vx: Math.cos(ang) * speed * 1.08,
          vy: Math.sin(ang) * speed * 1.08,
          r: active.r * 0.9,
          hero: active.hero,
          stats: active.stats,
          hitCooldowns: new Map(),
          trail: [],
          life: 3.4,
        });
      });
    } else if (ss.type === 'heal_wave') {
      const healAmt = ss.heal || 24000;
      this.healTeam(healAmt);
      this.spawnRing(active.x, active.y, 20, 320, '#6bf0ff', 0.65);
      audio.sfx('heal');
      this.enemies.filter((e) => e.alive).forEach((en) => {
        this.damageEnemy(en, active.stats.atk * 9.5, active.hero.element, false, en.x, en.y, '#6bf0ff');
      });
    }
  }

  // ---------- Main Update Loop ----------
  update(rawDt) {
    const dt = Math.min(0.033, rawDt);
    this.ambientTime += dt;

    if (this.phase === 'aim' || this.phase === 'moving' || this.phase === 'post_shot' || this.phase === 'enemy_turn') {
      this.elapsedSec += dt;
    }

    // Visual decays
    this.shake = Math.max(0, this.shake - dt * 36);
    this.flash = Math.max(0, this.flash - dt * 1.8);
    if (this.banner) {
      this.banner.life -= dt;
      if (this.banner.life <= 0) this.banner = null;
    }
    if (this.callout) {
      this.callout.life -= dt;
      if (this.callout.life <= 0) this.callout = null;
    }

    // Smooth HP bars
    this.displayHp += (this.hp - this.displayHp) * Math.min(1, dt * 8);
    this.enemies.forEach((e) => {
      e.bob += dt * 2.4;
      e.flash = Math.max(0, e.flash - dt * 5);
      e.shake = Math.max(0, e.shake - dt * 30);
      e.weakTimer = Math.max(0, e.weakTimer - dt * 2);
      e.displayHp += (Math.max(0, e.hp) - e.displayHp) * Math.min(1, dt * 10);
      if (e.dying > 0) e.dying -= dt;
    });
    this.allies.forEach((a) => {
      a.pulse += dt * 4;
      a.flash = Math.max(0, a.flash - dt * 4);
      a.dwCooldown = Math.max(0, a.dwCooldown - dt);
      a.warpCooldown = Math.max(0, a.warpCooldown - dt);
    });
    this.warps.forEach((w) => (w.rot += dt * 3.1));
    this.mines.forEach((m) => (m.pulse += dt * 5));
    this.items.forEach((it) => (it.bob += dt * 4));

    // Update FX
    this.updateFX(dt);

    // Hit stop freeze
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      return;
    }

    const simDt = dt * this.timeScale;

    if (this.phase === 'moving') {
      this.updateMoving(simDt);
    } else if (this.phase === 'post_shot') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) this.afterShotSettled();
    } else if (this.phase === 'enemy_turn') {
      this.updateEnemyTurn(dt);
    } else if (this.phase === 'wave_clear') {
      this.updateWaveTransition(dt);
    } else if (this.phase === 'boss_ko') {
      this.phaseTimer -= dt;
      this.koBurstTimer -= dt;
      if (this.koBurstTimer <= 0) {
        this.koBurstTimer = 0.14;
        const boss = this.enemies.find((e) => e.kind === 'boss');
        if (boss) {
          const rx = boss.x + (Math.random() - 0.5) * boss.r * 1.9;
          const ry = boss.y + (Math.random() - 0.5) * boss.r * 1.9;
          this.spawnBurst(rx, ry, Math.random() > 0.4 ? '#ffe066' : '#ff6b45', 18, 280);
          this.spawnRing(rx, ry, 10, 74, '#ffffff', 0.35);
          this.shake = Math.max(this.shake, 11);
        }
      }
      if (this.phaseTimer <= 0) {
        this.timeScale = 1;
        this.phase = 'victory';
        audio.stopBGM();
        audio.sfx('clear_fanfare');
        setTimeout(() => {
          if (this.phase === 'victory') audio.playBGM('clear');
        }, 1250);
        if (this.cb.onVictory) {
          this.cb.onVictory(this.buildResultSummary());
        }
      }
    }
  }

  updateMoving(dt) {
    this.phaseTimer += dt;
    const active = this.allies[this.activeIdx];
    const subDt = dt / SUBSTEPS;

    // Cooldowns on hit map
    const tickCooldowns = (unit) => {
      for (const [k, v] of unit.hitCooldowns.entries()) {
        if (v - dt <= 0) unit.hitCooldowns.delete(k);
        else unit.hitCooldowns.set(k, v - dt);
      }
    };
    this.allies.forEach(tickCooldowns);
    this.clones.forEach(tickCooldowns);

    for (let s = 0; s < SUBSTEPS; s++) {
      // Allies physics
      for (const a of this.allies) {
        const spd = Math.hypot(a.vx, a.vy);
        if (spd < 4) continue;
        a.x += a.vx * subDt;
        a.y += a.vy * subDt;
        this.handleWalls(a);
        this.handleGimmicks(a, subDt);
        this.handleEnemyCollisions(a, a.idx === this.activeIdx);
        this.handleItemPickup(a);
      }
      // Shadow clones
      for (const c of this.clones) {
        if (c.life <= 0) continue;
        c.x += c.vx * subDt;
        c.y += c.vy * subDt;
        this.handleWalls(c, true);
        this.handleEnemyCollisions(c, false, true);
      }
      // Check friendship triggers (active hitting idle allies)
      if (active) {
        for (const other of this.allies) {
          if (other.idx === active.idx || other.friendTriggered) continue;
          if (dist(active.x, active.y, other.x, other.y) < active.r + other.r + 3) {
            this.triggerFriendship(other, false);
          }
        }
      }
    }

    // Apply friction & trails
    const applyDrag = (unit, isClone = false) => {
      const spd = Math.hypot(unit.vx, unit.vy);
      if (spd <= 0.1) return false;
      const inGB = !isClone && !unit.hero.abilities.includes('AG') && this.enemies.some((e) => e.alive && e.gb > 0 && dist(unit.x, unit.y, e.x, e.y) < e.gb);
      let baseDrag = unit.hero.shotType === 'pierce' ? 0.9912 : 0.9938;
      if (this.ssActiveThisTurn && (this.ssActiveThisTurn.type === 'weak_pierce' || this.ssActiveThisTurn.type === 'rush_lightning')) {
        baseDrag = 0.995;
      }
      if (inGB) baseDrag *= 0.958;
      // Scale drag by frame dt (normalized at 60fps)
      const dragPow = Math.pow(baseDrag, dt * 60);
      unit.vx *= dragPow;
      unit.vy *= dragPow;
      unit.trail.push({ x: unit.x, y: unit.y, a: 1 });
      if (unit.trail.length > 14) unit.trail.shift();

      if (Math.hypot(unit.vx, unit.vy) < (inGB ? 36 : 48) || this.phaseTimer > 4.6) {
        unit.vx = 0;
        unit.vy = 0;
        return false;
      }
      return true;
    };

    let anyMoving = false;
    this.allies.forEach((a) => {
      if (applyDrag(a, false)) anyMoving = true;
      a.trail.forEach((tr) => (tr.a -= dt * 3.8));
      a.trail = a.trail.filter((tr) => tr.a > 0);
    });
    this.clones.forEach((c) => {
      c.life -= dt;
      if (c.life <= 0) {
        c.vx = 0;
        c.vy = 0;
      } else if (applyDrag(c, true)) {
        anyMoving = true;
      }
    });
    this.clones = this.clones.filter((c) => c.life > 0);

    // Check if wave cleared mid-flight!
    if (this.checkWaveCleared()) return;

    // Wait for homing projectiles to finish too
    const anyAllyProj = this.projectiles.some((p) => p.from === 'ally');
    if (!anyMoving && !anyAllyProj) {
      // Trigger stop-time SS follow-ups (meteor / lightning)
      this.triggerStopSS();
      this.phase = 'post_shot';
      this.phaseTimer = this.markedEnemies.size > 0 ? 0.85 : 0.35;
      this.emitUI();
    }
  }

  handleWalls(unit, isClone = false) {
    const minX = WORLD.WALL + unit.r;
    const maxX = WORLD.W - WORLD.WALL - unit.r;
    const minY = WORLD.WALL + unit.r;
    const maxY = WORLD.H - WORLD.WALL - unit.r;
    let hitWall = null;

    if (unit.x < minX) {
      unit.x = minX;
      unit.vx = Math.abs(unit.vx) * 0.985;
      hitWall = 'left';
    } else if (unit.x > maxX) {
      unit.x = maxX;
      unit.vx = -Math.abs(unit.vx) * 0.985;
      hitWall = 'right';
    }
    if (unit.y < minY) {
      unit.y = minY;
      unit.vy = Math.abs(unit.vy) * 0.985;
      hitWall = hitWall || 'top';
    } else if (unit.y > maxY) {
      unit.y = maxY;
      unit.vy = -Math.abs(unit.vy) * 0.985;
      hitWall = hitWall || 'bottom';
    }

    if (hitWall) {
      audio.sfx('bounce_wall');
      this.spawnBurst(unit.x, unit.y, '#ffffff', 5, 110);
      if (!isClone && this.dwWalls.includes(hitWall) && !unit.hero.abilities.includes('ADW') && unit.dwCooldown <= 0) {
        unit.dwCooldown = 0.42;
        const dmg = this.quest.dwDamage || 6500;
        this.damageTeam(dmg, unit.x, unit.y, 'DW!');
        audio.sfx('dw_zap');
        this.flash = 0.2;
        this.flashColor = '#ff2a2a';
      }
    }
  }

  handleGimmicks(ally) {
    // Warps
    if (ally.warpCooldown <= 0 && !ally.hero.abilities.includes('AW') && this.warps.length >= 2) {
      for (const w of this.warps) {
        if (dist(ally.x, ally.y, w.x, w.y) < w.r + ally.r * 0.45) {
          const others = this.warps.filter((o) => o.id !== w.id);
          const dest = others[Math.floor(Math.random() * others.length)];
          this.spawnRing(ally.x, ally.y, 12, 46, '#c47dff', 0.28);
          ally.x = dest.x;
          ally.y = dest.y;
          ally.warpCooldown = 0.85;
          this.spawnRing(ally.x, ally.y, 12, 48, '#e0b3ff', 0.3);
          audio.sfx('warp');
          this.addFloat(ally.x, ally.y - 26, 'WARP!', '#d89eff', 14);
          break;
        }
      }
    }

    // Mines
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (dist(ally.x, ally.y, m.x, m.y) < m.r + ally.r) {
        this.mines.splice(i, 1);
        if (ally.hero.abilities.includes('MS')) {
          ally.minesHeld = Math.min(4, ally.minesHeld + 1);
          audio.sfx('buff');
          this.spawnBurst(m.x, m.y, '#ffe066', 10, 140);
          this.addFloat(m.x, m.y - 16, '回収! ATK UP', '#ffe066', 13);
        } else {
          audio.sfx('mine_boom');
          this.spawnBurst(m.x, m.y, '#ff6d3f', 18, 220);
          this.spawnRing(m.x, m.y, 10, 72, '#ff6d3f', 0.35);
          this.damageTeam(m.dmg, m.x, m.y, '地雷!');
        }
      }
    }
  }

  handleEnemyCollisions(unit, isMainShot, isClone = false) {
    const isPierce =
      unit.hero.shotType === 'pierce' ||
      (isMainShot && this.ssActiveThisTurn && this.ssActiveThisTurn.type === 'weak_pierce');

    for (const en of this.enemies) {
      if (!en.alive) continue;
      const d = dist(unit.x, unit.y, en.x, en.y);
      const minD = unit.r + en.r;
      if (d >= minD) continue;

      if (isPierce) {
        if (unit.hitCooldowns.has(en.id)) continue;
        unit.hitCooldowns.set(en.id, 0.22);
        // Gentle pierce slow
        unit.vx *= 0.90;
        unit.vy *= 0.90;
      } else {
        // Elastic bounce with pushout
        const nx = (unit.x - en.x) / (d || 1);
        const ny = (unit.y - en.y) / (d || 1);
        unit.x = en.x + nx * (minD + 0.6);
        unit.y = en.y + ny * (minD + 0.6);
        const dot = unit.vx * nx + unit.vy * ny;
        if (dot < 0) {
          unit.vx = (unit.vx - 2 * dot * nx) * 0.96;
          unit.vy = (unit.vy - 2 * dot * ny) * 0.96;
        }
        if (unit.hitCooldowns.has(en.id)) continue;
        unit.hitCooldowns.set(en.id, 0.055);
      }

      // Compute weakpoint hit
      let isWeak = false;
      if (en.weakAngle !== null) {
        const wx = en.x + Math.cos(en.weakAngle) * (en.r * 0.72);
        const wy = en.y + Math.sin(en.weakAngle) * (en.r * 0.72);
        if (dist(unit.x, unit.y, wx, wy) < unit.r + 27) {
          isWeak = true;
          en.weakTimer = 0.45;
        }
      }

      // Damage formula
      let dmg = unit.stats.atk * 2.55;
      if (unit.atkBuffTurns > 0) dmg *= 1.5;
      if (!isClone && unit.minesHeld > 0) {
        dmg *= 1.5;
        unit.minesHeld -= 1;
      }
      if (isMainShot && this.ssActiveThisTurn) {
        dmg *= this.ssActiveThisTurn.mult || 1.4;
      }
      if (isClone) dmg *= 0.68;

      const elMult = getElementMultiplier(unit.hero.element, en.element);
      dmg *= elMult;
      if (isWeak) {
        dmg *= isMainShot && this.ssActiveThisTurn && this.ssActiveThisTurn.type === 'weak_pierce' ? 3.8 : 3.0;
      }
      // Subtle random feel
      dmg *= 0.96 + Math.random() * 0.08;

      // Mark for meteor / lightning SS
      if (isMainShot && this.ssActiveThisTurn && (this.ssActiveThisTurn.type === 'meteor' || this.ssActiveThisTurn.type === 'rush_lightning')) {
        this.markedEnemies.add(en.id);
      }

      const hitX = (unit.x + en.x) * 0.5;
      const hitY = (unit.y + en.y) * 0.5;
      this.damageEnemy(en, dmg, unit.hero.element, isWeak, hitX, hitY, ELEMENTS[unit.hero.element].color);
    }
  }

  handleItemPickup(ally) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (dist(ally.x, ally.y, it.x, it.y) < ally.r + 20) {
        this.items.splice(i, 1);
        if (it.type === 'heart') {
          const pct = it.tier === 3 ? 0.55 : it.tier === 2 ? 0.34 : 0.16;
          this.healTeam(Math.round(this.maxHp * pct));
          audio.sfx('heal');
          this.addFloat(it.x, it.y - 10, it.tier === 3 ? '金ハート!' : 'HP回復!', '#7bffa8', 15);
        } else if (it.type === 'sword') {
          ally.atkBuffTurns = 3;
          audio.sfx('buff');
          this.spawnRing(ally.x, ally.y, 10, 48, '#ff7d57', 0.3);
          this.addFloat(it.x, it.y - 10, 'ATK 1.5x!', '#ff8c66', 15);
        } else if (it.type === 'boot') {
          ally.spdBuffTurns = 3;
          audio.sfx('buff');
          this.spawnRing(ally.x, ally.y, 10, 48, '#5cf2ff', 0.3);
          this.addFloat(it.x, it.y - 10, 'SPD UP!', '#6ff0ff', 15);
        } else if (it.type === 'clock') {
          this.allies.forEach((a) => {
            a.ssCd = Math.max(0, a.ssCd - 2);
          });
          audio.sfx('ss_ready');
          this.addFloat(it.x, it.y - 10, 'SS短縮 -2!', '#ffe066', 15);
        }
        this.emitUI();
      }
    }
  }

  // ---------- Friendship Combos ----------
  triggerFriendship(ally, fromChain = false) {
    if (ally.friendTriggered) return;
    ally.friendTriggered = true;
    ally.flash = 1;
    const fc = ally.hero.friendship;
    const el = ally.hero.element;
    const col = ELEMENTS[el].color;
    const mult = ally.atkBuffTurns > 0 ? 1.5 : 1.0;

    if (!fromChain) {
      audio.sfx('friendship');
      this.showCallout(`${ally.hero.name}: ${fc.name}!`, col);
    }
    this.spawnRing(ally.x, ally.y, 16, 62, col, 0.32);

    if (fc.type === 'explosion') {
      audio.sfx('explosion');
      this.spawnRing(ally.x, ally.y, 16, fc.radius, col, 0.36);
      this.spawnBurst(ally.x, ally.y, col, 22, 240);
      this.shake = Math.max(this.shake, 5.5);
      this.enemies.forEach((en) => {
        if (!en.alive) return;
        if (dist(ally.x, ally.y, en.x, en.y) <= fc.radius + en.r) {
          this.damageEnemy(en, fc.power * mult * getElementMultiplier(el, en.element), el, false, en.x, en.y, col);
        }
      });
      // Chain trigger nearby allies!
      this.allies.forEach((other) => {
        if (!other.friendTriggered && dist(ally.x, ally.y, other.x, other.y) <= fc.radius + other.r) {
          this.triggerFriendship(other, true);
        }
      });
    } else if (fc.type === 'cross_laser') {
      audio.sfx('laser');
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      dirs.forEach(([dx, dy]) => {
        this.fireBeam(ally.x, ally.y, dx, dy, 26, col, fc.power * mult, el, false);
      });
    } else if (fc.type === 'lockon_laser') {
      const target = this.getNearestEnemy(ally.x, ally.y);
      if (target) {
        audio.sfx('laser');
        const ang = Math.atan2(target.y - ally.y, target.x - ally.x);
        this.fireBeam(ally.x, ally.y, Math.cos(ang), Math.sin(ang), 34, col, fc.power * mult, el, false);
      }
    } else if (fc.type === 'homing' || fc.type === 'heal_homing') {
      if (fc.heal) {
        this.healTeam(fc.heal);
        audio.sfx('heal');
      }
      const count = fc.count || 6;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count;
        this.projectiles.push({
          from: 'ally',
          type: 'homing',
          x: ally.x,
          y: ally.y,
          vx: Math.cos(ang) * 260,
          vy: Math.sin(ang) * 260,
          r: 7,
          color: col,
          element: el,
          dmg: fc.power * mult,
          life: 2.2,
          delay: i * 0.045,
        });
      }
      audio.sfx('homing');
    } else if (fc.type === 'spread') {
      const count = fc.count || 12;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count;
        this.projectiles.push({
          from: 'ally',
          type: 'bullet',
          x: ally.x,
          y: ally.y,
          vx: Math.cos(ang) * 520,
          vy: Math.sin(ang) * 520,
          r: 7,
          color: col,
          element: el,
          dmg: fc.power * mult,
          life: 1.3,
          delay: 0,
        });
      }
      audio.sfx('homing');
    } else if (fc.type === 'energy_circle') {
      audio.sfx('explosion');
      this.spawnRing(ally.x, ally.y, 44, fc.radius, col, 0.44);
      this.spawnRing(ally.x, ally.y, 26, fc.radius * 0.72, '#ffffff', 0.34);
      this.enemies.forEach((en) => {
        if (!en.alive) return;
        if (dist(ally.x, ally.y, en.x, en.y) <= fc.radius + en.r) {
          this.damageEnemy(en, fc.power * mult * getElementMultiplier(el, en.element), el, false, en.x, en.y, col);
        }
      });
    }
  }

  fireBeam(x, y, dx, dy, width, color, power, element, isGiant) {
    const len = 760;
    const x2 = x + dx * len;
    const y2 = y + dy * len;
    this.beams.push({ x1: x, y1: y, x2, y2, width, color, life: isGiant ? 0.56 : 0.38, maxLife: isGiant ? 0.56 : 0.38 });
    this.enemies.forEach((en) => {
      if (!en.alive) return;
      const d = pointToSegDist(en.x, en.y, x, y, x2, y2);
      if (d <= width * 0.55 + en.r) {
        const elMult = getElementMultiplier(element, en.element);
        this.damageEnemy(en, power * elMult, element, false, en.x, en.y, color);
      }
    });
  }

  triggerStopSS() {
    if (!this.ssActiveThisTurn || this.markedEnemies.size === 0) return;
    const active = this.allies[this.activeIdx];
    const isMeteor = this.ssActiveThisTurn.type === 'meteor';
    const col = isMeteor ? '#ff7043' : '#64ffda';
    audio.sfx(isMeteor ? 'explosion' : 'laser');
    this.shake = 13;
    this.flash = 0.25;
    this.flashColor = col;

    this.markedEnemies.forEach((eid) => {
      const en = this.enemies.find((e) => e.id === eid && e.alive);
      if (!en) return;
      const dmg = active.stats.atk * (isMeteor ? 17.5 : 13.5) * getElementMultiplier(active.hero.element, en.element);
      this.spawnBurst(en.x, en.y, col, 28, 300);
      this.spawnRing(en.x, en.y, 12, 96, col, 0.48);
      if (!isMeteor) {
        this.beams.push({ x1: en.x, y1: 0, x2: en.x, y2: en.y + 40, width: 32, color: col, life: 0.45, maxLife: 0.45 });
      }
      this.damageEnemy(en, dmg, active.hero.element, false, en.x, en.y, col);
    });
    this.markedEnemies.clear();
  }

  // ---------- Damage & Healing ----------
  damageEnemy(en, amount, element, isWeak, fx, fy, color) {
    if (!en.alive) return;
    const dmg = Math.max(100, Math.round(amount));
    en.hp -= dmg;
    en.flash = 1;
    en.shake = isWeak ? 10 : 5;
    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.totalShotDmg += dmg;
    this.maxSingleDmg = Math.max(this.maxSingleDmg, dmg);

    const elMult = getElementMultiplier(element, en.element);
    if (isWeak) {
      audio.sfx('hit_weak', this.combo);
      this.hitStop = Math.max(this.hitStop, 0.036);
      this.shake = Math.max(this.shake, 7.5);
      this.spawnBurst(fx, fy, '#fff176', 14, 240);
      this.addFloat(fx, fy - 14, `WEAK! ${dmg.toLocaleString()}`, '#ffe047', 19);
    } else if (elMult > 1.05) {
      audio.sfx('hit_effective', this.combo);
      this.spawnBurst(fx, fy, color || '#fff', 7, 160);
      this.addFloat(fx, fy - 10, `${dmg.toLocaleString()}`, '#ff9f43', 15);
    } else if (elMult < 0.95) {
      audio.sfx('hit_resist');
      this.addFloat(fx, fy - 10, `${dmg.toLocaleString()}`, '#9bb2cc', 13);
    } else {
      audio.sfx('hit_normal', this.combo);
      this.spawnBurst(fx, fy, color || '#fff', 6, 140);
      this.addFloat(fx, fy - 10, `${dmg.toLocaleString()}`, '#ffffff', 14);
    }

    if (en.hp <= 0) {
      en.hp = 0;
      en.alive = false;
      en.dying = 0.45;
      audio.sfx('enemy_die');
      this.spawnBurst(en.x, en.y, ELEMENTS[en.element].color, en.kind === 'boss' ? 42 : 24, en.kind === 'boss' ? 320 : 210);
      this.spawnRing(en.x, en.y, 16, en.r * 2.1, '#ffffff', 0.4);
      this.shake = Math.max(this.shake, en.kind === 'boss' ? 16 : 8);
      // If a boss dies, clear remaining mobs on this wave too (classic Monst!)
      if (en.kind === 'boss') {
        this.enemies.forEach((other) => {
          if (other.alive) {
            other.alive = false;
            other.dying = 0.35;
            this.spawnBurst(other.x, other.y, '#ffe066', 14, 170);
          }
        });
      }
      this.checkWaveCleared();
    }
    this.emitUI();
  }

  damageTeam(amount, fx, fy, label = '') {
    const dmg = Math.max(100, Math.round(amount));
    this.hp = Math.max(0, this.hp - dmg);
    this.noDmgTaken = false;
    this.shake = Math.max(this.shake, 7);
    this.flash = Math.max(this.flash, 0.22);
    this.flashColor = '#ff2a2a';
    this.addFloat(fx, fy - 12, label ? `${label} -${dmg.toLocaleString()}` : `-${dmg.toLocaleString()}`, '#ff6b6b', 16);
    this.emitUI();
  }

  healTeam(amount) {
    const heal = Math.round(amount);
    const prev = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + heal);
    const real = Math.round(this.hp - prev);
    if (real > 0) {
      this.addFloat(WORLD.W * 0.5, WORLD.H - 72, `+${real.toLocaleString()} HP`, '#6effa0', 17);
    }
    this.emitUI();
  }

  // ---------- Wave / Turn Transitions ----------
  checkWaveCleared() {
    if (this.phase === 'wave_clear' || this.phase === 'boss_ko' || this.phase === 'victory') return false;
    const anyAlive = this.enemies.some((e) => e.alive);
    if (anyAlive) return false;

    const isLastWave = this.waveIndex >= this.quest.waves.length - 1;
    if (isLastWave) {
      this.phase = 'boss_ko';
      this.phaseTimer = 1.45;
      this.koBurstTimer = 0.05;
      this.timeScale = 0.16;
      this.flash = 0.65;
      this.flashColor = '#ffffff';
      this.shake = 18;
      audio.sfx('boss_ko');
      this.showBanner('KNOCK OUT!!', `${this.quest.bossName} 撃破！`, '#ffe047', 1.6);
      this.emitUI();
      return true;
    }

    this.startWaveTransition();
    return true;
  }

  updateWaveTransition(dt) {
    const wt = this.waveTrans;
    if (!wt) {
      this.loadWave(this.waveIndex + 1);
      return;
    }

    wt.t += dt;

    // Rushing vertical speed lines (camera pans upward, world scrolls downward!)
    wt.speedLines.forEach((sl) => {
      sl.y += sl.speed * dt;
      if (sl.y > WORLD.H + sl.len) {
        sl.y = -sl.len;
        sl.x = Math.random() * WORLD.W;
      }
    });
    wt.nextData.warps.forEach((w) => (w.rot += dt * 3.1));
    wt.nextData.mines.forEach((m) => (m.pulse += dt * 5));
    wt.nextData.enemies.forEach((e) => (e.bob += dt * 2.4));

    if (wt.stage === 'clear') {
      if (wt.t >= wt.clearDur) {
        wt.stage = 'scroll';
        wt.t = 0;
        if (!wt.scrollSoundPlayed) {
          wt.scrollSoundPlayed = true;
          audio.sfx('wave_scroll');
        }
        if (wt.nextIsBoss && !this.bossStarted) {
          this.bossStarted = true;
          audio.playBGM('boss');
        }
      }
    } else if (wt.stage === 'scroll') {
      const u = clamp(wt.t / wt.scrollDur, 0, 1);
      // Smooth easeInOutCubic camera pan
      const eased = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      wt.progress = eased;

      // Slide allies smoothly to non-overlapping positions with breeze trails
      this.allies.forEach((a, i) => {
        a.x = wt.allyFrom[i].x + (wt.allyTo[i].x - wt.allyFrom[i].x) * eased;
        a.y = wt.allyFrom[i].y + (wt.allyTo[i].y - wt.allyFrom[i].y) * eased;
        if (Math.random() < 0.7) {
          a.trail.push({ x: a.x, y: a.y + 8, a: 0.72 });
          if (a.trail.length > 9) a.trail.shift();
        }
        a.trail.forEach((tr) => {
          tr.y += dt * 290;
          tr.a -= dt * 3.2;
        });
        a.trail = a.trail.filter((tr) => tr.a > 0);
      });

      if (u >= 1) {
        wt.stage = 'land';
        wt.t = 0;
        wt.progress = 1;
        this.waveIndex = wt.nextIdx;
        this.dwWalls = wt.nextData.dwWalls;
        this.warps = wt.nextData.warps;
        this.mines = wt.nextData.mines;
        this.enemies = wt.nextData.enemies;
        this.enemies.forEach((en) => {
          en.spawnScale = 0.72;
          this.spawnRing(en.x, en.y, en.r * 0.45, en.r * 1.7, ELEMENTS[en.element].light, 0.36);
        });
        if (this.items.length < 2) {
          this.spawnRandomItem();
        }
        if (wt.nextIsBoss) {
          audio.sfx('boss_warning');
          this.shake = 14;
          this.flash = 0.4;
          this.flashColor = '#ff2a2a';
          this.showBanner('WARNING!', `BOSS: ${this.quest.bossName}`, '#ff4343', 1.65);
        } else {
          audio.sfx('enemy_pop');
          this.shake = 4.5;
        }
        this.emitUI();
      }
    } else if (wt.stage === 'land') {
      const u = clamp(wt.t / wt.landDur, 0, 1);
      const backOut = 1 + 2.1 * Math.pow(u - 1, 3) + 1.1 * Math.pow(u - 1, 2);
      wt.gimmickScale = Math.max(0.01, backOut);
      this.enemies.forEach((en) => {
        en.spawnScale = 0.72 + backOut * 0.28;
      });
      this.allies.forEach((a) => {
        a.trail.forEach((tr) => (tr.a -= dt * 4.5));
        a.trail = a.trail.filter((tr) => tr.a > 0);
      });

      if (u >= 1) {
        this.enemies.forEach((en) => (en.spawnScale = 1));
        this.allies.forEach((a) => (a.trail = []));
        this.waveTrans = null;
        this.phase = 'aim';
        this.emitUI();
      }
    }
  }

  afterShotSettled() {
    if (this.checkWaveCleared()) return;
    if (this.hp <= 0) {
      this.triggerDefeat();
      return;
    }

    // Queue enemies whose countdown hits 0
    this.enemyQueue = [];
    this.enemies.forEach((en) => {
      if (!en.alive) return;
      en.cd -= 1;
      if (en.cd <= 0) {
        this.enemyQueue.push(en);
        en.cd = en.maxCd;
      }
    });

    if (this.enemyQueue.length > 0) {
      this.phase = 'enemy_turn';
      this.enemyAtkTimer = 0.28;
    } else {
      this.beginNextPlayerTurn();
    }
    this.emitUI();
  }

  updateEnemyTurn(dt) {
    this.enemyAtkTimer -= dt;
    if (this.enemyAtkTimer > 0) return;

    if (this.enemyQueue.length > 0) {
      const en = this.enemyQueue.shift();
      if (en.alive) {
        this.performEnemyAttack(en);
      }
      if (this.hp <= 0) {
        this.triggerDefeat();
        return;
      }
      this.enemyAtkTimer = 0.42;
      return;
    }

    // Also tick down mines
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.cd -= 1;
      if (m.cd <= 0) {
        this.mines.splice(i, 1);
        audio.sfx('mine_boom');
        this.spawnBurst(m.x, m.y, '#ff5733', 20, 220);
        this.damageTeam(m.dmg, m.x, m.y, '爆発!');
      }
    }
    if (this.hp <= 0) {
      this.triggerDefeat();
      return;
    }

    this.beginNextPlayerTurn();
  }

  performEnemyAttack(en) {
    audio.sfx('enemy_attack');
    const col = ELEMENTS[en.element].color;
    en.flash = 0.8;
    this.spawnRing(en.x, en.y, 18, en.r + 36, col, 0.3);

    const dmg = en.atk;
    if (en.pattern === 'laser_cross') {
      this.beams.push(
        { x1: en.x, y1: 0, x2: en.x, y2: WORLD.H, width: 22, color: col, life: 0.32, maxLife: 0.32 },
        { x1: 0, y1: en.y, x2: WORLD.W, y2: en.y, width: 22, color: col, life: 0.32, maxLife: 0.32 }
      );
      this.damageTeam(dmg, en.x, en.y + 40, 'レーザー');
    } else if (en.pattern === 'homing') {
      for (let i = 0; i < 4; i++) {
        const ang = (Math.PI * 2 * i) / 4;
        this.projectiles.push({
          from: 'enemy',
          type: 'homing_fx',
          x: en.x,
          y: en.y,
          vx: Math.cos(ang) * 180,
          vy: Math.sin(ang) * 180,
          r: 7,
          color: col,
          life: 0.55,
          delay: i * 0.04,
        });
      }
      this.damageTeam(dmg, en.x, en.y + 20, 'ホーミング');
    } else if (en.pattern === 'boss_storm' || en.pattern === 'boss_inferno' || en.pattern === 'boss_tsunami' || en.pattern === 'boss_genesis') {
      this.spawnRing(en.x, en.y, 20, 220, col, 0.45);
      this.spawnBurst(en.x, en.y, col, 26, 260);
      this.damageTeam(dmg, WORLD.W * 0.5, en.y + en.r + 12, '強攻撃!');
      if (en.pattern === 'boss_genesis' && this.mines.length < 3) {
        this.mines.push({
          id: Date.now() + Math.random(),
          x: 90 + Math.random() * 300,
          y: 260 + Math.random() * 200,
          r: 18,
          cd: 3,
          dmg: this.quest.mineDamage || 9200,
          pulse: 0,
        });
      }
    } else {
      this.spawnBurst(en.x, en.y, col, 14, 180);
      this.damageTeam(dmg, en.x, en.y + 18);
    }
  }

  beginNextPlayerTurn() {
    this.turn += 1;
    this.activeIdx = (this.activeIdx + 1) % this.allies.length;
    this.ssActiveThisTurn = null;
    this.ssArmed = false;

    // Tick buffs & SS cooldowns (all allies reduce by 1 per turn)
    this.allies.forEach((a) => {
      if (a.atkBuffTurns > 0) a.atkBuffTurns -= 1;
      if (a.spdBuffTurns > 0) a.spdBuffTurns -= 1;
      if (a.ssCd > 0) {
        const prev = a.ssCd;
        a.ssCd -= 1;
        if (prev > 0 && a.ssCd === 0 && a.idx === this.activeIdx) {
          audio.sfx('ss_ready');
          this.showCallout(`${a.hero.name} SS READY!`, '#ffe066');
        }
      }
    });

    // Grow hearts & spawn random item
    this.items.forEach((it) => {
      if (it.type === 'heart' && it.tier < 3) {
        it.age += 1;
        if (it.age >= 2) {
          it.age = 0;
          it.tier += 1;
        }
      }
    });
    if (this.items.length < 2 && Math.random() < 0.55) {
      this.spawnRandomItem();
    }

    this.phase = 'aim';
    this.emitUI();
  }

  spawnRandomItem() {
    const roll = Math.random();
    let type = 'heart';
    if (this.hp / this.maxHp < 0.58 && roll < 0.65) type = 'heart';
    else if (roll < 0.36) type = 'heart';
    else if (roll < 0.64) type = 'sword';
    else if (roll < 0.85) type = 'boot';
    else type = 'clock';

    for (let tries = 0; tries < 10; tries++) {
      const x = 68 + Math.random() * (WORLD.W - 136);
      const y = 130 + Math.random() * (WORLD.H - 220);
      const blocked =
        this.enemies.some((e) => e.alive && dist(x, y, e.x, e.y) < e.r + 34) ||
        this.allies.some((a) => dist(x, y, a.x, a.y) < a.r + 30);
      if (!blocked) {
        this.items.push({ id: Date.now() + Math.random(), type, x, y, tier: 1, age: 0, bob: Math.random() * 6 });
        return;
      }
    }
  }

  triggerDefeat() {
    this.phase = 'defeat';
    audio.stopBGM();
    audio.sfx('gameover');
    if (this.cb.onDefeat) this.cb.onDefeat(this.buildResultSummary());
    this.emitUI();
  }

  buildResultSummary() {
    const speedClear = this.turn <= this.quest.speedTurn;
    const noContinue = this.continuesUsed === 0;
    let rank = 'B';
    if (speedClear && noContinue && this.noDmgTaken) rank = 'S';
    else if (speedClear && noContinue) rank = 'S';
    else if (noContinue) rank = 'A';
    return {
      quest: this.quest,
      rank,
      turns: this.turn,
      speedTurn: this.quest.speedTurn,
      speedClear,
      noContinue,
      noDmgTaken: this.noDmgTaken,
      elapsedSec: Math.round(this.elapsedSec),
      maxCombo: this.maxCombo,
      maxSingleDmg: Math.round(this.maxSingleDmg),
      rewards: {
        gems: Math.round(this.quest.rewards.gems * (rank === 'S' ? 1.5 : rank === 'A' ? 1.2 : 1)),
        orbs: this.quest.rewards.orbs + (speedClear ? 1 : 0),
        medal: Math.round(this.quest.rewards.medal * (rank === 'S' ? 1.4 : 1)),
      },
    };
  }

  // ---------- Helpers & FX ----------
  getNearestEnemy(x, y) {
    let best = null;
    let bestD = Infinity;
    for (const en of this.enemies) {
      if (!en.alive) continue;
      const d = dist(x, y, en.x, en.y);
      if (d < bestD) {
        bestD = d;
        best = en;
      }
    }
    return best;
  }

  spawnBurst(x, y, color, count = 12, speed = 180) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.75) * speed;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 2.5 + Math.random() * 4.5,
        color,
        life: 0.25 + Math.random() * 0.35,
        maxLife: 0.55,
      });
    }
  }

  spawnRing(x, y, r1, r2, color, dur = 0.35) {
    this.rings.push({ x, y, r1, r2, color, life: dur, maxLife: dur });
  }

  addFloat(x, y, text, color = '#fff', size = 15) {
    this.floats.push({
      x: clamp(x, 42, WORLD.W - 42),
      y: clamp(y, 44, WORLD.H - 44),
      text,
      color,
      size,
      life: 0.78,
      maxLife: 0.78,
    });
  }

  updateFX(dt) {
    // Particles
    this.particles.forEach((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt;
    });
    this.particles = this.particles.filter((p) => p.life > 0);

    // Rings
    this.rings.forEach((r) => (r.life -= dt));
    this.rings = this.rings.filter((r) => r.life > 0);

    // Beams
    this.beams.forEach((b) => (b.life -= dt));
    this.beams = this.beams.filter((b) => b.life > 0);

    // Floats
    this.floats.forEach((f) => {
      f.y -= dt * 42;
      f.life -= dt;
    });
    this.floats = this.floats.filter((f) => f.life > 0);

    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.delay > 0) {
        p.delay -= dt;
        continue;
      }
      p.life -= dt;
      if (p.from === 'ally' && p.type === 'homing') {
        const target = this.getNearestEnemy(p.x, p.y);
        if (target) {
          const ang = Math.atan2(target.y - p.y, target.x - p.x);
          const spd = 610;
          p.vx += (Math.cos(ang) * spd - p.vx) * Math.min(1, dt * 10);
          p.vy += (Math.sin(ang) * spd - p.vy) * Math.min(1, dt * 10);
        }
      } else if (p.from === 'enemy') {
        const ang = Math.atan2(WORLD.H - 60 - p.y, WORLD.W * 0.5 - p.x);
        p.vx += Math.cos(ang) * dt * 420;
        p.vy += Math.sin(ang) * dt * 420;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.from === 'ally') {
        let hit = false;
        for (const en of this.enemies) {
          if (!en.alive) continue;
          if (dist(p.x, p.y, en.x, en.y) < en.r + p.r) {
            this.damageEnemy(en, p.dmg * getElementMultiplier(p.element, en.element), p.element, false, p.x, p.y, p.color);
            hit = true;
            break;
          }
        }
        if (hit || p.life <= 0 || p.x < 0 || p.x > WORLD.W || p.y < 0 || p.y > WORLD.H) {
          this.projectiles.splice(i, 1);
        }
      } else if (p.life <= 0) {
        this.projectiles.splice(i, 1);
      }
    }
  }
}
