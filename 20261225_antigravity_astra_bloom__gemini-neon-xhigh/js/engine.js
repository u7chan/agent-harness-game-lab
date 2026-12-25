import {
  COLS,
  ROWS,
  ORB_KINDS,
  CHAIN_MIN,
  LOOP_MIN,
  SUNBURST_THRESHOLD,
  PRISM_THRESHOLD,
  LUMI_CHARGE_MAX,
} from './config.js';
import { EXPEDITION_STAGES, createEndlessStage } from './stages.js';

let uidCounter = 1;

export function isNormalOrb(kind) {
  return ORB_KINDS.includes(kind);
}

export function isLinkable(cell) {
  if (!cell) return false;
  return isNormalOrb(cell.kind) || cell.kind === 'sunburst' || cell.kind === 'prism';
}

function pointInPolygon(px, py, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].c;
    const yi = polygon[i].r;
    const xj = polygon[j].c;
    const yj = polygon[j].r;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export class PuzzleEngine {
  constructor() {
    this.stage = null;
    this.mode = 'expedition'; // 'expedition' | 'endless'
    this.stageIndex = 0;
    this.endlessLevel = 1;

    this.grid = [];
    this.frost = [];
    this.movesLeft = 0;
    this.score = 0;
    this.bestChain = 0;
    this.loopsMade = 0;
    this.lumiCharge = 0;
    this.goals = []; // { type, target, current }

    // Active drag chain state
    this.chain = []; // [{ r, c }]
    this.loopTargetIndex = -1; // >= 0 when closed loop is formed
    this.loopColors = [];

    // Status
    this.status = 'idle'; // 'playing' | 'won' | 'lost'
    this.hintPath = null;
    this.idleSeconds = 0;
    this.turnCount = 0;
  }

  loadExpedition(stageIndex) {
    this.mode = 'expedition';
    this.stageIndex = Math.max(0, Math.min(stageIndex, EXPEDITION_STAGES.length - 1));
    this.stage = EXPEDITION_STAGES[this.stageIndex];
    this._initStage(this.stage, true);
  }

  loadEndless(level = 1, keepScore = false) {
    this.mode = 'endless';
    this.endlessLevel = level;
    this.stage = createEndlessStage(level);
    this._initStage(this.stage, !keepScore);
  }

  _initStage(stage, resetScore) {
    this.movesLeft = stage.moves;
    if (resetScore) {
      this.score = 0;
      this.bestChain = 0;
      this.loopsMade = 0;
      this.lumiCharge = 0;
    }
    this.goals = stage.goals.map((g) => ({
      type: g.type,
      target: g.target,
      current: 0,
    }));

    this.chain = [];
    this.loopTargetIndex = -1;
    this.loopColors = [];
    this.status = 'playing';
    this.hintPath = null;
    this.idleSeconds = 0;
    this.turnCount = 0;

    // Build empty grid + frost map
    this.grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    this.frost = Array.from({ length: ROWS }, () => Array(COLS).fill(0));

    for (const [r, c] of stage.stones || []) {
      this.grid[r][c] = this._makeCell('stone', r, c, r);
    }
    for (const [r, c, lvl] of stage.frost || []) {
      this.frost[r][c] = lvl || 1;
    }
    for (const [r, c] of stage.buds || []) {
      const cell = this._makeCell('bud', r, c, r);
      cell.hp = 2;
      this.grid[r][c] = cell;
    }
    for (const [r, c] of stage.keys || []) {
      this.grid[r][c] = this._makeCell('key', r, c, r);
    }
    for (const relic of stage.startRelics || []) {
      if (!this.grid[relic.r][relic.c]) {
        this.grid[relic.r][relic.c] = this._makeCell(relic.kind, relic.r, relic.c, relic.r);
      }
    }

    // Fill remaining cells with balanced orbs
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!this.grid[r][c]) {
          const kind = this._randomColor();
          const cell = this._makeCell(kind, r, c, r - 2.2 - (ROWS - r) * 0.12);
          this.grid[r][c] = cell;
        }
      }
    }

    // Guarantee playable opening with multiple chains
    let guard = 0;
    while (!this.findBestMove() && guard < 12) {
      this.shuffleOrbs(false);
      guard++;
    }
  }

  _makeCell(kind, r, c, startY = r) {
    return {
      id: uidCounter++,
      kind,
      hp: kind === 'bud' ? 2 : 1,
      x: c,
      y: startY,
      vy: 0,
      scale: 1,
      targetScale: 1,
      flash: 0,
      phase: Math.random() * Math.PI * 2,
    };
  }

  _randomColor() {
    const palette = this.stage.colors;
    return palette[Math.floor(Math.random() * palette.length)];
  }

  inBounds(r, c) {
    return r >= 0 && r < ROWS && c >= 0 && c < COLS;
  }

  areAdjacent(a, b) {
    const dr = Math.abs(a.r - b.r);
    const dc = Math.abs(a.c - b.c);
    return dr <= 1 && dc <= 1 && (dr !== 0 || dc !== 0);
  }

  // Computes the active color constraint at the end of a chain slice
  computeSegmentColor(chainSlice = this.chain) {
    let segColor = null;
    for (const pt of chainSlice) {
      const cell = this.grid[pt.r]?.[pt.c];
      if (!cell) continue;
      if (isNormalOrb(cell.kind)) {
        segColor = cell.kind;
      } else if (cell.kind === 'prism') {
        segColor = null; // Prism bridges to ANY next color!
      }
      // sunburst preserves current segColor
    }
    return segColor;
  }

  getChainColors(chainSlice = this.chain) {
    const colors = new Set();
    for (const pt of chainSlice) {
      const cell = this.grid[pt.r]?.[pt.c];
      if (cell && isNormalOrb(cell.kind)) colors.add(cell.kind);
    }
    return Array.from(colors);
  }

  canConnect(fromPt, toR, toC, segColor) {
    if (!this.inBounds(toR, toC)) return false;
    if (!this.areAdjacent(fromPt, { r: toR, c: toC })) return false;
    const cell = this.grid[toR][toC];
    if (!isLinkable(cell)) return false;
    if (cell.kind === 'prism' || cell.kind === 'sunburst') return true;
    if (segColor === null) return true;
    return cell.kind === segColor;
  }

  startChain(r, c) {
    if (this.status !== 'playing') return { action: 'none' };
    if (!this.inBounds(r, c)) return { action: 'none' };
    const cell = this.grid[r][c];
    if (!isLinkable(cell)) return { action: 'none' };

    this.chain = [{ r, c }];
    this.loopTargetIndex = -1;
    this.loopColors = [];
    this.idleSeconds = 0;
    this.hintPath = null;

    return {
      action: 'start',
      length: 1,
      kind: cell.kind,
      isPrism: cell.kind === 'prism',
    };
  }

  extendChain(r, c) {
    if (this.status !== 'playing' || this.chain.length === 0) return { action: 'none' };
    if (!this.inBounds(r, c)) return { action: 'none' };

    const last = this.chain[this.chain.length - 1];

    // If loop is currently closed, moving back to the last chain node re-opens the loop
    if (this.loopTargetIndex !== -1) {
      if (last.r === r && last.c === c) {
        this.loopTargetIndex = -1;
        this.loopColors = [];
        return { action: 'unloop', length: this.chain.length };
      }
      return { action: 'none' };
    }

    if (last.r === r && last.c === c) return { action: 'none' };

    // Backtrack onto immediate previous cell
    if (this.chain.length >= 2) {
      const prev = this.chain[this.chain.length - 2];
      if (prev.r === r && prev.c === c) {
        this.chain.pop();
        return { action: 'backtrack', length: this.chain.length };
      }
    }

    // Check if closing a loop onto an earlier cell in the chain
    const existingIdx = this.chain.findIndex((p) => p.r === r && p.c === c);
    if (existingIdx !== -1) {
      const loopLen = this.chain.length - existingIdx;
      const segColor = this.computeSegmentColor(this.chain);
      if (loopLen >= LOOP_MIN && this.canConnect(last, r, c, segColor)) {
        this.loopTargetIndex = existingIdx;
        const colorsInLoop = this.getChainColors(this.chain.slice(existingIdx));
        this.loopColors =
          colorsInLoop.length > 0 ? colorsInLoop : [this.stage.colors[0]];
        return {
          action: 'loop',
          length: this.chain.length,
          loopColors: this.loopColors,
        };
      }
      return { action: 'none' };
    }

    // Standard forward link
    const segColor = this.computeSegmentColor(this.chain);
    if (this.canConnect(last, r, c, segColor)) {
      this.chain.push({ r, c });
      const cell = this.grid[r][c];
      return {
        action: 'add',
        length: this.chain.length,
        kind: cell.kind,
        isPrism: cell.kind === 'prism',
      };
    }

    return { action: 'none' };
  }

  getChainPreview() {
    if (this.chain.length === 0) return null;
    const len = this.chain.length;
    const isLoop = this.loopTargetIndex !== -1;
    const hasSunburst = this.chain.some((p) => this.grid[p.r][p.c]?.kind === 'sunburst');
    const hasPrism = this.chain.some((p) => this.grid[p.r][p.c]?.kind === 'prism');
    const colors = this.getChainColors(this.chain);
    const valid = isLoop || len >= CHAIN_MIN || hasSunburst;

    let craftKind = null;
    if (!isLoop && len >= PRISM_THRESHOLD) craftKind = 'prism';
    else if (!isLoop && len >= SUNBURST_THRESHOLD) craftKind = 'sunburst';

    return {
      length: len,
      isLoop,
      loopColors: this.loopColors,
      hasSunburst,
      hasPrism,
      isMultiColor: colors.length >= 2,
      colors,
      valid,
      craftKind,
    };
  }

  cancelChain() {
    this.chain = [];
    this.loopTargetIndex = -1;
    this.loopColors = [];
  }

  commitChain() {
    const preview = this.getChainPreview();
    if (!preview || !preview.valid) {
      this.cancelChain();
      return { committed: false };
    }

    const chainSnapshot = this.chain.map((p) => ({ ...p }));
    const isLoop = this.loopTargetIndex !== -1;
    const loopSlice = isLoop ? chainSnapshot.slice(this.loopTargetIndex) : [];
    const loopColors = [...this.loopColors];

    this.cancelChain();
    this.turnCount++;
    this.idleSeconds = 0;

    const events = {
      committed: true,
      isLoop,
      isMultiColor: preview.isMultiColor,
      chainLength: chainSnapshot.length,
      cleared: [], // { r, c, kind }
      sunburstBlasts: [], // { r, c }
      frostCracked: [], // { r, c, remaining }
      budsDamaged: [], // { r, c, bloomed }
      keysDelivered: [], // { r, c }
      craftedRelic: null, // { r, c, kind }
      loopConverted: [], // { r, c, kind }
      pointsGained: 0,
      shuffled: false,
      endlessLevelUp: false,
      status: this.status,
    };

    const keyOf = (r, c) => `${r},${c}`;
    const toClear = new Set();
    const chainSet = new Set();
    const sunburstQueue = [];
    const visitedSunbursts = new Set();

    for (const pt of chainSnapshot) {
      const k = keyOf(pt.r, pt.c);
      toClear.add(k);
      chainSet.add(k);
      if (this.grid[pt.r][pt.c]?.kind === 'sunburst') {
        sunburstQueue.push(pt);
        visitedSunbursts.add(k);
      }
    }

    // Loop Eclipse Clear: clear ALL orbs of loopColors across the entire board!
    const loopInterior = [];
    if (isLoop) {
      this.loopsMade++;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const cell = this.grid[r][c];
          if (cell && loopColors.includes(cell.kind)) {
            toClear.add(keyOf(r, c));
          }
          // Check if strictly inside loop polygon
          if (!chainSet.has(keyOf(r, c)) && loopSlice.length >= 4) {
            if (pointInPolygon(c, r, loopSlice)) {
              loopInterior.push({ r, c });
            }
          }
        }
      }
    }

    // Track cells hit by Sunbursts so we can apply direct frost/bud impact
    const blastHitSet = new Set();
    const blastOffsets = [
      [-1, -1], [-1, 0], [-1, 1],
      [0, -1], [0, 0], [0, 1],
      [1, -1], [1, 0], [1, 1],
      [-2, 0], [2, 0], [0, -2], [0, 2],
    ];

    while (sunburstQueue.length > 0) {
      const origin = sunburstQueue.shift();
      events.sunburstBlasts.push({ r: origin.r, c: origin.c });
      for (const [dr, dc] of blastOffsets) {
        const nr = origin.r + dr;
        const nc = origin.c + dc;
        if (!this.inBounds(nr, nc)) continue;
        const nk = keyOf(nr, nc);
        blastHitSet.add(nk);
        const target = this.grid[nr][nc];
        if (!target) continue;
        if (target.kind === 'sunburst' && !visitedSunbursts.has(nk)) {
          visitedSunbursts.add(nk);
          sunburstQueue.push({ r: nr, c: nc });
          toClear.add(nk);
        } else if (isNormalOrb(target.kind) || target.kind === 'prism') {
          toClear.add(nk);
        }
      }
    }

    // Decide where to craft a new relic (Sunburst or Prism) on long non-loop chains
    let craftSpec = null;
    if (!isLoop && chainSnapshot.length >= PRISM_THRESHOLD) {
      const tail = chainSnapshot[chainSnapshot.length - 1];
      craftSpec = { r: tail.r, c: tail.c, kind: 'prism' };
    } else if (!isLoop && chainSnapshot.length >= SUNBURST_THRESHOLD) {
      const tail = chainSnapshot[chainSnapshot.length - 1];
      craftSpec = { r: tail.r, c: tail.c, kind: 'sunburst' };
    }

    // Damage frost and adjacent buds BEFORE mutating cells
    const frostDamageMap = new Map();
    const budDamageMap = new Map();

    const addFrostDmg = (r, c, amt = 1) => {
      if (!this.inBounds(r, c) || this.frost[r][c] <= 0) return;
      const k = keyOf(r, c);
      frostDamageMap.set(k, Math.max(frostDamageMap.get(k) || 0, amt));
    };

    const addBudDmg = (r, c, amt = 1) => {
      if (!this.inBounds(r, c)) return;
      if (this.grid[r][c]?.kind !== 'bud') return;
      const k = keyOf(r, c);
      budDamageMap.set(k, Math.max(budDamageMap.get(k) || 0, amt));
    };

    const ortho = [[-1, 0], [1, 0], [0, -1], [0, 1]];

    for (const k of toClear) {
      const [r, c] = k.split(',').map(Number);
      // Clearing directly on frost breaks 1 layer (2 if loop)
      addFrostDmg(r, c, isLoop ? 2 : 1);
      // Clearing orthogonally adjacent to frost or bud damages them
      for (const [dr, dc] of ortho) {
        addFrostDmg(r + dr, c + dc, 1);
        addBudDmg(r + dr, c + dc, 1);
      }
    }

    for (const k of blastHitSet) {
      const [r, c] = k.split(',').map(Number);
      addFrostDmg(r, c, 2);
      addBudDmg(r, c, 1);
    }

    // Loop interior bonus: convert normal orbs inside ring to Sunbursts & boost bud/frost damage!
    for (const pt of loopInterior) {
      const k = keyOf(pt.r, pt.c);
      addFrostDmg(pt.r, pt.c, 2);
      addBudDmg(pt.r, pt.c, 2);
      const cell = this.grid[pt.r][pt.c];
      if (cell && isNormalOrb(cell.kind) && !toClear.has(k)) {
        cell.kind = 'sunburst';
        cell.flash = 1;
        cell.scale = 1.3;
        events.loopConverted.push({ r: pt.r, c: pt.c, kind: 'sunburst' });
      }
    }

    // Apply clears
    for (const k of toClear) {
      const [r, c] = k.split(',').map(Number);
      const cell = this.grid[r][c];
      if (!cell) continue;
      if (cell.kind === 'stone' || cell.kind === 'key' || cell.kind === 'bud') continue;
      events.cleared.push({ r, c, kind: cell.kind });
      this._incrementGoal(cell.kind, 1);
      this.grid[r][c] = null;
    }

    // Apply frost damage
    for (const [k, dmg] of frostDamageMap.entries()) {
      const [r, c] = k.split(',').map(Number);
      if (this.frost[r][c] <= 0) continue;
      this.frost[r][c] = Math.max(0, this.frost[r][c] - dmg);
      events.frostCracked.push({ r, c, remaining: this.frost[r][c] });
      if (this.frost[r][c] === 0) {
        this._incrementGoal('frost', 1);
      }
    }

    // Apply bud bloom damage
    for (const [k, dmg] of budDamageMap.entries()) {
      const [r, c] = k.split(',').map(Number);
      const cell = this.grid[r][c];
      if (!cell || cell.kind !== 'bud') continue;
      cell.hp = Math.max(0, cell.hp - dmg);
      cell.flash = 1;
      cell.scale = 1.24;
      const bloomed = cell.hp <= 0;
      events.budsDamaged.push({ r, c, bloomed });
      if (bloomed) {
        this.grid[r][c] = null;
        this._incrementGoal('bud', 1);
      }
    }

    // Spawn crafted relic if earned
    if (craftSpec && !this.grid[craftSpec.r][craftSpec.c]) {
      const relic = this._makeCell(craftSpec.kind, craftSpec.r, craftSpec.c, craftSpec.r);
      relic.scale = 0.25;
      relic.flash = 1;
      this.grid[craftSpec.r][craftSpec.c] = relic;
      events.craftedRelic = craftSpec;
    }

    // Gravity + Key delivery loop
    this._applyGravityAndRefill();
    const delivered = this._collectBottomKeys();
    if (delivered.length > 0) {
      events.keysDelivered.push(...delivered);
      this._applyGravityAndRefill();
      // Check once more in case another key immediately fell to bottom
      const moreDelivered = this._collectBottomKeys();
      if (moreDelivered.length > 0) {
        events.keysDelivered.push(...moreDelivered);
        this._applyGravityAndRefill();
      }
    }

    // Compute score & Lumi charge
    const count = events.cleared.length;
    const lenMult = 1 + Math.max(0, chainSnapshot.length - 3) * 0.28;
    const loopMult = isLoop ? 1.85 : 1;
    const multiMult = preview.isMultiColor ? 1.35 : 1;
    const orbPts = Math.round(count * 60 * lenMult * loopMult * multiMult);
    const extraPts =
      events.frostCracked.filter((f) => f.remaining === 0).length * 120 +
      events.budsDamaged.filter((b) => b.bloomed).length * 260 +
      events.keysDelivered.length * 500 +
      events.sunburstBlasts.length * 150;

    events.pointsGained = orbPts + extraPts;
    this.score += events.pointsGained;
    this.bestChain = Math.max(this.bestChain, chainSnapshot.length);
    this.lumiCharge = Math.min(LUMI_CHARGE_MAX, this.lumiCharge + count + (isLoop ? 4 : 0));

    // Spend 1 move
    this.movesLeft = Math.max(0, this.movesLeft - 1);

    // Check objectives & win/loss
    if (this.areGoalsComplete()) {
      if (this.mode === 'endless') {
        // Endless level up! Grant +10 moves and fresh targets
        this.endlessLevel++;
        this.movesLeft += 10;
        const nextStage = createEndlessStage(this.endlessLevel);
        this.stage = nextStage;
        this.goals = nextStage.goals.map((g) => ({
          type: g.type,
          target: g.target,
          current: 0,
        }));
        events.endlessLevelUp = true;
      } else {
        // Remaining moves bonus!
        const bonus = this.movesLeft * 180;
        this.score += bonus;
        events.pointsGained += bonus;
        this.status = 'won';
      }
    } else if (this.movesLeft <= 0) {
      this.status = 'lost';
    }

    // Deadlock check while still playing
    if (this.status === 'playing' && !this.findBestMove()) {
      this.shuffleOrbs(true);
      events.shuffled = true;
    }

    events.status = this.status;
    return events;
  }

  // Lumi's Starlight Blessing: free move! Turns 2 normal orbs into Astral Prisms (or 1 Sunburst + 1 Prism)
  useLumiBlessing() {
    if (this.status !== 'playing' || this.lumiCharge < LUMI_CHARGE_MAX) {
      return null;
    }

    const candidates = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = this.grid[r][c];
        if (cell && isNormalOrb(cell.kind)) {
          candidates.push({ r, c });
        }
      }
    }
    if (candidates.length === 0) return null;

    // Shuffle candidates
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }

    this.lumiCharge = 0;
    const picks = candidates.slice(0, Math.min(2, candidates.length));
    const transformed = [];
    picks.forEach((pt, idx) => {
      const kind = idx === 0 ? 'prism' : 'sunburst';
      const cell = this.grid[pt.r][pt.c];
      cell.kind = kind;
      cell.scale = 1.35;
      cell.flash = 1;
      transformed.push({ r: pt.r, c: pt.c, kind });
    });

    this.idleSeconds = 0;
    this.hintPath = null;
    return { transformed };
  }

  _incrementGoal(type, amount) {
    for (const g of this.goals) {
      if (g.type === type && g.current < g.target) {
        g.current = Math.min(g.target, g.current + amount);
      }
    }
  }

  areGoalsComplete() {
    return this.goals.every((g) => g.current >= g.target);
  }

  getEarnedStars() {
    const [s1, s2, s3] = this.stage.starScores || [1000, 2500, 4500];
    if (this.score >= s3) return 3;
    if (this.score >= s2) return 2;
    if (this.score >= s1 || this.status === 'won') return 1;
    return 0;
  }

  _collectBottomKeys() {
    const delivered = [];
    const bottomRow = ROWS - 1;
    for (let c = 0; c < COLS; c++) {
      const cell = this.grid[bottomRow][c];
      if (cell && cell.kind === 'key') {
        delivered.push({ r: bottomRow, c });
        this.grid[bottomRow][c] = null;
        this._incrementGoal('key', 1);
      }
    }
    return delivered;
  }

  _applyGravityAndRefill() {
    // Iterative gravity + diagonal flow around stones/buds
    const isImmovable = (cell) => cell && (cell.kind === 'stone' || cell.kind === 'bud');

    let changed = true;
    let safety = 0;
    while (changed && safety < 40) {
      changed = false;
      safety++;

      // 1. Straight vertical fall from bottom to top
      for (let r = ROWS - 1; r > 0; r--) {
        for (let c = 0; c < COLS; c++) {
          if (this.grid[r][c] !== null) continue;
          const above = this.grid[r - 1][c];
          if (above && !isImmovable(above)) {
            this.grid[r][c] = above;
            this.grid[r - 1][c] = null;
            changed = true;
          }
        }
      }

      // 2. Spawn new orbs into open top-row cells
      for (let c = 0; c < COLS; c++) {
        if (this.grid[0][c] === null) {
          const cell = this._makeCell(this._randomColor(), 0, c, -1.2 - Math.random() * 0.8);
          this.grid[0][c] = cell;
          changed = true;
        }
      }

      // 3. If any cell is still empty under a stone/bud, slide diagonally from upper neighbors
      if (!changed) {
        for (let r = ROWS - 1; r > 0; r--) {
          for (let c = 0; c < COLS; c++) {
            if (this.grid[r][c] !== null) continue;
            const dirs = Math.random() < 0.5 ? [-1, 1] : [1, -1];
            for (const dc of dirs) {
              const nc = c + dc;
              if (nc < 0 || nc >= COLS) continue;
              const diag = this.grid[r - 1][nc];
              if (diag && !isImmovable(diag)) {
                this.grid[r][c] = diag;
                this.grid[r - 1][nc] = null;
                changed = true;
                break;
              }
            }
          }
        }
      }
    }

    // Final guarantee: fill any completely walled-off empty pocket
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (this.grid[r][c] === null) {
          this.grid[r][c] = this._makeCell(this._randomColor(), r, c, r - 1.5);
        }
      }
    }
  }

  shuffleOrbs(animate = true) {
    const slots = [];
    const kinds = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = this.grid[r][c];
        if (cell && isNormalOrb(cell.kind)) {
          slots.push({ r, c });
          kinds.push(cell.kind);
        }
      }
    }

    for (let attempt = 0; attempt < 15; attempt++) {
      for (let i = kinds.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
      }
      slots.forEach((pt, idx) => {
        const cell = this.grid[pt.r][pt.c];
        cell.kind = kinds[idx];
        if (animate) {
          cell.scale = 0.4;
          cell.flash = 0.8;
        }
      });
      if (this.findBestMove()) return true;
    }

    // Force a guaranteed 3-chain on the first 3 adjacent normal slots
    if (slots.length >= 3) {
      for (const a of slots) {
        const neighbors = slots.filter(
          (b) => !(b.r === a.r && b.c === a.c) && this.areAdjacent(a, b)
        );
        if (neighbors.length >= 2) {
          const color = this.stage.colors[0];
          this.grid[a.r][a.c].kind = color;
          this.grid[neighbors[0].r][neighbors[0].c].kind = color;
          this.grid[neighbors[1].r][neighbors[1].c].kind = color;
          return true;
        }
      }
    }
    return false;
  }

  // Finds a strong valid chain (prefers 2x2 loop or longest 3+ chain, or sunburst)
  findBestMove() {
    // 1. Check for a quick 2x2 loop of any single normal color
    for (let r = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < COLS - 1; c++) {
        const a = this.grid[r][c];
        const b = this.grid[r][c + 1];
        const d = this.grid[r + 1][c + 1];
        const e = this.grid[r + 1][c];
        if (
          a && b && d && e &&
          isNormalOrb(a.kind) &&
          b.kind === a.kind &&
          d.kind === a.kind &&
          e.kind === a.kind
        ) {
          return [
            { r, c },
            { r, c: c + 1 },
            { r: r + 1, c: c + 1 },
            { r: r + 1, c },
            { r, c },
          ];
        }
      }
    }

    // 2. DFS for a chain of length >= 3 (up to depth 6 for speed)
    let bestPath = null;
    const dirs = [
      [-1, -1], [-1, 0], [-1, 1],
      [0, -1],           [0, 1],
      [1, -1],  [1, 0],  [1, 1],
    ];

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const start = this.grid[r][c];
        if (!start) continue;
        if (start.kind === 'sunburst' && !bestPath) {
          bestPath = [{ r, c }];
        }
        if (!isNormalOrb(start.kind)) continue;
        const color = start.kind;

        const visited = new Set([`${r},${c}`]);
        const path = [{ r, c }];

        const dfs = (cr, cc) => {
          if (path.length >= CHAIN_MIN) {
            if (!bestPath || path.length > bestPath.length) {
              bestPath = path.map((p) => ({ ...p }));
            }
            if (path.length >= 5) return true;
          }
          if (path.length >= 6) return false;
          for (const [dr, dc] of dirs) {
            const nr = cr + dr;
            const nc = cc + dc;
            if (!this.inBounds(nr, nc)) continue;
            const k = `${nr},${nc}`;
            if (visited.has(k)) continue;
            const nb = this.grid[nr][nc];
            if (nb && (nb.kind === color || nb.kind === 'sunburst' || nb.kind === 'prism')) {
              visited.add(k);
              path.push({ r: nr, c: nc });
              if (dfs(nr, nc)) return true;
              path.pop();
              visited.delete(k);
            }
          }
          return false;
        };

        dfs(r, c);
        if (bestPath && bestPath.length >= 5) return bestPath;
      }
    }

    return bestPath;
  }

  // Smooth spring animation update for falling, sliding & scaling orbs
  stepAnimation(dt) {
    const clampedDt = Math.min(dt, 0.05);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = this.grid[r][c];
        if (!cell) continue;

        // Smooth horizontal slide (for diagonal flow around stones)
        const dx = c - cell.x;
        if (Math.abs(dx) > 0.002) {
          cell.x += dx * Math.min(1, clampedDt * 18);
        } else {
          cell.x = c;
        }

        // Gravity vertical fall with crisp bounce landing
        if (cell.y < r - 0.002) {
          cell.vy += 38 * clampedDt;
          cell.y += cell.vy * clampedDt;
          if (cell.y >= r) {
            cell.y = r;
            if (cell.vy > 3.5) {
              // Squash on landing!
              cell.scale = 0.86;
            }
            cell.vy = 0;
          }
        } else if (cell.y > r + 0.002) {
          cell.y += (r - cell.y) * Math.min(1, clampedDt * 18);
        } else {
          cell.y = r;
          cell.vy = 0;
        }

        // Elastic scale recovery
        cell.scale += (1 - cell.scale) * Math.min(1, clampedDt * 14);
        if (cell.flash > 0) {
          cell.flash = Math.max(0, cell.flash - clampedDt * 3.2);
        }
        cell.phase += clampedDt * 2.4;
      }
    }

    // Idle hint timer (gentle non-intrusive shimmer after 7 seconds)
    if (this.status === 'playing' && this.chain.length === 0) {
      this.idleSeconds += clampedDt;
      if (this.idleSeconds > 7.0 && !this.hintPath) {
        this.hintPath = this.findBestMove();
      }
    }
  }
}
