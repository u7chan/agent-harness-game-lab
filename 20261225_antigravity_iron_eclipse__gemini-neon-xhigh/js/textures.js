// IRON ECLIPSE — Procedural PBR Material & Particle Texture Generator
import * as THREE from 'three';

const cache = new Map();

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Shared Armor PBR Texture Set:
 * - bumpMap: recessed armor panel seams, bolt rivets, vents, brushed titanium micro-lines
 * - roughnessMap: contrasting matte coated panels vs glossy scraped metal edges & rivets
 */
export function getArmorMaps() {
  if (cache.has('armor')) return cache.get('armor');
  const S = 512;

  const bumpCanvas = makeCanvas(S, S);
  const bCtx = bumpCanvas.getContext('2d');
  bCtx.fillStyle = '#868686';
  bCtx.fillRect(0, 0, S, S);

  const roughCanvas = makeCanvas(S, S);
  const rCtx = roughCanvas.getContext('2d');
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, S, S);

  // Fine brushed directional steel grain + subtle weathering noise
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    const w = 12 + Math.random() * 54;
    const shade = 115 + Math.floor(Math.random() * 38);
    bCtx.fillStyle = `rgba(${shade},${shade},${shade},0.16)`;
    bCtx.fillRect(x, y, w, 1.5);
    const rShade = 120 + Math.floor(Math.random() * 90);
    rCtx.fillStyle = `rgba(${rShade},${rShade},${rShade},0.14)`;
    rCtx.fillRect(x, y, w, 2);
  }

  // Armor plate seams (grooves) & bevel highlights + edge wear (lower roughness = metallic glint!)
  const panels = [
    [12, 12, 232, 232],
    [260, 12, 240, 148],
    [260, 174, 240, 152],
    [12, 260, 160, 240],
    [186, 260, 314, 240],
  ];
  for (const [x, y, w, h] of panels) {
    // Panel seam groove
    bCtx.strokeStyle = '#252525';
    bCtx.lineWidth = 5;
    bCtx.strokeRect(x, y, w, h);
    // Raised bevel rim inside seam
    bCtx.strokeStyle = '#c8c8c8';
    bCtx.lineWidth = 2;
    bCtx.strokeRect(x + 4, y + 4, w - 8, h - 8);

    // Worn polished metal edge on roughness map (darker = glossier metallic glint!)
    rCtx.strokeStyle = '#484848';
    rCtx.lineWidth = 7;
    rCtx.strokeRect(x + 3, y + 3, w - 6, h - 6);
    // Grime accumulation inside seam
    rCtx.strokeStyle = '#dedede';
    rCtx.lineWidth = 3;
    rCtx.strokeRect(x, y, w, h);

    // Corner rivets
    const rivets = [
      [x + 14, y + 14],
      [x + w - 14, y + 14],
      [x + 14, y + h - 14],
      [x + w - 14, y + h - 14],
    ];
    for (const [rx, ry] of rivets) {
      bCtx.fillStyle = '#e0e0e0';
      bCtx.beginPath();
      bCtx.arc(rx, ry, 4, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.strokeStyle = '#303030';
      bCtx.lineWidth = 1.5;
      bCtx.stroke();

      rCtx.fillStyle = '#383838';
      rCtx.beginPath();
      rCtx.arc(rx, ry, 4.5, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Scratches / battle wear streaks
  for (let i = 0; i < 45; i++) {
    const sx = Math.random() * S;
    const sy = Math.random() * S;
    const ang = (Math.random() - 0.5) * 1.1;
    const len = 18 + Math.random() * 65;
    bCtx.strokeStyle = 'rgba(220,220,220,0.45)';
    bCtx.lineWidth = 1.2;
    bCtx.beginPath();
    bCtx.moveTo(sx, sy);
    bCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    bCtx.stroke();

    rCtx.strokeStyle = 'rgba(40,40,40,0.65)';
    rCtx.lineWidth = 2.0;
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    rCtx.stroke();
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1.5, 1.5);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1.5, 1.5);

  const res = { bumpMap, roughnessMap };
  cache.set('armor', res);
  return res;
}

/**
 * Distinct tiled PBR Floor Maps for each of the 3 arenas.
 */
export function getStageFloorMaps(stageId) {
  const key = `floor_${stageId}`;
  if (cache.has(key)) return cache.get(key);
  const S = 512;
  const col = makeCanvas(S, S);
  const c = col.getContext('2d');
  const bump = makeCanvas(S, S);
  const b = bump.getContext('2d');

  if (stageId === 'orbital') {
    c.fillStyle = '#151c27';
    c.fillRect(0, 0, S, S);
    b.fillStyle = '#787878';
    b.fillRect(0, 0, S, S);
    // Steel deck plates
    for (let gx = 0; gx < 4; gx++) {
      for (let gy = 0; gy < 4; gy++) {
        const x = gx * 128;
        const y = gy * 128;
        const shade = 20 + ((gx + gy) % 2) * 5;
        c.fillStyle = `rgb(${shade},${shade + 7},${shade + 17})`;
        c.fillRect(x + 3, y + 3, 122, 122);
        c.strokeStyle = '#090d14';
        c.lineWidth = 4;
        c.strokeRect(x + 2, y + 2, 124, 124);
        b.strokeStyle = '#202020';
        b.lineWidth = 5;
        b.strokeRect(x + 2, y + 2, 124, 124);
      }
    }
    // Subtle luminous cyan grid intersection pips & deck markings
    c.strokeStyle = 'rgba(46, 210, 255, 0.24)';
    c.lineWidth = 2;
    c.strokeRect(1, 1, S - 2, S - 2);
    c.fillStyle = 'rgba(255, 154, 42, 0.32)';
    c.fillRect(14, 14, 24, 6);
    c.fillRect(S - 38, S - 20, 24, 6);
  } else if (stageId === 'foundry') {
    c.fillStyle = '#362923';
    c.fillRect(0, 0, S, S);
    b.fillStyle = '#808080';
    b.fillRect(0, 0, S, S);
    // Concrete slabs + rust & soot grit
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      const sz = 2 + Math.random() * 6;
      const r = 42 + Math.floor(Math.random() * 44);
      const g = 30 + Math.floor(Math.random() * 28);
      const bl = 24 + Math.floor(Math.random() * 20);
      c.fillStyle = `rgba(${r},${g},${bl},0.35)`;
      c.fillRect(x, y, sz, sz);
      const bs = 90 + Math.floor(Math.random() * 80);
      b.fillStyle = `rgba(${bs},${bs},${bs},0.35)`;
      b.fillRect(x, y, sz, sz);
    }
    // Concrete expansion joints
    c.strokeStyle = '#1b120e';
    c.lineWidth = 6;
    c.strokeRect(3, 3, S - 6, S - 6);
    c.beginPath();
    c.moveTo(S / 2, 0);
    c.lineTo(S / 2, S);
    c.moveTo(0, S / 2);
    c.lineTo(S, S / 2);
    c.stroke();
    b.strokeStyle = '#181818';
    b.lineWidth = 7;
    b.strokeRect(3, 3, S - 6, S - 6);
    // Weathered hazard stripe corner
    c.fillStyle = 'rgba(218, 120, 32, 0.25)';
    for (let k = 0; k < 6; k++) {
      c.fillRect(18 + k * 20, 18, 10, 14);
    }
  } else {
    // Sub-level 09 Test Hangar — crisp sterile tactical grid!
    c.fillStyle = '#1d2630';
    c.fillRect(0, 0, S, S);
    b.fillStyle = '#888888';
    b.fillRect(0, 0, S, S);
    // Sub-grid 8x8
    c.strokeStyle = 'rgba(135, 196, 235, 0.16)';
    c.lineWidth = 1.5;
    for (let i = 0; i <= 8; i++) {
      const p = i * 64;
      c.beginPath();
      c.moveTo(p, 0);
      c.lineTo(p, S);
      c.moveTo(0, p);
      c.lineTo(S, p);
      c.stroke();
    }
    // Major sector tile line
    c.strokeStyle = 'rgba(135, 220, 255, 0.42)';
    c.lineWidth = 3;
    c.strokeRect(1.5, 1.5, S - 3, S - 3);
    // Precision crosshair tick at center
    c.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(S / 2 - 14, S / 2);
    c.lineTo(S / 2 + 14, S / 2);
    c.moveTo(S / 2, S / 2 - 14);
    c.lineTo(S / 2, S / 2 + 14);
    c.stroke();
    b.strokeStyle = '#404040';
    b.lineWidth = 3;
    b.strokeRect(1.5, 1.5, S - 3, S - 3);
  }

  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(16, 16);
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(16, 16);

  const res = { map, bumpMap };
  cache.set(key, res);
  return res;
}

/**
 * Hazard / Industrial Texture for Cover Obstacles
 */
export function getCoverTexture(stageId) {
  const key = `cover_${stageId}`;
  if (cache.has(key)) return cache.get(key);
  const S = 256;
  const cv = makeCanvas(S, S);
  const ctx = cv.getContext('2d');

  if (stageId === 'orbital') {
    ctx.fillStyle = '#253142';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#111822';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, S - 8, S - 8);
    // Diagonal warning band near base
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, S - 42, S, 34);
    ctx.clip();
    ctx.fillStyle = '#d98218';
    ctx.fillRect(0, S - 42, S, 34);
    ctx.fillStyle = '#141920';
    for (let x = -S; x < S * 2; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, S - 42);
      ctx.lineTo(x + 14, S - 42);
      ctx.lineTo(x - 10, S - 8);
      ctx.lineTo(x - 24, S - 8);
      ctx.fill();
    }
    ctx.restore();
  } else if (stageId === 'foundry') {
    ctx.fillStyle = '#4a3228';
    ctx.fillRect(0, 0, S, S);
    // Horizontal riveted iron plates + heavy rust streaks
    for (let y = 0; y < S; y += 64) {
      ctx.strokeStyle = '#231510';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, y, S, 64);
    }
    for (let i = 0; i < 650; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(130,52,22,0.32)' : 'rgba(28,18,14,0.28)';
      ctx.fillRect(Math.random() * S, Math.random() * S, 4 + Math.random() * 14, 2 + Math.random() * 24);
    }
  } else {
    ctx.fillStyle = '#334150';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#18222c';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, S - 8, S - 8);
    ctx.fillStyle = '#6ec8f0';
    ctx.fillRect(16, 26, S - 32, 6);
    ctx.fillStyle = '#1d2732';
    for (let y = 56; y < S - 24; y += 22) {
      ctx.fillRect(22, y, S - 44, 8);
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  cache.set(key, tex);
  return tex;
}

/**
 * Sky Gradient Dome Texture per Stage
 */
export function getSkyTexture(stage) {
  const key = `sky_${stage.id}`;
  if (cache.has(key)) return cache.get(key);
  const cv = makeCanvas(512, 512);
  const ctx = cv.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, stage.skyTop);
  grad.addColorStop(0.48, stage.skyMid);
  grad.addColorStop(0.74, stage.skyBot);
  grad.addColorStop(1.0, stage.skyTop);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  if (stage.id === 'orbital') {
    // Crisp starfield + distant orbital horizon band
    for (let i = 0; i < 420; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 260;
      const a = 0.25 + Math.random() * 0.75;
      const sz = Math.random() > 0.88 ? 2 : 1;
      ctx.fillStyle = `rgba(210,235,255,${a})`;
      ctx.fillRect(x, y, sz, sz);
    }
    const glow = ctx.createLinearGradient(0, 260, 0, 340);
    glow.addColorStop(0, 'rgba(0, 210, 255, 0)');
    glow.addColorStop(0.5, 'rgba(30, 175, 255, 0.35)');
    glow.addColorStop(1, 'rgba(0, 210, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 260, 512, 80);
  } else if (stage.id === 'foundry') {
    // Blazing crimson sunset sun halo on the horizon
    const sun = ctx.createRadialGradient(130, 310, 8, 130, 310, 140);
    sun.addColorStop(0, 'rgba(255, 240, 190, 0.95)');
    sun.addColorStop(0.22, 'rgba(255, 132, 48, 0.75)');
    sun.addColorStop(0.65, 'rgba(210, 52, 24, 0.25)');
    sun.addColorStop(1, 'rgba(210, 52, 24, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 160, 360, 280);
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

/**
 * Soft glowing radial particle sprite texture (sparks, fireballs, thruster core)
 */
export function getGlowParticleTexture() {
  if (cache.has('glow_part')) return cache.get('glow_part');
  const S = 128;
  const cv = makeCanvas(S, S);
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.22)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(cv);
  cache.set('glow_part', tex);
  return tex;
}

/**
 * Soft billowy smoke cloud texture
 */
export function getSmokeTexture() {
  if (cache.has('smoke_part')) return cache.get('smoke_part');
  const S = 128;
  const cv = makeCanvas(S, S);
  const ctx = cv.getContext('2d');
  const puffs = [
    [64, 64, 52],
    [48, 56, 36],
    [82, 58, 34],
    [62, 80, 34],
    [56, 44, 30],
  ];
  for (const [px, py, pr] of puffs) {
    const g = ctx.createRadialGradient(px, py, 2, px, py, pr);
    g.addColorStop(0.0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.6, 'rgba(235,235,235,0.25)');
    g.addColorStop(1.0, 'rgba(200,200,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  cache.set('smoke_part', tex);
  return tex;
}
