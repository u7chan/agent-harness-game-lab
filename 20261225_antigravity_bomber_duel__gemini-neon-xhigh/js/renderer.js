// High-DPI 2.5D Arcade Sprite Renderer for BOMBER DUEL.
// Loads all 15 generated WebP sprites from assets/ and layers drop shadows,
// plasma cross explosions, fuse sparks, crate debris, floating popups, and screen shake.
(function (global) {
  'use strict';

  const PLAYER_COLORS = [
    '#22e6ff', // 0: Cyan
    '#ff4769', // 1: Crimson
    '#ffd633', // 2: Gold
    '#c44dff', // 3: Violet
    '#38ef7d', // 4: Emerald
    '#ff66cc', // 5: Pink
  ];

  const ASSET_PATHS = {
    floor: 'assets/tile_floor.webp',
    wall: 'assets/tile_wall.webp',
    crate: 'assets/tile_crate.webp',
    crusher: 'assets/tile_crusher.webp',
    bomb: 'assets/bomb.webp',
    bomber_0: 'assets/bomber_0.webp',
    bomber_1: 'assets/bomber_1.webp',
    bomber_2: 'assets/bomber_2.webp',
    bomber_3: 'assets/bomber_3.webp',
    bomber_4: 'assets/bomber_4.webp',
    bomber_5: 'assets/bomber_5.webp',
    item_bomb: 'assets/item_bomb.webp',
    item_fire: 'assets/item_fire.webp',
    item_speed: 'assets/item_speed.webp',
    item_kick: 'assets/item_kick.webp',
  };

  function loadAssets() {
    const imgs = {};
    for (const [key, src] of Object.entries(ASSET_PATHS)) {
      const im = new Image();
      im.decoding = 'async';
      im.src = src;
      imgs[key] = im;
    }
    return imgs;
  }

  function isReady(im) {
    return !!(im && im.complete && im.naturalWidth > 0);
  }

  class ArenaRenderer {
    constructor(canvas, wrap) {
      this.canvas = canvas;
      this.wrap = wrap;
      this.imgs = loadAssets();
      this.tile = 28;
      this.cssW = 13 * 28;
      this.cssH = 11 * 28;

      this.particles = [];
      this.popups = [];
      this.emotes = []; // [{ playerId, emoji, life }]
      this.shakeMag = 0;
      this.time = 0;
      this.countdownText = '';
      this.countdownScale = 1;
    }

    resize() {
      const { COLS, ROWS } = global.BOMBER;
      const rect = this.wrap.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;

      const tile = Math.max(16, Math.min(
        Math.floor((rect.width - 4) / COLS),
        Math.floor((rect.height - 4) / ROWS),
        58
      ));
      this.tile = tile;
      this.cssW = COLS * tile;
      this.cssH = ROWS * tile;

      const dpr = Math.min(2, global.devicePixelRatio || 1);
      this.canvas.style.width = this.cssW + 'px';
      this.canvas.style.height = this.cssH + 'px';
      this.canvas.width = Math.round(this.cssW * dpr);
      this.canvas.height = Math.round(this.cssH * dpr);
    }

    addExplosionFX(cx, cy, cells, brokenCrates) {
      this.shakeMag = Math.min(9, this.shakeMag + 5.5);
      // Glowing embers along blast cells
      if (Array.isArray(cells)) {
        for (const c of cells) {
          for (let i = 0; i < 3; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 25 + Math.random() * 90;
            this.particles.push({
              x: (c.x + 0.5) * this.tile,
              y: (c.y + 0.5) * this.tile,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 15,
              size: 2.5 + Math.random() * 3,
              color: i === 0 ? '#fff5b8' : i === 1 ? '#ff9d2e' : '#ff4757',
              life: 0.34 + Math.random() * 0.24,
              maxLife: 0.58,
              grav: 110,
            });
          }
        }
      }
      // Wooden crate splinters
      if (Array.isArray(brokenCrates)) {
        for (const [bx, by] of brokenCrates) {
          for (let i = 0; i < 6; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 45 + Math.random() * 115;
            this.particles.push({
              x: (bx + 0.5) * this.tile,
              y: (by + 0.5) * this.tile,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 40,
              size: 3 + Math.random() * 3.5,
              color: i % 2 === 0 ? '#e38b29' : '#8c4c16',
              life: 0.42 + Math.random() * 0.25,
              maxLife: 0.65,
              grav: 260,
            });
          }
        }
      }
    }

    addCrusherFX(tx, ty) {
      this.shakeMag = Math.min(8, this.shakeMag + 3.5);
      for (let i = 0; i < 8; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 30 + Math.random() * 80;
        this.particles.push({
          x: (tx + 0.5) * this.tile,
          y: (ty + 0.5) * this.tile,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 20,
          size: 3 + Math.random() * 3,
          color: i % 2 === 0 ? '#ff4769' : '#ffd633',
          life: 0.35 + Math.random() * 0.2,
          maxLife: 0.55,
          grav: 180,
        });
      }
    }

    addPopup(tx, ty, text, color = '#22e6ff') {
      this.popups.push({
        x: (tx + 0.5) * this.tile,
        y: (ty + 0.25) * this.tile,
        text,
        color,
        life: 1.05,
        maxLife: 1.05,
      });
      if (this.popups.length > 8) this.popups.shift();
    }

    addPlayerEmote(playerId, emoji) {
      this.emotes.push({ playerId, emoji, life: 1.8 });
    }

    setCountdown(text) {
      if (text !== this.countdownText) {
        this.countdownText = text;
        this.countdownScale = 1.5;
      }
    }

    update(dt) {
      this.time += dt;
      this.shakeMag *= Math.exp(-15 * dt);
      if (this.shakeMag < 0.08) this.shakeMag = 0;
      this.countdownScale += (1 - this.countdownScale) * Math.min(1, 14 * dt);

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += (p.grav || 0) * dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.life -= dt;
        pop.y -= 24 * dt;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }
      for (let i = this.emotes.length - 1; i >= 0; i--) {
        this.emotes[i].life -= dt;
        if (this.emotes[i].life <= 0) this.emotes.splice(i, 1);
      }
    }

    render(world, myId) {
      if (!world) return;
      const { COLS, ROWS, TILE_WALL, TILE_CRATE, TILE_CRUSHER } = global.BOMBER;
      const dpr = Math.min(2, global.devicePixelRatio || 1);
      const ctx = this.canvas.getContext('2d');
      const T = this.tile;
      const w = this.cssW;
      const h = this.cssH;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      if (this.shakeMag > 0.1) {
        const sx = (Math.random() - 0.5) * 2 * this.shakeMag;
        const sy = (Math.random() - 0.5) * 2 * this.shakeMag;
        ctx.translate(sx, sy);
      }

      // 1. Floor pass + subtle drop shadows beneath solid tiles
      const floorImg = this.imgs.floor;
      const wallImg = this.imgs.wall;
      const crateImg = this.imgs.crate;
      const crusherImg = this.imgs.crusher;

      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const px = x * T;
          const py = y * T;
          if (isReady(floorImg)) {
            ctx.drawImage(floorImg, px, py, T, T);
          } else {
            ctx.fillStyle = (x + y) % 2 === 0 ? '#1b233d' : '#171f36';
            ctx.fillRect(px, py, T, T);
          }
          // Soft shadow from tile directly above if it's solid
          if (y > 0 && world.grid[y][x] === '.' && world.grid[y - 1][x] !== '.') {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
            ctx.fillRect(px, py, T, Math.max(3, T * 0.18));
          }
        }
      }

      // 2. Solid Blocks (Walls, Crates, Crushers)
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const tile = world.grid[y][x];
          if (tile === '.') continue;
          const px = x * T;
          const py = y * T;
          if (tile === TILE_WALL) {
            if (isReady(wallImg)) ctx.drawImage(wallImg, px, py, T, T);
            else {
              ctx.fillStyle = '#3c4d73';
              ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
            }
          } else if (tile === TILE_CRATE) {
            if (isReady(crateImg)) ctx.drawImage(crateImg, px, py, T, T);
            else {
              ctx.fillStyle = '#c46f24';
              ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
            }
          } else if (tile === TILE_CRUSHER) {
            if (isReady(crusherImg)) ctx.drawImage(crusherImg, px, py, T, T);
            else {
              ctx.fillStyle = '#5c1424';
              ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
            }
          }
        }
      }

      // 3. Sudden Death pending crusher target warnings
      for (const pc of world.pendingCrushers) {
        const px = pc.x * T;
        const py = pc.y * T;
        const pulse = 0.45 + 0.4 * Math.sin(this.time * 24);
        ctx.fillStyle = `rgba(255, 45, 85, ${(pulse * 0.45).toFixed(2)})`;
        ctx.fillRect(px + 2, py + 2, T - 4, T - 4);
        ctx.strokeStyle = `rgba(255, 214, 51, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 3, py + 3, T - 6, T - 6);
      }

      // 4. Revealed Power-up Items (floating bob + glow aura)
      for (const it of world.items.values()) {
        const cx = (it.x + 0.5) * T;
        const cy = (it.y + 0.5) * T;
        const bob = Math.sin(this.time * 5.2 + it.x + it.y) * (T * 0.08);
        const auraColors = {
          bomb: 'rgba(34,230,255,0.34)',
          fire: 'rgba(255,110,45,0.38)',
          speed: 'rgba(56,239,125,0.34)',
          kick: 'rgba(70,130,255,0.38)',
        };
        ctx.fillStyle = auraColors[it.type] || 'rgba(255,255,255,0.28)';
        ctx.beginPath();
        ctx.arc(cx, cy + T * 0.08, T * 0.38, 0, Math.PI * 2);
        ctx.fill();

        const im = this.imgs[`item_${it.type}`];
        const sz = T * 0.78;
        if (isReady(im)) {
          ctx.drawImage(im, cx - sz * 0.5, cy - sz * 0.5 + bob, sz, sz);
        } else {
          ctx.fillStyle = '#ffd633';
          ctx.fillRect(cx - sz * 0.35, cy - sz * 0.35 + bob, sz * 0.7, sz * 0.7);
        }
      }

      // 5. Active Bombs (throbbing scale + danger red halo)
      const bombImg = this.imgs.bomb;
      for (const b of world.bombs.values()) {
        const cx = b.x * T;
        const cy = b.y * T;
        const urgent = b.fuseMs < 700;
        const freq = urgent ? 24 : 9;
        const pulse = 1 + Math.sin(this.time * freq) * (urgent ? 0.12 : 0.06);

        // Ground shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + T * 0.32, T * 0.33, T * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();

        if (urgent) {
          ctx.fillStyle = `rgba(255, 55, 85, ${(0.25 + 0.2 * Math.sin(this.time * 28)).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, T * 0.48, 0, Math.PI * 2);
          ctx.fill();
        }

        const sz = T * 0.94 * pulse;
        if (isReady(bombImg)) {
          ctx.drawImage(bombImg, cx - sz * 0.5, cy - sz * 0.54, sz, sz);
        } else {
          ctx.fillStyle = '#18243d';
          ctx.beginPath();
          ctx.arc(cx, cy, T * 0.36 * pulse, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 6. Active Explosions (glowing layered plasma beams)
      for (const fl of world.flames) {
        const ratio = Math.max(0, fl.lifeMs / fl.maxLifeMs);
        const thick = (0.35 + 0.55 * Math.sin(ratio * Math.PI)) * T;
        const px = fl.x * T;
        const py = fl.y * T;
        const cx = px + T * 0.5;
        const cy = py + T * 0.5;

        ctx.save();
        ctx.globalAlpha = Math.min(1, ratio * 1.45);
        if (fl.dir === 'center') {
          const rad = ctx.createRadialGradient(cx, cy, T * 0.08, cx, cy, T * 0.62);
          rad.addColorStop(0, '#ffffff');
          rad.addColorStop(0.35, '#ffe866');
          rad.addColorStop(0.72, '#ff6d1f');
          rad.addColorStop(1, 'rgba(255, 45, 75, 0)');
          ctx.fillStyle = rad;
          ctx.beginPath();
          ctx.arc(cx, cy, T * 0.62, 0, Math.PI * 2);
          ctx.fill();
        } else if (fl.dir === 'h') {
          ctx.fillStyle = '#ff5722';
          ctx.fillRect(px, cy - thick * 0.5, T, thick);
          ctx.fillStyle = '#ffd54f';
          ctx.fillRect(px, cy - thick * 0.3, T, thick * 0.6);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(px, cy - thick * 0.13, T, thick * 0.26);
        } else {
          ctx.fillStyle = '#ff5722';
          ctx.fillRect(cx - thick * 0.5, py, thick, T);
          ctx.fillStyle = '#ffd54f';
          ctx.fillRect(cx - thick * 0.3, py, thick * 0.6, T);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(cx - thick * 0.13, py, thick * 0.26, T);
        }
        ctx.restore();
      }

      // 7. Players (Y-sorted for clean 2.5D overlap)
      const sortedPlayers = [...world.players.values()].sort((a, b) => a.y - b.y);
      for (const pl of sortedPlayers) {
        if (!pl.alive) continue;
        const cx = pl.x * T;
        const cy = pl.y * T;
        const isMe = pl.id === myId;
        const accent = PLAYER_COLORS[pl.color % PLAYER_COLORS.length] || '#22e6ff';

        // Ground shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + T * 0.34, T * 0.34, T * 0.15, 0, 0, Math.PI * 2);
        ctx.fill();

        // Highlight ring under YOUR bomber so you never lose track in 6P chaos
        if (isMe) {
          const ringPulse = 0.65 + 0.3 * Math.sin(this.time * 7);
          ctx.save();
          ctx.strokeStyle = accent;
          ctx.globalAlpha = ringPulse;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(cx, cy + T * 0.32, T * 0.44, T * 0.2, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        const hop = pl.moving ? Math.abs(Math.sin(pl.walkPhase)) * (T * 0.14) : Math.sin(this.time * 3.5 + pl.color) * (T * 0.03);
        const tilt = pl.moving ? Math.sin(pl.walkPhase) * 0.08 : 0;
        const flipX = pl.dir === 'left' ? -1 : 1;
        const sprite = this.imgs[`bomber_${pl.color % 6}`];
        const sz = T * 1.18;

        ctx.save();
        ctx.translate(cx, cy - hop - T * 0.08);
        ctx.rotate(tilt);
        ctx.scale(flipX, 1);
        if (isReady(sprite)) {
          ctx.drawImage(sprite, -sz * 0.5, -sz * 0.54, sz, sz);
        } else {
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(0, 0, T * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Compact nameplate / YOU chevron
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.font = `800 ${Math.max(8, Math.round(T * 0.3))}px system-ui, sans-serif`;
        const label = isMe ? `▼ ${pl.name}` : pl.name;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(4, 8, 22, 0.9)';
        ctx.strokeText(label, cx, cy - T * 0.64);
        ctx.fillStyle = isMe ? '#ffffff' : accent;
        ctx.fillText(label, cx, cy - T * 0.64);
        ctx.restore();
      }

      // 8. Emote bubbles over players
      for (const em of this.emotes) {
        const pl = world.players.get(em.playerId);
        if (!pl) continue;
        const cx = pl.x * T;
        const cy = pl.y * T - T * 1.05;
        ctx.save();
        ctx.globalAlpha = Math.min(1, em.life * 2);
        ctx.font = `${Math.round(T * 0.85)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(em.emoji, cx, cy);
        ctx.restore();
      }

      // 9. Particles
      for (const p of this.particles) {
        const ratio = Math.max(0, p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = ratio;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
        ctx.restore();
      }

      // 10. Floating Popups
      for (const pop of this.popups) {
        const ratio = Math.min(1, pop.life / (pop.maxLife * 0.45));
        ctx.save();
        ctx.globalAlpha = Math.max(0, ratio);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `900 ${Math.max(11, Math.round(T * 0.46))}px system-ui, sans-serif`;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(4, 8, 22, 0.92)';
        ctx.strokeText(pop.text, pop.x, pop.y);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
        ctx.restore();
      }

      // 11. Countdown Overlay
      if (this.countdownText) {
        ctx.save();
        ctx.translate(w * 0.5, h * 0.48);
        ctx.scale(this.countdownScale, this.countdownScale);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `900 ${Math.round(T * 2.2)}px system-ui, sans-serif`;
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(4, 8, 22, 0.92)';
        ctx.strokeText(this.countdownText, 0, 0);
        ctx.fillStyle = this.countdownText === 'GO!' ? '#38ef7d' : '#22e6ff';
        ctx.fillText(this.countdownText, 0, 0);
        ctx.restore();
      }

      ctx.restore();
    }
  }

  global.RENDERER = {
    PLAYER_COLORS,
    ASSET_PATHS,
    ArenaRenderer,
  };
})(window);
