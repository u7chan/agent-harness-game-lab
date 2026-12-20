// Arc Strike - High-DPI Canvas 2D Battle Renderer

import { WORLD, ELEMENTS } from './data.js';

const MOB_SPRITES = {
  slime: 'assets/mob_slime.png',
  mage: 'assets/mob_mage.png',
  knight: 'assets/mob_knight.svg',
  turret: 'assets/mob_turret.svg',
  crystal: 'assets/mob_crystal.svg',
  miniboss: 'assets/mob_miniboss.svg',
};

const MOB_TINTS = {
  fire: '#ff6f59',
  water: '#4cb8ff',
  wood: '#4be87e',
  light: '#ffe169',
  dark: '#c27dff',
};

export class BattleRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.imgCache = new Map();
    this.tintedCache = new Map();
    this.dpr = 1;
    this.scale = 1;
    this.resize();
  }

  getTintedMob(kind, element) {
    const src = MOB_SPRITES[kind];
    if (!src) return null;
    const entry = this.loadImage(src);
    if (!entry || !entry.loaded) return null;
    const key = `${kind}:${element}`;
    if (this.tintedCache.has(key)) return this.tintedCache.get(key);

    const size = 192;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const octx = c.getContext('2d');
    octx.drawImage(entry.img, 0, 0, size, size);

    // Multiply element tint (preserves crisp outlines, shadows & glossy highlights)
    octx.globalCompositeOperation = 'multiply';
    octx.fillStyle = MOB_TINTS[element] || '#ffffff';
    octx.fillRect(0, 0, size, size);

    // Re-layer subtle original brightness so eyes, gold trims & specular shine stay vivid
    octx.globalCompositeOperation = 'lighter';
    octx.globalAlpha = 0.24;
    octx.drawImage(entry.img, 0, 0, size, size);

    // Restore exact original transparency mask
    octx.globalAlpha = 1;
    octx.globalCompositeOperation = 'destination-in';
    octx.drawImage(entry.img, 0, 0, size, size);
    octx.globalCompositeOperation = 'source-over';

    this.tintedCache.set(key, c);
    return c;
  }

  loadImage(src) {
    if (!src) return null;
    if (this.imgCache.has(src)) return this.imgCache.get(src);
    const img = new Image();
    img.src = src;
    const entry = { img, loaded: false };
    img.onload = () => (entry.loaded = true);
    this.imgCache.set(src, entry);
    return entry;
  }

  preload(urls) {
    urls.forEach((u) => this.loadImage(u));
  }

  resize() {
    const rect = this.canvas.parentElement
      ? this.canvas.parentElement.getBoundingClientRect()
      : { width: 390, height: 500 };
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(300, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.viewW = w;
    this.viewH = h;
    // Uniform scale so circles & physics never distort on tall/short phones
    this.scale = Math.min(w / WORLD.W, h / WORLD.H);
    this.offsetX = (w - WORLD.W * this.scale) * 0.5;
    this.offsetY = (h - WORLD.H * this.scale) * 0.5;
  }

  clientToWorld(cx, cy) {
    const rect = this.canvas.getBoundingClientRect();
    const px = cx - rect.left;
    const py = cy - rect.top;
    return {
      x: (px - this.offsetX) / (this.scale || 1),
      y: (py - this.offsetY) / (this.scale || 1),
    };
  }

  render(eng) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Full-bleed background art (vertically scrolling seamlessly during wave transitions!)
    this.drawFullBackground(ctx, eng);

    // Apply uniform world transform + screen shake
    let sx = 0, sy = 0;
    if (eng.shake > 0.2) {
      sx = (Math.random() - 0.5) * eng.shake * 1.4;
      sy = (Math.random() - 0.5) * eng.shake * 1.4;
    }
    ctx.translate(this.offsetX + sx, this.offsetY + sy);
    ctx.scale(this.scale, this.scale);

    const wt = eng.waveTrans;
    const isScrolling = wt && wt.stage === 'scroll';

    if (isScrolling) {
      const p = wt.progress;
      const oldOffY = p * WORLD.H;
      const newOffY = -(1 - p) * WORLD.H;

      // Subtle scrolling seam glow line separating old & next wave arenas
      const seamY = p * WORLD.H;
      ctx.save();
      const seamGrad = ctx.createLinearGradient(0, seamY - 38, 0, seamY + 38);
      const seamCol = wt.nextIsBoss ? 'rgba(255, 68, 68, 0.55)' : 'rgba(130, 245, 210, 0.45)';
      seamGrad.addColorStop(0, 'rgba(0,0,0,0)');
      seamGrad.addColorStop(0.5, seamCol);
      seamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = seamGrad;
      ctx.fillRect(-200, seamY - 38, WORLD.W + 400, 76);
      ctx.restore();

      // Old wave fading/scrolling downward off bottom
      ctx.save();
      ctx.translate(0, oldOffY);
      this.drawArenaWalls(ctx, eng, wt.oldDwWalls, 1 - p * 0.4);
      this.drawWarps(ctx, { warps: wt.oldWarps });
      this.drawMines(ctx, { mines: wt.oldMines });
      wt.oldEnemies.forEach((en) => {
        if (en.dying > 0) this.drawEnemy(ctx, en, eng.ambientTime);
      });
      ctx.restore();

      // Next wave scrolling seamlessly in from top!
      ctx.save();
      ctx.translate(0, newOffY);
      this.drawArenaWalls(ctx, eng, wt.nextData.dwWalls, 0.45 + p * 0.55);
      this.drawGravityBarriers(ctx, { enemies: wt.nextData.enemies, ambientTime: eng.ambientTime }, 0.35 + p * 0.65);
      this.drawWarps(ctx, { warps: wt.nextData.warps }, 0.4 + p * 0.6);
      this.drawMines(ctx, { mines: wt.nextData.mines }, 0.4 + p * 0.6);
      wt.nextData.enemies.forEach((en) => {
        this.drawEnemy(ctx, en, eng.ambientTime, 1);
      });
      ctx.restore();

      // Dramatic boss red-tint pulse approaching during boss scroll
      if (wt.nextIsBoss) {
        const pulse = Math.sin(p * Math.PI) * 0.24;
        ctx.fillStyle = `rgba(255, 28, 28, ${pulse})`;
        ctx.fillRect(-400, -400, WORLD.W + 800, WORLD.H + 800);
      }

      // Rushing vertical wind speed-lines (allies racing to next stage!)
      this.drawSpeedLines(ctx, wt);
    } else {
      const gScale = wt && wt.stage === 'land' ? wt.gimmickScale : 1;
      // 2. Arena Walls & Damage Walls
      this.drawArenaWalls(ctx, eng, eng.dwWalls, gScale);

      // 3. Gravity Barriers (under units)
      this.drawGravityBarriers(ctx, eng, gScale);

      // 4. Warps & Mines
      this.drawWarps(ctx, eng, gScale);
      this.drawMines(ctx, eng, gScale);

      // 5. Items
      this.drawItems(ctx, eng);

      // 6. Aim guide (below active ball so ball stays crisp)
      if (eng.aiming && eng.aimPower > 0.04 && eng.phase === 'aim') {
        this.drawAimGuide(ctx, eng);
      }

      // 7. Enemies
      eng.enemies.forEach((en) => {
        if (en.alive || en.dying > 0) this.drawEnemy(ctx, en, eng.ambientTime, en.spawnScale || 1);
      });
    }

    // 8. Ally trails & shadow clones
    eng.clones.forEach((c) => this.drawTrail(ctx, c, '#d580ff'));
    eng.allies.forEach((a) => this.drawTrail(ctx, a, ELEMENTS[a.hero.element].color));
    eng.clones.forEach((c) => this.drawAlly(ctx, c, false, false, true, eng.ambientTime));

    // 9. Allies (stay on screen smoothly while scrolling, creating authentic Monst camera pan!)
    eng.allies.forEach((a) => {
      const isActive = a.idx === eng.activeIdx && (eng.phase === 'aim' || eng.phase === 'moving');
      this.drawAlly(ctx, a, isActive, isActive && eng.ssArmed, false, eng.ambientTime);
    });

    // 10. Projectiles, Beams, Rings, Particles
    this.drawProjectiles(ctx, eng);
    this.drawBeams(ctx, eng);
    this.drawRings(ctx, eng);
    this.drawParticles(ctx, eng);

    // 11. Screen Flash (covers entire full-bleed viewport)
    if (eng.flash > 0.01) {
      ctx.fillStyle = eng.flashColor;
      ctx.globalAlpha = Math.min(0.65, eng.flash);
      ctx.fillRect(-400, -400, WORLD.W + 800, WORLD.H + 800);
      ctx.globalAlpha = 1;
    }

    // 12. Floating damages
    this.drawFloats(ctx, eng);

    // 13. Callout & Banner overlays
    this.drawCallout(ctx, eng);
    this.drawBanner(ctx, eng);

    ctx.restore();
  }

  drawFullBackground(ctx, eng) {
    const vw = this.viewW;
    const vh = this.viewH;
    const bgEntry = eng.quest ? this.loadImage(eng.quest.bg) : null;
    const scrollOff = eng.waveTrans && eng.waveTrans.stage === 'scroll' ? eng.waveTrans.progress * vh : 0;

    const tileDraw = (img, offY) => {
      const ir = img.width / img.height;
      const wr = vw / vh;
      let dw, dh, dx, dy;
      if (ir > wr) {
        dh = vh;
        dw = dh * ir;
        dx = (vw - dw) / 2;
        dy = 0;
      } else {
        dw = vw;
        dh = dw / ir;
        dx = 0;
        dy = (vh - dh) / 2;
      }
      ctx.drawImage(img, dx, dy + offY, dw, dh);
    };

    if (bgEntry && bgEntry.loaded) {
      const img = bgEntry.img;
      if (scrollOff > 0.5) {
        // True continuous vertical scroll — lands upright with zero flip pop!
        tileDraw(img, scrollOff);
        tileDraw(img, scrollOff - vh);
        // Soft atmospheric mist/seam blend right at the horizontal horizon line
        const seamGrad = ctx.createLinearGradient(0, scrollOff - 48, 0, scrollOff + 48);
        seamGrad.addColorStop(0, 'rgba(8, 12, 24, 0)');
        seamGrad.addColorStop(0.5, eng.waveTrans.nextIsBoss ? 'rgba(80, 12, 18, 0.72)' : 'rgba(10, 18, 32, 0.65)');
        seamGrad.addColorStop(1, 'rgba(8, 12, 24, 0)');
        ctx.fillStyle = seamGrad;
        ctx.fillRect(0, scrollOff - 48, vw, 96);
      } else {
        tileDraw(img, 0);
      }
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, vh);
      grad.addColorStop(0, '#141b36');
      grad.addColorStop(1, '#0c1021');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, vw, vh);
    }

    // Readability vignette (slightly darker on bright arenas like Stage 4)
    const isBright = eng.quest && (eng.quest.id === 4 || eng.quest.id === 1);
    const vig = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.25, vw / 2, vh / 2, Math.max(vw, vh) * 0.72);
    vig.addColorStop(0, isBright ? 'rgba(18, 22, 38, 0.20)' : 'rgba(8, 12, 24, 0.10)');
    vig.addColorStop(1, isBright ? 'rgba(10, 14, 28, 0.50)' : 'rgba(6, 8, 18, 0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, vw, vh);
  }

  drawSpeedLines(ctx, wt) {
    ctx.save();
    wt.speedLines.forEach((sl) => {
      const g = ctx.createLinearGradient(sl.x, sl.y - sl.len, sl.x, sl.y);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.7, wt.nextIsBoss ? `rgba(255,140,120,${sl.alpha})` : `rgba(180,255,235,${sl.alpha})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = sl.w;
      ctx.beginPath();
      ctx.moveTo(sl.x, sl.y - sl.len);
      ctx.lineTo(sl.x, sl.y);
      ctx.stroke();
    });
    ctx.restore();
  }

  drawArenaWalls(ctx, eng, dwList = eng.dwWalls, alphaScale = 1) {
    const w = WORLD.WALL;
    const x = w, y = w, rw = WORLD.W - w * 2, rh = WORLD.H - w * 2;
    const t = eng.ambientTime;

    // Subtle dark outer glass border & glowing inner frame
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.lineWidth = 7;
    ctx.strokeRect(x, y, rw, rh);
    ctx.strokeStyle = 'rgba(255, 226, 138, 0.65)';
    ctx.lineWidth = 2.8;
    ctx.strokeRect(x, y, rw, rh);

    // Corner gold bolts
    const corners = [[x, y], [x + rw, y], [x, y + rh], [x + rw, y + rh]];
    corners.forEach(([cx, cy]) => {
      ctx.fillStyle = '#ffda75';
      ctx.strokeStyle = '#4a3200';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // Damage Walls (blazing crimson hazard strips!)
    if (dwList && dwList.length > 0) {
      const pulse = (0.65 + 0.35 * Math.sin(t * 14)) * Math.min(1, alphaScale);
      dwList.forEach((side) => {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alphaScale));
        ctx.shadowColor = '#ff2a2a';
        ctx.shadowBlur = 16;
        ctx.strokeStyle = `rgba(255, 52, 42, ${pulse})`;
        ctx.lineWidth = 10;
        ctx.beginPath();
        if (side === 'left') { ctx.moveTo(x, y); ctx.lineTo(x, y + rh); }
        if (side === 'right') { ctx.moveTo(x + rw, y); ctx.lineTo(x + rw, y + rh); }
        if (side === 'top') { ctx.moveTo(x, y); ctx.lineTo(x + rw, y); }
        if (side === 'bottom') { ctx.moveTo(x, y + rh); ctx.lineTo(x + rw, y + rh); }
        ctx.stroke();

        // White hot electric core
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ffd5c8';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([12, 8]);
        ctx.lineDashOffset = -t * 75;
        ctx.stroke();
        ctx.restore();
      });
    }
    ctx.restore();
  }

  drawGravityBarriers(ctx, eng, gScale = 1) {
    const t = eng.ambientTime;
    eng.enemies.forEach((en) => {
      if (!en.alive || !en.gb) return;
      const rad = Math.max(4, en.gb * Math.max(0.01, gScale));
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0, gScale));
      ctx.translate(en.x, en.y);
      const grad = ctx.createRadialGradient(0, 0, en.r * 0.5, 0, 0, rad);
      grad.addColorStop(0, 'rgba(60, 200, 255, 0.04)');
      grad.addColorStop(0.76, 'rgba(40, 190, 255, 0.16)');
      grad.addColorStop(1, 'rgba(130, 235, 255, 0.36)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(110, 230, 255, 0.72)';
      ctx.lineWidth = 3;
      ctx.setLineDash([16, 12]);
      ctx.lineDashOffset = t * 28;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });
  }

  drawWarps(ctx, eng, gScale = 1) {
    eng.warps.forEach((w) => {
      ctx.save();
      ctx.translate(w.x, w.y);
      ctx.scale(Math.max(0.01, gScale), Math.max(0.01, gScale));
      ctx.rotate(w.rot);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, w.r + 8);
      grad.addColorStop(0, '#120026');
      grad.addColorStop(0.5, 'rgba(168, 70, 255, 0.75)');
      grad.addColorStop(1, 'rgba(168, 70, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, w.r + 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#e5b8ff';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(6, 0, w.r * 0.56, 0, Math.PI * 1.15);
        ctx.stroke();
      }
      ctx.fillStyle = '#090014';
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  drawMines(ctx, eng, gScale = 1) {
    eng.mines.forEach((m) => {
      const pulse = (1 + Math.sin(m.pulse) * 0.08) * Math.max(0.01, gScale);
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.scale(pulse, pulse);
      // Spikes
      ctx.fillStyle = '#333b4a';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((Math.PI * i) / 3);
        ctx.beginPath();
        ctx.moveTo(-4, -12);
        ctx.lineTo(0, -21);
        ctx.lineTo(4, -12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = m.cd <= 1 ? '#ff3d3d' : '#ffab00';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#241400';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#111';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(m.cd), 0, 1);
      ctx.restore();
    });
  }

  drawItems(ctx, eng) {
    eng.items.forEach((it) => {
      const by = Math.sin(it.bob) * 3;
      ctx.save();
      ctx.translate(it.x, it.y + by);
      // Glow base
      const gColor = it.type === 'heart' ? (it.tier === 3 ? '#ffe066' : '#ff6b9d') : it.type === 'sword' ? '#ff7d57' : it.type === 'boot' ? '#5cf2ff' : '#ffd54f';
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
      glow.addColorStop(0, gColor);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      if (it.type === 'heart') {
        const s = it.tier === 3 ? 1.25 : it.tier === 2 ? 1.05 : 0.85;
        ctx.scale(s, s);
        ctx.fillStyle = it.tier === 3 ? '#ffdf4d' : it.tier === 2 ? '#ff3366' : '#ff7aa2';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 10);
        ctx.bezierCurveTo(-16, -2, -14, -14, 0, -6);
        ctx.bezierCurveTo(14, -14, 16, -2, 0, 10);
        ctx.fill();
        ctx.stroke();
      } else if (it.type === 'sword') {
        ctx.rotate(-0.6);
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#a8220f';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -15);
        ctx.lineTo(5, 3);
        ctx.lineTo(-5, 3);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffd54f';
        ctx.fillRect(-8, 3, 16, 4);
        ctx.fillStyle = '#8b4513';
        ctx.fillRect(-2.5, 7, 5, 8);
      } else if (it.type === 'boot') {
        ctx.fillStyle = '#40e0ff';
        ctx.strokeStyle = '#084c61';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-6, -12);
        ctx.lineTo(4, -12);
        ctx.lineTo(4, 2);
        ctx.lineTo(13, 6);
        ctx.lineTo(13, 12);
        ctx.lineTo(-8, 12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = '#ffe066';
        ctx.strokeStyle = '#6d4c00';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#332200';
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(0, 0);
        ctx.lineTo(5, 3);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  drawEnemy(ctx, en, t, spawnScale = 1) {
    const el = ELEMENTS[en.element];
    const alpha = en.alive ? 1 : Math.max(0, en.dying / 0.45);
    const bobY = en.alive ? Math.sin(en.bob) * (en.kind === 'boss' ? 4 : 2.5) : 0;
    const sx = en.shake > 0 ? (Math.random() - 0.5) * en.shake : 0;
    const sy = en.shake > 0 ? (Math.random() - 0.5) * en.shake : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(en.x + sx, en.y + bobY + sy);

    if (!en.alive) {
      const s = 1 + (1 - alpha) * 0.4;
      ctx.scale(s, s);
    } else if (Math.abs(spawnScale - 1) > 0.001) {
      ctx.scale(spawnScale, spawnScale);
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, en.r * 0.82, en.r * 0.78, en.r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Boss sprite or procedural mob
    if (en.kind === 'boss' && en.bossImg) {
      const entry = this.loadImage(en.bossImg);
      if (entry && entry.loaded) {
        const size = en.r * 2.55;
        ctx.drawImage(entry.img, -size / 2, -size / 2 - 4, size, size);
      } else {
        this.drawMobBody(ctx, en, el);
      }
    } else {
      this.drawMobBody(ctx, en, el);
    }

    // Hit flash overlay
    if (en.flash > 0.05) {
      ctx.fillStyle = `rgba(255, 255, 255, ${en.flash * 0.58})`;
      ctx.beginPath();
      ctx.arc(0, 0, en.r * 0.96, 0, Math.PI * 2);
      ctx.fill();
    }

    // Weakpoint marker (rotating luminous diamond crystal!)
    if (en.alive && en.weakAngle !== null) {
      const wx = Math.cos(en.weakAngle) * (en.r * 0.72);
      const wy = Math.sin(en.weakAngle) * (en.r * 0.72);
      const wpPulse = 1 + 0.16 * Math.sin(t * 9) + en.weakTimer * 0.4;
      ctx.save();
      ctx.translate(wx, wy);
      ctx.scale(wpPulse, wpPulse);
      ctx.rotate(en.weakAngle + Math.PI * 0.5);
      ctx.shadowColor = '#ffe047';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#fff59d';
      ctx.strokeStyle = '#ff6d00';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(13, 0);
      ctx.lineTo(0, 14);
      ctx.lineTo(-13, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ff2a55';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Enemy HP bar (mobs & miniboss; main boss also has big bar at top HUD!)
    if (en.alive) {
      const bw = en.kind === 'boss' ? 112 : en.r * 1.9;
      const bh = en.kind === 'boss' ? 9 : 7;
      const by = -en.r - (en.kind === 'boss' ? 18 : 13);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(-bw / 2 - 1, by - 1, bw + 2, bh + 2);
      const dispPct = Math.max(0, Math.min(1, en.displayHp / en.maxHp));
      const hpPct = Math.max(0, Math.min(1, en.hp / en.maxHp));
      ctx.fillStyle = '#fff6b0';
      ctx.fillRect(-bw / 2, by, bw * dispPct, bh);
      ctx.fillStyle = en.kind === 'boss' ? '#ff3d57' : el.color;
      ctx.fillRect(-bw / 2, by, bw * hpPct, bh);

      // Turn countdown badge
      const bx = en.r * 0.72;
      const bby = en.r * 0.56;
      const urgent = en.cd <= 1;
      const badgeScale = urgent ? 1 + Math.sin(t * 10) * 0.1 : 1;
      ctx.save();
      ctx.translate(bx, bby);
      ctx.scale(badgeScale, badgeScale);
      ctx.fillStyle = urgent ? '#ff1744' : '#1f293d';
      ctx.strokeStyle = urgent ? '#ffe066' : '#d0dbe8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '900 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(en.cd), 0, 1);
      ctx.restore();
    }

    ctx.restore();
  }

  drawMobBody(ctx, en, el) {
    const r = en.r;
    const tinted = this.getTintedMob(en.kind, en.element);
    if (tinted) {
      // Soft elemental aura ring under mob for instant element readability
      const aura = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, r * 1.25);
      aura.addColorStop(0, el.glow);
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
      ctx.fill();

      const scaleFactor = en.kind === 'miniboss' ? 2.55 : en.kind === 'mage' ? 2.45 : en.kind === 'knight' ? 2.45 : 2.3;
      const size = r * scaleFactor;
      ctx.drawImage(tinted, -size / 2, -size / 2 - 2, size, size);
      return;
    }

    // Fallback simple body while loading
    const grad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.1, 0, 0, r);
    grad.addColorStop(0, el.light);
    grad.addColorStop(0.55, el.color);
    grad.addColorStop(1, el.dark);
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#101624';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  drawTrail(ctx, unit, color) {
    if (!unit.trail || unit.trail.length < 2) return;
    ctx.save();
    for (let i = 0; i < unit.trail.length; i++) {
      const tr = unit.trail[i];
      const frac = i / unit.trail.length;
      ctx.fillStyle = color;
      ctx.globalAlpha = Math.max(0, tr.a * frac * 0.42);
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, unit.r * (0.38 + frac * 0.52), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawAlly(ctx, ally, isActive, isSS, isClone, t) {
    const el = ELEMENTS[ally.hero.element];
    ctx.save();
    ctx.translate(ally.x, ally.y);
    if (isClone) ctx.globalAlpha = 0.65;

    // Active turn rotating magic ring
    if (isActive && !isClone) {
      ctx.save();
      ctx.rotate(t * 2.4);
      const auraR = ally.r + (isSS ? 16 : 11) + Math.sin(t * 8) * 2.5;
      ctx.strokeStyle = isSS ? '#ffe047' : el.light;
      ctx.lineWidth = isSS ? 4 : 3;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, auraR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (isSS) {
        const g = ctx.createRadialGradient(0, 0, ally.r * 0.4, 0, 0, ally.r + 22);
        g.addColorStop(0, 'rgba(255, 234, 0, 0.75)');
        g.addColorStop(0.55, 'rgba(255, 64, 129, 0.35)');
        g.addColorStop(1, 'rgba(255, 234, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, ally.r + 22, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, ally.r * 0.85, ally.r * 0.82, ally.r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ball base & clipped portrait
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, ally.r, 0, Math.PI * 2);
    ctx.clip();

    const bg = ctx.createRadialGradient(-6, -8, 4, 0, 0, ally.r);
    bg.addColorStop(0, el.light);
    bg.addColorStop(0.65, el.color);
    bg.addColorStop(1, el.dark);
    ctx.fillStyle = bg;
    ctx.fillRect(-ally.r, -ally.r, ally.r * 2, ally.r * 2);

    const entry = this.loadImage(ally.hero.img);
    if (entry && entry.loaded) {
      const s = ally.r * 2.15;
      ctx.drawImage(entry.img, -s / 2, -s / 2 + 2, s, s);
    }

    if (ally.flash > 0.05) {
      ctx.fillStyle = `rgba(255,255,255,${ally.flash * 0.75})`;
      ctx.fillRect(-ally.r, -ally.r, ally.r * 2, ally.r * 2);
    }
    ctx.restore();

    // Metallic rim ring
    ctx.strokeStyle = isSS ? '#ffe047' : isActive ? '#ffffff' : el.color;
    ctx.lineWidth = isActive ? 4 : 3;
    ctx.beginPath();
    ctx.arc(0, 0, ally.r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(15, 22, 38, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, ally.r + 2, 0, Math.PI * 2);
    ctx.stroke();

    // Top specular gloss
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.ellipse(-6, -ally.r * 0.56, 8, 4, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Shot type mini badge (bounce / pierce)
    if (!isClone) {
      const isPierce = ally.hero.shotType === 'pierce';
      ctx.save();
      ctx.translate(-ally.r * 0.72, ally.r * 0.72);
      ctx.fillStyle = isPierce ? '#1976d2' : '#d84315';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(isPierce ? '貫' : '反', 0, 0.5);
      ctx.restore();

      // Buff badges
      if (ally.atkBuffTurns > 0) {
        ctx.fillStyle = '#ff6d3f';
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ally.r * 0.76, -ally.r * 0.7, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (ally.minesHeld > 0) {
        ctx.fillStyle = '#ffd54f';
        ctx.strokeStyle = '#4a3200';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ally.r * 0.78, ally.r * 0.68, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#111';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(ally.minesHeld), ally.r * 0.78, ally.r * 0.68 + 0.5);
      }

      // Active GO marker
      if (isActive && !ally.vx && !ally.vy) {
        const bob = Math.sin(t * 7) * 3;
        ctx.fillStyle = isSS ? '#ffe047' : '#fff';
        ctx.strokeStyle = '#10182b';
        ctx.lineWidth = 2.5;
        ctx.font = '900 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeText(isSS ? 'SS OK!' : '▼ GO', 0, -ally.r - 12 + bob);
        ctx.fillText(isSS ? 'SS OK!' : '▼ GO', 0, -ally.r - 12 + bob);
      }
    }

    ctx.restore();
  }

  drawAimGuide(ctx, eng) {
    const active = eng.allies[eng.activeIdx];
    if (!active) return;

    const p = eng.aimPower;
    const dx = eng.aimDir.x;
    const dy = eng.aimDir.y;
    const col = eng.ssArmed ? '#ffe047' : p > 0.78 ? '#ff5733' : p > 0.45 ? '#ffd54f' : '#6bff9f';

    // Pull rubber-band line from pointer anchor
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(eng.aimStart.x, eng.aimStart.y);
    ctx.lineTo(eng.aimCur.x, eng.aimCur.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(eng.aimStart.x, eng.aimStart.y, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.arc(eng.aimCur.x, eng.aimCur.y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Predictive trajectory (1 wall bounce for bounce heroes!)
    const isPierce = active.hero.shotType === 'pierce' || (eng.ssArmed && active.hero.ss.type === 'weak_pierce');
    const maxLen = 180 + p * 260;
    const pts = [{ x: active.x, y: active.y }];
    let cx = active.x, cy = active.y;
    let vx = dx, vy = dy;
    let rem = maxLen;
    let bounces = 0;
    const minX = WORLD.WALL + active.r, maxX = WORLD.W - WORLD.WALL - active.r;
    const minY = WORLD.WALL + active.r, maxY = WORLD.H - WORLD.WALL - active.r;
    const step = 8;

    while (rem > 0 && bounces <= 1) {
      cx += vx * step;
      cy += vy * step;
      rem -= step;
      let hitWall = false;
      if (cx < minX) { cx = minX; vx = Math.abs(vx); hitWall = true; }
      else if (cx > maxX) { cx = maxX; vx = -Math.abs(vx); hitWall = true; }
      if (cy < minY) { cy = minY; vy = Math.abs(vy); hitWall = true; }
      else if (cy > maxY) { cy = maxY; vy = -Math.abs(vy); hitWall = true; }

      if (!isPierce) {
        const hitEn = eng.enemies.find((e) => e.alive && Math.hypot(cx - e.x, cy - e.y) < active.r + e.r);
        if (hitEn) {
          pts.push({ x: cx, y: cy });
          if (bounces === 0) {
            const d = Math.hypot(cx - hitEn.x, cy - hitEn.y) || 1;
            const nx = (cx - hitEn.x) / d, ny = (cy - hitEn.y) / d;
            const dot = vx * nx + vy * ny;
            vx -= 2 * dot * nx;
            vy -= 2 * dot * ny;
            bounces++;
            rem = Math.min(rem, 110);
            continue;
          }
          break;
        }
      }
      pts.push({ x: cx, y: cy });
      if (hitWall) {
        bounces++;
        rem = Math.min(rem, 120);
      }
    }

    // Thick glowing guide line
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    pts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.stroke();

    ctx.strokeStyle = col;
    ctx.lineWidth = 5;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -eng.ambientTime * 68;
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrowhead at end
    if (pts.length >= 2) {
      const a = pts[pts.length - 2], b = pts[pts.length - 1];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      ctx.fillStyle = col;
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -9);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  drawProjectiles(ctx, eng) {
    eng.projectiles.forEach((p) => {
      if (p.delay > 0) return;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    });
  }

  drawBeams(ctx, eng) {
    eng.beams.forEach((b) => {
      const ratio = Math.max(0, b.life / b.maxLife);
      ctx.save();
      ctx.globalAlpha = Math.min(1, ratio * 1.4);
      ctx.lineCap = 'round';
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 22;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width * (0.45 + ratio * 0.55);
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = b.width * 0.42 * ratio;
      ctx.stroke();
      ctx.restore();
    });
  }

  drawRings(ctx, eng) {
    eng.rings.forEach((r) => {
      const p = 1 - r.life / r.maxLife;
      const rad = r.r1 + (r.r2 - r.r1) * p;
      ctx.save();
      ctx.globalAlpha = Math.max(0, (1 - p) * 0.85);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 6 * (1 - p) + 1.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });
  }

  drawParticles(ctx, eng) {
    eng.particles.forEach((p) => {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * a + 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  drawFloats(ctx, eng) {
    eng.floats.forEach((f) => {
      const a = Math.min(1, (f.life / f.maxLife) * 2.1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${f.size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = 'rgba(8, 10, 20, 0.92)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    });
  }

  drawCallout(ctx, eng) {
    if (!eng.callout) return;
    const c = eng.callout;
    const p = 1 - c.life / c.maxLife;
    const alpha = p < 0.15 ? p / 0.15 : p > 0.78 ? (1 - p) / 0.22 : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    const y = 78;
    ctx.fillStyle = 'rgba(8, 12, 26, 0.86)';
    ctx.fillRect(28, y - 18, WORLD.W - 56, 36);
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(28, y - 18, WORLD.W - 56, 36);
    ctx.fillStyle = c.color;
    ctx.font = '900 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.text, WORLD.W / 2, y + 1);
    ctx.restore();
  }

  drawBanner(ctx, eng) {
    if (!eng.banner) return;
    const b = eng.banner;
    const p = 1 - b.life / b.maxLife;
    const scale = p < 0.15 ? 0.65 + (p / 0.15) * 0.42 : p < 0.24 ? 1.07 - ((p - 0.15) / 0.09) * 0.07 : 1;
    const alpha = p > 0.8 ? (1 - p) / 0.2 : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(WORLD.W / 2, WORLD.H * 0.46);
    ctx.scale(scale, scale);

    ctx.fillStyle = 'rgba(6, 10, 22, 0.82)';
    ctx.fillRect(-WORLD.W, -44, WORLD.W * 2, 88);
    ctx.fillStyle = b.color;
    ctx.fillRect(-WORLD.W, -44, WORLD.W * 2, 4);
    ctx.fillRect(-WORLD.W, 40, WORLD.W * 2, 4);

    ctx.font = '900 38px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#090d1a';
    ctx.strokeText(b.text, 0, -6);
    ctx.fillStyle = b.color;
    ctx.fillText(b.text, 0, -6);

    if (b.sub) {
      ctx.font = '800 16px sans-serif';
      ctx.strokeText(b.sub, 0, 24);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(b.sub, 0, 24);
    }
    ctx.restore();
  }
}
