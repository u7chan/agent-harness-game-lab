// Deterministic Bomberman Competitive Engine + Smart CPU Bot AI.
// 13x11 classic arena, Mulberry32 seeded crates/items, corner-sliding movement,
// bomb chain reactions, bomb kick sliding, sudden-death spiral crushers.
(function (global) {
  'use strict';

  const COLS = 13;
  const ROWS = 11;

  const TILE_FLOOR = '.';
  const TILE_WALL = '#';
  const TILE_CRATE = 'C';
  const TILE_CRUSHER = 'X';
  const VALID_TILES = new Set([TILE_FLOOR, TILE_WALL, TILE_CRATE, TILE_CRUSHER]);

  const ITEM_TYPES = ['bomb', 'fire', 'speed', 'kick'];

  // 6 cleanly separated spawn positions with safe pockets for up to 6 players
  const SPAWNS = [
    { x: 1, y: 1 },
    { x: 11, y: 9 },
    { x: 11, y: 1 },
    { x: 1, y: 9 },
    { x: 6, y: 1 },
    { x: 6, y: 9 },
  ];

  const BOMB_FUSE_MS = 2350;
  const CHAIN_FUSE_MS = 85;
  const FLAME_LIFE_MS = 430;
  const KICK_SPEED = 7.4; // tiles per second
  const SUDDEN_DEATH_START_MS = 70000;
  const CRUSHER_INTERVAL_MS = 560;
  const CRUSHER_WARN_MS = 720;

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

  function buildSuddenDeathSpiral() {
    const order = [];
    let top = 1, bottom = ROWS - 2, left = 1, right = COLS - 2;
    while (top <= bottom && left <= right) {
      for (let x = left; x <= right; x++) order.push([x, top]);
      top++;
      for (let y = top; y <= bottom; y++) order.push([right, y]);
      right--;
      if (top <= bottom) {
        for (let x = right; x >= left; x--) order.push([x, bottom]);
        bottom--;
      }
      if (left <= right) {
        for (let y = bottom; y >= top; y--) order.push([left, y]);
        left++;
      }
    }
    // Filter out permanent indestructible pillars (#), keep walkable interior tiles
    return order.filter(([x, y]) => !(x % 2 === 0 && y % 2 === 0));
  }

  const SPIRAL_ORDER = buildSuddenDeathSpiral();

  function isSpawnSafeZone(x, y) {
    for (const sp of SPAWNS) {
      if (Math.abs(x - sp.x) + Math.abs(y - sp.y) <= 1) return true;
    }
    return false;
  }

  function generateArena(seed) {
    const rng = mulberry32(seed);
    const grid = [];
    const hiddenItems = new Map(); // "x,y" -> itemType
    for (let y = 0; y < ROWS; y++) {
      const row = [];
      for (let x = 0; x < COLS; x++) {
        if (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 || (x % 2 === 0 && y % 2 === 0)) {
          row.push(TILE_WALL);
        } else if (isSpawnSafeZone(x, y)) {
          row.push(TILE_FLOOR);
        } else if (rng() < 0.64) {
          row.push(TILE_CRATE);
          const roll = rng();
          if (roll < 0.44) {
            // Weighted power-up distribution: bomb/fire frequent, speed/kick fun
            const pick = rng();
            const type = pick < 0.34 ? 'bomb' : pick < 0.68 ? 'fire' : pick < 0.86 ? 'speed' : 'kick';
            hiddenItems.set(`${x},${y}`, type);
          }
        } else {
          row.push(TILE_FLOOR);
        }
      }
      grid.push(row);
    }
    return { grid, hiddenItems };
  }

  function serializeGrid(grid) {
    let out = '';
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        out += grid[y][x] || TILE_FLOOR;
      }
    }
    return out;
  }

  function parseGridString(raw) {
    if (typeof raw !== 'string' || raw.length !== COLS * ROWS) return null;
    const grid = [];
    for (let y = 0; y < ROWS; y++) {
      const row = [];
      for (let x = 0; x < COLS; x++) {
        const ch = raw[y * COLS + x];
        if (!VALID_TILES.has(ch)) return null;
        row.push(ch);
      }
      grid.push(row);
    }
    return grid;
  }

  class BomberWorld {
    constructor(seed, options = {}) {
      this.seed = (seed >>> 0) || 123456;
      this.authoritative = options.authoritative !== false;
      this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
      this.reset(this.seed);
    }

    reset(seed) {
      if (seed != null) this.seed = (seed >>> 0) || 123456;
      const gen = generateArena(this.seed);
      this.grid = gen.grid;
      this.hiddenItems = gen.hiddenItems;
      this.items = new Map();       // "x,y" -> { x, y, type }
      this.bombs = new Map();       // bombId -> { id, x, y, tx, ty, owner, range, fuseMs, vx, vy }
      this.flames = [];             // [{ x, y, dir, end, lifeMs, maxLifeMs, owner }]
      this.players = new Map();     // id -> player object
      this.nextBombSeq = 1;
      this.elapsedMs = 0;
      this.suddenDeath = false;
      this.crusherIdx = 0;
      this.crusherAcc = 0;
      this.pendingCrushers = [];    // [{ x, y, warnMs }]
    }

    addPlayer(cfg, spawnIndex) {
      const sp = SPAWNS[spawnIndex % SPAWNS.length];
      const pl = {
        id: cfg.id,
        name: cfg.name || 'PLAYER',
        color: cfg.color || 0,
        host: !!cfg.host,
        isBot: !!cfg.isBot,
        x: cfg.x != null ? cfg.x : sp.x + 0.5,
        y: cfg.y != null ? cfg.y : sp.y + 0.5,
        tx: cfg.x != null ? cfg.x : sp.x + 0.5,
        ty: cfg.y != null ? cfg.y : sp.y + 0.5,
        dir: cfg.dir || 'down',
        moving: false,
        walkPhase: 0,
        alive: cfg.alive !== false,
        bombsMax: cfg.bombsMax || 1,
        fire: cfg.fire || 2,
        speed: cfg.speed || 1,
        kick: !!cfg.kick,
        kills: cfg.kills || 0,
        passBombs: new Set(),
        fresh: true,
      };
      this.players.set(pl.id, pl);
      return pl;
    }

    inBounds(tx, ty) {
      return tx >= 0 && tx < COLS && ty >= 0 && ty < ROWS;
    }

    isSolidTile(tx, ty) {
      if (!this.inBounds(tx, ty)) return true;
      return this.grid[ty][tx] !== TILE_FLOOR;
    }

    getBombAt(tx, ty, ignoreId = null) {
      for (const b of this.bombs.values()) {
        if (b.id === ignoreId) continue;
        if (Math.floor(b.x) === tx && Math.floor(b.y) === ty) return b;
      }
      return null;
    }

    countActiveBombs(ownerId) {
      let n = 0;
      for (const b of this.bombs.values()) {
        if (b.owner === ownerId) n++;
      }
      return n;
    }

    getPlayerSpeed(pl) {
      // Base 3.7 tiles/sec, +0.42 per Speed Up (max 5 -> ~5.4 tiles/sec)
      return 3.7 + Math.min(4, Math.max(0, (pl.speed || 1) - 1)) * 0.42;
    }

    // Move a player smoothly with authentic Bomberman corner-sliding!
    movePlayer(pl, dx, dy, dtSec, onKickAttempt) {
      if (!pl || !pl.alive) return;
      const mag = Math.hypot(dx, dy);
      if (mag < 0.08) {
        pl.moving = false;
        return;
      }
      pl.moving = true;
      pl.walkPhase += dtSec * 12;

      // Normalize & prefer primary axis for crisp Bomberman corridor feel
      let vx = dx / mag;
      let vy = dy / mag;
      if (Math.abs(vx) > Math.abs(vy)) {
        pl.dir = vx > 0 ? 'right' : 'left';
      } else {
        pl.dir = vy > 0 ? 'down' : 'up';
      }

      const spd = this.getPlayerSpeed(pl);
      const step = spd * dtSec;
      const r = 0.34; // player collision radius

      const blockedAt = (nx, ny) => {
        const minX = Math.floor(nx - r);
        const maxX = Math.floor(nx + r);
        const minY = Math.floor(ny - r);
        const maxY = Math.floor(ny + r);
        for (let ty = minY; ty <= maxY; ty++) {
          for (let tx = minX; tx <= maxX; tx++) {
            if (this.isSolidTile(tx, ty)) return { kind: 'tile', tx, ty };
            const b = this.getBombAt(tx, ty);
            if (b && !pl.passBombs.has(b.id)) {
              return { kind: 'bomb', bomb: b, tx, ty };
            }
          }
        }
        return null;
      };

      // Try X axis + vertical corner assist
      if (Math.abs(vx) > 0.05) {
        const wantX = pl.x + vx * step;
        const hitX = blockedAt(wantX, pl.y);
        if (!hitX) {
          pl.x = wantX;
        } else {
          if (hitX.kind === 'bomb' && pl.kick && hitX.bomb.vx === 0 && hitX.bomb.vy === 0) {
            const kdx = vx > 0 ? 1 : -1;
            if (onKickAttempt) onKickAttempt(pl, hitX.bomb, kdx, 0);
          }
          // Corner assist: slide vertically toward nearest clear row center
          const rowCenter = Math.floor(pl.y) + 0.5;
          const offY = rowCenter - pl.y;
          if (Math.abs(offY) > 0.02 && Math.abs(offY) <= 0.44) {
            const targetRow = Math.floor(pl.y);
            const lookCol = Math.floor(wantX + (vx > 0 ? r : -r));
            if (!this.isSolidTile(lookCol, targetRow) && !this.getBombAt(lookCol, targetRow)) {
              const nudge = Math.sign(offY) * Math.min(Math.abs(offY), step * 0.95);
              if (!blockedAt(pl.x, pl.y + nudge)) pl.y += nudge;
            }
          }
        }
      }

      // Try Y axis + horizontal corner assist
      if (Math.abs(vy) > 0.05) {
        const wantY = pl.y + vy * step;
        const hitY = blockedAt(pl.x, wantY);
        if (!hitY) {
          pl.y = wantY;
        } else {
          if (hitY.kind === 'bomb' && pl.kick && hitY.bomb.vx === 0 && hitY.bomb.vy === 0) {
            const kdy = vy > 0 ? 1 : -1;
            if (onKickAttempt) onKickAttempt(pl, hitY.bomb, 0, kdy);
          }
          const colCenter = Math.floor(pl.x) + 0.5;
          const offX = colCenter - pl.x;
          if (Math.abs(offX) > 0.02 && Math.abs(offX) <= 0.44) {
            const targetCol = Math.floor(pl.x);
            const lookRow = Math.floor(wantY + (vy > 0 ? r : -r));
            if (!this.isSolidTile(targetCol, lookRow) && !this.getBombAt(targetCol, lookRow)) {
              const nudge = Math.sign(offX) * Math.min(Math.abs(offX), step * 0.95);
              if (!blockedAt(pl.x + nudge, pl.y)) pl.x += nudge;
            }
          }
        }
      }

      // Clamp safely inside interior walls
      pl.x = Math.max(1 + r, Math.min(COLS - 1 - r, pl.x));
      pl.y = Math.max(1 + r, Math.min(ROWS - 1 - r, pl.y));

      // Clear passBombs ONLY after player bounding box is completely outside the bomb tile!
      const clearDist = 0.5 + r + 0.04;
      for (const bid of [...pl.passBombs]) {
        const b = this.bombs.get(bid);
        if (!b) {
          pl.passBombs.delete(bid);
          continue;
        }
        const bx = Math.floor(b.x) + 0.5;
        const by = Math.floor(b.y) + 0.5;
        if (Math.abs(pl.x - bx) > clearDist || Math.abs(pl.y - by) > clearDist) {
          pl.passBombs.delete(bid);
        }
      }
    }

    // Authoritative bomb spawn
    spawnBomb(ownerId, explicitTx, explicitTy, explicitId) {
      const pl = this.players.get(ownerId);
      if (!pl || !pl.alive) return null;
      if (this.authoritative && this.countActiveBombs(ownerId) >= pl.bombsMax) return null;

      const tx = explicitTx != null ? explicitTx : Math.floor(pl.x);
      const ty = explicitTy != null ? explicitTy : Math.floor(pl.y);
      if (this.isSolidTile(tx, ty)) return null;
      if (this.getBombAt(tx, ty)) return null;

      const id = explicitId || `b_${this.nextBombSeq++}`;
      const bomb = {
        id,
        x: tx + 0.5,
        y: ty + 0.5,
        owner: ownerId,
        range: pl.fire || 2,
        fuseMs: BOMB_FUSE_MS,
        vx: 0,
        vy: 0,
      };
      this.bombs.set(id, bomb);

      // Allow any player overlapping that tile to walk out smoothly
      for (const p of this.players.values()) {
        if (!p.alive) continue;
        if (Math.abs(p.x - bomb.x) < 0.88 && Math.abs(p.y - bomb.y) < 0.88) {
          p.passBombs.add(id);
        }
      }

      this.onEvent({ type: 'bomb_spawn', bomb });
      return bomb;
    }

    kickBomb(bombId, dx, dy) {
      const b = this.bombs.get(bombId);
      if (!b) return false;
      const nx = Math.floor(b.x) + dx;
      const ny = Math.floor(b.y) + dy;
      if (this.isSolidTile(nx, ny) || this.getBombAt(nx, ny, b.id)) return false;
      b.vx = dx * KICK_SPEED;
      b.vy = dy * KICK_SPEED;
      this.onEvent({ type: 'bomb_kick', bombId, dx, dy });
      return true;
    }

    // Authoritative explosion computation
    detonateBomb(bombId) {
      const b = this.bombs.get(bombId);
      if (!b) return null;
      this.bombs.delete(bombId);

      const cx = Math.floor(b.x);
      const cy = Math.floor(b.y);
      const cells = [{ x: cx, y: cy, dir: 'center', end: false }];
      const brokenCrates = [];
      const spawnedItems = [];
      const chainedBombIds = [];

      const dirs = [
        [1, 0, 'h'],
        [-1, 0, 'h'],
        [0, 1, 'v'],
        [0, -1, 'v'],
      ];

      for (const [dx, dy, axis] of dirs) {
        for (let step = 1; step <= b.range; step++) {
          const tx = cx + dx * step;
          const ty = cy + dy * step;
          if (!this.inBounds(tx, ty)) break;
          const tile = this.grid[ty][tx];
          if (tile === TILE_WALL || tile === TILE_CRUSHER) break;

          if (tile === TILE_CRATE) {
            this.grid[ty][tx] = TILE_FLOOR;
            brokenCrates.push([tx, ty]);
            cells.push({ x: tx, y: ty, dir: axis, end: true });
            const key = `${tx},${ty}`;
            const hidden = this.hiddenItems.get(key);
            if (hidden) {
              this.hiddenItems.delete(key);
              this.items.set(key, { x: tx, y: ty, type: hidden });
              spawnedItems.push([tx, ty, hidden]);
            }
            break;
          }

          // Destroy exposed item if flame sweeps across it
          const ikey = `${tx},${ty}`;
          if (this.items.has(ikey)) {
            this.items.delete(ikey);
          }

          // Chain-detonate any bomb hit by flame
          const other = this.getBombAt(tx, ty);
          if (other) {
            other.fuseMs = Math.min(other.fuseMs, CHAIN_FUSE_MS);
            other.vx = 0;
            other.vy = 0;
            chainedBombIds.push(other.id);
          }

          cells.push({ x: tx, y: ty, dir: axis, end: step === b.range });
        }
      }

      this._addFlames(cells, b.owner);
      const hits = this._checkFlameHits(cells, b.owner);

      const payload = {
        bombId: b.id,
        owner: b.owner,
        cx,
        cy,
        cells,
        brokenCrates,
        spawnedItems,
        hits,
      };
      this.onEvent({ type: 'explode', ...payload });
      return payload;
    }

    // Apply authoritative explosion received from Host on Guest client
    applyExplosion(payload) {
      if (payload.bombId) this.bombs.delete(payload.bombId);
      if (Array.isArray(payload.brokenCrates)) {
        for (const [tx, ty] of payload.brokenCrates) {
          if (this.inBounds(tx, ty)) this.grid[ty][tx] = TILE_FLOOR;
        }
      }
      if (Array.isArray(payload.cells)) {
        for (const c of payload.cells) {
          this.items.delete(`${c.x},${c.y}`);
        }
        this._addFlames(payload.cells, payload.owner || '');
      }
      if (Array.isArray(payload.spawnedItems)) {
        for (const [tx, ty, type] of payload.spawnedItems) {
          if (this.inBounds(tx, ty) && ITEM_TYPES.includes(type)) {
            this.items.set(`${tx},${ty}`, { x: tx, y: ty, type });
          }
        }
      }
      if (Array.isArray(payload.hits)) {
        for (const h of payload.hits) {
          this.applyKill(h.victimId, h.killerId);
        }
      }
      this.onEvent({ type: 'explode', ...payload });
    }

    _addFlames(cells, owner) {
      for (const c of cells) {
        this.flames.push({
          x: c.x,
          y: c.y,
          dir: c.dir || 'center',
          end: !!c.end,
          lifeMs: FLAME_LIFE_MS,
          maxLifeMs: FLAME_LIFE_MS,
          owner,
        });
      }
    }

    _checkFlameHits(cells, ownerId) {
      const hits = [];
      const flameSet = new Set(cells.map((c) => `${c.x},${c.y}`));
      for (const pl of this.players.values()) {
        if (!pl.alive) continue;
        const tx = Math.floor(pl.x);
        const ty = Math.floor(pl.y);
        if (flameSet.has(`${tx},${ty}`)) {
          const killerId = ownerId && ownerId !== pl.id ? ownerId : '';
          this.applyKill(pl.id, killerId);
          hits.push({ victimId: pl.id, killerId });
        }
      }
      return hits;
    }

    applyKill(victimId, killerId) {
      const v = this.players.get(victimId);
      if (!v || !v.alive) return false;
      v.alive = false;
      v.moving = false;
      if (killerId && killerId !== victimId) {
        const k = this.players.get(killerId);
        if (k) k.kills = (k.kills || 0) + 1;
      }
      this.onEvent({ type: 'ko', victimId, killerId: killerId || '' });
      return true;
    }

    applyPickup(playerId, tx, ty, itemType) {
      const pl = this.players.get(playerId);
      if (!pl || !pl.alive) return false;
      const key = `${tx},${ty}`;
      const existing = this.items.get(key);
      const type = itemType || (existing ? existing.type : null);
      if (!type || !ITEM_TYPES.includes(type)) return false;
      this.items.delete(key);

      if (type === 'bomb') pl.bombsMax = Math.min(6, (pl.bombsMax || 1) + 1);
      else if (type === 'fire') pl.fire = Math.min(6, (pl.fire || 2) + 1);
      else if (type === 'speed') pl.speed = Math.min(5, (pl.speed || 1) + 1);
      else if (type === 'kick') pl.kick = true;

      this.onEvent({ type: 'pickup', playerId, tx, ty, itemType: type });
      return true;
    }

    applyCrusher(tx, ty) {
      if (!this.inBounds(tx, ty)) return [];
      this.grid[ty][tx] = TILE_CRUSHER;
      this.items.delete(`${tx},${ty}`);
      for (const [bid, b] of [...this.bombs]) {
        if (Math.floor(b.x) === tx && Math.floor(b.y) === ty) {
          this.bombs.delete(bid);
        }
      }
      const crushed = [];
      for (const pl of this.players.values()) {
        if (pl.alive && Math.floor(pl.x) === tx && Math.floor(pl.y) === ty) {
          this.applyKill(pl.id, '');
          crushed.push(pl.id);
        }
      }
      this.onEvent({ type: 'crusher', tx, ty, crushed });
      return crushed;
    }

    tick(dtMs) {
      const dtSec = dtMs / 1000;
      this.elapsedMs += dtMs;

      // Update sliding bombs
      for (const b of this.bombs.values()) {
        if (b.vx !== 0 || b.vy !== 0) {
          const nx = b.x + b.vx * dtSec;
          const ny = b.y + b.vy * dtSec;
          const leadX = nx + Math.sign(b.vx) * 0.45;
          const leadY = ny + Math.sign(b.vy) * 0.45;
          const ltx = Math.floor(leadX);
          const lty = Math.floor(leadY);

          let stop = this.isSolidTile(ltx, lty) || !!this.getBombAt(ltx, lty, b.id);
          if (!stop) {
            for (const pl of this.players.values()) {
              if (!pl.alive) continue;
              if (Math.hypot(pl.x - nx, pl.y - ny) < 0.65 && !pl.passBombs.has(b.id)) {
                stop = true;
                break;
              }
            }
          }
          if (stop) {
            b.x = Math.floor(b.x) + 0.5;
            b.y = Math.floor(b.y) + 0.5;
            b.vx = 0;
            b.vy = 0;
          } else {
            b.x = nx;
            b.y = ny;
          }
        }

        if (this.authoritative) {
          b.fuseMs -= dtMs;
        } else {
          // Visual fuse tick on guest
          b.fuseMs = Math.max(80, b.fuseMs - dtMs);
        }
      }

      // Authoritative bomb detonations
      if (this.authoritative) {
        const readyIds = [];
        for (const b of this.bombs.values()) {
          if (b.fuseMs <= 0) readyIds.push(b.id);
        }
        for (const bid of readyIds) {
          if (this.bombs.has(bid)) this.detonateBomb(bid);
        }
      }

      // Active flame hazard lingering & fade
      for (let i = this.flames.length - 1; i >= 0; i--) {
        const fl = this.flames[i];
        fl.lifeMs -= dtMs;
        if (fl.lifeMs <= 0) {
          this.flames.splice(i, 1);
          continue;
        }
        if (this.authoritative && fl.lifeMs > 120) {
          for (const pl of this.players.values()) {
            if (!pl.alive) continue;
            if (Math.floor(pl.x) === fl.x && Math.floor(pl.y) === fl.y) {
              const killerId = fl.owner && fl.owner !== pl.id ? fl.owner : '';
              if (this.applyKill(pl.id, killerId)) {
                this.onEvent({ type: 'flame_ko', victimId: pl.id, killerId });
              }
            }
          }
        }
      }

      // Authoritative item pickup checks
      if (this.authoritative && this.items.size > 0) {
        for (const pl of this.players.values()) {
          if (!pl.alive) continue;
          const tx = Math.floor(pl.x);
          const ty = Math.floor(pl.y);
          const item = this.items.get(`${tx},${ty}`);
          if (item) {
            this.applyPickup(pl.id, tx, ty, item.type);
          }
        }
      }

      // Authoritative Sudden Death spiral crushers
      if (this.authoritative && this.elapsedMs >= SUDDEN_DEATH_START_MS) {
        if (!this.suddenDeath) {
          this.suddenDeath = true;
          this.onEvent({ type: 'sudden_death' });
        }
        this.crusherAcc += dtMs;
        if (this.crusherAcc >= CRUSHER_INTERVAL_MS && this.crusherIdx < SPIRAL_ORDER.length - 6) {
          this.crusherAcc -= CRUSHER_INTERVAL_MS;
          const [cx, cy] = SPIRAL_ORDER[this.crusherIdx++];
          this.pendingCrushers.push({ x: cx, y: cy, warnMs: CRUSHER_WARN_MS });
        }
        for (let i = this.pendingCrushers.length - 1; i >= 0; i--) {
          const pc = this.pendingCrushers[i];
          pc.warnMs -= dtMs;
          if (pc.warnMs <= 0) {
            this.pendingCrushers.splice(i, 1);
            this.applyCrusher(pc.x, pc.y);
          }
        }
      }
    }

    serializeState() {
      const playersObj = {};
      for (const [id, p] of this.players) {
        playersObj[id] = {
          id: p.id,
          name: p.name,
          color: p.color,
          host: p.host,
          isBot: p.isBot,
          x: Math.round(p.x * 100) / 100,
          y: Math.round(p.y * 100) / 100,
          dir: p.dir,
          alive: p.alive,
          bombsMax: p.bombsMax,
          fire: p.fire,
          speed: p.speed,
          kick: p.kick,
          kills: p.kills,
        };
      }
      const itemsArr = [];
      for (const it of this.items.values()) {
        itemsArr.push([it.x, it.y, it.type]);
      }
      const bombsArr = [];
      for (const b of this.bombs.values()) {
        bombsArr.push({
          id: b.id,
          x: Math.round(b.x * 100) / 100,
          y: Math.round(b.y * 100) / 100,
          owner: b.owner,
          range: b.range,
          fuseMs: Math.round(b.fuseMs),
          vx: b.vx,
          vy: b.vy,
        });
      }
      return {
        seed: this.seed,
        grid: serializeGrid(this.grid),
        items: itemsArr,
        bombs: bombsArr,
        players: playersObj,
        elapsedMs: Math.round(this.elapsedMs),
        suddenDeath: this.suddenDeath,
      };
    }

    hydrateFromSnapshot(snap) {
      if (!snap || typeof snap !== 'object') return;
      this.reset((Number(snap.seed) >>> 0) || this.seed);
      const parsedGrid = parseGridString(snap.grid);
      if (parsedGrid) this.grid = parsedGrid;
      this.elapsedMs = Math.max(0, Number(snap.elapsedMs) || 0);
      this.suddenDeath = !!snap.suddenDeath;

      this.items.clear();
      if (Array.isArray(snap.items)) {
        for (const rec of snap.items.slice(0, 64)) {
          if (!Array.isArray(rec) || rec.length < 3) continue;
          const [x, y, type] = rec;
          if (this.inBounds(x, y) && ITEM_TYPES.includes(type)) {
            this.items.set(`${x},${y}`, { x, y, type });
          }
        }
      }

      this.bombs.clear();
      if (Array.isArray(snap.bombs)) {
        for (const b of snap.bombs.slice(0, 32)) {
          if (!b || typeof b.id !== 'string') continue;
          const x = Number(b.x), y = Number(b.y);
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          this.bombs.set(b.id, {
            id: b.id,
            x,
            y,
            owner: String(b.owner || ''),
            range: Math.max(1, Math.min(8, Number(b.range) || 2)),
            fuseMs: Math.max(80, Math.min(4000, Number(b.fuseMs) || 1200)),
            vx: Number.isFinite(b.vx) ? b.vx : 0,
            vy: Number.isFinite(b.vy) ? b.vy : 0,
          });
        }
      }

      this.players.clear();
      if (snap.players && typeof snap.players === 'object') {
        let idx = 0;
        for (const [id, p] of Object.entries(snap.players)) {
          if (!p || typeof p !== 'object') continue;
          this.addPlayer({ ...p, id }, idx++);
        }
      }
    }
  }

  // ---- SMART COMPETITIVE BOMBERMAN AI ----
  class BomberAI {
    constructor(world, playerId, difficulty = 'normal') {
      this.world = world;
      this.playerId = playerId;
      this.difficulty = difficulty;
      this.thinkAcc = 0;
      this.thinkInterval = difficulty === 'hard' ? 110 : difficulty === 'easy' ? 320 : 185;
      this.targetTile = null;
      this.wantBomb = false;
      this.bombCooldown = 0;
    }

    _buildDangerSet(extraBomb = null) {
      const w = this.world;
      const danger = new Set();
      const allBombs = [...w.bombs.values()];
      if (extraBomb) allBombs.push(extraBomb);

      for (const b of allBombs) {
        const cx = Math.floor(b.x);
        const cy = Math.floor(b.y);
        danger.add(`${cx},${cy}`);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          for (let s = 1; s <= b.range; s++) {
            const tx = cx + dx * s;
            const ty = cy + dy * s;
            if (!w.inBounds(tx, ty)) break;
            const tile = w.grid[ty][tx];
            if (tile === TILE_WALL || tile === TILE_CRUSHER) break;
            danger.add(`${tx},${ty}`);
            if (tile === TILE_CRATE) break;
          }
        }
      }
      for (const fl of w.flames) danger.add(`${fl.x},${fl.y}`);
      for (const pc of w.pendingCrushers) danger.add(`${pc.x},${pc.y}`);
      return danger;
    }

    _bfs(startX, startY, goalFn, avoidDanger, dangerSet, extraBlockedKey = null) {
      const w = this.world;
      const startKey = `${startX},${startY}`;
      const queue = [[startX, startY, null]];
      const visited = new Set([startKey]);

      while (queue.length > 0) {
        const [x, y, firstStep] = queue.shift();
        if (goalFn(x, y)) return firstStep || [x, y];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          const key = `${nx},${ny}`;
          if (visited.has(key)) continue;
          if (w.isSolidTile(nx, ny)) continue;
          if (key === extraBlockedKey) continue;
          if (w.getBombAt(nx, ny)) continue;
          if (avoidDanger && dangerSet.has(key)) continue;
          visited.add(key);
          queue.push([nx, ny, firstStep || [nx, ny]]);
        }
      }
      return null;
    }

    _hasEscapeIfPlant(pl, tx, ty) {
      const fakeBomb = { x: tx + 0.5, y: ty + 0.5, range: pl.fire || 2 };
      const simDanger = this._buildDangerSet(fakeBomb);
      // Allow leaving current tile even though fakeBomb is placed here
      const w = this.world;
      const queue = [[tx, ty, 0]];
      const visited = new Set([`${tx},${ty}`]);
      while (queue.length > 0) {
        const [x, y, d] = queue.shift();
        if (d > 0 && !simDanger.has(`${x},${y}`)) return true;
        if (d >= 5) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          const key = `${nx},${ny}`;
          if (visited.has(key) || w.isSolidTile(nx, ny) || w.getBombAt(nx, ny)) continue;
          visited.add(key);
          queue.push([nx, ny, d + 1]);
        }
      }
      return false;
    }

    tick(dtMs) {
      const w = this.world;
      const pl = w.players.get(this.playerId);
      if (!pl || !pl.alive) return;

      if (this.bombCooldown > 0) this.bombCooldown -= dtMs;
      this.thinkAcc += dtMs;

      if (this.thinkAcc >= this.thinkInterval) {
        this.thinkAcc = 0;
        this._decide(pl);
      }

      if (this.wantBomb && this.bombCooldown <= 0) {
        this.wantBomb = false;
        if (w.spawnBomb(pl.id)) {
          this.bombCooldown = this.difficulty === 'hard' ? 420 : 780;
          this._decide(pl);
        }
      }

      if (this.targetTile) {
        const gx = this.targetTile[0] + 0.5;
        const gy = this.targetTile[1] + 0.5;
        const dx = gx - pl.x;
        const dy = gy - pl.y;
        if (Math.hypot(dx, dy) > 0.09) {
          w.movePlayer(pl, dx, dy, dtMs / 1000, (p, bomb, kdx, kdy) => {
            w.kickBomb(bomb.id, kdx, kdy);
          });
        } else {
          pl.moving = false;
        }
      } else {
        pl.moving = false;
      }
    }

    _decide(pl) {
      const w = this.world;
      const tx = Math.floor(pl.x);
      const ty = Math.floor(pl.y);
      const danger = this._buildDangerSet();
      const myKey = `${tx},${ty}`;

      // 1. Escape danger immediately!
      if (danger.has(myKey)) {
        const escape = this._bfs(tx, ty, (x, y) => !danger.has(`${x},${y}`), false, danger);
        this.targetTile = escape;
        this.wantBomb = false;
        return;
      }

      // 2. Grab nearby safe power-up
      if (w.items.size > 0) {
        const itemStep = this._bfs(tx, ty, (x, y) => w.items.has(`${x},${y}`), true, danger);
        if (itemStep) {
          this.targetTile = itemStep;
          this.wantBomb = false;
          return;
        }
      }

      // 3. Check if current tile is adjacent to crate or threatens an enemy
      const canPlant = w.countActiveBombs(pl.id) < pl.bombsMax && !w.getBombAt(tx, ty) && this.bombCooldown <= 0;
      if (canPlant) {
        let goodTarget = false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = tx + dx, ny = ty + dy;
          if (w.inBounds(nx, ny) && w.grid[ny][nx] === TILE_CRATE) {
            goodTarget = true;
            break;
          }
        }
        if (!goodTarget) {
          for (const other of w.players.values()) {
            if (!other.alive || other.id === pl.id) continue;
            const ox = Math.floor(other.x), oy = Math.floor(other.y);
            if ((ox === tx && Math.abs(oy - ty) <= pl.fire) ||
                (oy === ty && Math.abs(ox - tx) <= pl.fire)) {
              goodTarget = true;
              break;
            }
          }
        }
        if (goodTarget && this._hasEscapeIfPlant(pl, tx, ty)) {
          this.wantBomb = true;
          this.targetTile = null;
          return;
        }
      }

      // 4. Seek nearest safe tile adjacent to a crate or enemy
      const huntStep = this._bfs(tx, ty, (x, y) => {
        if (x === tx && y === ty) return false;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (w.inBounds(nx, ny) && w.grid[ny][nx] === TILE_CRATE) return true;
        }
        for (const other of w.players.values()) {
          if (!other.alive || other.id === pl.id) continue;
          if (Math.abs(Math.floor(other.x) - x) + Math.abs(Math.floor(other.y) - y) <= 2) return true;
        }
        return false;
      }, true, danger);

      this.targetTile = huntStep;
      this.wantBomb = false;
    }
  }

  global.BOMBER = {
    COLS,
    ROWS,
    TILE_FLOOR,
    TILE_WALL,
    TILE_CRATE,
    TILE_CRUSHER,
    ITEM_TYPES,
    SPAWNS,
    SUDDEN_DEATH_START_MS,
    mulberry32,
    serializeGrid,
    parseGridString,
    BomberWorld,
    BomberAI,
  };
})(window);
