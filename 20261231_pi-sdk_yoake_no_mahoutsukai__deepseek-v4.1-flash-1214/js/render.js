/* =============================================================================
   夜明けまでの魔法使い — 描画（状態 → スプライト / 光 / ポストプロセス）
   ゲームロジックは logic.js、WebGL2 の機構は engine.js、絵は art.js。
   ========================================================================== */
(function (global) {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const hexCache = new Map();
  function rgb(hex) {
    let c = hexCache.get(hex);
    if (c) return c;
    if (hex[0] === 'r') { hexCache.set(hex, [1, 0.5, 0.5]); return [1, 0.5, 0.5]; }
    const n = parseInt(hex.slice(1), 16);
    c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    hexCache.set(hex, c);
    return c;
  }
  const RAINBOW_HEX = ['#ff6b8b', '#ffa15c', '#ffe36e', '#9bf58b', '#6fe6ff', '#8f9dff', '#d68cff'];
  function hslRgb(h, s, l) {
    h = ((h % 1) + 1) % 1;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h * 12) % 12;
      return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [f(0), f(8), f(4)];
  }
  function hash(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }
  function wrap(v, m) { return ((v % m) + m) % m; }

  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function create(eng, art, scenery, Logic) {
    const CFG = Logic.CFG;
    const ETYPES = Logic.ETYPES;
    const AW = art.atlasW, AH = art.atlasH;
    const F = {};
    for (const [name, f] of Object.entries(art.frames)) {
      F[name] = {
        w: f.w, h: f.h, ax: f.ax, ay: f.ay,
        x: f.x, y: f.y,
        u0: f.x / AW, u1: (f.x + f.w) / AW,
        vT: 1 - f.y / AH, vB: 1 - (f.y + f.h) / AH,
        color: f.color || null,
      };
    }
    const worldW = CFG.W, worldH = CFG.H;

    // 雰囲気のための蛍（世界座標に固定、ゆっくり漂う）
    const rng = makeRng(0x5eedc0de);
    const fireflies = [];
    for (let i = 0; i < 70; i++) {
      fireflies.push({
        x: 40 + rng() * (worldW - 80), y: 60 + rng() * (worldH - 120),
        phase: rng() * TAU, speed: 0.35 + rng() * 0.7,
        rx: 6 + rng() * 14, ry: 5 + rng() * 10,
        r: 5 + rng() * 6, warm: rng() < 0.62,
      });
    }
    const motes = [];
    for (let i = 0; i < 22; i++) {
      motes.push({
        seed: rng(), speed: 5 + rng() * 7, amp: 8 + rng() * 20,
        phase: rng() * TAU, size: rng() < 0.3 ? 2 : 1,
        warm: rng() < 0.5,
      });
    }

    const state = {
      sDawn: 0, sBoss: 0, sFlash: 0,
    };
    // 俊足の残像（速度に応じて枚数・長さ・色・光が増える）
    const ECHO_COLS = [
      [0.25, 1.35, 1.72],  // シアン
      [1.65, 1.18, 0.35],  // ゴールド
      [0.95, 0.48, 1.78],  // バイオレット
      [0.45, 1.62, 1.08],  // ミント
    ];
    const after = {
      ghosts: [], ripples: [], acc: 0, rippleT: 0, palIdx: 0,
      boost: 0, count: 0, spawned: 0, speedMul: 1,
      hasLast: false, lastX: 0, lastY: 0,
    };

    /* ------------------------------------------------------- 残像の更新 */
    function wizardPose(s, p, worldT, isTitle) {
      let dir = p.dir;
      if (isTitle) dir = 0;
      let base, flip = false;
      if (dir === 1 || dir === 2) { base = 'side'; flip = dir === 1; }
      else if (dir === 3) base = 'up';
      else base = 'down';
      const casting = isTitle ? (Math.sin(worldT * 0.55) > 0.9) : p.castT > 0;
      let frameName;
      if (casting) frameName = 'wiz_' + base + '_cast';
      else if (!isTitle && p.moving) frameName = 'wiz_' + base + '_' + (((Math.floor(p.anim / 2.4) % 2) ? 1 : 2));
      else frameName = 'wiz_' + base + '_0';
      const bob = casting || (!isTitle && p.moving) ? 0 : (isTitle ? (Math.sin(worldT * 2.4) > 0.45 ? -1 : 0) : (Math.sin(p.anim) > 0.55 ? -1 : 0));
      return { frameName, flip, bob };
    }

    function updateAfterimage(s, p, worldT, isTitle, lowFx, dt) {
      if (isTitle || s.phase === 'title' || s.phase === 'result') {
        after.ghosts.length = 0;
        after.ripples.length = 0;
        after.acc = 0; after.rippleT = 0; after.boost = 0; after.count = 0; after.speedMul = 1;
        after.hasLast = false;
        return;
      }
      after.speedMul = Logic._internals.playerSpeedMul(s);
      const boost = Math.max(0, after.speedMul - 1);
      after.boost = boost;
      const playing = s.phase === 'playing' && !s.flags.clearing;
      if (playing && dt > 0) {
        for (const g of after.ghosts) g.age += dt;
        if (after.ghosts.some((g) => g.age >= g.life)) after.ghosts = after.ghosts.filter((g) => g.age < g.life);
        for (const rp of after.ripples) rp.age += dt;
        if (after.ripples.some((rp) => rp.age >= rp.life)) after.ripples = after.ripples.filter((rp) => rp.age < rp.life);
        // 実際の移動距離から残像を落とす（タイムスケールやノックバックに強い）
        if (!after.hasLast) { after.lastX = p.x; after.lastY = p.y; after.hasLast = true; }
        const mdx = p.x - after.lastX, mdy = p.y - after.lastY;
        const moved = Math.hypot(mdx, mdy);
        after.lastX = p.x; after.lastY = p.y;
        const teleported = moved > 48;
        if (teleported) after.acc = 0;
        const moving = p.moving && moved > 0.15 && !teleported;
        if (boost >= 0.04 && moving) {
          const spacing = Math.max(5.5, 8.6 - boost * 2.4);
          const life = Math.min(0.78, 0.25 + boost * 0.42);
          const maxGhosts = lowFx ? 8 : 18;
          after.acc += moved;
          const dirx = moved > 0.001 ? mdx / moved : 0;
          const diry = moved > 0.001 ? mdy / moved : 0;
          let spawnedNow = 0;
          while (after.acc >= spacing && after.ghosts.length < maxGhosts && spawnedNow < 8) {
            after.acc -= spacing;
            const pose = wizardPose(s, p, worldT, false);
            const gx = clamp(p.x - dirx * after.acc, CFG.BOUNDS.x0, CFG.BOUNDS.x1);
            const gy = clamp(p.y - diry * after.acc, CFG.BOUNDS.y0, CFG.BOUNDS.y1);
            const palCount = boost < 0.24 ? 1 : boost < 0.5 ? 2 : boost < 1.2 ? 3 : 4;
            const pal = after.palIdx++ % palCount;
            after.ghosts.push({
              x: gx, y: gy + 1 + pose.bob, frame: pose.frameName.replace('wiz_', 'wizg_'),
              flip: pose.flip, age: 0, life,
              alpha: clamp(0.34 + boost * 0.55, 0.34, 0.82), pal,
            });
            after.spawned++;
            spawnedNow++;
          }
          if (after.acc > spacing * 2) after.acc = spacing * 2;
          if (boost >= 0.24 && !lowFx) {
            after.rippleT -= dt;
            if (after.rippleT <= 0) {
              after.rippleT = clamp(0.30 - boost * 0.12, 0.10, 0.30);
              after.ripples.push({ x: p.x, y: p.y + 1, age: 0, life: 0.42, boost });
              if (after.ripples.length > 10) after.ripples.shift();
            }
          } else after.rippleT = 0;
        } else {
          after.acc = 0;
          after.rippleT = 0;
        }
        after.count = after.ghosts.length;
      } else if (!playing) {
        after.count = after.ghosts.length;
      }
    }


    /* ------------------------------------------------------------- バッチ補助 */
    function quad(v, x0, y0, x1, y1, u0, vT, u1, vB, r, g, b, a) {
      v.push(
        x0, y0, u0, vT, r, g, b, a,
        x1, y0, u1, vT, r, g, b, a,
        x1, y1, u1, vB, r, g, b, a,
        x0, y0, u0, vT, r, g, b, a,
        x1, y1, u1, vB, r, g, b, a,
        x0, y1, u0, vB, r, g, b, a
      );
    }
    function quadRGB(v, x0, y0, x1, y1, fr, ft, c, a) {
      // 任意の矩形にスプライトを引き伸ばす（影・リング・マーカー用）
      quad(v, x0, y0, x1, y1, fr.u0, fr.vT, fr.u1, fr.vB, c[0], c[1], c[2], a == null ? 1 : a);
    }
    function pushFrameRect(v, name, x0, y0, w, h, color, alpha) {
      const fr = F[name]; if (!fr) return;
      quad(v, x0, y0, x0 + w, y0 + h, fr.u0, fr.vT, fr.u1, fr.vB,
        color[0], color[1], color[2], alpha == null ? 1 : alpha);
    }
    function pushSprite(v, name, wx, wy, cam, o) {
      const fr = F[name]; if (!fr) return;
      o = o || {};
      const sc = o.scale || 1;
      const flip = !!o.flip;
      const ax = (flip ? fr.w - fr.ax : fr.ax) * sc;
      const x0 = Math.round(wx - cam.x - ax);
      const y0 = Math.round(wy - cam.y - fr.ay * sc);
      const w = Math.round(fr.w * sc), h = Math.round(fr.h * sc);
      const col = o.color || [1, 1, 1, 1];
      const u0 = flip ? fr.u1 : fr.u0, u1 = flip ? fr.u0 : fr.u1;
      quad(v, x0, y0, x0 + w, y0 + h, u0, fr.vT, u1, fr.vB, col[0], col[1], col[2], col[3] == null ? 1 : col[3]);
    }
    function pushPix(v, wx, wy, cam, size, colorHex, alpha) {
      const fr = F.white; if (!fr) return;
      const x = Math.round(wx - cam.x), y = Math.round(wy - cam.y);
      const c = rgb(colorHex);
      quad(v, x, y, x + size, y + size, fr.u0, fr.vT, fr.u1, fr.vB, c[0], c[1], c[2], alpha);
    }
    function pushRectWorld(v, x, y, w, h, color, alpha) {
      const fr = F.white; if (!fr) return;
      quad(v, x, y, x + w, y + h, fr.u0, fr.vT, fr.u1, fr.vB, color[0], color[1], color[2], alpha);
    }
    function pushGlow(list, wx, wy, radius, color, alpha) {
      list.push({ x: wx, y: wy, r: radius, c: color, a: alpha });
    }
    const GLOW_WARM = [1.0, 0.68, 0.34];
    const GLOW_GOLD = [1.0, 0.86, 0.52];
    const GLOW_TEAL = [0.35, 0.95, 0.86];
    const GLOW_CYAN = [0.40, 0.86, 1.0];
    const GLOW_PINK = [1.0, 0.42, 0.82];
    const GLOW_PURPLE = [0.68, 0.38, 1.0];
    const GLOW_RED = [1.0, 0.42, 0.30];

    function pushShadow(v, wx, wy, width, alpha, cam) {
      const fr = F.shadow; if (!fr) return;
      const h = Math.max(4, Math.round(width * 0.36));
      const x0 = Math.round(wx - cam.x - width / 2);
      const y0 = Math.round(wy - cam.y - h / 2);
      quad(v, x0, y0, x0 + width, y0 + h, fr.u0, fr.vT, fr.u1, fr.vB, 1, 1, 1, alpha);
    }

    /* -------------------------------------------------------- 描画メイン */
    function draw(scene) {
      const s = scene.state;
      const viewW = eng.getSize().w, viewH = eng.getSize().h;
      const worldT = scene.worldT || 0;
      const dt = clamp(scene.dt == null ? 0.016 : scene.dt, 0, 0.05);
      const isTitle = !!scene.title;
      const lowFx = !!scene.lowFx;
      const p = s.player;
      updateAfterimage(s, p, worldT, isTitle, lowFx, dt);

      // カメラ（整数。揺れは世界時間から決定論的）
      let camX = Math.round(scene.cam.x);
      let camY = Math.round(scene.cam.y);
      if (!isTitle && s.shake > 0.2) {
        camX += Math.round(Math.sin(worldT * 91) * s.shake * 0.55);
        camY += Math.round(Math.cos(worldT * 83) * s.shake * 0.45);
      }
      const cam = { x: camX, y: camY };
      const inView = (wx, wy, margin) => {
        const m = margin || 0;
        return wx >= camX - m && wx <= camX + viewW + m && wy >= camY - m && wy <= camY + viewH + m;
      };

      // 滑らかな演出値
      let targetDawn = 0;
      if (isTitle) targetDawn = 0;
      else if (s.flags.dawn || s.result === 'clear') targetDawn = 1;
      else if (s.time > 150) targetDawn = clamp((s.time - 150) / 30, 0, 1) * 0.42;
      const bossActive = !isTitle && s.flags.bossSpawned && !s.flags.bossDefeated && s.phase !== 'result';
      const targetBoss = bossActive ? 1 : 0;
      let targetFlash = 0;
      if (!isTitle && s.flags.clearing) targetFlash = clamp(s.clearTimer / CFG.CLEAR_DELAY, 0, 1) * 0.75;
      const rate = 1 - Math.exp(-3.4 * dt);
      state.sDawn += (targetDawn - state.sDawn) * rate;
      state.sBoss += (targetBoss - state.sBoss) * (1 - Math.exp(-2.2 * dt));
      if (targetFlash > 0) state.sFlash = Math.max(state.sFlash * Math.exp(-2 * dt), targetFlash);
      else state.sFlash *= Math.exp(-4.5 * dt);
      const dawn = state.sDawn, bossMix = state.sBoss;

      eng.beginScene();
      eng.drawGround(camX, camY, worldW, worldH);

      // 地面デカール（残像の波紋・設置魔法陣）。スプライトより下、地面光より下に敷く
      const groundFxVerts = [];
      {
        for (const rp of after.ripples) {
          const u = clamp(rp.age / rp.life, 0, 1);
          const fade = 1 - u;
          const rad = lerp(14, 40 + rp.boost * 16, 1 - Math.pow(1 - u, 2));
          if (!inView(rp.x, rp.y, rad + 10)) continue;
          const w = Math.round(rad * 2), h = Math.round(rad * 1.12);
          const col = after.boost >= 0.6 ? [1.25, 1.1, 0.65] : [0.75, 1.25, 1.45];
          pushFrameRect(groundFxVerts, 'ring_fx', Math.round(rp.x - camX - w / 2), Math.round(rp.y - camY - h / 2), w, h, col, fade * 0.34);
        }
        if (!isTitle) {
          for (const r of s.runes) {
            if (!inView(r.x, r.y, r.radius + 24)) continue;
            const fr = F.rune_circle;
            if (!fr) continue;
            const ta = clamp(r.age / r.fuse, 0, 1);
            const appear = clamp(r.age / 0.22, 0, 1);
            const ease = 1 - (1 - appear) * (1 - appear);
            const charge = clamp((ta - 0.5) / 0.5, 0, 1);
            const pulse = 0.5 + 0.5 * Math.sin(worldT * (4.2 + ta * 10) + r.seed);
            const scale = (r.radius / 44) * (0.58 + 0.42 * ease) * (1 + 0.022 * charge * pulse);
            const w = Math.round(96 * scale), h = w;
            const x0 = Math.round(r.x - camX - w / 2), y0 = Math.round(r.y - camY - h / 2);
            const alpha = clamp((0.50 + 0.34 * ease) * (0.86 + 0.14 * pulse), 0, 1);
            quad(groundFxVerts, x0, y0, x0 + w, y0 + h, fr.u0, fr.vT, fr.u1, fr.vB,
              0.82 + 0.22 * charge * pulse, 0.96 + 0.18 * charge, 1.12, alpha);
            // チャージ中は内側に金の紋様が重なって脈打つ
            if (charge > 0.04) {
              const w2 = Math.round(w * (0.52 + 0.14 * charge)), h2 = w2;
              const x2 = Math.round(r.x - camX - w2 / 2), y2 = Math.round(r.y - camY - h2 / 2);
              quad(groundFxVerts, x2, y2, x2 + w2, y2 + h2, fr.u0, fr.vT, fr.u1, fr.vB,
                1.42, 1.18, 0.62, charge * (0.20 + 0.18 * pulse) * ease);
            }
          }
          // 氷結：足元に広がる霜の紋様（回収アイテムの菱形とは別物）
          for (const e of s.enemies) {
            if (e.dead || !(e.slowT > 0)) continue;
            if (!inView(e.x, e.y, 36)) continue;
            const fade = clamp(e.slowT / 0.5, 0, 1);
            const pulse = 0.86 + 0.14 * Math.sin(worldT * 4.2 + e.id);
            const w = Math.round(e.isBoss ? 58 : 28 + e.r * 1.1);
            const h = Math.round(w * 0.5);
            pushFrameRect(groundFxVerts, 'frost_patch',
              Math.round(e.x - camX - w / 2), Math.round(e.y + 2 - camY - h / 2), w, h,
              [0.6, 0.88, 1.08], 0.55 * fade * pulse);
          }
        }
      }

      const flick = 0.92 + 0.08 * Math.sin(worldT * 6.3) + 0.04 * Math.sin(worldT * 11.7);

      // 地面に落ちる魔法の光だまり（スプライトの下に加算。人物や魔物の色を飛ばさない）
      {
        const gg = [];
        const addGroundGlow = (wx, wy, r, c, a) => {
          if (!inView(wx, wy, r + 4)) return;
          gg.push({ x: wx, y: wy, r, c, a });
        };
        for (const it of scenery.items) {
          if (it.kind === 'lantern' && inView(it.x, it.y, 90)) {
            const fl = 0.88 + 0.12 * Math.sin(worldT * 7.3 + it.x * 0.1);
            addGroundGlow(it.x, it.y - 3, 84 * fl, GLOW_WARM, 0.24);
            addGroundGlow(it.x, it.y - 10, 32, GLOW_GOLD, 0.16);
          }
        }
        for (const gs of scenery.glowSpots) {
          if (gs.c === 'rune') addGroundGlow(gs.x, gs.y + 2, 70, GLOW_TEAL, 0.1 + 0.03 * Math.sin(worldT * 1.6));
          else if (gs.c === 'teal') addGroundGlow(gs.x, gs.y + 4, 18, GLOW_TEAL, 0.1);
        }
        addGroundGlow(p.x, p.y + 2, 86, GLOW_WARM, 0.21 * flick);
        addGroundGlow(p.x - 11, p.y - 22, 30, GLOW_GOLD, 0.12 * flick);
        if (!isTitle) {
          if (s.skills.spirit > 0) {
            const sps = Logic._internals.spiritPositions(s);
            for (const sp of sps) addGroundGlow(sp.x, sp.y + 8, 24, GLOW_TEAL, 0.15);
          }
          for (const sh of s.shots) addGroundGlow(sh.x, sh.y + 3, 34, GLOW_WARM, 0.2);
          for (const o of (s.homings || [])) {
            if (!inView(o.x, o.y, 40)) continue;
            const u = clamp(o.traveled / Math.max(1, o.maxDist), 0, 1);
            const h = (((o.hue0 + worldT * 0.18 + u * 0.6) % 1) + 1) % 1;
            addGroundGlow(o.x, o.y + 9, 24 + o.lv * 2, hslRgb(h, 0.95, 0.55), 0.05 + (o.lv >= 5 ? 0.02 : 0));
          }
          for (const b of s.bullets) addGroundGlow(b.x, b.y + 3, 20, GLOW_PINK, 0.14);
          for (const r of s.runes) {
            if (!inView(r.x, r.y, r.radius + 30)) continue;
            const ta = clamp(r.age / r.fuse, 0, 1);
            const charge = clamp((ta - 0.4) / 0.6, 0, 1);
            addGroundGlow(r.x, r.y, r.radius * (1.15 + 0.28 * charge), GLOW_TEAL, 0.06 + 0.085 * charge);
            if (charge > 0.05) addGroundGlow(r.x, r.y, r.radius * 0.6, GLOW_GOLD, 0.03 + 0.075 * charge);
          }
          for (const e of s.enemies) {
            if (e.isBoss) addGroundGlow(e.x, e.y + 8, 108, s.flags.dawn ? GLOW_RED : GLOW_PURPLE, 0.2 + 0.04 * Math.sin(worldT * 5.2));
            else if (e.type === 'wisp') addGroundGlow(e.x, e.y + 4, 24, GLOW_CYAN, 0.1);
          }
        }
        if (gg.length) {
          const gv = [];
          for (const g of gg) {
            const sx = Math.round(g.x - camX), sy = Math.round(g.y - camY), rr = g.r;
            if (g.a <= 0.004) continue;
            quad(gv, sx - rr, sy - rr, sx + rr, sy + rr, 0, 1, 1, 0, g.c[0], g.c[1], g.c[2], g.a);
          }
          if (gv.length) eng.drawGlowBatch(gv);
        }
      }

      if (groundFxVerts.length) eng.drawAtlasBatch(groundFxVerts);

      const sprites = [];     // アルファ合成スプライト（ワールド）
      const fxVerts = [];     // アルファ合成 FX（ワールド）
      const lights = [];
      const glows = [];
      function addLight(x, y, r, c, i) {
        if (lights.length >= 16) return;
        lights.push({ x, y, r, c, i });
      }

      /* ---------- 地面の揺れる草（影より下） ---------- */
      for (const it of scenery.items) {
        if (it.kind !== 'grass') continue;
        if (!inView(it.x, it.y, 16)) continue;
        const f = Math.floor(wrap(worldT * 1.9 + it.phase, 3));
        pushSprite(sprites, 'grass_' + f, it.x, it.y, cam, { color: [0.82, 0.95, 0.94, 0.92] });
      }

      /* ---------- 影（全員の足元に先に落とす） ---------- */
      for (const it of scenery.items) {
        if (!inView(it.x, it.y, 80)) continue;
        if (it.kind === 'tree') pushShadow(sprites, it.x, it.y - 4, 46, 0.4, cam);
        else if (it.kind === 'bush') pushShadow(sprites, it.x, it.y - 2, 28, 0.35, cam);
        else if (it.kind === 'rock') pushShadow(sprites, it.x, it.y - 2, 24, 0.4, cam);
        else if (it.kind === 'lantern') pushShadow(sprites, it.x, it.y - 2, 22, 0.42, cam);
        else if (it.kind === 'mushroom') pushShadow(sprites, it.x, it.y - 1, 14, 0.25, cam);
      }
      if (!isTitle) {
        for (const e of s.enemies) {
          if (!inView(e.x, e.y, 50)) continue;
          if (e.isBoss) pushShadow(sprites, e.x, e.y + 4, 70, 0.5, cam);
          else if (e.type === 'bat' || e.type === 'wisp') pushShadow(sprites, e.x, e.y + 2, e.r * 2.2, 0.28, cam);
          else pushShadow(sprites, e.x, e.y + 2, e.r * 2.6 + 4, 0.42, cam);
        }
      }
      pushShadow(sprites, p.x, p.y + 1, isTitle ? 26 : 26, 0.5, cam);

      /* ---------- Y ソートするスプライト ---------- */
      const drawables = [];
      for (const it of scenery.items) {
        if (it.kind === 'grass') continue;
        if (!inView(it.x, it.y, 96)) continue;
        drawables.push({ y: it.y, k: 'prop', it });
      }
      if (!isTitle) {
        for (const c of s.crystals) drawables.push({ y: c.y, k: 'crystal', o: c });
        for (const h of s.hearts) drawables.push({ y: h.y, k: 'heart', o: h });
        for (const e of s.enemies) {
          if (inView(e.x, e.y, 90)) drawables.push({ y: e.y, k: 'enemy', o: e });
        }
      }
      drawables.sort((a, b) => a.y - b.y);

      let bossEnt = null;
      if (!isTitle) {
        for (const e of s.enemies) if (e.isBoss && !e.dead) { bossEnt = e; break; }
      }
      for (const d of drawables) {
        if (d.k === 'prop') {
          const it = d.it;
          if (it.kind === 'tree') pushSprite(sprites, 'tree_' + it.v, it.x, it.y, cam);
          else if (it.kind === 'bush') pushSprite(sprites, 'bush_' + it.v, it.x, it.y, cam);
          else if (it.kind === 'rock') pushSprite(sprites, 'rock_' + it.v, it.x, it.y, cam);
          else if (it.kind === 'mushroom') pushSprite(sprites, 'mushroom_' + it.v, it.x, it.y, cam);
          else if (it.kind === 'lantern') {
            pushSprite(sprites, 'lantern', it.x, it.y, cam);
            const fl = 0.9 + 0.1 * Math.sin(worldT * 7.3 + it.x * 0.1);
            pushGlow(glows, it.x, it.y - 16, 28 * fl, GLOW_WARM, 0.34);
            pushGlow(glows, it.x, it.y - 16, 9, GLOW_GOLD, 0.5);
            addLight(it.x, it.y - 12, 88, GLOW_WARM, 0.4 * fl);
          }
        } else if (d.k === 'crystal') {
          const c = d.o;
          const fi = Math.floor(wrap(worldT * 5 + c.seed, 3));
          const bob = Math.round(Math.sin(worldT * 4 + c.seed * 2) * 1.4);
          pushSprite(sprites, 'crystal_' + fi, c.x, c.y + bob, cam, { color: [1.1, 1.15, 1.2, 1] });
          pushGlow(glows, c.x, c.y - 2 + bob, 13, GLOW_TEAL, 0.55 + 0.15 * Math.sin(worldT * 5 + c.seed));
          if (c.magnet) pushGlow(glows, c.x, c.y, 6, GLOW_GOLD, 0.5);
        } else if (d.k === 'heart') {
          const h = d.o;
          const fi = Math.floor(wrap(worldT * 4 + h.seed, 2));
          const bob = Math.round(Math.sin(worldT * 3.5 + h.seed) * 1.5);
          pushSprite(sprites, 'heart_' + fi, h.x, h.y + bob, cam);
          pushGlow(glows, h.x, h.y - 2 + bob, 18, [1.0, 0.55, 0.62], 0.55);
          if (inView(h.x, h.y, 20)) addLight(h.x, h.y, 36, [1.0, 0.52, 0.55], 0.16);
        } else if (d.k === 'enemy') {
          drawEnemy(s, d.o, sprites, fxVerts, glows, lights, cam, worldT, worldT, addLight, inView);
          if (d.o.isBoss) bossEnt = d.o;
        }
      }
      // 俊足の残像：古いものから順に。スピードが高いほど濃く・長く・色が増える
      if (!isTitle && after.ghosts.length) {
        const echoGlow = after.boost >= 0.2 && !lowFx;
        for (const g of after.ghosts) {
          const u = clamp(g.age / g.life, 0, 1);
          const fade = Math.pow(1 - u, 1.05);
          const c = ECHO_COLS[g.pal % ECHO_COLS.length];
          const a = g.alpha * fade;
          if (a <= 0.012) continue;
          pushSprite(sprites, g.frame, g.x, g.y, cam, { flip: g.flip, color: [c[0], c[1], c[2], a] });
          if (echoGlow) pushGlow(glows, g.x, g.y - 16, 9 + after.boost * 3, c, a * 0.16);
        }
      }
      // 速度に応じた曳光（高速度ほど長く・多く）
      if (!isTitle && after.boost >= 0.2 && p.moving && !s.flags.clearing) {
        const spd = Math.hypot(p.vx, p.vy);
        if (spd > 12) {
          const ux = p.vx / spd, uy = p.vy / spd;
          const n = lowFx ? 2 : Math.min(8, Math.round(2 + Math.min(2, after.boost) * 4));
          for (let i = 0; i < n; i++) {
            const dist = 10 + i * (8 + after.boost * 4) + Math.sin(worldT * 19 + i * 2.3) * 2;
            const gx = p.x - ux * dist + (i % 2 ? 1 : -1) * uy * 3;
            const gy = p.y - 18 - uy * dist + (i % 2 ? 1 : -1) * ux * 3;
            const pc = ECHO_COLS[(after.palIdx + i) % (after.boost < 0.5 ? 2 : 3)];
            pushGlow(glows, gx, gy, 6 - i * 0.4 + after.boost * 1.6, pc, clamp(0.16 * Math.exp(-i * 0.2) * (0.5 + after.boost * 0.45), 0, 0.3));
          }
        }
      }
      // 視認性最優先：魔法使いはつねに魔物の手前に描く
      drawPlayer(s, p, sprites, glows, lights, cam, worldT, isTitle, addLight);
      if (!isTitle) drawBarrier(s, p, fxVerts, glows, cam, worldT, lowFx);

      if (isTitle) {
        // タイトル：友好的な精霊の光と、祭壇のルーン
        for (let i = 0; i < 3; i++) {
          const a = worldT * 0.55 + i * (TAU / 3);
          const sx = p.x + Math.cos(a) * (44 + i * 10);
          const sy = p.y - 20 + Math.sin(a) * 20 - i * 6;
          const bob = Math.round(Math.sin(worldT * 2 + i * 2) * 3);
          pushSprite(sprites, 'spirit_' + (i % 2), sx, sy + bob, cam, { color: [1, 1, 1, 0.9] });
          pushGlow(glows, sx, sy + bob, 26, GLOW_TEAL, 0.55);
          // 光の粒の尾
          for (let k = 1; k <= 3; k++) {
            const ax = p.x + Math.cos(a - k * 0.16) * (44 + i * 10);
            const ay = p.y - 20 + Math.sin(a - k * 0.16) * 20 - i * 6 + bob;
            pushGlow(glows, ax, ay, 8 - k, GLOW_TEAL, 0.28 - k * 0.05);
          }
        }
        // 祭壇の周りを回る星
        for (let i = 0; i < 4; i++) {
          const a = worldT * 0.42 + i * (Math.PI / 2);
          const sx = CFG.START.x + Math.cos(a) * 52;
          const sy = CFG.START.y - 2 + Math.sin(a) * 34;
          pushGlow(glows, sx, sy, 8 + 2 * Math.sin(worldT * 3 + i), GLOW_GOLD, 0.55);
        }
      }

      /* ---------- プレイヤーの弾・ボス弾・精霊 ---------- */
      if (!isTitle) {
        for (const sh of s.shots) {
          if (!inView(sh.x, sh.y, 30)) continue;
          const fi = Math.floor(wrap(worldT * 14 + sh.seed, 2));
          pushSprite(sprites, 'fireball_' + fi, sh.x, sh.y - 4, cam, { color: [1.12, 1.08, 1.0, 1] });
          pushGlow(glows, sh.x, sh.y - 4, 18, GLOW_WARM, 0.34);
          pushGlow(glows, sh.x, sh.y - 4, 7, [1.0, 0.86, 0.55], 0.4);
          addLight(sh.x, sh.y - 4, 40, GLOW_WARM, 0.28);
          // 尾
          const sp = Math.hypot(sh.vx, sh.vy) || 1;
          for (let k = 1; k <= 2; k++) {
            pushGlow(glows, sh.x - (sh.vx / sp) * k * 7, sh.y - 4 - (sh.vy / sp) * k * 7, 12 - k * 3, GLOW_WARM, 0.32 - k * 0.09);
          }
        }
        for (const o of (s.homings || [])) {
          if (!inView(o.x, o.y, 46)) continue;
          const u = clamp(o.traveled / Math.max(1, o.maxDist), 0, 1);
          const baseHue = (((o.hue0 + worldT * 0.2 + u * 0.55) % 1) + 1) % 1;
          const hc = hslRgb(baseHue, 0.95, 0.56);
          const trail = o.trail || [];
          const step = lowFx ? 2 : 1;
          const start = lowFx ? Math.max(0, trail.length - 6) : 0;
          for (let k = start; k < trail.length; k += step) {
            const pt = trail[k];
            if (!inView(pt.x, pt.y, 22)) continue;
            const f = trail.length > 1 ? k / (trail.length - 1) : 1;
            const hue = (((baseHue + (k - trail.length) * 0.055) % 1) + 1) % 1;
            const tc = hslRgb(hue, 1, 0.53);
            const rad = (lowFx ? 1.6 : 1.0) + f * (lowFx ? 1.6 : 2.0);
            const al = (0.035 + f * 0.15) * (lowFx ? 0.8 : 1);
            if ((k & 1) === 0 || k === trail.length - 1) pushGlow(glows, pt.x, pt.y, rad, tc, al);
            if (!lowFx && k % 5 === 0) pushGlow(glows, pt.x, pt.y, rad * 0.28, [1, 1, 1], al * 0.35);
            // ピクセル調の虹の粒を尾に並べる
            const pi = Math.floor((((baseHue + (k - trail.length) * 0.085) % 1) + 1) % 1 * RAINBOW_HEX.length) % RAINBOW_HEX.length;
            const size = (k % 3 === 0 || k === trail.length - 1) ? 2 : 1;
            pushPix(sprites, pt.x, pt.y - 1, cam, size, RAINBOW_HEX[(pi + k) % RAINBOW_HEX.length], (0.56 + f * 0.38) * (lowFx ? 0.75 : 1));
            if (size === 2 && !lowFx) pushPix(sprites, pt.x + 0.5, pt.y - 0.5, cam, 1, '#ffffff', 0.26 + f * 0.42);
          }
          // 尾に舞う小さな星屑
          if (!lowFx && trail.length > 3) {
            for (let k = Math.max(0, trail.length - 3); k < trail.length; k += 2) {
              const pt = trail[k];
              const hue = (((baseHue + (k - trail.length) * 0.12 + 0.5) % 1) + 1) % 1;
              const sc = hslRgb(hue, 1, 0.68);
              pushSprite(sprites, 'star_fx', pt.x + Math.sin(worldT * 9 + k + o.seed) * 2.5, pt.y + Math.cos(worldT * 7 + k + o.seed) * 2.5,
                cam, { scale: 0.42, color: [sc[0] * 1.3, sc[1] * 1.3, sc[2] * 1.3, 0.48] });
            }
          }
          const fi = Math.floor(wrap(worldT * 16 + o.seed, 2));
          pushSprite(sprites, 'homing_' + fi, o.x, o.y, cam, { scale: 1.14, color: [hc[0] * 1.24 + 0.08, hc[1] * 1.24 + 0.08, hc[2] * 1.24 + 0.08, 1] });
          pushGlow(glows, o.x, o.y, 8, hc, 0.13 + (o.lv >= 5 ? 0.03 : 0));
          pushGlow(glows, o.x, o.y, 1.2, [1, 1, 1], 0.22);
          addLight(o.x, o.y, 30, hc, 0.1);
        }
        for (const b of s.bullets) {
          if (!inView(b.x, b.y, 30)) continue;
          const fi = Math.floor(wrap(worldT * 9 + b.seed, 2));
          pushSprite(sprites, 'darkorb_' + fi, b.x, b.y - 2, cam);
          pushGlow(glows, b.x, b.y - 2, 16, GLOW_PINK, 0.34);
          pushGlow(glows, b.x, b.y - 2, 6, [1.0, 0.8, 0.98], 0.4);
          addLight(b.x, b.y - 2, 30, GLOW_PINK, 0.16);
        }
        // 精霊
        if (s.skills.spirit > 0) {
          const pos = Logic._internals.spiritPositions(s);
          for (let i = 0; i < pos.length; i++) {
            const sp = pos[i];
            const bob = Math.sin(worldT * 5 + i * 2.1) * 2;
            pushSprite(sprites, 'spirit_' + (i % 2), sp.x, sp.y + bob, cam, { color: [1.05, 1.1, 1.1, 0.95] });
            pushGlow(glows, sp.x, sp.y + bob, 15, GLOW_TEAL, 0.34);
            pushGlow(glows, sp.x, sp.y + bob, 5, [0.9, 1.0, 1.0], 0.42);
            addLight(sp.x, sp.y + bob, 32, GLOW_TEAL, 0.16);
            const a = sp.a;
            for (let k = 1; k <= 2; k++) {
              pushGlow(glows, p.x + Math.cos(a - k * 0.22) * CFG.SPIRIT_R[s.skills.spirit],
                p.y - 6 + Math.sin(a - k * 0.22) * CFG.SPIRIT_R[s.skills.spirit] * 0.72 + bob,
                12 - k * 3, GLOW_TEAL, 0.3 - k * 0.08);
            }
          }
        }
      }

      /* ---------- FX（リング・火花・雷） ---------- */
      for (const f of s.fx) {
        const u = clamp(f.t / f.maxLife, 0, 1);
        const fade = 1 - u;
        if (f.type === 'spark') {
          const a = clamp(fade * 1.15, 0, 1);
          if (f.glow) pushGlow(glows, f.x, f.y, 10 + f.size * 3, rgb(f.color), a * 0.5);
          else pushPix(fxVerts, f.x, f.y, cam, f.size, f.color, a);
        } else if (f.type === 'twinkle') {
          const c = rgb(f.color);
          const sz = f.size || 1;
          const pulse = 0.6 + 0.4 * Math.sin(u * Math.PI * 1.6 + (f.phase || 0));
          const a = clamp(fade * 1.18, 0, 1);
          if (f.glow) pushGlow(glows, f.x, f.y, 4 + sz * 2.5, c, a * 0.26 * pulse);
          if (!lowFx) {
            pushGlow(glows, f.x, f.y, 1.2 + sz * 0.6, [1, 1, 1], a * 0.28);
            pushSprite(fxVerts, 'star_fx', f.x, f.y, cam, {
              scale: (0.6 + sz * 0.3) * (0.72 + 0.28 * pulse),
              color: [c[0] * 1.45, c[1] * 1.45, c[2] * 1.45, a],
            });
            const arm = 3 + sz * 1.4;
            pushPix(fxVerts, f.x - arm, f.y, cam, 1, f.color, a * 0.75 * pulse);
            pushPix(fxVerts, f.x + arm, f.y, cam, 1, f.color, a * 0.75 * pulse);
            pushPix(fxVerts, f.x, f.y - arm, cam, 1, f.color, a * 0.75 * pulse);
            pushPix(fxVerts, f.x, f.y + arm, cam, 1, f.color, a * 0.75 * pulse);
            pushPix(fxVerts, f.x, f.y, cam, 1, '#ffffff', a * 0.85);
          } else {
            pushSprite(fxVerts, 'star_fx', f.x, f.y, cam, { scale: 0.58, color: [c[0] * 1.45, c[1] * 1.45, c[2] * 1.45, a] });
          }
        } else if (f.type === 'frost') {
          const sc = (0.45 + 0.82 * (1 - Math.pow(1 - u, 2.2))) * (f.r || 1);
          pushSprite(fxVerts, 'frost_fx', f.x, f.y, cam, { scale: sc, color: [1.0, 1.08, 1.18, fade * 0.95] });
          pushGlow(glows, f.x, f.y, 10 + 16 * u * (f.r || 1), [0.55, 0.88, 1.08], fade * 0.18);
        } else if (f.type === 'ice') {
          const a = clamp(fade * 1.45, 0, 1);
          pushSprite(fxVerts, 'ice_bit_' + ((f.frame || 0) % 2), f.x, f.y, cam, { scale: (f.size || 1) * 1.15, color: [1.02, 1.04, 1.08, a] });
          if (f.color === '#ffffff') pushGlow(glows, f.x, f.y, 5, [0.65, 0.92, 1.1], a * 0.3);
        } else if (f.type === 'ring') {
          const rad = lerp(f.r0, f.r1, 1 - Math.pow(1 - u, 2));
          const col = rgb(f.color);
          const name = u < 0.5 ? 'ring_fx_thin' : 'ring_fx';
          const sz = Math.max(8, Math.round(rad * 2.6));
          pushFrameRect(fxVerts, name, Math.round(f.x - cam.x - sz / 2), Math.round(f.y - cam.y - sz / 2), sz, sz, [col[0] * 1.5 + 0.25, col[1] * 1.5 + 0.25, col[2] * 1.5 + 0.25], fade * 0.95);
          pushGlow(glows, f.x, f.y, rad * 1.1 + 8, col, fade * 0.16);
        } else if (f.type === 'runeBurst') {
          const e = 1 - Math.pow(1 - u, 2.4);
          const rad = f.r * (0.55 + 0.72 * e);
          const w = Math.round(96 * rad / 44), h = w;
          const x0 = Math.round(f.x - cam.x - w / 2), y0 = Math.round(f.y - cam.y - h / 2);
          pushFrameRect(fxVerts, 'rune_circle', x0, y0, w, h, [1.28, 1.02, 1.38], fade * 0.8);
          const w2 = Math.round(w * 0.62);
          pushFrameRect(fxVerts, 'ring_fx', Math.round(f.x - cam.x - w2 / 2), Math.round(f.y - cam.y - w2 / 2), w2, w2, [1.6, 1.3, 0.72], fade * 0.85);
          pushGlow(glows, f.x, f.y, rad * 1.4, GLOW_TEAL, fade * 0.24);
          pushGlow(glows, f.x, f.y, rad * 0.75, GLOW_GOLD, fade * 0.24);
        } else if (f.type === 'bolt') {
          drawBolt(f, fxVerts, glows, cam, fade);
        }
      }

      // 追加のアルファ合成バッチ（火花・雷・リング）→ スプライトに重ねる
      if (fxVerts.length) {
        // 既に sprites は描画前なので、1つのバッチにまとめると順序が保たれる
      }
      if (sprites.length) eng.drawAtlasBatch(sprites);
      if (fxVerts.length) eng.drawAtlasBatch(fxVerts);

      /* ---------- 環境の光（祭壇・池・キノコ） ---------- */
      for (const gs of scenery.glowSpots) {
        if (!inView(gs.x, gs.y, 80)) continue;
        if (gs.c === 'warm') {
          // 灯籠は上の prop ループで加算済み
        } else if (gs.c === 'teal') {
          const tw = 0.6 + 0.3 * Math.sin(worldT * 2.6 + gs.x * 0.2);
          pushGlow(glows, gs.x, gs.y, gs.r, GLOW_TEAL, 0.34 * tw);
        } else if (gs.c === 'rune') {
          const pulse = 0.13 + 0.05 * Math.sin(worldT * 1.6);
          pushGlow(glows, gs.x, gs.y, gs.r, GLOW_TEAL, pulse);
        }
      }
      if (!isTitle) {
        // ボスのコア付近の淡い紫
        if (bossEnt && inView(bossEnt.x, bossEnt.y, 80)) {
          pushGlow(glows, bossEnt.x, bossEnt.y - 25, 70, GLOW_PURPLE, 0.2 + 0.05 * Math.sin(worldT * 4));
        }
      }

      /* ---------- 蛍と舞う光 ---------- */
      const fireflyFade = (1 - dawn * 0.85);
      if (!lowFx || isTitle) {
        const count = lowFx ? 26 : fireflies.length;
        for (let i = 0; i < count; i++) {
          const ff = fireflies[i];
          const fx = ff.x + Math.sin(worldT * ff.speed + ff.phase) * ff.rx;
          const fy = ff.y + Math.cos(worldT * ff.speed * 0.83 + ff.phase * 1.7) * ff.ry;
          if (!inView(fx, fy, 14)) continue;
          const blink = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(worldT * (1.5 + (i % 5) * 0.23) + ff.phase * 2.3));
          const col = ff.warm ? [0.95, 0.95, 0.48] : [0.5, 0.95, 0.88];
          pushGlow(glows, fx, fy, ff.r, col, blink * 0.8 * fireflyFade);
          if (blink > 0.62) pushGlow(glows, fx, fy, ff.r * 0.35, [1, 1, 0.9], 0.8 * fireflyFade);
        }
      }
      // 池の月あかりと揺らめき
      if (inView(640, 600, 100)) {
        const t = worldT;
        pushGlow(glows, 616, 584, 54, GLOW_CYAN, 0.10 + 0.03 * Math.sin(t * 1.4));
        pushGlow(glows, 604 + Math.sin(t * 0.9) * 4, 578 + Math.cos(t * 1.3) * 2, 18, [0.8, 0.95, 1.0], 0.22 + 0.07 * Math.sin(t * 2.2));
        for (let k = 0; k < 3; k++) {
          const th = t * 0.9 + k * 2.1;
          pushGlow(glows, 606 + Math.cos(th) * 22 + Math.sin(th * 1.7) * 5, 582 + Math.sin(th * 0.8) * 10, 6, [0.85, 1, 1], 0.26);
        }
      }

      // 設置魔法陣の光（チャージで強まり、星屑が周回する）
      if (!isTitle) {
        for (const r of s.runes) {
          if (!inView(r.x, r.y, r.radius + 36)) continue;
          const ta = clamp(r.age / r.fuse, 0, 1);
          const charge = clamp((ta - 0.4) / 0.6, 0, 1);
          const pulse = 0.5 + 0.5 * Math.sin(worldT * (4 + ta * 12) + r.seed);
          const ease = clamp(r.age / 0.22, 0, 1);
          pushGlow(glows, r.x, r.y - 2, r.radius * (1.05 + 0.2 * charge), GLOW_TEAL, (0.05 + 0.045 * pulse + 0.085 * charge) * ease);
          pushGlow(glows, r.x, r.y - 2, r.radius * 0.5 * (0.7 + 0.3 * charge), GLOW_GOLD, (0.035 + 0.14 * charge * (0.6 + 0.4 * pulse)) * ease);
          const orbitN = lowFx ? 3 : 4 + (r.lv >= 4 ? 1 : 0);
          for (let k = 0; k < orbitN; k++) {
            const a = worldT * (1.3 + charge * 2.4 + r.lv * 0.1) + r.seed + k * (TAU / orbitN);
            const gx = r.x + Math.cos(a) * r.radius * 0.82;
            const gy = r.y - 2 + Math.sin(a) * r.radius * 0.6;
            pushGlow(glows, gx, gy, 3.2 + charge * 2 + (k % 2) * 1.2, k % 2 ? GLOW_GOLD : GLOW_CYAN, (0.30 + 0.16 * charge) * ease);
          }
        }
      }

      // 舞う木の葉・光の粒は、スプライトの上に別バッチで描く

      /* ---------- プレイヤーの灯り（ライト合成） ---------- */
      // プレイヤー周囲の主光源（ゆらぎ）。光だまりは地面パスで描くので、ここは控えめに。
      const staffX = p.x + (p.dir === 1 ? -10 : p.dir === 2 ? 10 : -13);
      const staffY = p.y - 34 + (p.castT > 0 ? -2 : 0);
      pushGlow(glows, staffX, staffY, 11, GLOW_GOLD, 0.40 * flick);
      pushGlow(glows, p.x, p.y - 16, 46, GLOW_WARM, 0.05 + 0.01 * flick);
      if (p.castT > 0) pushGlow(glows, staffX, staffY, 17, GLOW_GOLD, 0.2);
      addLight(p.x, p.y + 4, 108, GLOW_WARM, 0.36 * flick);
      addLight(staffX, staffY, 42, GLOW_GOLD, 0.10);

      /* ---------- ボスの場の光 ---------- */
      if (bossEnt && !isTitle) {
        const enr = s.flags.dawn;
        const pulse = 0.82 + 0.18 * Math.sin(worldT * 5.2);
        pushGlow(glows, bossEnt.x, bossEnt.y - 28, 40, enr ? GLOW_RED : GLOW_PINK, 0.34 * pulse);
        pushGlow(glows, bossEnt.x, bossEnt.y - 28, 16, [1.0, 0.86, 1.0], 0.45 * pulse);
        addLight(bossEnt.x, bossEnt.y - 20, 138, enr ? GLOW_RED : GLOW_PURPLE, 0.38 * pulse);
      }

      /* ---------- ポストプロセス ---------- */
      const dawnCur = clamp(dawn, 0, 1);
      const nightAmb = [0.60, 0.68, 0.97];
      const dawnAmb = [1.14, 0.9, 0.72];
      let ambient = nightAmb.map((v, i) => lerp(v, dawnAmb[i], dawnCur));
      if (bossMix > 0.01) {
        const bossAmb = [0.52, 0.50, 0.84];
        ambient = ambient.map((v, i) => lerp(v, bossAmb[i], bossMix * 0.6 * (1 - dawnCur)));
      }
      const nightFog = [0.36, 0.58, 0.80];
      const dawnFog = [1.0, 0.78, 0.58];
      const fogColor = nightFog.map((v, i) => lerp(v, dawnFog[i], dawnCur));
      let fogAmt = isTitle ? 0.2 : 0.15 + 0.06 * bossMix;
      if (lowFx) fogAmt = 0;
      if (isTitle) fogAmt += 0.03;
      const hurt = (!isTitle && p.hurtFlash > 0) ? clamp(p.hurtFlash * 0.85 + (p.hp <= 1 && s.phase !== 'result' ? 0.16 + 0.05 * Math.sin(worldT * 5) : 0), 0, 0.85) : 0;
      const flash = clamp(state.sFlash, 0, 0.85);
      let hurtColor = [0.88, 0.12, 0.18];

      eng.composite({
        camX, camY,
        ambient,
        fogColor,
        hurtColor,
        time: worldT,
        fog: fogAmt,
        dawn: dawnCur,
        hurt,
        flash,
        boss: bossMix * (1 - dawnCur * 0.6),
        quant: !lowFx,
        lights,
      });

      /* ---------- 加算グロー（画面座標） ---------- */
      const glowVerts = [];
      for (const g of glows) {
        const sx = Math.round(g.x - camX), sy = Math.round(g.y - camY);
        const rr = g.r;
        if (sx + rr < 0 || sy + rr < 0 || sx - rr > viewW || sy - rr > viewH) continue;
        const a = g.a;
        if (a <= 0.004) continue;
        quad(glowVerts, sx - rr, sy - rr, sx + rr, sy + rr, 0, 1, 1, 0,
          g.c[0], g.c[1], g.c[2], a);
      }
      eng.drawGlowBatch(glowVerts);

      /* ---------- オーバーレイ（ジョイスティック・ボス方向） ---------- */
      const overlay = [];
      if (!isTitle && scene.joy && scene.joy.active) {
        const j = scene.joy;
        const ringSize = Math.round((j.maxB + 17) * 2);
        const knobSize = 34;
        const fr = F.joy_ring;
        if (fr) {
          quad(overlay, j.ox - ringSize / 2, j.oy - ringSize / 2, j.ox + ringSize / 2, j.oy + ringSize / 2,
            fr.u0, fr.vT, fr.u1, fr.vB, 1, 1, 1, 0.82);
        }
        const kn = F.joy_knob;
        if (kn) {
          const kx = j.ox + clamp(j.kx, -j.maxB, j.maxB);
          const ky = j.oy + clamp(j.ky, -j.maxB, j.maxB);
          quad(overlay, kx - knobSize / 2, ky - knobSize / 2, kx + knobSize / 2, ky + knobSize / 2,
            kn.u0, kn.vT, kn.u1, kn.vB, 1, 1, 1, 0.95);
        }
      }
      if (!isTitle && bossEnt && s.phase !== 'result') {
        const fr = F.boss_marker;
        if (fr) {
          const bx = bossEnt.x - camX, by = bossEnt.y - 30 - camY;
          const margin = 20;
          if (bx < margin || bx > viewW - margin || by < margin + 54 || by > viewH - margin) {
            const cx = viewW / 2, cy = viewH / 2;
            let dx = bx - cx, dy = by - cy;
            const d = Math.hypot(dx, dy) || 1;
            dx /= d; dy /= d;
            const hw = viewW / 2 - margin, hh = viewH / 2 - margin;
            const tx = Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : 1e9;
            const ty = Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : 1e9;
            const t = Math.min(tx, ty);
            const mx = Math.round(cx + dx * t), my = Math.round(cy + dy * t);
            const pulse = 1 + 0.12 * Math.sin(worldT * 6);
            const sz = Math.round(24 * pulse);
            quad(overlay, mx - sz / 2, my - sz / 2, mx + sz / 2, my + sz / 2,
              fr.u0, fr.vT, fr.u1, fr.vB, 1, 0.92, 1, 0.95);
            // 方角を指す小さな矢先
            const tipX = mx + dx * (sz * 0.78), tipY = my + dy * (sz * 0.78);
            pushPix(overlay, tipX - 2, tipY - 2, { x: 0, y: 0 }, 4, '#ffd6fb', 0.95);
          }
        }
      }
      if (overlay.length) eng.drawOverlayBatch(overlay);
    }

    /* --------------------------------------------------------- 舞う粒の描画 */
    function drawMotes(scene, cam, viewW, viewH, worldT, dawn, lowFx, engine) {
      const v = [];
      const fr = F.white; if (!fr) return;
      const count = lowFx ? 8 : motes.length;
      for (let i = 0; i < count; i++) {
        const m = motes[i];
        const mx = cam.x + wrap(m.seed * viewW + worldT * m.speed * 0.9 + Math.sin(worldT * 0.7 + m.phase) * m.amp, viewW + 30) - 15;
        const my = cam.y + wrap(m.seed * 977 + worldT * m.speed + 30, viewH + 40) - 20;
        const warm = dawn > 0.4 || m.warm;
        const c = warm ? rgb('#ffe3a0') : rgb('#9fe9d8');
        const a = Math.max(0.08, 0.32 + 0.25 * Math.sin(worldT * 1.4 + m.phase));
        const x = Math.round(mx - cam.x), y = Math.round(my - cam.y);
        quad(v, x, y, x + m.size, y + m.size + (warm && dawn > 0.5 ? 1 : 0),
          fr.u0, fr.vT, fr.u1, fr.vB, c[0], c[1], c[2], a);
      }
      if (v.length) engine.drawAtlasBatch(v);
    }

    /* --------------------------------------------------------------- 結界 */
    function drawBarrier(s, p, fxVerts, glows, cam, worldT, lowFx) {
      if (!(p.barrierT > 0) || p.barrierHp <= 0) return;
      const maxHp = Math.max(1, p.barrierMax);
      const ratio = clamp(p.barrierHp / maxHp, 0, 1);
      const flash = clamp(p.barrierFlash || 0, 0, 1);
      const breathe = 0.5 + 0.5 * Math.sin(worldT * (4 + (1 - ratio) * 5));
      const blink = (p.barrierT < 1.1 && Math.floor(worldT * 12) % 2 === 0) ? 0.45 : 1;
      const alpha = clamp((0.58 + 0.15 * breathe + 0.30 * flash) * blink, 0, 1);
      const w = 68 + Math.round(flash * 8 + (1 - ratio) * 2);
      const h = Math.round(w * 1.16);
      const cx = Math.round(p.x - cam.x), cy = Math.round(p.y - 20 - cam.y);
      const tint = [1.10 + flash * 0.9, 1.20 + flash * 0.8, 1.38 + flash * 0.5];
      pushFrameRect(fxVerts, 'barrier_fx', cx - Math.round(w / 2), cy - Math.round(h / 2), w, h, tint, alpha);
      pushGlow(glows, p.x, p.y - 20, 34 + flash * 10, GLOW_CYAN, 0.14 + 0.08 * breathe + 0.26 * flash);
      if (!lowFx) {
        const n = 3;
        for (let k = 0; k < n; k++) {
          const a = worldT * (1.4 + flash * 2.2) + k * (TAU / n);
          pushGlow(glows, p.x + Math.cos(a) * 29, p.y - 20 + Math.sin(a) * 34, 4 + flash * 3, k % 2 ? GLOW_GOLD : GLOW_TEAL, 0.42 * alpha);
        }
      }
    }

    /* ----------------------------------------------------------- プレイヤー */
    function drawPlayer(s, p, v, glows, lights, cam, worldT, isTitle, addLight) {
      let dir = p.dir;
      if (isTitle) dir = 0;
      let base, flip = false;
      if (dir === 1 || dir === 2) { base = 'side'; flip = dir === 1; }
      else if (dir === 3) base = 'up';
      else base = 'down';
      const casting = isTitle ? (Math.sin(worldT * 0.55) > 0.9) : p.castT > 0;
      let frameName;
      if (casting) frameName = 'wiz_' + base + '_cast';
      else if (!isTitle && p.moving) frameName = 'wiz_' + base + '_' + (((Math.floor(p.anim / 2.4) % 2) ? 1 : 2));
      else frameName = 'wiz_' + base + '_0';
      const bob = casting || (!isTitle && p.moving) ? 0 : (isTitle ? (Math.sin(worldT * 2.4) > 0.45 ? -1 : 0) : (Math.sin(p.anim) > 0.55 ? -1 : 0));
      const tint = [1, 1, 1, 1];
      if (!isTitle && p.hurtFlash > 0) {
        tint[0] = 1 + p.hurtFlash * 0.9; tint[1] = 1 - p.hurtFlash * 0.25; tint[2] = 1 - p.hurtFlash * 0.2;
      } else if (casting) {
        tint[0] = 1.1; tint[1] = 1.06; tint[2] = 0.98;
      }
      if (!isTitle && p.invuln > 0 && p.hurtFlash > 0.2 && Math.floor(worldT * 22) % 2 === 0) {
        tint[3] = 0.45;
      }
      pushSprite(v, frameName, p.x, p.y + 1 + bob, cam, { flip, color: tint });
    }

    /* ------------------------------------------------------------- 魔物 */
    function drawEnemy(s, e, v, fxVerts, glows, lights, cam, worldT, animT, addLight, inView) {
      const def = ETYPES[e.type];
      if (!def) return;
      const fi = Math.floor(e.anim * def.fps);
      let name, wx = e.x, wy = e.y + 2, flip = false;
      let alpha = 1;
      const tint = [1, 1, 1, 1];
      if (e.flash > 0) {
        const f = e.flash / 0.12;
        tint[0] = 1 + f * 1.3; tint[1] = 1 + f * 1.1; tint[2] = 1 + f * 0.9;
      }
      if (e.slowT > 0) {
        tint[0] *= 0.78; tint[1] *= 0.94; tint[2] = Math.min(2.2, tint[2] * 1.15);
      }
      if (e.isBoss) {
        const enr = s.flags.dawn;
        name = 'boss_' + (fi % 3);
        wy = e.y + 4 + Math.round(Math.sin(animT * 2.2) * 2);
        if (enr) { tint[0] *= 1.16; tint[1] *= 0.92; tint[2] *= 1.02; }
        if (e.flash > 0) { tint[0] += 0.25; tint[1] += 0.15; }
      } else if (e.type === 'slime') {
        name = 'slime_' + (fi % 2);
      } else if (e.type === 'bat') {
        name = 'bat_' + (fi % 3);
        wy = e.y - 6 + Math.round(Math.sin(animT * 7 + e.seed) * 2.5);
      } else if (e.type === 'wisp') {
        name = 'wisp_' + (fi % 3);
        wy = e.y - 9 + Math.round(Math.sin(animT * 3.2 + e.seed) * 2.5);
        pushGlow(glows, e.x, e.y - 10, 20, GLOW_CYAN, 0.36 + 0.1 * Math.sin(worldT * 6 + e.seed));
        addLight(e.x, e.y - 8, 34, GLOW_CYAN, 0.16);
      } else if (e.type === 'wolf') {
        name = 'wolf_' + (fi % 2);
        flip = s.player.x < e.x;
      } else if (e.type === 'thorn') {
        name = 'thorn_' + (fi % 2);
      } else if (e.type === 'wraith') {
        name = 'wraith_' + (fi % 2);
        wy = e.y - 1 + Math.round(Math.sin(animT * 2.6 + e.seed) * 2);
        alpha = 0.9;
        pushGlow(glows, e.x, e.y - 13, 22, GLOW_PURPLE, 0.32);
      } else if (e.type === 'treant') {
        name = 'treant_' + (fi % 2);
        pushGlow(glows, e.x, e.y - 12, 34, [0.65, 0.95, 0.72], 0.14);
      } else {
        name = 'slime_0';
      }
      tint[3] *= alpha;
      if (!name || !F[name]) return;
      const fr = F[name];
      const slowed = e.slowT > 0 && !e.dead;
      let iceFade = 1, iceStrength = 0.55, icePulse = 1, iceScale = 1;
      if (slowed) {
        iceStrength = clamp((e.slowF || 0.25) / 0.53, 0.45, 1);
        icePulse = 0.86 + 0.14 * Math.sin(worldT * (4.5 + iceStrength * 2.5) + e.id * 1.9);
        iceFade = clamp(e.slowT / 0.35, 0, 1);
        iceScale = (e.isBoss ? 0.95 : 0.78 + iceStrength * 0.30) * clamp(e.r / 8, 0.9, 1.3);
        // 奥側の氷の結晶（足元に張り付く）
        pushSprite(v, 'ice_cluster_0', e.x - e.r * 0.62, e.y + 3, cam, { scale: iceScale, color: [0.95, 0.99, 1.08, 0.95 * iceFade] });
        pushSprite(v, 'ice_cluster_1', e.x + e.r * 0.66, e.y + 3, cam, { flip: true, scale: iceScale * 0.92, color: [0.95, 0.99, 1.08, 0.95 * iceFade] });
      }
      pushSprite(v, name, wx, wy, cam, { flip, color: tint });
      if (slowed) {
        // 手前の結晶片（体を霜が包む）
        pushSprite(v, 'ice_bit_' + (Math.floor(worldT * 2.2 + e.id) % 2), e.x - e.r * 0.52, e.y + 1, cam, { scale: 2.0 * iceScale, color: [0.96, 1.0, 1.08, 0.9 * iceFade] });
        pushSprite(v, 'ice_bit_' + (Math.floor(worldT * 2.2 + e.id + 1) % 2), e.x + e.r * 0.5, e.y - 1, cam, { flip: true, scale: 1.55 * iceScale, color: [0.96, 1.0, 1.08, 0.82 * iceFade * icePulse] });
        // 頭上に揺れる雪紋バッジ（氷結状態の目印）
        if (!e.isBoss && e.type !== 'treant') {
          const topY = wy - (fr ? fr.ay : 20);
          pushSprite(v, 'ice_badge', e.x + Math.sin(worldT * 2.1 + e.seed) * 1.5, topY - 5 + Math.sin(worldT * 2.8 + e.seed) * 1.5, cam,
            { scale: 1.0, color: [0.95, 1.0, 1.1, 0.95 * iceFade] });
        }
        pushGlow(glows, e.x, e.y - 10, 17 + iceStrength * 8, [0.55, 0.88, 1.08], (0.15 + iceStrength * 0.09) * icePulse * iceFade);
        // 冷気の粒
        for (let k = 0; k < 2; k++) {
          const ph = worldT * (1.5 + k * 0.45) + (e.seed || 0) + k * 2.4;
          const fx = e.x + Math.sin(ph * 1.7) * (e.r * 0.9 + 4);
          const fy = e.y - 4 - ((ph * 9) % 18) - k * 3;
          pushGlow(glows, fx, fy, 2.4, [0.75, 0.95, 1.1], 0.3 * iceFade);
        }
      }
      // 古樹のミニ HP バー
      if (e.type === 'treant' && e.hp < e.maxHp) {
        const w = 26, x = Math.round(e.x - cam.x - w / 2), y = Math.round(e.y - cam.y - 46);
        pushRectWorld(fxVerts, x - 1, y - 1, w + 2, 5, [0.04, 0.07, 0.14], 0.85);
        const ratio = clamp(e.hp / e.maxHp, 0, 1);
        pushRectWorld(fxVerts, x, y, Math.round(w * ratio), 3, [0.45, 0.9, 0.62], 0.95);
      }
      // 影の上に落ちる小さな光（ボス以外）
      if (e.type === 'bat') pushGlow(glows, e.x, e.y - 8, 7, [1.0, 0.8, 0.45], 0.55);
    }

    /* ------------------------------------------------------------- 雷 */
    function drawBolt(f, v, glows, cam, fade) {
      const pts = f.points;
      if (!pts || pts.length < 2) return;
      const col = rgb(f.color);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const nx = -dy / d, ny = dx / d;
        const steps = Math.max(4, Math.floor(d / 5));
        let px0 = a.x, py0 = a.y;
        for (let k = 1; k <= steps; k++) {
          const t = k / steps;
          const jitter = k === steps ? 0 : (hash(i * 53.1 + k * 17.7) - 0.5) * 14;
          const x = a.x + dx * t + nx * jitter;
          const y = a.y + dy * t + ny * jitter;
          const segs = Math.max(1, Math.ceil(Math.hypot(x - px0, y - py0) / 1.6));
          for (let q = 0; q < segs; q++) {
            const tt = q / segs;
            const qx = px0 + (x - px0) * tt, qy = py0 + (y - py0) * tt;
            // 外側の黄色
            pushPix(v, qx - 1.5, qy - 1.5, { x: 0, y: 0 }, 3, '#ffd45e', fade * 0.9);
            pushPix(v, qx, qy, { x: 0, y: 0 }, 2, '#fff3a8', fade * 0.95);
            if (q % 2 === 0) pushPix(v, qx, qy, { x: 0, y: 0 }, 1, '#ffffff', fade);
          }
          px0 = x; py0 = y;
        }
        pushGlow(glows, a.x, a.y - 6, 30, [1.0, 0.85, 0.45], fade * 0.45);
        pushGlow(glows, b.x, b.y - 6, 34, [1.0, 0.88, 0.5], fade * 0.5);
      }
    }

    /* ------------------------------------------------------------- 公開 */
    function frameOf(name) { return F[name]; }
    function resetSmoothing() {
      state.sDawn = 0; state.sBoss = 0; state.sFlash = 0;
      after.ghosts.length = 0; after.ripples.length = 0;
      after.acc = 0; after.rippleT = 0; after.palIdx = 0;
      after.boost = 0; after.count = 0; after.spawned = 0;
      after.hasLast = false;
    }
    function afterInfo() {
      return { count: after.ghosts.length, boost: after.boost, speedMul: after.speedMul, spawned: after.spawned };
    }

    return { draw, frameOf, resetSmoothing, afterInfo };
  }

  global.Renderer = { create };
})(typeof window !== 'undefined' ? window : globalThis);
