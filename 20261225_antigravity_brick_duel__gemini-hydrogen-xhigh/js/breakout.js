// BRICK DUEL — Deterministic Wave Generator, Sub-stepped Breakout Engine, & CPU AI
(function (global) {
  'use strict';

  const COLS = 10;
  const MAX_ROWS = 14;
  const GRID_LEN = COLS * MAX_ROWS; // 140
  const WIDTH = 360;
  const HEIGHT = 460;

  const LEFT_X = 11;
  const TOP_Y = 36;
  const BRICK_W = 32;
  const BRICK_H = 17;
  const GAP = 2;
  const STEP_X = BRICK_W + GAP; // 34
  const STEP_Y = BRICK_H + GAP; // 19
  const DANGER_Y = TOP_Y + MAX_ROWS * STEP_Y; // 302

  const PADDLE_Y = 414;
  const PADDLE_H = 12;
  const PADDLE_BASE_W = 76;
  const SHIELD_Y = 446;
  const BALL_R = 5.5;
  const BASE_BALL_SPEED = 292;

  const VALID_CELLS = '.abcde23GBAF';
  const POWER_TYPES = ['MULTI', 'WIDE', 'PIERCE', 'LASER', 'SHIELD'];

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function cellHp(ch) {
    if (ch === '.' || !ch) return 0;
    if (ch === '2' || ch === 'G' || ch === 'A') return 2;
    if (ch === '3') return 3;
    return 1;
  }

  function isValidCell(ch) {
    return typeof ch === 'string' && ch.length === 1 && VALID_CELLS.indexOf(ch) !== -1;
  }

  function isValidGrid(str) {
    if (typeof str !== 'string' || str.length !== GRID_LEN) return false;
    for (let i = 0; i < str.length; i++) {
      if (VALID_CELLS.indexOf(str[i]) === -1) return false;
    }
    return true;
  }

  function generateWaveGrid(seed, waveNum) {
    const rng = mulberry32(((seed >>> 0) ^ Math.imul(waveNum, 0x9e3779b1)) >>> 0);
    const cells = new Array(GRID_LEN).fill('.');
    const tierChars = ['a', 'b', 'c', 'd', 'e'];
    const pattern = (waveNum - 1) % 5;
    const rows = Math.min(7, 5 + Math.floor((waveNum - 1) / 2));

    for (let r = 0; r < rows; r++) {
      const baseTier = tierChars[(r + waveNum - 1) % tierChars.length];
      for (let c = 0; c < COLS; c++) {
        let place = false;
        if (pattern === 0) {
          // Symmetric Fortress
          place = (r !== 2 || (c !== 2 && c !== 7)) && (r !== 0 || (c >= 1 && c <= 8));
        } else if (pattern === 1) {
          // Cyber Chevron
          const dist = Math.abs(c - 4.5);
          place = (r + Math.floor(dist)) % 2 === 0 || r === 1;
        } else if (pattern === 2) {
          // Twin Towers
          place = c < 4 || c > 5 || r === 0 || r === rows - 1;
        } else if (pattern === 3) {
          // Diamond Prism
          const d = Math.abs(c - 4.5) + Math.abs(r - (rows - 1) / 2);
          place = d <= 4.6;
        } else {
          // Striker Grid
          place = ((r + c) % 2 === 0) || r === 0 || r === rows - 1;
        }

        if (!place) continue;

        let ch = baseTier;
        const roll = rng();
        if (waveNum >= 2 && roll < Math.min(0.24, 0.08 + waveNum * 0.03)) {
          ch = roll < 0.06 && waveNum >= 3 ? '3' : '2';
        }
        cells[r * COLS + c] = ch;
      }
    }

    // Mirror-safe special bricks: Bomb (B) and Gold Core (G)
    const bombCount = 1 + Math.min(2, Math.floor(waveNum / 2));
    for (let i = 0; i < bombCount; i++) {
      const r = 1 + Math.floor(rng() * Math.max(1, rows - 2));
      const c = 1 + Math.floor(rng() * (COLS - 2));
      cells[r * COLS + c] = 'B';
    }
    const goldCols = [2, 7];
    for (const gc of goldCols) {
      const gr = Math.min(rows - 1, 1 + Math.floor(rng() * 2));
      cells[gr * COLS + gc] = 'G';
    }

    return cells.join('');
  }

  function brickRect(idx) {
    const r = Math.floor(idx / COLS);
    const c = idx % COLS;
    return {
      r,
      c,
      x: LEFT_X + c * STEP_X,
      y: TOP_Y + r * STEP_Y,
      w: BRICK_W,
      h: BRICK_H,
    };
  }

  class BreakoutEngine {
    constructor(opts) {
      opts = opts || {};
      this.id = opts.id || 'local';
      this.seed = (opts.seed || 123456) >>> 0;
      this.mode = opts.mode === 'blitz' ? 'blitz' : 'survival';
      this.isCpu = !!opts.isCpu;
      this.onEvent = opts.onEvent || (() => {});

      this.grid = new Array(GRID_LEN).fill('.');
      this.hpGrid = new Uint8Array(GRID_LEN);
      this.flashGrid = new Float32Array(GRID_LEN);

      this.wave = 1;
      this.score = 0;
      this.lives = 3;
      this.alive = true;
      this.bricksBroken = 0;
      this.combo = 0;
      this.maxCombo = 0;
      this.koCount = 0;

      this.paddleX = WIDTH / 2;
      this.paddlePrevX = WIDTH / 2;
      this.paddleVel = 0;
      this.paddleW = PADDLE_BASE_W;

      this.balls = [];
      this.capsules = [];
      this.lasers = [];
      this.incoming = []; // { fromId, atkType, timer, maxTimer }

      this.attackGauge = 0; // 0..100
      this.smashCd = 0;
      this.smashWaveTimer = 0;
      this.smashWaveY = PADDLE_Y;
      this.laserFireAcc = 0;
      this.noHitBounces = 0;

      this.powers = {
        wide: 0,
        pierce: 0,
        laser: 0,
        shield: 0,
        narrow: 0,
      };

      this.mercyTimer = 0;
      this.dirtyCells = [];
      this.gridSynced = false;

      this.loadWave(1, true);
      this.spawnDockedBall();
    }

    loadWave(waveNum, initial) {
      this.wave = Math.max(1, waveNum | 0);
      const str = generateWaveGrid(this.seed, this.wave);
      this.applyGridString(str);
      this.gridSynced = true;
      if (!initial) {
        this.onEvent({ type: 'waveClear', wave: this.wave });
      }
    }

    applyGridString(str) {
      if (!isValidGrid(str)) return;
      for (let i = 0; i < GRID_LEN; i++) {
        const ch = str[i];
        this.grid[i] = ch;
        this.hpGrid[i] = cellHp(ch);
        this.flashGrid[i] = 0;
      }
    }

    exportGridString() {
      return this.grid.join('');
    }

    remainingBricksCount() {
      let n = 0;
      for (let i = 0; i < GRID_LEN; i++) {
        if (this.grid[i] !== '.' && this.hpGrid[i] > 0) n++;
      }
      return n;
    }

    powerMask() {
      let m = 0;
      if (this.powers.wide > 0) m |= 1;
      if (this.powers.pierce > 0) m |= 2;
      if (this.powers.laser > 0) m |= 4;
      if (this.powers.shield > 0) m |= 8;
      if (this.powers.narrow > 0) m |= 16;
      return m;
    }

    spawnDockedBall() {
      const speed = BASE_BALL_SPEED + Math.min(95, (this.wave - 1) * 14);
      this.balls = [{
        x: this.paddleX,
        y: PADDLE_Y - BALL_R - 1,
        vx: speed * 0.32,
        vy: -speed * 0.94,
        speed,
        docked: true,
        dockTimer: 0,
        aimAngle: -Math.PI / 2 + 0.24,
        smashBoost: 0,
        trail: [],
      }];
      this.combo = 0;
      this.noHitBounces = 0;
    }

    launchBalls(angleOffset) {
      if (!this.alive) return false;
      let launched = false;
      for (const b of this.balls) {
        if (!b.docked) continue;
        b.docked = false;
        const speed = b.speed;
        const tilt = Math.max(-0.65, Math.min(0.65, angleOffset != null ? angleOffset : Math.sin(b.dockTimer * 2.6) * 0.42));
        const a = -Math.PI / 2 + tilt;
        b.vx = Math.cos(a) * speed;
        b.vy = Math.sin(a) * speed;
        launched = true;
      }
      if (launched) {
        this.onEvent({ type: 'launch' });
      }
      return launched;
    }

    setPaddleX(nx) {
      const half = this.paddleW / 2;
      this.paddleX = Math.max(half + 4, Math.min(WIDTH - half - 4, nx));
    }

    movePaddleBy(dx) {
      this.setPaddleX(this.paddleX + dx);
    }

    triggerSmash() {
      if (!this.alive) return false;
      // If any ball is docked, launch first!
      if (this.balls.some((b) => b.docked)) {
        return this.launchBalls();
      }
      if (this.smashCd > 0) return false;
      this.smashCd = 2.4;
      this.smashWaveTimer = 0.18;
      this.smashWaveY = PADDLE_Y - 6;
      this.onEvent({ type: 'smashWave', x: this.paddleX, y: PADDLE_Y });
      this._checkSmashHit();
      return true;
    }

    _checkSmashHit() {
      if (this.smashWaveTimer <= 0) return;
      const reachX = this.paddleW * 0.68 + 14;
      const topY = PADDLE_Y - 52;
      const botY = PADDLE_Y + 14;
      let hitAny = false;
      for (const b of this.balls) {
        if (b.docked || b.smashBoost > 0.2) continue;
        if (Math.abs(b.x - this.paddleX) <= reachX && b.y >= topY && b.y <= botY) {
          const offset = Math.max(-1, Math.min(1, (b.x - this.paddleX) / (this.paddleW / 2)));
          const angle = -Math.PI / 2 + offset * 0.92;
          const speed = b.speed * 1.32;
          b.vx = Math.cos(angle) * speed;
          b.vy = Math.sin(angle) * speed;
          b.smashBoost = 1.6;
          this.combo++;
          this.maxCombo = Math.max(this.maxCombo, this.combo);
          this._addGauge(16);
          hitAny = true;
          this.onEvent({ type: 'smashHit', x: b.x, y: b.y });
        }
      }
      if (hitAny) {
        this.smashWaveTimer = 0;
      }
    }

    queueIncomingAttack(atkType, amount, fromId) {
      if (!this.alive) return;
      const count = Math.max(1, Math.min(3, amount | 0));
      for (let i = 0; i < count; i++) {
        this.incoming.push({
          fromId: fromId || 'rival',
          atkType: atkType || 'garbage',
          timer: 2.6 + i * 0.45,
          maxTimer: 2.6 + i * 0.45,
        });
      }
      this.onEvent({ type: 'incomingWarn', atkType, count, fromId });
    }

    _addGauge(amount) {
      let rem = amount;
      // Counter queued incoming attacks first!
      if (this.incoming.length > 0 && rem >= 18) {
        while (this.incoming.length > 0 && rem >= 26) {
          this.incoming.shift();
          rem -= 26;
          this.score += 120;
          this.onEvent({ type: 'counter', x: this.paddleX, y: PADDLE_Y - 24 });
        }
      }
      this.attackGauge += rem;
      while (this.attackGauge >= 100) {
        this.attackGauge -= 100;
        // Fire attack!
        const roll = (this.bricksBroken + this.wave) % 3;
        const atkType = roll === 0 ? 'garbage' : (roll === 1 ? 'fortify' : 'narrow');
        this.onEvent({ type: 'attackOut', atkType, amount: 1 });
      }
    }

    applyIncomingEffect(atkType) {
      if (!this.alive) return;
      if (atkType === 'narrow') {
        this.powers.narrow = Math.max(this.powers.narrow, 6.0);
        this.onEvent({ type: 'hazardApplied', atkType: 'narrow' });
        return;
      }
      if (atkType === 'fortify') {
        const candidates = [];
        for (let i = 0; i < GRID_LEN; i++) {
          const ch = this.grid[i];
          if (ch !== '.' && this.hpGrid[i] === 1 && ch !== 'B' && ch !== 'G') {
            candidates.push(i);
          }
        }
        let upgraded = 0;
        for (let k = 0; k < 3 && candidates.length > 0; k++) {
          const pick = Math.floor(Math.random() * candidates.length);
          const idx = candidates.splice(pick, 1)[0];
          this.grid[idx] = 'A';
          this.hpGrid[idx] = 2;
          this.flashGrid[idx] = 1;
          this.dirtyCells.push([idx, 'A']);
          upgraded++;
        }
        if (upgraded > 0) {
          this.onEvent({ type: 'hazardApplied', atkType: 'fortify' });
          return;
        }
      }
      // Default 'garbage': shift rows down by 1 and insert hazard row at top
      let overflow = false;
      for (let c = 0; c < COLS; c++) {
        if (this.grid[(MAX_ROWS - 1) * COLS + c] !== '.') {
          overflow = true;
          break;
        }
      }
      for (let r = MAX_ROWS - 1; r >= 1; r--) {
        for (let c = 0; c < COLS; c++) {
          const dst = r * COLS + c;
          const src = (r - 1) * COLS + c;
          this.grid[dst] = this.grid[src];
          this.hpGrid[dst] = this.hpGrid[src];
        }
      }
      const gapCol = (this.wave + this.bricksBroken) % COLS;
      const gapCol2 = (gapCol + 5) % COLS;
      for (let c = 0; c < COLS; c++) {
        if (c === gapCol || c === gapCol2) {
          this.grid[c] = '.';
          this.hpGrid[c] = 0;
        } else {
          const ch = c % 2 === 0 ? 'A' : 'F';
          this.grid[c] = ch;
          this.hpGrid[c] = cellHp(ch);
          this.flashGrid[c] = 1;
        }
      }
      this.gridSynced = true;
      this.onEvent({ type: 'hazardApplied', atkType: 'garbage', overflow });

      if (overflow) {
        // Clear bottom danger row & apply breach damage
        for (let c = 0; c < COLS; c++) {
          const idx = (MAX_ROWS - 1) * COLS + c;
          this.grid[idx] = '.';
          this.hpGrid[idx] = 0;
        }
        this._loseLife('breach');
      }
    }

    _loseLife(reason) {
      if (!this.alive) return;
      if (this.mode === 'blitz') {
        this.combo = 0;
        this.score = Math.max(0, this.score - 150);
        this.mercyTimer = 1.0;
        this.spawnDockedBall();
        this.onEvent({ type: 'dropPenalty', reason });
        return;
      }
      this.lives = Math.max(0, this.lives - 1);
      this.combo = 0;
      this.powers.wide = 0;
      this.powers.pierce = 0;
      this.powers.laser = 0;
      if (this.lives <= 0) {
        this.alive = false;
        this.balls = [];
        this.capsules = [];
        this.lasers = [];
        this.incoming = [];
        this.onEvent({ type: 'ko', reason });
      } else {
        this.mercyTimer = 1.2;
        this.spawnDockedBall();
        this.onEvent({ type: 'lifeLost', lives: this.lives, reason });
      }
    }

    _damageBrick(idx, dmg, fromBomb) {
      if (idx < 0 || idx >= GRID_LEN) return false;
      const ch = this.grid[idx];
      if (ch === '.' || this.hpGrid[idx] <= 0) return false;
      const rect = brickRect(idx);
      const cx = rect.x + rect.w / 2;
      const cy = rect.y + rect.h / 2;

      this.hpGrid[idx] = Math.max(0, this.hpGrid[idx] - dmg);
      this.flashGrid[idx] = 1.0;

      if (this.hpGrid[idx] > 0) {
        this.score += 35;
        this._addGauge(4);
        this.dirtyCells.push([idx, this.hpGrid[idx] === 1 && ch === '2' ? 'a' : ch]);
        if (this.hpGrid[idx] === 1 && ch === '2') this.grid[idx] = 'a';
        this.onEvent({ type: 'brickHit', idx, x: cx, y: cy, ch });
        return false;
      }

      // Brick destroyed!
      this.grid[idx] = '.';
      this.bricksBroken++;
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.noHitBounces = 0;
      this.dirtyCells.push([idx, '.']);

      const comboMult = 1 + Math.min(3.0, (this.combo - 1) * 0.15);
      const basePts = ch === 'G' ? 250 : ch === 'B' ? 160 : ch === '3' ? 140 : ch === 'A' ? 120 : 80;
      const pts = Math.round(basePts * comboMult);
      this.score += pts;

      const gaugeGain = ch === 'G' ? 36 : ch === 'B' ? 20 : 12 + Math.min(10, this.combo);
      this._addGauge(gaugeGain);

      this.onEvent({
        type: 'brickBreak',
        idx,
        x: cx,
        y: cy,
        ch,
        pts,
        combo: this.combo,
      });

      // Bomb chain reaction!
      if (ch === 'B' && !fromBomb) {
        this.onEvent({ type: 'bomb', x: cx, y: cy });
        const r0 = rect.r;
        const c0 = rect.c;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r0 + dr;
            const nc = c0 + dc;
            if (nr >= 0 && nr < MAX_ROWS && nc >= 0 && nc < COLS) {
              this._damageBrick(nr * COLS + nc, 2, true);
            }
          }
        }
      }

      // Power-up capsule drop chance
      const dropChance = ch === 'G' ? 0.55 : ch === 'F' ? 0.25 : 0.11;
      if (!fromBomb && Math.random() < dropChance && this.capsules.length < 4) {
        const pType = POWER_TYPES[Math.floor(Math.random() * POWER_TYPES.length)];
        this.capsules.push({
          x: cx,
          y: cy,
          vy: 112 + Math.random() * 24,
          type: pType,
        });
      }
      return true;
    }

    _applyPower(pType) {
      this.score += 100;
      if (pType === 'MULTI') {
        const src = this.balls.find((b) => !b.docked) || this.balls[0];
        if (src) {
          if (src.docked) this.launchBalls(0);
          const sp = src.speed;
          const baseAng = Math.atan2(src.vy, src.vx);
          const offsets = [-0.36, 0.36];
          for (const off of offsets) {
            if (this.balls.length >= 6) break;
            const a = baseAng + off;
            let vy = Math.sin(a) * sp;
            if (Math.abs(vy) < sp * 0.35) vy = (vy < 0 ? -1 : 1) * sp * 0.42;
            const vx = Math.cos(a) * sp;
            const mag = Math.hypot(vx, vy) || 1;
            this.balls.push({
              x: src.x,
              y: src.y,
              vx: (vx / mag) * sp,
              vy: (vy / mag) * sp,
              speed: sp,
              docked: false,
              dockTimer: 0,
              aimAngle: a,
              smashBoost: src.smashBoost,
              trail: [],
            });
          }
        }
      } else if (pType === 'WIDE') {
        this.powers.wide = 11.0;
        this.powers.narrow = 0;
      } else if (pType === 'PIERCE') {
        this.powers.pierce = 7.0;
      } else if (pType === 'LASER') {
        this.powers.laser = 8.5;
      } else if (pType === 'SHIELD') {
        this.powers.shield = 13.0;
      }
      this.onEvent({ type: 'powerup', pType, x: this.paddleX, y: PADDLE_Y });
    }

    step(dt) {
      if (!this.alive) return;
      const clampedDt = Math.min(0.05, Math.max(0, dt));

      // Timers
      this.paddleVel = (this.paddleX - this.paddlePrevX) / Math.max(0.001, clampedDt);
      this.paddlePrevX = this.paddleX;

      if (this.mercyTimer > 0) this.mercyTimer = Math.max(0, this.mercyTimer - clampedDt);
      if (this.smashCd > 0) this.smashCd = Math.max(0, this.smashCd - clampedDt);
      if (this.smashWaveTimer > 0) {
        this.smashWaveTimer = Math.max(0, this.smashWaveTimer - clampedDt);
        this.smashWaveY -= 190 * clampedDt;
        this._checkSmashHit();
      }

      for (const k of ['wide', 'pierce', 'laser', 'shield', 'narrow']) {
        if (this.powers[k] > 0) this.powers[k] = Math.max(0, this.powers[k] - clampedDt);
      }

      // Update paddle width smoothly
      const targetW = this.powers.narrow > 0
        ? PADDLE_BASE_W * 0.72
        : this.powers.wide > 0
          ? PADDLE_BASE_W * 1.38
          : PADDLE_BASE_W;
      this.paddleW += (targetW - this.paddleW) * Math.min(1, clampedDt * 12);
      this.setPaddleX(this.paddleX);

      // Decay brick flashes
      for (let i = 0; i < GRID_LEN; i++) {
        if (this.flashGrid[i] > 0) {
          this.flashGrid[i] = Math.max(0, this.flashGrid[i] - clampedDt * 5.5);
        }
      }

      // Tick incoming attack warnings
      for (let i = this.incoming.length - 1; i >= 0; i--) {
        const inc = this.incoming[i];
        inc.timer -= clampedDt;
        if (inc.timer <= 0) {
          this.incoming.splice(i, 1);
          this.applyIncomingEffect(inc.atkType);
          if (!this.alive) return;
        }
      }

      // Twin Laser auto-fire
      if (this.powers.laser > 0 && !this.balls.every((b) => b.docked)) {
        this.laserFireAcc += clampedDt;
        if (this.laserFireAcc >= 0.42) {
          this.laserFireAcc = 0;
          const off = Math.max(12, this.paddleW / 2 - 8);
          this.lasers.push(
            { x: this.paddleX - off, y: PADDLE_Y - 6, vy: -480 },
            { x: this.paddleX + off, y: PADDLE_Y - 6, vy: -480 }
          );
          this.onEvent({ type: 'laser' });
        }
      }

      // Step lasers
      for (let i = this.lasers.length - 1; i >= 0; i--) {
        const l = this.lasers[i];
        l.y += l.vy * clampedDt;
        if (l.y < 8) {
          this.lasers.splice(i, 1);
          continue;
        }
        let hit = false;
        for (let idx = 0; idx < GRID_LEN; idx++) {
          if (this.grid[idx] === '.' || this.hpGrid[idx] <= 0) continue;
          const r = brickRect(idx);
          if (l.x >= r.x && l.x <= r.x + r.w && l.y >= r.y && l.y <= r.y + r.h) {
            this._damageBrick(idx, 1, false);
            hit = true;
            break;
          }
        }
        if (hit) this.lasers.splice(i, 1);
      }

      // Step falling power-up capsules
      for (let i = this.capsules.length - 1; i >= 0; i--) {
        const cap = this.capsules[i];
        cap.y += cap.vy * clampedDt;
        if (
          cap.y + 8 >= PADDLE_Y - 2 &&
          cap.y - 8 <= PADDLE_Y + PADDLE_H + 4 &&
          Math.abs(cap.x - this.paddleX) <= this.paddleW / 2 + 12
        ) {
          this.capsules.splice(i, 1);
          this._applyPower(cap.type);
          continue;
        }
        if (cap.y > HEIGHT + 20) {
          this.capsules.splice(i, 1);
        }
      }

      // Step balls with anti-tunneling sub-steps
      for (let bi = this.balls.length - 1; bi >= 0; bi--) {
        const b = this.balls[bi];
        if (b.docked) {
          b.dockTimer += clampedDt;
          b.x = this.paddleX;
          b.y = PADDLE_Y - BALL_R - 1;
          b.aimAngle = -Math.PI / 2 + Math.sin(b.dockTimer * 2.6) * 0.42;
          if (b.dockTimer >= 4.2) {
            this.launchBalls();
          }
          continue;
        }

        if (b.smashBoost > 0) {
          b.smashBoost = Math.max(0, b.smashBoost - clampedDt);
          if (b.smashBoost === 0) {
            const mag = Math.hypot(b.vx, b.vy) || 1;
            b.vx = (b.vx / mag) * b.speed;
            b.vy = (b.vy / mag) * b.speed;
          }
        }

        const totalMove = Math.hypot(b.vx, b.vy) * clampedDt;
        const steps = Math.max(1, Math.ceil(totalMove / 4.0));
        const subDt = clampedDt / steps;

        let dropped = false;
        for (let s = 0; s < steps; s++) {
          b.x += b.vx * subDt;
          b.y += b.vy * subDt;

          // Side walls
          if (b.x - BALL_R < 4) {
            b.x = 4 + BALL_R;
            b.vx = Math.abs(b.vx);
            this.onEvent({ type: 'wall' });
          } else if (b.x + BALL_R > WIDTH - 4) {
            b.x = WIDTH - 4 - BALL_R;
            b.vx = -Math.abs(b.vx);
            this.onEvent({ type: 'wall' });
          }
          // Top wall
          if (b.y - BALL_R < 4) {
            b.y = 4 + BALL_R;
            b.vy = Math.abs(b.vy);
            this.onEvent({ type: 'wall' });
          }

          // Floor Shield barrier
          if (this.powers.shield > 0 && b.vy > 0 && b.y + BALL_R >= SHIELD_Y && b.y - BALL_R <= SHIELD_Y + 8) {
            b.y = SHIELD_Y - BALL_R;
            b.vy = -Math.abs(b.vy);
            this.powers.shield = 0; // One-time save barrier (or lasts until hit/expire)
            this.onEvent({ type: 'shieldSave', x: b.x, y: SHIELD_Y });
          }

          // Paddle collision
          const pLeft = this.paddleX - this.paddleW / 2 - 2;
          const pRight = this.paddleX + this.paddleW / 2 + 2;
          if (
            b.vy > 0 &&
            b.y + BALL_R >= PADDLE_Y &&
            b.y - BALL_R <= PADDLE_Y + PADDLE_H &&
            b.x + BALL_R >= pLeft &&
            b.x - BALL_R <= pRight
          ) {
            b.y = PADDLE_Y - BALL_R - 0.5;
            const rel = Math.max(-1, Math.min(1, (b.x - this.paddleX) / (this.paddleW / 2)));
            const english = Math.max(-0.18, Math.min(0.18, this.paddleVel * 0.00045));
            const maxAngle = 1.08; // ~62 deg
            const angle = -Math.PI / 2 + Math.max(-maxAngle, Math.min(maxAngle, rel * 1.04 + english));
            const curSpd = b.smashBoost > 0 ? b.speed * 1.25 : b.speed;
            b.vx = Math.cos(angle) * curSpd;
            b.vy = Math.sin(angle) * curSpd;
            this.combo = 0;
            this.noHitBounces = 0;
            this.onEvent({ type: 'paddle', x: b.x, y: PADDLE_Y, smash: b.smashBoost > 0 });
            if (this.smashWaveTimer > 0) this._checkSmashHit();
            continue;
          }

          // Bricks collision
          if (b.y + BALL_R >= TOP_Y && b.y - BALL_R <= DANGER_Y) {
            const minC = Math.max(0, Math.floor((b.x - BALL_R - LEFT_X) / STEP_X));
            const maxC = Math.min(COLS - 1, Math.floor((b.x + BALL_R - LEFT_X) / STEP_X));
            const minR = Math.max(0, Math.floor((b.y - BALL_R - TOP_Y) / STEP_Y));
            const maxR = Math.min(MAX_ROWS - 1, Math.floor((b.y + BALL_R - TOP_Y) / STEP_Y));
            let bouncedBrick = false;

            for (let r = minR; r <= maxR; r++) {
              for (let c = minC; c <= maxC; c++) {
                const idx = r * COLS + c;
                if (this.grid[idx] === '.' || this.hpGrid[idx] <= 0) continue;
                const br = brickRect(idx);
                const closestX = Math.max(br.x, Math.min(b.x, br.x + br.w));
                const closestY = Math.max(br.y, Math.min(b.y, br.y + br.h));
                const dx = b.x - closestX;
                const dy = b.y - closestY;
                if (dx * dx + dy * dy <= BALL_R * BALL_R) {
                  const pierce = this.powers.pierce > 0 || b.smashBoost > 0;
                  const ch = this.grid[idx];
                  const wasHp = this.hpGrid[idx];
                  const dmg = b.smashBoost > 0 ? 2 : 1;
                  this._damageBrick(idx, dmg, false);

                  if (ch === 'F') {
                    // Brief chill indicator without stalling gameplay
                    b.speed = Math.max(BASE_BALL_SPEED * 0.88, b.speed - 12);
                  }

                  if (!pierce || (wasHp > dmg && !bouncedBrick)) {
                    const overlapX = (br.w / 2 + BALL_R) - Math.abs(b.x - (br.x + br.w / 2));
                    const overlapY = (br.h / 2 + BALL_R) - Math.abs(b.y - (br.y + br.h / 2));
                    if (overlapX < overlapY) {
                      b.vx = (b.x < br.x + br.w / 2) ? -Math.abs(b.vx) : Math.abs(b.vx);
                    } else {
                      b.vy = (b.y < br.y + br.h / 2) ? -Math.abs(b.vy) : Math.abs(b.vy);
                    }
                    bouncedBrick = true;
                  }
                  if (bouncedBrick) break;
                }
              }
              if (bouncedBrick) break;
            }
          }

          // Bottom out check
          if (b.y - BALL_R > HEIGHT + 6) {
            dropped = true;
            break;
          }
        }

        if (dropped) {
          this.balls.splice(bi, 1);
          continue;
        }

        // Enforce minimum vertical speed so ball never loops horizontally forever
        const spd = Math.hypot(b.vx, b.vy) || b.speed;
        const minVy = spd * 0.32;
        if (Math.abs(b.vy) < minVy) {
          b.vy = (b.vy < 0 ? -1 : 1) * minVy;
          const remVx = Math.sqrt(Math.max(1, spd * spd - b.vy * b.vy));
          b.vx = (b.vx < 0 ? -1 : 1) * remVx;
        }

        // Update trail
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 9) b.trail.shift();
      }

      // If all balls dropped
      if (this.balls.length === 0 && this.alive) {
        this._loseLife('drop');
      }

      // Check wave clear
      if (this.alive && this.remainingBricksCount() === 0) {
        this.score += 500 + this.wave * 150;
        this._addGauge(60);
        if (this.mode === 'survival' && this.lives < 3 && this.wave % 2 === 0) {
          this.lives++;
        }
        this.loadWave(this.wave + 1, false);
        // Reset docked ball on wave clear for a crisp breather
        const keepMulti = this.balls.length > 1;
        if (!keepMulti) {
          this.spawnDockedBall();
        } else {
          for (const b of this.balls) {
            if (b.y < DANGER_Y + 20) {
              b.y = PADDLE_Y - 22;
              b.vy = -Math.abs(b.vy);
            }
          }
        }
      }
    }
  }

  class BreakoutAI {
    constructor(difficulty) {
      this.difficulty = difficulty || 'normal';
      this.targetX = WIDTH / 2;
      this.recalcTimer = 0;
      this.jitter = 0;
      this.launchWait = 0.6;
    }

    update(engine, dt) {
      if (!engine || !engine.alive) return;

      // Launch docked ball after slight delay
      if (engine.balls.some((b) => b.docked)) {
        this.launchWait -= dt;
        if (this.launchWait <= 0) {
          this.launchWait = 0.5 + Math.random() * 0.4;
          engine.launchBalls((Math.random() - 0.5) * 0.65);
        }
      }

      const cfg = this.difficulty === 'hard'
        ? { react: 0.05, speed: 460, err: 8, smashRate: 0.72 }
        : this.difficulty === 'easy'
          ? { react: 0.19, speed: 245, err: 28, smashRate: 0.18 }
          : { react: 0.10, speed: 345, err: 17, smashRate: 0.42 };

      this.recalcTimer -= dt;
      if (this.recalcTimer <= 0) {
        this.recalcTimer = cfg.react;
        this.jitter = (Math.random() - 0.5) * 2 * cfg.err;

        // Track lowest descending ball or closest capsule
        let targetBall = null;
        let bestScore = -1e9;
        for (const b of engine.balls) {
          if (b.docked) continue;
          const threat = b.y + (b.vy > 0 ? 180 : 0);
          if (threat > bestScore) {
            bestScore = threat;
            targetBall = b;
          }
        }

        if (targetBall) {
          let aimX = targetBall.x;
          if (targetBall.vy > 0 && targetBall.y < PADDLE_Y) {
            const t = (PADDLE_Y - targetBall.y) / Math.max(40, targetBall.vy);
            let pred = targetBall.x + targetBall.vx * t;
            // Reflect prediction once off walls
            if (pred < 10) pred = 20 - pred;
            if (pred > WIDTH - 10) pred = 2 * (WIDTH - 10) - pred;
            aimX = pred;
          }
          // Try catching nearby capsule if ball is high up
          if (targetBall.y < 230 && engine.capsules.length > 0) {
            aimX = engine.capsules[0].x;
          }
          this.targetX = aimX + this.jitter;
        }
      }

      const diff = this.targetX - engine.paddleX;
      const maxStep = cfg.speed * dt;
      if (Math.abs(diff) <= maxStep) {
        engine.setPaddleX(this.targetX);
      } else {
        engine.movePaddleBy(Math.sign(diff) * maxStep);
      }

      // Smart Smash timing
      if (engine.smashCd <= 0 && Math.random() < cfg.smashRate) {
        for (const b of engine.balls) {
          if (!b.docked && b.vy > 0 && b.y >= PADDLE_Y - 40 && b.y <= PADDLE_Y - 8 && Math.abs(b.x - engine.paddleX) < engine.paddleW * 0.5) {
            engine.triggerSmash();
            break;
          }
        }
      }
    }
  }

  global.BREAKOUT = {
    COLS,
    MAX_ROWS,
    GRID_LEN,
    WIDTH,
    HEIGHT,
    LEFT_X,
    TOP_Y,
    BRICK_W,
    BRICK_H,
    STEP_X,
    STEP_Y,
    DANGER_Y,
    PADDLE_Y,
    PADDLE_H,
    PADDLE_BASE_W,
    SHIELD_Y,
    BALL_R,
    VALID_CELLS,
    cellHp,
    isValidCell,
    isValidGrid,
    generateWaveGrid,
    brickRect,
    BreakoutEngine,
    BreakoutAI,
  };
})(window);
