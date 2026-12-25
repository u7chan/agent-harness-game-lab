// Deterministic Guideline SRS Competitive Tetris Engine + CPU AI.
// Uses Mulberry32 seeded PRNG so P2P Host & Guests receive identical 7-bag queues.
(function (global) {
  'use strict';

  const COLS = 10;
  const VISIBLE_ROWS = 20;
  const BUFFER_ROWS = 4;
  const TOTAL_ROWS = VISIBLE_ROWS + BUFFER_ROWS;

  const PIECE_TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
  const VALID_CELL_CHARS = new Set(['.', 'I', 'O', 'T', 'S', 'Z', 'J', 'L', 'G']);

  // SRS piece shapes in screen coordinates (x right, y down).
  const SHAPES = {
    I: [
      [[0, 1], [1, 1], [2, 1], [3, 1]],
      [[2, 0], [2, 1], [2, 2], [2, 3]],
      [[0, 2], [1, 2], [2, 2], [3, 2]],
      [[1, 0], [1, 1], [1, 2], [1, 3]],
    ],
    O: [
      [[1, 0], [2, 0], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [2, 1]],
    ],
    T: [
      [[1, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [1, 1], [2, 1], [1, 2]],
      [[0, 1], [1, 1], [2, 1], [1, 2]],
      [[1, 0], [0, 1], [1, 1], [1, 2]],
    ],
    S: [
      [[1, 0], [2, 0], [0, 1], [1, 1]],
      [[1, 0], [1, 1], [2, 1], [2, 2]],
      [[1, 1], [2, 1], [0, 2], [1, 2]],
      [[0, 0], [0, 1], [1, 1], [1, 2]],
    ],
    Z: [
      [[0, 0], [1, 0], [1, 1], [2, 1]],
      [[2, 0], [1, 1], [2, 1], [1, 2]],
      [[0, 1], [1, 1], [1, 2], [2, 2]],
      [[1, 0], [0, 1], [1, 1], [0, 2]],
    ],
    J: [
      [[0, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [2, 0], [1, 1], [1, 2]],
      [[0, 1], [1, 1], [2, 1], [2, 2]],
      [[1, 0], [1, 1], [0, 2], [1, 2]],
    ],
    L: [
      [[2, 0], [0, 1], [1, 1], [2, 1]],
      [[1, 0], [1, 1], [1, 2], [2, 2]],
      [[0, 1], [1, 1], [2, 1], [0, 2]],
      [[0, 0], [1, 0], [1, 1], [1, 2]],
    ],
  };

  // Official SRS Wall Kick tables converted to screen coords (+y = down).
  const KICKS_JLSTZ = {
    '0>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '1>0': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '1>2': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    '2>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    '2>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    '3>2': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '3>0': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    '0>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  };

  const KICKS_I = {
    '0>1': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
    '1>0': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
    '1>2': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
    '2>1': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
    '2>3': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
    '3>2': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
    '3>0': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
    '0>3': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  };

  const COMBO_TABLE = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5];

  const LOCK_DELAY_MS = 500;
  const MAX_LOCK_RESETS = 15;
  const GARBAGE_GRACE_MS = 650;
  const MAX_GARBAGE_PER_DROP = 8;

  function mulberry32(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeEmptyBoard() {
    const grid = [];
    for (let y = 0; y < TOTAL_ROWS; y++) {
      grid.push(new Array(COLS).fill(null));
    }
    return grid;
  }

  class TetrisBoard {
    constructor(seed, options = {}) {
      this.seed = (seed >>> 0) || 123456;
      this.rng = mulberry32(this.seed);
      this.garbageRng = mulberry32((this.seed ^ 0x9e3779b9) >>> 0);
      this.baseLevel = Math.max(1, Math.min(15, Number(options.level) || 1));
      this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
      this.reset(this.seed, this.baseLevel);
    }

    reset(seed, level) {
      if (seed != null) this.seed = (seed >>> 0) || 123456;
      if (level != null) this.baseLevel = Math.max(1, Math.min(15, Number(level) || 1));
      this.rng = mulberry32(this.seed);
      this.garbageRng = mulberry32((this.seed ^ 0x9e3779b9) >>> 0);
      this.grid = makeEmptyBoard();
      this.queue = [];
      this.holdType = null;
      this.holdUsed = false;
      this.active = null;
      this.alive = true;

      this.score = 0;
      this.lines = 0;
      this.attackSent = 0;
      this.combo = -1;
      this.maxCombo = 0;
      this.b2b = false;
      this.ko = 0;
      this.piecesPlaced = 0;
      this.elapsedMs = 0;

      this.gravityAcc = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.lowestY = 0;
      this.lastRotate = false;
      this.lastKickIdx = 0;
      this.lastAttackerId = null;

      this.garbageQueue = []; // [{ lines, holeCol, delayMs, fromId }]
      this._refillQueue();
      this._spawnNext();
    }

    _refillQueue() {
      while (this.queue.length < 14) {
        const bag = PIECE_TYPES.slice();
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(this.rng() * (i + 1));
          const tmp = bag[i];
          bag[i] = bag[j];
          bag[j] = tmp;
        }
        for (const t of bag) this.queue.push(t);
      }
    }

    getLevel() {
      const timeBonus = Math.floor(this.elapsedMs / 30000);
      const lineBonus = Math.floor(this.lines / 15);
      return Math.min(20, this.baseLevel + Math.max(timeBonus, lineBonus));
    }

    getGravityMs() {
      const lv = this.getLevel();
      // Smooth modern curve: lv1 ~850ms, lv5 ~420ms, lv10 ~165ms, lv15 ~55ms, lv20 ~20ms
      return Math.max(18, Math.round(920 * Math.pow(0.82, lv - 1)));
    }

    getCells(type, rot, px, py) {
      const shape = SHAPES[type][rot & 3];
      return shape.map(([dx, dy]) => [px + dx, py + dy]);
    }

    canPlace(type, rot, px, py) {
      const shape = SHAPES[type][rot & 3];
      for (let i = 0; i < 4; i++) {
        const cx = px + shape[i][0];
        const cy = py + shape[i][1];
        if (cx < 0 || cx >= COLS || cy >= TOTAL_ROWS) return false;
        if (cy >= 0 && this.grid[cy][cx] !== null) return false;
      }
      return true;
    }

    _spawnPiece(type) {
      const px = 3;
      let py = BUFFER_ROWS - 2; // rows 2-3, right above visible top (row 4)
      if (!this.canPlace(type, 0, px, py)) {
        py = BUFFER_ROWS - 3;
        if (!this.canPlace(type, 0, px, py)) {
          this.active = null;
          this.alive = false;
          this.onEvent({ type: 'topout', attackerId: this.lastAttackerId });
          return false;
        }
      }
      this.active = { type, rot: 0, x: px, y: py };
      this.gravityAcc = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.lowestY = py;
      this.lastRotate = false;
      this.lastKickIdx = 0;
      // Drop 1 row immediately if space is open so piece enters visible top briskly
      if (this.canPlace(type, 0, px, py + 1)) {
        this.active.y += 1;
        this.lowestY = this.active.y;
      }
      return true;
    }

    _spawnNext() {
      this._refillQueue();
      const nextType = this.queue.shift();
      this._refillQueue();
      this.holdUsed = false;
      return this._spawnPiece(nextType);
    }

    isGrounded() {
      if (!this.active) return false;
      return !this.canPlace(this.active.type, this.active.rot, this.active.x, this.active.y + 1);
    }

    getGhostY() {
      if (!this.active) return 0;
      let gy = this.active.y;
      while (this.canPlace(this.active.type, this.active.rot, this.active.x, gy + 1)) {
        gy++;
      }
      return gy;
    }

    _onMoveOrRotateWhileGrounded() {
      if (this.isGrounded() && this.lockResets < MAX_LOCK_RESETS) {
        this.lockTimer = 0;
        this.lockResets++;
      }
    }

    move(dx) {
      if (!this.alive || !this.active) return false;
      const nx = this.active.x + dx;
      if (!this.canPlace(this.active.type, this.active.rot, nx, this.active.y)) return false;
      this.active.x = nx;
      this.lastRotate = false;
      this._onMoveOrRotateWhileGrounded();
      this.onEvent({ type: 'move', dx });
      return true;
    }

    rotate(dir) {
      if (!this.alive || !this.active) return false;
      const from = this.active.rot;
      const to = (from + (dir > 0 ? 1 : 3)) & 3;
      if (this.active.type === 'O') {
        this.active.rot = to;
        this.lastRotate = true;
        this.lastKickIdx = 0;
        this._onMoveOrRotateWhileGrounded();
        this.onEvent({ type: 'rotate', dir });
        return true;
      }
      const key = `${from}>${to}`;
      const kicks = this.active.type === 'I' ? KICKS_I[key] : KICKS_JLSTZ[key];
      for (let i = 0; i < kicks.length; i++) {
        const [kx, ky] = kicks[i];
        const nx = this.active.x + kx;
        const ny = this.active.y + ky;
        if (this.canPlace(this.active.type, to, nx, ny)) {
          this.active.x = nx;
          this.active.y = ny;
          this.active.rot = to;
          this.lastRotate = true;
          this.lastKickIdx = i;
          if (ny > this.lowestY) {
            this.lowestY = ny;
            this.lockResets = 0;
          }
          this._onMoveOrRotateWhileGrounded();
          this.onEvent({ type: 'rotate', dir, kick: i });
          return true;
        }
      }
      return false;
    }

    softDropStep() {
      if (!this.alive || !this.active) return false;
      if (this.canPlace(this.active.type, this.active.rot, this.active.x, this.active.y + 1)) {
        this.active.y += 1;
        this.score += 1;
        this.gravityAcc = 0;
        this.lastRotate = false;
        if (this.active.y > this.lowestY) {
          this.lowestY = this.active.y;
          this.lockResets = 0;
        }
        this.onEvent({ type: 'softdrop' });
        return true;
      }
      return false;
    }

    hardDrop() {
      if (!this.alive || !this.active) return 0;
      const startY = this.active.y;
      const ghostY = this.getGhostY();
      const dist = ghostY - startY;
      const trailCells = this.getCells(this.active.type, this.active.rot, this.active.x, startY);
      const pieceType = this.active.type;
      this.active.y = ghostY;
      if (dist > 0) {
        this.score += dist * 2;
        this.lastRotate = false;
      }
      this.onEvent({
        type: 'harddrop',
        pieceType,
        dist,
        startY,
        endY: ghostY,
        cells: trailCells,
      });
      this._lockActive();
      return dist;
    }

    hold() {
      if (!this.alive || !this.active || this.holdUsed) return false;
      const current = this.active.type;
      this.holdUsed = true;
      if (this.holdType === null) {
        this.holdType = current;
        this._refillQueue();
        const nextType = this.queue.shift();
        this._refillQueue();
        this._spawnPiece(nextType);
      } else {
        const swap = this.holdType;
        this.holdType = current;
        this._spawnPiece(swap);
      }
      this.onEvent({ type: 'hold', piece: this.holdType });
      return true;
    }

    _detectTSpin() {
      if (!this.active || this.active.type !== 'T' || !this.lastRotate) return 'none';
      const cx = this.active.x + 1;
      const cy = this.active.y + 1;
      const corners = [
        [cx - 1, cy - 1], // 0: TL
        [cx + 1, cy - 1], // 1: TR
        [cx + 1, cy + 1], // 2: BR
        [cx - 1, cy + 1], // 3: BL
      ];
      const occ = corners.map(([x, y]) => {
        if (x < 0 || x >= COLS || y >= TOTAL_ROWS) return true;
        if (y < 0) return false;
        return this.grid[y][x] !== null;
      });
      const count = occ.filter(Boolean).length;
      if (count < 3) return 'none';
      // Front corners depend on rotation state
      const frontByRot = [[0, 1], [1, 2], [2, 3], [3, 0]][this.active.rot & 3];
      const frontBoth = occ[frontByRot[0]] && occ[frontByRot[1]];
      if (frontBoth || this.lastKickIdx === 4) return 'full';
      return 'mini';
    }

    _lockActive() {
      if (!this.active) return;
      const piece = this.active;
      const tSpin = this._detectTSpin();
      const cells = this.getCells(piece.type, piece.rot, piece.x, piece.y);
      let allAboveVisible = true;
      for (const [cx, cy] of cells) {
        if (cy >= BUFFER_ROWS) allAboveVisible = false;
        if (cy >= 0 && cy < TOTAL_ROWS && cx >= 0 && cx < COLS) {
          this.grid[cy][cx] = piece.type;
        }
      }
      this.piecesPlaced++;
      this.active = null;

      if (allAboveVisible) {
        this.alive = false;
        this.onEvent({ type: 'topout', attackerId: this.lastAttackerId });
        return;
      }

      // Check cleared lines
      const clearedRows = [];
      for (let y = 0; y < TOTAL_ROWS; y++) {
        let full = true;
        for (let x = 0; x < COLS; x++) {
          if (this.grid[y][x] === null) {
            full = false;
            break;
          }
        }
        if (full) clearedRows.push(y);
      }

      const clearedCount = clearedRows.length;
      const clearedRowColors = clearedRows.map((y) => this.grid[y].slice());
      if (clearedCount > 0) {
        for (let i = clearedRows.length - 1; i >= 0; i--) {
          this.grid.splice(clearedRows[i], 1);
        }
        while (this.grid.length < TOTAL_ROWS) {
          this.grid.unshift(new Array(COLS).fill(null));
        }
      }

      // Check perfect clear (All Clear)
      let allClear = false;
      if (clearedCount > 0) {
        allClear = true;
        outer: for (let y = 0; y < TOTAL_ROWS; y++) {
          for (let x = 0; x < COLS; x++) {
            if (this.grid[y][x] !== null) {
              allClear = false;
              break outer;
            }
          }
        }
      }

      if (clearedCount > 0) {
        this.lines += clearedCount;
        this.combo += 1;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;

        const isDifficult = clearedCount === 4 || (tSpin !== 'none');
        const wasB2B = this.b2b;
        const b2bTriggered = isDifficult && wasB2B;
        if (isDifficult) this.b2b = true;
        else this.b2b = false;

        // Base competitive attack calculation
        let attack = 0;
        let clearName = '';
        if (tSpin === 'full') {
          attack = clearedCount * 2; // 2 / 4 / 6
          clearName = clearedCount === 1 ? 'T-SPIN SINGLE' : clearedCount === 2 ? 'T-SPIN DOUBLE' : 'T-SPIN TRIPLE';
        } else if (tSpin === 'mini') {
          attack = clearedCount >= 2 ? 1 : 0;
          clearName = 'T-SPIN MINI';
        } else if (clearedCount === 1) {
          attack = 0;
          clearName = 'SINGLE';
        } else if (clearedCount === 2) {
          attack = 1;
          clearName = 'DOUBLE';
        } else if (clearedCount === 3) {
          attack = 2;
          clearName = 'TRIPLE';
        } else if (clearedCount >= 4) {
          attack = 4;
          clearName = 'TETRIS!';
        }

        if (b2bTriggered && attack > 0) attack += 1;
        const comboBonus = COMBO_TABLE[Math.min(this.combo, COMBO_TABLE.length - 1)] || 0;
        attack += comboBonus;
        if (allClear) attack += 10;

        // Score calculation
        const lv = this.getLevel();
        const basePoints = [0, 100, 300, 500, 800][Math.min(4, clearedCount)] || 800;
        const mult = (tSpin === 'full' ? 2 : 1) * (b2bTriggered ? 1.5 : 1);
        this.score += Math.round(basePoints * mult * lv) + this.combo * 50 * lv + (allClear ? 2000 : 0);

        // Cancel incoming garbage first!
        let offsetLines = 0;
        let outgoing = attack;
        while (outgoing > 0 && this.garbageQueue.length > 0) {
          const head = this.garbageQueue[0];
          if (head.lines <= outgoing) {
            outgoing -= head.lines;
            offsetLines += head.lines;
            this.garbageQueue.shift();
          } else {
            head.lines -= outgoing;
            offsetLines += outgoing;
            outgoing = 0;
          }
        }

        if (outgoing > 0) {
          this.attackSent += outgoing;
        }

        const holeCol = Math.floor(this.garbageRng() * COLS);
        this.onEvent({
          type: 'clear',
          lines: clearedCount,
          rows: clearedRows,
          rowColors: clearedRowColors,
          clearName,
          tSpin,
          b2b: b2bTriggered,
          combo: this.combo,
          allClear,
          totalAttack: attack,
          offsetLines,
          outgoing,
          holeCol,
        });
      } else {
        this.combo = -1;
        this.onEvent({ type: 'lock', cells, pieceType: piece.type });
        // Apply ready incoming garbage when no line was cleared
        this._applyPendingGarbage();
      }

      if (this.alive) {
        this._spawnNext();
      }
    }

    queueGarbage(lines, holeCol, fromId) {
      if (!this.alive) return;
      const n = Math.max(0, Math.min(16, Math.floor(lines)));
      if (n <= 0) return;
      const col = Number.isInteger(holeCol) && holeCol >= 0 && holeCol < COLS
        ? holeCol
        : Math.floor(this.garbageRng() * COLS);
      this.garbageQueue.push({
        lines: n,
        holeCol: col,
        delayMs: GARBAGE_GRACE_MS,
        fromId: fromId || null,
      });
      this.onEvent({ type: 'garbage_queued', lines: n, fromId: fromId || null });
    }

    getPendingGarbageCount() {
      let sum = 0;
      for (const g of this.garbageQueue) sum += g.lines;
      return sum;
    }

    _applyPendingGarbage() {
      let budget = MAX_GARBAGE_PER_DROP;
      let totalInserted = 0;
      let topOut = false;

      while (budget > 0 && this.garbageQueue.length > 0 && this.garbageQueue[0].delayMs <= 0) {
        const entry = this.garbageQueue[0];
        const take = Math.min(budget, entry.lines);
        this.lastAttackerId = entry.fromId || this.lastAttackerId;
        for (let i = 0; i < take; i++) {
          const evicted = this.grid.shift();
          if (evicted && evicted.some((c) => c !== null)) {
            topOut = true;
          }
          const row = new Array(COLS).fill('G');
          row[entry.holeCol] = null;
          this.grid.push(row);
          totalInserted++;
        }
        entry.lines -= take;
        budget -= take;
        if (entry.lines <= 0) this.garbageQueue.shift();
      }

      if (totalInserted > 0) {
        this.onEvent({ type: 'garbage_applied', lines: totalInserted });
      }
      if (topOut) {
        this.alive = false;
        this.active = null;
        this.onEvent({ type: 'topout', attackerId: this.lastAttackerId });
      }
    }

    tick(dtMs) {
      if (!this.alive) return;
      this.elapsedMs += dtMs;

      for (const g of this.garbageQueue) {
        if (g.delayMs > 0) g.delayMs = Math.max(0, g.delayMs - dtMs);
      }

      if (!this.active) return;

      const gravMs = this.getGravityMs();
      if (!this.isGrounded()) {
        this.gravityAcc += dtMs;
        while (this.gravityAcc >= gravMs && !this.isGrounded()) {
          this.gravityAcc -= gravMs;
          this.active.y += 1;
          this.lastRotate = false;
          if (this.active.y > this.lowestY) {
            this.lowestY = this.active.y;
            this.lockResets = 0;
          }
        }
        if (!this.isGrounded()) {
          this.lockTimer = 0;
        }
      } else {
        this.lockTimer += dtMs;
        if (this.lockTimer >= LOCK_DELAY_MS) {
          this._lockActive();
        }
      }
    }

    getLockProgress() {
      if (!this.active || !this.isGrounded()) return 0;
      return Math.min(1, this.lockTimer / LOCK_DELAY_MS);
    }

    getMaxStackHeight() {
      for (let y = BUFFER_ROWS; y < TOTAL_ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          if (this.grid[y][x] !== null) return TOTAL_ROWS - y;
        }
      }
      return 0;
    }

    // Compact 200-char string of the 10x20 visible board for low-bandwidth P2P sync.
    serializeBoard() {
      let out = '';
      for (let y = BUFFER_ROWS; y < TOTAL_ROWS; y++) {
        const row = this.grid[y];
        for (let x = 0; x < COLS; x++) {
          out += row[x] || '.';
        }
      }
      return out;
    }

    serializeActive() {
      if (!this.active) return null;
      return {
        t: this.active.type,
        x: this.active.x,
        y: this.active.y - BUFFER_ROWS,
        r: this.active.rot,
      };
    }

    serializeSnapshotPlayer() {
      return {
        b: this.serializeBoard(),
        a: this.serializeActive(),
        s: this.score,
        l: this.lines,
        g: this.getPendingGarbageCount(),
        k: this.ko,
        al: this.alive,
        c: Math.max(0, this.combo),
        as: this.attackSent,
      };
    }
  }

  // Validate a 200-char board string coming over the network.
  function sanitizeBoardString(raw) {
    if (typeof raw !== 'string' || raw.length !== COLS * VISIBLE_ROWS) return null;
    for (let i = 0; i < raw.length; i++) {
      if (!VALID_CELL_CHARS.has(raw[i])) return null;
    }
    return raw;
  }

  function sanitizeActivePiece(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (!PIECE_TYPES.includes(raw.t)) return null;
    const x = Number(raw.x);
    const y = Number(raw.y);
    const r = Number(raw.r);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r)) return null;
    if (x < -3 || x > COLS + 2 || y < -5 || y > VISIBLE_ROWS + 2) return null;
    return { t: raw.t, x: Math.round(x), y: Math.round(y), r: ((Math.round(r) % 4) + 4) % 4 };
  }

  // Competitive CPU opponent AI for VS CPU mode.
  class TetrisAI {
    constructor(board, difficulty = 'normal') {
      this.board = board;
      this.setDifficulty(difficulty);
      this.plan = null;
      this.stepTimer = 0;
      this.plannedPieceCount = -1;
    }

    setDifficulty(diff) {
      this.difficulty = diff || 'normal';
      if (diff === 'easy') {
        this.stepMs = 215;
        this.noise = 3.2;
        this.useHold = false;
      } else if (diff === 'hard') {
        this.stepMs = 74;
        this.noise = 0.15;
        this.useHold = true;
      } else {
        this.stepMs = 130;
        this.noise = 0.85;
        this.useHold = true;
      }
    }

    _evaluatePlacement(grid, type, rot, px) {
      // Find drop Y
      let py = BUFFER_ROWS - 2;
      const shape = SHAPES[type][rot & 3];
      const fits = (x, y) => {
        for (let i = 0; i < 4; i++) {
          const cx = x + shape[i][0];
          const cy = y + shape[i][1];
          if (cx < 0 || cx >= COLS || cy >= TOTAL_ROWS) return false;
          if (cy >= 0 && grid[cy][cx] !== null) return false;
        }
        return true;
      };
      if (!fits(px, py)) return -1e9;
      while (fits(px, py + 1)) py++;

      // Copy grid lightly
      const sim = grid.map((r) => r.slice());
      for (let i = 0; i < 4; i++) {
        const cx = px + shape[i][0];
        const cy = py + shape[i][1];
        if (cy < 0) return -1e9;
        sim[cy][cx] = type;
      }

      // Count & remove full lines
      let cleared = 0;
      for (let y = TOTAL_ROWS - 1; y >= 0; y--) {
        let full = true;
        for (let x = 0; x < COLS; x++) {
          if (sim[y][x] === null) {
            full = false;
            break;
          }
        }
        if (full) {
          cleared++;
          sim.splice(y, 1);
          sim.unshift(new Array(COLS).fill(null));
          y++;
        }
      }

      // Compute column heights & holes
      const heights = new Array(COLS).fill(0);
      let holes = 0;
      let maxH = 0;
      let aggH = 0;
      for (let x = 0; x < COLS; x++) {
        let seenBlock = false;
        for (let y = 0; y < TOTAL_ROWS; y++) {
          if (sim[y][x] !== null) {
            if (!seenBlock) {
              heights[x] = TOTAL_ROWS - y;
              seenBlock = true;
            }
          } else if (seenBlock) {
            holes++;
          }
        }
        aggH += heights[x];
        if (heights[x] > maxH) maxH = heights[x];
      }

      let bump = 0;
      for (let x = 0; x < COLS - 1; x++) {
        bump += Math.abs(heights[x] - heights[x + 1]);
      }

      // Reward big clears aggressively when safe, or quick clears when danger high
      let clearScore = cleared * 0.78;
      if (cleared === 4) clearScore = 5.4;
      else if (cleared === 3) clearScore = 3.0;
      else if (cleared === 2) clearScore = 1.6;
      if (maxH > 12 && cleared > 0) clearScore += cleared * 1.4;

      const dangerPenalty = maxH > 13 ? (maxH - 13) * 1.4 : 0;
      return (
        clearScore
        - 0.48 * aggH
        - 0.72 * holes
        - 0.21 * bump
        - dangerPenalty
        + (Math.random() - 0.5) * this.noise
      );
    }

    _bestForType(type) {
      let best = { score: -1e9, rot: 0, x: 3 };
      const rotCount = type === 'O' ? 1 : 4;
      for (let r = 0; r < rotCount; r++) {
        for (let x = -2; x < COLS + 1; x++) {
          const sc = this._evaluatePlacement(this.board.grid, type, r, x);
          if (sc > best.score) best = { score: sc, rot: r, x };
        }
      }
      return best;
    }

    _computePlan() {
      const b = this.board;
      if (!b.active) return null;
      const curBest = this._bestForType(b.active.type);
      let useHold = false;
      let target = curBest;
      if (this.useHold && !b.holdUsed) {
        const altType = b.holdType || b.queue[0];
        if (altType && altType !== b.active.type) {
          const altBest = this._bestForType(altType);
          if (altBest.score > curBest.score + 1.2) {
            useHold = true;
            target = altBest;
          }
        }
      }
      return { useHold, rot: target.rot, x: target.x };
    }

    tick(dtMs) {
      const b = this.board;
      if (!b.alive || !b.active) return;
      this.stepTimer += dtMs;
      if (this.stepTimer < this.stepMs) return;
      this.stepTimer = 0;

      if (!this.plan || this.plannedPieceCount !== b.piecesPlaced) {
        this.plan = this._computePlan();
        this.plannedPieceCount = b.piecesPlaced;
      }
      if (!this.plan) return;

      if (this.plan.useHold) {
        this.plan.useHold = false;
        b.hold();
        this.plan = this._computePlan();
        return;
      }

      if (b.active.rot !== this.plan.rot) {
        const diff = (this.plan.rot - b.active.rot + 4) & 3;
        const ok = b.rotate(diff === 3 ? -1 : 1);
        if (!ok) {
          // If blocked, bail and drop safely
          b.hardDrop();
          this.plan = null;
        }
        return;
      }

      if (b.active.x < this.plan.x) {
        if (!b.move(1)) {
          b.hardDrop();
          this.plan = null;
        }
        return;
      }
      if (b.active.x > this.plan.x) {
        if (!b.move(-1)) {
          b.hardDrop();
          this.plan = null;
        }
        return;
      }

      b.hardDrop();
      this.plan = null;
    }
  }

  global.TETRIS = {
    COLS,
    VISIBLE_ROWS,
    BUFFER_ROWS,
    TOTAL_ROWS,
    PIECE_TYPES,
    SHAPES,
    TetrisBoard,
    TetrisAI,
    mulberry32,
    sanitizeBoardString,
    sanitizeActivePiece,
  };
})(window);
