/*
 * RUNE SHATTER 3D — Floating Sky Pixel-Art PvPvE Knockout Arena
 * 1文仕様: 画面タッチの仮想スティック移動と斬撃・体当たりボタンで青マントの騎士を操り、
 * 最初の30秒はルーンの柵に囲まれた天空闘技場でスライムやゴブリンを狩ってレベルアップ（巨大化＆オーラ進化）し、
 * 30秒経過で柵が砕け散ってからはライバル騎士や魔物を場外へ吹き飛ばして（落ちても中央の魔法陣からパラシュート＆無敵バリアで復帰可能）、
 * 90秒終了時に場外KO数最多で1位を目指す3D見下ろし型ドット絵PvPvEアクション。
 *
 * 構成順序: 1.状態 → 2.更新 → 3.描画 → 4.入力 → 5.UI
 */
(() => {
  'use strict';

  // =========================================================================
  // 1. 状態 (STATE)
  // =========================================================================

  const ARENA_RADIUS = 11.2;
  const FENCE_RADIUS = 10.65;
  const HUNT_SECONDS = 30.0;
  const CLASH_SECONDS = 60.0;
  const MATCH_SECONDS = HUNT_SECONDS + CLASH_SECONDS; // 90.0s total
  const PILLAR_COUNT = 16;
  const MAX_LEVEL = 5;
  const XP_TABLE = [0, 35, 85, 155, 245, 9999];

  const KNIGHT_CONFIGS = [
    {
      id: 0,
      key: 'blue',
      isPlayer: true,
      capeHex: 0x2278f5,
      capeDarkHex: 0x1244a8,
      plumeHex: 0x55e6ff,
      slashHex: 0x58eeff,
      portrait: 'assets/ui/portrait_blue.png',
      spawnAngle: Math.PI * 0.5,
    },
    {
      id: 1,
      key: 'red',
      isPlayer: false,
      capeHex: 0xeb3b48,
      capeDarkHex: 0x941824,
      plumeHex: 0xffaa48,
      slashHex: 0xff6848,
      portrait: 'assets/ui/portrait_red.png',
      spawnAngle: Math.PI * 1.5,
    },
    {
      id: 2,
      key: 'gold',
      isPlayer: false,
      capeHex: 0xf4b626,
      capeDarkHex: 0xa66410,
      plumeHex: 0xfff596,
      slashHex: 0xffdc52,
      portrait: 'assets/ui/portrait_gold.png',
      spawnAngle: Math.PI * 0.0,
    },
    {
      id: 3,
      key: 'purple',
      isPlayer: false,
      capeHex: 0xa84cf2,
      capeDarkHex: 0x5e1e9c,
      plumeHex: 0xeba0ff,
      slashHex: 0xd078ff,
      portrait: 'assets/ui/portrait_purple.png',
      spawnAngle: Math.PI * 1.0,
    },
  ];

  const MONSTER_TYPES = {
    slime_green: { hp: 28, radius: 0.58, speed: 2.3, xp: 14, dmg: 7, kb: 4.5, score: 1 },
    slime_cyan:  { hp: 38, radius: 0.64, speed: 2.8, xp: 20, dmg: 9, kb: 5.5, score: 1 },
    goblin:      { hp: 56, radius: 0.68, speed: 3.35, xp: 30, dmg: 13, kb: 7.8, score: 2 },
    king_slime:  { hp: 145, radius: 1.18, speed: 2.1, xp: 75, dmg: 18, kb: 11.5, score: 4 },
  };

  const state = {
    screen: 'title', // 'title' | 'playing' | 'result'
    paused: false,
    muted: false,
    audioUnlocked: false,
    time: 0,
    elapsed: 0,
    introCd: 0,
    lastIntroStep: -1,
    lastBreakWarn: -1,
    shattered: false,
    shatterFlash: 0,
    shake: 0,
    hitstop: 0,

    bannerTimer: 0,
    bannerSrc: '',

    spawnMobTimer: 0,
    kingSpawned1: false,
    kingSpawned2: false,
    powerStarTimer: 12.0,

    nextUid: 1,
    knights: [],
    monsters: [],
    pickups: [],
    shards: [],
    slashes: [],
    shockwaves: [],
    particles: [],
    popups: [],

    input: {
      stick: {
        active: false,
        pointerId: null,
        originX: 0,
        originY: 0,
        knobX: 0,
        knobY: 0,
        dx: 0,
        dy: 0,
      },
      attackPointerId: null,
      dashPointerId: null,
      keys: Object.create(null),
    },
  };

  function createKnightState(cfg) {
    const r = 4.6;
    const x = Math.cos(cfg.spawnAngle) * r;
    const z = Math.sin(cfg.spawnAngle) * r;
    return {
      uid: state.nextUid++,
      id: cfg.id,
      cfg,
      isPlayer: cfg.isPlayer,
      x,
      y: 6.8,
      z,
      walkVx: 0,
      walkVz: 0,
      kbVx: 0,
      kbVz: 0,
      vy: 0,
      yaw: Math.atan2(-x, -z),
      radius: 0.68,
      level: 1,
      xp: 0,
      hp: 100,
      maxHp: 100,
      kos: 0,
      mobKills: 0,
      falls: 0,

      atkCd: 0,
      atkAnim: 0,
      dashCd: 0,
      dashTimer: 0,
      dashDirX: 0,
      dashDirZ: 1,
      dashHitSet: new Set(),

      invulnTimer: 2.2,
      overdriveTimer: 0,
      hurtFlash: 0,
      powerFlash: 0,
      runCycle: 0,

      // 'parachute' at match start so players immediately see the magic circle + parachute + barrier entrance!
      respawnState: 'parachute', // 'none' | 'falling' | 'parachute'
      respawnTimer: 0,
      chuteAnchorX: x,
      chuteAnchorZ: z,

      lastHitterId: -1,
      lastHitAge: 99,

      aiThinkTimer: 0,
      aiMoveX: 0,
      aiMoveZ: 0,
      aiWantAtk: false,
      aiWantDash: false,

      mesh: null,
    };
  }

  function resetMatchState(isTitleShowcase = false) {
    disposeDynamicMeshes();

    state.elapsed = isTitleShowcase ? 14.0 : 0.0;
    state.introCd = isTitleShowcase ? 0.0 : 2.4;
    state.lastIntroStep = -1;
    state.lastBreakWarn = -1;
    state.shattered = false;
    state.shatterFlash = 0;
    state.shake = 0;
    state.hitstop = 0;
    state.bannerTimer = 0;
    state.spawnMobTimer = 0.4;
    state.kingSpawned1 = false;
    state.kingSpawned2 = false;
    state.powerStarTimer = 11.0;

    state.knights = KNIGHT_CONFIGS.map((cfg) => {
      const k = createKnightState(cfg);
      if (isTitleShowcase) {
        k.y = 0;
        k.respawnState = 'none';
        k.invulnTimer = 0;
        if (k.id === 0) {
          k.level = 3;
          k.xp = XP_TABLE[2];
        } else if (k.id === 1) {
          // Show one knight parachuting down into center magic circle in showcase!
          k.respawnState = 'parachute';
          k.x = 0;
          k.z = 0;
          k.chuteAnchorX = 0;
          k.chuteAnchorZ = 0;
          k.y = 6.5;
          k.invulnTimer = 3.5;
        }
      }
      buildKnightMesh(k);
      return k;
    });

    restoreRuneFence3D();

    // Initial wave of Slimes & Goblins
    const initMobs = [
      ['slime_green', -3.2, -3.0],
      ['slime_green', 3.4, -2.8],
      ['slime_cyan', -2.8, 3.3],
      ['goblin', 3.1, 3.0],
      ['slime_green', 0.0, -5.6],
      ['goblin', 0.0, 5.6],
      ['slime_cyan', -5.8, 0.0],
      ['slime_green', 5.8, 0.0],
    ];
    for (const [kind, mx, mz] of initMobs) {
      spawnMonster(kind, mx, mz);
    }
  }

  // =========================================================================
  // 2. 更新 (UPDATE)
  // =========================================================================

  function getKnightScale(k) {
    const lvScale = 1.0 + (k.level - 1) * 0.115;
    const odBonus = k.overdriveTimer > 0 ? 0.14 : 0;
    return lvScale + odBonus;
  }

  function getMoveInputVector() {
    const st = state.input.stick;
    if (st.active) {
      return { x: st.dx, z: st.dy };
    }
    const keys = state.input.keys;
    let kx = 0;
    let kz = 0;
    if (keys.ArrowLeft || keys.KeyA) kx -= 1;
    if (keys.ArrowRight || keys.KeyD) kx += 1;
    if (keys.ArrowUp || keys.KeyW) kz -= 1;
    if (keys.ArrowDown || keys.KeyS) kz += 1;
    const len = Math.hypot(kx, kz);
    if (len > 0) {
      return { x: kx / len, z: kz / len };
    }
    return { x: 0, z: 0 };
  }

  function grantXp(knight, amount) {
    if (!knight) return;
    knight.xp += amount;
    while (knight.level < MAX_LEVEL && knight.xp >= XP_TABLE[knight.level]) {
      knight.level += 1;
      knight.maxHp = 100 + (knight.level - 1) * 22;
      knight.hp = Math.min(knight.maxHp, knight.hp + 45);
      knight.powerFlash = 1.1;
      spawnShockwave(knight.x, 0.08, knight.z, 2.8, 0xffe066);
      spawnBurstParticles(knight.x, 1.1, knight.z, 0x58f0ff, 16, 4.8);
      spawnBurstParticles(knight.x, 1.3, knight.z, 0xffdf58, 14, 5.2);
      spawnWorldPopup(knight.x, 2.2, knight.z, 'assets/ui/popup_lvup.png');
      if (knight.isPlayer || state.screen === 'playing') {
        playSfx('lvup', knight.isPlayer ? 0.85 : 0.35);
      }
      if (knight.isPlayer && knight.level >= 3) {
        showBanner('assets/ui/banner_overdrive.png', 1.35);
      }
    }
  }

  function activateOverdrive(knight) {
    knight.overdriveTimer = 9.5;
    knight.hp = Math.min(knight.maxHp, knight.hp + 35);
    knight.powerFlash = 1.25;
    spawnShockwave(knight.x, 0.1, knight.z, 3.6, 0xffd24c);
    spawnBurstParticles(knight.x, 1.2, knight.z, 0xffe875, 22, 5.8);
    spawnWorldPopup(knight.x, 2.3, knight.z, 'assets/ui/popup_power.png');
    if (knight.isPlayer) {
      playSfx('lvup', 0.95);
      showBanner('assets/ui/banner_overdrive.png', 1.4);
    }
  }

  function triggerAttack(k) {
    if (k.respawnState !== 'none' || k.atkCd > 0) return;
    if (state.screen === 'playing' && state.introCd > 0.6) return;

    const powered = k.level >= 3 || k.overdriveTimer > 0;
    k.atkCd = k.overdriveTimer > 0 ? 0.32 : 0.42;
    k.atkAnim = 0.26;

    const scale = getKnightScale(k);
    const reach = (2.25 + (k.level - 1) * 0.24 + (k.overdriveTimer > 0 ? 0.45 : 0));
    const dmg = (19 + (k.level - 1) * 5) * (k.overdriveTimer > 0 ? 1.35 : 1.0);
    const clashMult = state.shattered ? 1.48 : 0.95;
    const baseKb = (8.8 + (k.level - 1) * 1.65 + (k.overdriveTimer > 0 ? 2.8 : 0)) * clashMult;

    const dirX = Math.sin(k.yaw);
    const dirZ = Math.cos(k.yaw);
    // Small forward lunge step
    k.kbVx += dirX * 2.4;
    k.kbVz += dirZ * 2.4;

    spawnSlashArc(
      k.x + dirX * (0.65 * scale),
      0.78 * scale,
      k.z + dirZ * (0.65 * scale),
      k.yaw,
      reach * 0.82,
      powered ? 0xffe46b : k.cfg.slashHex
    );
    if (k.isPlayer || state.screen === 'playing') {
      playSfx('slash', k.isPlayer ? 0.72 : 0.26);
    }

    // Hit monsters
    for (let i = state.monsters.length - 1; i >= 0; i--) {
      const m = state.monsters[i];
      if (m.falling) continue;
      const dx = m.x - k.x;
      const dz = m.z - k.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= reach + m.radius) {
        const nx = dist > 0.001 ? dx / dist : dirX;
        const nz = dist > 0.001 ? dz / dist : dirZ;
        const dot = nx * dirX + nz * dirZ;
        if (dot > -0.25 || dist < 1.25) {
          damageMonster(m, dmg, nx * baseKb * 0.95, nz * baseKb * 0.95, k);
        }
      }
    }

    // Hit rival knights
    for (const target of state.knights) {
      if (target.id === k.id || target.respawnState !== 'none') continue;
      const dx = target.x - k.x;
      const dz = target.z - k.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= reach + target.radius * getKnightScale(target)) {
        const nx = dist > 0.001 ? dx / dist : dirX;
        const nz = dist > 0.001 ? dz / dist : dirZ;
        const dot = nx * dirX + nz * dirZ;
        if (dot > -0.2 || dist < 1.2) {
          hitKnight(target, dmg, nx * baseKb, nz * baseKb, k);
        }
      }
    }
  }

  function triggerDash(k) {
    if (k.respawnState !== 'none' || k.dashCd > 0 || k.dashTimer > 0) return;
    if (state.screen === 'playing' && state.introCd > 0.6) return;

    k.dashCd = k.overdriveTimer > 0 ? 0.95 : 1.3;
    k.dashTimer = 0.24;
    k.dashDirX = Math.sin(k.yaw);
    k.dashDirZ = Math.cos(k.yaw);
    k.dashHitSet.clear();

    spawnBurstParticles(k.x, 0.45, k.z, 0x8ef4ff, 10, 3.8);
    if (k.isPlayer || state.screen === 'playing') {
      playSfx('dash', k.isPlayer ? 0.78 : 0.28);
    }
  }

  function hitKnight(target, dmg, impulseX, impulseZ, attacker) {
    if (target.invulnTimer > 0) {
      // Invincibility barrier deflects the blow cleanly!
      spawnShockwave(target.x, 0.8, target.z, 1.7, 0x6ef7ff);
      spawnWorldPopup(target.x, 2.0, target.z, 'assets/ui/popup_barrier.png');
      if (attacker) {
        attacker.kbVx -= impulseX * 0.25;
        attacker.kbVz -= impulseZ * 0.25;
      }
      return;
    }

    const lowHpRatio = 1.0 + (1.0 - target.hp / target.maxHp) * (state.shattered ? 0.85 : 0.35);
    target.hp = Math.max(8, target.hp - dmg * 0.65);
    target.kbVx += impulseX * lowHpRatio;
    target.kbVz += impulseZ * lowHpRatio;
    target.hurtFlash = 0.22;

    if (attacker) {
      target.lastHitterId = attacker.id;
      target.lastHitAge = 0;
    }

    spawnBurstParticles(target.x, 0.85, target.z, 0xfff0a0, 9, 4.4);
    if ((attacker && attacker.isPlayer) || target.isPlayer) {
      state.shake = Math.max(state.shake, 0.24);
      state.hitstop = Math.max(state.hitstop, 0.024);
      playSfx('hit', 0.72);
    }
  }

  function damageMonster(m, dmg, impulseX, impulseZ, attacker) {
    m.hp -= dmg;
    m.kbVx += impulseX;
    m.kbVz += impulseZ;
    m.hurtFlash = 0.2;
    m.lastHitter = attacker || m.lastHitter;

    spawnBurstParticles(m.x, 0.65, m.z, 0xb8ff9e, 7, 3.8);
    if (attacker && attacker.isPlayer) {
      state.shake = Math.max(state.shake, 0.16);
      playSfx('hit', 0.6);
    }

    if (m.hp <= 0) {
      killMonster(m, attacker);
    }
  }

  function killMonster(m, killer) {
    if (m.dead) return;
    m.dead = true;
    const owner = killer || m.lastHitter;
    if (owner) {
      owner.mobKills += 1;
      grantXp(owner, Math.round(m.info.xp * 0.65));
    }
    // Drop juicy 3D XP gems (+ occasional heart or power crystal)
    const gemCount = m.kind === 'king_slime' ? 6 : (m.kind === 'goblin' ? 3 : 2);
    for (let i = 0; i < gemCount; i++) {
      const ang = (Math.PI * 2 * i) / gemCount + Math.random() * 0.5;
      const spd = 1.6 + Math.random() * 1.8;
      spawnPickup('xp', m.x, m.z, Math.cos(ang) * spd, Math.sin(ang) * spd, Math.ceil(m.info.xp / gemCount));
    }
    if (m.kind === 'king_slime') {
      spawnPickup('power', m.x, m.z, 0, 0, 0);
    } else if (Math.random() < 0.22) {
      spawnPickup('heart', m.x, m.z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 28);
    }
    spawnBurstParticles(m.x, 0.7, m.z, m.kind === 'goblin' ? 0xffa855 : 0x62f288, 14, 4.8);
    removeMonsterMesh(m);
    const idx = state.monsters.indexOf(m);
    if (idx !== -1) state.monsters.splice(idx, 1);
  }

  function triggerRuneShatter() {
    if (state.shattered) return;
    state.shattered = true;
    state.shatterFlash = 1.0;
    state.shake = 0.92;
    state.hitstop = 0.06;

    shatterRuneFence3D();
    spawnShockwave(0, 0.15, 0, ARENA_RADIUS * 1.25, 0x58f4ff);
    spawnShockwave(0, 0.25, 0, ARENA_RADIUS * 0.95, 0xffd858);

    // Spawn a high-stakes Awakening Power Crystal right in the center!
    spawnPickup('power', 0, 0, 0, 0, 0);

    if (state.screen === 'playing') {
      showBanner('assets/ui/banner_shatter.png', 2.2);
      playSfx('shatter', 0.95);
      switchBgm('clash');
    }
  }

  function handleKnightRingOut(k) {
    if (k.respawnState !== 'none') return;
    k.respawnState = 'falling';
    k.respawnTimer = 0.92;
    k.vy = -2.2;
    k.falls += 1;
    k.dashTimer = 0;

    // Credit KO to last hitter within last 6.5 seconds
    let scorer = null;
    if (k.lastHitterId >= 0 && k.lastHitAge <= 6.5) {
      scorer = state.knights.find((other) => other.id === k.lastHitterId) || null;
    }
    if (!scorer) {
      // Credit closest active rival within 5.5m if pushed in a scrum
      let bestD = 5.5;
      for (const other of state.knights) {
        if (other.id === k.id || other.respawnState !== 'none') continue;
        const d = Math.hypot(other.x - k.x, other.z - k.z);
        if (d < bestD) {
          bestD = d;
          scorer = other;
        }
      }
    }

    if (scorer && state.screen === 'playing') {
      scorer.kos += 1;
      grantXp(scorer, 36);
      spawnWorldPopup(scorer.x, 2.35, scorer.z, 'assets/ui/popup_ko.png');
    }

    spawnShockwave(
      Math.max(-ARENA_RADIUS, Math.min(ARENA_RADIUS, k.x)),
      0.1,
      Math.max(-ARENA_RADIUS, Math.min(ARENA_RADIUS, k.z)),
      2.6,
      0xff7248
    );
    spawnBurstParticles(k.x, 0.5, k.z, k.cfg.plumeHex, 18, 5.6);

    if (state.screen === 'playing') {
      state.shake = Math.max(state.shake, 0.52);
      playSfx('heavy_ko', 0.88);
    }
  }

  function startParachuteRespawn(k) {
    k.respawnState = 'parachute';
    const ang = Math.random() * Math.PI * 2;
    const rad = k.isPlayer ? 0.0 : 1.1;
    k.chuteAnchorX = Math.cos(ang) * rad;
    k.chuteAnchorZ = Math.sin(ang) * rad;
    k.x = k.chuteAnchorX;
    k.z = k.chuteAnchorZ;
    k.y = 8.4;
    k.walkVx = 0;
    k.walkVz = 0;
    k.kbVx = 0;
    k.kbVz = 0;
    k.vy = 0;
    k.hp = k.maxHp;
    k.invulnTimer = 4.6; // active throughout descent + ~3.2s after touchdown!
    k.lastHitterId = -1;
    k.lastHitAge = 99;

    if (state.screen === 'playing') {
      playSfx('respawn', k.isPlayer ? 0.8 : 0.35);
    }
  }

  function updateKnightAI(k, dt) {
    k.aiThinkTimer -= dt;
    if (k.aiThinkTimer <= 0) {
      k.aiThinkTimer = 0.14 + Math.random() * 0.12;
      k.aiWantAtk = false;
      k.aiWantDash = false;

      const distFromCenter = Math.hypot(k.x, k.z);
      // After fence shatters, prioritize recovering inward if dangerously near cliff edge!
      if (state.shattered && distFromCenter > ARENA_RADIUS - 2.3) {
        const toCenterLen = Math.max(0.01, distFromCenter);
        k.aiMoveX = -k.x / toCenterLen;
        k.aiMoveZ = -k.z / toCenterLen;
        if (distFromCenter > ARENA_RADIUS - 1.35 && k.dashCd <= 0) {
          k.yaw = Math.atan2(k.aiMoveX, k.aiMoveZ);
          k.aiWantDash = true;
        }
        return;
      }

      // Look for nearby power crystals or XP gems first
      let bestPick = null;
      let bestPickScore = 999;
      for (const p of state.pickups) {
        const d = Math.hypot(p.x - k.x, p.z - k.z);
        const weight = p.kind === 'power' ? d * 0.35 : d;
        if (weight < 5.5 && weight < bestPickScore) {
          bestPickScore = weight;
          bestPick = p;
        }
      }

      if (bestPick && bestPickScore < 3.4) {
        const dx = bestPick.x - k.x;
        const dz = bestPick.z - k.z;
        const l = Math.max(0.01, Math.hypot(dx, dz));
        k.aiMoveX = dx / l;
        k.aiMoveZ = dz / l;
      } else if (!state.shattered) {
        // Phase 1 (0..30s): Hunt Slimes & Goblins aggressively to level up!
        let bestMob = null;
        let bestD = 999;
        for (const m of state.monsters) {
          if (m.falling) continue;
          const d = Math.hypot(m.x - k.x, m.z - k.z);
          if (d < bestD) {
            bestD = d;
            bestMob = m;
          }
        }
        if (bestMob) {
          const dx = bestMob.x - k.x;
          const dz = bestMob.z - k.z;
          const l = Math.max(0.01, Math.hypot(dx, dz));
          k.aiMoveX = dx / l;
          k.aiMoveZ = dz / l;
          if (bestD < 2.3) k.aiWantAtk = true;
          else if (bestD < 4.4 && k.dashCd <= 0 && Math.random() < 0.35) k.aiWantDash = true;
        }
      } else {
        // Phase 2 (30..90s): Brawl rival knights & knock them off the island!
        let target = null;
        let bestScore = 999;
        for (const other of state.knights) {
          if (other.id === k.id || other.respawnState !== 'none' || other.invulnTimer > 0.4) continue;
          const d = Math.hypot(other.x - k.x, other.z - k.z);
          const edgeBonus = Math.hypot(other.x, other.z) * 0.25;
          const score = d - edgeBonus;
          if (score < bestScore) {
            bestScore = score;
            target = other;
          }
        }
        if (target) {
          const dx = target.x - k.x;
          const dz = target.z - k.z;
          const d = Math.max(0.01, Math.hypot(dx, dz));
          k.aiMoveX = dx / d;
          k.aiMoveZ = dz / d;
          if (d < 2.45) k.aiWantAtk = true;
          else if (d < 4.8 && k.dashCd <= 0 && Math.hypot(k.x + dx * 0.9, k.z + dz * 0.9) < ARENA_RADIUS - 1.4) {
            if (Math.random() < 0.42) k.aiWantDash = true;
          }
        } else {
          k.aiMoveX = -k.x * 0.15;
          k.aiMoveZ = -k.z * 0.15;
        }
      }
    }

    if (k.aiWantDash) {
      k.aiWantDash = false;
      triggerDash(k);
    }
    if (k.aiWantAtk) {
      k.aiWantAtk = false;
      triggerAttack(k);
    }
  }

  function updateKnights(dt, isShowcase) {
    const frozenForIntro = !isShowcase && state.introCd > 0.55;

    for (const k of state.knights) {
      k.atkCd = Math.max(0, k.atkCd - dt);
      k.atkAnim = Math.max(0, k.atkAnim - dt);
      k.dashCd = Math.max(0, k.dashCd - dt);
      k.hurtFlash = Math.max(0, k.hurtFlash - dt);
      k.powerFlash = Math.max(0, k.powerFlash - dt);
      k.overdriveTimer = Math.max(0, k.overdriveTimer - dt);
      k.lastHitAge += dt;

      if (k.respawnState === 'falling') {
        k.vy -= 22.0 * dt;
        k.y += k.vy * dt;
        k.x += k.kbVx * 0.45 * dt;
        k.z += k.kbVz * 0.45 * dt;
        k.respawnTimer -= dt;
        if (k.respawnTimer <= 0) {
          startParachuteRespawn(k);
        }
        continue;
      }

      if (k.respawnState === 'parachute') {
        // Gentle controllable drift while floating down from the sky magic circle!
        let steerX = 0;
        let steerZ = 0;
        if (k.isPlayer && !isShowcase) {
          const mv = getMoveInputVector();
          steerX = mv.x * 2.6;
          steerZ = mv.z * 2.6;
        }
        k.x = Math.max(-3.5, Math.min(3.5, k.x + steerX * dt));
        k.z = Math.max(-3.5, Math.min(3.5, k.z + steerZ * dt));
        const descentSpeed = state.introCd > 0 ? 7.5 : 5.4;
        k.y -= descentSpeed * dt;
        if (k.y <= 0) {
          k.y = 0;
          k.respawnState = 'none';
          k.invulnTimer = state.elapsed < 1.5 ? 1.8 : 3.2;
          spawnShockwave(k.x, 0.08, k.z, 2.3, 0x62f4ff);
          spawnBurstParticles(k.x, 0.4, k.z, 0x8ef8ff, 12, 3.6);
        }
        continue;
      }

      // Active on arena floor
      k.invulnTimer = Math.max(0, k.invulnTimer - dt);

      let moveX = 0;
      let moveZ = 0;
      if (!frozenForIntro) {
        if (k.isPlayer && !isShowcase) {
          const mv = getMoveInputVector();
          moveX = mv.x;
          moveZ = mv.z;
        } else {
          updateKnightAI(k, dt);
          moveX = k.aiMoveX;
          moveZ = k.aiMoveZ;
        }
      }

      const moveMag = Math.hypot(moveX, moveZ);
      const baseSpd = (5.35 + (k.level - 1) * 0.22) * (k.overdriveTimer > 0 ? 1.18 : 1.0);

      if (k.dashTimer > 0) {
        k.dashTimer -= dt;
        const dashSpd = 16.2 + (k.level - 1) * 0.7;
        k.walkVx = k.dashDirX * dashSpd;
        k.walkVz = k.dashDirZ * dashSpd;
        k.yaw = Math.atan2(k.dashDirX, k.dashDirZ);
        k.runCycle += dt * 20;

        // Body-slam tackle impacts along the charge!
        const scale = getKnightScale(k);
        const slamRadius = k.radius * scale + 0.48;
        const clashMult = state.shattered ? 1.58 : 1.05;
        const slamKb = (12.4 + (k.level - 1) * 2.0 + (k.overdriveTimer > 0 ? 3.2 : 0)) * clashMult;
        const slamDmg = 16 + (k.level - 1) * 4;

        for (let i = state.monsters.length - 1; i >= 0; i--) {
          const m = state.monsters[i];
          if (m.falling || k.dashHitSet.has(m.uid)) continue;
          const dx = m.x - k.x;
          const dz = m.z - k.z;
          const d = Math.hypot(dx, dz);
          if (d < slamRadius + m.radius) {
            k.dashHitSet.add(m.uid);
            const nx = d > 0.001 ? dx / d : k.dashDirX;
            const nz = d > 0.001 ? dz / d : k.dashDirZ;
            damageMonster(m, slamDmg, (nx * 0.55 + k.dashDirX * 0.65) * slamKb, (nz * 0.55 + k.dashDirZ * 0.65) * slamKb, k);
          }
        }

        for (const other of state.knights) {
          if (other.id === k.id || other.respawnState !== 'none' || k.dashHitSet.has(other.uid)) continue;
          const dx = other.x - k.x;
          const dz = other.z - k.z;
          const d = Math.hypot(dx, dz);
          if (d < slamRadius + other.radius * getKnightScale(other)) {
            k.dashHitSet.add(other.uid);
            const nx = d > 0.001 ? dx / d : k.dashDirX;
            const nz = d > 0.001 ? dz / d : k.dashDirZ;
            hitKnight(other, slamDmg, (nx * 0.5 + k.dashDirX * 0.7) * slamKb, (nz * 0.5 + k.dashDirZ * 0.7) * slamKb, k);
          }
        }
      } else if (moveMag > 0.01) {
        const nx = moveX / Math.max(1, moveMag);
        const nz = moveZ / Math.max(1, moveMag);
        const throttle = Math.min(1, moveMag);
        k.walkVx = nx * baseSpd * throttle;
        k.walkVz = nz * baseSpd * throttle;
        k.yaw = Math.atan2(nx, nz);
        k.runCycle += dt * (8 + throttle * 6);
      } else {
        // REQUIREMENT: 離したら必ず止める — zero walk velocity immediately when released!
        k.walkVx = 0;
        k.walkVz = 0;
      }

      // Apply walk + decaying external knockback
      k.x += (k.walkVx + k.kbVx) * dt;
      k.z += (k.walkVz + k.kbVz) * dt;
      const kbDrag = Math.exp(-5.8 * dt);
      k.kbVx *= kbDrag;
      k.kbVz *= kbDrag;
      if (Math.hypot(k.kbVx, k.kbVz) < 0.08) {
        k.kbVx = 0;
        k.kbVz = 0;
      }

      // Arena perimeter check: Rune Fence vs Open Sky Abyss!
      const r = Math.hypot(k.x, k.z);
      const maxFenceR = FENCE_RADIUS - k.radius * 0.75;
      if (!state.shattered) {
        if (r > maxFenceR) {
          const nx = k.x / r;
          const nz = k.z / r;
          k.x = nx * maxFenceR;
          k.z = nz * maxFenceR;
          const outDot = k.kbVx * nx + k.kbVz * nz;
          if (outDot > 1.2) {
            k.kbVx = (k.kbVx - 1.85 * outDot * nx) * 0.85;
            k.kbVz = (k.kbVz - 1.85 * outDot * nz) * 0.85;
            spawnShockwave(nx * FENCE_RADIUS, 0.7, nz * FENCE_RADIUS, 1.5, 0x58f4ff);
            spawnBurstParticles(nx * FENCE_RADIUS, 0.8, nz * FENCE_RADIUS, 0x7ef8ff, 8, 3.6);
            if (k.isPlayer) playSfx('fence_bounce', 0.55);
          }
        }
      } else if (r > ARENA_RADIUS + 0.38) {
        handleKnightRingOut(k);
      }
    }

    // Knight-to-knight body separation
    for (let i = 0; i < state.knights.length; i++) {
      const a = state.knights[i];
      if (a.respawnState !== 'none') continue;
      for (let j = i + 1; j < state.knights.length; j++) {
        const b = state.knights[j];
        if (b.respawnState !== 'none') continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const minD = a.radius * getKnightScale(a) + b.radius * getKnightScale(b);
        if (d > 0.0001 && d < minD) {
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
        }
      }
    }
  }

  function updateMonsters(dt) {
    // Periodic PvPvE monster spawning
    state.spawnMobTimer -= dt;
    const maxMobs = state.shattered ? 7 : 12;
    if (state.spawnMobTimer <= 0 && state.monsters.length < maxMobs) {
      state.spawnMobTimer = state.shattered ? 3.2 : 1.75;
      const roll = Math.random();
      const kind = roll < 0.45 ? 'slime_green' : (roll < 0.74 ? 'slime_cyan' : 'goblin');
      const ang = Math.random() * Math.PI * 2;
      const rad = 2.5 + Math.random() * 6.4;
      spawnMonster(kind, Math.cos(ang) * rad, Math.sin(ang) * rad);
    }

    // Spawn King Slime mini-boss at 15s and 55s!
    if (!state.kingSpawned1 && state.elapsed >= 15.0) {
      state.kingSpawned1 = true;
      spawnMonster('king_slime', 0, -3.2);
    }
    if (!state.kingSpawned2 && state.elapsed >= 55.0) {
      state.kingSpawned2 = true;
      spawnMonster('king_slime', 0, 3.2);
    }

    // Periodic Golden Awakening Power Star
    state.powerStarTimer -= dt;
    if (state.powerStarTimer <= 0) {
      state.powerStarTimer = 15.5;
      const ang = Math.random() * Math.PI * 2;
      const rad = 2.2 + Math.random() * 4.0;
      spawnPickup('power', Math.cos(ang) * rad, Math.sin(ang) * rad, 0, 0, 0);
    }

    for (let i = state.monsters.length - 1; i >= 0; i--) {
      const m = state.monsters[i];
      m.hurtFlash = Math.max(0, m.hurtFlash - dt);
      m.atkCd = Math.max(0, m.atkCd - dt);
      m.hopPhase += dt * (m.kind === 'goblin' ? 9.5 : 5.5);

      if (m.falling) {
        m.vy -= 22.0 * dt;
        m.y += m.vy * dt;
        m.x += m.kbVx * 0.4 * dt;
        m.z += m.kbVz * 0.4 * dt;
        if (m.y < -10) {
          killMonster(m, m.lastHitter);
        }
        continue;
      }

      // Find closest active knight
      let nearest = null;
      let bestD = 9.5;
      for (const k of state.knights) {
        if (k.respawnState !== 'none') continue;
        const d = Math.hypot(k.x - m.x, k.z - m.z);
        if (d < bestD) {
          bestD = d;
          nearest = k;
        }
      }

      let vx = 0;
      let vz = 0;
      if (nearest) {
        const dx = nearest.x - m.x;
        const dz = nearest.z - m.z;
        const l = Math.max(0.01, Math.hypot(dx, dz));
        vx = (dx / l) * m.info.speed;
        vz = (dz / l) * m.info.speed;
        m.yaw = Math.atan2(dx, dz);

        const touchDist = m.radius + nearest.radius * getKnightScale(nearest) + 0.22;
        if (bestD < touchDist && m.atkCd <= 0) {
          m.atkCd = 1.15;
          hitKnight(nearest, m.info.dmg, (dx / l) * m.info.kb, (dz / l) * m.info.kb, null);
        }
      } else {
        m.wanderAngle += (Math.random() - 0.5) * 2.5 * dt;
        vx = Math.cos(m.wanderAngle) * m.info.speed * 0.55;
        vz = Math.sin(m.wanderAngle) * m.info.speed * 0.55;
        m.yaw = Math.atan2(vx, vz);
      }

      m.x += (vx + m.kbVx) * dt;
      m.z += (vz + m.kbVz) * dt;
      const drag = Math.exp(-5.5 * dt);
      m.kbVx *= drag;
      m.kbVz *= drag;

      const r = Math.hypot(m.x, m.z);
      if (!state.shattered) {
        const lim = FENCE_RADIUS - m.radius * 0.8;
        if (r > lim) {
          const nx = m.x / r;
          const nz = m.z / r;
          m.x = nx * lim;
          m.z = nz * lim;
          m.kbVx *= -0.6;
          m.kbVz *= -0.6;
        }
      } else if (r > ARENA_RADIUS + 0.35) {
        m.falling = true;
        m.vy = -1.5;
        if (m.lastHitter && m.lastHitter.isPlayer) {
          playSfx('heavy_ko', 0.65);
        }
      }
    }
  }

  function updatePickupsAndFx(dt) {
    // Pickups (XP gems, Hearts, Awakening Power Crystals)
    for (let i = state.pickups.length - 1; i >= 0; i--) {
      const p = state.pickups[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.vx *= Math.exp(-4.5 * dt);
      p.vz *= Math.exp(-4.5 * dt);

      const r = Math.hypot(p.x, p.z);
      if (r > FENCE_RADIUS - 0.5) {
        p.x *= (FENCE_RADIUS - 0.5) / r;
        p.z *= (FENCE_RADIUS - 0.5) / r;
      }

      // Magnetic attraction to nearby active knights
      let collector = null;
      let bestD = 3.2;
      for (const k of state.knights) {
        if (k.respawnState !== 'none') continue;
        const d = Math.hypot(k.x - p.x, k.z - p.z);
        if (d < bestD) {
          bestD = d;
          collector = k;
        }
      }
      if (collector) {
        const dx = collector.x - p.x;
        const dz = collector.z - p.z;
        const d = Math.max(0.01, Math.hypot(dx, dz));
        p.x += (dx / d) * 9.5 * dt;
        p.z += (dz / d) * 9.5 * dt;
        if (d < 0.95) {
          if (p.kind === 'xp') {
            grantXp(collector, p.val);
          } else if (p.kind === 'heart') {
            collector.hp = Math.min(collector.maxHp, collector.hp + p.val);
            spawnBurstParticles(collector.x, 1.0, collector.z, 0xff6e88, 8, 3.2);
          } else if (p.kind === 'power') {
            activateOverdrive(collector);
          }
          scene.remove(p.mesh);
          state.pickups.splice(i, 1);
          continue;
        }
      }

      if (p.age > 22.0) {
        scene.remove(p.mesh);
        state.pickups.splice(i, 1);
      }
    }

    // Shattered Rune Fence crystal shards
    for (let i = state.shards.length - 1; i >= 0; i--) {
      const s = state.shards[i];
      s.life -= dt;
      s.vy -= 15.0 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      if (s.life <= 0) {
        scene.remove(s.mesh);
        state.shards.splice(i, 1);
      }
    }

    // 3D Crescent Slash Arcs
    for (let i = state.slashes.length - 1; i >= 0; i--) {
      const sl = state.slashes[i];
      sl.age += dt;
      const t = sl.age / sl.dur;
      if (t >= 1) {
        scene.remove(sl.mesh);
        sl.mesh.material.dispose();
        state.slashes.splice(i, 1);
      } else {
        sl.mesh.scale.setScalar(0.85 + t * 0.45);
        sl.mesh.material.opacity = (1.0 - t) * 0.92;
      }
    }

    // 3D Expanding Shockwave Rings
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      const sw = state.shockwaves[i];
      sw.age += dt;
      const t = sw.age / sw.dur;
      if (t >= 1) {
        scene.remove(sw.mesh);
        sw.mesh.material.dispose();
        state.shockwaves.splice(i, 1);
      } else {
        const s = 0.25 + t * sw.maxRadius;
        sw.mesh.scale.set(s, s, 1);
        sw.mesh.material.opacity = (1.0 - t) * 0.85;
      }
    }

    // 3D Voxel Pixel Particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.life -= dt;
      pt.vy -= 12.0 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += 6 * dt;
      pt.mesh.rotation.y += 6 * dt;
      const s = Math.max(0.01, (pt.life / pt.maxLife) * pt.size);
      pt.mesh.scale.setScalar(s);
      if (pt.life <= 0) {
        scene.remove(pt.mesh);
        state.particles.splice(i, 1);
      }
    }

    // Projected World Image Popups
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.age += dt;
      pop.y += 1.35 * dt;
      if (pop.age >= pop.dur) {
        pop.el.remove();
        state.popups.splice(i, 1);
      }
    }
  }

  function updateStep(rawDt) {
    const dt = Math.min(0.05, rawDt);
    state.time += dt;
    state.shatterFlash = Math.max(0, state.shatterFlash - dt * 2.2);
    state.shake = Math.max(0, state.shake - dt * 2.4);

    if (state.screen === 'title') {
      // Live 3D showcase battle behind the Title Screen
      updateKnights(dt, true);
      updateMonsters(dt);
      updatePickupsAndFx(dt);
      return;
    }

    if (state.screen !== 'playing' || state.paused) {
      return;
    }

    if (state.hitstop > 0) {
      state.hitstop -= dt;
      return;
    }

    if (state.bannerTimer > 0) {
      state.bannerTimer -= dt;
      if (state.bannerTimer <= 0) {
        hideBanner();
      }
    }

    // Match Opening Countdown (3 -> 2 -> 1 -> FIGHT!) while knights parachute in
    if (state.introCd > 0) {
      state.introCd -= dt;
      const step = Math.ceil(state.introCd / 0.65);
      if (step !== state.lastIntroStep) {
        state.lastIntroStep = step;
        if (step === 3) showBanner('assets/ui/cd_3.png', 0.62);
        else if (step === 2) showBanner('assets/ui/cd_2.png', 0.62);
        else if (step === 1) showBanner('assets/ui/cd_1.png', 0.62);
        else if (step <= 0) showBanner('assets/ui/banner_hunt.png', 1.65);
      }
    } else {
      state.elapsed += dt;

      // 3-2-1 countdown right before 30s Rune Fence Shatter!
      if (!state.shattered && state.elapsed >= HUNT_SECONDS - 3.0 && state.elapsed < HUNT_SECONDS) {
        const rem = Math.ceil(HUNT_SECONDS - state.elapsed);
        if (rem !== state.lastBreakWarn && rem >= 1 && rem <= 3) {
          state.lastBreakWarn = rem;
          showBanner(`assets/ui/cd_${rem}.png`, 0.7);
          playSfx('btn', 0.5);
        }
      }

      // Exact 30.0s mark: SHATTER THE RUNE FENCE!
      if (!state.shattered && state.elapsed >= HUNT_SECONDS) {
        triggerRuneShatter();
      }

      // Match end at 90.0s
      if (state.elapsed >= MATCH_SECONDS) {
        state.elapsed = MATCH_SECONDS;
        finishMatch();
        return;
      }
    }

    updateKnights(dt, false);
    updateMonsters(dt);
    updatePickupsAndFx(dt);
  }

  // =========================================================================
  // 3. 描画 (RENDER / THREE.JS 3D)
  // =========================================================================

  const canvas = document.getElementById('game-canvas');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // Crisp pixel-art edge rendering!
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(44, 1, 0.5, 160);
  camera.position.set(0, 24.5, 18.5);
  camera.lookAt(0, 0, 1.0);

  // Bright, vibrant 16-bit sky fantasy lighting
  const hemiLight = new THREE.HemisphereLight(0xdff6ff, 0x3b588e, 1.35);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xfff6dc, 1.55);
  dirLight.position.set(11, 24, 13);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 4;
  dirLight.shadow.camera.far = 55;
  const sc = 15;
  dirLight.shadow.camera.left = -sc;
  dirLight.shadow.camera.right = sc;
  dirLight.shadow.camera.top = sc;
  dirLight.shadow.camera.bottom = -sc;
  scene.add(dirLight);

  // Procedural 16-bit Nearest-Neighbor Pixel Texture Helper (works on both http:// and file://!)
  function makePixelTexture(w, h, drawFn, repeatX = 1, repeatY = 1) {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    drawFn(ctx, w, h);
    const tex = new THREE.CanvasTexture(cv);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    if (repeatX > 1 || repeatY > 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    return tex;
  }

  // Pixel-Art Arena Stone & Glowing Rune Mosaic Texture
  const arenaTopTex = makePixelTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#6f7e9c';
    ctx.fillRect(0, 0, w, h);
    // Cobblestone pixel grid
    const tile = 8;
    for (let ty = 0; ty < h; ty += tile) {
      for (let tx = 0; tx < w; tx += tile) {
        const shade = ((tx * 7 + ty * 13) % 5);
        const cols = ['#7888a8', '#6b7b99', '#8393b3', '#647391', '#7d8ead'];
        ctx.fillStyle = cols[shade];
        ctx.fillRect(tx, ty, tile - 1, tile - 1);
        ctx.fillStyle = '#92a3c4';
        ctx.fillRect(tx, ty, tile - 2, 1);
        ctx.fillStyle = '#4c5975';
        ctx.fillRect(tx, ty + tile - 1, tile, 1);
        ctx.fillRect(tx + tile - 1, ty, 1, tile);
      }
    }
    // Mossy pixel accents near outer rim
    const cx = w / 2;
    const cy = h / 2;
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > 52 && ((x * 19 + y * 31) % 7 === 0)) {
          ctx.fillStyle = '#4fb872';
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
    // Ancient etched cyan-gold rune rings
    ctx.strokeStyle = '#4ce8ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffd25a';
    ctx.beginPath();
    ctx.arc(cx, cy, 44, 0, Math.PI * 2);
    ctx.stroke();
    // 8 cardinal rune lines
    ctx.strokeStyle = '#52d6f4';
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 20, cy + Math.sin(a) * 20);
      ctx.lineTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
      ctx.stroke();
    }
  });

  const cliffRockTex = makePixelTexture(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#555273';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const v = (x * 11 + y * 17) % 4;
        ctx.fillStyle = ['#5e5a7d', '#494666', '#69648a', '#3d3a57'][v];
        ctx.fillRect(x, y, 4, 4);
      }
    }
    // Emerald grass overhang at top
    ctx.fillStyle = '#45b86c';
    ctx.fillRect(0, 0, w, 8);
    ctx.fillStyle = '#7be68e';
    ctx.fillRect(0, 0, w, 3);
  }, 6, 1);

  const runeFenceTex = makePixelTexture(32, 16, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(42, 212, 255, 0.28)';
    ctx.fillRect(0, 2, w, h - 4);
    ctx.fillStyle = 'rgba(130, 248, 255, 0.9)';
    ctx.fillRect(0, 1, w, 2);
    ctx.fillRect(0, h - 3, w, 2);
    // Ancient pixel rune glyphs along the energy barrier
    ctx.fillStyle = 'rgba(205, 255, 255, 0.85)';
    for (let gx = 3; gx < w; gx += 8) {
      ctx.fillRect(gx, 5, 4, 1);
      ctx.fillRect(gx + 1, 5, 2, 6);
      ctx.fillRect(gx, 10, 4, 1);
    }
  }, 1, 1);

  const magicCircleTex = makePixelTexture(64, 64, (ctx, w, h) => {
    const c = 32;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#62f5ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c, c, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffe066';
    ctx.beginPath();
    ctx.arc(c, c, 21, 0, Math.PI * 2);
    ctx.stroke();
    // Hexagram rune star
    for (let offset = 0; offset < 2; offset++) {
      ctx.strokeStyle = offset === 0 ? '#8efaff' : '#ffe47a';
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = (i * Math.PI * 2) / 3 + offset * (Math.PI / 3);
        const px = c + Math.cos(a) * 21;
        const py = c + Math.sin(a) * 21;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  });

  const playerRingTex = makePixelTexture(64, 64, (ctx) => {
    const c = 32;
    ctx.clearRect(0, 0, 64, 64);
    ctx.strokeStyle = '#52f2ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, 24, 0, Math.PI * 2);
    ctx.stroke();
    // 4 golden corner pixel chevrons pointing inward to 1P
    ctx.fillStyle = '#ffe055';
    ctx.fillRect(c - 3, 1, 6, 7);
    ctx.fillRect(c - 3, 56, 6, 7);
    ctx.fillRect(1, c - 3, 7, 6);
    ctx.fillRect(56, c - 3, 7, 6);
  });

  // Build Floating 3D Sky Island Arena
  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  const topDiscGeo = new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS + 0.35, 1.3, 24);
  const topSideMat = new THREE.MeshLambertMaterial({ map: cliffRockTex });
  const topCapMat = new THREE.MeshLambertMaterial({ map: arenaTopTex });
  const topDisc = new THREE.Mesh(topDiscGeo, [topSideMat, topCapMat, topSideMat]);
  topDisc.position.y = -0.65;
  topDisc.receiveShadow = true;
  arenaGroup.add(topDisc);

  // Tapered rocky floating-island underside strata
  const strataSpecs = [
    { rTop: ARENA_RADIUS - 0.6, rBot: 8.2, h: 2.6, y: -2.6, col: 0x4f4b6e },
    { rTop: 7.8, rBot: 4.5, h: 3.2, y: -5.4, col: 0x3e3b59 },
    { rTop: 4.1, rBot: 1.1, h: 3.4, y: -8.5, col: 0x2f2d47 },
  ];
  for (const st of strataSpecs) {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(st.rTop, st.rBot, st.h, 12),
      new THREE.MeshLambertMaterial({ color: st.col, flatShading: true })
    );
    m.position.y = st.y;
    arenaGroup.add(m);
  }

  // Center Ground Magic Circle (glows brightly whenever anyone is parachuting back in!)
  const centerMagicMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 4.8),
    new THREE.MeshBasicMaterial({
      map: magicCircleTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  centerMagicMesh.rotation.x = -Math.PI / 2;
  centerMagicMesh.position.y = 0.03;
  scene.add(centerMagicMesh);

  // Sky Portal Magic Circle high above center (opens when knights parachute down!)
  const skyMagicMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 4.4),
    new THREE.MeshBasicMaterial({
      map: magicCircleTex,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  skyMagicMesh.rotation.x = -Math.PI / 2;
  skyMagicMesh.position.y = 8.6;
  scene.add(skyMagicMesh);

  // Drifting 3D Voxel Pixel Clouds around/below the floating arena
  const clouds3D = [];
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xf2fbff });
  for (let i = 0; i < 10; i++) {
    const cg = new THREE.Group();
    const blocks = 3 + (i % 3);
    for (let b = 0; b < blocks; b++) {
      const bw = 2.4 + (b === 1 ? 1.4 : 0);
      const bh = 0.9 + (b === 1 ? 0.5 : 0);
      const bm = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 1.9), cloudMat);
      bm.position.set((b - 1) * 1.45, b === 1 ? 0.25 : 0, 0);
      cg.add(bm);
    }
    const ang = (Math.PI * 2 * i) / 10;
    const rad = 16.5 + (i % 3) * 4.5;
    cg.position.set(Math.cos(ang) * rad, -3.5 - (i % 4) * 2.2, Math.sin(ang) * rad);
    scene.add(cg);
    clouds3D.push({ group: cg, speed: 0.45 + (i % 3) * 0.22 });
  }

  // 16 Perimeter Rune Pillars & Energy Fence Panels
  const runeFenceGroup = new THREE.Group();
  scene.add(runeFenceGroup);
  const pillarTops = [];
  const fencePanels = [];

  const pillarStoneMat = new THREE.MeshLambertMaterial({ color: 0x8392b4 });
  const pillarCrystalMat = new THREE.MeshBasicMaterial({ color: 0x58f4ff });
  const fencePanelMat = new THREE.MeshBasicMaterial({
    map: runeFenceTex,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (let i = 0; i < PILLAR_COUNT; i++) {
    const a0 = (Math.PI * 2 * i) / PILLAR_COUNT;
    const a1 = (Math.PI * 2 * (i + 1)) / PILLAR_COUNT;
    const x0 = Math.cos(a0) * FENCE_RADIUS;
    const z0 = Math.sin(a0) * FENCE_RADIUS;
    const x1 = Math.cos(a1) * FENCE_RADIUS;
    const z1 = Math.sin(a1) * FENCE_RADIUS;

    // Stone base pedestal (remains on rim even after crystal top shatters)
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.55, 0.68), pillarStoneMat);
    base.position.set(x0, 0.27, z0);
    base.rotation.y = -a0;
    base.castShadow = true;
    arenaGroup.add(base);

    // Destructible upper rune pillar + glowing crystal tip
    const topGroup = new THREE.Group();
    topGroup.position.set(x0, 0.55, z0);
    topGroup.rotation.y = -a0;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.05, 0.52), pillarStoneMat);
    shaft.position.y = 0.52;
    topGroup.add(shaft);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), pillarCrystalMat);
    crystal.position.y = 1.32;
    topGroup.add(crystal);
    runeFenceGroup.add(topGroup);
    pillarTops.push({ group: topGroup, crystal, x: x0, z: z0 });

    // Glowing Cyan Rune Fence Energy Wall between pillars
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const segLen = Math.hypot(x1 - x0, z1 - z0);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(segLen, 1.45), fencePanelMat);
    panel.position.set(mx, 0.92, mz);
    panel.lookAt(0, 0.92, 0);
    runeFenceGroup.add(panel);
    fencePanels.push({ mesh: panel, x: mx, z: mz });
  }

  function restoreRuneFence3D() {
    runeFenceGroup.visible = true;
    pillarCrystalMat.color.setHex(0x58f4ff);
    fencePanelMat.color.setHex(0xffffff);
    fencePanelMat.opacity = 0.88;
  }

  function shatterRuneFence3D() {
    runeFenceGroup.visible = false;
    const shardGeo = new THREE.OctahedronGeometry(0.24, 0);
    const matCyan = new THREE.MeshBasicMaterial({ color: 0x62f6ff });
    const matGold = new THREE.MeshBasicMaterial({ color: 0xffe066 });

    for (let i = 0; i < PILLAR_COUNT; i++) {
      const p = pillarTops[i];
      const f = fencePanels[i];
      for (let s = 0; s < 8; s++) {
        const srcX = (s < 4 ? p.x : f.x) + (Math.random() - 0.5) * 0.8;
        const srcZ = (s < 4 ? p.z : f.z) + (Math.random() - 0.5) * 0.8;
        const mesh = new THREE.Mesh(shardGeo, s % 3 === 0 ? matGold : matCyan);
        mesh.position.set(srcX, 0.5 + Math.random() * 1.2, srcZ);
        mesh.scale.setScalar(0.7 + Math.random() * 0.9);
        scene.add(mesh);

        const len = Math.max(0.1, Math.hypot(srcX, srcZ));
        const outSpd = 4.5 + Math.random() * 6.5;
        state.shards.push({
          mesh,
          vx: (srcX / len) * outSpd + (Math.random() - 0.5) * 2.5,
          vy: 3.5 + Math.random() * 5.2,
          vz: (srcZ / len) * outSpd + (Math.random() - 0.5) * 2.5,
          rx: (Math.random() - 0.5) * 14,
          ry: (Math.random() - 0.5) * 14,
          life: 1.6 + Math.random() * 0.8,
        });
      }
    }
  }

  // Shared Geometries for Articulated 3D Voxel-Pixel Characters & FX
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const gemGeo = new THREE.OctahedronGeometry(0.32, 0);
  const powerStarGeo = new THREE.OctahedronGeometry(0.55, 0);
  const ringGeo = new THREE.RingGeometry(0.72, 1.0, 24);
  const slashGeo = new THREE.RingGeometry(0.55, 1.15, 18, 1, -Math.PI * 0.42, Math.PI * 0.84);
  const barrierGeo = new THREE.IcosahedronGeometry(1.18, 1);

  function buildKnightMesh(k) {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const armorMat = new THREE.MeshLambertMaterial({ color: 0xd8e4f8 });
    const darkSteelMat = new THREE.MeshLambertMaterial({ color: 0x566482 });
    const capeMat = new THREE.MeshLambertMaterial({ color: k.cfg.capeHex });
    const capeTipMat = new THREE.MeshLambertMaterial({ color: k.cfg.capeDarkHex });
    const plumeMat = new THREE.MeshBasicMaterial({ color: k.cfg.plumeHex });
    const goldMat = new THREE.MeshBasicMaterial({ color: 0xffd858 });

    // Boots
    const bootL = new THREE.Mesh(boxGeo, darkSteelMat);
    bootL.scale.set(0.26, 0.24, 0.34);
    bootL.position.set(-0.2, 0.12, 0);
    body.add(bootL);

    const bootR = new THREE.Mesh(boxGeo, darkSteelMat);
    bootR.scale.set(0.26, 0.24, 0.34);
    bootR.position.set(0.2, 0.12, 0);
    body.add(bootR);

    // Armored Torso
    const torso = new THREE.Mesh(boxGeo, armorMat);
    torso.scale.set(0.64, 0.56, 0.44);
    torso.position.set(0, 0.52, 0);
    torso.castShadow = true;
    body.add(torso);

    // Tabard / Tunic stripe in knight color
    const tabard = new THREE.Mesh(boxGeo, capeMat);
    tabard.scale.set(0.36, 0.48, 0.47);
    tabard.position.set(0, 0.5, 0);
    body.add(tabard);

    // Visored Chibi Pixel Helmet
    const head = new THREE.Group();
    head.position.set(0, 1.06, 0);
    body.add(head);

    const helm = new THREE.Mesh(boxGeo, armorMat);
    helm.scale.set(0.68, 0.58, 0.62);
    helm.castShadow = true;
    head.add(helm);

    const visor = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0x12182b }));
    visor.scale.set(0.56, 0.16, 0.08);
    visor.position.set(0, -0.02, 0.3);
    head.add(visor);

    const eyeL = new THREE.Mesh(boxGeo, plumeMat);
    eyeL.scale.set(0.14, 0.09, 0.09);
    eyeL.position.set(-0.14, -0.02, 0.32);
    head.add(eyeL);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.14;
    head.add(eyeR);

    // Heroic Plume Crest
    const plume = new THREE.Mesh(boxGeo, plumeMat);
    plume.scale.set(0.18, 0.28, 0.54);
    plume.position.set(0, 0.38, -0.05);
    head.add(plume);

    // Power-Up Evolution Part A: Golden Winged Crown on Helmet (Lv.3+ or Overdrive)
    const crownGroup = new THREE.Group();
    crownGroup.visible = false;
    const crownBand = new THREE.Mesh(boxGeo, goldMat);
    crownBand.scale.set(0.74, 0.14, 0.68);
    crownBand.position.y = 0.26;
    crownGroup.add(crownBand);
    const wingHelmL = new THREE.Mesh(boxGeo, goldMat);
    wingHelmL.scale.set(0.1, 0.36, 0.28);
    wingHelmL.position.set(-0.4, 0.36, -0.05);
    wingHelmL.rotation.z = 0.3;
    crownGroup.add(wingHelmL);
    const wingHelmR = wingHelmL.clone();
    wingHelmR.position.x = 0.4;
    wingHelmR.rotation.z = -0.3;
    crownGroup.add(wingHelmR);
    head.add(crownGroup);

    // Flowing 2-Segment 3D Royal Cape (bright blue for 1P!)
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.78, -0.22);
    body.add(capePivot);

    const capeUpper = new THREE.Mesh(boxGeo, capeMat);
    capeUpper.scale.set(0.74, 0.42, 0.1);
    capeUpper.position.set(0, -0.18, -0.08);
    capeUpper.castShadow = true;
    capePivot.add(capeUpper);

    const capeLower = new THREE.Mesh(boxGeo, capeTipMat);
    capeLower.scale.set(0.82, 0.4, 0.1);
    capeLower.position.set(0, -0.52, -0.16);
    capePivot.add(capeLower);

    // Left Arm + Knight Shield
    const shieldArm = new THREE.Group();
    shieldArm.position.set(-0.44, 0.62, 0.1);
    body.add(shieldArm);
    const shieldRim = new THREE.Mesh(boxGeo, goldMat);
    shieldRim.scale.set(0.14, 0.56, 0.48);
    shieldArm.add(shieldRim);
    const shieldFace = new THREE.Mesh(boxGeo, capeMat);
    shieldFace.scale.set(0.16, 0.42, 0.34);
    shieldArm.add(shieldFace);

    // Right Arm + Evolving Pixel Sword!
    const swordArm = new THREE.Group();
    swordArm.position.set(0.44, 0.62, 0.12);
    body.add(swordArm);

    const hilt = new THREE.Mesh(boxGeo, goldMat);
    hilt.scale.set(0.32, 0.1, 0.12);
    hilt.position.set(0, 0, 0.25);
    swordArm.add(hilt);

    const bladeMat = new THREE.MeshBasicMaterial({ color: 0xe8f4ff });
    const blade = new THREE.Mesh(boxGeo, bladeMat);
    blade.scale.set(0.12, 0.1, 0.92);
    blade.position.set(0, 0, 0.75);
    swordArm.add(blade);

    // Power-Up Evolution Part B: Blazing Valkyrie Pixel Wings of Light (Lv.4+ or Overdrive!)
    const lightWings = new THREE.Group();
    lightWings.position.set(0, 0.78, -0.26);
    lightWings.visible = false;
    const wingMat = new THREE.MeshBasicMaterial({
      color: 0xffe46b,
      transparent: true,
      opacity: 0.88,
    });
    for (const side of [-1, 1]) {
      for (let f = 0; f < 3; f++) {
        const feather = new THREE.Mesh(boxGeo, wingMat);
        feather.scale.set(0.55 - f * 0.1, 0.15, 0.08);
        feather.position.set(side * (0.52 + f * 0.14), 0.26 - f * 0.18, -0.05);
        feather.rotation.z = side * (0.35 - f * 0.18);
        lightWings.add(feather);
      }
    }
    body.add(lightWings);

    // Power-Up Evolution Part C: Orbiting 3D Rune Wisps + Floor Aura Ring (Lv.2+)
    const auraGroup = new THREE.Group();
    auraGroup.visible = false;
    const auraRing = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1.04, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    auraRing.rotation.x = -Math.PI / 2;
    auraRing.position.y = 0.05;
    auraGroup.add(auraRing);

    const wisps = [];
    for (let w = 0; w < 3; w++) {
      const wisp = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshBasicMaterial({ color: w === 0 ? 0xffe066 : 0x58f4ff })
      );
      auraGroup.add(wisp);
      wisps.push(wisp);
    }
    root.add(auraGroup);

    // 1P Self-Identification Floor Reticle Ring (always stays on arena y=0.04 underneath 1P!)
    let playerReticle = null;
    if (k.isPlayer) {
      playerReticle = new THREE.Mesh(
        new THREE.PlaneGeometry(2.35, 2.35),
        new THREE.MeshBasicMaterial({
          map: playerRingTex,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
        })
      );
      playerReticle.rotation.x = -Math.PI / 2;
      playerReticle.position.y = 0.04;
      scene.add(playerReticle);
    }

    // 3D Pixel Parachute Assembly (visible during 'parachute' respawn!)
    const chuteGroup = new THREE.Group();
    chuteGroup.position.y = 1.65;
    chuteGroup.visible = false;
    const canopyCols = [k.cfg.capeHex, 0xffe066, k.cfg.plumeHex];
    for (let seg = -1; seg <= 1; seg++) {
      const segMesh = new THREE.Mesh(
        boxGeo,
        new THREE.MeshLambertMaterial({ color: canopyCols[seg + 1] })
      );
      segMesh.scale.set(0.56, 0.34, 1.18);
      segMesh.position.set(seg * 0.54, seg === 0 ? 0.88 : 0.76, 0);
      segMesh.rotation.z = -seg * 0.24;
      chuteGroup.add(segMesh);
    }
    const cordMat = new THREE.MeshBasicMaterial({ color: 0xeef8ff });
    for (const cx of [-0.65, 0.65]) {
      for (const cz of [-0.38, 0.38]) {
        const cord = new THREE.Mesh(boxGeo, cordMat);
        cord.scale.set(0.035, 0.88, 0.035);
        cord.position.set(cx * 0.6, 0.32, cz * 0.6);
        cord.rotation.z = cx * 0.35;
        cord.rotation.x = -cz * 0.35;
        chuteGroup.add(cord);
      }
    }
    body.add(chuteGroup);

    // 3D Translucent Hexagonal Invincibility Barrier Sphere!
    const barrierGroup = new THREE.Group();
    barrierGroup.position.y = 0.72;
    barrierGroup.visible = false;
    const barrierShell = new THREE.Mesh(
      barrierGeo,
      new THREE.MeshBasicMaterial({
        color: 0x58f4ff,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    const barrierWire = new THREE.Mesh(
      barrierGeo,
      new THREE.MeshBasicMaterial({
        color: 0xb0ffff,
        wireframe: true,
        transparent: true,
        opacity: 0.68,
      })
    );
    barrierGroup.add(barrierShell);
    barrierGroup.add(barrierWire);
    body.add(barrierGroup);

    scene.add(root);
    k.mesh = {
      root,
      body,
      armorMat,
      bootL,
      bootR,
      capePivot,
      shieldArm,
      swordArm,
      blade,
      bladeMat,
      crownGroup,
      lightWings,
      auraGroup,
      auraRing,
      wisps,
      chuteGroup,
      barrierGroup,
      playerReticle,
    };
  }

  function spawnMonster(kind, x, z) {
    const info = MONSTER_TYPES[kind];
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    if (kind === 'goblin') {
      const skinMat = new THREE.MeshLambertMaterial({ color: 0x55be4e });
      const vestMat = new THREE.MeshLambertMaterial({ color: 0x7c4c28 });
      const woodMat = new THREE.MeshLambertMaterial({ color: 0x9e6230 });

      const torso = new THREE.Mesh(boxGeo, vestMat);
      torso.scale.set(0.56, 0.5, 0.42);
      torso.position.y = 0.42;
      torso.castShadow = true;
      body.add(torso);

      const head = new THREE.Mesh(boxGeo, skinMat);
      head.scale.set(0.58, 0.48, 0.52);
      head.position.y = 0.88;
      head.castShadow = true;
      body.add(head);

      // Pointy pixel goblin ears
      for (const side of [-1, 1]) {
        const ear = new THREE.Mesh(boxGeo, skinMat);
        ear.scale.set(0.26, 0.14, 0.12);
        ear.position.set(side * 0.4, 0.9, 0);
        body.add(ear);
      }

      // Glowing mischievous yellow eyes
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe448 });
      for (const side of [-0.14, 0.14]) {
        const eye = new THREE.Mesh(boxGeo, eyeMat);
        eye.scale.set(0.12, 0.1, 0.08);
        eye.position.set(side, 0.9, 0.25);
        body.add(eye);
      }

      // Wooden Club
      const club = new THREE.Mesh(boxGeo, woodMat);
      club.scale.set(0.18, 0.62, 0.18);
      club.position.set(0.4, 0.62, 0.26);
      club.rotation.x = 0.55;
      body.add(club);
    } else {
      // Bouncy 3D Voxel Pixel Slime (Green, Cyan, or Crowned King Slime!)
      const isKing = kind === 'king_slime';
      const col = isKing ? 0x3ad69a : (kind === 'slime_cyan' ? 0x3ad8ff : 0x4ee26e);
      const coreCol = isKing ? 0xffe066 : (kind === 'slime_cyan' ? 0xb4faff : 0xb8ff9a);
      const sz = isKing ? 1.48 : (kind === 'slime_cyan' ? 0.86 : 0.78);

      const jelly = new THREE.Mesh(
        boxGeo,
        new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 0.86 })
      );
      jelly.scale.set(sz, sz * 0.82, sz);
      jelly.position.y = sz * 0.41;
      jelly.castShadow = true;
      body.add(jelly);

      const core = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: coreCol }));
      core.scale.set(sz * 0.45, sz * 0.4, sz * 0.45);
      core.position.y = sz * 0.4;
      body.add(core);

      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x101828 });
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(boxGeo, eyeMat);
        eye.scale.set(sz * 0.14, sz * 0.18, 0.08);
        eye.position.set(side * sz * 0.2, sz * 0.46, sz * 0.5);
        body.add(eye);
      }

      if (isKing) {
        const crown = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0xffd646 }));
        crown.scale.set(0.68, 0.32, 0.68);
        crown.position.y = sz * 0.94;
        body.add(crown);
      }
    }

    root.position.set(x, 0, z);
    scene.add(root);

    state.monsters.push({
      uid: state.nextUid++,
      kind,
      info,
      x,
      y: 0,
      z,
      kbVx: 0,
      kbVz: 0,
      vy: 0,
      yaw: Math.random() * Math.PI * 2,
      wanderAngle: Math.random() * Math.PI * 2,
      hopPhase: Math.random() * Math.PI * 2,
      radius: info.radius,
      hp: info.hp,
      atkCd: 0.4,
      hurtFlash: 0,
      falling: false,
      dead: false,
      lastHitter: null,
      root,
      body,
    });
  }

  function removeMonsterMesh(m) {
    if (m.root) scene.remove(m.root);
  }

  function spawnPickup(kind, x, z, vx, vz, val) {
    let mesh;
    if (kind === 'power') {
      mesh = new THREE.Mesh(
        powerStarGeo,
        new THREE.MeshBasicMaterial({ color: 0xffe055 })
      );
    } else if (kind === 'heart') {
      mesh = new THREE.Mesh(
        gemGeo,
        new THREE.MeshBasicMaterial({ color: 0xff5274 })
      );
    } else {
      mesh = new THREE.Mesh(
        gemGeo,
        new THREE.MeshBasicMaterial({ color: 0x56f0ff })
      );
    }
    mesh.position.set(x, 0.55, z);
    scene.add(mesh);
    state.pickups.push({ kind, x, z, vx, vz, val, age: 0, mesh });
  }

  function spawnSlashArc(x, y, z, yaw, scale, hex) {
    const mat = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(slashGeo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = yaw - Math.PI / 2;
    mesh.scale.setScalar(scale);
    scene.add(mesh);
    state.slashes.push({ mesh, age: 0, dur: 0.2 });
  }

  function spawnShockwave(x, y, z, maxRadius, hex) {
    const mat = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.scale.set(0.25, 0.25, 1);
    scene.add(mesh);
    state.shockwaves.push({ mesh, age: 0, dur: 0.36, maxRadius });
  }

  const particleMatCache = Object.create(null);
  function spawnBurstParticles(x, y, z, hex, count, speed) {
    if (!particleMatCache[hex]) {
      particleMatCache[hex] = new THREE.MeshBasicMaterial({ color: hex });
    }
    const mat = particleMatCache[hex];
    for (let i = 0; i < count; i++) {
      if (state.particles.length > 140) break;
      const mesh = new THREE.Mesh(boxGeo, mat);
      const size = 0.14 + Math.random() * 0.14;
      mesh.scale.setScalar(size);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.65) * speed;
      const life = 0.35 + Math.random() * 0.35;
      state.particles.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 1.8 + Math.random() * 3.6,
        vz: Math.sin(ang) * spd,
        life,
        maxLife: life,
        size,
      });
    }
  }

  function disposeDynamicMeshes() {
    for (const k of state.knights) {
      if (k.mesh) {
        scene.remove(k.mesh.root);
        if (k.mesh.playerReticle) scene.remove(k.mesh.playerReticle);
      }
    }
    for (const m of state.monsters) removeMonsterMesh(m);
    for (const p of state.pickups) scene.remove(p.mesh);
    for (const s of state.shards) scene.remove(s.mesh);
    for (const sl of state.slashes) scene.remove(sl.mesh);
    for (const sw of state.shockwaves) scene.remove(sw.mesh);
    for (const pt of state.particles) scene.remove(pt.mesh);
    for (const pop of state.popups) pop.el.remove();

    state.knights.length = 0;
    state.monsters.length = 0;
    state.pickups.length = 0;
    state.shards.length = 0;
    state.slashes.length = 0;
    state.shockwaves.length = 0;
    state.particles.length = 0;
    state.popups.length = 0;
  }

  function syncViewportSize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Adapt FOV seamlessly so the entire floating sky island fits portrait phones AND wide PC monitors!
    const portraitBoost = camera.aspect < 1 ? Math.min(18, (1 / camera.aspect - 1) * 16.5) : 0;
    camera.fov = 40 + portraitBoost;
    camera.updateProjectionMatrix();
  }

  function render3D() {
    const t = state.time;

    // Drifting sky clouds
    for (const cl of clouds3D) {
      cl.group.position.x += cl.speed * 0.016;
      if (cl.group.position.x > 26) cl.group.position.x = -26;
    }

    // Rune Fence animation & pre-shatter warning pulse (25s..30s)
    if (!state.shattered) {
      const warn = state.elapsed >= HUNT_SECONDS - 5.0;
      const pulse = 0.5 + 0.5 * Math.sin(t * (warn ? 18.0 : 4.5));
      for (let i = 0; i < PILLAR_COUNT; i++) {
        pillarTops[i].crystal.rotation.y = t * 2.2 + i;
        pillarTops[i].crystal.position.y = 1.32 + Math.sin(t * 3.5 + i) * 0.06;
      }
      if (warn) {
        pillarCrystalMat.color.setHex(pulse > 0.5 ? 0xff5a68 : 0xffe066);
        fencePanelMat.color.setHex(pulse > 0.5 ? 0xff7882 : 0xfff088);
        fencePanelMat.opacity = 0.65 + pulse * 0.35;
      } else {
        pillarCrystalMat.color.setHex(0x58f4ff);
        fencePanelMat.color.setHex(0xffffff);
        fencePanelMat.opacity = 0.78 + pulse * 0.14;
      }
    }

    // Magic Circles (center ground & sky portal glow brightly whenever any knight is parachuting!)
    const anyParachute = state.knights.some((k) => k.respawnState === 'parachute');
    centerMagicMesh.rotation.z = t * 1.1;
    centerMagicMesh.material.opacity = anyParachute ? 0.92 : 0.32 + Math.sin(t * 2.5) * 0.08;
    centerMagicMesh.scale.setScalar(anyParachute ? 1.08 + Math.sin(t * 6) * 0.05 : 0.95);

    skyMagicMesh.visible = anyParachute;
    if (anyParachute) {
      skyMagicMesh.rotation.z = -t * 1.6;
      skyMagicMesh.material.opacity = 0.88;
    }

    // Sync Knights & Power-Up Visual Transformations
    for (const k of state.knights) {
      const m = k.mesh;
      if (!m) continue;

      const scale = getKnightScale(k);
      m.root.position.set(k.x, k.y, k.z);
      m.root.scale.setScalar(scale);
      m.body.rotation.y = k.yaw;

      // Hurt / Power flash tint
      if (k.hurtFlash > 0) {
        m.armorMat.color.setHex(0xff7272);
      } else if (k.powerFlash > 0 || k.overdriveTimer > 0) {
        m.armorMat.color.setHex(Math.sin(t * 16) > 0 ? 0xfff4a8 : 0xd8e4f8);
      } else {
        m.armorMat.color.setHex(0xd8e4f8);
      }

      // Boots pump, billowing royal cape, dash lean, and sword slash swing
      const moving = Math.hypot(k.walkVx, k.walkVz) > 0.2 && k.respawnState === 'none';
      const stride = moving ? Math.sin(k.runCycle) * 0.14 : 0;
      m.bootL.position.z = stride;
      m.bootR.position.z = -stride;
      m.body.position.y = moving ? Math.abs(Math.sin(k.runCycle)) * 0.08 : 0;
      m.body.rotation.x = k.dashTimer > 0 ? 0.28 : 0;
      m.capePivot.rotation.x = k.dashTimer > 0 ? 0.85 : (moving ? 0.46 + Math.sin(k.runCycle * 1.5) * 0.12 : 0.16 + Math.sin(t * 3 + k.id) * 0.05);

      if (k.atkAnim > 0) {
        const p = 1.0 - k.atkAnim / 0.26;
        m.swordArm.rotation.y = 1.35 - p * 2.75;
        m.swordArm.rotation.x = 0.25;
      } else {
        m.swordArm.rotation.y = -0.18;
        m.swordArm.rotation.x = -0.2 + Math.sin(t * 3.2 + k.id) * 0.05;
      }
      m.shieldArm.position.z = k.dashTimer > 0 ? 0.36 : 0.1;

      // POWER-UP VISUAL EVOLUTION (Weapon, Crown, Orbiting Wisps, Aura Ring, Wings of Light!)
      const hasOverdrive = k.overdriveTimer > 0;
      if (k.level >= 2 || hasOverdrive) {
        const bladeLen = 1.05 + (k.level - 1) * 0.18 + (hasOverdrive ? 0.28 : 0);
        m.blade.scale.set(0.16, 0.11, bladeLen);
        m.blade.position.z = 0.3 + bladeLen * 0.5;
        m.bladeMat.color.setHex(hasOverdrive || k.level >= 4 ? 0xffe45c : 0x58f4ff);
      } else {
        m.blade.scale.set(0.12, 0.1, 0.88);
        m.blade.position.z = 0.72;
        m.bladeMat.color.setHex(0xe8f4ff);
      }

      m.auraGroup.visible = k.level >= 2 || hasOverdrive;
      if (m.auraGroup.visible) {
        m.auraRing.rotation.z = t * 2.4;
        m.auraRing.material.color.setHex(hasOverdrive || k.level >= 4 ? 0xffd84d : 0x58f4ff);
        const wispCount = hasOverdrive || k.level >= 4 ? 3 : (k.level >= 3 ? 2 : 1);
        for (let w = 0; w < 3; w++) {
          const wisp = m.wisps[w];
          wisp.visible = w < wispCount;
          const wa = t * 3.4 + (w * Math.PI * 2) / wispCount;
          wisp.position.set(Math.cos(wa) * 0.92, 0.65 + Math.sin(t * 5 + w) * 0.12, Math.sin(wa) * 0.92);
          wisp.rotation.y = t * 4;
        }
      }

      m.crownGroup.visible = k.level >= 3 || hasOverdrive;
      m.lightWings.visible = k.level >= 4 || hasOverdrive;
      if (m.lightWings.visible) {
        m.lightWings.scale.x = 0.95 + Math.sin(t * 10) * 0.08;
      }

      // Parachute & Invincibility Barrier Sphere
      m.chuteGroup.visible = k.respawnState === 'parachute';
      if (m.chuteGroup.visible) {
        m.body.rotation.z = Math.sin(t * 4.5 + k.id) * 0.11;
      } else {
        m.body.rotation.z = 0;
      }

      m.barrierGroup.visible = k.invulnTimer > 0 && k.respawnState !== 'falling';
      if (m.barrierGroup.visible) {
        m.barrierGroup.rotation.y = t * 1.8;
        m.barrierGroup.rotation.x = t * 0.9;
        // Blink warning in final 0.7s of barrier
        const blink = k.invulnTimer < 0.7 ? (Math.sin(t * 28) > 0 ? 1 : 0.25) : 1;
        m.barrierGroup.scale.setScalar((0.98 + Math.sin(t * 7) * 0.03) * blink);
      }

      // 1P Floor Target Ring (projects onto y=0.04 even while parachuting so landing spot is crystal clear!)
      if (m.playerReticle) {
        m.playerReticle.visible = k.respawnState !== 'falling';
        m.playerReticle.position.set(k.x, 0.04, k.z);
        m.playerReticle.rotation.z = -t * 1.5;
        const rScale = (0.96 + Math.sin(t * 5) * 0.06) * scale;
        m.playerReticle.scale.set(rScale, rScale, 1);
      }
    }

    // Sync Monsters (squash-and-stretch hops!)
    for (const mob of state.monsters) {
      mob.root.position.set(mob.x, mob.y, mob.z);
      mob.body.rotation.y = mob.yaw;
      const hop = Math.max(0, Math.sin(mob.hopPhase));
      if (!mob.falling) {
        mob.body.position.y = hop * (mob.kind === 'goblin' ? 0.14 : 0.34);
        const stretch = 1.0 + hop * 0.16;
        const squash = 1.0 / Math.sqrt(stretch);
        mob.body.scale.set(squash, stretch, squash);
      }
    }

    // Sync Pickups
    for (const p of state.pickups) {
      p.mesh.position.set(p.x, 0.52 + Math.sin(t * 4.5 + p.age) * 0.16, p.z);
      p.mesh.rotation.y = t * 3.2;
    }

    // Camera Framing (Showcase orbit on Title; smooth player-biased top-down 3/4 view in Battle)
    if (state.screen === 'title') {
      const orbitA = t * 0.24;
      camera.position.set(Math.sin(orbitA) * 18.5, 21.0, Math.cos(orbitA) * 18.5);
      camera.lookAt(0, 0.6, 0);
    } else {
      const p1 = state.knights[0];
      const focusX = p1 && p1.respawnState !== 'falling' ? p1.x * 0.28 : 0;
      const focusZ = p1 && p1.respawnState !== 'falling' ? p1.z * 0.28 : 0;
      const shX = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 1.1 : 0;
      const shZ = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 1.1 : 0;

      camera.position.x += (focusX - camera.position.x) * 0.12 + shX;
      camera.position.y += (23.2 - camera.position.y) * 0.12;
      camera.position.z += (17.2 + focusZ * 0.85 - camera.position.z) * 0.12 + shZ;
      camera.lookAt(focusX * 0.7, 0.2, focusZ * 0.7 + 0.6);
    }

    renderer.render(scene, camera);
  }

  // =========================================================================
  // 4. 入力 (INPUT - POINTERID & SETPOINTERCAPTURE)
  // =========================================================================

  const stickSurface = document.getElementById('stick-surface');
  const stickVisual = document.getElementById('stick-visual');
  const stickKnobImg = document.getElementById('stick-knob-img');
  const btnAttack = document.getElementById('btn-attack');
  const imgAttack = document.getElementById('img-attack');
  const btnDash = document.getElementById('btn-dash');
  const imgDash = document.getElementById('img-dash');

  const STICK_MAX_R = 46;
  const STICK_DEADZONE = 5;

  function releaseStick() {
    const st = state.input.stick;
    if (st.pointerId !== null) {
      try {
        if (stickSurface.hasPointerCapture(st.pointerId)) {
          stickSurface.releasePointerCapture(st.pointerId);
        }
      } catch (_) { /* ignore released pointer */ }
    }
    st.active = false;
    st.pointerId = null;
    st.knobX = 0;
    st.knobY = 0;
    st.dx = 0;
    st.dy = 0;
    stickVisual.classList.add('hidden');
    stickKnobImg.style.transform = 'translate(0px, 0px)';

    // Immediately stop player character walk velocity!
    const p1 = state.knights[0];
    if (p1 && p1.dashTimer <= 0) {
      p1.walkVx = 0;
      p1.walkVz = 0;
    }
  }

  function releaseAllInputs() {
    releaseStick();
    if (state.input.attackPointerId !== null) {
      try {
        if (btnAttack.hasPointerCapture(state.input.attackPointerId)) {
          btnAttack.releasePointerCapture(state.input.attackPointerId);
        }
      } catch (_) { /* ignore */ }
      state.input.attackPointerId = null;
    }
    if (state.input.dashPointerId !== null) {
      try {
        if (btnDash.hasPointerCapture(state.input.dashPointerId)) {
          btnDash.releasePointerCapture(state.input.dashPointerId);
        }
      } catch (_) { /* ignore */ }
      state.input.dashPointerId = null;
    }
    imgAttack.src = 'assets/ui/btn_attack.png';
    imgDash.src = 'assets/ui/btn_dash.png';
    for (const k of Object.keys(state.input.keys)) {
      state.input.keys[k] = false;
    }
  }

  // Floating Virtual Stick (spawns where touched, tracked strictly by pointerId + setPointerCapture)
  stickSurface.addEventListener('pointerdown', (e) => {
    if (state.screen !== 'playing' || state.paused) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    unlockAudio();

    const st = state.input.stick;
    if (st.active) return;

    st.active = true;
    st.pointerId = e.pointerId;
    st.originX = e.clientX;
    st.originY = e.clientY;
    st.knobX = 0;
    st.knobY = 0;
    st.dx = 0;
    st.dy = 0;

    try {
      stickSurface.setPointerCapture(e.pointerId);
    } catch (_) { /* synthetic event fallback */ }

    stickVisual.style.left = `${e.clientX}px`;
    stickVisual.style.top = `${e.clientY}px`;
    stickKnobImg.style.transform = 'translate(0px, 0px)';
    stickVisual.classList.remove('hidden');
  });

  stickSurface.addEventListener('pointermove', (e) => {
    const st = state.input.stick;
    if (!st.active || e.pointerId !== st.pointerId) return;
    e.preventDefault();

    const rawX = e.clientX - st.originX;
    const rawY = e.clientY - st.originY;
    const dist = Math.hypot(rawX, rawY);

    if (dist <= STICK_DEADZONE) {
      st.knobX = rawX;
      st.knobY = rawY;
      st.dx = 0;
      st.dy = 0;
    } else {
      const clamped = Math.min(STICK_MAX_R, dist);
      const nx = rawX / dist;
      const ny = rawY / dist;
      st.knobX = nx * clamped;
      st.knobY = ny * clamped;
      const mag = (clamped - STICK_DEADZONE) / (STICK_MAX_R - STICK_DEADZONE);
      st.dx = nx * mag;
      st.dy = ny * mag;
    }
    stickKnobImg.style.transform = `translate(${st.knobX.toFixed(1)}px, ${st.knobY.toFixed(1)}px)`;
  });

  function onStickPointerEnd(e) {
    if (e.pointerId !== state.input.stick.pointerId) return;
    e.preventDefault();
    releaseStick();
  }
  stickSurface.addEventListener('pointerup', onStickPointerEnd);
  stickSurface.addEventListener('pointercancel', onStickPointerEnd);
  stickSurface.addEventListener('lostpointercapture', onStickPointerEnd);

  // Action Button 1: Sword Slash (pointerId + setPointerCapture)
  btnAttack.addEventListener('pointerdown', (e) => {
    if (state.screen !== 'playing' || state.paused) return;
    e.preventDefault();
    e.stopPropagation();
    unlockAudio();
    if (state.input.attackPointerId !== null) return;

    state.input.attackPointerId = e.pointerId;
    try {
      btnAttack.setPointerCapture(e.pointerId);
    } catch (_) { /* ignore */ }
    imgAttack.src = 'assets/ui/btn_attack_down.png';
    if (state.knights[0]) triggerAttack(state.knights[0]);
  });

  function onAttackEnd(e) {
    if (e.pointerId !== state.input.attackPointerId) return;
    try {
      if (btnAttack.hasPointerCapture(e.pointerId)) btnAttack.releasePointerCapture(e.pointerId);
    } catch (_) { /* ignore */ }
    state.input.attackPointerId = null;
    imgAttack.src = 'assets/ui/btn_attack.png';
  }
  btnAttack.addEventListener('pointerup', onAttackEnd);
  btnAttack.addEventListener('pointercancel', onAttackEnd);
  btnAttack.addEventListener('lostpointercapture', onAttackEnd);

  // Action Button 2: Body-Slam Tackle / Dash (pointerId + setPointerCapture)
  btnDash.addEventListener('pointerdown', (e) => {
    if (state.screen !== 'playing' || state.paused) return;
    e.preventDefault();
    e.stopPropagation();
    unlockAudio();
    if (state.input.dashPointerId !== null) return;

    state.input.dashPointerId = e.pointerId;
    try {
      btnDash.setPointerCapture(e.pointerId);
    } catch (_) { /* ignore */ }
    imgDash.src = 'assets/ui/btn_dash_down.png';
    if (state.knights[0]) triggerDash(state.knights[0]);
  });

  function onDashEnd(e) {
    if (e.pointerId !== state.input.dashPointerId) return;
    try {
      if (btnDash.hasPointerCapture(e.pointerId)) btnDash.releasePointerCapture(e.pointerId);
    } catch (_) { /* ignore */ }
    state.input.dashPointerId = null;
    imgDash.src = 'assets/ui/btn_dash.png';
  }
  btnDash.addEventListener('pointerup', onDashEnd);
  btnDash.addEventListener('pointercancel', onDashEnd);
  btnDash.addEventListener('lostpointercapture', onDashEnd);

  // PC Keyboard Support
  window.addEventListener('keydown', (e) => {
    state.input.keys[e.code] = true;
    if (state.screen === 'playing' && !state.paused) {
      if (e.code === 'Space' || e.code === 'KeyJ') {
        e.preventDefault();
        if (state.knights[0]) triggerAttack(state.knights[0]);
      } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK') {
        e.preventDefault();
        if (state.knights[0]) triggerDash(state.knights[0]);
      } else if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        pauseGame();
      }
    } else if (state.screen === 'playing' && state.paused && (e.code === 'Escape' || e.code === 'KeyP')) {
      e.preventDefault();
      resumeGame();
    }
  });

  window.addEventListener('keyup', (e) => {
    state.input.keys[e.code] = false;
    const p1 = state.knights[0];
    if (p1 && !state.input.stick.active && p1.dashTimer <= 0) {
      const mv = getMoveInputVector();
      if (mv.x === 0 && mv.z === 0) {
        p1.walkVx = 0;
        p1.walkVz = 0;
      }
    }
  });

  // Prevent mobile pinch-zoom, double-tap zoom, long-press menu, and scroll
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('selectstart', (e) => e.preventDefault());
  window.addEventListener('dragstart', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });
  window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

  // REQUIREMENT: blurでポーズ (auto-pause + clear active sticks on window blur or tab hide)
  function handleAutoBlur() {
    releaseAllInputs();
    if (state.screen === 'playing' && !state.paused) {
      pauseGame();
    }
  }
  window.addEventListener('blur', handleAutoBlur);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) handleAutoBlur();
  });

  // =========================================================================
  // 5. UI (IMAGE-ONLY HUD & OVERLAYS + AUDIO & BOOT)
  // =========================================================================

  const hudTop = document.getElementById('hud-top');
  const controlsLayer = document.getElementById('controls-layer');
  const worldUiLayer = document.getElementById('world-ui-layer');
  const youMarker = document.getElementById('you-marker');
  const popupsContainer = document.getElementById('popups-container');

  const bannerLayer = document.getElementById('banner-layer');
  const bannerImg = document.getElementById('banner-img');

  const screenTitle = document.getElementById('screen-title');
  const screenPause = document.getElementById('screen-pause');
  const screenResult = document.getElementById('screen-result');
  const resultBannerImg = document.getElementById('result-banner-img');
  const resultRows = document.getElementById('result-rows');

  const hudLvDigits = document.getElementById('hud-lv-digits');
  const hudKoDigits = document.getElementById('hud-ko-digits');
  const hudTimerDigits = document.getElementById('hud-timer-digits');
  const timerPanelImg = document.getElementById('timer-panel-img');
  const phaseIconImg = document.getElementById('phase-icon-img');
  const hpFillClip = document.getElementById('hp-fill-clip');
  const xpFillClip = document.getElementById('xp-fill-clip');
  const xpFillImg = document.getElementById('xp-fill-img');
  const cdAttack = document.getElementById('cd-attack');
  const cdDash = document.getElementById('cd-dash');
  const chipKoEls = [
    document.getElementById('chip-ko-0'),
    document.getElementById('chip-ko-1'),
    document.getElementById('chip-ko-2'),
    document.getElementById('chip-ko-3'),
  ];

  const imgSound = document.getElementById('img-sound');
  const imgTitleSound = document.getElementById('img-title-sound');

  // Audio Manager (Generated MP3 BGM & SFX assets)
  const bgmTracks = {
    hunt: new Audio('assets/audio/bgm_hunt.mp3'),
    clash: new Audio('assets/audio/bgm_clash.mp3'),
  };
  bgmTracks.hunt.loop = true;
  bgmTracks.hunt.volume = 0.42;
  bgmTracks.clash.loop = true;
  bgmTracks.clash.volume = 0.46;
  let activeBgmKey = null;

  const SFX_FILES = {
    slash: 'assets/audio/sfx_slash.mp3',
    hit: 'assets/audio/sfx_hit.mp3',
    dash: 'assets/audio/sfx_dash.mp3',
    heavy_ko: 'assets/audio/sfx_heavy_ko.mp3',
    fence_bounce: 'assets/audio/sfx_fence_bounce.mp3',
    shatter: 'assets/audio/sfx_shatter.mp3',
    lvup: 'assets/audio/sfx_lvup.mp3',
    respawn: 'assets/audio/sfx_respawn.mp3',
    btn: 'assets/audio/sfx_btn.mp3',
    win: 'assets/audio/jingle_win.mp3',
    end: 'assets/audio/jingle_end.mp3',
  };

  const sfxPools = Object.create(null);
  for (const [k, src] of Object.entries(SFX_FILES)) {
    sfxPools[k] = [new Audio(src), new Audio(src), new Audio(src)];
    sfxPools[k].idx = 0;
  }

  function unlockAudio() {
    state.audioUnlocked = true;
  }

  function playSfx(name, vol = 0.7) {
    if (state.muted || !state.audioUnlocked) return;
    const pool = sfxPools[name];
    if (!pool) return;
    const a = pool[pool.idx];
    pool.idx = (pool.idx + 1) % pool.length;
    try {
      a.volume = Math.max(0, Math.min(1, vol));
      a.currentTime = 0;
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
    } catch (_) { /* autoplay policy guard */ }
  }

  function switchBgm(key) {
    for (const [k, track] of Object.entries(bgmTracks)) {
      if (k !== key) {
        track.pause();
        try { track.currentTime = 0; } catch (_) {}
      }
    }
    activeBgmKey = key;
    if (!key || state.muted || !state.audioUnlocked || state.paused) return;
    const tr = bgmTracks[key];
    if (tr) {
      const p = tr.play();
      if (p && p.catch) p.catch(() => {});
    }
  }

  function pauseBgm() {
    if (activeBgmKey && bgmTracks[activeBgmKey]) {
      bgmTracks[activeBgmKey].pause();
    }
  }

  function resumeBgm() {
    if (activeBgmKey && !state.muted && state.audioUnlocked && !state.paused && state.screen === 'playing') {
      const p = bgmTracks[activeBgmKey].play();
      if (p && p.catch) p.catch(() => {});
    }
  }

  function toggleMute() {
    unlockAudio();
    state.muted = !state.muted;
    const src = state.muted ? 'assets/ui/btn_sound_off.png' : 'assets/ui/btn_sound_on.png';
    imgSound.src = src;
    imgTitleSound.src = src;
    if (state.muted) {
      pauseBgm();
    } else {
      playSfx('btn', 0.65);
      resumeBgm();
    }
  }

  // Bitmap Digit Sprite Renderer (100% pure <img> tags, zero text!)
  function renderDigitSprites(container, text, palette = 'w') {
    const cacheKey = `${palette}:${text}`;
    if (container.dataset.val === cacheKey) return;
    container.dataset.val = cacheKey;
    container.textContent = '';

    for (const ch of text) {
      const slug = ch === ':' ? 'colon' : (ch === '+' ? 'plus' : (ch === '/' ? 'slash' : ch));
      const img = document.createElement('img');
      img.className = 'px';
      img.alt = '';
      img.draggable = false;
      img.src = `assets/ui/d_${palette}_${slug}.png`;
      container.appendChild(img);
    }
  }

  function showBanner(src, duration = 1.6) {
    if (state.screen !== 'playing') return;
    state.bannerSrc = src;
    state.bannerTimer = duration;
    bannerImg.src = src;
    bannerLayer.classList.remove('hidden');
    // Restart CSS pop animation cleanly
    bannerImg.style.animation = 'none';
    void bannerImg.offsetWidth;
    bannerImg.style.animation = '';
  }

  function hideBanner() {
    bannerLayer.classList.add('hidden');
  }

  function spawnWorldPopup(x, y, z, src) {
    if (state.screen !== 'playing') return;
    const el = document.createElement('img');
    el.className = 'px world-popup';
    el.src = src;
    el.alt = '';
    el.draggable = false;
    popupsContainer.appendChild(el);
    state.popups.push({ x, y, z, age: 0, dur: 1.05, el });
  }

  const projVec = new THREE.Vector3();
  function projectToScreen(x, y, z) {
    projVec.set(x, y, z);
    projVec.project(camera);
    return {
      x: (projVec.x * 0.5 + 0.5) * window.innerWidth,
      y: (-projVec.y * 0.5 + 0.5) * window.innerHeight,
      visible: projVec.z < 1.0,
    };
  }

  function syncGameplayHUD() {
    if (state.screen !== 'playing') return;
    const p1 = state.knights[0];
    if (!p1) return;

    renderDigitSprites(hudLvDigits, String(p1.level), 'g');
    renderDigitSprites(hudKoDigits, String(p1.kos), 'w');

    const hpPct = Math.max(0, Math.min(100, (p1.hp / p1.maxHp) * 94));
    hpFillClip.style.width = `${hpPct.toFixed(1)}%`;

    if (p1.overdriveTimer > 0) {
      const odPct = Math.max(0, Math.min(94, (p1.overdriveTimer / 9.5) * 94));
      xpFillClip.style.width = `${odPct.toFixed(1)}%`;
      if (xpFillImg.dataset.mode !== 'od') {
        xpFillImg.dataset.mode = 'od';
        xpFillImg.src = 'assets/ui/bar_od_fill.png';
      }
    } else {
      const prevXp = XP_TABLE[p1.level - 1] || 0;
      const nextXp = XP_TABLE[p1.level] || (prevXp + 100);
      const ratio = p1.level >= MAX_LEVEL ? 1.0 : (p1.xp - prevXp) / Math.max(1, nextXp - prevXp);
      xpFillClip.style.width = `${(Math.max(0, Math.min(1, ratio)) * 94).toFixed(1)}%`;
      if (xpFillImg.dataset.mode !== 'xp') {
        xpFillImg.dataset.mode = 'xp';
        xpFillImg.src = 'assets/ui/bar_xp_fill.png';
      }
    }

    // Phase Icon & Countdown Timer:
    // Phase 1 (0..30s): counts down 0:30 -> 0:00 to the Rune Fence Shatter!
    // Phase 2 (30..90s): counts down 1:00 -> 0:00 for Knockout Clash!
    let remSec;
    let urgent;
    if (!state.shattered) {
      remSec = Math.max(0, Math.ceil(HUNT_SECONDS - state.elapsed));
      urgent = remSec <= 5;
      if (phaseIconImg.dataset.phase !== 'cage') {
        phaseIconImg.dataset.phase = 'cage';
        phaseIconImg.src = 'assets/ui/phase_cage.png';
        timerPanelImg.src = 'assets/ui/panel_timer.png';
      }
    } else {
      remSec = Math.max(0, Math.ceil(MATCH_SECONDS - state.elapsed));
      urgent = remSec <= 10;
      if (phaseIconImg.dataset.phase !== 'clash') {
        phaseIconImg.dataset.phase = 'clash';
        phaseIconImg.src = 'assets/ui/phase_clash.png';
        timerPanelImg.src = 'assets/ui/panel_timer_clash.png';
      }
    }
    const mm = Math.floor(remSec / 60);
    const ss = String(remSec % 60).padStart(2, '0');
    renderDigitSprites(hudTimerDigits, `${mm}:${ss}`, urgent ? 'r' : (state.shattered ? 'g' : 'w'));

    // 4-Knight Score Chips
    for (let i = 0; i < 4; i++) {
      const kn = state.knights[i];
      if (kn) {
        renderDigitSprites(chipKoEls[i], String(kn.kos), i === 0 ? 'g' : 'w');
      }
    }

    // Action Button Cooldown Veils
    const atkRatio = Math.min(1, p1.atkCd / 0.42);
    cdAttack.style.transform = `scaleY(${atkRatio.toFixed(3)})`;
    const dashRatio = Math.min(1, p1.dashCd / 1.3);
    cdDash.style.transform = `scaleY(${dashRatio.toFixed(3)})`;

    // Projected 1P "YOU" Floating Marker above Blue Cape Knight
    if (p1.respawnState === 'falling') {
      youMarker.classList.add('hidden');
    } else {
      const headH = (p1.respawnState === 'parachute' ? 2.85 : 1.92) * getKnightScale(p1);
      const pt = projectToScreen(p1.x, p1.y + headH + Math.sin(state.time * 5.5) * 0.1, p1.z);
      if (pt.visible) {
        youMarker.classList.remove('hidden');
        youMarker.style.left = `${pt.x.toFixed(1)}px`;
        youMarker.style.top = `${pt.y.toFixed(1)}px`;
      }
    }

    // Projected Floating World Popups (+1 KO!, LV UP!, AWAKEN!, BARRIER)
    for (const pop of state.popups) {
      const pt = projectToScreen(pop.x, pop.y, pop.z);
      pop.el.style.left = `${pt.x.toFixed(1)}px`;
      pop.el.style.top = `${pt.y.toFixed(1)}px`;
      pop.el.style.opacity = String(Math.max(0, 1.0 - (pop.age / pop.dur) ** 1.6));
    }
  }

  function startMatch() {
    unlockAudio();
    playSfx('btn', 0.75);
    releaseAllInputs();

    state.screen = 'playing';
    state.paused = false;

    screenTitle.classList.add('hidden');
    screenPause.classList.add('hidden');
    screenResult.classList.add('hidden');

    hudTop.classList.remove('hidden');
    controlsLayer.classList.remove('hidden');
    stickSurface.classList.remove('hidden');
    worldUiLayer.classList.remove('hidden');

    resetMatchState(false);
    switchBgm('hunt');
    syncGameplayHUD();
  }

  function pauseGame() {
    if (state.screen !== 'playing' || state.paused) return;
    releaseAllInputs();
    state.paused = true;
    pauseBgm();
    screenPause.classList.remove('hidden');
  }

  function resumeGame() {
    if (state.screen !== 'playing' || !state.paused) return;
    unlockAudio();
    playSfx('btn', 0.7);
    state.paused = false;
    screenPause.classList.add('hidden');
    resumeBgm();
  }

  function returnToTitle() {
    unlockAudio();
    playSfx('btn', 0.7);
    releaseAllInputs();
    switchBgm(null);

    state.screen = 'title';
    state.paused = false;
    hideBanner();

    hudTop.classList.add('hidden');
    controlsLayer.classList.add('hidden');
    stickSurface.classList.add('hidden');
    worldUiLayer.classList.add('hidden');
    screenPause.classList.add('hidden');
    screenResult.classList.add('hidden');
    screenTitle.classList.remove('hidden');

    resetMatchState(true);
  }

  function finishMatch() {
    releaseAllInputs();
    state.screen = 'result';
    state.paused = false;
    hideBanner();
    switchBgm(null);

    hudTop.classList.add('hidden');
    controlsLayer.classList.add('hidden');
    stickSurface.classList.add('hidden');
    worldUiLayer.classList.add('hidden');

    // Rank knights by Ring-Out KOs -> Level -> Monster Kills -> Fewer Falls
    const ranked = [...state.knights].sort((a, b) => {
      if (b.kos !== a.kos) return b.kos - a.kos;
      if (b.level !== a.level) return b.level - a.level;
      if (b.mobKills !== a.mobKills) return b.mobKills - a.mobKills;
      return a.falls - b.falls;
    });

    const playerWon = ranked[0] && ranked[0].isPlayer;
    resultBannerImg.src = playerWon ? 'assets/ui/banner_victory.png' : 'assets/ui/banner_finish.png';
    playSfx(playerWon ? 'win' : 'end', 0.85);

    resultRows.textContent = '';
    ranked.forEach((kn, idx) => {
      const row = document.createElement('div');
      row.className = 'res-row';

      const bg = document.createElement('img');
      bg.className = 'px panel-bg';
      bg.src = kn.isPlayer ? 'assets/ui/panel_row_you.png' : 'assets/ui/panel_row.png';
      bg.alt = '';
      row.appendChild(bg);

      const inner = document.createElement('div');
      inner.className = 'res-row-inner';

      const left = document.createElement('div');
      left.className = 'res-left';

      const rankImg = document.createElement('img');
      rankImg.className = 'px res-rank-img';
      rankImg.src = `assets/ui/rank_${idx + 1}.png`;
      rankImg.alt = '';
      left.appendChild(rankImg);

      const portImg = document.createElement('img');
      portImg.className = 'px res-port-img';
      portImg.src = kn.cfg.portrait;
      portImg.alt = '';
      left.appendChild(portImg);

      if (kn.isPlayer) {
        const youTag = document.createElement('img');
        youTag.className = 'px res-you-tag';
        youTag.src = 'assets/ui/badge_you.png';
        youTag.alt = '';
        left.appendChild(youTag);
      }

      const right = document.createElement('div');
      right.className = 'res-right';

      const lvLbl = document.createElement('img');
      lvLbl.className = 'px lbl-img';
      lvLbl.src = 'assets/ui/lbl_lv.png';
      lvLbl.alt = '';
      right.appendChild(lvLbl);

      const lvStrip = document.createElement('div');
      lvStrip.className = 'digit-strip';
      renderDigitSprites(lvStrip, String(kn.level), 'g');
      right.appendChild(lvStrip);

      const koLbl = document.createElement('img');
      koLbl.className = 'px lbl-img lbl-ko-gap';
      koLbl.src = 'assets/ui/lbl_ko.png';
      koLbl.alt = '';
      right.appendChild(koLbl);

      const koStrip = document.createElement('div');
      koStrip.className = 'digit-strip';
      renderDigitSprites(koStrip, String(kn.kos), idx === 0 ? 'g' : 'w');
      right.appendChild(koStrip);

      inner.appendChild(left);
      inner.appendChild(right);
      row.appendChild(inner);
      resultRows.appendChild(row);
    });

    screenResult.classList.remove('hidden');
  }

  // Wire UI Image Buttons
  document.getElementById('btn-play').addEventListener('click', startMatch);
  document.getElementById('btn-pause').addEventListener('click', () => {
    unlockAudio();
    playSfx('btn', 0.65);
    pauseGame();
  });
  document.getElementById('btn-sound').addEventListener('click', toggleMute);
  document.getElementById('btn-title-sound').addEventListener('click', toggleMute);
  document.getElementById('btn-resume').addEventListener('click', resumeGame);
  document.getElementById('btn-pause-retry').addEventListener('click', startMatch);
  document.getElementById('btn-pause-title').addEventListener('click', returnToTitle);
  document.getElementById('btn-retry').addEventListener('click', startMatch);
  document.getElementById('btn-title').addEventListener('click', returnToTitle);

  window.addEventListener('resize', syncViewportSize);
  syncViewportSize();
  resetMatchState(true);

  // Expose read-only inspection & testing hook for automated headless browser verification
  window.__RUNE_SHATTER__ = {
    getState: () => ({
      screen: state.screen,
      paused: state.paused,
      elapsed: state.elapsed,
      shattered: state.shattered,
      stickActive: state.input.stick.active,
      player: state.knights[0] ? {
        x: state.knights[0].x,
        y: state.knights[0].y,
        z: state.knights[0].z,
        walkVx: state.knights[0].walkVx,
        walkVz: state.knights[0].walkVz,
        level: state.knights[0].level,
        kos: state.knights[0].kos,
        respawnState: state.knights[0].respawnState,
        invulnTimer: state.knights[0].invulnTimer,
        overdriveTimer: state.knights[0].overdriveTimer,
      } : null,
      monsterCount: state.monsters.length,
    }),
    fastForwardTo: (sec) => {
      state.introCd = 0;
      state.elapsed = sec;
      if (sec >= HUNT_SECONDS && !state.shattered) {
        triggerRuneShatter();
      }
    },
    grantPlayerXp: (amt) => {
      if (state.knights[0]) grantXp(state.knights[0], amt);
    },
    forcePlayerRingOut: () => {
      if (state.knights[0]) handleKnightRingOut(state.knights[0]);
    },
  };

  // Main Animation Loop
  let prevNow = performance.now();
  function frame(now) {
    const dt = (now - prevNow) / 1000;
    prevNow = now;
    updateStep(dt);
    render3D();
    syncGameplayHUD();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
