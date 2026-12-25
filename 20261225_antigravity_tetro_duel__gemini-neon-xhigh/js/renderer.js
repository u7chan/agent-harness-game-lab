// High-DPI Arcade Canvas Renderer for TETRO DUEL.
// Draws main board, beveled jewel blocks, ghost piece, garbage warning bar,
// hard-drop light beams, line-clear shatter particles, floating callouts,
// Hold/Next previews, remote opponent live boards, and flying attack lasers!
(function (global) {
  'use strict';

  const PIECE_PALETTE = {
    I: { fill: '#1fe8ff', hi: '#9ef9ff', lo: '#097592', glow: 'rgba(31,232,255,0.45)' },
    O: { fill: '#ffd836', hi: '#fff3a1', lo: '#a67404', glow: 'rgba(255,216,54,0.45)' },
    T: { fill: '#c652ff', hi: '#ebb3ff', lo: '#6a18a8', glow: 'rgba(198,82,255,0.48)' },
    S: { fill: '#2ee87c', hi: '#a3ffc6', lo: '#0d7a3c', glow: 'rgba(46,232,124,0.45)' },
    Z: { fill: '#ff4268', hi: '#ffa3b5', lo: '#9e1330', glow: 'rgba(255,66,104,0.48)' },
    J: { fill: '#3b82ff', hi: '#a1c6ff', lo: '#173fa6', glow: 'rgba(59,130,255,0.45)' },
    L: { fill: '#ff912b', hi: '#ffcb94', lo: '#a64a06', glow: 'rgba(255,145,43,0.45)' },
    G: { fill: '#6c7a96', hi: '#9aa8c7', lo: '#3c455c', glow: 'rgba(130,145,175,0.3)' },
  };

  const PLAYER_COLORS = [
    '#22e6ff', '#ff4769', '#ffd633', '#38ef7d',
    '#c44dff', '#ff8c2e', '#3b82ff', '#ff66cc',
  ];

  function drawJewelCell(ctx, x, y, size, type, alpha = 1, shimmer = 0) {
    const pal = PIECE_PALETTE[type] || PIECE_PALETTE.G;
    const pad = Math.max(0.5, size * 0.04);
    const rx = x + pad;
    const ry = y + pad;
    const rw = size - pad * 2;
    const rh = size - pad * 2;
    const bev = Math.max(2, size * 0.16);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Base fill
    ctx.fillStyle = pal.fill;
    ctx.fillRect(rx, ry, rw, rh);

    // Top + left bright bevel
    ctx.fillStyle = pal.hi;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + rw, ry);
    ctx.lineTo(rx + rw - bev, ry + bev);
    ctx.lineTo(rx + bev, ry + bev);
    ctx.lineTo(rx + bev, ry + rh - bev);
    ctx.lineTo(rx, ry + rh);
    ctx.closePath();
    ctx.fill();

    // Bottom + right deep bevel
    ctx.fillStyle = pal.lo;
    ctx.beginPath();
    ctx.moveTo(rx + rw, ry);
    ctx.lineTo(rx + rw, ry + rh);
    ctx.lineTo(rx, ry + rh);
    ctx.lineTo(rx + bev, ry + rh - bev);
    ctx.lineTo(rx + rw - bev, ry + rh - bev);
    ctx.lineTo(rx + rw - bev, ry + bev);
    ctx.closePath();
    ctx.fill();

    // Inner specular sheen
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(rx + bev, ry + bev, Math.max(1, rw - bev * 2), Math.max(1, (rh - bev * 2) * 0.34));

    // Garbage subtle rivet mark so it is unmistakable
    if (type === 'G' && size >= 10) {
      ctx.fillStyle = 'rgba(10,16,32,0.38)';
      const r = Math.max(1.5, size * 0.14);
      ctx.fillRect(rx + rw * 0.5 - r, ry + rh * 0.5 - r, r * 2, r * 2);
    }

    // Lock delay pulse overlay
    if (shimmer > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${(shimmer * 0.42).toFixed(3)})`;
      ctx.fillRect(rx, ry, rw, rh);
    }

    ctx.restore();
  }

  function drawMiniPiece(canvas, type, dimmed = false) {
    if (!canvas) return;
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(48, Math.round(rect.width || canvas.width || 64));
    const h = Math.max(40, Math.round(rect.height || canvas.height || 52));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    if (!type || !global.TETRIS.SHAPES[type]) {
      ctx.restore();
      return;
    }

    const cells = global.TETRIS.SHAPES[type][0];
    let minX = 9, maxX = -9, minY = 9, maxY = -9;
    for (const [cx, cy] of cells) {
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
    }
    const cols = maxX - minX + 1;
    const rows = maxY - minY + 1;
    const cell = Math.floor(Math.min((w - 10) / Math.max(cols, 3), (h - 8) / Math.max(rows, 2.2)));
    const ox = (w - cols * cell) * 0.5 - minX * cell;
    const oy = (h - rows * cell) * 0.5 - minY * cell;

    for (const [cx, cy] of cells) {
      drawJewelCell(ctx, ox + cx * cell, oy + cy * cell, cell, type, dimmed ? 0.36 : 1);
    }
    ctx.restore();
  }

  function drawNextQueue(canvas, queue) {
    if (!canvas) return;
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(54, Math.round(rect.width || 64));
    const slotCount = 4;
    const slotH = Math.max(30, Math.min(44, Math.round(w * 0.58)));
    const h = slotCount * slotH;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    for (let idx = 0; idx < slotCount; idx++) {
      const type = queue && queue[idx];
      if (!type || !global.TETRIS.SHAPES[type]) continue;
      const cells = global.TETRIS.SHAPES[type][0];
      let minX = 9, maxX = -9, minY = 9, maxY = -9;
      for (const [cx, cy] of cells) {
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
      }
      const cols = maxX - minX + 1;
      const rows = maxY - minY + 1;
      const scale = idx === 0 ? 1 : 0.84;
      const cell = Math.floor(Math.min((w - 10) / 4.2, (slotH - 6) / 2.3) * scale);
      const ox = (w - cols * cell) * 0.5 - minX * cell;
      const oy = idx * slotH + (slotH - rows * cell) * 0.5 - minY * cell;
      const alpha = idx === 0 ? 1 : 0.82 - idx * 0.1;
      for (const [cx, cy] of cells) {
        drawJewelCell(ctx, ox + cx * cell, oy + cy * cell, cell, type, alpha);
      }
      if (idx === 0) {
        ctx.fillStyle = 'rgba(34,230,255,0.16)';
        ctx.fillRect(6, slotH - 1, w - 12, 1);
      }
    }
    ctx.restore();
  }

  function drawRemoteBoard(canvas, remote, accentColor) {
    if (!canvas || !remote) return;
    const { COLS, VISIBLE_ROWS, SHAPES } = global.TETRIS;
    const cell = 8;
    const barW = 4;
    const w = barW + COLS * cell;
    const h = VISIBLE_ROWS * cell;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#060a16';
    ctx.fillRect(0, 0, w, h);

    // Garbage bar on left
    ctx.fillStyle = '#111a33';
    ctx.fillRect(0, 0, barW - 1, h);
    const gLines = Math.min(VISIBLE_ROWS, remote.g || 0);
    if (gLines > 0) {
      ctx.fillStyle = gLines >= 4 ? '#ff3b5c' : '#ffb82e';
      ctx.fillRect(0, h - gLines * cell, barW - 1, gLines * cell);
    }

    // Board cells
    const str = remote.b || '';
    for (let y = 0; y < VISIBLE_ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const ch = str[y * COLS + x];
        if (ch && ch !== '.') {
          const pal = PIECE_PALETTE[ch] || PIECE_PALETTE.G;
          ctx.fillStyle = pal.fill;
          ctx.fillRect(barW + x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);
          ctx.fillStyle = pal.hi;
          ctx.fillRect(barW + x * cell + 0.5, y * cell + 0.5, cell - 1, 1.5);
        }
      }
    }

    // Active piece (interpolated Y)
    if (remote.al && remote.a && SHAPES[remote.a.t]) {
      const pal = PIECE_PALETTE[remote.a.t];
      const cells = SHAPES[remote.a.t][remote.a.r & 3];
      const ry = Number.isFinite(remote.drawY) ? remote.drawY : remote.a.y;
      ctx.fillStyle = pal.fill;
      for (const [dx, dy] of cells) {
        const cx = remote.a.x + dx;
        const cy = ry + dy;
        if (cx >= 0 && cx < COLS && cy >= -1 && cy < VISIBLE_ROWS) {
          ctx.fillRect(barW + cx * cell + 0.5, cy * cell + 0.5, cell - 1, cell - 1);
        }
      }
    }

    // KO overlay
    if (!remote.al) {
      ctx.fillStyle = 'rgba(10, 4, 14, 0.56)';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ff4769';
      ctx.font = '900 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('K.O.', w * 0.5, h * 0.5);
    }

    // Subtle accent top line
    if (accentColor) {
      ctx.fillStyle = accentColor;
      ctx.fillRect(barW, 0, COLS * cell, 2);
    }
  }

  class ArenaRenderer {
    constructor(boardCanvas, boardWrap, fxCanvas) {
      this.canvas = boardCanvas;
      this.wrap = boardWrap;
      this.fxCanvas = fxCanvas;
      this.cell = 22;
      this.barW = 8;
      this.cssW = 228;
      this.cssH = 440;

      // Juice FX state
      this.particles = [];
      this.trails = [];
      this.flashes = [];
      this.callouts = [];
      this.beams = [];
      this.bumpY = 0;
      this.shakeX = 0;
      this.countdownText = '';
      this.countdownScale = 1;
      this.time = 0;
    }

    resize() {
      const { COLS, VISIBLE_ROWS } = global.TETRIS;
      const rect = this.wrap.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 40) return;

      const barW = Math.max(6, Math.min(10, Math.floor(rect.width * 0.036)));
      const maxCellW = Math.floor((rect.width - barW - 2) / COLS);
      const maxCellH = Math.floor((rect.height - 4) / VISIBLE_ROWS);
      const cell = Math.max(10, Math.min(maxCellW, maxCellH, 36));

      this.cell = cell;
      this.barW = barW;
      this.cssW = barW + COLS * cell;
      this.cssH = VISIBLE_ROWS * cell;

      const dpr = Math.min(2, global.devicePixelRatio || 1);
      this.canvas.style.width = this.cssW + 'px';
      this.canvas.style.height = this.cssH + 'px';
      this.canvas.width = Math.round(this.cssW * dpr);
      this.canvas.height = Math.round(this.cssH * dpr);

      if (this.fxCanvas) {
        const fw = global.innerWidth;
        const fh = global.innerHeight;
        this.fxCanvas.width = Math.round(fw * dpr);
        this.fxCanvas.height = Math.round(fh * dpr);
      }
    }

    addHardDropFX(pieceType, cells, dist) {
      const { BUFFER_ROWS } = global.TETRIS;
      const pal = PIECE_PALETTE[pieceType] || PIECE_PALETTE.I;
      this.bumpY = Math.min(6, 2.5 + dist * 0.16);
      for (const [cx, cy] of cells) {
        const topRow = Math.max(0, cy - BUFFER_ROWS);
        const botRow = Math.max(0, cy + dist - BUFFER_ROWS);
        if (botRow > topRow) {
          this.trails.push({
            col: cx,
            topRow,
            botRow,
            color: pal.fill,
            life: 0.24,
            maxLife: 0.24,
          });
        }
      }
    }

    addLineClearFX(rows, rowColors, calloutMain, calloutSub) {
      const { COLS, BUFFER_ROWS } = global.TETRIS;
      for (let idx = 0; idx < rows.length; idx++) {
        const vy = rows[idx] - BUFFER_ROWS;
        if (vy < 0) continue;
        this.flashes.push({ row: vy, life: 0.24, maxLife: 0.24 });
        const colors = rowColors[idx] || [];
        for (let x = 0; x < COLS; x++) {
          const pal = PIECE_PALETTE[colors[x]] || PIECE_PALETTE.I;
          for (let p = 0; p < 2; p++) {
            const angle = (Math.random() - 0.5) * Math.PI * 1.4 - Math.PI * 0.5;
            const spd = 70 + Math.random() * 170;
            this.particles.push({
              x: this.barW + (x + 0.5) * this.cell,
              y: (vy + 0.5) * this.cell,
              vx: Math.cos(angle) * spd,
              vy: Math.sin(angle) * spd - 30,
              size: 3 + Math.random() * 3.5,
              color: p === 0 ? pal.fill : pal.hi,
              life: 0.45 + Math.random() * 0.28,
              maxLife: 0.7,
            });
          }
        }
      }
      if (calloutMain) {
        this.addCallout(calloutMain, calloutSub, rows.length >= 4 ? '#ffd633' : '#22e6ff');
      }
    }

    addCallout(main, sub, color = '#22e6ff') {
      this.callouts.push({
        main,
        sub: sub || '',
        color,
        y: this.cssH * 0.42,
        life: 1.15,
        maxLife: 1.15,
      });
      if (this.callouts.length > 4) this.callouts.shift();
    }

    addGarbageShake(lines) {
      this.shakeX = Math.min(8, 3 + lines * 1.1);
    }

    addAttackBeam(fromEl, toEl, color, lines) {
      if (!fromEl || !toEl) return;
      const a = fromEl.getBoundingClientRect();
      const b = toEl.getBoundingClientRect();
      if (a.width === 0 || b.width === 0) return;
      this.beams.push({
        x0: a.left + a.width * 0.5,
        y0: a.top + a.height * 0.45,
        x1: b.left + b.width * 0.5,
        y1: b.top + b.height * 0.45,
        cx: (a.left + b.left) * 0.5 + (Math.random() - 0.5) * 60,
        cy: Math.min(a.top, b.top) - 35,
        color: color || '#22e6ff',
        lines: lines || 1,
        t: 0,
        dur: 0.42,
      });
    }

    setCountdown(text) {
      if (text !== this.countdownText) {
        this.countdownText = text;
        this.countdownScale = 1.45;
      }
    }

    update(dt) {
      this.time += dt;
      this.bumpY *= Math.exp(-18 * dt);
      if (Math.abs(this.bumpY) < 0.05) this.bumpY = 0;
      this.shakeX *= Math.exp(-16 * dt);
      if (Math.abs(this.shakeX) < 0.05) this.shakeX = 0;
      this.countdownScale += (1 - this.countdownScale) * Math.min(1, 14 * dt);

      for (let i = this.trails.length - 1; i >= 0; i--) {
        this.trails[i].life -= dt;
        if (this.trails[i].life <= 0) this.trails.splice(i, 1);
      }
      for (let i = this.flashes.length - 1; i >= 0; i--) {
        this.flashes[i].life -= dt;
        if (this.flashes[i].life <= 0) this.flashes.splice(i, 1);
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 420 * dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.callouts.length - 1; i >= 0; i--) {
        const c = this.callouts[i];
        c.life -= dt;
        c.y -= 26 * dt;
        if (c.life <= 0) this.callouts.splice(i, 1);
      }
      for (let i = this.beams.length - 1; i >= 0; i--) {
        this.beams[i].t += dt / this.beams[i].dur;
        if (this.beams[i].t >= 1) this.beams.splice(i, 1);
      }
    }

    render(board, options = {}) {
      const { COLS, VISIBLE_ROWS, BUFFER_ROWS } = global.TETRIS;
      const dpr = Math.min(2, global.devicePixelRatio || 1);
      const ctx = this.canvas.getContext('2d');
      const cell = this.cell;
      const barW = this.barW;
      const w = this.cssW;
      const h = this.cssH;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      // Micro bump / shake offset
      const sx = this.shakeX > 0 ? Math.sin(this.time * 75) * this.shakeX : 0;
      const sy = this.bumpY;
      ctx.translate(sx, sy);

      // Playfield background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, '#070d1f');
      bgGrad.addColorStop(1, '#0b142d');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Danger glow when stack is high
      const maxH = board ? board.getMaxStackHeight() : 0;
      if (maxH >= 14 && board && board.alive) {
        const pulse = 0.16 + 0.14 * Math.sin(this.time * 9);
        const dg = ctx.createLinearGradient(0, 0, 0, cell * 5);
        dg.addColorStop(0, `rgba(255, 55, 95, ${pulse.toFixed(3)})`);
        dg.addColorStop(1, 'rgba(255, 55, 95, 0)');
        ctx.fillStyle = dg;
        ctx.fillRect(barW, 0, COLS * cell, cell * 5);
      }

      // Subtle tactical grid
      ctx.strokeStyle = 'rgba(120, 170, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= COLS; x++) {
        const gx = barW + x * cell + 0.5;
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
      }
      for (let y = 0; y <= VISIBLE_ROWS; y++) {
        const gy = y * cell + 0.5;
        ctx.moveTo(barW, gy);
        ctx.lineTo(w, gy);
      }
      ctx.stroke();

      // Left incoming garbage meter
      ctx.fillStyle = '#0e1730';
      ctx.fillRect(0, 0, barW - 1, h);
      if (board && board.garbageQueue.length > 0) {
        let drawn = 0;
        for (const g of board.garbageQueue) {
          const ready = g.delayMs <= 0;
          const pulse = ready ? (0.75 + 0.25 * Math.sin(this.time * 16)) : 0.9;
          ctx.fillStyle = ready
            ? `rgba(255, 58, 96, ${pulse.toFixed(2)})`
            : 'rgba(255, 198, 45, 0.92)';
          for (let i = 0; i < g.lines && drawn < VISIBLE_ROWS; i++) {
            const by = h - (drawn + 1) * cell + 1;
            ctx.fillRect(1, by, barW - 3, cell - 2);
            drawn++;
          }
        }
      }

      // Hard-drop light trails
      for (const tr of this.trails) {
        const ratio = Math.max(0, tr.life / tr.maxLife);
        const tx = barW + tr.col * cell;
        const ty = tr.topRow * cell;
        const th = (tr.botRow - tr.topRow + 1) * cell;
        const g = ctx.createLinearGradient(tx, ty, tx, ty + th);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(1, tr.color);
        ctx.save();
        ctx.globalAlpha = ratio * 0.28;
        ctx.fillStyle = g;
        ctx.fillRect(tx + 1, ty, cell - 2, th);
        ctx.restore();
      }

      // Settled grid blocks
      if (board) {
        for (let y = BUFFER_ROWS; y < BUFFER_ROWS + VISIBLE_ROWS; y++) {
          const vy = y - BUFFER_ROWS;
          const row = board.grid[y];
          for (let x = 0; x < COLS; x++) {
            const type = row[x];
            if (type) {
              drawJewelCell(ctx, barW + x * cell, vy * cell, cell, type, board.alive ? 1 : 0.45);
            }
          }
        }

        // Ghost piece & active piece
        if (board.alive && board.active) {
          const act = board.active;
          const ghostY = board.getGhostY();
          const pal = PIECE_PALETTE[act.type] || PIECE_PALETTE.I;

          // Ghost cells
          if (ghostY > act.y) {
            const gCells = board.getCells(act.type, act.rot, act.x, ghostY);
            ctx.save();
            for (const [cx, cy] of gCells) {
              const vy = cy - BUFFER_ROWS;
              if (vy < 0 || vy >= VISIBLE_ROWS) continue;
              const px = barW + cx * cell;
              const py = vy * cell;
              ctx.fillStyle = pal.glow;
              ctx.globalAlpha = 0.22;
              ctx.fillRect(px + 2, py + 2, cell - 4, cell - 4);
              ctx.globalAlpha = 0.85;
              ctx.strokeStyle = pal.fill;
              ctx.lineWidth = 1.5;
              ctx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
            }
            ctx.restore();
          }

          // Active piece cells with lock-delay shimmer
          const shimmer = board.getLockProgress();
          const aCells = board.getCells(act.type, act.rot, act.x, act.y);
          for (const [cx, cy] of aCells) {
            const vy = cy - BUFFER_ROWS;
            if (vy < -1 || vy >= VISIBLE_ROWS) continue;
            drawJewelCell(ctx, barW + cx * cell, vy * cell, cell, act.type, 1, shimmer);
          }
        }
      }

      // Line clear flashes
      for (const fl of this.flashes) {
        const ratio = Math.max(0, fl.life / fl.maxLife);
        ctx.fillStyle = `rgba(255, 255, 255, ${(ratio * 0.85).toFixed(3)})`;
        ctx.fillRect(barW, fl.row * cell, COLS * cell, cell);
      }

      // Particles
      for (const p of this.particles) {
        const ratio = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = ratio;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
        ctx.restore();
      }

      // Floating callouts
      for (const c of this.callouts) {
        const ratio = Math.min(1, c.life / (c.maxLife * 0.45));
        ctx.save();
        ctx.globalAlpha = Math.max(0, ratio);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const cx = barW + COLS * cell * 0.5;
        ctx.font = `900 ${Math.max(13, Math.round(cell * 0.88))}px system-ui, sans-serif`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(4, 8, 22, 0.9)';
        ctx.strokeText(c.main, cx, c.y);
        ctx.fillStyle = c.color;
        ctx.fillText(c.main, cx, c.y);
        if (c.sub) {
          ctx.font = `800 ${Math.max(10, Math.round(cell * 0.56))}px system-ui, sans-serif`;
          ctx.strokeText(c.sub, cx, c.y + cell * 0.9);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(c.sub, cx, c.y + cell * 0.9);
        }
        ctx.restore();
      }

      // KO overlay on own board if eliminated while spectating rest of Battle Royale
      if (board && !board.alive && !options.hideKoOverlay) {
        ctx.fillStyle = 'rgba(8, 4, 16, 0.52)';
        ctx.fillRect(barW, 0, COLS * cell, h);
        ctx.fillStyle = '#ff4769';
        ctx.font = `900 ${Math.round(cell * 1.6)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('K.O.', barW + COLS * cell * 0.5, h * 0.46);
      }

      // Countdown banner
      if (this.countdownText) {
        ctx.save();
        const cx = barW + COLS * cell * 0.5;
        const cy = h * 0.44;
        ctx.translate(cx, cy);
        ctx.scale(this.countdownScale, this.countdownScale);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `900 ${Math.round(cell * 2.4)}px system-ui, sans-serif`;
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(4, 9, 24, 0.92)';
        ctx.strokeText(this.countdownText, 0, 0);
        ctx.fillStyle = this.countdownText === 'GO!' ? '#38ef7d' : '#22e6ff';
        ctx.fillText(this.countdownText, 0, 0);
        ctx.restore();
      }

      ctx.restore();
      this._renderBeams();
    }

    _renderBeams() {
      if (!this.fxCanvas) return;
      const dpr = Math.min(2, global.devicePixelRatio || 1);
      const ctx = this.fxCanvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, global.innerWidth, global.innerHeight);

      for (const b of this.beams) {
        const t = Math.min(1, b.t);
        const inv = 1 - t;
        const x = inv * inv * b.x0 + 2 * inv * t * b.cx + t * t * b.x1;
        const y = inv * inv * b.y0 + 2 * inv * t * b.cy + t * t * b.y1;

        // Trail tail
        const t0 = Math.max(0, t - 0.25);
        const inv0 = 1 - t0;
        const tx = inv0 * inv0 * b.x0 + 2 * inv0 * t0 * b.cx + t0 * t0 * b.x1;
        const ty = inv0 * inv0 * b.y0 + 2 * inv0 * t0 * b.cy + t0 * t0 * b.y1;

        ctx.strokeStyle = b.color;
        ctx.lineWidth = Math.min(8, 3 + b.lines * 0.8);
        ctx.lineCap = 'round';
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  global.RENDERER = {
    PIECE_PALETTE,
    PLAYER_COLORS,
    drawMiniPiece,
    drawNextQueue,
    drawRemoteBoard,
    ArenaRenderer,
  };
})(window);
