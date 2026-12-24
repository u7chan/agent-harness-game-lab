(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function seededRandom(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  const cache = {};

  function getArmorMaps() {
    if (cache.armor) return cache.armor;
    const size = 512;
    const bumpC = makeCanvas(size, size);
    const roughC = makeCanvas(size, size);
    const bctx = bumpC.getContext('2d');
    const rctx = roughC.getContext('2d');
    const rnd = seededRandom(4217);

    // Base mid-height neutral
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#868686';
    rctx.fillRect(0, 0, size, size);

    // Subtle micro-grain & brushed metal sheen
    for (let i = 0; i < 650; i++) {
      const y = Math.floor(rnd() * size);
      const x = Math.floor(rnd() * size);
      const w = 16 + rnd() * 64;
      const v = Math.floor(118 + rnd() * 24);
      rctx.fillStyle = `rgb(${v},${v},${v})`;
      rctx.fillRect(x, y, w, 1);
    }

    // Panel grid seams (recessed grooves)
    bctx.strokeStyle = '#2d2d2d';
    bctx.lineWidth = 3;
    rctx.strokeStyle = '#d4d4d4';
    rctx.lineWidth = 4;

    const lines = [
      [0, 128, 512, 128],
      [0, 384, 512, 384],
      [128, 0, 128, 512],
      [384, 0, 384, 512],
      [0, 256, 128, 256],
      [384, 256, 512, 256],
      [256, 128, 256, 384],
      [128, 128, 192, 192],
      [384, 128, 320, 192],
    ];
    for (const [x1, y1, x2, y2] of lines) {
      bctx.beginPath(); bctx.moveTo(x1, y1); bctx.lineTo(x2, y2); bctx.stroke();
      rctx.beginPath(); rctx.moveTo(x1, y1); rctx.lineTo(x2, y2); rctx.stroke();
    }

    // Raised bevel highlights along seams
    bctx.strokeStyle = '#a8a8a8';
    bctx.lineWidth = 1.5;
    for (const [x1, y1, x2, y2] of lines) {
      bctx.beginPath(); bctx.moveTo(x1 + 2, y1 + 2); bctx.lineTo(x2 + 2, y2 + 2); bctx.stroke();
    }

    // Rivets
    const rivets = [
      [24, 24], [104, 24], [24, 104], [104, 104],
      [152, 152], [360, 152], [152, 360], [360, 360],
      [408, 24], [488, 24], [408, 488], [488, 488],
      [24, 408], [104, 488], [280, 152], [280, 360],
    ];
    for (const [rx, ry] of rivets) {
      bctx.fillStyle = '#c4c4c4';
      bctx.beginPath(); bctx.arc(rx, ry, 4, 0, Math.PI * 2); bctx.fill();
      bctx.fillStyle = '#3d3d3d';
      bctx.beginPath(); bctx.arc(rx, ry, 2, 0, Math.PI * 2); bctx.fill();
      rctx.fillStyle = '#505050';
      rctx.beginPath(); rctx.arc(rx, ry, 4, 0, Math.PI * 2); rctx.fill();
    }

    // Scuff scratches
    rctx.strokeStyle = '#484848';
    rctx.lineWidth = 1;
    for (let i = 0; i < 45; i++) {
      const sx = rnd() * size;
      const sy = rnd() * size;
      const ang = rnd() * Math.PI * 2;
      const len = 8 + rnd() * 28;
      rctx.beginPath();
      rctx.moveTo(sx, sy);
      rctx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
      rctx.stroke();
    }

    const bumpMap = new THREE.CanvasTexture(bumpC);
    bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
    const roughnessMap = new THREE.CanvasTexture(roughC);
    roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

    cache.armor = { bumpMap, roughnessMap };
    return cache.armor;
  }

  function getDeckTextures(stage) {
    const key = 'deck_' + stage.id;
    if (cache[key]) return cache[key];

    const size = 2048;
    const colorC = makeCanvas(size, size);
    const roughC = makeCanvas(size, size);
    const bumpC = makeCanvas(size, size);
    const ctx = colorC.getContext('2d');
    const rctx = roughC.getContext('2d');
    const bctx = bumpC.getContext('2d');
    const rnd = seededRandom(stage.id.charCodeAt(0) * 997 + stage.id.charCodeAt(2) * 31);

    ctx.scale(2, 2);
    rctx.scale(2, 2);
    bctx.scale(2, 2);
    const drawSize = 1024;
    const cx = 512;
    const cy = 512;

    // Base coat
    ctx.fillStyle = stage.deckBase;
    ctx.fillRect(0, 0, drawSize, drawSize);
    rctx.fillStyle = stage.id === 'polar' ? '#828282' : stage.id === 'orbital' ? '#666666' : '#a8a8a8';
    rctx.fillRect(0, 0, drawSize, drawSize);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, drawSize, drawSize);

    // Surface panel grid
    const tile = stage.id === 'orbital' ? 64 : 80;
    for (let x = 0; x < drawSize; x += tile) {
      for (let y = 0; y < drawSize; y += tile) {
        const shade = (rnd() - 0.5) * 16;
        ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 260})` : `rgba(0,0,0,${-shade / 220})`;
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
        const rv = Math.floor(110 + rnd() * 75);
        rctx.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
        rctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }

    ctx.strokeStyle = stage.id === 'polar' ? 'rgba(40,80,115,0.28)' : 'rgba(0,0,0,0.34)';
    ctx.lineWidth = 2.5;
    bctx.strokeStyle = '#303030';
    bctx.lineWidth = 3;
    for (let i = 0; i <= drawSize; i += tile) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, drawSize); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(drawSize, i); ctx.stroke();
      bctx.beginPath(); bctx.moveTo(i, 0); bctx.lineTo(i, drawSize); bctx.stroke();
      bctx.beginPath(); bctx.moveTo(0, i); bctx.lineTo(drawSize, i); bctx.stroke();
    }

    // Weathering speckles / frost / lava cracks / orbital micro-dots
    if (stage.id === 'basalt') {
      for (let i = 0; i < 24; i++) {
        let px = rnd() * drawSize;
        let py = rnd() * drawSize;
        ctx.strokeStyle = 'rgba(255,95,28,0.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let s = 0; s < 5; s++) {
          px += (rnd() - 0.5) * 90;
          py += (rnd() - 0.5) * 90;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else if (stage.id === 'polar') {
      for (let i = 0; i < 380; i++) {
        const px = rnd() * drawSize;
        const py = rnd() * drawSize;
        const rad = 10 + rnd() * 48;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, 'rgba(235,248,255,0.22)');
        g.addColorStop(1, 'rgba(235,248,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
      }
    } else if (stage.id === 'orbital') {
      // Glowing cyan hex/tech line accents
      ctx.strokeStyle = 'rgba(0,229,255,0.18)';
      ctx.lineWidth = 2;
      for (let i = 0; i < drawSize; i += 128) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, drawSize); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(drawSize, i); ctx.stroke();
      }
    } else {
      // Aero dock grit & tire/blast scuffing
      for (let i = 0; i < 420; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
        ctx.fillRect(rnd() * drawSize, rnd() * drawSize, 3 + rnd() * 14, 2 + rnd() * 6);
      }
    }

    // Concentric tactical spacing rings (helps judge duel distance!)
    const ringRadii = [120, 235, 355, 455, 488];
    ringRadii.forEach((rad, idx) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      if (idx === 3) {
        ctx.strokeStyle = stage.deckAccent;
        ctx.lineWidth = 14;
        ctx.setLineDash([28, 18]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (idx === 4) {
        ctx.strokeStyle = stage.deckAccent;
        ctx.lineWidth = 6;
        ctx.stroke();
      } else {
        ctx.strokeStyle = stage.id === 'orbital' ? 'rgba(0,229,255,0.45)' : 'rgba(255,255,255,0.34)';
        ctx.lineWidth = idx === 1 ? 5 : 3;
        if (idx === 0) ctx.setLineDash([14, 10]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });

    // Crosshairs on deck
    ctx.strokeStyle = stage.id === 'orbital' ? 'rgba(0,229,255,0.28)' : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 4;
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 70, cy + Math.sin(ang) * 70);
      ctx.lineTo(cx + Math.cos(ang) * 445, cy + Math.sin(ang) * 445);
      ctx.stroke();
    }

    // Center emblem markings
    ctx.fillStyle = stage.id === 'orbital' ? 'rgba(0,229,255,0.36)' : 'rgba(255,255,255,0.28)';
    ctx.font = '700 44px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stage.shortName.split(' ')[0], cx, cy - 160);
    ctx.font = '600 24px monospace';
    ctx.fillText('DUEL SECTOR', cx, cy + 162);

    // Subtle edge vignette darkening toward rim
    const vig = ctx.createRadialGradient(cx, cy, 260, cx, cy, 512);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, drawSize, drawSize);

    const map = new THREE.CanvasTexture(colorC);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const roughnessMap = new THREE.CanvasTexture(roughC);
    const bumpMap = new THREE.CanvasTexture(bumpC);

    cache[key] = { map, roughnessMap, bumpMap };
    return cache[key];
  }

  function getGlowTexture() {
    if (cache.glow) return cache.glow;
    const c = makeCanvas(128, 128);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
    g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    cache.glow = new THREE.CanvasTexture(c);
    return cache.glow;
  }

  function getSmokeTexture() {
    if (cache.smoke) return cache.smoke;
    const c = makeCanvas(128, 128);
    const ctx = c.getContext('2d');
    const rnd = seededRandom(8842);
    ctx.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 9; i++) {
      const ox = 64 + (rnd() - 0.5) * 34;
      const oy = 64 + (rnd() - 0.5) * 34;
      const rad = 28 + rnd() * 24;
      const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, rad);
      g.addColorStop(0, 'rgba(255,255,255,0.52)');
      g.addColorStop(0.65, 'rgba(220,220,220,0.18)');
      g.addColorStop(1, 'rgba(200,200,200,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(ox, oy, rad, 0, Math.PI * 2); ctx.fill();
    }
    cache.smoke = new THREE.CanvasTexture(c);
    return cache.smoke;
  }

  function getHazardTexture(accentHex) {
    const key = 'haz_' + accentHex;
    if (cache[key]) return cache[key];
    const c = makeCanvas(256, 64);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1b1f25';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = accentHex;
    for (let x = -64; x < 320; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.lineTo(x + 24, 64);
      ctx.lineTo(x + 56, 0);
      ctx.lineTo(x + 32, 0);
      ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    cache[key] = tex;
    return tex;
  }

  function createStageEnv(renderer, stage) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    // Paint an equirectangular reflection sky matching stage lighting so armor catches rich colored reflections
    const w = 256;
    const h = 128;
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, stage.skyTop);
    grad.addColorStop(0.38, stage.skyMid);
    grad.addColorStop(0.52, stage.skyHorizon);
    grad.addColorStop(0.62, stage.deckBase);
    grad.addColorStop(1.0, stage.hemiGround);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Sun specular lobe
    const sx = w * (0.5 + Math.atan2(stage.sunDir[0], stage.sunDir[2]) / (Math.PI * 2));
    const sy = h * (0.5 - Math.asin(Math.max(-1, Math.min(1, stage.sunDir[1]))) / Math.PI);
    const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, 32);
    sg.addColorStop(0, 'rgba(255,255,255,1)');
    sg.addColorStop(0.28, stage.sunColor);
    sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, w, h);

    // Bright rim strip opposite sun for crisp mech bevel highlights
    const rx = (sx + w * 0.5) % w;
    const rg = ctx.createRadialGradient(rx, h * 0.44, 2, rx, h * 0.44, 26);
    rg.addColorStop(0, stage.rimColor);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);

    const eq = new THREE.CanvasTexture(c);
    eq.mapping = THREE.EquirectangularReflectionMapping;
    eq.colorSpace = THREE.SRGBColorSpace;
    const envRT = pmrem.fromEquirectangular(eq);
    eq.dispose();
    pmrem.dispose();
    return envRT;
  }

  CB.textures = {
    getArmorMaps,
    getDeckTextures,
    getGlowTexture,
    getSmokeTexture,
    getHazardTexture,
    createStageEnv,
  };
})(window);
