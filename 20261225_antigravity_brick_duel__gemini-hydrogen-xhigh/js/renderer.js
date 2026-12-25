// BRICK DUEL — Crisp DPR Canvas Renderer (Main Arena + Mini Opponent Boards + Title BG)
(function (global) {
  'use strict';

  const B = global.BREAKOUT;

  const PLAYER_COLORS = [
    '#00e5ff', // 0: Electric Cyan
    '#ffab00', // 1: Solar Amber
    '#00e676', // 2: Emerald Volt
    '#ff3d71', // 3: Crimson Strike
    '#a855f7', // 4: Neon Violet
    '#38bdf8', // 5: Sky Pulse
    '#fb7185', // 6: Coral Flare
    '#facc15', // 7: Gold Spark
  ];

  const BRICK_PALETTE = {
    a: { fill: '#0ea5e9', glow: '#38bdf8', edge: '#bae6fd' },
    b: { fill: '#10b981', glow: '#34d399', edge: '#a7f3d0' },
    c: { fill: '#f59e0b', glow: '#fbbf24', edge: '#fde68a' },
    d: { fill: '#ec4899', glow: '#f472b6', edge: '#fbcfe8' },
    e: { fill: '#6366f1', glow: '#818cf8', edge: '#c7d2fe' },
    '2': { fill: '#334155', glow: '#38bdf8', edge: '#94a3b8' },
    '3': { fill: '#4c1d95', glow: '#c084fc', edge: '#e9d5ff' },
    G: { fill: '#d97706', glow: '#fde047', edge: '#fef08a' },
    B: { fill: '#dc2626', glow: '#fb7185', edge: '#fecdd3' },
    A: { fill: '#475569', glow: '#94a3b8', edge: '#cbd5e1' },
    F: { fill: '#0891b2', glow: '#67e8f9', edge: '#cffafe' },
  };

  const POWER_STYLE = {
    MULTI: { color: '#00e5ff', label: '×3' },
    WIDE: { color: '#00e676', label: '↔' },
    PIERCE: { color: '#ff7043', label: '🔥' },
    LASER: { color: '#ff3d71', label: '⚡' },
    SHIELD: { color: '#60a5fa', label: '🛡' },
  };

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  class ArenaRenderer {
    constructor(canvas, wrap) {
      this.canvas = canvas;
      this.wrap = wrap;
      this.ctx = canvas.getContext('2d');
      this.dpr = 1;
      this.particles = [];
      this.rings = [];
      this.popups = [];
      this.shake = 0;
      this.flashAlpha = 0;
      this.flashColor = '#ffffff';
      this.resize();
    }

    resize() {
      if (!this.canvas || !this.wrap) return;
      const rect = this.wrap.getBoundingClientRect();
      const maxW = Math.max(180, rect.width);
      const maxH = Math.max(200, rect.height);
      const targetRatio = B.WIDTH / B.HEIGHT;
      let cssW = maxW;
      let cssH = cssW / targetRatio;
      if (cssH > maxH) {
        cssH = maxH;
        cssW = cssH * targetRatio;
      }
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pxW = Math.max(1, Math.round(cssW * this.dpr));
      const pxH = Math.max(1, Math.round(cssH * this.dpr));
      if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
        this.canvas.width = pxW;
        this.canvas.height = pxH;
      }
      this.canvas.style.width = Math.floor(cssW) + 'px';
      this.canvas.style.height = Math.floor(cssH) + 'px';
    }

    addShake(amt) {
      this.shake = Math.min(11, Math.max(this.shake, amt));
    }

    addFlash(color, alpha) {
      this.flashColor = color || '#fff';
      this.flashAlpha = Math.max(this.flashAlpha, alpha || 0.28);
    }

    spawnBurst(x, y, color, count) {
      const n = count || 10;
      for (let i = 0; i < n; i++) {
        if (this.particles.length >= 160) break;
        const ang = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.5;
        const spd = 60 + Math.random() * 170;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0.32 + Math.random() * 0.26,
          maxLife: 0.58,
          size: 2 + Math.random() * 2.8,
          color: color || '#00e5ff',
        });
      }
    }

    spawnRing(x, y, color, maxR) {
      if (this.rings.length >= 16) return;
      this.rings.push({
        x,
        y,
        r: 4,
        maxR: maxR || 48,
        life: 0.34,
        maxLife: 0.34,
        color: color || '#ff5252',
      });
    }

    spawnPopup(x, y, text, color) {
      if (this.popups.length >= 14) this.popups.shift();
      this.popups.push({
        x,
        y,
        vy: -36,
        text,
        color: color || '#ffffff',
        life: 0.8,
        maxLife: 0.8,
      });
    }

    clearFx() {
      this.particles.length = 0;
      this.rings.length = 0;
      this.popups.length = 0;
      this.shake = 0;
      this.flashAlpha = 0;
    }

    stepFx(dt) {
      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);
      if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.8);

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 240 * dt;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const rg = this.rings[i];
        rg.life -= dt;
        const prog = 1 - Math.max(0, rg.life / rg.maxLife);
        rg.r = 4 + (rg.maxR - 4) * prog;
        if (rg.life <= 0) this.rings.splice(i, 1);
      }
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pp = this.popups[i];
        pp.y += pp.vy * dt;
        pp.life -= dt;
        if (pp.life <= 0) this.popups.splice(i, 1);
      }
    }

    render(engine, accentIdx, nowMs) {
      const ctx = this.ctx;
      if (!ctx) return;
      const scaleX = this.canvas.width / B.WIDTH;
      const scaleY = this.canvas.height / B.HEIGHT;
      const accent = PLAYER_COLORS[accentIdx % PLAYER_COLORS.length] || '#00e5ff';

      ctx.save();
      ctx.scale(scaleX, scaleY);

      if (this.shake > 0.2) {
        ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
      }

      // Arena dark obsidian background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, B.HEIGHT);
      bgGrad.addColorStop(0, '#09111e');
      bgGrad.addColorStop(0.65, '#0c1526');
      bgGrad.addColorStop(1, '#111a2e');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, B.WIDTH, B.HEIGHT);

      // Subtle architectural grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.05)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = 30; gx < B.WIDTH; gx += 30) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, B.HEIGHT);
      }
      for (let gy = 30; gy < B.HEIGHT; gy += 30) {
        ctx.moveTo(0, gy);
        ctx.lineTo(B.WIDTH, gy);
      }
      ctx.stroke();

      // Arena border frame
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 2, B.WIDTH - 4, B.HEIGHT - 4);

      if (!engine) {
        ctx.restore();
        return;
      }

      // Wave indicator subtle watermark
      ctx.fillStyle = 'rgba(226, 232, 240, 0.13)';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`WAVE ${engine.wave}`, 12, 22);
      ctx.textAlign = 'right';
      ctx.fillText(`LEFT ${engine.remainingBricksCount()}`, B.WIDTH - 12, 22);

      // Danger breach line
      let lowestRow = -1;
      for (let idx = B.GRID_LEN - 1; idx >= 0; idx--) {
        if (engine.grid[idx] !== '.' && engine.hpGrid[idx] > 0) {
          lowestRow = Math.floor(idx / B.COLS);
          break;
        }
      }
      const dangerHot = lowestRow >= B.MAX_ROWS - 3;
      ctx.save();
      ctx.strokeStyle = dangerHot
        ? `rgba(255, 61, 113, ${0.45 + 0.35 * Math.sin(nowMs * 0.01)})`
        : 'rgba(255, 61, 113, 0.18)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = dangerHot ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(6, B.DANGER_Y + 2);
      ctx.lineTo(B.WIDTH - 6, B.DANGER_Y + 2);
      ctx.stroke();
      ctx.restore();

      // Bricks
      for (let idx = 0; idx < B.GRID_LEN; idx++) {
        const ch = engine.grid[idx];
        if (ch === '.' || engine.hpGrid[idx] <= 0) continue;
        const r = B.brickRect(idx);
        const pal = BRICK_PALETTE[ch] || BRICK_PALETTE.a;
        const flash = engine.flashGrid[idx];

        roundRectPath(ctx, r.x, r.y, r.w, r.h, 4);
        ctx.fillStyle = pal.fill;
        ctx.fill();

        // Top gloss bevel
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(r.x + 2, r.y + 1.5, r.w - 4, 3);

        // Border
        ctx.strokeStyle = pal.edge;
        ctx.lineWidth = ch === 'G' || ch === 'B' ? 1.5 : 0.9;
        ctx.stroke();

        // Special glyphs / armor cracks
        if (ch === 'B') {
          ctx.fillStyle = '#fff5f5';
          ctx.font = '800 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✹', r.x + r.w / 2, r.y + r.h / 2 + 0.5);
        } else if (ch === 'G') {
          ctx.fillStyle = '#fef9c3';
          ctx.font = '800 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('★', r.x + r.w / 2, r.y + r.h / 2 + 0.5);
        } else if (ch === 'A' || ch === '2' || ch === '3') {
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.font = '700 9px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(engine.hpGrid[idx]), r.x + r.w / 2, r.y + r.h / 2 + 0.5);
        } else if (ch === 'F') {
          ctx.fillStyle = 'rgba(236, 254, 255, 0.85)';
          ctx.font = '700 9px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('❄', r.x + r.w / 2, r.y + r.h / 2 + 0.5);
        }

        if (flash > 0.02) {
          roundRectPath(ctx, r.x, r.y, r.w, r.h, 4);
          ctx.fillStyle = `rgba(255,255,255,${flash * 0.72})`;
          ctx.fill();
        }
      }

      // Incoming Threat edge pulse
      if (engine.incoming.length > 0) {
        const pulse = 0.25 + 0.2 * Math.sin(nowMs * 0.015);
        ctx.fillStyle = `rgba(255, 61, 113, ${pulse})`;
        ctx.fillRect(0, 0, 5, B.HEIGHT);
        ctx.fillRect(B.WIDTH - 5, 0, 5, B.HEIGHT);
      }

      // Floor Shield Barrier
      if (engine.powers.shield > 0) {
        const blink = engine.powers.shield < 2.5 ? (0.4 + 0.5 * Math.sin(nowMs * 0.02)) : 0.88;
        ctx.save();
        ctx.strokeStyle = `rgba(96, 165, 250, ${blink})`;
        ctx.lineWidth = 4;
        ctx.shadowColor = '#60a5fa';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.moveTo(10, B.SHIELD_Y);
        ctx.lineTo(B.WIDTH - 10, B.SHIELD_Y);
        ctx.stroke();
        ctx.restore();
      }

      // Lasers
      if (engine.lasers.length > 0) {
        ctx.save();
        ctx.fillStyle = '#ff3d71';
        ctx.shadowColor = '#ff3d71';
        ctx.shadowBlur = 8;
        for (const l of engine.lasers) {
          ctx.fillRect(l.x - 1.5, l.y - 8, 3, 14);
        }
        ctx.restore();
      }

      // Power-up capsules
      for (const cap of engine.capsules) {
        const st = POWER_STYLE[cap.type] || POWER_STYLE.MULTI;
        ctx.save();
        roundRectPath(ctx, cap.x - 14, cap.y - 8, 28, 16, 8);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.strokeStyle = st.color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.font = '800 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(st.label, cap.x, cap.y + 0.5);
        ctx.restore();
      }

      // Smash Pulse shockwave arc
      if (engine.smashWaveTimer > 0) {
        const alpha = Math.min(1, engine.smashWaveTimer / 0.18);
        ctx.save();
        ctx.strokeStyle = `rgba(0, 229, 255, ${alpha})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(engine.paddleX, engine.smashWaveY + 18, engine.paddleW * 0.65, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
        ctx.restore();
      }

      // Paddle
      const px = engine.paddleX - engine.paddleW / 2;
      const py = B.PADDLE_Y;
      const pCol = engine.powers.narrow > 0
        ? '#fb7185'
        : engine.powers.wide > 0
          ? '#00e676'
          : accent;

      ctx.save();
      if (engine.mercyTimer > 0 && Math.floor(nowMs / 80) % 2 === 0) {
        ctx.globalAlpha = 0.55;
      }
      ctx.shadowColor = pCol;
      ctx.shadowBlur = 12;
      roundRectPath(ctx, px, py, engine.paddleW, B.PADDLE_H, 6);
      ctx.fillStyle = pCol;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, px + 8, py + 2, Math.max(10, engine.paddleW - 16), 3.5, 2);
      ctx.fill();
      // Laser pods on paddle edges
      if (engine.powers.laser > 0) {
        ctx.fillStyle = '#ff3d71';
        ctx.fillRect(px + 4, py - 5, 4, 6);
        ctx.fillRect(px + engine.paddleW - 8, py - 5, 4, 6);
      }
      ctx.restore();

      // Ball trails & Balls
      for (const b of engine.balls) {
        const hot = engine.powers.pierce > 0 || b.smashBoost > 0;
        const ballColor = hot ? '#ff9100' : '#f8fafc';

        if (b.docked) {
          // Dotted launch aim guide
          ctx.save();
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.55)';
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(b.x + Math.cos(b.aimAngle) * 56, b.y + Math.sin(b.aimAngle) * 56);
          ctx.stroke();
          ctx.restore();
        } else {
          for (let ti = 0; ti < b.trail.length; ti++) {
            const tp = b.trail[ti];
            const ratio = (ti + 1) / (b.trail.length + 1);
            ctx.beginPath();
            ctx.arc(tp.x, tp.y, B.BALL_R * (0.4 + 0.5 * ratio), 0, Math.PI * 2);
            ctx.fillStyle = hot
              ? `rgba(255, 145, 0, ${ratio * 0.45})`
              : `rgba(0, 229, 255, ${ratio * 0.35})`;
            ctx.fill();
          }
        }

        ctx.save();
        ctx.shadowColor = hot ? '#ff6d00' : '#00e5ff';
        ctx.shadowBlur = hot ? 14 : 9;
        ctx.beginPath();
        ctx.arc(b.x, b.y, B.BALL_R, 0, Math.PI * 2);
        ctx.fillStyle = ballColor;
        ctx.fill();
        ctx.restore();
      }

      // Shockwave rings
      for (const rg of this.rings) {
        const a = Math.max(0, rg.life / rg.maxLife);
        ctx.save();
        ctx.strokeStyle = rg.color;
        ctx.globalAlpha = a;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Particles
      for (const p of this.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        ctx.restore();
      }

      // Floating score / combo popups
      for (const pp of this.popups) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (pp.life / pp.maxLife) * 1.4);
        ctx.fillStyle = pp.color;
        ctx.font = '800 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(pp.text, pp.x, pp.y);
        ctx.restore();
      }

      // Screen hit flash
      if (this.flashAlpha > 0.01) {
        ctx.fillStyle = this.flashColor;
        ctx.globalAlpha = this.flashAlpha;
        ctx.fillRect(0, 0, B.WIDTH, B.HEIGHT);
      }

      // KO overlay inside own arena if spectating
      if (!engine.alive) {
        ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
        ctx.fillRect(0, 0, B.WIDTH, B.HEIGHT);
        ctx.fillStyle = '#ff3d71';
        ctx.font = '900 28px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('K.O.', B.WIDTH / 2, B.HEIGHT / 2 - 6);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.fillText('決着まで観戦中…', B.WIDTH / 2, B.HEIGHT / 2 + 20);
      }

      ctx.restore();
    }
  }

  function drawMiniBoard(canvas, playerSnap, isTarget) {
    if (!canvas || !playerSnap) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const accent = PLAYER_COLORS[(playerSnap.color || 0) % PLAYER_COLORS.length];

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#09111e';
    ctx.fillRect(0, 0, w, h);

    // Bricks from 140-char grid
    const grid = playerSnap.grid;
    if (typeof grid === 'string' && grid.length === B.GRID_LEN) {
      const sx = w / B.WIDTH;
      const sy = h / B.HEIGHT;
      for (let idx = 0; idx < B.GRID_LEN; idx++) {
        const ch = grid[idx];
        if (ch === '.') continue;
        const r = B.brickRect(idx);
        const pal = BRICK_PALETTE[ch] || BRICK_PALETTE.a;
        ctx.fillStyle = pal.fill;
        ctx.fillRect(r.x * sx, r.y * sy, Math.max(2, r.w * sx), Math.max(2, r.h * sy));
      }
    }

    // Interpolated paddle
    const px = Math.max(0.1, Math.min(0.9, playerSnap.drawPx ?? 0.5)) * w;
    const pw = Math.max(12, w * 0.22);
    ctx.fillStyle = accent;
    ctx.fillRect(px - pw / 2, h - 10, pw, 3.5);

    // Interpolated ball
    if (playerSnap.al !== false) {
      const bx = Math.max(0.03, Math.min(0.97, playerSnap.drawBx ?? 0.5)) * w;
      const by = Math.max(0.03, Math.min(0.95, playerSnap.drawBy ?? 0.7)) * h;
      ctx.beginPath();
      ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(7, 11, 20, 0.7)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ff3d71';
      ctx.font = '900 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('KO', w / 2, h / 2);
    }

    if (isTarget) {
      ctx.strokeStyle = '#ff3d71';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, w - 2, h - 2);
    }
  }

  class TitleBgRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.bricks = [];
      this.ball = { x: 180, y: 260, vx: 135, vy: -155 };
      for (let i = 0; i < 24; i++) {
        const palKeys = ['a', 'b', 'c', 'd', 'e'];
        this.bricks.push({
          x: 24 + (i % 6) * 56,
          y: 44 + Math.floor(i / 6) * 26,
          w: 48,
          h: 18,
          color: BRICK_PALETTE[palKeys[i % palKeys.length]].fill,
          alpha: 0.28 + (i % 3) * 0.12,
        });
      }
    }

    resize() {
      if (!this.canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.max(320, window.innerWidth);
      const h = Math.max(320, window.innerHeight);
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }

    render(dt) {
      if (!this.ctx || !this.canvas) return;
      const ctx = this.ctx;
      const w = this.canvas.width;
      const h = this.canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.scale(w / 380, h / 640);
      this.ball.x += this.ball.vx * dt;
      this.ball.y += this.ball.vy * dt;
      if (this.ball.x < 12 || this.ball.x > 368) this.ball.vx *= -1;
      if (this.ball.y < 12 || this.ball.y > 628) this.ball.vy *= -1;

      for (const br of this.bricks) {
        ctx.fillStyle = br.color;
        ctx.globalAlpha = br.alpha;
        roundRectPath(ctx, br.x, br.y, br.w, br.h, 4);
        ctx.fill();
      }
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#00e5ff';
      ctx.beginPath();
      ctx.arc(this.ball.x, this.ball.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  global.RENDERER = {
    PLAYER_COLORS,
    BRICK_PALETTE,
    POWER_STYLE,
    ArenaRenderer,
    TitleBgRenderer,
    drawMiniBoard,
  };
})(window);
