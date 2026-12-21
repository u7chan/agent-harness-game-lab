(() => {
  'use strict';

  // --- Spec Constants ---
  const COLS = 15;
  const ROWS = 13;
  const TILE = 32;
  const CANVAS_W = COLS * TILE; // 480
  const CANVAS_H = ROWS * TILE; // 416

  const FIXED_DT = 1 / 60;
  const MAX_FRAME_DT = 0.05;

  const INITIAL_SOFT_BLOCKS = 20;
  const INITIAL_ENEMIES = 4;
  const INITIAL_FIRE = 3;
  const INITIAL_MAX_BOMBS = 1;
  const MAX_FIRE = 12;
  const MAX_BOMBS = 8;

  const ITEM_DROP_CHANCE = 0.5;
  const BOMB_TIMER_FRAMES = 180; // 3s @ 60fps
  const CHAIN_DELAY_FRAMES = 3;
  const FLAME_FRAMES = 22;

  // Grid-step movement tuned for responsive mobile touch control.
  // Logical positions stay on integer tiles; renderX/renderY interpolate smoothly.
  const PLAYER_STEP_FRAMES = 8; // 7.5 tiles/sec
  const ENEMY_STEP_FRAMES = 24; // 2.5 tiles/sec

  const TILE_WALL = '#';
  const TILE_SOFT = '?';
  const TILE_EMPTY = '.';

  const DIRS = {
    up: { name: 'up', dx: 0, dy: -1 },
    down: { name: 'down', dx: 0, dy: 1 },
    left: { name: 'left', dx: -1, dy: 0 },
    right: { name: 'right', dx: 1, dy: 0 },
  };
  const DIR_LIST = [DIRS.up, DIRS.down, DIRS.left, DIRS.right];

  // --- DOM References ---
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const hudEnemiesEl = document.getElementById('hud-enemies');
  const hudFireEl = document.getElementById('hud-fire');
  const hudBombsEl = document.getElementById('hud-bombs');
  const hudBombPipsEl = document.getElementById('hud-bomb-pips');
  const btnReset = document.getElementById('btn-reset');
  const overlayEl = document.getElementById('overlay');
  const overlayTitleEl = document.getElementById('overlay-title');
  const overlaySubtitleEl = document.getElementById('overlay-subtitle');
  const overlayLegendEl = document.getElementById('overlay-legend');
  const overlayMetaEl = document.getElementById('overlay-meta');
  const btnOverlayAction = document.getElementById('btn-overlay-action');
  const dpadEl = document.getElementById('dpad');
  const dpadArms = Array.from(dpadEl.querySelectorAll('.dpad-arm'));
  const btnBomb = document.getElementById('btn-bomb');
  const bombBtnCountEl = document.getElementById('bomb-btn-count');

  // --- Utility Helpers ---
  function coordKey(x, y) {
    return `${x},${y}`;
  }

  function inBounds(x, y) {
    return x >= 0 && x < COLS && y >= 0 && y < ROWS;
  }

  function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
    return array;
  }

  function tryVibrate(ms) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch (_) {
      // Ignore platforms that reject vibrate calls.
    }
  }

  // --- Entities ---
  class Player {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.fromX = x;
      this.fromY = y;
      this.renderX = x;
      this.renderY = y;
      this.moveTimer = 0;
      this.facing = DIRS.down;
      this.maxBombs = INITIAL_MAX_BOMBS;
      this.fire = INITIAL_FIRE;
      this.alive = true;
      this.walkPhase = 0;
    }

    get isMoving() {
      return this.moveTimer > 0;
    }

    startMove(dir) {
      this.fromX = this.x;
      this.fromY = this.y;
      this.x += dir.dx;
      this.y += dir.dy;
      this.facing = dir;
      this.moveTimer = PLAYER_STEP_FRAMES;
      console.log(`[bomberman] player=(${this.x},${this.y})`);
    }

    update() {
      if (this.moveTimer > 0) {
        this.moveTimer -= 1;
        const t = 1 - this.moveTimer / PLAYER_STEP_FRAMES;
        this.renderX = this.fromX + (this.x - this.fromX) * t;
        this.renderY = this.fromY + (this.y - this.fromY) * t;
        this.walkPhase += 0.55;
      } else {
        this.renderX = this.x;
        this.renderY = this.y;
        this.walkPhase *= 0.8;
      }
    }
  }

  class Enemy {
    constructor(id, x, y) {
      this.id = id;
      this.x = x;
      this.y = y;
      this.fromX = x;
      this.fromY = y;
      this.renderX = x;
      this.renderY = y;
      this.moveTimer = 0;
      this.pauseTimer = 6 + (id * 4);
      this.dir = DIRS.left;
      this.lastDir = null;
      this.alive = true;
      this.bobPhase = id * 1.3;
    }

    startMove(dir) {
      this.fromX = this.x;
      this.fromY = this.y;
      this.x += dir.dx;
      this.y += dir.dy;
      this.dir = dir;
      this.lastDir = dir;
      this.moveTimer = ENEMY_STEP_FRAMES;
    }

    update(canEnterTile) {
      if (!this.alive) return;
      this.bobPhase += 0.14;

      if (this.moveTimer > 0) {
        this.moveTimer -= 1;
        const t = 1 - this.moveTimer / ENEMY_STEP_FRAMES;
        this.renderX = this.fromX + (this.x - this.fromX) * t;
        this.renderY = this.fromY + (this.y - this.fromY) * t;
        return;
      }

      this.renderX = this.x;
      this.renderY = this.y;

      if (this.pauseTimer > 0) {
        this.pauseTimer -= 1;
        return;
      }

      const choices = DIR_LIST.filter((d) => canEnterTile(this.x + d.dx, this.y + d.dy));
      if (choices.length === 0) {
        this.pauseTimer = 8;
        return;
      }

      let pickPool = choices;
      if (this.lastDir && choices.length > 1) {
        const nonReverse = choices.filter(
          (d) => !(d.dx === -this.lastDir.dx && d.dy === -this.lastDir.dy)
        );
        if (nonReverse.length > 0 && Math.random() < 0.85) {
          pickPool = nonReverse;
        }
      }

      const nextDir = pickPool[Math.floor(Math.random() * pickPool.length)];
      this.startMove(nextDir);
    }
  }

  class Bomb {
    constructor(x, y, fire) {
      this.x = x;
      this.y = y;
      this.fire = fire;
      this.timer = BOMB_TIMER_FRAMES;
      this.passThroughPlayer = true;
      this.chainTriggered = false;
      this.exploded = false;
    }
  }

  class Flame {
    constructor(x, y, arms) {
      this.x = x;
      this.y = y;
      this.arms = arms; // { up, down, left, right } reach in tiles
      this.tiles = [{ x, y }];
      for (const dir of DIR_LIST) {
        const len = arms[dir.name];
        for (let step = 1; step <= len; step++) {
          this.tiles.push({ x: x + dir.dx * step, y: y + dir.dy * step });
        }
      }
      this.timer = FLAME_FRAMES;
      this.maxTimer = FLAME_FRAMES;
    }
  }

  class Item {
    constructor(x, y, type) {
      this.x = x;
      this.y = y;
      this.type = type; // 'fire' | 'bomb'
      this.pulse = 0;
    }
  }

  class Particle {
    constructor(x, y, vx, vy, size, color, life) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.size = size;
      this.color = color;
      this.life = life;
      this.maxLife = life;
    }
  }

  class FloatingText {
    constructor(x, y, text, color) {
      this.x = x;
      this.y = y;
      this.text = text;
      this.color = color;
      this.life = 42;
      this.maxLife = 42;
    }
  }

  // --- Game State ---
  let map = [];
  let player = null;
  let enemies = [];
  let bombs = [];
  let flames = [];
  let items = [];
  let particles = [];
  let popups = [];

  let state = 'title'; // 'title' | 'playing' | 'win' | 'lose'
  let loseReason = '';
  let elapsedFrames = 0;
  let blocksBroken = 0;
  let shakeFrames = 0;
  let shakePower = 0;
  let animTick = 0;
  let accumulator = 0;
  let lastTimestamp = 0;

  // --- Input State (Multi-touch Pointer + Keyboard) ---
  const keyDirStack = [];
  let dpadDir = null;
  let dpadPointerId = null;
  let bufferedDir = null;
  let bufferedBomb = false;

  const KEY_TO_DIR = {
    ArrowUp: DIRS.up,
    KeyW: DIRS.up,
    ArrowDown: DIRS.down,
    KeyS: DIRS.down,
    ArrowLeft: DIRS.left,
    KeyA: DIRS.left,
    ArrowRight: DIRS.right,
    KeyD: DIRS.right,
  };

  function getActiveDir() {
    if (dpadDir) return dpadDir;
    if (keyDirStack.length > 0) return keyDirStack[keyDirStack.length - 1];
    return null;
  }

  function updateDpadVisual() {
    const activeName = dpadDir ? dpadDir.name : (keyDirStack.length ? keyDirStack[keyDirStack.length - 1].name : null);
    for (const arm of dpadArms) {
      arm.classList.toggle('active', arm.dataset.dir === activeName);
    }
  }

  // --- Map Generation (15x13 NES-style JSON 2D array) ---
  function createInitialMap() {
    const grid = [];
    for (let y = 0; y < ROWS; y++) {
      const row = [];
      for (let x = 0; x < COLS; x++) {
        const isBorder = x === 0 || x === COLS - 1 || y === 0 || y === ROWS - 1;
        const isPillar = x % 2 === 0 && y % 2 === 0;
        row.push(isBorder || isPillar ? TILE_WALL : TILE_EMPTY);
      }
      grid.push(row);
    }

    // Reserve safe player start area with L-bend escapes for the first bomb.
    const reserved = new Set([
      coordKey(1, 1),
      coordKey(2, 1),
      coordKey(3, 1),
      coordKey(3, 2),
      coordKey(1, 2),
      coordKey(1, 3),
      coordKey(2, 3),
    ]);

    // Fixed well-separated enemy spawns + 1 guaranteed neighbor per enemy.
    const enemyAnchors = [
      { x: 13, y: 1 },
      { x: 1, y: 11 },
      { x: 13, y: 11 },
      { x: 7, y: 7 },
    ];
    for (const anchor of enemyAnchors) {
      reserved.add(coordKey(anchor.x, anchor.y));
      let clearNeighbors = 0;
      for (const dir of DIR_LIST) {
        const nx = anchor.x + dir.dx;
        const ny = anchor.y + dir.dy;
        if (inBounds(nx, ny) && grid[ny][nx] === TILE_EMPTY) {
          reserved.add(coordKey(nx, ny));
          clearNeighbors += 1;
          if (clearNeighbors >= 2) break;
        }
      }
    }

    // Randomly place exactly 20 soft blocks ('?').
    const candidates = [];
    for (let y = 1; y < ROWS - 1; y++) {
      for (let x = 1; x < COLS - 1; x++) {
        if (grid[y][x] === TILE_EMPTY && !reserved.has(coordKey(x, y))) {
          candidates.push({ x, y });
        }
      }
    }
    shuffle(candidates);
    const softCount = Math.min(INITIAL_SOFT_BLOCKS, candidates.length);
    for (let i = 0; i < softCount; i++) {
      const c = candidates[i];
      grid[c.y][c.x] = TILE_SOFT;
    }

    return { grid, enemyAnchors };
  }

  // --- Collision Function ---
  function bombAt(x, y) {
    return bombs.find((b) => !b.exploded && b.x === x && b.y === y) || null;
  }

  function gridCollide(x, y, options = {}) {
    if (!inBounds(x, y)) return true;
    const cell = map[y][x];
    if (cell === TILE_WALL || cell === TILE_SOFT) return true;
    const bomb = bombAt(x, y);
    if (bomb) {
      if (options.isPlayer && bomb.passThroughPlayer) return false;
      return true;
    }
    return false;
  }

  // --- HUD & Overlay Sync ---
  function syncHud() {
    const aliveEnemies = enemies.reduce((count, e) => count + (e.alive ? 1 : 0), 0);
    hudEnemiesEl.textContent = String(aliveEnemies);
    hudFireEl.textContent = String(player ? player.fire : INITIAL_FIRE);
    const maxBombs = player ? player.maxBombs : INITIAL_MAX_BOMBS;
    const activeBombs = bombs.length;
    const availBombs = Math.max(0, maxBombs - activeBombs);

    hudBombsEl.textContent = String(maxBombs);
    bombBtnCountEl.textContent = `${availBombs}/${maxBombs}`;
    btnBomb.dataset.ready = availBombs > 0 && state === 'playing' ? 'true' : 'false';

    // Compact ready pips (cap visual pips at 6 so narrow phones stay clean)
    const pipTotal = Math.min(maxBombs, 6);
    if (hudBombPipsEl.children.length !== pipTotal) {
      hudBombPipsEl.innerHTML = '';
      for (let i = 0; i < pipTotal; i++) {
        const pip = document.createElement('span');
        pip.className = 'bomb-pip';
        hudBombPipsEl.appendChild(pip);
      }
    }
    for (let i = 0; i < hudBombPipsEl.children.length; i++) {
      hudBombPipsEl.children[i].classList.toggle('ready', i < availBombs);
    }
  }

  function syncOverlay() {
    overlayEl.dataset.state = state;
    if (state === 'playing') {
      overlayEl.classList.remove('visible');
      return;
    }

    overlayEl.classList.add('visible');
    if (state === 'title') {
      overlayTitleEl.textContent = 'BOMBER';
      overlaySubtitleEl.textContent = '全4体の敵を爆風で倒せ';
      overlayLegendEl.hidden = false;
      overlayMetaEl.hidden = true;
      btnOverlayAction.textContent = 'START';
    } else if (state === 'win') {
      const secs = (elapsedFrames / 60).toFixed(1);
      overlayTitleEl.textContent = 'YOU WIN!';
      overlaySubtitleEl.textContent = 'すべての敵を撃破しました';
      overlayLegendEl.hidden = true;
      overlayMetaEl.hidden = false;
      overlayMetaEl.textContent = `TIME ${secs}s  /  BLOCK ${blocksBroken}`;
      btnOverlayAction.textContent = 'RETRY';
    } else {
      const aliveEnemies = enemies.reduce((count, e) => count + (e.alive ? 1 : 0), 0);
      overlayTitleEl.textContent = 'GAME OVER';
      overlaySubtitleEl.textContent = loseReason || 'やられてしまった';
      overlayLegendEl.hidden = true;
      overlayMetaEl.hidden = false;
      overlayMetaEl.textContent = `残敵 ${aliveEnemies}体  /  BLOCK ${blocksBroken}`;
      btnOverlayAction.textContent = 'RETRY';
    }
  }

  // --- Game Lifecycle ---
  function initGame(nextState) {
    const generated = createInitialMap();
    map = generated.grid;
    player = new Player(1, 1);
    enemies = generated.enemyAnchors.map((pos, idx) => new Enemy(idx + 1, pos.x, pos.y));
    bombs = [];
    flames = [];
    items = [];
    particles = [];
    popups = [];
    loseReason = '';
    elapsedFrames = 0;
    blocksBroken = 0;
    shakeFrames = 0;
    shakePower = 0;
    bufferedDir = null;
    bufferedBomb = false;

    state = nextState;
    syncHud();
    syncOverlay();

    const enemyList = enemies.map((e) => `(${e.x},${e.y})`).join(',');
    console.log(
      `[bomberman] init state=${state} player=(${player.x},${player.y}) enemies=[${enemyList}] softBlocks=${INITIAL_SOFT_BLOCKS}`
    );
  }

  function startOrRetry() {
    if (state === 'title') {
      state = 'playing';
      bufferedDir = null;
      bufferedBomb = false;
      syncHud();
      syncOverlay();
      console.log(`[bomberman] start player=(${player.x},${player.y})`);
    } else if (state === 'win' || state === 'lose') {
      initGame('playing');
    }
  }

  // --- Particles & Juice ---
  function spawnBurst(gx, gy, color, count) {
    const cx = (gx + 0.5) * TILE;
    const cy = (gy + 0.5) * TILE;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const speed = 0.8 + Math.random() * 2.2;
      particles.push(
        new Particle(
          cx,
          cy,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          3 + Math.random() * 3,
          color,
          16 + Math.floor(Math.random() * 12)
        )
      );
    }
  }

  function triggerShake(power, frames) {
    shakePower = Math.max(shakePower, power);
    shakeFrames = Math.max(shakeFrames, frames);
  }

  // --- Bomb & Explosion ---
  function tryPlaceBomb() {
    if (state !== 'playing' || !player || !player.alive) return false;
    if (bombs.length >= player.maxBombs) return false;

    const tx = Math.round(player.renderX);
    const ty = Math.round(player.renderY);
    if (!inBounds(tx, ty)) return false;
    if (map[ty][tx] !== TILE_EMPTY) return false;
    if (bombAt(tx, ty)) return false;

    const bomb = new Bomb(tx, ty, player.fire);
    bombs.push(bomb);
    tryVibrate(14);
    syncHud();
    console.log(
      `[bomberman] bomb=(${tx},${ty}) fire=${bomb.fire} count=${bombs.length}/${player.maxBombs}`
    );
    return true;
  }

  function explode(x, y, fire) {
    const arms = { up: 0, down: 0, left: 0, right: 0 };
    let broken = 0;

    // Check bomb on center tile? Center already removed from active list before handling.
    for (const dir of DIR_LIST) {
      for (let step = 1; step <= fire; step++) {
        const nx = x + dir.dx * step;
        const ny = y + dir.dy * step;
        if (!inBounds(nx, ny)) break;
        const cell = map[ny][nx];
        if (cell === TILE_WALL) break;

        arms[dir.name] = step;

        if (cell === TILE_SOFT) {
          map[ny][nx] = TILE_EMPTY;
          blocksBroken += 1;
          broken += 1;
          spawnBurst(nx, ny, '#b56e3e', 8);
          if (Math.random() < ITEM_DROP_CHANCE) {
            const type = Math.random() < 0.5 ? 'fire' : 'bomb';
            items.push(new Item(nx, ny, type));
            console.log(`[bomberman] item spawn=(${nx},${ny}) type=${type}`);
          }
          break; // Flame stops at soft block.
        }

        // Chain detonation for other bombs caught in flame.
        const otherBomb = bombAt(nx, ny);
        if (otherBomb && !otherBomb.chainTriggered) {
          otherBomb.chainTriggered = true;
          otherBomb.timer = Math.min(otherBomb.timer, CHAIN_DELAY_FRAMES);
        }
      }
    }

    const flame = new Flame(x, y, arms);
    flames.push(flame);
    spawnBurst(x, y, '#fef08a', 6);
    triggerShake(2.4, 10);
    tryVibrate(26);
    console.log(`[bomberman] explode=(${x},${y}) fire=${fire} flames=${flame.tiles.length} broken=${broken}`);
    return flame;
  }

  // --- Lose / Win ---
  function killPlayer(reason) {
    if (!player || !player.alive || state !== 'playing') return;
    player.alive = false;
    loseReason = reason;
    state = 'lose';
    spawnBurst(player.renderX, player.renderY, '#f8fafc', 14);
    triggerShake(3.8, 16);
    tryVibrate(60);
    syncHud();
    syncOverlay();
    console.log(`[bomberman] lose reason="${reason}" player=(${player.x},${player.y})`);
  }

  function checkWin() {
    if (state !== 'playing') return;
    const aliveEnemies = enemies.filter((e) => e.alive).length;
    if (aliveEnemies === 0) {
      state = 'win';
      tryVibrate(40);
      syncHud();
      syncOverlay();
      console.log(`[bomberman] win time=${(elapsedFrames / 60).toFixed(2)}s blocks=${blocksBroken}`);
    }
  }

  // --- Fixed-Timestep Update (60fps) ---
  function stepSimulation() {
    animTick += 1;

    // Subtle visual animation continues on title/end overlays for liveness.
    for (const item of items) {
      item.pulse += 0.12;
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.life -= 1;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 0.45;
      pop.life -= 1;
      if (pop.life <= 0) popups.splice(i, 1);
    }
    if (shakeFrames > 0) {
      shakeFrames -= 1;
      if (shakeFrames === 0) shakePower = 0;
    }

    if (state !== 'playing') {
      if (state === 'title') {
        for (const e of enemies) {
          if (e.alive) e.bobPhase += 0.1;
        }
      }
      return;
    }

    elapsedFrames += 1;

    // 1. Input -> Player movement & bomb placement
    const heldDir = getActiveDir();
    if (bufferedBomb) {
      bufferedBomb = false;
      tryPlaceBomb();
    }

    if (!player.isMoving) {
      const desired = bufferedDir || heldDir;
      bufferedDir = null;
      if (desired) {
        const nx = player.x + desired.dx;
        const ny = player.y + desired.dy;
        player.facing = desired;
        if (!gridCollide(nx, ny, { isPlayer: true })) {
          player.startMove(desired);
        }
      }
    } else if (heldDir && heldDir !== player.facing) {
      // Queue quick direction turns near the end of a step for crisp cornering.
      bufferedDir = heldDir;
    }

    player.update();

    // Release pass-through flag once the player steps clear of their bomb.
    for (const bomb of bombs) {
      if (bomb.passThroughPlayer) {
        const dist = Math.hypot(player.renderX - bomb.x, player.renderY - bomb.y);
        if (dist > 0.72) {
          bomb.passThroughPlayer = false;
        }
      }
    }

    // 2. Enemy movement
    const enemyCanEnter = (nx, ny) => !gridCollide(nx, ny, { isPlayer: false });
    for (const enemy of enemies) {
      enemy.update(enemyCanEnter);
    }

    // 3. Bomb countdown & explosions
    const detonating = [];
    for (let i = bombs.length - 1; i >= 0; i--) {
      const bomb = bombs[i];
      bomb.timer -= 1;
      if (bomb.timer <= 0) {
        bomb.exploded = true;
        bombs.splice(i, 1);
        detonating.push(bomb);
      }
    }
    if (detonating.length > 0) {
      for (const bomb of detonating) {
        explode(bomb.x, bomb.y, bomb.fire);
      }
      syncHud();
    }

    // 4. Flame timers & hit checks
    for (let i = flames.length - 1; i >= 0; i--) {
      const flame = flames[i];
      flame.timer -= 1;

      for (const ft of flame.tiles) {
        // Check enemies hit by flame.
        for (const enemy of enemies) {
          if (!enemy.alive) continue;
          if (Math.abs(enemy.renderX - ft.x) < 0.5 && Math.abs(enemy.renderY - ft.y) < 0.5) {
            enemy.alive = false;
            spawnBurst(enemy.renderX, enemy.renderY, '#ef4444', 12);
            const left = enemies.filter((e) => e.alive).length;
            console.log(`[bomberman] enemy#${enemy.id} defeated=(${enemy.x},${enemy.y}) left=${left}`);
            syncHud();
          }
        }

        // Check player hit by flame.
        if (player.alive && Math.abs(player.renderX - ft.x) < 0.46 && Math.abs(player.renderY - ft.y) < 0.46) {
          killPlayer('爆風に巻き込まれた');
          return;
        }
      }

      if (flame.timer <= 0) {
        flames.splice(i, 1);
      }
    }

    // 5. Enemy-Player contact
    if (player.alive) {
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        const dist = Math.hypot(player.renderX - enemy.renderX, player.renderY - enemy.renderY);
        if (dist < 0.62) {
          killPlayer('敵に接触した');
          return;
        }
      }
    }

    // 6. Item pickup
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (Math.hypot(player.renderX - item.x, player.renderY - item.y) < 0.56) {
        items.splice(i, 1);
        if (item.type === 'fire') {
          player.fire = Math.min(MAX_FIRE, player.fire + 1);
          popups.push(new FloatingText(item.x, item.y, 'FIRE +1', '#facc15'));
        } else {
          player.maxBombs = Math.min(MAX_BOMBS, player.maxBombs + 1);
          popups.push(new FloatingText(item.x, item.y, 'BOMB +1', '#38bdf8'));
        }
        tryVibrate(18);
        syncHud();
        console.log(
          `[bomberman] item pickup=(${item.x},${item.y}) type=${item.type} fire=${player.fire} maxBombs=${player.maxBombs}`
        );
      }
    }

    // 7. Victory check
    checkWin();
  }

  // --- Rendering (Canvas 480x416, no grid lines on floor) ---
  function drawHardWall(px, py) {
    // Classic NES gray beveled stone block
    ctx.fillStyle = '#6d7584';
    ctx.fillRect(px, py, TILE, TILE);

    // Top & left light bevel
    ctx.fillStyle = '#9aa3b2';
    ctx.fillRect(px, py, TILE, 3);
    ctx.fillRect(px, py, 3, TILE);

    // Bottom & right dark bevel
    ctx.fillStyle = '#404652';
    ctx.fillRect(px, py + TILE - 3, TILE, 3);
    ctx.fillRect(px + TILE - 3, py, 3, TILE);

    // Inner recessed plate
    ctx.fillStyle = '#788191';
    ctx.fillRect(px + 5, py + 5, TILE - 10, TILE - 10);
    ctx.fillStyle = '#5a6270';
    ctx.fillRect(px + 6, py + 6, TILE - 12, 1);
    ctx.fillRect(px + 5, py + TILE - 6, TILE - 10, 1);
  }

  function drawSoftBlock(px, py) {
    // Warm brown destructible brick block
    ctx.fillStyle = '#522c13';
    ctx.fillRect(px, py, TILE, TILE);

    ctx.fillStyle = '#8f522a';
    // Row 1
    ctx.fillRect(px + 1, py + 1, 14, 9);
    ctx.fillRect(px + 17, py + 1, 14, 9);
    // Row 2
    ctx.fillRect(px + 1, py + 12, 7, 8);
    ctx.fillRect(px + 10, py + 12, 12, 8);
    ctx.fillRect(px + 24, py + 12, 7, 8);
    // Row 3
    ctx.fillRect(px + 1, py + 22, 14, 9);
    ctx.fillRect(px + 17, py + 22, 14, 9);

    // Top highlight strips for crisp readability
    ctx.fillStyle = '#b97344';
    ctx.fillRect(px + 1, py + 1, 14, 2);
    ctx.fillRect(px + 17, py + 1, 14, 2);
    ctx.fillRect(px + 1, py + 12, 7, 2);
    ctx.fillRect(px + 10, py + 12, 12, 2);
    ctx.fillRect(px + 24, py + 12, 7, 2);
    ctx.fillRect(px + 1, py + 22, 14, 2);
    ctx.fillRect(px + 17, py + 22, 14, 2);
  }

  function drawItem(item) {
    const cx = (item.x + 0.5) * TILE;
    const cy = (item.y + 0.5) * TILE + Math.sin(item.pulse) * 1.6;
    const isFire = item.type === 'fire';
    const glow = 0.55 + Math.sin(item.pulse * 1.4) * 0.2;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 12.5, 0, Math.PI * 2);
    ctx.fillStyle = isFire ? `rgba(250, 204, 21, ${glow * 0.35})` : `rgba(56, 189, 248, ${glow * 0.35})`;
    ctx.fill();

    ctx.fillStyle = isFire ? '#f59e0b' : '#0ea5e9';
    ctx.strokeStyle = isFire ? '#fef08a' : '#bae6fd';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - 10, cy - 10, 20, 20, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isFire ? 'F+' : 'B+', cx + 0.5, cy + 0.5);
    ctx.restore();
  }

  function drawBomb(bomb) {
    const cx = (bomb.x + 0.5) * TILE;
    const cy = (bomb.y + 0.5) * TILE;
    const urgent = bomb.timer < 60;
    const pulseSpeed = urgent ? 0.38 : 0.14;
    const scale = 1 + Math.sin(animTick * pulseSpeed) * (urgent ? 0.12 : 0.06);
    const radius = 10.5 * scale;

    ctx.save();
    ctx.translate(cx, cy + 1);

    // Subtle urgency halo before detonation
    if (urgent) {
      const flash = (Math.sin(animTick * 0.65) + 1) * 0.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 4.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(239, 68, 68, ${0.18 + flash * 0.34})`;
      ctx.fill();
    }

    // Fuse & cap
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-3.5, -radius - 2.5, 7, 4);

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2, -radius - 1);
    ctx.quadraticCurveTo(6.5, -radius - 5.5, 9, -radius - 3.5);
    ctx.stroke();

    // Burning spark
    const sparkR = urgent ? 3.2 + Math.sin(animTick * 0.8) * 1.1 : 2.3 + Math.sin(animTick * 0.4) * 0.7;
    ctx.beginPath();
    ctx.arc(9.5, -radius - 3.5, sparkR, 0, Math.PI * 2);
    ctx.fillStyle = animTick % 4 < 2 ? '#fef08a' : '#f97316';
    ctx.fill();

    // Black circle bomb body with crisp rim so it stands out against the black floor
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#0e1015';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = urgent && animTick % 8 < 4 ? '#f87171' : '#7c8799';
    ctx.stroke();

    // Specular dot
    ctx.beginPath();
    ctx.ellipse(-3.5, -3.5, 3, 1.8, -0.65, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.fill();

    ctx.restore();
  }

  function drawFlame(flame) {
    const ratio = flame.timer / flame.maxTimer;
    const alpha = Math.min(1, ratio * 2.1);
    const outerWidth = (15 + Math.sin(animTick * 0.9) * 3) * (0.45 + ratio * 0.55);
    const innerWidth = Math.max(4, outerWidth * 0.45);
    const cx = (flame.x + 0.5) * TILE;
    const cy = (flame.y + 0.5) * TILE;

    const xLeft = (flame.x - flame.arms.left + 0.5) * TILE;
    const xRight = (flame.x + flame.arms.right + 0.5) * TILE;
    const yUp = (flame.y - flame.arms.up + 0.5) * TILE;
    const yDown = (flame.y + flame.arms.down + 0.5) * TILE;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';

    // Outer yellow beam
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = outerWidth;
    ctx.beginPath();
    ctx.moveTo(xLeft, cy);
    ctx.lineTo(xRight, cy);
    ctx.moveTo(cx, yUp);
    ctx.lineTo(cx, yDown);
    ctx.stroke();

    // Bright hot inner yellow-white core line
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = innerWidth;
    ctx.beginPath();
    ctx.moveTo(xLeft, cy);
    ctx.lineTo(xRight, cy);
    ctx.moveTo(cx, yUp);
    ctx.lineTo(cx, yDown);
    ctx.stroke();

    // Center flash circle
    ctx.beginPath();
    ctx.arc(cx, cy, outerWidth * 0.58, 0, Math.PI * 2);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();

    ctx.restore();
  }

  function drawEnemy(enemy) {
    const cx = (enemy.renderX + 0.5) * TILE;
    const cy = (enemy.renderY + 0.5) * TILE + Math.sin(enemy.bobPhase) * 1.4;
    const r = 11.8;

    ctx.save();
    ctx.translate(cx, cy);

    // Subtle red circle body
    const grad = ctx.createRadialGradient(-3.5, -4, 2, 0, 0, r);
    grad.addColorStop(0, '#fca5a5');
    grad.addColorStop(0.35, '#ef4444');
    grad.addColorStop(1, '#991b1b');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Eyes shifted slightly in movement direction
    const ox = enemy.dir.dx * 2.2;
    const oy = enemy.dir.dy * 1.4 - 1;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.ellipse(-3.8 + ox, oy, 2.7, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(3.8 + ox, oy, 2.7, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-3.6 + ox + enemy.dir.dx * 0.7, oy + 0.3, 1.35, 0, Math.PI * 2);
    ctx.arc(4.0 + ox + enemy.dir.dx * 0.7, oy + 0.3, 1.35, 0, Math.PI * 2);
    ctx.fill();

    // Minimal mischievous brow slant
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6.8 + ox, oy - 3.6);
    ctx.lineTo(-1.5 + ox, oy - 2.3);
    ctx.moveTo(6.8 + ox, oy - 3.6);
    ctx.lineTo(1.5 + ox, oy - 2.3);
    ctx.stroke();

    ctx.restore();
  }

  function drawPlayer() {
    if (!player || !player.alive) return;
    const bob = player.isMoving ? Math.abs(Math.sin(player.walkPhase)) * 1.8 : 0;
    const cx = (player.renderX + 0.5) * TILE;
    const cy = (player.renderY + 0.5) * TILE - bob;
    const r = 12;

    ctx.save();
    ctx.translate(cx, cy);

    // Crisp white circle body
    const grad = ctx.createRadialGradient(-3.5, -4, 2, 0, 0, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.65, '#f1f5f9');
    grad.addColorStop(1, '#cbd5e1');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#64748b';
    ctx.stroke();

    // Minimal NES visor/eyes indicating facing direction
    const fx = player.facing.dx * 2.5;
    const fy = player.facing.dy * 1.8 - 0.5;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(-5.5 + fx, -3 + fy, 11, 5.2, 2.5);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(-2.4 + fx, -0.4 + fy, 1.35, 0, Math.PI * 2);
    ctx.arc(2.4 + fx, -0.4 + fy, 1.35, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function render() {
    ctx.save();

    // Pure black floor with zero grid lines
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle explosion shake
    if (shakeFrames > 0) {
      const ox = (Math.random() - 0.5) * shakePower * 2;
      const oy = (Math.random() - 0.5) * shakePower * 2;
      ctx.translate(ox, oy);
    }

    // Walls & Soft blocks
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const cell = map[y][x];
        if (cell === TILE_WALL) {
          drawHardWall(x * TILE, y * TILE);
        } else if (cell === TILE_SOFT) {
          drawSoftBlock(x * TILE, y * TILE);
        }
      }
    }

    // Items
    for (const item of items) {
      drawItem(item);
    }

    // Bombs
    for (const bomb of bombs) {
      drawBomb(bomb);
    }

    // Flames (yellow lines)
    for (const flame of flames) {
      drawFlame(flame);
    }

    // Enemies (red circles)
    for (const enemy of enemies) {
      if (enemy.alive) drawEnemy(enemy);
    }

    // Player (white circle)
    drawPlayer();

    // Particles
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      ctx.restore();
    }

    // Pickup floating texts
    for (const pop of popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (pop.life / pop.maxLife) * 1.4));
      ctx.font = '900 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#050608';
      const px = (pop.x + 0.5) * TILE;
      const py = pop.y * TILE + 8;
      ctx.strokeText(pop.text, px, py);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, px, py);
      ctx.restore();
    }

    ctx.restore();
  }

  // --- Main Loop ---
  function frame(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const rawDt = Math.min(MAX_FRAME_DT, Math.max(0, (timestamp - lastTimestamp) / 1000));
    lastTimestamp = timestamp;

    accumulator += rawDt;
    while (accumulator >= FIXED_DT) {
      stepSimulation();
      accumulator -= FIXED_DT;
    }

    render();
    window.requestAnimationFrame(frame);
  }

  // --- Pointer Events: Slide-to-turn Virtual D-Pad ---
  function resolveDpadDirection(clientX, clientY) {
    const rect = dpadEl.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const deadzone = Math.max(10, rect.width * 0.09);
    if (Math.hypot(dx, dy) < deadzone) return null;
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx >= 0 ? DIRS.right : DIRS.left;
    }
    return dy >= 0 ? DIRS.down : DIRS.up;
  }

  dpadEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (dpadPointerId !== null) return;
    dpadPointerId = e.pointerId;
    try {
      dpadEl.setPointerCapture(e.pointerId);
    } catch (_) {
      // Fallback safely if capture isn't supported.
    }
    dpadDir = resolveDpadDirection(e.clientX, e.clientY);
    updateDpadVisual();
  });

  dpadEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== dpadPointerId) return;
    e.preventDefault();
    const next = resolveDpadDirection(e.clientX, e.clientY);
    if (next !== dpadDir) {
      dpadDir = next;
      updateDpadVisual();
    }
  });

  function releaseDpad(e) {
    if (e.pointerId !== dpadPointerId) return;
    dpadPointerId = null;
    dpadDir = null;
    updateDpadVisual();
  }

  dpadEl.addEventListener('pointerup', releaseDpad);
  dpadEl.addEventListener('pointercancel', releaseDpad);
  dpadEl.addEventListener('lostpointercapture', releaseDpad);

  // --- Pointer Events: Bomb Button ---
  const bombPointers = new Set();

  btnBomb.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    bombPointers.add(e.pointerId);
    btnBomb.classList.add('pressed');
    if (state === 'playing') {
      bufferedBomb = true;
    }
  });

  function releaseBomb(e) {
    bombPointers.delete(e.pointerId);
    if (bombPointers.size === 0) {
      btnBomb.classList.remove('pressed');
    }
  }

  btnBomb.addEventListener('pointerup', releaseBomb);
  btnBomb.addEventListener('pointercancel', releaseBomb);
  btnBomb.addEventListener('pointerleave', releaseBomb);

  // Reset & Overlay Buttons
  btnReset.addEventListener('click', () => {
    initGame('playing');
  });

  btnOverlayAction.addEventListener('click', () => {
    startOrRetry();
  });

  // --- Keyboard Input ---
  window.addEventListener('keydown', (e) => {
    const dir = KEY_TO_DIR[e.code];
    if (dir) {
      e.preventDefault();
      if (!keyDirStack.includes(dir)) {
        keyDirStack.push(dir);
      }
      updateDpadVisual();
      return;
    }

    if (e.code === 'Space' || e.code === 'KeyZ' || e.code === 'KeyJ') {
      e.preventDefault();
      if (e.repeat) return;
      if (state === 'playing') {
        bufferedBomb = true;
      } else {
        startOrRetry();
      }
      return;
    }

    if (e.code === 'Enter') {
      if (state !== 'playing') {
        e.preventDefault();
        startOrRetry();
      }
      return;
    }

    if (e.code === 'KeyR' && !e.repeat) {
      e.preventDefault();
      initGame('playing');
    }
  });

  window.addEventListener('keyup', (e) => {
    const dir = KEY_TO_DIR[e.code];
    if (!dir) return;
    const idx = keyDirStack.indexOf(dir);
    if (idx !== -1) keyDirStack.splice(idx, 1);
    updateDpadVisual();
  });

  window.addEventListener('blur', () => {
    keyDirStack.length = 0;
    dpadDir = null;
    dpadPointerId = null;
    bombPointers.clear();
    btnBomb.classList.remove('pressed');
    updateDpadVisual();
  });

  // Read-only state snapshot for inspection/testing
  Object.defineProperty(window, 'bombermanState', {
    enumerable: false,
    configurable: false,
    get() {
      return {
        state,
        elapsedFrames,
        blocksBroken,
        map: map.map((row) => row.slice()),
        player: player
          ? {
              x: player.x,
              y: player.y,
              renderX: Number(player.renderX.toFixed(2)),
              renderY: Number(player.renderY.toFixed(2)),
              alive: player.alive,
              fire: player.fire,
              maxBombs: player.maxBombs,
            }
          : null,
        enemies: enemies.map((e) => ({ id: e.id, x: e.x, y: e.y, alive: e.alive })),
        bombs: bombs.map((b) => ({ x: b.x, y: b.y, timer: b.timer, fire: b.fire })),
        flames: flames.map((f) => ({ x: f.x, y: f.y, timer: f.timer, arms: { ...f.arms } })),
        items: items.map((it) => ({ x: it.x, y: it.y, type: it.type })),
      };
    },
  });

  // Boot
  initGame('title');
  window.requestAnimationFrame(frame);
})();
