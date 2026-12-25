import { COLS, ROWS, ORB_META, ASSET_PATHS } from './config.js';
import { isNormalOrb } from './engine.js';

export class PuzzleRenderer {
  constructor(canvas, engine) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.engine = engine;
    this.images = {};
    this.ready = false;

    // Layout metrics in CSS pixels
    this.width = 360;
    this.height = 420;
    this.cellSize = 56;
    this.offsetX = 12;
    this.offsetY = 12;
    this.dpr = 1;

    // Visual effects pools
    this.particles = [];
    this.shockwaves = [];
    this.popGhosts = [];
    this.callouts = [];
    this.fireflies = [];

    // Screen shake & pointer tether
    this.shake = 0;
    this.pointerPos = null; // { x, y } in canvas CSS px
    this.time = 0;

    this._initFireflies();
  }

  _initFireflies() {
    this.fireflies = [];
    for (let i = 0; i < 18; i++) {
      this.fireflies.push({
        x: Math.random(),
        y: Math.random(),
        r: 1 + Math.random() * 1.8,
        speed: 0.015 + Math.random() * 0.025,
        phase: Math.random() * Math.PI * 2,
        hue: Math.random() < 0.65 ? '#fde68a' : '#7dd3fc',
      });
    }
  }

  async loadAssets(onProgress) {
    const entries = Object.entries(ASSET_PATHS);
    let loaded = 0;
    await Promise.all(
      entries.map(
        ([key, src]) =>
          new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              this.images[key] = img;
              loaded++;
              if (onProgress) onProgress(loaded / entries.length);
              resolve();
            };
            img.onerror = () => {
              loaded++;
              if (onProgress) onProgress(loaded / entries.length);
              resolve();
            };
            img.src = src;
          })
      )
    );
    this.ready = true;
  }

  resize(cssWidth, cssHeight) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(200, Math.floor(cssWidth));
    this.height = Math.max(240, Math.floor(cssHeight));
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);

    const padX = 10;
    const padY = 12;
    const cellW = (this.width - padX * 2) / COLS;
    const cellH = (this.height - padY * 2) / ROWS;
    this.cellSize = Math.floor(Math.min(cellW, cellH));
    this.offsetX = Math.floor((this.width - this.cellSize * COLS) / 2);
    this.offsetY = Math.floor((this.height - this.cellSize * ROWS) / 2);
  }

  cellCenter(r, c) {
    return {
      x: this.offsetX + (c + 0.5) * this.cellSize,
      y: this.offsetY + (r + 0.5) * this.cellSize,
    };
  }

  // Maps canvas-local CSS pointer coordinates to a grid cell.
  // When `forDrag` is true, uses a circular hit radius (~46% of cellSize) so diagonal
  // drags cut cleanly between corners without accidentally snagging orthogonal neighbors!
  hitTest(localX, localY, forDrag = false) {
    const relX = (localX - this.offsetX) / this.cellSize;
    const relY = (localY - this.offsetY) / this.cellSize;
    const c = Math.floor(relX);
    const r = Math.floor(relY);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;

    if (forDrag) {
      const center = this.cellCenter(r, c);
      const dx = localX - center.x;
      const dy = localY - center.y;
      const dist = Math.hypot(dx, dy);
      if (dist > this.cellSize * 0.44) {
        return null;
      }
    }
    return { r, c };
  }

  setPointer(localX, localY) {
    this.pointerPos = { x: localX, y: localY };
  }

  clearPointer() {
    this.pointerPos = null;
  }

  // Spawn rich visual effects from engine commit events
  triggerEvents(events) {
    if (!events) return;

    // Pop ghosts & orb particles
    for (const item of events.cleared || []) {
      const pos = this.cellCenter(item.r, item.c);
      const meta = ORB_META[item.kind] || ORB_META.ruby;
      this.popGhosts.push({
        x: pos.x,
        y: pos.y,
        kind: item.kind,
        color: meta.glow,
        age: 0,
        life: 0.34,
      });
      this._spawnBurst(pos.x, pos.y, meta.particle, events.isLoop ? 11 : 8, 130);
    }

    // Sunburst explosions
    for (const b of events.sunburstBlasts || []) {
      const pos = this.cellCenter(b.r, b.c);
      this.shockwaves.push({
        x: pos.x,
        y: pos.y,
        maxR: this.cellSize * 2.75,
        color: '#ffd43b',
        age: 0,
        life: 0.48,
        width: 8,
      });
      this._spawnBurst(pos.x, pos.y, ['#ff922b', '#ffd43b', '#ffffff'], 24, 240);
      this.shake = Math.max(this.shake, 7);
    }

    // Frost cracks
    for (const f of events.frostCracked || []) {
      const pos = this.cellCenter(f.r, f.c);
      this._spawnShards(pos.x, pos.y, f.remaining === 0 ? 12 : 6);
    }

    // Buds damaged / bloomed
    for (const bud of events.budsDamaged || []) {
      const pos = this.cellCenter(bud.r, bud.c);
      if (bud.bloomed) {
        this.shockwaves.push({
          x: pos.x,
          y: pos.y,
          maxR: this.cellSize * 1.9,
          color: '#f5d0fe',
          age: 0,
          life: 0.5,
          width: 5,
        });
        this._spawnBurst(pos.x, pos.y, ['#99f6e4', '#f5d0fe', '#fde68a', '#ffffff'], 22, 190);
        this.addCallout(pos.x, pos.y - 10, 'BLOOM!', '#fef08a');
      } else {
        this._spawnBurst(pos.x, pos.y, ['#99f6e4', '#fde68a'], 8, 100);
      }
    }

    // Keys delivered to altar
    for (const k of events.keysDelivered || []) {
      const pos = this.cellCenter(k.r, k.c);
      this.shockwaves.push({
        x: pos.x,
        y: pos.y,
        maxR: this.cellSize * 2.1,
        color: '#facc15',
        age: 0,
        life: 0.55,
        width: 6,
      });
      this._spawnBurst(pos.x, pos.y, ['#facc15', '#38bdf8', '#ffffff'], 24, 210);
      this.addCallout(pos.x, pos.y - 18, 'MOON KEY!', '#fde047');
    }

    // Crafted relic sparkle
    if (events.craftedRelic) {
      const pos = this.cellCenter(events.craftedRelic.r, events.craftedRelic.c);
      const isPrism = events.craftedRelic.kind === 'prism';
      this.shockwaves.push({
        x: pos.x,
        y: pos.y,
        maxR: this.cellSize * 1.8,
        color: isPrism ? '#f0abfc' : '#ff922b',
        age: 0,
        life: 0.45,
        width: 5,
      });
      this.addCallout(
        pos.x,
        pos.y - 14,
        isPrism ? 'ASTRAL PRISM!' : 'SUNBURST!',
        isPrism ? '#f5d0fe' : '#fde047'
      );
    }

    // Loop Eclipse dramatic burst
    if (events.isLoop) {
      const cx = this.offsetX + (COLS * this.cellSize) / 2;
      const cy = this.offsetY + (ROWS * this.cellSize) / 2;
      this.shockwaves.push({
        x: cx,
        y: cy,
        maxR: this.cellSize * 5.2,
        color: '#fde68a',
        age: 0,
        life: 0.65,
        width: 10,
      });
      this.shake = Math.max(this.shake, 9);
      this.addCallout(cx, cy - 16, 'ECLIPSE LOOP!', '#fef08a', 1.3);
    } else if (events.isMultiColor && events.chainLength >= 5) {
      const cx = this.offsetX + (COLS * this.cellSize) / 2;
      const cy = this.offsetY + (ROWS * this.cellSize) / 2 - 20;
      this.addCallout(cx, cy, `PRISM ${events.chainLength} CHAIN!`, '#f5d0fe', 1.15);
    } else if (events.chainLength >= 5) {
      const last = events.cleared[events.cleared.length - 1];
      const pos = last ? this.cellCenter(last.r, last.c) : { x: this.width / 2, y: this.height / 2 };
      this.addCallout(pos.x, pos.y - 12, `${events.chainLength} CHAIN!`, '#fef08a', 1.1);
    }

    if (events.shuffled) {
      this.addCallout(this.width / 2, this.height / 2, 'STARLIGHT SHUFFLE!', '#bae6fd', 1.15);
    }
    if (events.endlessLevelUp) {
      this.addCallout(this.width / 2, this.height * 0.42, 'LEVEL UP! +10 MOVES', '#fde047', 1.25);
    }
  }

  triggerLumiEffect(transformed) {
    for (const pt of transformed) {
      const pos = this.cellCenter(pt.r, pt.c);
      this.shockwaves.push({
        x: pos.x,
        y: pos.y,
        maxR: this.cellSize * 2.2,
        color: pt.kind === 'prism' ? '#f0abfc' : '#ffd43b',
        age: 0,
        life: 0.52,
        width: 6,
      });
      this._spawnBurst(
        pos.x,
        pos.y,
        ['#fef08a', '#f0abfc', '#38bdf8', '#ffffff'],
        24,
        210
      );
    }
    this.addCallout(this.width / 2, this.height * 0.45, "LUMI'S BLESSING!", '#fef08a', 1.22);
    this.shake = Math.max(this.shake, 5);
  }

  addCallout(x, y, text, color = '#fef08a', scale = 1) {
    const clampedX = Math.max(82, Math.min(this.width - 82, x));
    const clampedY = Math.max(46, Math.min(this.height - 46, y));
    this.callouts.push({
      x: clampedX,
      y: clampedY,
      text,
      color,
      scale,
      age: 0,
      life: 1.05,
    });
  }

  _spawnBurst(x, y, colors, count, maxSpeed) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = maxSpeed * (0.35 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 24,
        size: 3 + Math.random() * 4.5,
        color: colors[Math.floor(Math.random() * colors.length)],
        shape: Math.random() < 0.55 ? 'star' : 'dot',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        age: 0,
        life: 0.42 + Math.random() * 0.34,
      });
    }
  }

  _spawnShards(x, y, count) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 130;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: 4 + Math.random() * 4,
        color: Math.random() < 0.5 ? '#bae6fd' : '#ffffff',
        shape: 'shard',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        age: 0,
        life: 0.45 + Math.random() * 0.28,
      });
    }
  }

  update(dt) {
    const clampedDt = Math.min(dt, 0.05);
    this.time += clampedDt;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - clampedDt * 28);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += clampedDt;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 260 * clampedDt;
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.rot += p.vrot * clampedDt;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.age += clampedDt;
      if (s.age >= s.life) this.shockwaves.splice(i, 1);
    }

    for (let i = this.popGhosts.length - 1; i >= 0; i--) {
      const g = this.popGhosts[i];
      g.age += clampedDt;
      if (g.age >= g.life) this.popGhosts.splice(i, 1);
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.age += clampedDt;
      if (c.age >= c.life) this.callouts.splice(i, 1);
    }

    for (const f of this.fireflies) {
      f.y -= f.speed * clampedDt;
      f.phase += clampedDt * 2.1;
      if (f.y < -0.04) {
        f.y = 1.04;
        f.x = Math.random();
      }
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.width, this.height);

    // Subtle micro screen-shake
    if (this.shake > 0.1) {
      const sx = (Math.random() - 0.5) * this.shake * 2;
      const sy = (Math.random() - 0.5) * this.shake * 2;
      ctx.translate(sx, sy);
    }

    this._drawBoardCells(ctx);
    this._drawAltarHint(ctx);
    this._drawIdleHint(ctx);
    this._drawChainPath(ctx);
    this._drawOrbs(ctx);
    this._drawPopGhosts(ctx);
    this._drawShockwaves(ctx);
    this._drawParticles(ctx);
    this._drawFireflies(ctx);
    this._drawCallouts(ctx);

    ctx.restore();
  }

  _drawBoardCells(ctx) {
    const cs = this.cellSize;
    const pad = 2.5;
    const radius = Math.max(8, cs * 0.22);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = this.offsetX + c * cs + pad;
        const y = this.offsetY + r * cs + pad;
        const w = cs - pad * 2;
        const h = cs - pad * 2;

        // Subtle alternating celestial glass well
        ctx.fillStyle =
          (r + c) % 2 === 0
            ? 'rgba(12, 23, 42, 0.42)'
            : 'rgba(18, 34, 58, 0.34)';
        this._roundRect(ctx, x, y, w, h, radius);
        ctx.fill();

        ctx.strokeStyle = 'rgba(196, 224, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Frosted tile backing
        const frostLvl = this.engine.frost[r]?.[c] || 0;
        if (frostLvl > 0) {
          this._drawFrostTile(ctx, x, y, w, h, radius, frostLvl);
        }
      }
    }
  }

  _drawFrostTile(ctx, x, y, w, h, radius, lvl) {
    ctx.save();
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    if (lvl >= 2) {
      grad.addColorStop(0, 'rgba(186, 230, 253, 0.52)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.32)');
      grad.addColorStop(1, 'rgba(224, 242, 254, 0.55)');
    } else {
      grad.addColorStop(0, 'rgba(186, 230, 253, 0.30)');
      grad.addColorStop(1, 'rgba(125, 211, 252, 0.24)');
    }
    this._roundRect(ctx, x + 1, y + 1, w - 2, h - 2, radius - 1);
    ctx.fillStyle = grad;
    ctx.fill();

    // Diagonal crystalline glint
    ctx.clip();
    ctx.strokeStyle = lvl >= 2 ? 'rgba(255, 255, 255, 0.42)' : 'rgba(224, 242, 254, 0.28)';
    ctx.lineWidth = lvl >= 2 ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.15, y);
    ctx.lineTo(x, y + h * 0.35);
    ctx.moveTo(x + w, y + h * 0.55);
    ctx.lineTo(x + w * 0.62, y + h);
    ctx.stroke();

    // Crisp frost rim
    ctx.strokeStyle = lvl >= 2 ? 'rgba(224, 242, 254, 0.85)' : 'rgba(147, 197, 253, 0.65)';
    ctx.lineWidth = lvl >= 2 ? 2.4 : 1.5;
    this._roundRect(ctx, x + 1.5, y + 1.5, w - 3, h - 3, radius - 1);
    ctx.stroke();
    ctx.restore();
  }

  _drawAltarHint(ctx) {
    // Highlight bottom row when Moon Keys are an active objective
    const hasKeyGoal = this.engine.goals.some((g) => g.type === 'key' && g.current < g.target);
    if (!hasKeyGoal) return;

    const y = this.offsetY + ROWS * this.cellSize + 1;
    const pulse = 0.55 + 0.45 * Math.sin(this.time * 3.8);
    ctx.save();
    for (let c = 0; c < COLS; c++) {
      if (this.engine.grid[ROWS - 1][c]?.kind === 'stone') continue;
      const cx = this.offsetX + (c + 0.5) * this.cellSize;
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.35 + pulse * 0.45})`;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 6, y - 5);
      ctx.lineTo(cx, y + 1);
      ctx.lineTo(cx + 6, y - 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawIdleHint(ctx) {
    const path = this.engine.hintPath;
    if (!path || path.length < 2 || this.engine.chain.length > 0) return;

    ctx.save();
    const alpha = 0.35 + 0.3 * Math.sin(this.time * 4.2);
    ctx.strokeStyle = `rgba(254, 240, 138, ${alpha})`;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([7, 7]);
    ctx.lineDashOffset = -this.time * 24;

    ctx.beginPath();
    path.forEach((pt, idx) => {
      const p = this.cellCenter(pt.r, pt.c);
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  _drawChainPath(ctx) {
    const chain = this.engine.chain;
    if (chain.length === 0) return;

    const isLoop = this.engine.loopTargetIndex !== -1;
    const pts = chain.map((pt) => this.cellCenter(pt.r, pt.c));
    if (isLoop) {
      pts.push(this.cellCenter(chain[this.engine.loopTargetIndex].r, chain[this.engine.loopTargetIndex].c));
    }

    const segColor = this.engine.computeSegmentColor(chain);
    const activeMeta = segColor ? ORB_META[segColor] : ORB_META.prism;
    const ribbonColor = isLoop ? '#fde047' : activeMeta.glow;

    ctx.save();

    // Closed loop glowing interior polygon fill
    if (isLoop) {
      const loopPts = pts.slice(this.engine.loopTargetIndex);
      ctx.beginPath();
      loopPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      const pulse = 0.16 + 0.1 * Math.sin(this.time * 8);
      ctx.fillStyle = `rgba(253, 224, 71, ${pulse})`;
      ctx.fill();
    }

    // Multi-pass luminous ribbon
    if (pts.length >= 2) {
      const drawStroke = (width, color, blur) => {
        ctx.save();
        ctx.beginPath();
        pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        if (blur > 0) {
          ctx.shadowColor = ribbonColor;
          ctx.shadowBlur = blur;
        }
        ctx.stroke();
        ctx.restore();
      };

      drawStroke(isLoop ? 15 : 12, isLoop ? 'rgba(253, 224, 71, 0.35)' : `${activeMeta.color}66`, 16);
      drawStroke(isLoop ? 8 : 6, ribbonColor, 6);
      drawStroke(2.6, '#ffffff', 0);
    }

    // Elastic pointer tether from last orb toward user finger (when loop not closed)
    if (!isLoop && this.pointerPos) {
      const last = pts[pts.length - 1];
      const dx = this.pointerPos.x - last.x;
      const dy = this.pointerPos.y - last.y;
      const dist = Math.hypot(dx, dy);
      const maxLen = this.cellSize * 0.85;
      if (dist > 8) {
        const clamped = Math.min(dist, maxLen);
        const tx = last.x + (dx / dist) * clamped;
        const ty = last.y + (dy / dist) * clamped;
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(tx, ty);
        ctx.strokeStyle = `${ribbonColor}88`;
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _drawOrbs(ctx) {
    const cs = this.cellSize;
    const chain = this.engine.chain;
    const isDragging = chain.length > 0;
    const isLoop = this.engine.loopTargetIndex !== -1;
    const segColor = isDragging ? this.engine.computeSegmentColor(chain) : null;
    const chainKeys = new Set(chain.map((p) => `${p.r},${p.c}`));

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = this.engine.grid[r][c];
        if (!cell) continue;

        const cx = this.offsetX + (cell.x + 0.5) * cs;
        const cy = this.offsetY + (cell.y + 0.5) * cs;
        const inChain = chainKeys.has(`${r},${c}`);
        const isLoopTarget = isLoop && this.engine.loopColors.includes(cell.kind);

        // Determine opacity & emphasis while tracing
        let alpha = 1;
        if (isDragging && !inChain && !isLoopTarget) {
          if (cell.kind === 'stone' || cell.kind === 'key' || cell.kind === 'bud') {
            alpha = 0.85;
          } else if (segColor === null || cell.kind === 'prism' || cell.kind === 'sunburst') {
            alpha = 1;
          } else if (cell.kind !== segColor) {
            alpha = 0.48;
          }
        }

        // Subtle idle float & selection pop
        const bob =
          cell.kind === 'stone'
            ? 0
            : Math.sin(cell.phase + r * 0.4 + c * 0.3) * 1.4;
        const selBoost = inChain ? 1.12 + 0.04 * Math.sin(this.time * 10) : 1;
        const drawScale = cell.scale * selBoost;
        const spriteSize = cs * (cell.kind === 'stone' ? 0.92 : 0.88) * drawScale;

        ctx.save();
        ctx.translate(cx, cy + bob);
        ctx.globalAlpha = alpha;

        // Aura behind special relics, charged buds, or loop resonance targets
        if (cell.kind === 'sunburst') {
          this._drawRelicHalo(ctx, cs * 0.46, '#ff922b', '#ffd43b', 1.8);
        } else if (cell.kind === 'prism') {
          this._drawPrismHalo(ctx, cs * 0.46);
        } else if (cell.kind === 'bud' && cell.hp === 1) {
          this._drawRelicHalo(ctx, cs * 0.48, '#f0abfc', '#fde68a', 2.6);
        }

        if (isLoopTarget && !inChain) {
          const pulse = 0.65 + 0.35 * Math.sin(this.time * 11 + r + c);
          ctx.beginPath();
          ctx.arc(0, 0, cs * 0.44, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(253, 224, 71, ${pulse})`;
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        if (inChain) {
          const meta = ORB_META[cell.kind] || ORB_META.prism;
          ctx.beginPath();
          ctx.arc(0, 0, cs * 0.43, 0, Math.PI * 2);
          ctx.fillStyle = isLoop ? 'rgba(253, 224, 71, 0.28)' : `${meta.glow}35`;
          ctx.fill();
          ctx.strokeStyle = isLoop ? '#fef08a' : meta.glow;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        // Draw generated artwork sprite (with crisp fallback if still loading)
        const img = this.images[cell.kind];
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.shadowColor = 'rgba(4, 10, 22, 0.55)';
          ctx.shadowBlur = 7;
          ctx.shadowOffsetY = 3;
          ctx.drawImage(img, -spriteSize / 2, -spriteSize / 2, spriteSize, spriteSize);
          ctx.shadowColor = 'transparent';
        } else {
          this._drawFallbackOrb(ctx, cell.kind, spriteSize * 0.42);
        }

        // Bud bloom charge pip indicator (1/2 charged shimmer)
        if (cell.kind === 'bud' && cell.hp === 1) {
          ctx.fillStyle = '#fef08a';
          ctx.shadowColor = '#facc15';
          ctx.shadowBlur = 8;
          this._drawStarShape(ctx, cs * 0.24, -cs * 0.24, 6.5, 2.8);
          ctx.fill();
          ctx.shadowBlur = 0;
        }

        // Brief bright flash when newly spawned/crafted/damaged
        if (cell.flash > 0.01) {
          ctx.beginPath();
          ctx.arc(0, 0, spriteSize * 0.45, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${cell.flash * 0.65})`;
          ctx.fill();
        }

        ctx.restore();
      }
    }
  }

  _drawRelicHalo(ctx, r, c1, c2, speed) {
    ctx.save();
    ctx.rotate(this.time * speed);
    const grad = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
    grad.addColorStop(0, `${c2}66`);
    grad.addColorStop(1, `${c1}00`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `${c2}88`;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawPrismHalo(ctx, r) {
    ctx.save();
    ctx.rotate(-this.time * 1.6);
    const hue = (this.time * 110) % 360;
    const grad = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.05);
    grad.addColorStop(0, `hsla(${hue}, 95%, 80%, 0.45)`);
    grad.addColorStop(0.6, `hsla(${(hue + 120) % 360}, 90%, 70%, 0.22)`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `hsla(${(hue + 60) % 360}, 95%, 85%, 0.8)`;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawFallbackOrb(ctx, kind, radius) {
    const meta = ORB_META[kind] || ORB_META.ruby;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = meta.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = meta.dark;
    ctx.stroke();
  }

  _drawPopGhosts(ctx) {
    const cs = this.cellSize;
    for (const g of this.popGhosts) {
      const t = g.age / g.life;
      const alpha = 1 - t;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.globalAlpha = alpha * 0.85;

      // Expanding ring
      ctx.beginPath();
      ctx.arc(0, 0, cs * (0.28 + t * 0.45), 0, Math.PI * 2);
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 3 * (1 - t);
      ctx.stroke();

      // Shrinking bright sprite flash
      const img = this.images[g.kind];
      if (img && img.complete && img.naturalWidth > 0 && t < 0.6) {
        const s = cs * 0.88 * (1 + t * 0.35);
        ctx.globalAlpha = (1 - t / 0.6) * 0.7;
        ctx.drawImage(img, -s / 2, -s / 2, s, s);
      }
      ctx.restore();
    }
  }

  _drawShockwaves(ctx) {
    for (const s of this.shockwaves) {
      const t = s.age / s.life;
      const eased = 1 - Math.pow(1 - t, 3);
      ctx.save();
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.maxR * eased, 0, Math.PI * 2);
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.lineWidth = Math.max(1, s.width * (1 - t));
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawParticles(ctx) {
    for (const p of this.particles) {
      const t = p.age / p.life;
      const alpha = 1 - t * t;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;

      if (p.shape === 'star') {
        this._drawStarShape(ctx, 0, 0, p.size * (1 - t * 0.35), p.size * 0.38);
        ctx.fill();
      } else if (p.shape === 'shard') {
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.65, 0);
        ctx.lineTo(0, p.size);
        ctx.lineTo(-p.size * 0.65, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.55 * (1 - t * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawFireflies(ctx) {
    ctx.save();
    for (const f of this.fireflies) {
      const x = f.x * this.width + Math.sin(f.phase) * 9;
      const y = f.y * this.height;
      const a = 0.2 + 0.38 * (0.5 + 0.5 * Math.sin(f.phase * 1.7));
      ctx.globalAlpha = a;
      ctx.fillStyle = f.hue;
      ctx.beginPath();
      ctx.arc(x, y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawCallouts(ctx) {
    for (const c of this.callouts) {
      const t = c.age / c.life;
      const pop = t < 0.16 ? 0.6 + (t / 0.16) * 0.52 : 1.12 - Math.min(0.12, (t - 0.16) * 0.4);
      const alpha = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
      const dy = -t * 36;

      ctx.save();
      ctx.translate(c.x, c.y + dy);
      ctx.scale(pop * c.scale, pop * c.scale);
      ctx.globalAlpha = alpha;
      ctx.font = '800 18px "Hiragino Sans", "Noto Sans JP", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(10, 16, 36, 0.88)';
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
      ctx.restore();
    }
  }

  _drawStarShape(ctx, cx, cy, outerR, innerR) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / 4;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
