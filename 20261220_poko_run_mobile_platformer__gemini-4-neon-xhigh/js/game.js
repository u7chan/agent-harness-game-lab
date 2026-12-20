// POKO RUN - そらのぼうけん (HTML5 Canvas 2D Engine)
(function () {
  'use strict';

  const T = 48; // 論理タイルサイズ
  const GRAVITY = 1980;
  const GRAVITY_HOLD = 1080;
  const JUMP_VEL = -695;
  const WALK_MAX = 250;
  const DASH_MAX = 370;
  const ACCEL_GROUND = 2100;
  const ACCEL_AIR = 1450;
  const FRICTION_GROUND = 1950;
  const COYOTE_TIME = 0.11;
  const JUMP_BUFFER = 0.13;
  const CORNER_NUDGE = 15;
  const FIXED_DT = 1 / 60;

  const IMAGE_MANIFEST = {
    bg: 'assets/bg_landscape.jpg',
    hero_idle: 'assets/hero_idle.png',
    hero_run1: 'assets/hero_run1.png',
    hero_run2: 'assets/hero_run2.png',
    hero_jump: 'assets/hero_jump.png',
    mushroom_1: 'assets/mushroom_1.png',
    mushroom_2: 'assets/mushroom_2.png',
    turtle_walk: 'assets/turtle_walk.png',
    turtle_shell: 'assets/turtle_shell.png',
    coin: 'assets/coin.png',
    power_mushroom: 'assets/power_mushroom.png',
    star: 'assets/star.png',
    goal_flag: 'assets/goal_flag.png',
    goal_castle: 'assets/goal_castle.png',
    tile_ground: 'assets/tile_ground.png',
    tile_dirt: 'assets/tile_dirt.png',
    tile_brick: 'assets/tile_brick.png',
    tile_question: 'assets/tile_question.png',
    tile_used: 'assets/tile_used.png',
  };

  // DOM 要素
  const appEl = document.getElementById('app');
  const stageWrap = document.getElementById('stage-wrap');
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  const hudScore = document.getElementById('hud-score');
  const hudCoins = document.getElementById('hud-coins');
  const hudStage = document.getElementById('hud-stage');
  const hudLives = document.getElementById('hud-lives');
  const hudTime = document.getElementById('hud-time');
  const btnMute = document.getElementById('btn-mute');
  const btnPause = document.getElementById('btn-pause');

  const overlayTitle = document.getElementById('overlay-title');
  const overlayPause = document.getElementById('overlay-pause');
  const overlayResult = document.getElementById('overlay-result');
  const resultBadge = document.getElementById('result-badge');
  const resultTitle = document.getElementById('result-title');
  const resultScore = document.getElementById('result-score');
  const resultBest = document.getElementById('result-best');
  const resultCoins = document.getElementById('result-coins');
  const btnResultPrimary = document.getElementById('btn-result-primary');

  // 安全なストレージ読み書き（サンドボックス/file:///プライベートモード対応）
  function safeStorageGet(key) {
    try { return window.localStorage ? window.localStorage.getItem(key) : null; } catch (_) { return null; }
  }
  function safeStorageSet(key, val) {
    try { if (window.localStorage) window.localStorage.setItem(key, val); } catch (_) {}
  }

  // 安全な画像描画（未ロード・破損画像での例外防止）
  function hasImg(img) {
    return !!(img && img.complete && img.naturalWidth > 0);
  }
  function safeDraw(img, x, y, w, h, fallbackColor = null) {
    if (hasImg(img)) {
      ctx.drawImage(img, x, y, w, h);
    } else if (fallbackColor) {
      ctx.fillStyle = fallbackColor;
      ctx.fillRect(x, y, w, h);
    }
  }

  // アセット読み込み（最大3秒でタイムアウトし起動を止めない）
  const assets = {};
  let assetsReady = false;

  function loadAllAssets() {
    const entries = Object.entries(IMAGE_MANIFEST);
    let loaded = 0;
    return new Promise((resolve) => {
      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        assetsReady = true;
        resolve();
      };
      const timer = setTimeout(finish, 3000);
      entries.forEach(([key, src]) => {
        const img = new Image();
        img.onload = img.onerror = () => {
          loaded++;
          if (loaded === entries.length) {
            clearTimeout(timer);
            finish();
          }
        };
        img.src = src;
        assets[key] = img;
      });
    });
  }

  // 入力管理（キーボード + マルチタッチ Pointer Events）
  const keys = { left: false, right: false, jump: false, dash: false };
  const touchState = { left: false, right: false, jump: false, dash: false };
  const activePointers = new Map(); // pointerId -> { type: 'dpad'|'btn', btn?, dpadEl? }
  let prevJumpDown = false;
  let jumpBufferTimer = 0;

  function getInput() {
    return {
      left: keys.left || touchState.left,
      right: keys.right || touchState.right,
      jump: keys.jump || touchState.jump,
      dash: keys.dash || touchState.dash,
    };
  }

  function refreshTouchUI() {
    document.querySelectorAll('[data-btn="left"]').forEach((el) => el.classList.toggle('pressed', touchState.left));
    document.querySelectorAll('[data-btn="right"]').forEach((el) => el.classList.toggle('pressed', touchState.right));
    document.querySelectorAll('[data-btn="jump"]').forEach((el) => el.classList.toggle('pressed', touchState.jump));
    document.querySelectorAll('[data-btn="dash"]').forEach((el) => el.classList.toggle('pressed', touchState.dash));
  }

  function recomputeTouchState() {
    touchState.left = false;
    touchState.right = false;
    touchState.jump = false;
    touchState.dash = false;
    for (const info of activePointers.values()) {
      if (info.btn) touchState[info.btn] = true;
    }
    refreshTouchUI();
  }

  function dpadBtnAt(dpadEl, clientX) {
    const rect = dpadEl.getBoundingClientRect();
    const mid = rect.left + rect.width * 0.5;
    return clientX < mid ? 'left' : 'right';
  }

  function setupTouchControls() {
    const release = (e) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.delete(e.pointerId);
        recomputeTouchState();
      }
    };

    document.querySelectorAll('[data-dpad]').forEach((dpadEl) => {
      dpadEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        window.Sound.unlock();
        try { dpadEl.setPointerCapture(e.pointerId); } catch (_) {}
        activePointers.set(e.pointerId, { type: 'dpad', dpadEl, btn: dpadBtnAt(dpadEl, e.clientX) });
        recomputeTouchState();
      });
      dpadEl.addEventListener('pointermove', (e) => {
        const info = activePointers.get(e.pointerId);
        if (!info || info.type !== 'dpad') return;
        e.preventDefault();
        const nextBtn = dpadBtnAt(info.dpadEl, e.clientX);
        if (nextBtn !== info.btn) {
          info.btn = nextBtn;
          recomputeTouchState();
        }
      });
      dpadEl.addEventListener('pointerup', release);
      dpadEl.addEventListener('pointercancel', release);
      dpadEl.addEventListener('lostpointercapture', release);
    });

    document.querySelectorAll('.action-btn').forEach((btnEl) => {
      const btnName = btnEl.dataset.btn;
      btnEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        window.Sound.unlock();
        try { btnEl.setPointerCapture(e.pointerId); } catch (_) {}
        activePointers.set(e.pointerId, { type: 'btn', btn: btnName });
        recomputeTouchState();
      });
      btnEl.addEventListener('pointerup', release);
      btnEl.addEventListener('pointercancel', release);
      btnEl.addEventListener('lostpointercapture', release);
    });

    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);

    // 安全のためフォーカスが外れたらタッチ解除
    window.addEventListener('blur', () => {
      activePointers.clear();
      keys.left = keys.right = keys.jump = keys.dash = false;
      recomputeTouchState();
    });
  }

  function setupKeyboard() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(code)) {
        e.preventDefault();
      }
      window.Sound.unlock();

      if (code === 'ArrowLeft' || code === 'KeyA') keys.left = true;
      if (code === 'ArrowRight' || code === 'KeyD') keys.right = true;
      if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW' || code === 'KeyX') keys.jump = true;
      if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyZ' || code === 'KeyJ') keys.dash = true;

      if (code === 'KeyP' || code === 'Escape') {
        if (game.mode === 'playing') setPaused(true);
        else if (game.mode === 'paused') setPaused(false);
      }
      if (code === 'Enter') {
        if (game.mode === 'title') startNewGame(selectedStage);
        else if (game.mode === 'paused') setPaused(false);
        else if (game.mode === 'stageclear' || game.mode === 'allclear' || game.mode === 'gameover') handleResultPrimary();
      }
      if (code === 'KeyR' && (game.mode === 'playing' || game.mode === 'paused')) {
        restartStage();
      }
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      if (code === 'ArrowLeft' || code === 'KeyA') keys.left = false;
      if (code === 'ArrowRight' || code === 'KeyD') keys.right = false;
      if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW' || code === 'KeyX') keys.jump = false;
      if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyZ' || code === 'KeyJ') keys.dash = false;
    });
  }

  // ゲーム状態
  let selectedStage = 0;
  let bestScore = parseInt(safeStorageGet('poko_best') || '0', 10) || 0;

  const game = {
    mode: 'title', // title | playing | paused | dying | clearing | stageclear | allclear | gameover
    stageIndex: 0,
    level: null,
    score: 0,
    coins: 0,
    lives: 3,
    timeLeft: 300,
    worldTime: 0,
    camX: 0,
    camY: 0,
    shakeTimer: 0,
    shakeMag: 0,
    hitstop: 0,
    viewW: 800,
    viewH: 480,
    scale: 1,
    dyingTimer: 0,
    clearPhase: 0,
    clearTimer: 0,
    flagDropY: 0,
    castleDoorX: 0,
    player: null,
    enemies: [],
    items: [],
    particles: [],
    popups: [],
    extraClouds: [],
    lifts: [],
  };

  function vibrate(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }

  function createPlayer(spawnX, spawnY) {
    return {
      x: spawnX * T,
      y: spawnY * T, // 足元のY座標
      vx: 0,
      vy: 0,
      w: 32,
      h: 44,
      facing: 1,
      onGround: false,
      coyote: 0,
      big: false,
      invuln: 0,
      starTimer: 0,
      squashX: 1,
      squashY: 1,
      runAnim: 0,
      combo: 0,
      ridingLift: null,
      visible: true,
    };
  }

  function loadStage(index, keepBig = false) {
    const builder = window.LEVEL_BUILDERS[index] || window.LEVEL_BUILDERS[0];
    const level = builder();
    game.stageIndex = index;
    game.level = level;
    game.timeLeft = level.timeLimit;
    game.shakeTimer = 0;
    game.hitstop = 0;
    game.particles = [];
    game.popups = [];
    game.items = [];
    game.clearPhase = 0;
    game.clearTimer = 0;

    const wasBig = keepBig && game.player && game.player.big;
    game.player = createPlayer(level.spawn.x, level.spawn.y);
    game.player.onGround = true;
    if (wasBig) {
      game.player.big = true;
      game.player.h = 54;
      game.player.w = 35;
    }

    // 敵インスタンス生成
    game.enemies = level.enemies.map((e) => ({
      type: e.type,
      x: e.x * T,
      y: e.y * T, // 足元Y
      vx: e.type === 'turtle' ? -68 : -64,
      vy: 0,
      w: e.type === 'turtle' ? 38 : 36,
      h: e.type === 'turtle' ? 38 : 36,
      alive: true,
      squashed: false,
      squashTimer: 0,
      shell: false,
      shellMoving: false,
      facing: -1,
      animPhase: Math.random() * 6,
      activated: false,
      fallingOut: false,
      rot: 0,
    }));

    // 動くリフト
    game.lifts = level.lifts.map((l) => ({
      baseX: l.x * T,
      baseY: l.y * T,
      x: l.x * T,
      y: l.y * T,
      dx: 0,
      dy: 0,
      w: l.w * T,
      h: 18,
      rangeX: l.rangeX * T,
      rangeY: l.rangeY * T,
      speed: l.speed,
      phase: l.phase || 0,
    }));

    // ゴールフラッグ初期位置 (地上5.2タイル上 -> 地上1タイル上まで降りる)
    game.flagDropY = (level.groundRow - 6.8) * T;
    game.castleDoorX = (level.goalX + 6.1) * T;

    // 飾りクラウド
    game.extraClouds = [];
    for (let i = 0; i < 14; i++) {
      game.extraClouds.push({
        x: Math.random() * level.width * T,
        y: (0.8 + Math.random() * 3.4) * T,
        scale: 0.6 + Math.random() * 0.7,
        speed: 8 + Math.random() * 14,
      });
    }

    game.camX = 0;
    updateHud();
  }

  // UI & オーバーレイ制御
  function setMode(mode) {
    game.mode = mode;
    appEl.classList.toggle('mode-title', mode === 'title');
    overlayTitle.classList.toggle('visible', mode === 'title');
    overlayPause.classList.toggle('visible', mode === 'paused');
    overlayResult.classList.toggle('visible', mode === 'stageclear' || mode === 'allclear' || mode === 'gameover');
  }

  function startNewGame(stageIdx) {
    window.Sound.unlock();
    game.score = 0;
    game.coins = 0;
    game.lives = 3;
    loadStage(stageIdx, false);
    setMode('playing');
    window.Sound.startBgm('main');
  }

  function restartStage() {
    window.Sound.unlock();
    loadStage(game.stageIndex, false);
    setMode('playing');
    window.Sound.startBgm('main');
  }

  function setPaused(paused) {
    if (paused && game.mode === 'playing') {
      setMode('paused');
      window.Sound.stopBgm();
    } else if (!paused && game.mode === 'paused') {
      setMode('playing');
      window.Sound.startBgm(game.player.starTimer > 0 ? 'star' : 'main');
    }
  }

  function goToTitle() {
    window.Sound.stopBgm();
    loadStage(selectedStage, false);
    setMode('title');
  }

  function showResult(kind) {
    updateHud();
    if (game.score > bestScore) {
      bestScore = game.score;
      safeStorageSet('poko_best', String(bestScore));
    }
    resultScore.textContent = String(game.score);
    resultBest.textContent = String(bestScore);
    resultCoins.textContent = String(game.coins);

    if (kind === 'stageclear') {
      resultBadge.textContent = `${game.level.id} CLEAR!`;
      resultTitle.textContent = 'ステージクリア！';
      btnResultPrimary.textContent = 'つぎのステージへ ▶';
      setMode('stageclear');
    } else if (kind === 'allclear') {
      resultBadge.textContent = 'ALL CLEAR!!';
      resultTitle.textContent = 'ぜんぶクリア！🎉';
      btnResultPrimary.textContent = 'もういちど遊ぶ ▶';
      setMode('allclear');
    } else {
      resultBadge.textContent = 'GAME OVER';
      resultTitle.textContent = 'ざんねん…';
      btnResultPrimary.textContent = '↺ リトライする';
      setMode('gameover');
    }
  }

  function handleResultPrimary() {
    window.Sound.unlock();
    if (game.mode === 'stageclear') {
      const next = game.stageIndex + 1;
      if (next < window.LEVEL_BUILDERS.length) {
        loadStage(next, true);
        setMode('playing');
        window.Sound.startBgm('main');
      } else {
        startNewGame(0);
      }
    } else if (game.mode === 'allclear') {
      startNewGame(0);
    } else if (game.mode === 'gameover') {
      game.lives = 3;
      game.score = 0;
      loadStage(game.stageIndex, false);
      setMode('playing');
      window.Sound.startBgm('main');
    }
  }

  function updateHud() {
    hudScore.textContent = String(game.score).padStart(6, '0');
    hudCoins.textContent = String(game.coins).padStart(2, '0');
    hudStage.textContent = game.level ? game.level.id : '1-1';
    hudLives.textContent = `×${Math.max(0, game.lives)}`;
    hudTime.textContent = String(Math.max(0, Math.ceil(game.timeLeft)));
  }

  function addScore(pts, x, y, label = null, color = '#fff') {
    game.score += pts;
    if (x !== undefined && y !== undefined) {
      game.popups.push({
        text: label || `+${pts}`,
        x, y, vy: -78,
        life: 0.78, maxLife: 0.78,
        color,
      });
    }
  }

  function addCoin(x, y) {
    game.coins++;
    addScore(100, x, y, '+100', '#ffe45c');
    window.Sound.coin();
    if (game.coins % 100 === 0) {
      game.lives++;
      game.popups.push({ text: '1UP!', x, y: y - 22, vy: -84, life: 1.0, maxLife: 1.0, color: '#6bff7c' });
      window.Sound.oneUp();
    }
  }

  function shake(mag, dur = 0.16) {
    game.shakeMag = Math.max(game.shakeMag, mag);
    game.shakeTimer = Math.max(game.shakeTimer, dur);
  }

  // パーティクル生成
  function spawnDust(x, y, count = 4) {
    for (let i = 0; i < count; i++) {
      game.particles.push({
        kind: 'dust',
        x: x + (Math.random() - 0.5) * 14,
        y: y - 2,
        vx: (Math.random() - 0.5) * 85,
        vy: -25 - Math.random() * 45,
        r: 4 + Math.random() * 4,
        color: '#f7efd9',
        life: 0.34,
        maxLife: 0.34,
        g: 120,
      });
    }
  }

  function spawnSparkles(x, y, color = '#ffeb55', count = 8) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 80 + Math.random() * 110;
      game.particles.push({
        kind: 'star',
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 35,
        r: 5 + Math.random() * 4,
        color,
        life: 0.42 + Math.random() * 0.18,
        maxLife: 0.6,
        g: 320,
      });
    }
  }

  function spawnBrickDebris(tx, ty) {
    const cx = (tx + 0.5) * T;
    const cy = (ty + 0.5) * T;
    const dirs = [[-120, -440], [120, -440], [-75, -310], [75, -310]];
    dirs.forEach(([vx, vy], i) => {
      game.particles.push({
        kind: 'brick',
        x: cx + (i % 2 === 0 ? -10 : 10),
        y: cy + (i < 2 ? -10 : 10),
        vx, vy,
        r: 10,
        rot: Math.random() * 6,
        vrot: (i % 2 === 0 ? -1 : 1) * 9,
        color: '#d9632c',
        life: 1.0,
        maxLife: 1.0,
        g: 1350,
      });
    });
  }

  function spawnConfetti(x, y, count = 34) {
    const colors = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#ffffff', '#ff85a1'];
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.9;
      const spd = 160 + Math.random() * 290;
      game.particles.push({
        kind: 'confetti',
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        r: 6 + Math.random() * 4,
        rot: Math.random() * 6,
        vrot: (Math.random() - 0.5) * 12,
        color: colors[i % colors.length],
        life: 2.0 + Math.random() * 0.8,
        maxLife: 2.8,
        g: 420,
      });
    }
  }

  // タイル・土管 衝突ヘルパー
  function getTile(tx, ty) {
    return game.level.tiles.get(`${tx},${ty}`) || null;
  }

  function isSolidAtTile(tx, ty) {
    if (getTile(tx, ty)) return true;
    for (const p of game.level.pipes) {
      if (tx >= p.x && tx < p.x + p.w && ty >= p.y && ty < p.y + p.h) return true;
    }
    return false;
  }

  function bumpTile(tile) {
    tile.bumpV = -220;
    const tx = tile.x, ty = tile.y;
    const cx = (tx + 0.5) * T;
    const topY = ty * T;

    // ブロック上の敵を吹き飛ばす！
    for (const e of game.enemies) {
      if (!e.alive || e.fallingOut) continue;
      if (Math.abs(e.x - cx) < T * 0.85 && Math.abs(e.y - topY) < 16) {
        e.fallingOut = true;
        e.alive = false;
        e.vy = -380;
        e.vx = (e.x >= cx ? 1 : -1) * 110;
        addScore(200, e.x, e.y - 24);
      }
    }

    if (tile.type === 'question' || (tile.type === 'brick' && tile.content)) {
      if (tile.content === 'coin' || tile.content === 'coin5') {
        // 飛び出すコイン演出
        game.particles.push({
          kind: 'popcoin',
          x: cx,
          y: topY - 10,
          vx: 0,
          vy: -430,
          r: 18,
          life: 0.56,
          maxLife: 0.56,
          g: 1300,
        });
        addCoin(cx, topY - 30);
        tile.hitsLeft--;
        if (tile.hitsLeft <= 0) tile.type = 'solid';
      } else if (tile.content === 'mushroom') {
        window.Sound.spawnItem();
        game.items.push({
          type: 'mushroom',
          x: cx,
          y: topY - 4,
          vx: 105,
          vy: -160,
          w: 36, h: 36,
          rise: T * 0.9,
          dir: 1,
        });
        tile.type = 'solid';
      } else if (tile.content === 'star') {
        window.Sound.spawnItem();
        game.items.push({
          type: 'star',
          x: cx,
          y: topY - 6,
          vx: 135,
          vy: -360,
          w: 36, h: 36,
          rise: T * 0.9,
          dir: 1,
        });
        tile.type = 'solid';
      } else if (tile.content === '1up') {
        window.Sound.spawnItem();
        game.items.push({
          type: '1up',
          x: cx,
          y: topY - 4,
          vx: 100,
          vy: -160,
          w: 36, h: 36,
          rise: T * 0.9,
          dir: 1,
        });
        tile.type = 'solid';
      }
      return;
    }

    if (tile.type === 'brick') {
      if (game.player.big) {
        game.level.tiles.delete(`${tx},${ty}`);
        spawnBrickDebris(tx, ty);
        window.Sound.brickBreak();
        addScore(50);
        shake(4, 0.12);
        vibrate(14);
      } else {
        window.Sound.bump();
      }
    } else {
      window.Sound.bump();
    }
  }

  // 死亡・ダメージ処理
  function hurtPlayer() {
    const p = game.player;
    if (p.invuln > 0 || p.starTimer > 0 || game.mode !== 'playing') return;
    if (p.big) {
      p.big = false;
      p.w = 32;
      p.h = 44;
      p.invuln = 1.9;
      p.squashX = 1.25;
      p.squashY = 0.72;
      shake(6, 0.22);
      window.Sound.hurt();
      vibrate(35);
      spawnSparkles(p.x, p.y - 24, '#ffffff', 8);
      return;
    }
    triggerDeath();
  }

  function triggerDeath() {
    const p = game.player;
    game.mode = 'dying';
    game.dyingTimer = 1.45;
    p.vy = -560;
    p.vx = 0;
    window.Sound.stopBgm();
    window.Sound.hurt();
    shake(7, 0.28);
    vibrate([40, 30, 60]);
  }

  // 物理ステップ
  function updatePlayer(dt) {
    const p = game.player;
    const inp = getInput();

    // ジャンプバッファ
    if (inp.jump && !prevJumpDown) {
      jumpBufferTimer = JUMP_BUFFER;
    }
    prevJumpDown = inp.jump;
    if (jumpBufferTimer > 0) jumpBufferTimer -= dt;
    if (p.onGround) p.coyote = COYOTE_TIME;
    else if (p.coyote > 0) p.coyote -= dt;

    if (p.invuln > 0) p.invuln -= dt;
    if (p.starTimer > 0) {
      p.starTimer -= dt;
      if (Math.random() < 0.35) {
        const hue = ['#ffea47', '#ff6bd6', '#69ffeb', '#ffffff'][Math.floor(Math.random() * 4)];
        spawnSparkles(p.x + (Math.random() - 0.5) * 28, p.y - Math.random() * p.h, hue, 1);
      }
      if (p.starTimer <= 0 && game.mode === 'playing') {
        window.Sound.startBgm('main');
      }
    }

    // 水平加速
    const maxSpd = inp.dash ? DASH_MAX : WALK_MAX;
    const accel = p.onGround ? ACCEL_GROUND : ACCEL_AIR;
    const moveDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);

    if (moveDir !== 0) {
      // 切り返しブレーキ強化でキビキビ操作！
      const turning = p.vx * moveDir < 0;
      const mult = turning ? 1.9 : 1.0;
      p.vx += moveDir * accel * mult * dt;
      if (Math.abs(p.vx) > maxSpd) {
        p.vx += (Math.sign(p.vx) * maxSpd - p.vx) * Math.min(1, dt * 10);
      }
      p.facing = moveDir;
      if (p.onGround && turning && Math.abs(p.vx) > 90) {
        spawnDust(p.x - moveDir * 10, p.y, 1);
      }
    } else if (p.onGround) {
      const dec = FRICTION_GROUND * dt;
      if (Math.abs(p.vx) <= dec) p.vx = 0;
      else p.vx -= Math.sign(p.vx) * dec;
    } else {
      // 空中はわずかな減衰
      p.vx *= Math.pow(0.88, dt * 60);
    }

    // ジャンプ実行（コヨーテ + バッファ）
    if (jumpBufferTimer > 0 && p.coyote > 0) {
      p.vy = JUMP_VEL - (Math.abs(p.vx) > 290 ? 28 : 0);
      p.onGround = false;
      p.coyote = 0;
      jumpBufferTimer = 0;
      p.ridingLift = null;
      p.squashX = 0.78;
      p.squashY = 1.26;
      spawnDust(p.x, p.y, 5);
      window.Sound.jump(p.big);
    }

    // 可変ジャンプ高さの重力
    const g = (p.vy < 0 && inp.jump) ? GRAVITY_HOLD : GRAVITY;
    p.vy = Math.min(980, p.vy + g * dt);

    // 乗っているリフト移動を追従
    if (p.ridingLift) {
      p.x += p.ridingLift.dx;
      p.y += p.ridingLift.dy;
    }

    // 横移動 & 衝突解決
    p.x += p.vx * dt;
    const minWorldX = game.camX + p.w * 0.5 + 2;
    const maxWorldX = game.level.width * T - p.w * 0.5;
    if (p.x < p.w * 0.5) { p.x = p.w * 0.5; p.vx = 0; }
    if (p.x < minWorldX - 80) { /* 左端戻り制限（優しめに緩め） */ }
    if (p.x > maxWorldX) { p.x = maxWorldX; p.vx = 0; }

    const halfW = p.w * 0.5;
    const topY = p.y - p.h + 4;
    const botY = p.y - 3;
    const ty0 = Math.floor(topY / T);
    const ty1 = Math.floor(botY / T);

    if (p.vx > 0) {
      const tx = Math.floor((p.x + halfW) / T);
      for (let ty = ty0; ty <= ty1; ty++) {
        if (isSolidAtTile(tx, ty)) {
          p.x = tx * T - halfW;
          p.vx = 0;
          break;
        }
      }
    } else if (p.vx < 0) {
      const tx = Math.floor((p.x - halfW) / T);
      for (let ty = ty0; ty <= ty1; ty++) {
        if (isSolidAtTile(tx, ty)) {
          p.x = (tx + 1) * T + halfW;
          p.vx = 0;
          break;
        }
      }
    }

    // 縦移動 & 衝突解決
    const wasOnGround = p.onGround;
    p.onGround = false;
    p.ridingLift = null;
    p.y += p.vy * dt;

    const ltx0 = Math.floor((p.x - halfW + 4) / T);
    const ltx1 = Math.floor((p.x + halfW - 4) / T);

    if (p.vy >= 0) {
      const ty = Math.floor(p.y / T);
      for (let tx = ltx0; tx <= ltx1; tx++) {
        if (isSolidAtTile(tx, ty)) {
          if (!wasOnGround && p.vy > 180) {
            p.squashX = 1.24;
            p.squashY = 0.78;
            spawnDust(p.x, ty * T, 4);
          }
          p.y = ty * T;
          p.vy = 0;
          p.onGround = true;
          p.combo = 0;
          break;
        }
      }

      // 動くリフトへの着地
      if (!p.onGround) {
        for (const l of game.lifts) {
          const prevFoot = p.y - p.vy * dt;
          if (
            p.x + halfW > l.x + 2 && p.x - halfW < l.x + l.w - 2 &&
            prevFoot <= l.y + 10 && p.y >= l.y
          ) {
            p.y = l.y;
            p.vy = 0;
            p.onGround = true;
            p.ridingLift = l;
            p.combo = 0;
            break;
          }
        }
      }
    } else {
      // 上昇中: 頭突きブロックチェック + コーナー補正
      const headY = p.y - p.h;
      const ty = Math.floor(headY / T);
      const hitTiles = [];
      for (let tx = ltx0; tx <= ltx1; tx++) {
        if (isSolidAtTile(tx, ty)) hitTiles.push(tx);
      }
      if (hitTiles.length > 0) {
        // もし端1タイルだけ小さく引っかかっていたら横にスッと補正！
        if (hitTiles.length === 1) {
          const hx = hitTiles[0];
          const overlapRight = (p.x + halfW) - hx * T;
          const overlapLeft = (hx + 1) * T - (p.x - halfW);
          if (overlapRight > 0 && overlapRight < CORNER_NUDGE) {
            p.x -= overlapRight + 0.5;
          } else if (overlapLeft > 0 && overlapLeft < CORNER_NUDGE) {
            p.x += overlapLeft + 0.5;
          } else {
            p.y = (ty + 1) * T + p.h;
            p.vy = 40;
            const tile = getTile(hx, ty);
            if (tile) bumpTile(tile);
            else window.Sound.bump();
          }
        } else {
          // 中心に近いタイルを叩く
          let bestTx = hitTiles[0];
          let bestDist = Infinity;
          for (const tx of hitTiles) {
            const dist = Math.abs((tx + 0.5) * T - p.x);
            if (dist < bestDist) { bestDist = dist; bestTx = tx; }
          }
          p.y = (ty + 1) * T + p.h;
          p.vy = 40;
          const tile = getTile(bestTx, ty);
          if (tile) bumpTile(tile);
          else window.Sound.bump();
        }
      }
    }

    // 走りアニメ位相 & 砂煙
    if (p.onGround && Math.abs(p.vx) > 20) {
      p.runAnim += Math.abs(p.vx) * dt * 0.042;
      if (Math.abs(p.vx) > 270 && Math.random() < 0.25) {
        spawnDust(p.x - p.facing * 14, p.y, 1);
      }
    } else if (p.onGround) {
      p.runAnim = 0;
    }

    // スカッシュ＆ストレッチ復元
    p.squashX += (1 - p.squashX) * Math.min(1, dt * 15);
    p.squashY += (1 - p.squashY) * Math.min(1, dt * 15);

    // 落下死
    if (p.y > game.level.rows * T + 120) {
      triggerDeath();
      return;
    }

    // ゴールフラッグ接触チェック
    const goalPx = game.level.goalX * T;
    if (p.x >= goalPx - 12 && p.x <= goalPx + 26 && p.y >= (game.level.groundRow - 8) * T) {
      startStageClearSequence();
    }
  }

  function startStageClearSequence() {
    const p = game.player;
    const groundPx = game.level.groundRow * T;
    const poleTop = (game.level.groundRow - 7.5) * T;
    const ratio = Math.max(0, Math.min(1, 1 - (p.y - poleTop) / (groundPx - poleTop)));
    const bonus = ratio > 0.75 ? 2000 : ratio > 0.45 ? 1000 : ratio > 0.2 ? 500 : 200;
    addScore(bonus, p.x, p.y - 54, `+${bonus}`, '#ffe45c');
    // タイムボーナス
    const tBonus = Math.ceil(game.timeLeft) * 10;
    if (tBonus > 0) addScore(tBonus, p.x + 20, p.y - 84, `TIME +${tBonus}`, '#9af5ff');

    game.mode = 'clearing';
    game.clearPhase = 0;
    game.clearTimer = 0;
    p.x = game.level.goalX * T - 10;
    p.vx = 0;
    p.vy = 0;
    p.facing = 1;
    window.Sound.stopBgm();
    window.Sound.flag();
    spawnSparkles(game.level.goalX * T, p.y - 24, '#ffe45c', 14);
  }

  function updateClearSequence(dt) {
    const p = game.player;
    const groundPx = game.level.groundRow * T;
    const poleBot = groundPx - T * 0.9;
    game.clearTimer += dt;

    if (game.clearPhase === 0) {
      // 旗とヒーローがスルスル降りる
      game.flagDropY = Math.min(poleBot, game.flagDropY + 260 * dt);
      p.y = Math.min(groundPx, p.y + 240 * dt);
      if (p.y >= groundPx && game.flagDropY >= poleBot) {
        game.clearPhase = 1;
        game.clearTimer = 0;
        window.Sound.stageClear();
        spawnConfetti(game.castleDoorX, groundPx - 120, 46);
      }
    } else if (game.clearPhase === 1) {
      // お城のドアまでトコトコ歩く
      p.x += 135 * dt;
      p.runAnim += 135 * dt * 0.045;
      p.y = groundPx;
      p.onGround = true;
      if (p.x >= game.castleDoorX) {
        p.visible = false;
        game.clearPhase = 2;
        game.clearTimer = 0;
        spawnConfetti(game.castleDoorX, groundPx - 140, 36);
      }
    } else if (game.clearPhase === 2) {
      if (game.clearTimer > 1.35) {
        const isLast = game.stageIndex >= window.LEVEL_BUILDERS.length - 1;
        showResult(isLast ? 'allclear' : 'stageclear');
      }
    }
  }

  // 敵更新
  function updateEnemies(dt) {
    const p = game.player;
    const activeLeft = game.camX - T * 3;
    const activeRight = game.camX + (game.viewW / game.scale) + T * 4;

    for (const e of game.enemies) {
      if (e.fallingOut) {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vy += 1200 * dt;
        e.rot += 8 * dt;
        continue;
      }
      if (!e.alive) {
        if (e.squashed) e.squashTimer -= dt;
        continue;
      }
      if (!e.activated) {
        if (e.x >= activeLeft && e.x <= activeRight) e.activated = true;
        else continue;
      }

      e.animPhase += dt * (e.shellMoving ? 14 : 6);
      e.vy = Math.min(900, e.vy + GRAVITY * dt);

      // 横移動
      const spd = e.shell ? (e.shellMoving ? e.vx : 0) : e.vx;
      e.x += spd * dt;
      const hw = e.w * 0.45;
      const checkRow = Math.floor((e.y - e.h * 0.5) / T);
      if (spd > 0) {
        const tx = Math.floor((e.x + hw) / T);
        if (isSolidAtTile(tx, checkRow)) {
          e.x = tx * T - hw;
          e.vx = -Math.abs(e.vx);
          if (e.shellMoving) { window.Sound.bump(); shake(2, 0.06); }
        }
      } else if (spd < 0) {
        const tx = Math.floor((e.x - hw) / T);
        if (isSolidAtTile(tx, checkRow)) {
          e.x = (tx + 1) * T + hw;
          e.vx = Math.abs(e.vx);
          if (e.shellMoving) { window.Sound.bump(); shake(2, 0.06); }
        }
      }
      if (spd !== 0) e.facing = Math.sign(spd);

      // 縦移動
      e.y += e.vy * dt;
      const footTy = Math.floor(e.y / T);
      const ltx = Math.floor((e.x - hw + 4) / T);
      const rtx = Math.floor((e.x + hw - 4) / T);
      if (e.vy >= 0 && (isSolidAtTile(ltx, footTy) || isSolidAtTile(rtx, footTy))) {
        e.y = footTy * T;
        e.vy = 0;
      }

      // 穴落ち
      if (e.y > game.level.rows * T + 120) {
        e.alive = false;
        continue;
      }

      // 高速甲羅で他の敵を一掃！
      if (e.shell && e.shellMoving) {
        for (const other of game.enemies) {
          if (other === e || !other.alive || other.fallingOut) continue;
          if (Math.abs(e.x - other.x) < 34 && Math.abs(e.y - other.y) < 36) {
            other.fallingOut = true;
            other.alive = false;
            other.vy = -380;
            other.vx = Math.sign(e.vx) * 140;
            addScore(400, other.x, other.y - 30, '+400', '#ffe45c');
            window.Sound.kick();
            spawnSparkles(other.x, other.y - 20, '#fff275', 8);
            shake(3, 0.08);
          }
        }
      }

      // プレイヤーとの接触判定
      if (game.mode !== 'playing') continue;
      const dx = Math.abs(p.x - e.x);
      const dyBot = p.y - (e.y - e.h);
      const dyTop = e.y - (p.y - p.h);
      if (dx < (p.w + e.w) * 0.42 && dyBot > 0 && dyTop > 0) {
        // スター無敵で吹っ飛ばし！
        if (p.starTimer > 0) {
          e.fallingOut = true;
          e.alive = false;
          e.vy = -420;
          e.vx = (e.x >= p.x ? 1 : -1) * 180;
          addScore(400, e.x, e.y - 30, '+400', '#ffe45c');
          window.Sound.kick();
          spawnSparkles(e.x, e.y - 18, '#ffea47', 10);
          shake(3.5, 0.08);
          vibrate(14);
          continue;
        }

        // 止まっている甲羅は蹴って発射！
        if (e.shell && !e.shellMoving) {
          const dir = p.x < e.x ? 1 : -1;
          e.shellMoving = true;
          e.vx = dir * 410;
          e.x += dir * 10;
          addScore(200, e.x, e.y - 28);
          window.Sound.kick();
          spawnSparkles(e.x, e.y - 16, '#fff', 5);
          if (p.vy > 0 && p.y < e.y - 8) p.vy = -380;
          continue;
        }

        // 踏みつけ判定（上から落ちてくる・足が敵中心より上）
        const isStomp = p.vy > 20 && (p.y - p.vy * FIXED_DT) <= (e.y - e.h * 0.35);
        if (isStomp) {
          p.vy = getInput().jump ? -540 : -390;
          p.squashX = 1.2;
          p.squashY = 0.82;
          game.hitstop = 0.04;
          p.combo++;
          const ptsTable = [200, 400, 800, 1600];
          const pts = ptsTable[Math.min(p.combo - 1, ptsTable.length - 1)];
          if (p.combo >= 5) {
            game.lives++;
            addScore(0, e.x, e.y - 34, '1UP!', '#6bff7c');
            window.Sound.oneUp();
          } else {
            addScore(pts, e.x, e.y - 30, `+${pts}`, '#fff');
            window.Sound.stomp(p.combo - 1);
          }
          vibrate(16);
          spawnSparkles(e.x, e.y - e.h * 0.6, '#fff6a1', 6);

          if (e.type === 'mushroom') {
            e.alive = false;
            e.squashed = true;
            e.squashTimer = 0.48;
          } else if (e.type === 'turtle') {
            if (!e.shell) {
              e.shell = true;
              e.shellMoving = false;
              e.h = 30;
              e.vx = 0;
            } else {
              e.shellMoving = false;
              e.vx = 0;
            }
          }
        } else {
          hurtPlayer();
        }
      }
    }
  }

  // アイテム更新（キノコ・スター・1UP）
  function updateItems(dt) {
    const p = game.player;
    for (let i = game.items.length - 1; i >= 0; i--) {
      const it = game.items[i];
      if (it.rise > 0) {
        const step = Math.min(it.rise, 120 * dt);
        it.y -= step;
        it.rise -= step;
        continue;
      }
      it.vy = Math.min(820, it.vy + (it.type === 'star' ? 1250 : GRAVITY) * dt);
      it.x += it.vx * dt;
      const hw = it.w * 0.42;
      const midTy = Math.floor((it.y - it.h * 0.5) / T);
      if (it.vx > 0 && isSolidAtTile(Math.floor((it.x + hw) / T), midTy)) {
        it.vx = -Math.abs(it.vx);
      } else if (it.vx < 0 && isSolidAtTile(Math.floor((it.x - hw) / T), midTy)) {
        it.vx = Math.abs(it.vx);
      }
      it.y += it.vy * dt;
      const footTy = Math.floor(it.y / T);
      if (it.vy >= 0 && isSolidAtTile(Math.floor(it.x / T), footTy)) {
        it.y = footTy * T;
        it.vy = it.type === 'star' ? -470 : 0;
      }

      if (it.y > game.level.rows * T + 100) {
        game.items.splice(i, 1);
        continue;
      }

      // 取得判定
      if (game.mode === 'playing' && Math.abs(p.x - it.x) < 34 && Math.abs((p.y - p.h * 0.5) - (it.y - it.h * 0.5)) < 38) {
        if (it.type === 'mushroom') {
          if (!p.big) {
            p.big = true;
            p.w = 35;
            p.h = 54;
            p.squashX = 1.25;
            p.squashY = 1.25;
          }
          addScore(1000, it.x, it.y - 26, 'POWER UP!', '#ff9d5c');
          window.Sound.powerUp();
          spawnSparkles(p.x, p.y - 26, '#ffea47', 12);
          vibrate(25);
        } else if (it.type === 'star') {
          p.starTimer = 10.0;
          addScore(1000, it.x, it.y - 26, 'STAR!!', '#fff275');
          window.Sound.powerUp();
          window.Sound.startBgm('star');
          spawnSparkles(p.x, p.y - 26, '#fff275', 16);
          vibrate([20, 20, 30]);
        } else if (it.type === '1up') {
          game.lives++;
          addScore(0, it.x, it.y - 26, '1UP!', '#6bff7c');
          window.Sound.oneUp();
          spawnSparkles(it.x, it.y - 20, '#6bff7c', 12);
        }
        game.items.splice(i, 1);
      }
    }
  }

  // 空中コイン取得
  function updateCoins() {
    if (game.mode !== 'playing') return;
    const p = game.player;
    const pcx = p.x;
    const pcy = p.y - p.h * 0.5;
    for (const c of game.level.coins) {
      if (c.collected) continue;
      const cx = (c.x + 0.5) * T;
      const cy = (c.y + 0.5) * T;
      if (Math.abs(pcx - cx) < 30 && Math.abs(pcy - cy) < 34) {
        c.collected = true;
        addCoin(cx, cy - 16);
        spawnSparkles(cx, cy, '#ffe45c', 6);
      }
    }
  }

  // 動くリフト更新
  function updateLifts(dt) {
    for (const l of game.lifts) {
      const ox = l.x, oy = l.y;
      l.phase += dt * l.speed;
      l.x = l.baseX + Math.sin(l.phase) * l.rangeX;
      l.y = l.baseY + Math.cos(l.phase) * l.rangeY;
      l.dx = l.x - ox;
      l.dy = l.y - oy;
    }
  }

  // ブロックバンプアニメ
  function updateTiles(dt) {
    for (const tile of game.level.tiles.values()) {
      if (tile.bump !== 0 || tile.bumpV !== 0) {
        tile.bump += tile.bumpV * dt;
        tile.bumpV += 1900 * dt;
        if (tile.bump >= 0) {
          tile.bump = 0;
          tile.bumpV = 0;
        }
      }
    }
  }

  function updateParticles(dt) {
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const pt = game.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        game.particles.splice(i, 1);
        continue;
      }
      pt.x += (pt.vx || 0) * dt;
      pt.y += (pt.vy || 0) * dt;
      pt.vy = (pt.vy || 0) + (pt.g || 0) * dt;
      if (pt.vrot) pt.rot += pt.vrot * dt;
    }
    for (let i = game.popups.length - 1; i >= 0; i--) {
      const pp = game.popups[i];
      pp.life -= dt;
      pp.y += pp.vy * dt;
      pp.vy *= 0.94;
      if (pp.life <= 0) game.popups.splice(i, 1);
    }
    for (const cl of game.extraClouds) {
      cl.x -= cl.speed * dt;
      if (cl.x < -160) cl.x = game.level.width * T + 120;
    }
  }

  // カメラ追従 & スケーリング
  function resizeCanvas() {
    const rect = stageWrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    game.viewW = Math.max(300, Math.round(rect.width));
    game.viewH = Math.max(240, Math.round(rect.height));
    canvas.width = Math.round(game.viewW * dpr);
    canvas.height = Math.round(game.viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 縦持ち・横持ち問わず見やすいズームを自動算出！
    const isPortrait = game.viewH > game.viewW;
    if (isPortrait) {
      // 縦持ちは先がよく見えるよう横10.2タイル程度を確保
      game.scale = Math.min(game.viewH / (12.0 * T), game.viewW / (10.2 * T));
    } else {
      game.scale = game.viewH / (11.8 * T);
    }
  }

  function updateCamera(dt) {
    const worldViewW = game.viewW / game.scale;
    const worldW = game.level.width * T;
    const lookAhead = game.player.facing > 0 ? worldViewW * 0.36 : worldViewW * 0.44;
    const desired = Math.max(0, Math.min(worldW - worldViewW, game.player.x - lookAhead));
    game.camX += (desired - game.camX) * Math.min(1, dt * 8.5);
    // 地面が常に画面下に気持ちよく収まる
    const worldViewH = game.viewH / game.scale;
    game.camY = (game.level.rows * T) - worldViewH;
  }

  // 描画ステップ
  function drawBackground() {
    const w = game.viewW, h = game.viewH;
    const theme = game.level.theme;

    // 空のグラデーションベース
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (theme === 'sunset') {
      skyGrad.addColorStop(0, '#f37d5c');
      skyGrad.addColorStop(0.55, '#ffc278');
      skyGrad.addColorStop(1, '#ffe6a8');
    } else if (theme === 'sky') {
      skyGrad.addColorStop(0, '#2a96eb');
      skyGrad.addColorStop(0.65, '#89dbff');
      skyGrad.addColorStop(1, '#e2f7ff');
    } else {
      skyGrad.addColorStop(0, '#3ca9f7');
      skyGrad.addColorStop(0.65, '#9ce0ff');
      skyGrad.addColorStop(1, '#d9f4ff');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // 生成背景パノラマを Ping-Pong ミラータイリング（継ぎ目ゼロ！）
    const bg = assets.bg;
    if (hasImg(bg)) {
      const tileH = Math.max(h * 1.04, 380);
      const tileW = Math.ceil(tileH * (bg.naturalWidth / bg.naturalHeight));
      const parallaxX = Math.floor(game.camX * game.scale * 0.28);
      const startTile = Math.floor(parallaxX / tileW);
      const offsetY = Math.floor(h - tileH);
      const count = Math.ceil(w / tileW) + 3;

      ctx.save();

      for (let i = 0; i < count; i++) {
        const idx = startTile + i;
        const dx = idx * tileW - parallaxX;
        const flip = Math.abs(idx) % 2 === 1;
        ctx.save();
        if (flip) {
          ctx.translate(dx + tileW, offsetY);
          ctx.scale(-1, 1);
          ctx.drawImage(bg, 0, 0, tileW, tileH);
        } else {
          ctx.drawImage(bg, dx, offsetY, tileW, tileH);
        }
        ctx.restore();
      }
      ctx.restore();

      if (theme === 'sunset') {
        const tint = ctx.createLinearGradient(0, 0, 0, h);
        tint.addColorStop(0, 'rgba(255, 118, 52, 0.36)');
        tint.addColorStop(0.55, 'rgba(255, 178, 86, 0.22)');
        tint.addColorStop(1, 'rgba(255, 210, 120, 0.14)');
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, w, h);
      }
    }
  }

  function drawPipe(p) {
    const x = p.x * T;
    const y = p.y * T;
    const w = p.w * T;
    const h = p.h * T;
    const rimH = 26;
    const bodyInset = 7;

    // 胴体
    const bx = x + bodyInset;
    const bw = w - bodyInset * 2;
    const by = y + rimH - 2;
    const bh = h - rimH + 2;
    const bgGrad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    bgGrad.addColorStop(0, '#1f6e28');
    bgGrad.addColorStop(0.16, '#5cd64b');
    bgGrad.addColorStop(0.32, '#a7ff70');
    bgGrad.addColorStop(0.55, '#33b53e');
    bgGrad.addColorStop(0.84, '#1d7527');
    bgGrad.addColorStop(1, '#154d1b');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#193617';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(bx, by, bw, bh);

    // リム下の落ち影
    ctx.fillStyle = 'rgba(18, 48, 16, 0.32)';
    ctx.fillRect(bx + 2, by + 1, bw - 4, 8);

    // リム（上口）
    const rGrad = ctx.createLinearGradient(x, 0, x + w, 0);
    rGrad.addColorStop(0, '#1f6e28');
    rGrad.addColorStop(0.15, '#66e055');
    rGrad.addColorStop(0.3, '#b8ff85');
    rGrad.addColorStop(0.58, '#36ba42');
    rGrad.addColorStop(0.86, '#1f7a29');
    rGrad.addColorStop(1, '#144d1b');
    ctx.fillStyle = rGrad;
    roundRect(ctx, x, y, w, rimH, 6);
    ctx.fill();
    ctx.strokeStyle = '#193617';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // ハイライトライン
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillRect(bx + 12, by + 10, 6, Math.max(0, bh - 12));
    ctx.fillRect(x + 14, y + 4, 8, rimH - 8);
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function drawGoal() {
    const level = game.level;
    const gx = level.goalX * T;
    const groundY = level.groundRow * T;
    const poleTopY = (level.groundRow - 7.5) * T;

    // ゴールのお城（先に描いて奥に配置）
    const castle = assets.goal_castle;
    const castleW = T * 4.4;
    const castleH = T * 4.4;
    const castleX = gx + T * 3.9;
    if (hasImg(castle)) {
      ctx.drawImage(castle, castleX, groundY - castleH + 6, castleW, castleH);
    }

    // ゴール台座ブロック
    if (hasImg(assets.tile_used)) {
      ctx.drawImage(assets.tile_used, gx - T * 0.5, groundY - T * 0.92, T, T * 0.92);
    }

    // ポール支柱
    const pGrad = ctx.createLinearGradient(gx - 5, 0, gx + 5, 0);
    pGrad.addColorStop(0, '#c28b1d');
    pGrad.addColorStop(0.35, '#fff3a8');
    pGrad.addColorStop(0.75, '#f2b72b');
    pGrad.addColorStop(1, '#9c680b');
    ctx.fillStyle = pGrad;
    ctx.fillRect(gx - 5, poleTopY, 10, groundY - T * 0.85 - poleTopY);
    ctx.strokeStyle = '#3b2314';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(gx - 5, poleTopY, 10, groundY - T * 0.85 - poleTopY);

    // ゴール旗
    const flagImg = assets.goal_flag;
    if (hasImg(flagImg)) {
      const wave = Math.sin(game.worldTime * 5) * 3;
      ctx.drawImage(flagImg, gx + 2, game.flagDropY + wave * 0.3, T * 1.32, T * 1.05);
    }

    // 頂上の黄金ボール
    ctx.beginPath();
    ctx.arc(gx, poleTopY - 4, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#ffd54a';
    ctx.fill();
    ctx.strokeStyle = '#3b2314';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx - 4, poleTopY - 8, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fill();
  }

  function drawHero() {
    const p = game.player;
    if (!p.visible) return;
    if (p.invuln > 0 && Math.floor(p.invuln * 16) % 2 === 0 && game.mode === 'playing') return;

    const bob = p.onGround && Math.abs(p.vx) > 25 ? Math.abs(Math.sin(p.runAnim * 2.2)) * 4.5 : 0;
    const breath = p.onGround && Math.abs(p.vx) <= 25 ? Math.sin(game.worldTime * 4) * 0.018 : 0;

    // どのスプライトを使うか
    let spr = assets.hero_idle;
    if (!p.onGround || game.mode === 'dying') {
      spr = assets.hero_jump;
    } else if (Math.abs(p.vx) > 22 || (game.mode === 'clearing' && game.clearPhase === 1)) {
      spr = Math.floor(p.runAnim) % 2 === 0 ? assets.hero_run1 : assets.hero_idle;
    }

    const drawSize = p.big ? 68 : 56;
    ctx.save();
    ctx.translate(p.x, p.y - bob);

    // 地面の薄い影（接触感がぐっと良くなる！）
    if (p.onGround) {
      ctx.fillStyle = 'rgba(40, 28, 12, 0.25)';
      ctx.beginPath();
      ctx.ellipse(0, bob - 1, drawSize * 0.28, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // スター無敵オーラ
    if (p.starTimer > 0) {
      const hue = (game.worldTime * 420) % 360;
      ctx.save();
      ctx.globalAlpha = 0.48;
      ctx.fillStyle = `hsl(${hue}, 100%, 62%)`;
      ctx.beginPath();
      ctx.arc(0, -drawSize * 0.45, drawSize * 0.56, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (p.big) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#ffd54a';
      ctx.beginPath();
      ctx.arc(0, -drawSize * 0.46, drawSize * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const tilt = p.onGround ? (p.vx / DASH_MAX) * 0.1 : (p.vy < 0 ? -0.05 : 0.06) * p.facing;
    ctx.rotate(tilt);
    ctx.scale(p.facing * (p.squashX + breath * 0.5), p.squashY + breath);

    if (hasImg(spr)) {
      ctx.drawImage(spr, -drawSize * 0.5, -drawSize + 4, drawSize, drawSize);
    } else {
      ctx.fillStyle = '#ff5851';
      ctx.fillRect(-16, -44, 32, 44);
    }
    ctx.restore();
  }

  function drawWorld() {
    const viewLeft = game.camX - T * 2;
    const viewRight = game.camX + game.viewW / game.scale + T * 2;

    ctx.save();
    ctx.scale(game.scale, game.scale);

    // 画面シェイク
    let sx = 0, sy = 0;
    if (game.shakeTimer > 0) {
      sx = (Math.random() - 0.5) * 2 * game.shakeMag;
      sy = (Math.random() - 0.5) * 2 * game.shakeMag;
    }
    ctx.translate(-Math.round(game.camX) + sx, -Math.round(game.camY) + sy);

    // 追加のふわふわ雲
    for (const cl of game.extraClouds) {
      if (cl.x < viewLeft - 120 || cl.x > viewRight + 120) continue;
      ctx.save();
      ctx.translate(cl.x, cl.y);
      ctx.scale(cl.scale, cl.scale);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.arc(24, -8, 28, 0, Math.PI * 2);
      ctx.arc(52, 0, 22, 0, Math.PI * 2);
      ctx.arc(26, 8, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // ゴールフラッグ & お城
    drawGoal();

    // 地面の下の余白を土の色で埋める（unused変数を整理）

    // タイル描画
    for (const tile of game.level.tiles.values()) {
      const px = tile.x * T;
      if (px + T < viewLeft || px > viewRight) continue;
      const py = tile.y * T + tile.bump;

      if (tile.type === 'ground') {
        // 下の土タイルとサブピクセル隙間が出ないよう先に土色でわずかにオーバーラップ
        ctx.fillStyle = '#733b1b';
        ctx.fillRect(px - 0.5, py + T * 0.55, T + 1.5, T * 0.52);
        safeDraw(assets.tile_ground, px - 0.5, py, T + 1.0, T + 1.5, '#4fb345');
      } else if (tile.type === 'dirt') {
        ctx.fillStyle = '#6f3819';
        ctx.fillRect(px - 0.5, py - 1, T + 1.5, T + (tile.y === game.level.rows - 1 ? 26 : 3));
        ctx.save();
        if (tile.x % 2 === 1) {
          ctx.translate(px + T, py);
          ctx.scale(-1, 1);
          safeDraw(assets.tile_dirt, -0.5, -1, T + 1.2, T + 2.5);
        } else {
          safeDraw(assets.tile_dirt, px - 0.5, py - 1, T + 1.2, T + 2.5);
        }
        ctx.restore();
        // 最下行なら画面下端まで土を延ばす
        if (tile.y === game.level.rows - 1) {
          safeDraw(assets.tile_dirt, px - 0.5, py + T - 1, T + 1.2, T + 4);
        }
      } else if (tile.type === 'brick') {
        safeDraw(assets.tile_brick, px, py, T, T, '#d9632c');
      } else if (tile.type === 'question') {
        const pulse = 1 + Math.sin(game.worldTime * 5 + tile.x) * 0.035;
        ctx.save();
        ctx.translate(px + T / 2, py + T / 2);
        ctx.scale(pulse, pulse);
        safeDraw(assets.tile_question, -T / 2, -T / 2, T, T, '#ffbe26');
        ctx.restore();
      } else if (tile.type === 'solid') {
        safeDraw(assets.tile_used, px, py, T, T, '#8f5f3c');
      }
    }

    // 土管描画
    for (const p of game.level.pipes) {
      if ((p.x + p.w) * T < viewLeft || p.x * T > viewRight) continue;
      drawPipe(p);
    }

    // 動くリフト描画
    for (const l of game.lifts) {
      if (l.x + l.w < viewLeft || l.x > viewRight) continue;
      ctx.save();
      const lGrad = ctx.createLinearGradient(0, l.y, 0, l.y + l.h);
      lGrad.addColorStop(0, '#ffe082');
      lGrad.addColorStop(0.45, '#ff9800');
      lGrad.addColorStop(1, '#c65d00');
      ctx.fillStyle = lGrad;
      roundRect(ctx, l.x, l.y, l.w, l.h, 8);
      ctx.fill();
      ctx.strokeStyle = '#3b2314';
      ctx.lineWidth = 3;
      ctx.stroke();
      // リベット
      ctx.fillStyle = '#fff5cc';
      ctx.beginPath();
      ctx.arc(l.x + 12, l.y + l.h * 0.5, 3, 0, Math.PI * 2);
      ctx.arc(l.x + l.w - 12, l.y + l.h * 0.5, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 空中コイン描画
    for (const c of game.level.coins) {
      if (c.collected) continue;
      const cx = (c.x + 0.5) * T;
      if (cx < viewLeft || cx > viewRight) continue;
      const cy = (c.y + 0.5) * T + Math.sin(game.worldTime * 4.5 + c.phase) * 5;
      const spin = 0.72 + Math.abs(Math.cos(game.worldTime * 4 + c.phase)) * 0.28;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(spin, 1);
      safeDraw(assets.coin, -20, -20, 40, 40, '#ffd54a');
      ctx.restore();
    }

    // 出現アイテム描画
    for (const it of game.items) {
      ctx.save();
      ctx.translate(it.x, it.y);
      const img = it.type === 'star' ? assets.star : assets.power_mushroom;
      if (it.type === '1up') {
        ctx.filter = 'hue-rotate(115deg) saturate(1.2)';
      }
      if (it.type === 'star') {
        ctx.rotate(Math.sin(game.worldTime * 8) * 0.14);
      }
      safeDraw(img, -23, -44, 46, 46, it.type === 'star' ? '#ffe45c' : '#ff5851');
      ctx.restore();
    }

    // 敵描画
    for (const e of game.enemies) {
      if (e.x < viewLeft - 60 || e.x > viewRight + 60) continue;
      if (!e.alive && !e.squashed && !e.fallingOut) continue;
      if (e.squashed && e.squashTimer <= 0) continue;

      ctx.save();
      ctx.translate(e.x, e.y);

      if (e.fallingOut) {
        ctx.translate(0, -e.h * 0.5);
        ctx.rotate(e.rot);
        ctx.scale(1, -1);
        ctx.translate(0, e.h * 0.5);
      }

      if (e.type === 'mushroom') {
        const spr = Math.floor(e.animPhase) % 2 === 0 ? assets.mushroom_1 : assets.mushroom_2;
        if (e.squashed) {
          ctx.scale(1.28, 0.34);
          ctx.globalAlpha = Math.max(0.25, e.squashTimer / 0.48);
        } else {
          const wob = Math.sin(e.animPhase * 1.5) * 0.05;
          ctx.rotate(wob);
          ctx.scale(e.facing < 0 ? 1 : -1, 1);
        }
        safeDraw(spr, -25, -46, 50, 50, '#8c4b22');
      } else {
        const spr = e.shell ? assets.turtle_shell : assets.turtle_walk;
        ctx.scale(e.facing < 0 ? 1 : -1, 1);
        if (e.shellMoving) {
          ctx.rotate(Math.sin(e.animPhase * 2) * 0.09);
        }
        safeDraw(spr, -26, e.shell ? -40 : -46, 52, e.shell ? 44 : 50, '#2ea44f');
      }
      ctx.restore();
    }

    // ヒーロー描画
    drawHero();

    // パーティクル描画
    for (const pt of game.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (pt.kind === 'dust') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r * (1.2 - alpha * 0.4), 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'star') {
        ctx.fillStyle = pt.color;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.life * 8);
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a = (k * 4 * Math.PI) / 5 - Math.PI / 2;
          const r = pt.r;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
      } else if (pt.kind === 'brick') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.fillStyle = '#d9632c';
        ctx.strokeStyle = '#3b2314';
        ctx.lineWidth = 2;
        ctx.fillRect(-pt.r * 0.6, -pt.r * 0.6, pt.r * 1.2, pt.r * 1.2);
        ctx.strokeRect(-pt.r * 0.6, -pt.r * 0.6, pt.r * 1.2, pt.r * 1.2);
      } else if (pt.kind === 'popcoin') {
        safeDraw(assets.coin, pt.x - 18, pt.y - 18, 36, 36, '#ffd54a');
      } else if (pt.kind === 'confetti') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.r * 0.5, -pt.r * 0.3, pt.r, pt.r * 0.6);
      }
      ctx.restore();
    }

    // スコアポップアップ
    for (const pp of game.popups) {
      const alpha = Math.max(0, pp.life / pp.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '900 18px "Hiragino Maru Gothic ProN", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#3b2314';
      ctx.strokeText(pp.text, pp.x, pp.y);
      ctx.fillStyle = pp.color;
      ctx.fillText(pp.text, pp.x, pp.y);
      ctx.restore();
    }

    ctx.restore();
  }

  // メインループ（固定タイムステップ）
  let lastTs = 0;
  let accum = 0;
  let hudTick = 0;

  function step(dt) {
    game.worldTime += dt;
    if (game.shakeTimer > 0) game.shakeTimer = Math.max(0, game.shakeTimer - dt);

    if (game.mode === 'title') {
      updateLifts(dt);
      updateParticles(dt);
      // タイトルではヒーローと敵が生きているように軽く演出
      game.camX = Math.sin(game.worldTime * 0.14) * 32 + 32;
      const worldViewH = game.viewH / game.scale;
      game.camY = (game.level.rows * T) - worldViewH;
      return;
    }

    if (game.mode === 'paused' || game.mode === 'stageclear' || game.mode === 'allclear' || game.mode === 'gameover') {
      updateParticles(dt);
      return;
    }

    if (game.hitstop > 0) {
      game.hitstop -= dt;
      updateParticles(dt);
      return;
    }

    if (game.mode === 'dying') {
      game.dyingTimer -= dt;
      game.player.y += game.player.vy * dt;
      game.player.vy += 1600 * dt;
      updateParticles(dt);
      if (game.dyingTimer <= 0) {
        game.lives--;
        if (game.lives <= 0) {
          window.Sound.gameOver();
          showResult('gameover');
        } else {
          loadStage(game.stageIndex, false);
          setMode('playing');
          window.Sound.startBgm('main');
        }
      }
      return;
    }

    if (game.mode === 'clearing') {
      updateClearSequence(dt);
      updateParticles(dt);
      updateCamera(dt);
      hudTick += dt;
      if (hudTick > 0.08) { hudTick = 0; updateHud(); }
      return;
    }

    // playing
    game.timeLeft -= dt;
    if (game.timeLeft <= 0) {
      game.timeLeft = 0;
      triggerDeath();
      return;
    }

    updateLifts(dt);
    updateTiles(dt);
    updatePlayer(dt);
    updateEnemies(dt);
    updateItems(dt);
    updateCoins();
    updateParticles(dt);
    updateCamera(dt);

    hudTick += dt;
    if (hudTick >= 0.08) {
      hudTick = 0;
      updateHud();
    }
  }

  function render() {
    if (!game.level) return;
    drawBackground();
    drawWorld();
  }

  function loop(ts) {
    if (!lastTs) lastTs = ts;
    const rawDt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    accum += rawDt;
    while (accum >= FIXED_DT) {
      step(FIXED_DT);
      accum -= FIXED_DT;
    }
    render();
    requestAnimationFrame(loop);
  }

  // UIイベントバインド
  function bindUI() {
    document.querySelectorAll('.stage-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        window.Sound.unlock();
        selectedStage = parseInt(chip.dataset.stage, 10) || 0;
        document.querySelectorAll('.stage-chip').forEach((c) => c.classList.toggle('active', c === chip));
        loadStage(selectedStage, false);
      });
    });

    document.getElementById('btn-start').addEventListener('click', () => startNewGame(selectedStage));
    document.getElementById('btn-resume').addEventListener('click', () => setPaused(false));
    document.getElementById('btn-restart').addEventListener('click', restartStage);
    document.getElementById('btn-to-title').addEventListener('click', goToTitle);
    btnResultPrimary.addEventListener('click', handleResultPrimary);
    document.getElementById('btn-result-title').addEventListener('click', goToTitle);

    btnPause.addEventListener('click', () => {
      window.Sound.unlock();
      if (game.mode === 'playing') setPaused(true);
      else if (game.mode === 'paused') setPaused(false);
    });

    const SVG_SOUND_ON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9.5 9.5 0 0 1 0 13"/></svg>';
    const SVG_SOUND_OFF = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
    const syncMuteIcon = () => { btnMute.innerHTML = window.Sound.muted ? SVG_SOUND_OFF : SVG_SOUND_ON; };
    syncMuteIcon();
    btnMute.addEventListener('click', () => {
      window.Sound.toggleMute();
      syncMuteIcon();
    });

    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 120));
    setupTouchControls();
    setupKeyboard();
  }

  // デバッグ・検証用の読み取り専用ビュー
  Object.defineProperty(window, '__POKO__', {
    get() {
      return {
        mode: game.mode,
        stage: game.level ? game.level.id : null,
        score: game.score,
        coins: game.coins,
        lives: game.lives,
        x: game.player ? Math.round(game.player.x) : 0,
        y: game.player ? Math.round(game.player.y) : 0,
        big: game.player ? game.player.big : false,
        onGround: game.player ? game.player.onGround : false,
        assetsReady,
      };
    },
  });

  // 起動（画像ロード中でも即操作可能・エラー耐性あり）
  function boot() {
    try {
      bindUI();
      resizeCanvas();
      loadStage(0, false);
      setMode('title');
      requestAnimationFrame(loop);
      loadAllAssets().then(() => {
        resizeCanvas();
      });
    } catch (err) {
      console.error('POKO RUN boot failed:', err);
      const card = document.querySelector('.title-card');
      if (card) {
        const msg = document.createElement('p');
        msg.style.cssText = 'color:#c72c2a;font-size:12px;font-weight:700;margin-top:8px;';
        msg.textContent = '起動エラー: ' + (err && err.message ? err.message : String(err));
        card.appendChild(msg);
      }
    }
  }

  boot();
})();
