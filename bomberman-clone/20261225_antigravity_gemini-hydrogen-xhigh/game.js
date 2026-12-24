// BOMBER SPARK - 5-Stage Mobile-Responsive Bomberman Game Engine
(function () {
  'use strict';

  const COLS = 13;
  const ROWS = 11;
  const TILE = 48;

  const T_EMPTY = 0;
  const T_HARD = 1;
  const T_SOFT = 2;

  const DIRS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
  };
  const DIR_LIST = [DIRS.up, DIRS.right, DIRS.down, DIRS.left];

  const STAGES = [
    {
      num: 1,
      name: '草原の遺跡',
      sub: 'STAGE 1',
      softRatio: 0.40,
      enemies: ['slime', 'slime', 'slime', 'dasher'],
      guaranteed: ['bomb', 'fire', 'speed', 'fire'],
      theme: {
        floorA: '#233b35',
        floorB: '#1e332e',
        hardTop: '#317660',
        hardSide: '#1b4739',
        hardTrim: '#57b897',
        softTop: '#c4834c',
        softSide: '#865127',
        softLine: '#5c3314',
        glow: '#46e2a5',
      },
    },
    {
      num: 2,
      name: '工場ドック',
      sub: 'STAGE 2',
      softRatio: 0.43,
      enemies: ['slime', 'dasher', 'chaser', 'chaser', 'armor'],
      guaranteed: ['kick', 'bomb', 'fire', 'speed'],
      theme: {
        floorA: '#282d3a',
        floorB: '#222733',
        hardTop: '#56647d',
        hardSide: '#323c4e',
        hardTrim: '#8ca1c4',
        softTop: '#d3933b',
        softSide: '#8f5d1a',
        softLine: '#59360c',
        glow: '#ffb845',
      },
    },
    {
      num: 3,
      name: '氷結の回廊',
      sub: 'STAGE 3',
      softRatio: 0.45,
      enemies: ['chaser', 'chaser', 'phantom', 'phantom', 'dasher', 'armor'],
      guaranteed: ['remote', 'fire', 'bomb', 'heart'],
      theme: {
        floorA: '#1d2f45',
        floorB: '#18283b',
        hardTop: '#3d72a8',
        hardSide: '#22476f',
        hardTrim: '#7ec4ff',
        softTop: '#7ebee0',
        softSide: '#4a85a8',
        softLine: '#32607d',
        glow: '#45d9ff',
      },
    },
    {
      num: 4,
      name: '溶岩の砦',
      sub: 'STAGE 4',
      softRatio: 0.46,
      enemies: ['armor', 'armor', 'phantom', 'phantom', 'chaser', 'pyromage', 'dasher'],
      guaranteed: ['bomb', 'fire', 'speed', 'heart'],
      theme: {
        floorA: '#2c1c23',
        floorB: '#24161c',
        hardTop: '#5a394b',
        hardSide: '#341e2b',
        hardTrim: '#df6b59',
        softTop: '#b84c3c',
        softSide: '#782b20',
        softLine: '#4a1811',
        glow: '#ff6d45',
      },
    },
    {
      num: 5,
      name: '魔王の玉座 (BOSS)',
      sub: 'FINAL STAGE',
      isBoss: true,
      softRatio: 0,
      enemies: [],
      guaranteed: ['fire', 'bomb', 'speed', 'kick'],
      theme: {
        floorA: '#1c1833',
        floorB: '#161329',
        hardTop: '#4e3985',
        hardSide: '#2d1f54',
        hardTrim: '#b07cff',
        softTop: '#cc5b42',
        softSide: '#85301f',
        softLine: '#4f1b11',
        glow: '#ff4274',
      },
    },
  ];

  const ITEM_META = {
    bomb: { label: 'BOMB +1', color: '#38e2ff', icon: '💣', img: './assets/icon-bomb.webp' },
    fire: { label: 'FIRE +1', color: '#ff7838', icon: '🔥', img: './assets/icon-fire.webp' },
    speed: { label: 'SPEED +1', color: '#42f59b', icon: '⚡', img: './assets/icon-speed.webp' },
    kick: { label: 'BOMB KICK!', color: '#c77dff', icon: '🥾', img: './assets/icon-kick.webp' },
    remote: { label: 'REMOTE!', color: '#4de1ff', icon: '📡', img: './assets/icon-remote.webp' },
    heart: { label: 'LIFE +1', color: '#ff5286', icon: '❤️', img: './assets/icon-heart.webp' },
  };

  const itemSprites = {};
  for (const [k, meta] of Object.entries(ITEM_META)) {
    const img = new Image();
    img.src = meta.img;
    itemSprites[k] = img;
  }

  // DOM References
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const stageWrap = document.getElementById('stage-wrap');
  const hudStage = document.getElementById('hud-stage');
  const hudHearts = document.getElementById('hud-hearts');
  const hudScore = document.getElementById('hud-score');
  const hudTarget = document.getElementById('hud-target');
  const statBombs = document.getElementById('stat-bombs');
  const statFire = document.getElementById('stat-fire');
  const statSpeed = document.getElementById('stat-speed');
  const chipKick = document.getElementById('chip-kick');
  const chipRemote = document.getElementById('chip-remote');

  const boardTopbar = document.getElementById('board-topbar');
  const stageSubbar = document.getElementById('stage-subbar');
  const subbarName = document.getElementById('subbar-name');
  const subbarTimer = document.getElementById('subbar-timer');
  const bossHud = document.getElementById('boss-hud');
  const bossPhase = document.getElementById('boss-phase');
  const bossBarFill = document.getElementById('boss-bar-fill');

  const stageBanner = document.getElementById('stage-banner');
  const bannerSub = document.getElementById('banner-sub');
  const bannerTitle = document.getElementById('banner-title');
  const toastEl = document.getElementById('toast');

  const overlayTitle = document.getElementById('overlay-title');
  const overlayPause = document.getElementById('overlay-pause');
  const overlayClear = document.getElementById('overlay-clear');
  const overlayGameOver = document.getElementById('overlay-gameover');
  const overlayVictory = document.getElementById('overlay-victory');

  const bestScoreLine = document.getElementById('best-score-line');
  const bestScoreVal = document.getElementById('best-score-val');

  const btnStart = document.getElementById('btn-start');
  const btnResume = document.getElementById('btn-resume');
  const btnRestartStagePause = document.getElementById('btn-restart-stage-pause');
  const btnQuit = document.getElementById('btn-quit');
  const btnNextStage = document.getElementById('btn-next-stage');
  const btnRetryStage = document.getElementById('btn-retry-stage');
  const btnNewRun = document.getElementById('btn-new-run');
  const btnPlayAgain = document.getElementById('btn-play-again');

  const btnSound = document.getElementById('btn-sound');
  const btnPause = document.getElementById('btn-pause');
  const btnTouchToggle = document.getElementById('btn-touch-toggle');
  const btnBomb = document.getElementById('btn-bomb');
  const btnRemote = document.getElementById('btn-remote');
  const dpadEl = document.getElementById('dpad');
  const dpadThumb = document.getElementById('dpad-thumb');
  const dpadArms = Array.from(document.querySelectorAll('.dpad-arm'));

  // Game State
  const state = {
    mode: 'title', // title | playing | paused | stage_clear | game_over | victory | boss_dying
    stageIdx: 0,
    score: 0,
    bestScore: 0,
    stageStartScore: 0,
    totalTime: 0,
    stageTime: 0,
    bannerTimer: 0,
    toastTimer: 0,
    shakeTime: 0,
    shakeMag: 0,
    bossDeathTimer: 0,
    supplyTimer: 0,
    grid: [],
    portal: null, // { c, r, revealed, open }
    items: [],
    bombs: [],
    flames: [],
    enemies: [],
    boss: null,
    telegraphs: [], // { type, c, r, x, y, dirX, dirY, timer, maxTimer, onDone }
    particles: [],
    popups: [],
    player: null,
    stageSnapshot: null,
  };

  // Input State
  const input = {
    keyOrder: [],
    touchDir: null,
    padPointerId: null,
  };

  try {
    state.bestScore = Number(localStorage.getItem('bomber_spark_best') || 0) || 0;
  } catch (_) {
    state.bestScore = 0;
  }

  function saveBestScore() {
    if (state.score > state.bestScore) {
      state.bestScore = state.score;
      try {
        localStorage.setItem('bomber_spark_best', String(state.bestScore));
      } catch (_) {}
    }
    refreshBestScoreUI();
  }

  function refreshBestScoreUI() {
    if (state.bestScore > 0) {
      bestScoreLine.classList.remove('hidden');
      bestScoreVal.textContent = state.bestScore.toLocaleString();
    } else {
      bestScoreLine.classList.add('hidden');
    }
  }

  // Responsive Canvas Sizing
  function resizeCanvas() {
    const rect = stageWrap.getBoundingClientRect();
    const topbarH = boardTopbar ? boardTopbar.offsetHeight + 8 : 0;
    const availW = Math.max(180, rect.width);
    const availH = Math.max(140, rect.height - topbarH);
    const aspect = COLS / ROWS;

    let cssW = availW;
    let cssH = cssW / aspect;
    if (cssH > availH) {
      cssH = availH;
      cssW = cssH * aspect;
    }

    cssW = Math.floor(cssW);
    cssH = Math.floor(cssH);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    if (boardTopbar) {
      boardTopbar.style.width = `${cssW}px`;
    }
    canvas.width = Math.round(COLS * TILE * dpr);
    canvas.height = Math.round(ROWS * TILE * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const ro = new ResizeObserver(resizeCanvas);
  ro.observe(stageWrap);
  window.addEventListener('resize', resizeCanvas);

  // Player Creation & Loadout Snapshots
  function createFreshPlayer() {
    return {
      x: 1.5,
      y: 1.5,
      hp: 3,
      maxHp: 3,
      maxBombs: 1,
      fire: 2,
      speedLevel: 1,
      hasKick: false,
      hasRemote: false,
      facing: 'down',
      walkPhase: 0,
      invuln: 0,
      hitFlash: 0,
      moving: false,
    };
  }

  function cloneLoadout(p) {
    return {
      hp: Math.max(2, p.hp),
      maxHp: p.maxHp,
      maxBombs: p.maxBombs,
      fire: p.fire,
      speedLevel: p.speedLevel,
      hasKick: p.hasKick,
      hasRemote: p.hasRemote,
    };
  }

  function applyLoadout(p, snap) {
    p.hp = snap.hp;
    p.maxHp = snap.maxHp;
    p.maxBombs = snap.maxBombs;
    p.fire = snap.fire;
    p.speedLevel = snap.speedLevel;
    p.hasKick = snap.hasKick;
    p.hasRemote = snap.hasRemote;
  }

  function getPlayerSpeed(p) {
    return 4.6 + (p.speedLevel - 1) * 0.6;
  }

  // Utilities
  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function showToast(msg, duration = 2.0) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    state.toastTimer = duration;
  }

  function triggerShake(mag = 5, time = 0.22) {
    state.shakeMag = Math.max(state.shakeMag, mag);
    state.shakeTime = Math.max(state.shakeTime, time);
  }

  function hideAllOverlays() {
    overlayTitle.classList.add('hidden');
    overlayPause.classList.add('hidden');
    overlayClear.classList.add('hidden');
    overlayGameOver.classList.add('hidden');
    overlayVictory.classList.add('hidden');
  }

  // Stage Generation
  function loadStage(idx, useSnapshot = false) {
    state.stageIdx = idx;
    const cfg = STAGES[idx];

    if (!state.player) {
      state.player = createFreshPlayer();
    }
    if (useSnapshot && state.stageSnapshot) {
      applyLoadout(state.player, state.stageSnapshot);
      state.score = state.stageStartScore;
    } else {
      state.stageSnapshot = cloneLoadout(state.player);
      state.stageStartScore = state.score;
    }

    state.player.x = 1.5;
    state.player.y = 1.5;
    state.player.facing = 'down';
    state.player.invuln = 1.2;
    state.player.hitFlash = 0;

    state.stageTime = 0;
    state.supplyTimer = 8;
    state.items = [];
    state.bombs = [];
    state.flames = [];
    state.enemies = [];
    state.boss = null;
    state.telegraphs = [];
    state.particles = [];
    state.popups = [];
    state.portal = null;

    // Build grid
    const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(T_EMPTY));
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (r === 0 || r === ROWS - 1 || c === 0 || c === COLS - 1) {
          grid[r][c] = T_HARD;
        } else if (!cfg.isBoss && c % 2 === 0 && r % 2 === 0) {
          grid[r][c] = T_HARD;
        }
      }
    }

    if (cfg.isBoss) {
      const bossPillars = [
        [2, 2], [10, 2], [2, 8], [10, 8],
        [4, 4], [8, 4], [4, 6], [8, 6],
      ];
      for (const [c, r] of bossPillars) {
        grid[r][c] = T_HARD;
      }

      // Outer tactical supply crates
      const supplySpots = [
        [3, 1], [9, 1], [1, 4], [11, 4],
        [1, 6], [11, 6], [3, 9], [9, 9],
      ];
      const crateDrops = shuffle([...cfg.guaranteed, 'heart', 'fire', 'bomb', 'speed']);
      supplySpots.forEach(([c, r], i) => {
        grid[r][c] = T_SOFT;
        state.items.push({
          c,
          r,
          type: crateDrops[i % crateDrops.length],
          revealed: false,
          grace: 0,
        });
      });

      state.boss = {
        x: 6.5,
        y: 5.5,
        radius: 0.76,
        hp: 8,
        maxHp: 8,
        phase: 1,
        state: 'prowl', // prowl | charge_warn | charging | dizzy | summon
        timer: 1.6,
        moveAngle: Math.PI * 0.75,
        invuln: 0,
        hitFlash: 0,
        chargeVx: 0,
        chargeVy: 0,
        bob: 0,
      };
    } else {
      // Safe tiles around player start (1,1)
      const isStartSafe = (c, r) =>
        (c === 1 && r === 1) || (c === 2 && r === 1) || (c === 1 && r === 2);

      const candidates = [];
      for (let r = 1; r < ROWS - 1; r++) {
        for (let c = 1; c < COLS - 1; c++) {
          if (grid[r][c] === T_EMPTY && !isStartSafe(c, r)) {
            candidates.push({ c, r });
          }
        }
      }
      shuffle(candidates);

      const softCount = Math.floor(candidates.length * cfg.softRatio);
      const softCells = candidates.slice(0, softCount);
      for (const cell of softCells) {
        grid[cell.r][cell.c] = T_SOFT;
      }

      // Place Exit Portal under a mid-to-far soft block
      const farSoft = softCells
        .filter((cell) => cell.c + cell.r >= 7)
        .sort((a, b) => (b.c + b.r) - (a.c + a.r));
      const portalPool = farSoft.length ? farSoft.slice(0, Math.max(1, Math.floor(farSoft.length * 0.6))) : softCells;
      const pCell = portalPool[randInt(0, portalPool.length - 1)];
      state.portal = {
        c: pCell.c,
        r: pCell.r,
        revealed: false,
        open: false,
      };

      // Place Guaranteed + Bonus Powerups under other soft blocks
      const dropCells = shuffle(softCells.filter((cell) => cell.c !== pCell.c || cell.r !== pCell.r));
      const drops = [...cfg.guaranteed];
      const extraPool = ['bomb', 'fire', 'speed'];
      while (drops.length < Math.min(dropCells.length, cfg.guaranteed.length + 2)) {
        drops.push(extraPool[randInt(0, extraPool.length - 1)]);
      }
      drops.forEach((type, i) => {
        if (dropCells[i]) {
          state.items.push({
            c: dropCells[i].c,
            r: dropCells[i].r,
            type,
            revealed: false,
            grace: 0,
          });
        }
      });

      // Spawn enemies in open tiles away from player
      const openCells = shuffle(
        candidates.slice(softCount).filter((cell) => Math.abs(cell.c - 1) + Math.abs(cell.r - 1) >= 5)
      );
      const fallbackOpen = shuffle(
        candidates.slice(softCount).filter((cell) => Math.abs(cell.c - 1) + Math.abs(cell.r - 1) >= 3)
      );
      const spawnList = openCells.length >= cfg.enemies.length ? openCells : fallbackOpen;

      cfg.enemies.forEach((kind, i) => {
        const cell = spawnList[i % spawnList.length];
        if (!cell) return;
        state.enemies.push(createEnemy(kind, cell.c + 0.5, cell.r + 0.5));
      });
    }

    state.grid = grid;
    state.mode = 'playing';
    hideAllOverlays();

    bannerSub.textContent = cfg.sub;
    bannerTitle.textContent = cfg.name;
    stageBanner.classList.remove('hidden');
    state.bannerTimer = 1.45;

    bossHud.classList.toggle('hidden', !cfg.isBoss);
    stageSubbar.classList.toggle('hidden', !!cfg.isBoss);
    subbarName.textContent = `${cfg.sub} — ${cfg.name}`;
    subbarTimer.textContent = `⏱ ${formatTime(state.stageTime)}`;
    updateHud();
    resizeCanvas();
    window.SoundEngine.startBgm(!!cfg.isBoss);
  }

  function createEnemy(kind, x, y) {
    const presets = {
      slime: { hp: 1, speed: 2.1, score: 100, color: '#58f28d', eye: '#103b22', passSoft: false },
      dasher: { hp: 1, speed: 2.5, score: 150, color: '#ff963b', eye: '#4a1b04', passSoft: false },
      chaser: { hp: 1, speed: 2.75, score: 200, color: '#ff4264', eye: '#29060e', passSoft: false },
      armor: { hp: 2, speed: 2.25, score: 300, color: '#94a7c4', eye: '#0f1622', passSoft: false },
      phantom: { hp: 1, speed: 2.15, score: 250, color: '#b47cff', eye: '#ffffff', passSoft: true },
      pyromage: { hp: 2, speed: 2.35, score: 380, color: '#ff52b8', eye: '#ffe36e', passSoft: false },
      imp: { hp: 1, speed: 3.1, score: 120, color: '#ff6f42', eye: '#fff', passSoft: false },
    };
    const p = presets[kind] || presets.slime;
    const d = DIR_LIST[randInt(0, 3)];
    return {
      kind,
      x,
      y,
      dx: d.x,
      dy: d.y,
      hp: p.hp,
      maxHp: p.hp,
      speed: p.speed,
      score: p.score,
      color: p.color,
      eye: p.eye,
      passSoft: p.passSoft,
      invuln: 0,
      bombCd: randInt(2, 4),
      dashing: false,
      anim: Math.random() * 6,
    };
  }

  // HUD Updates
  function updateHud() {
    const cfg = STAGES[state.stageIdx];
    hudStage.textContent = `STAGE ${cfg.num}/5`;

    const p = state.player;
    let heartsHtml = '';
    for (let i = 0; i < p.maxHp; i++) {
      heartsHtml += `<img class="hud-heart-icon ${i < p.hp ? '' : 'heart-off'}" src="./assets/icon-heart.webp" alt="">`;
    }
    hudHearts.innerHTML = heartsHtml;

    hudScore.textContent = String(state.score).padStart(6, '0');

    if (cfg.isBoss && state.boss) {
      hudTarget.innerHTML = `<img class="ui-icon" src="./assets/boss-portrait.webp" alt=""><span>BOSS ${state.boss.hp}/${state.boss.maxHp}</span>`;
      hudTarget.classList.remove('is-portal');
      bossBarFill.style.width = `${Math.max(0, (state.boss.hp / state.boss.maxHp) * 100)}%`;
      bossPhase.textContent = state.boss.phase === 2 ? '⚡ PHASE 2 (ENRAGED)' : 'PHASE 1';
    } else if (state.enemies.length === 0) {
      hudTarget.innerHTML = `<img class="ui-icon" src="./assets/icon-trophy.webp" alt=""><span>出口へ!</span>`;
      hudTarget.classList.add('is-portal');
    } else {
      hudTarget.innerHTML = `<img class="ui-icon" src="./assets/icon-enemy.webp" alt=""><span>残り ${state.enemies.length}</span>`;
      hudTarget.classList.remove('is-portal');
    }

    statBombs.textContent = p.maxBombs;
    statFire.textContent = p.fire;
    statSpeed.textContent = p.speedLevel;
    chipKick.classList.toggle('is-off', !p.hasKick);
    chipRemote.classList.toggle('is-off', !p.hasRemote);

    const hasActivePlayerBomb = state.bombs.some((b) => b.owner === 'player');
    btnRemote.classList.toggle('hidden', !p.hasRemote);
    btnRemote.style.opacity = hasActivePlayerBomb ? '1' : '0.55';
  }

  // Tile & Collision Helpers
  function inBounds(c, r) {
    return c >= 0 && c < COLS && r >= 0 && r < ROWS;
  }

  function getBombAt(c, r) {
    return state.bombs.find((b) => !b.sliding && b.c === c && b.r === r) || null;
  }

  function isTileBlockedForPlayer(c, r) {
    if (!inBounds(c, r)) return true;
    if (state.grid[r][c] !== T_EMPTY) return true;
    const b = getBombAt(c, r);
    if (b && !b.ownerInside) return true;
    return false;
  }

  function isTileWalkableForEnemy(c, r, enemy) {
    if (!inBounds(c, r)) return false;
    const cell = state.grid[r][c];
    if (cell === T_HARD) return false;
    if (cell === T_SOFT && !enemy.passSoft) return false;
    if (getBombAt(c, r)) return false;
    return true;
  }

  function hasFlameAt(c, r) {
    return state.flames.some((f) => f.c === c && f.r === r && f.lethal > 0);
  }

  function isTileDangerousSoon(c, r) {
    for (const b of state.bombs) {
      if (b.timer > 0.75) continue;
      if (b.c === c && b.r === r) return true;
      for (const dir of DIR_LIST) {
        for (let i = 1; i <= b.range; i++) {
          const tc = b.c + dir.x * i;
          const tr = b.r + dir.y * i;
          if (!inBounds(tc, tr) || state.grid[tr][tc] === T_HARD) break;
          if (tc === c && tr === r) return true;
          if (state.grid[tr][tc] === T_SOFT) break;
        }
      }
    }
    return hasFlameAt(c, r);
  }

  // Player Actions
  function placeBomb() {
    if (state.mode !== 'playing') return;
    const p = state.player;
    const activeCount = state.bombs.filter((b) => b.owner === 'player').length;
    if (activeCount >= p.maxBombs) return;

    const c = Math.floor(p.x);
    const r = Math.floor(p.y);
    if (!inBounds(c, r) || state.grid[r][c] !== T_EMPTY) return;
    if (state.bombs.some((b) => b.c === c && b.r === r)) return;

    state.bombs.push({
      owner: 'player',
      c,
      r,
      x: c + 0.5,
      y: r + 0.5,
      range: p.fire,
      timer: p.hasRemote ? 4.0 : 1.85,
      maxTimer: p.hasRemote ? 4.0 : 1.85,
      ownerInside: true,
      sliding: false,
      vx: 0,
      vy: 0,
      isRemote: p.hasRemote,
      pulse: 0,
    });
    window.SoundEngine.placeBomb();
    updateHud();
  }

  function detonateAllPlayerBombs() {
    if (state.mode !== 'playing' || !state.player.hasRemote) return;
    const playerBombs = state.bombs.filter((b) => b.owner === 'player');
    if (playerBombs.length === 0) return;
    for (const b of playerBombs) {
      b.timer = Math.min(b.timer, 0.01);
    }
  }

  function tryKickBomb(bomb, dx, dy) {
    if (!state.player.hasKick || !bomb || bomb.owner !== 'player' || bomb.sliding) return false;
    const nc = bomb.c + dx;
    const nr = bomb.r + dy;
    if (!inBounds(nc, nr) || state.grid[nr][nc] !== T_EMPTY) return false;
    if (getBombAt(nc, nr)) return false;
    if (state.enemies.some((e) => Math.floor(e.x) === nc && Math.floor(e.y) === nr)) return false;
    if (state.boss && Math.hypot(nc + 0.5 - state.boss.x, nr + 0.5 - state.boss.y) < state.boss.radius + 0.45) {
      return false;
    }

    bomb.sliding = true;
    bomb.vx = dx * 9.5;
    bomb.vy = dy * 9.5;
    bomb.ownerInside = false;
    window.SoundEngine.kick();
    return true;
  }

  function explodeBomb(bomb) {
    const idx = state.bombs.indexOf(bomb);
    if (idx !== -1) state.bombs.splice(idx, 1);

    const bc = Math.floor(bomb.x);
    const br = Math.floor(bomb.y);
    const range = bomb.range;
    const isBig = range >= 4 || bomb.owner === 'boss';

    window.SoundEngine.explode(isBig);
    triggerShake(isBig ? 6 : 3.5, isBig ? 0.25 : 0.16);

    spawnFlame(bc, br, 'center', 0, 0, bomb.owner);

    for (const dir of DIR_LIST) {
      for (let i = 1; i <= range; i++) {
        const tc = bc + dir.x * i;
        const tr = br + dir.y * i;
        if (!inBounds(tc, tr)) break;
        const cell = state.grid[tr][tc];
        if (cell === T_HARD) break;

        if (cell === T_SOFT) {
          state.grid[tr][tc] = T_EMPTY;
          spawnSoftDebris(tc, tr);
          revealUnderTile(tc, tr);
          spawnFlame(tc, tr, i === range ? 'end' : 'mid', dir.x, dir.y, bomb.owner);
          break;
        }

        // Chain detonation
        const other = state.bombs.find((b) => Math.floor(b.x) === tc && Math.floor(b.y) === tr);
        if (other && !other.chained) {
          other.chained = true;
          other.timer = Math.min(other.timer, 0.055);
        }

        // Burn already-exposed floor items (excluding freshly uncovered ones)
        for (let k = state.items.length - 1; k >= 0; k--) {
          const it = state.items[k];
          if (it.revealed && it.grace <= 0 && it.c === tc && it.r === tr) {
            spawnBurst(tc + 0.5, tr + 0.5, '#ffaa44', 6);
            state.items.splice(k, 1);
          }
        }

        spawnFlame(tc, tr, i === range ? 'end' : 'mid', dir.x, dir.y, bomb.owner);
      }
    }

    updateHud();
  }

  function spawnFlame(c, r, part, dx, dy, owner) {
    state.flames.push({
      c,
      r,
      part,
      dx,
      dy,
      owner,
      timer: 0.42,
      maxTimer: 0.42,
      lethal: 0.30,
    });
  }

  function revealUnderTile(c, r) {
    if (state.portal && state.portal.c === c && state.portal.r === r) {
      state.portal.revealed = true;
      if (state.enemies.length === 0) {
        state.portal.open = true;
        window.SoundEngine.portalOpen();
        showToast('🌀 出口が開いた！ポータルへ入れ！', 2.4);
      } else {
        showToast('🌀 出口を発見！敵を全滅させよう', 1.8);
      }
    }
    for (const it of state.items) {
      if (!it.revealed && it.c === c && it.r === r) {
        it.revealed = true;
        it.grace = 0.55;
      }
    }
  }

  // Particles & Popups
  function spawnBurst(x, y, color, count = 10) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.8;
      state.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3 + Math.random() * 4,
        color,
        life: 0.3 + Math.random() * 0.25,
        maxLife: 0.55,
      });
    }
  }

  function spawnSoftDebris(c, r) {
    const theme = STAGES[state.stageIdx].theme;
    spawnBurst(c + 0.5, r + 0.5, theme.softTop, 9);
    spawnBurst(c + 0.5, r + 0.5, theme.softSide, 6);
  }

  function addPopup(x, y, text, color = '#ffe373') {
    state.popups.push({
      x,
      y,
      text,
      color,
      life: 0.9,
      maxLife: 0.9,
    });
  }

  // Damage & Scoring
  function addScore(pts) {
    state.score += pts;
    saveBestScore();
    updateHud();
  }

  function damagePlayer() {
    const p = state.player;
    if (p.invuln > 0 || state.mode !== 'playing') return;

    p.hp -= 1;
    p.invuln = 1.65;
    p.hitFlash = 0.4;
    triggerShake(7, 0.26);
    spawnBurst(p.x, p.y, '#ff4d6d', 14);
    window.SoundEngine.playerHurt();
    updateHud();

    if (p.hp <= 0) {
      triggerGameOver();
    } else {
      showToast(`💥 ダメージ！ 残りライフ ${p.hp}`, 1.4);
    }
  }

  function damageEnemy(enemy, fromBombOwner) {
    if (enemy.invuln > 0) return;
    enemy.hp -= 1;
    enemy.invuln = 0.55;
    if (enemy.hp <= 0) {
      const idx = state.enemies.indexOf(enemy);
      if (idx !== -1) state.enemies.splice(idx, 1);
      addScore(enemy.score);
      addPopup(enemy.x, enemy.y - 0.3, `+${enemy.score}`, '#ffd56b');
      spawnBurst(enemy.x, enemy.y, enemy.color, 14);
      window.SoundEngine.enemyKill();

      // In Boss fight, defeated minions can drop a helpful heart if player is hurt!
      if (STAGES[state.stageIdx].isBoss && state.player.hp < state.player.maxHp && Math.random() < 0.45) {
        const ec = Math.max(1, Math.min(COLS - 2, Math.floor(enemy.x)));
        const er = Math.max(1, Math.min(ROWS - 2, Math.floor(enemy.y)));
        if (state.grid[er][ec] === T_EMPTY) {
          state.items.push({ c: ec, r: er, type: 'heart', revealed: true, grace: 0.6 });
        }
      }

      if (!STAGES[state.stageIdx].isBoss && state.enemies.length === 0) {
        if (state.portal) {
          if (state.portal.revealed) {
            state.portal.open = true;
            window.SoundEngine.portalOpen();
            showToast('🌀 全滅！光るポータルへ入れ！', 2.5);
          } else {
            showToast('✨ 敵を全滅！光るブロックに出口あり！', 2.6);
          }
        }
      }
      updateHud();
    } else {
      window.SoundEngine.enemyHit();
      spawnBurst(enemy.x, enemy.y, '#ffffff', 8);
      addPopup(enemy.x, enemy.y - 0.3, 'ARMOR CRACK!', '#a6d8ff');
    }
    void fromBombOwner;
  }

  function damageBoss() {
    const boss = state.boss;
    if (!boss || boss.invuln > 0 || state.mode !== 'playing') return;

    boss.hp -= 1;
    boss.invuln = 0.65;
    boss.hitFlash = 0.35;
    triggerShake(8, 0.25);
    window.SoundEngine.bossHit();
    spawnBurst(boss.x, boss.y, '#ffaa44', 18);
    addScore(400);
    addPopup(boss.x, boss.y - 0.8, 'HIT! +400', '#ffdf6b');

    if (boss.hp <= 4 && boss.phase === 1) {
      boss.phase = 2;
      boss.state = 'prowl';
      boss.timer = 0.9;
      state.telegraphs = state.telegraphs.filter((t) => t.type !== 'laser');
      showToast('🔥 イグニスが激昂！PHASE 2 突入！', 2.4);
      window.SoundEngine.bossWarn();
    }

    updateHud();

    if (boss.hp <= 0) {
      state.mode = 'boss_dying';
      state.bossDeathTimer = 1.45;
      state.bombs = [];
      state.telegraphs = [];
      state.enemies = [];
      window.SoundEngine.stopBgm();
      window.SoundEngine.explode(true);
      addScore(2500);
      triggerShake(11, 0.7);
    }
  }

  // Stage Transitions
  function triggerStageClear() {
    state.mode = 'stage_clear';
    window.SoundEngine.stopBgm();
    window.SoundEngine.stageClear();

    const cfg = STAGES[state.stageIdx];
    const timeBonus = Math.max(200, Math.round(1200 - state.stageTime * 12));
    const stageScore = timeBonus + (state.player.hp === state.player.maxHp ? 300 : 0);
    addScore(stageScore);

    let healed = 0;
    if (state.player.hp < state.player.maxHp) {
      state.player.hp += 1;
      healed = 1;
    }

    document.getElementById('clear-title').textContent = `STAGE ${cfg.num} 突破！`;
    document.getElementById('clear-time').textContent = formatTime(state.stageTime);
    document.getElementById('clear-score').textContent = `+${stageScore.toLocaleString()}`;
    document.getElementById('clear-heal').textContent = healed > 0 ? 'LIFE +1' : 'MAX';
    overlayClear.classList.remove('hidden');
  }

  function triggerGameOver() {
    state.mode = 'game_over';
    window.SoundEngine.stopBgm();
    window.SoundEngine.gameOver();
    saveBestScore();
    document.getElementById('go-stage').textContent = `STAGE ${STAGES[state.stageIdx].num}`;
    document.getElementById('go-score').textContent = state.score.toLocaleString();
    overlayGameOver.classList.remove('hidden');
  }

  function triggerVictory() {
    state.mode = 'victory';
    window.SoundEngine.stopBgm();
    window.SoundEngine.victory();

    const p = state.player;
    const bonus = p.hp * 500 + Math.max(0, Math.round(2500 - state.totalTime * 6));
    addScore(bonus);

    let rank = 'B';
    if (state.score >= 8500 && p.hp >= 2) rank = 'S';
    else if (state.score >= 5500) rank = 'A';

    document.getElementById('victory-rank').textContent = rank;
    document.getElementById('vic-score').textContent = state.score.toLocaleString();
    document.getElementById('vic-time').textContent = formatTime(state.totalTime);
    document.getElementById('vic-hearts').textContent = `${p.hp} / ${p.maxHp}`;
    overlayVictory.classList.remove('hidden');
  }

  // Movement & AI Updates
  function getDesiredDir() {
    if (input.touchDir) return input.touchDir;
    if (input.keyOrder.length > 0) return input.keyOrder[input.keyOrder.length - 1];
    return null;
  }

  function updatePlayer(dt) {
    const p = state.player;
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);

    const dirName = getDesiredDir();
    p.moving = !!dirName;

    if (dirName) {
      p.facing = dirName;
      const d = DIRS[dirName];
      const step = getPlayerSpeed(p) * dt;
      p.walkPhase += dt * (8 + p.speedLevel * 1.4);

      const curC = Math.floor(p.x);
      const curR = Math.floor(p.y);

      if (d.x !== 0) {
        const laneCenterY = curR + 0.5;
        const aheadC = curC + d.x;
        const aheadBlocked = isTileBlockedForPlayer(aheadC, curR);

        // Kick check when pressing into solid player bomb
        if (aheadBlocked && p.hasKick) {
          const b = getBombAt(aheadC, curR);
          if (b && Math.abs(p.y - laneCenterY) < 0.44 && Math.abs((aheadC + 0.5) - p.x) < 1.15) {
            tryKickBomb(b, d.x, 0);
          }
        }

        if (!isTileBlockedForPlayer(aheadC, curR)) {
          p.x += d.x * step;
          const diffY = laneCenterY - p.y;
          p.y += Math.sign(diffY) * Math.min(Math.abs(diffY), step * 1.25);
        } else {
          // Stop cleanly near tile center when blocked
          const stopX = curC + 0.5;
          if ((d.x > 0 && p.x < stopX) || (d.x < 0 && p.x > stopX)) {
            const nextX = p.x + d.x * step;
            p.x = d.x > 0 ? Math.min(nextX, stopX) : Math.max(nextX, stopX);
          } else {
            // Corner assist: slide into adjacent open row if near edge
            const offset = p.y - laneCenterY;
            if (offset < -0.10 && !isTileBlockedForPlayer(aheadC, curR - 1)) {
              p.y -= step * 1.1;
            } else if (offset > 0.10 && !isTileBlockedForPlayer(aheadC, curR + 1)) {
              p.y += step * 1.1;
            }
          }
        }
      } else if (d.y !== 0) {
        const laneCenterX = curC + 0.5;
        const aheadR = curR + d.y;
        const aheadBlocked = isTileBlockedForPlayer(curC, aheadR);

        if (aheadBlocked && p.hasKick) {
          const b = getBombAt(curC, aheadR);
          if (b && Math.abs(p.x - laneCenterX) < 0.44 && Math.abs((aheadR + 0.5) - p.y) < 1.15) {
            tryKickBomb(b, 0, d.y);
          }
        }

        if (!isTileBlockedForPlayer(curC, aheadR)) {
          p.y += d.y * step;
          const diffX = laneCenterX - p.x;
          p.x += Math.sign(diffX) * Math.min(Math.abs(diffX), step * 1.25);
        } else {
          const stopY = curR + 0.5;
          if ((d.y > 0 && p.y < stopY) || (d.y < 0 && p.y > stopY)) {
            const nextY = p.y + d.y * step;
            p.y = d.y > 0 ? Math.min(nextY, stopY) : Math.max(nextY, stopY);
          } else {
            const offset = p.x - laneCenterX;
            if (offset < -0.10 && !isTileBlockedForPlayer(curC - 1, aheadR)) {
              p.x -= step * 1.1;
            } else if (offset > 0.10 && !isTileBlockedForPlayer(curC + 1, aheadR)) {
              p.x += step * 1.1;
            }
          }
        }
      }
    }

    // Check bomb ownerInside release
    for (const b of state.bombs) {
      if (b.ownerInside) {
        if (Math.abs(p.x - (b.c + 0.5)) >= 0.82 || Math.abs(p.y - (b.r + 0.5)) >= 0.82) {
          b.ownerInside = false;
        }
      }
    }

    // Collect items
    const pc = Math.floor(p.x);
    const pr = Math.floor(p.y);
    for (let i = state.items.length - 1; i >= 0; i--) {
      const it = state.items[i];
      if (!it.revealed) continue;
      if (it.c === pc && it.r === pr) {
        applyItem(it.type);
        state.items.splice(i, 1);
      }
    }

    // Portal entry
    if (state.portal && state.portal.open && state.portal.c === pc && state.portal.r === pr) {
      triggerStageClear();
      return;
    }

    // Flame collision
    if (hasFlameAt(pc, pr)) {
      damagePlayer();
    }
  }

  function applyItem(type) {
    const p = state.player;
    const meta = ITEM_META[type];
    window.SoundEngine.pickup();

    if (type === 'bomb') p.maxBombs = Math.min(5, p.maxBombs + 1);
    else if (type === 'fire') p.fire = Math.min(6, p.fire + 1);
    else if (type === 'speed') p.speedLevel = Math.min(4, p.speedLevel + 1);
    else if (type === 'kick') p.hasKick = true;
    else if (type === 'remote') p.hasRemote = true;
    else if (type === 'heart') {
      if (p.hp < p.maxHp) p.hp += 1;
      else addScore(300);
    }

    addScore(150);
    addPopup(p.x, p.y - 0.5, meta.label, meta.color);
    if (type === 'kick' || type === 'remote') {
      showToast(`${meta.icon} ${meta.label} 獲得！`, 2.0);
    }
    updateHud();
  }

  function updateBombs(dt) {
    for (let i = state.bombs.length - 1; i >= 0; i--) {
      const b = state.bombs[i];
      b.pulse += dt * (b.timer < 0.65 ? 18 : 7);

      if (b.sliding) {
        const nextX = b.x + b.vx * dt;
        const nextY = b.y + b.vy * dt;
        const dirX = Math.sign(b.vx);
        const dirY = Math.sign(b.vy);
        const lookC = Math.floor(nextX + dirX * 0.48);
        const lookR = Math.floor(nextY + dirY * 0.48);

        const blockedByTile = !inBounds(lookC, lookR) || state.grid[lookR][lookC] !== T_EMPTY;
        const blockedByBomb = state.bombs.some((o) => o !== b && !o.sliding && o.c === lookC && o.r === lookR);
        const blockedByEnemy = state.enemies.some((e) => Math.floor(e.x) === lookC && Math.floor(e.y) === lookR);
        const blockedByBoss =
          state.boss && Math.hypot(lookC + 0.5 - state.boss.x, lookR + 0.5 - state.boss.y) < state.boss.radius + 0.45;

        if (blockedByTile || blockedByBomb || blockedByEnemy || blockedByBoss) {
          b.sliding = false;
          b.vx = 0;
          b.vy = 0;
          b.c = Math.floor(b.x);
          b.r = Math.floor(b.y);
          b.x = b.c + 0.5;
          b.y = b.r + 0.5;
        } else {
          b.x = nextX;
          b.y = nextY;
          b.c = Math.floor(b.x);
          b.r = Math.floor(b.y);
        }
      }

      b.timer -= dt;
      if (b.timer <= 0) {
        explodeBomb(b);
      }
    }
  }

  function updateFlames(dt) {
    for (let i = state.flames.length - 1; i >= 0; i--) {
      const f = state.flames[i];
      f.timer -= dt;
      f.lethal -= dt;
      if (f.timer <= 0) {
        state.flames.splice(i, 1);
      }
    }
  }

  function updateItems(dt) {
    for (const it of state.items) {
      if (it.grace > 0) it.grace = Math.max(0, it.grace - dt);
    }
  }

  // BFS next step for smart Chaser enemies
  function findBfsStep(startC, startR, targetC, targetR, enemy) {
    if (startC === targetC && startR === targetR) return null;
    const visited = new Set([`${startC},${startR}`]);
    const queue = [];

    for (const d of DIR_LIST) {
      const nc = startC + d.x;
      const nr = startR + d.y;
      if (!isTileWalkableForEnemy(nc, nr, enemy)) continue;
      if (isTileDangerousSoon(nc, nr)) continue;
      const key = `${nc},${nr}`;
      visited.add(key);
      queue.push({ c: nc, r: nr, firstDir: d });
    }

    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur.c === targetC && cur.r === targetR) {
        return cur.firstDir;
      }
      for (const d of DIR_LIST) {
        const nc = cur.c + d.x;
        const nr = cur.r + d.y;
        const key = `${nc},${nr}`;
        if (visited.has(key)) continue;
        if (!isTileWalkableForEnemy(nc, nr, enemy)) continue;
        visited.add(key);
        queue.push({ c: nc, r: nr, firstDir: cur.firstDir });
      }
    }
    return null;
  }

  function hasClearLineOfSight(c1, r1, c2, r2) {
    if (c1 !== c2 && r1 !== r2) return false;
    const dx = Math.sign(c2 - c1);
    const dy = Math.sign(r2 - r1);
    let c = c1 + dx;
    let r = r1 + dy;
    while (c !== c2 || r !== r2) {
      if (!inBounds(c, r) || state.grid[r][c] !== T_EMPTY) return false;
      c += dx;
      r += dy;
    }
    return true;
  }

  function chooseEnemyDirection(enemy, curC, curR) {
    const pC = Math.floor(state.player.x);
    const pR = Math.floor(state.player.y);

    if (enemy.kind === 'chaser' || enemy.kind === 'imp') {
      const bfsDir = findBfsStep(curC, curR, pC, pR, enemy);
      if (bfsDir && Math.random() < 0.85) return bfsDir;
    }

    if (enemy.kind === 'dasher' && hasClearLineOfSight(curC, curR, pC, pR)) {
      enemy.dashing = true;
      return { x: Math.sign(pC - curC), y: Math.sign(pR - curR) };
    }
    enemy.dashing = false;

    const valid = DIR_LIST.filter((d) => isTileWalkableForEnemy(curC + d.x, curR + d.y, enemy));
    if (valid.length === 0) return { x: 0, y: 0 };

    const safe = valid.filter((d) => !isTileDangerousSoon(curC + d.x, curR + d.y));
    const pool = safe.length > 0 ? safe : valid;

    // Prefer continuing straight if valid
    const same = pool.find((d) => d.x === enemy.dx && d.y === enemy.dy);
    if (same && (pool.length <= 2 || Math.random() < 0.65)) return same;

    // Avoid immediate 180 reversal when other options exist
    const nonReverse = pool.filter((d) => !(d.x === -enemy.dx && d.y === -enemy.dy));
    const finalPool = nonReverse.length > 0 ? nonReverse : pool;
    return finalPool[randInt(0, finalPool.length - 1)];
  }

  function updateEnemies(dt) {
    const p = state.player;
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      e.anim += dt * 7;
      if (e.invuln > 0) e.invuln = Math.max(0, e.invuln - dt);

      const curC = Math.floor(e.x);
      const curR = Math.floor(e.y);
      const centerX = curC + 0.5;
      const centerY = curR + 0.5;

      const spd = (e.dashing ? e.speed * 1.55 : e.speed) * dt;

      if (e.dx === 0 && e.dy === 0) {
        const nd = chooseEnemyDirection(e, curC, curR);
        e.dx = nd.x;
        e.dy = nd.y;
      } else {
        const prevDist = (e.x - centerX) * e.dx + (e.y - centerY) * e.dy;
        const nextX = e.x + e.dx * spd;
        const nextY = e.y + e.dy * spd;
        const nextDist = (nextX - centerX) * e.dx + (nextY - centerY) * e.dy;

        const aheadOpen = isTileWalkableForEnemy(curC + e.dx, curR + e.dy, e);

        if (!aheadOpen && nextDist >= 0) {
          e.x = centerX;
          e.y = centerY;
          const nd = chooseEnemyDirection(e, curC, curR);
          e.dx = nd.x;
          e.dy = nd.y;
        } else if (prevDist < 0 && nextDist >= 0) {
          // Crossed tile center: opportunity to turn
          e.x = centerX;
          e.y = centerY;
          const nd = chooseEnemyDirection(e, curC, curR);
          e.dx = nd.x;
          e.dy = nd.y;
        } else {
          e.x = nextX;
          e.y = nextY;
        }
      }

      // PyroMage periodically drops dark enemy bomb
      if (e.kind === 'pyromage') {
        e.bombCd -= dt;
        if (e.bombCd <= 0) {
          e.bombCd = 4.4;
          const bc = Math.floor(e.x);
          const br = Math.floor(e.y);
          if (state.grid[br][bc] === T_EMPTY && !getBombAt(bc, br)) {
            const pOverlap = Math.abs(p.x - (bc + 0.5)) < 0.82 && Math.abs(p.y - (br + 0.5)) < 0.82;
            state.bombs.push({
              owner: 'enemy',
              c: bc,
              r: br,
              x: bc + 0.5,
              y: br + 0.5,
              range: 2,
              timer: 2.0,
              maxTimer: 2.0,
              ownerInside: pOverlap,
              sliding: false,
              vx: 0,
              vy: 0,
              isRemote: false,
              pulse: 0,
            });
          }
        }
      }

      // Flame hit check
      const ec = Math.floor(e.x);
      const er = Math.floor(e.y);
      if (hasFlameAt(ec, er)) {
        damageEnemy(e, 'player');
        if (e.hp <= 0) continue;
      }

      // Player touch check
      if (Math.hypot(e.x - p.x, e.y - p.y) < 0.66) {
        damagePlayer();
      }
    }
  }

  // Boss AI & Supply Drops (Stage 5)
  function resolveBossWallCollision(boss) {
    // Keep within arena borders and outside HARD pillars
    boss.x = Math.max(1 + boss.radius, Math.min(COLS - 1 - boss.radius, boss.x));
    boss.y = Math.max(1 + boss.radius, Math.min(ROWS - 1 - boss.radius, boss.y));

    for (let r = 1; r < ROWS - 1; r++) {
      for (let c = 1; c < COLS - 1; c++) {
        const cell = state.grid[r][c];
        if (cell === T_HARD) {
          const closestX = Math.max(c, Math.min(boss.x, c + 1));
          const closestY = Math.max(r, Math.min(boss.y, r + 1));
          const dx = boss.x - closestX;
          const dy = boss.y - closestY;
          const distSq = dx * dx + dy * dy;
          if (distSq < boss.radius * boss.radius) {
            const dist = Math.sqrt(distSq) || 0.001;
            const overlap = boss.radius - dist;
            boss.x += (dx / dist) * overlap;
            boss.y += (dy / dist) * overlap;
            return true;
          }
        } else if (cell === T_SOFT) {
          // Boss crushes soft supply crates it touches
          if (Math.hypot(boss.x - (c + 0.5), boss.y - (r + 0.5)) < boss.radius + 0.42) {
            state.grid[r][c] = T_EMPTY;
            spawnSoftDebris(c, r);
            revealUnderTile(c, r);
          }
        }
      }
    }
    return false;
  }

  function spawnBossBomb(c, r, range = 2, fuse = 1.65) {
    if (!inBounds(c, r) || state.grid[r][c] === T_HARD) return;
    if (state.grid[r][c] === T_SOFT) {
      state.grid[r][c] = T_EMPTY;
      spawnSoftDebris(c, r);
      revealUnderTile(c, r);
    }
    if (state.bombs.some((b) => b.c === c && b.r === r)) return;
    const p = state.player;
    const pOverlap = p && Math.abs(p.x - (c + 0.5)) < 0.82 && Math.abs(p.y - (r + 0.5)) < 0.82;
    state.bombs.push({
      owner: 'boss',
      c,
      r,
      x: c + 0.5,
      y: r + 0.5,
      range,
      timer: fuse,
      maxTimer: fuse,
      ownerInside: pOverlap,
      sliding: false,
      vx: 0,
      vy: 0,
      isRemote: false,
      pulse: 0,
    });
  }

  function updateBoss(dt) {
    const boss = state.boss;
    if (!boss) return;

    boss.bob += dt * 4.5;
    if (boss.invuln > 0) boss.invuln = Math.max(0, boss.invuln - dt);
    if (boss.hitFlash > 0) boss.hitFlash = Math.max(0, boss.hitFlash - dt);

    const p = state.player;
    const isEnraged = boss.phase === 2;

    if (boss.state === 'prowl') {
      const spd = isEnraged ? 2.75 : 2.05;
      // Gently steer toward player with sinusoidal weave
      const toPlayer = Math.atan2(p.y - boss.y, p.x - boss.x);
      boss.moveAngle = toPlayer + Math.sin(boss.bob * 0.45) * 0.65;
      boss.x += Math.cos(boss.moveAngle) * spd * dt;
      boss.y += Math.sin(boss.moveAngle) * spd * dt;
      resolveBossWallCollision(boss);

      boss.timer -= dt;
      if (boss.timer <= 0) {
        const roll = Math.random();
        const alignRow = Math.abs(boss.y - p.y) < 1.1;
        const alignCol = Math.abs(boss.x - p.x) < 1.1;

        if ((isEnraged || boss.hp <= 6) && (alignRow || alignCol) && roll < 0.48) {
          // Prepare Charge Dash
          boss.state = 'charge_warn';
          boss.timer = isEnraged ? 0.78 : 0.92;
          if (Math.abs(boss.x - p.x) > Math.abs(boss.y - p.y)) {
            boss.chargeVx = Math.sign(p.x - boss.x) || 1;
            boss.chargeVy = 0;
          } else {
            boss.chargeVx = 0;
            boss.chargeVy = Math.sign(p.y - boss.y) || 1;
          }
          window.SoundEngine.bossWarn();
          state.telegraphs.push({
            type: 'laser',
            x: boss.x,
            y: boss.y,
            dirX: boss.chargeVx,
            dirY: boss.chargeVy,
            timer: boss.timer,
            maxTimer: boss.timer,
          });
        } else if (state.enemies.length < 2 && roll < 0.68) {
          // Summon Imp minion on an open corner
          const spawnPads = [
            [1, 5], [11, 5], [6, 1], [6, 9],
          ].filter(([c, r]) => Math.hypot(c + 0.5 - p.x, r + 0.5 - p.y) > 3.2);
          if (spawnPads.length > 0) {
            const [sc, sr] = spawnPads[randInt(0, spawnPads.length - 1)];
            state.telegraphs.push({
              type: 'summon',
              c: sc,
              r: sr,
              timer: 0.75,
              maxTimer: 0.75,
              onDone: () => {
                if (state.boss && state.mode === 'playing') {
                  state.enemies.push(createEnemy('imp', sc + 0.5, sr + 0.5));
                  spawnBurst(sc + 0.5, sr + 0.5, '#ff7842', 12);
                }
              },
            });
          }
          boss.timer = isEnraged ? 1.85 : 2.55;
        } else {
          // Mortar Bomb Barrage!
          const count = isEnraged ? 3 : 2;
          const used = new Set();
          for (let i = 0; i < count; i++) {
            let tc, tr;
            if (i === 0) {
              tc = Math.max(1, Math.min(COLS - 2, Math.floor(p.x) + randInt(-1, 1)));
              tr = Math.max(1, Math.min(ROWS - 2, Math.floor(p.y) + randInt(-1, 1)));
            } else {
              tc = randInt(1, COLS - 2);
              tr = randInt(1, ROWS - 2);
            }
            const key = `${tc},${tr}`;
            if (state.grid[tr][tc] === T_HARD || used.has(key)) continue;
            used.add(key);
            state.telegraphs.push({
              type: 'mortar',
              c: tc,
              r: tr,
              timer: 0.85,
              maxTimer: 0.85,
              onDone: () => {
                if (state.boss && state.mode === 'playing') {
                  spawnBossBomb(tc, tr, isEnraged ? 3 : 2, isEnraged ? 1.5 : 1.7);
                }
              },
            });
          }
          boss.timer = isEnraged ? 2.0 : 2.75;
        }
      }
    } else if (boss.state === 'charge_warn') {
      boss.timer -= dt;
      if (boss.timer <= 0) {
        boss.state = 'charging';
        boss.timer = 1.1;
        window.SoundEngine.kick();
      }
    } else if (boss.state === 'charging') {
      const dashSpd = isEnraged ? 9.4 : 7.8;
      boss.x += boss.chargeVx * dashSpd * dt;
      boss.y += boss.chargeVy * dashSpd * dt;
      const hitWall = resolveBossWallCollision(boss);
      boss.timer -= dt;

      if (Math.random() < 0.45) {
        spawnBurst(boss.x, boss.y, '#ff5238', 2);
      }

      if (hitWall || boss.timer <= 0) {
        boss.state = 'dizzy';
        boss.timer = 0.85;
        triggerShake(6, 0.2);
        window.SoundEngine.explode(false);
        spawnBurst(boss.x, boss.y, '#ff8e47', 12);
      }
    } else if (boss.state === 'dizzy') {
      boss.timer -= dt;
      if (boss.timer <= 0) {
        boss.state = 'prowl';
        boss.timer = isEnraged ? 1.5 : 2.1;
      }
    }

    // Periodic supply crate drops on Stage 5 so player always has resources
    state.supplyTimer -= dt;
    if (state.supplyTimer <= 0) {
      state.supplyTimer = 11.5;
      let softLeft = 0;
      for (let r = 1; r < ROWS - 1; r++) {
        for (let c = 1; c < COLS - 1; c++) {
          if (state.grid[r][c] === T_SOFT) softLeft++;
        }
      }
      if (softLeft < 4) {
        const dropSpots = shuffle([
          [3, 1], [9, 1], [1, 4], [11, 4], [1, 6], [11, 6], [3, 9], [9, 9],
        ]).filter(
          ([c, r]) =>
            state.grid[r][c] === T_EMPTY &&
            Math.hypot(c + 0.5 - p.x, r + 0.5 - p.y) > 1.8 &&
            Math.hypot(c + 0.5 - boss.x, r + 0.5 - boss.y) > 1.8
        );
        for (let i = 0; i < Math.min(2, dropSpots.length); i++) {
          const [sc, sr] = dropSpots[i];
          const dropType = p.hp < p.maxHp && i === 0 ? 'heart' : ['fire', 'bomb', 'speed', 'kick'][randInt(0, 3)];
          state.telegraphs.push({
            type: 'supply',
            c: sc,
            r: sr,
            timer: 0.9,
            maxTimer: 0.9,
            onDone: () => {
              if (state.mode === 'playing' && state.grid[sr][sc] === T_EMPTY) {
                state.grid[sr][sc] = T_SOFT;
                state.items.push({ c: sc, r: sr, type: dropType, revealed: false, grace: 0 });
                spawnBurst(sc + 0.5, sr + 0.5, '#ffe066', 8);
              }
            },
          });
        }
      }
    }

    // Flame hit check vs Boss
    for (const f of state.flames) {
      if (f.lethal <= 0 || f.owner !== 'player') continue;
      const dist = Math.hypot(f.c + 0.5 - boss.x, f.r + 0.5 - boss.y);
      if (dist < boss.radius + 0.44) {
        damageBoss();
        break;
      }
    }

    // Player contact with Boss
    if (Math.hypot(p.x - boss.x, p.y - boss.y) < boss.radius + 0.34) {
      damagePlayer();
    }
  }

  function updateTelegraphs(dt) {
    for (let i = state.telegraphs.length - 1; i >= 0; i--) {
      const t = state.telegraphs[i];
      t.timer -= dt;
      if (t.timer <= 0) {
        state.telegraphs.splice(i, 1);
        if (t.onDone) t.onDone();
      }
    }
  }

  function updateEffects(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.92;
      pt.vy *= 0.92;
      pt.life -= dt;
      if (pt.life <= 0) state.particles.splice(i, 1);
    }

    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.y -= dt * 0.75;
      pop.life -= dt;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }

    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
      if (state.shakeTime === 0) state.shakeMag = 0;
    }

    if (state.bannerTimer > 0) {
      state.bannerTimer -= dt;
      if (state.bannerTimer <= 0) stageBanner.classList.add('hidden');
    }

    if (state.toastTimer > 0) {
      state.toastTimer -= dt;
      if (state.toastTimer <= 0) toastEl.classList.add('hidden');
    }
  }

  // Rendering Engine
  function drawRoundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function render(nowSec) {
    const cfg = STAGES[state.stageIdx];
    const theme = cfg.theme;

    ctx.save();
    if (state.shakeTime > 0) {
      const sx = (Math.random() * 2 - 1) * state.shakeMag;
      const sy = (Math.random() * 2 - 1) * state.shakeMag;
      ctx.translate(sx, sy);
    }

    // 1. Floor Tiles
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        ctx.fillStyle = (c + r) % 2 === 0 ? theme.floorA : theme.floorB;
        ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
      }
    }

    // 2. Danger Blast Telegraph Shimmer (subtle amber/crimson floor warning)
    const dangerTiles = new Map();
    for (const b of state.bombs) {
      const urgency = b.timer < 0.65 ? 1 : 0.45;
      const key0 = `${b.c},${b.r}`;
      dangerTiles.set(key0, Math.max(dangerTiles.get(key0) || 0, urgency));
      for (const d of DIR_LIST) {
        for (let i = 1; i <= b.range; i++) {
          const tc = b.c + d.x * i;
          const tr = b.r + d.y * i;
          if (!inBounds(tc, tr) || state.grid[tr][tc] === T_HARD) break;
          const k = `${tc},${tr}`;
          dangerTiles.set(k, Math.max(dangerTiles.get(k) || 0, urgency));
          if (state.grid[tr][tc] === T_SOFT) break;
        }
      }
    }
    const pulseAlpha = 0.5 + 0.5 * Math.sin(nowSec * 12);
    for (const [key, urg] of dangerTiles.entries()) {
      const [cStr, rStr] = key.split(',');
      const c = Number(cStr);
      const r = Number(rStr);
      ctx.fillStyle = urg > 0.7 ? `rgba(255, 58, 76, ${0.14 + 0.14 * pulseAlpha})` : 'rgba(255, 162, 48, 0.12)';
      ctx.fillRect(c * TILE + 2, r * TILE + 2, TILE - 4, TILE - 4);
    }

    // 3. Revealed Portal
    if (state.portal && state.portal.revealed) {
      const px = (state.portal.c + 0.5) * TILE;
      const py = (state.portal.r + 0.5) * TILE;
      ctx.save();
      ctx.translate(px, py);
      if (state.portal.open) {
        ctx.rotate(nowSec * 2.5);
        const grad = ctx.createRadialGradient(0, 0, 3, 0, 0, TILE * 0.45);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.4, '#47f5a6');
        grad.addColorStop(1, 'rgba(56, 226, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, TILE * 0.45, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#9effd3';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, TILE * 0.32, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(130, 150, 185, 0.32)';
        ctx.beginPath();
        ctx.arc(0, 0, TILE * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Revealed Powerup Items
    for (const it of state.items) {
      if (!it.revealed) continue;
      const meta = ITEM_META[it.type];
      const bob = Math.sin(nowSec * 5 + it.c) * 2.5;
      const ix = (it.c + 0.5) * TILE;
      const iy = (it.r + 0.5) * TILE + bob;

      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(ix, (it.r + 0.82) * TILE, 14, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      drawRoundedRect(ix - 15, iy - 15, 30, 30, 8);
      ctx.fillStyle = 'rgba(18, 25, 44, 0.92)';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = meta.color;
      ctx.stroke();

      const sprite = itemSprites[it.type];
      if (sprite && sprite.complete && sprite.naturalWidth > 0) {
        ctx.drawImage(sprite, ix - 12, iy - 12, 24, 24);
      } else {
        ctx.font = '18px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(meta.icon, ix, iy + 1);
      }
      ctx.restore();
    }

    // 5. Blocks (Hard & Soft 2.5D bevel)
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = state.grid[r][c];
        if (cell === T_EMPTY) continue;
        const x = c * TILE;
        const y = r * TILE;

        // Ground shadow
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(x + 3, y + 5, TILE - 2, TILE - 2);

        if (cell === T_HARD) {
          ctx.fillStyle = theme.hardSide;
          drawRoundedRect(x + 1, y + 1, TILE - 2, TILE - 2, 7);
          ctx.fill();

          ctx.fillStyle = theme.hardTop;
          drawRoundedRect(x + 2, y + 2, TILE - 4, TILE - 11, 6);
          ctx.fill();

          ctx.strokeStyle = theme.hardTrim;
          ctx.lineWidth = 1.5;
          drawRoundedRect(x + 5, y + 5, TILE - 10, TILE - 17, 4);
          ctx.stroke();
        } else if (cell === T_SOFT) {
          ctx.fillStyle = theme.softSide;
          drawRoundedRect(x + 2, y + 2, TILE - 4, TILE - 4, 7);
          ctx.fill();

          ctx.fillStyle = theme.softTop;
          drawRoundedRect(x + 3, y + 3, TILE - 6, TILE - 12, 6);
          ctx.fill();

          // Brick/crate cross texture
          ctx.strokeStyle = theme.softLine;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x + 6, y + TILE * 0.4);
          ctx.lineTo(x + TILE - 6, y + TILE * 0.4);
          ctx.moveTo(x + TILE * 0.5, y + 6);
          ctx.lineTo(x + TILE * 0.5, y + TILE * 0.4);
          ctx.stroke();

          // If all enemies dead & portal is still hidden under THIS crate, sparkle glint!
          if (
            state.enemies.length === 0 &&
            state.portal &&
            !state.portal.revealed &&
            state.portal.c === c &&
            state.portal.r === r
          ) {
            const g = 0.45 + 0.55 * Math.sin(nowSec * 9);
            ctx.strokeStyle = `rgba(110, 255, 200, ${g})`;
            ctx.lineWidth = 3;
            drawRoundedRect(x + 3, y + 3, TILE - 6, TILE - 6, 7);
            ctx.stroke();
          }
        }
      }
    }

    // 6. Boss Telegraphs
    for (const t of state.telegraphs) {
      const progress = 1 - t.timer / t.maxTimer;
      if (t.type === 'mortar') {
        const cx = (t.c + 0.5) * TILE;
        const cy = (t.r + 0.5) * TILE;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 58, 92, ${0.5 + 0.5 * Math.sin(nowSec * 22)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, TILE * (0.44 - progress * 0.16), 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 10, cy);
        ctx.lineTo(cx + 10, cy);
        ctx.moveTo(cx, cy - 10);
        ctx.lineTo(cx, cy + 10);
        ctx.stroke();
        ctx.restore();
      } else if (t.type === 'laser') {
        let endX = t.x;
        let endY = t.y;
        while (inBounds(Math.floor(endX + t.dirX * 0.5), Math.floor(endY + t.dirY * 0.5))) {
          const nc = Math.floor(endX + t.dirX * 0.5);
          const nr = Math.floor(endY + t.dirY * 0.5);
          if (state.grid[nr][nc] === T_HARD) break;
          endX += t.dirX * 0.5;
          endY += t.dirY * 0.5;
        }
        ctx.save();
        ctx.strokeStyle = `rgba(255, 45, 85, ${0.35 + 0.55 * Math.sin(nowSec * 28)})`;
        ctx.lineWidth = TILE * 0.72;
        ctx.beginPath();
        ctx.moveTo(t.x * TILE, t.y * TILE);
        ctx.lineTo(endX * TILE, endY * TILE);
        ctx.stroke();
        ctx.restore();
      } else if (t.type === 'summon' || t.type === 'supply') {
        const cx = (t.c + 0.5) * TILE;
        const cy = (t.r + 0.5) * TILE;
        ctx.save();
        ctx.strokeStyle = t.type === 'supply' ? '#ffe066' : '#c77dff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, TILE * 0.36 * (0.6 + 0.4 * Math.sin(nowSec * 16)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. Bombs
    for (const b of state.bombs) {
      const bx = b.x * TILE;
      const by = b.y * TILE;
      const scale = 1 + Math.sin(b.pulse) * 0.08;
      const isBossBomb = b.owner === 'boss' || b.owner === 'enemy';

      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(scale, scale);

      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(0, 14, 15, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bomb sphere
      const bodyGrad = ctx.createRadialGradient(-5, -6, 3, 0, 0, 18);
      if (isBossBomb) {
        bodyGrad.addColorStop(0, '#a84dff');
        bodyGrad.addColorStop(1, '#310a4d');
      } else if (b.isRemote) {
        bodyGrad.addColorStop(0, '#5aeaff');
        bodyGrad.addColorStop(1, '#103c6b');
      } else {
        bodyGrad.addColorStop(0, '#576482');
        bodyGrad.addColorStop(1, '#171c28');
      }
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.arc(0, 2, 16, 0, Math.PI * 2);
      ctx.fill();

      if (b.timer < 0.65) {
        ctx.strokeStyle = 'rgba(255, 72, 72, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      // Fuse cap & spark
      ctx.fillStyle = '#d1d9e6';
      ctx.fillRect(-4, -17, 8, 5);
      const sparkR = 4 + Math.sin(nowSec * 36) * 2;
      ctx.fillStyle = isBossBomb ? '#ff47ab' : '#ffd242';
      ctx.beginPath();
      ctx.arc(3, -20, sparkR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // 8. Flames
    for (const f of state.flames) {
      const ratio = Math.max(0, f.timer / f.maxTimer);
      const fx = f.c * TILE;
      const fy = f.r * TILE;
      ctx.save();
      ctx.globalAlpha = Math.min(1, ratio * 1.4);

      const cx = fx + TILE / 2;
      const cy = fy + TILE / 2;
      const outer = TILE * (0.44 * (0.7 + 0.3 * ratio));
      const inner = outer * 0.55;

      ctx.fillStyle = f.owner === 'boss' || f.owner === 'enemy' ? '#ff3880' : '#ff6924';
      drawRoundedRect(cx - outer, cy - outer, outer * 2, outer * 2, 12);
      ctx.fill();

      ctx.fillStyle = '#ffd94a';
      drawRoundedRect(cx - inner, cy - inner, inner * 2, inner * 2, 7);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, inner * 0.52, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 9. Enemies
    for (const e of state.enemies) {
      drawEnemy(e, nowSec);
    }

    // 10. Boss
    if (state.boss) {
      drawBoss(state.boss, nowSec);
    }

    // 11. Player
    drawPlayer(state.player, nowSec);

    // 12. Particles & Popups
    for (const pt of state.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x * TILE, pt.y * TILE, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const pop of state.popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, (pop.life / pop.maxLife) * 1.5);
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText(pop.text, pop.x * TILE, pop.y * TILE);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x * TILE, pop.y * TILE);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawPlayer(p, nowSec) {
    if (!p) return;
    if (p.invuln > 0 && Math.floor(nowSec * 18) % 2 === 0) return;

    const px = p.x * TILE;
    const py = p.y * TILE;
    const bob = p.moving ? Math.abs(Math.sin(p.walkPhase)) * 3.5 : Math.sin(nowSec * 3) * 1.2;

    ctx.save();
    ctx.translate(px, py);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(0, 15, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bob);

    // Feet
    const footOff = p.moving ? Math.sin(p.walkPhase) * 4 : 0;
    ctx.fillStyle = '#ff4b6e';
    ctx.beginPath();
    ctx.arc(-6, 11 + footOff, 4.5, 0, Math.PI * 2);
    ctx.arc(6, 11 - footOff, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Body suit
    ctx.fillStyle = '#3366ff';
    drawRoundedRect(-11, -2, 22, 13, 6);
    ctx.fill();

    // Helmet head
    ctx.fillStyle = '#f4f8ff';
    ctx.beginPath();
    ctx.arc(0, -7, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#253352';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Antenna bobble
    ctx.strokeStyle = '#5373a8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(0, -25);
    ctx.stroke();
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath();
    ctx.arc(0, -26, 4, 0, Math.PI * 2);
    ctx.fill();

    // Visor & Eyes facing direction
    let vx = 0;
    let vy = -6;
    if (p.facing === 'left') vx = -4;
    else if (p.facing === 'right') vx = 4;
    else if (p.facing === 'up') vy = -11;
    else vy = -5;

    if (p.facing !== 'up') {
      ctx.fillStyle = '#18243d';
      drawRoundedRect(vx - 8, vy - 4, 16, 9, 4);
      ctx.fill();

      ctx.fillStyle = '#47f3ff';
      ctx.fillRect(vx - 5, vy - 1.5, 3.2, 4);
      ctx.fillRect(vx + 2, vy - 1.5, 3.2, 4);
    }

    ctx.restore();
  }

  function drawEnemy(e, nowSec) {
    const ex = e.x * TILE;
    const ey = e.y * TILE;
    const squash = 1 + Math.sin(e.anim) * 0.08;

    ctx.save();
    ctx.translate(ex, ey);
    if (e.kind === 'phantom') ctx.globalAlpha = 0.78;
    if (e.invuln > 0 && Math.floor(nowSec * 20) % 2 === 0) ctx.globalAlpha = 0.45;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 15, 13, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.scale(squash, 2 - squash);

    // Main body
    ctx.fillStyle = e.color;
    ctx.beginPath();
    if (e.kind === 'armor') {
      drawRoundedRect(-15, -14, 30, 28, 7);
      ctx.fill();
      ctx.strokeStyle = e.hp > 1 ? '#e2edff' : '#ff7b54';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (e.kind === 'pyromage') {
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      // Mage crown/hat
      ctx.fillStyle = '#4b164c';
      ctx.beginPath();
      ctx.moveTo(-12, -8);
      ctx.lineTo(0, -24);
      ctx.lineTo(12, -8);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Eyes
    ctx.fillStyle = e.eye;
    ctx.beginPath();
    ctx.arc(-5, -2, 3, 0, Math.PI * 2);
    ctx.arc(5, -2, 3, 0, Math.PI * 2);
    ctx.fill();

    if (e.dashing) {
      ctx.strokeStyle = '#fff599';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawBoss(boss, nowSec) {
    const bx = boss.x * TILE;
    const by = boss.y * TILE + Math.sin(boss.bob) * 3;
    const rPx = boss.radius * TILE;
    const enraged = boss.phase === 2;

    ctx.save();
    ctx.translate(bx, by);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, rPx * 0.9, rPx * 0.9, rPx * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rotating aura ring
    ctx.save();
    ctx.rotate(nowSec * (enraged ? 3.2 : 1.6));
    ctx.strokeStyle = enraged ? 'rgba(255, 58, 92, 0.7)' : 'rgba(255, 165, 58, 0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, rPx + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Armored body
    const bodyGrad = ctx.createRadialGradient(-8, -10, 6, 0, 0, rPx);
    if (boss.hitFlash > 0) {
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(1, '#ff9aa8');
    } else if (enraged) {
      bodyGrad.addColorStop(0, '#ff594a');
      bodyGrad.addColorStop(1, '#5e0a23');
    } else {
      bodyGrad.addColorStop(0, '#ff9b3d');
      bodyGrad.addColorStop(1, '#591c34');
    }

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#ffd56b';
    ctx.stroke();

    // Horns / Crown
    ctx.fillStyle = '#ffd24c';
    ctx.beginPath();
    ctx.moveTo(-22, -rPx * 0.68);
    ctx.lineTo(-14, -rPx - 12);
    ctx.lineTo(-4, -rPx * 0.85);
    ctx.lineTo(0, -rPx - 16);
    ctx.lineTo(4, -rPx * 0.85);
    ctx.lineTo(14, -rPx - 12);
    ctx.lineTo(22, -rPx * 0.68);
    ctx.closePath();
    ctx.fill();

    // Menacing Visor Eyes
    ctx.fillStyle = '#170812';
    drawRoundedRect(-22, -10, 44, 16, 6);
    ctx.fill();

    ctx.fillStyle = boss.state === 'dizzy' ? '#63f5ff' : enraged ? '#ffeb3b' : '#ff5238';
    ctx.beginPath();
    ctx.arc(-10, -2, 4.5, 0, Math.PI * 2);
    ctx.arc(10, -2, 4.5, 0, Math.PI * 2);
    ctx.fill();

    if (boss.state === 'dizzy') {
      ctx.font = '800 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7bf5ff';
      ctx.fillText('💫 STUN!', 0, -rPx - 18);
    }

    ctx.restore();
  }

  // Main Loop
  let lastTs = performance.now();
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (state.mode === 'playing') {
      const prevSec = Math.floor(state.stageTime);
      state.stageTime += dt;
      state.totalTime += dt;
      if (Math.floor(state.stageTime) !== prevSec) {
        subbarTimer.textContent = `⏱ ${formatTime(state.stageTime)}`;
      }
      updatePlayer(dt);
      updateBombs(dt);
      updateFlames(dt);
      updateItems(dt);
      updateEnemies(dt);
      updateBoss(dt);
      updateTelegraphs(dt);
      updateEffects(dt);
    } else if (state.mode === 'boss_dying') {
      state.bossDeathTimer -= dt;
      updateEffects(dt);
      if (state.boss && Math.random() < 0.45) {
        const rx = state.boss.x + (Math.random() * 2 - 1) * 1.1;
        const ry = state.boss.y + (Math.random() * 2 - 1) * 1.1;
        spawnBurst(rx, ry, ['#ff5c42', '#ffd54f', '#ffffff'][randInt(0, 2)], 8);
      }
      if (state.bossDeathTimer <= 0) {
        state.boss = null;
        triggerVictory();
      }
    } else {
      updateEffects(dt);
    }

    render(ts / 1000);
    requestAnimationFrame(frame);
  }

  // Input Event Listeners (Keyboard + Unified Glide D-Pad + Bomb/Remote)
  const KEY_TO_DIR = {
    ArrowUp: 'up',
    KeyW: 'up',
    ArrowDown: 'down',
    KeyS: 'down',
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
  };

  window.addEventListener('keydown', (e) => {
    const dir = KEY_TO_DIR[e.code];
    if (dir) {
      e.preventDefault();
      window.SoundEngine.ensureContext();
      if (!input.keyOrder.includes(dir)) input.keyOrder.push(dir);
      return;
    }

    if (e.code === 'Space' || e.code === 'KeyZ' || e.code === 'KeyJ') {
      e.preventDefault();
      window.SoundEngine.ensureContext();
      if (state.mode === 'title') {
        startNewRun();
      } else if (state.mode === 'stage_clear') {
        goToNextStage();
      } else if (state.mode === 'playing') {
        placeBomb();
      }
    } else if (e.code === 'Enter') {
      if (state.mode === 'title') startNewRun();
      else if (state.mode === 'stage_clear') goToNextStage();
      else if (state.mode === 'playing') placeBomb();
    } else if (e.code === 'KeyX' || e.code === 'KeyK') {
      e.preventDefault();
      detonateAllPlayerBombs();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      e.preventDefault();
      togglePause();
    }
  });

  window.addEventListener('keyup', (e) => {
    const dir = KEY_TO_DIR[e.code];
    if (dir) {
      input.keyOrder = input.keyOrder.filter((d) => d !== dir);
    }
  });

  window.addEventListener('blur', () => {
    input.keyOrder = [];
    setTouchDir(null);
  });

  function setTouchDir(dir) {
    input.touchDir = dir;
    for (const arm of dpadArms) {
      arm.classList.toggle('is-active', arm.dataset.dir === dir);
    }
  }

  function updatePadFromPointer(clientX, clientY) {
    const rect = dpadEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    const maxOffset = rect.width * 0.28;
    const scale = dist > maxOffset ? maxOffset / dist : 1;
    dpadThumb.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;

    if (dist < 10) {
      setTouchDir(null);
      return;
    }

    if (Math.abs(dx) > Math.abs(dy)) {
      setTouchDir(dx > 0 ? 'right' : 'left');
    } else {
      setTouchDir(dy > 0 ? 'down' : 'up');
    }
  }

  dpadEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    window.SoundEngine.ensureContext();
    input.padPointerId = e.pointerId;
    if (dpadEl.setPointerCapture) {
      try { dpadEl.setPointerCapture(e.pointerId); } catch (_) {}
    }
    updatePadFromPointer(e.clientX, e.clientY);
  });

  dpadEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== input.padPointerId) return;
    e.preventDefault();
    updatePadFromPointer(e.clientX, e.clientY);
  });

  function endPad(e) {
    if (e.pointerId !== input.padPointerId) return;
    input.padPointerId = null;
    dpadThumb.style.transform = 'translate(0px, 0px)';
    setTouchDir(null);
  }
  dpadEl.addEventListener('pointerup', endPad);
  dpadEl.addEventListener('pointercancel', endPad);

  btnBomb.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    window.SoundEngine.ensureContext();
    btnBomb.classList.add('is-pressed');
    placeBomb();
  });
  btnBomb.addEventListener('pointerup', () => btnBomb.classList.remove('is-pressed'));
  btnBomb.addEventListener('pointercancel', () => btnBomb.classList.remove('is-pressed'));

  btnRemote.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    window.SoundEngine.ensureContext();
    detonateAllPlayerBombs();
  });

  // UI Button Flows
  function startNewRun() {
    window.SoundEngine.ensureContext();
    state.player = createFreshPlayer();
    state.score = 0;
    state.totalTime = 0;
    state.stageSnapshot = cloneLoadout(state.player);
    loadStage(0, false);
  }

  function goToNextStage() {
    if (state.stageIdx + 1 < STAGES.length) {
      loadStage(state.stageIdx + 1, false);
    }
  }

  function togglePause() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      window.SoundEngine.stopBgm();
      overlayPause.classList.remove('hidden');
    } else if (state.mode === 'paused') {
      state.mode = 'playing';
      overlayPause.classList.add('hidden');
      window.SoundEngine.startBgm(!!STAGES[state.stageIdx].isBoss);
    }
  }

  btnStart.addEventListener('click', startNewRun);
  btnNextStage.addEventListener('click', goToNextStage);
  btnRetryStage.addEventListener('click', () => loadStage(state.stageIdx, true));
  btnNewRun.addEventListener('click', startNewRun);
  btnPlayAgain.addEventListener('click', startNewRun);
  btnPause.addEventListener('click', togglePause);
  btnResume.addEventListener('click', togglePause);
  btnRestartStagePause.addEventListener('click', () => loadStage(state.stageIdx, true));
  btnQuit.addEventListener('click', () => {
    state.mode = 'title';
    window.SoundEngine.stopBgm();
    hideAllOverlays();
    overlayTitle.classList.remove('hidden');
  });

  function syncSoundIcon() {
    btnSound.classList.toggle('is-muted', window.SoundEngine.muted);
  }
  btnSound.addEventListener('click', () => {
    const muted = window.SoundEngine.toggleMute();
    syncSoundIcon();
    if (!muted && state.mode === 'playing') {
      window.SoundEngine.startBgm(!!STAGES[state.stageIdx].isBoss);
    }
  });

  // Touch deck manual toggle for tablet/hybrid/desktop testing
  let touchOverride = null; // null | 'on' | 'off'
  btnTouchToggle.addEventListener('click', () => {
    if (touchOverride === null) {
      const currentlyHidden = window.getComputedStyle(document.getElementById('left-controls')).display === 'none';
      touchOverride = currentlyHidden ? 'on' : 'off';
    } else {
      touchOverride = touchOverride === 'on' ? 'off' : 'on';
    }
    document.body.classList.toggle('force-touch', touchOverride === 'on');
    document.body.classList.toggle('hide-touch', touchOverride === 'off');
    resizeCanvas();
  });

  // Expose tiny read-only test/debug helper on window for verification
  window.__BOMBER_DEBUG__ = {
    getState: () => ({
      mode: state.mode,
      stage: STAGES[state.stageIdx].num,
      score: state.score,
      player: { ...state.player },
      enemies: state.enemies.length,
      bombs: state.bombs.length,
      portal: state.portal ? { ...state.portal } : null,
      boss: state.boss ? { hp: state.boss.hp, maxHp: state.boss.maxHp, phase: state.boss.phase } : null,
    }),
    jumpStage: (num) => {
      if (num >= 1 && num <= STAGES.length) {
        if (!state.player) state.player = createFreshPlayer();
        loadStage(num - 1, false);
      }
    },
  };

  // Init
  syncSoundIcon();
  refreshBestScoreUI();
  // Prepare initial preview grid behind title overlay
  state.player = createFreshPlayer();
  loadStage(0, false);
  state.mode = 'title';
  window.SoundEngine.stopBgm();
  stageBanner.classList.add('hidden');
  overlayTitle.classList.remove('hidden');

  resizeCanvas();
  requestAnimationFrame(frame);
})();
