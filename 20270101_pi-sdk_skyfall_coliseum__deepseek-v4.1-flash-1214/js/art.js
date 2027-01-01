/* SKYFALL COLISEUM — pixel art renderer.
   Everything is drawn into a low-resolution buffer (1 buffer pixel = integer
   number of device pixels) and scaled up with image-rendering: pixelated. */
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------------------------------------------------------------- palettes
  const KNIGHT_COLORS = [
    { p: '#2f7df6', q: '#82bdff', r: '#173f9c', name: '蒼' },
    { p: '#ef504a', q: '#ff9d87', r: '#8f2034', name: '紅' },
    { p: '#f5b43a', q: '#ffe58a', r: '#9a5d1b', name: '金' },
    { p: '#37c57a', q: '#8bf2b6', r: '#156545', name: '翠' },
    { p: '#9f68ee', q: '#d6b0ff', r: '#573196', name: '紫' },
    { p: '#e8e4f0', q: '#ffffff', r: '#9890b3', name: '白' },
  ];

  const KNIGHT_PAL = {
    o: '#0b1226', H: '#f4f8fd', h: '#c0cee1', d: '#7589a6', v: '#101b33',
    e: '#8ff4ff', a: '#bfcde0', A: '#7a8da9', g: '#ffd35c', G: '#b27b2c',
    s: '#f2c69b', S: '#c58a63', n: '#6e452b', N: '#3b261c', w: '#ffffff',
  };

  const SLIME_PAL = {
    o: '#11272c', L: '#b4f57c', g: '#5fd45d', d: '#2f9550', w: '#f6ffe8', k: '#12282e', m: '#7a2b3d',
  };
  const SLIME_ROWS = [
    '......oooo......',
    '....ooLLLLoo....',
    '..ooLLLgggggoo..',
    '.ooLLggggggggoo.',
    '.oLLggggggggggdo',
    'oLLgggggggggggdo',
    'oLggwwggggwwggdo',
    'oLggwkggggwkggdo',
    'odggggmmmmggggdo',
    '.odggggggggggdo.',
    '..oddggggggddo..',
    '...oooooooooo...',
  ];

  const GOB_PAL = {
    o: '#10222a', G: '#a9e96d', g: '#66c64a', d: '#2f7a3a', e: '#d57762',
    l: '#9a6438', L: '#c98d54', r: '#d84a3e', R: '#8f2c37', w: '#fff3a8',
    k: '#171512', t: '#fff4d8', m: '#42261f',
  };
  const GOB_ROWS = [
    '.......oooo.......',
    '......oGGGGo......',
    '.....oGGggggo.....',
    '....oGGgggggdo....',
    '....oGggggggdo....',
    '....oGggggggdo....',
    '....oGggggggdo....',
    '....oGggggggdo....',
    '....oGggggggdo....',
    '.....oGggggdo.....',
    '......oGgggo......',
    '....oGGgggggdo....',
    '...ooGllllllGoo...',
    '..oGgllllllllgGo..',
    '..oGglLLlllllgGo..',
    '..oGglllllLLlgGo..',
    '...oGgllllllgGo...',
    '....oorrddrroo....',
    '.....oGgrrgGo.....',
    '.....oGgrrgGo.....',
    '.....oGgrrgGo.....',
    '....oommo..ommo...',
    '...oooo....oooo...',
  ];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function mk(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    return c;
  }
  function R(g, x, y, w, h, c) {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), w, h);
  }
  function P(g, x, y, c) {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  function paintRows(g, rows, x0, y0, map) {
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j];
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (ch === '.' || ch === ' ') continue;
        const c = map[ch];
        if (!c) continue;
        g.fillStyle = c;
        g.fillRect(x0 + i, y0 + j, 1, 1);
      }
    }
  }
  function makeFlash(src, color) {
    const c = mk(src.width, src.height);
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color || '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'source-over';
    return c;
  }
  function dot(x, y, w, h) { return x >= 0 && y >= 0 && x < w && y < h; }

  // hash / seeded random helpers
  function hash2(x, y) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) ^ 0x5bf03635;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function lcg(seed) {
    let s = seed >>> 0;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  function hexToRgb(h) {
    h = h.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgbToHex(r, g, b) {
    const f = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    return '#' + f(r) + f(g) + f(b);
  }
  function mixHex(a, b, t) {
    const A = hexToRgb(a), B = hexToRgb(b);
    return rgbToHex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
  }
  function hslHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
  }

  // ---------------------------------------------------------------- sprite building
  function blobToSprite(w, h, build) {
    const c = mk(w, h);
    const g = c.getContext('2d');
    build(g);
    return c;
  }

  function buildKnight(colorIdx) {
    const pal = KNIGHT_COLORS[colorIdx] || KNIGHT_COLORS[0];
    const map = Object.assign({}, KNIGHT_PAL, { p: pal.p, q: pal.q, r: pal.r });
    const W = 22, H = 27;
    return blobToSprite(W, H, (g) => {
      function shapes(list, expand, pass) {
        for (const s of list) {
          if (pass === 'outline') {
            const x1 = s.x1 - expand, x2 = s.x2 + expand;
            const y = s.y;
            let yy = y, a = x1, b = x2;
            if (s.top) { yy = y - expand; a = s.x1 - expand + (s.top.trim || 0); b = s.x2 + expand - (s.top.trim || 0); }
            if (s.bottom) { yy = y + expand; a = s.x1 - expand + (s.bottom.trim || 0); b = s.x2 + expand - (s.bottom.trim || 0); }
            if (s.onlyTop) { if (!s.top) continue; yy = y - expand; a = s.x1 - expand + 1; b = s.x2 + expand - 1; }
            if (s.onlyBottom) { if (!s.bottom) continue; yy = y + expand; a = s.x1 - expand + 1; b = s.x2 + expand - 1; }
            R(g, a, yy, b - a + 1, 1, map.o);
          } else {
            R(g, s.x1, s.y, s.x2 - s.x1 + 1, 1, map[s.c]);
          }
        }
      }
      // 1) cape, billowing to the left
      const cape = [
        { y: 8, x1: 6, x2: 8, c: 'p', top: true },
        { y: 9, x1: 5, x2: 8, c: 'p' },
        { y: 10, x1: 4, x2: 8, c: 'p' },
        { y: 11, x1: 3, x2: 8, c: 'p' },
        { y: 12, x1: 2, x2: 8, c: 'p' },
        { y: 13, x1: 1, x2: 8, c: 'p' },
        { y: 14, x1: 1, x2: 8, c: 'p' },
        { y: 15, x1: 1, x2: 8, c: 'p' },
        { y: 16, x1: 1, x2: 8, c: 'p' },
        { y: 17, x1: 2, x2: 8, c: 'p' },
        { y: 18, x1: 2, x2: 7, c: 'p' },
        { y: 19, x1: 2, x2: 7, c: 'p' },
        { y: 20, x1: 3, x2: 7, c: 'p' },
        { y: 21, x1: 3, x2: 6, c: 'p' },
        { y: 22, x1: 4, x2: 6, c: 'p' },
        { y: 23, x1: 5, x2: 6, c: 'r', bottom: true },
        // cape tail peeking out on the right side, below the sword arm
        { y: 13, x1: 15, x2: 16, c: 'r' },
        { y: 14, x1: 15, x2: 17, c: 'p' },
        { y: 15, x1: 15, x2: 17, c: 'p' },
        { y: 16, x1: 15, x2: 18, c: 'p' },
        { y: 17, x1: 15, x2: 18, c: 'p' },
        { y: 18, x1: 15, x2: 18, c: 'p' },
        { y: 19, x1: 14, x2: 17, c: 'p' },
        { y: 20, x1: 15, x2: 17, c: 'q' },
        { y: 21, x1: 15, x2: 16, c: 'p', bottom: true },
      ];
      shapes(cape, 1, 'outline');
      shapes(cape, 1, 'fill');
      // cape shading
      R(g, 2, 12, 2, 4, map.q); R(g, 1, 13, 1, 4, map.q);
      R(g, 3, 16, 2, 1, map.q);
      R(g, 7, 13, 2, 6, map.r); R(g, 6, 19, 1, 3, map.r); R(g, 4, 21, 2, 1, map.r);
      P(g, 5, 14, map.r); P(g, 4, 17, map.r); P(g, 5, 20, map.r);
      P(g, 3, 11, map.q); P(g, 4, 14, map.q);
      R(g, 16, 18, 2, 2, map.p); P(g, 17, 15, map.q); P(g, 16, 20, map.q); P(g, 17, 21, map.r); P(g, 18, 17, map.r);

      // 2) plume behind the helmet
      const plume = [
        { y: 0, x1: 8, x2: 10, c: 'q', top: true },
        { y: 1, x1: 6, x2: 9, c: 'q' },
        { y: 2, x1: 4, x2: 8, c: 'p' },
        { y: 3, x1: 3, x2: 6, c: 'p' },
        { y: 4, x1: 2, x2: 4, c: 'p' },
        { y: 5, x1: 1, x2: 3, c: 'r', bottom: true },
        { y: 6, x1: 1, x2: 2, c: 'r', bottom: true },
      ];
      // do not outline the right edge where it joins helmet
      for (const s of plume) R(g, s.x1 - 1, s.y, s.x2 - s.x1 + 3, 1, map.o);
      R(g, 8, -1, 4, 1, map.o); R(g, 1, 7, 3, 1, map.o); R(g, 0, 5, 1, 2, map.o);
      for (const s of plume) R(g, s.x1, s.y, s.x2 - s.x1 + 1, 1, map[s.c]);
      P(g, 5, 2, map.q); P(g, 4, 3, map.q); P(g, 2, 4, map.r);

      // 3) legs & boots
      const legs = [
        { y: 19, x1: 8, x2: 9, c: 'A', top: true }, { y: 20, x1: 8, x2: 9, c: 'a' },
        { y: 21, x1: 7, x2: 9, c: 'a' }, { y: 22, x1: 7, x2: 9, c: 'n' },
        { y: 23, x1: 6, x2: 9, c: 'n' }, { y: 24, x1: 6, x2: 10, c: 'N', bottom: true },
        { y: 19, x1: 12, x2: 13, c: 'A', top: true }, { y: 20, x1: 12, x2: 13, c: 'A' },
        { y: 21, x1: 12, x2: 14, c: 'a' }, { y: 22, x1: 12, x2: 14, c: 'n' },
        { y: 23, x1: 12, x2: 15, c: 'n' }, { y: 24, x1: 11, x2: 15, c: 'N', bottom: true },
      ];
      shapes(legs, 1, 'outline');
      shapes(legs, 1, 'fill');
      P(g, 8, 21, 'H'); P(g, 13, 21, 'g'); P(g, 7, 24, 'N'); P(g, 12, 24, 'N');

      // 4) torso / tassets
      const torso = [
        { y: 8, x1: 8, x2: 14, c: 'h', top: true },
        { y: 9, x1: 7, x2: 15, c: 'a' },
        { y: 10, x1: 7, x2: 15, c: 'a' },
        { y: 11, x1: 8, x2: 15, c: 'a' },
        { y: 12, x1: 8, x2: 15, c: 'a' },
        { y: 13, x1: 8, x2: 14, c: 'a' },
        { y: 14, x1: 8, x2: 14, c: 'a' },
        { y: 15, x1: 8, x2: 14, c: 'a' },
        { y: 16, x1: 7, x2: 15, c: 'n' },
        { y: 17, x1: 7, x2: 15, c: 'n' },
        { y: 18, x1: 7, x2: 15, c: 'A' },
        { y: 19, x1: 8, x2: 14, c: 'A', bottom: true },
      ];
      shapes(torso, 1, 'outline');
      shapes(torso, 1, 'fill');
      // chest highlights / shading
      R(g, 9, 10, 2, 5, 'H'); R(g, 9, 11, 1, 3, 'h');
      R(g, 13, 10, 2, 6, 'A'); R(g, 14, 12, 1, 3, 'd');
      R(g, 8, 14, 1, 1, 'h');
      P(g, 11, 12, 'g'); P(g, 12, 12, 'g'); P(g, 11, 13, 'G'); P(g, 12, 13, 'w');
      // belt & buckle
      R(g, 8, 16, 7, 2, 'N'); R(g, 10, 16, 3, 2, 'g'); P(g, 11, 16, 'w'); P(g, 11, 17, 'G');
      // tasset trim
      R(g, 8, 18, 2, 2, 'h'); R(g, 13, 18, 2, 1, 'd'); P(g, 10, 19, 'g'); P(g, 12, 19, 'g');

      // 5) shoulders (pauldrons)
      const pauld = [
        { y: 8, x1: 5, x2: 7, c: 'H', top: true }, { y: 9, x1: 5, x2: 8, c: 'h' }, { y: 10, x1: 5, x2: 8, c: 'A' },
        { y: 8, x1: 15, x2: 17, c: 'H', top: true }, { y: 9, x1: 14, x2: 17, c: 'h' }, { y: 10, x1: 14, x2: 17, c: 'A' },
      ];
      shapes(pauld, 1, 'outline');
      shapes(pauld, 1, 'fill');
      R(g, 6, 8, 2, 1, 'w'); R(g, 15, 8, 2, 1, 'w');
      P(g, 5, 10, 'g'); P(g, 6, 10, 'g'); P(g, 16, 10, 'g'); P(g, 17, 10, 'g');

      // 6) shield on the left arm
      const shield = [
        { y: 11, x1: 4, x2: 6, c: 'g', top: true },
        { y: 12, x1: 3, x2: 7, c: 'g' },
        { y: 13, x1: 2, x2: 7, c: 'p' },
        { y: 14, x1: 2, x2: 7, c: 'p' },
        { y: 15, x1: 2, x2: 7, c: 'p' },
        { y: 16, x1: 3, x2: 7, c: 'p' },
        { y: 17, x1: 3, x2: 6, c: 'r' },
        { y: 18, x1: 4, x2: 5, c: 'g', bottom: true },
      ];
      shapes(shield, 1, 'outline');
      shapes(shield, 1, 'fill');
      // shield face: border, emblem
      R(g, 4, 12, 3, 1, 'q'); R(g, 3, 13, 1, 3, 'q'); R(g, 6, 14, 1, 3, 'r');
      R(g, 4, 14, 3, 1, 'g'); R(g, 15 - 10, 13, 1, 3, 'g'); // vertical bar at x=5
      P(g, 5, 12, 'g'); P(g, 5, 16, 'g'); P(g, 4, 18, 'G');
      // arm behind shield
      R(g, 7, 11, 1, 2, 'a'); R(g, 8, 10, 1, 2, 'A');

      // 7) right arm + gauntlet
      const arm = [
        { y: 11, x1: 15, x2: 16, c: 'a' }, { y: 12, x1: 15, x2: 16, c: 'a' },
        { y: 13, x1: 15, x2: 17, c: 'a' }, { y: 14, x1: 15, x2: 17, c: 'h' },
        { y: 15, x1: 16, x2: 18, c: 'a' }, { y: 16, x1: 16, x2: 18, c: 's' }, { y: 17, x1: 17, x2: 18, c: 's' },
      ];
      shapes(arm, 1, 'outline');
      shapes(arm, 1, 'fill');
      P(g, 16, 15, 'g'); P(g, 17, 15, 'g'); P(g, 18, 16, 'S');

      // 8) blue collar & clasp
      R(g, 7, 10, 9, 1, map.o);
      R(g, 8, 10, 7, 1, map.p); R(g, 9, 10, 2, 1, map.q);
      R(g, 11, 10, 2, 1, 'g');

      // 9) helmet
      const helm = [
        { y: 1, x1: 9, x2: 12, c: 'H', top: true },
        { y: 2, x1: 8, x2: 13, c: 'H' },
        { y: 3, x1: 7, x2: 14, c: 'h' },
        { y: 4, x1: 7, x2: 14, c: 'h' },
        { y: 5, x1: 7, x2: 14, c: 'h' },
        { y: 6, x1: 7, x2: 14, c: 'v' },
        { y: 7, x1: 7, x2: 14, c: 'v' },
        { y: 8, x1: 8, x2: 13, c: 'h' },
        { y: 9, x1: 8, x2: 13, c: 'd' },
        { y: 10, x1: 9, x2: 12, c: 'A', bottom: true },
      ];
      shapes(helm, 1, 'outline');
      shapes(helm, 0, 'fill');
      // helmet shading & visor
      R(g, 9, 2, 3, 1, 'w'); R(g, 8, 3, 2, 2, 'w'); R(g, 8, 3, 1, 3, 'H');
      R(g, 13, 3, 2, 4, 'd'); R(g, 12, 8, 2, 2, 'A'); R(g, 9, 8, 2, 1, 'w');
      R(g, 8, 6, 6, 2, 'v');
      // T-visor slit
      R(g, 10, 6, 2, 3, 'v'); R(g, 8, 8, 2, 1, 'H'); R(g, 12, 8, 2, 1, 'h');
      // glowing eyes
      P(g, 9, 6, 'e'); P(g, 9, 7, 'e'); P(g, 13, 6, 'e'); P(g, 13, 7, 'w');
      // brow trim & crest gem
      R(g, 8, 5, 6, 1, 'g'); R(g, 9, 3, 2, 1, 'e'); P(g, 10, 3, 'w');
      R(g, 7, 6, 1, 2, 'g'); R(g, 14, 6, 1, 2, 'g');
    });
  }

  // Front (facing the camera) and side (facing right; mirrored when facing left)
  // views share the same 22×27 grid & palette as the rear view, so every colour
  // and every level's nearest-neighbour scaling stays consistent.
  const KNIGHT_FRONT_ROWS = [
    '.........ooowqqppo....',
    '........oHHHHqqpppo...',
    '.......oHHHHhhqppppo..',
    '......ohHHHHhddqpprro.',
    '......ohggwegGdoqprro.',
    '.....oHhnnNNnndhopro..',
    '.....ohdswsswsddooo...',
    '....ooddsessesddoo....',
    '...oHwoddsSSsddHwHo...',
    '..oodHpadAhhAdahHdoo..',
    '.oqpggAaHawhaAaAggpqo.',
    'oqqppppaHhqpddagwgGqqo',
    'oqppHapaHhhqddqwgggGqo',
    'oqprHaoaHgwGgdqHqqprqo',
    'oqprhAoaaaaaaaqpgqprqo',
    'oqprwGoNNNwGNNqpwGprqo',
    'opprwsoAAAAAAAqppprrpo',
    'opppsSoagaqpagarpprppo',
    '.opprooaAapraAaogGppo.',
    '.oppproAAAAAAAAorpppo.',
    '..opqroAhAooAhAorqpo..',
    '...oppragaooagarppo...',
    '....oppahAooAhappo....',
    '.....opahAooAhapo.....',
    '.....oNnNnoonNnNo.....',
    '.....oNNNNooNNNNo.....',
    '......oooo..oooo......',
  ];
  const KNIGHT_SIDE_ROWS = [
    '.....ooowqqqpo........',
    '...ooqwqqHHHHo........',
    '..oqwqqpHHHHhho.......',
    '.oqpppphHHHHhhdo......',
    'oqpppoohhgweggdo......',
    'oprro.ohHhhhnNno......',
    '.ooo..ohHddnswso......',
    '......odddnsseso......',
    '....ooooddwHHSso......',
    '..oopppdAHhhhddo......',
    '.oqppppddhghgdao......',
    '.oqppppddaAAAaaooooo..',
    'oqpppppddaaHhaaogwgGo.',
    'oprrrpoddggaaAgqwgggGo',
    'oprrrpoaaaaawgGqHqqpro',
    'oqprrpoNNNNwGwsqppppro',
    'oppppooaaaaaaasqpgqpro',
    'oqprpooaqpagaaaqpwGpro',
    '.oqppooapraAaaaqppppro',
    '.oppppoAAAAAAAAorppro.',
    '..opqpoAhAoAhAo.ogGo..',
    '...oppoagaoagao..oo...',
    '....oqpahAoahAo.......',
    '.....opahAoahAoo......',
    '....oNnnNnonNnnNo.....',
    '....oNNNNNoNNNNNo.....',
    '.....ooooo.ooooo......',
  ];

  function buildKnightRows(colorIdx, rows) {
    const pal = KNIGHT_COLORS[colorIdx] || KNIGHT_COLORS[0];
    const map = Object.assign({}, KNIGHT_PAL, { p: pal.p, q: pal.q, r: pal.r });
    const c = mk(22, 27);
    paintRows(c.getContext('2d'), rows, 0, 0, map);
    return c;
  }

  function buildKnightFront(colorIdx) { return buildKnightRows(colorIdx, KNIGHT_FRONT_ROWS); }
  function buildKnightSide(colorIdx) { return buildKnightRows(colorIdx, KNIGHT_SIDE_ROWS); }

  function buildSlime() {
    const c = mk(16, 12);
    paintRows(c.getContext('2d'), SLIME_ROWS, 0, 0, SLIME_PAL);
    return c;
  }
  function buildGoblin() {
    const c = mk(18, 23);
    const g = c.getContext('2d');
    paintRows(g, GOB_ROWS, 0, 0, GOB_PAL);
    // ears (pointy, left then mirrored)
    const ear = [[2, 6, 'o'], [3, 6, 'G'], [1, 7, 'o'], [2, 7, 'e'], [3, 7, 'G'], [0, 8, 'o'], [1, 8, 'G'], [2, 8, 'g'], [3, 8, 'o'], [1, 9, 'o'], [2, 9, 'G']];
    for (const [x, y, ch] of ear) {
      P(g, x, y, GOB_PAL[ch]);
      P(g, 17 - x, y, GOB_PAL[ch]);
    }
    // eyes
    for (const ex of [5, 10]) {
      R(g, ex, 6, 3, 2, GOB_PAL.w);
      P(g, ex + 1, 7, GOB_PAL.k);
      P(g, ex + 2, 6, '#e8c34f');
    }
    // brow line
    R(g, 5, 5, 3, 1, GOB_PAL.o); R(g, 10, 5, 3, 1, GOB_PAL.o);
    // mouth & tusks
    R(g, 7, 10, 4, 1, GOB_PAL.m); P(g, 7, 9, GOB_PAL.t); P(g, 10, 9, GOB_PAL.t);
    return c;
  }

  // ---------------------------------------------------------------- 5x7 pixel font (logo only)
  const FONT5 = {
    A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
    C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
    D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
    E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
    F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
    G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
    H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
    I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
    J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
    K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
    L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
    M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
    N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
    O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
    P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
    Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
    R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
    S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
    T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
    V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
    W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
    X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
    Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
    Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
    0: ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
    1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
    5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
    6: ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
    7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
    8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
    9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
    '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
    '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
    '.': ['00000', '00000', '00000', '00000', '00000', '00000', '00100'],
    ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  };

  function drawPixelText(g, text, x, y, scale, fill, outline, shadow) {
    const chars = String(text).toUpperCase().split('');
    const advance = 6;
    const total = (chars.length * advance - 1) * scale;
    const x0 = x - Math.floor(total / 2);
    const pass = (dx, dy, col, grow) => {
      g.fillStyle = col;
      chars.forEach((ch, ci) => {
        const glyph = FONT5[ch];
        if (!glyph) return;
        for (let r = 0; r < 7; r++) {
          for (let c = 0; c < 5; c++) {
            if (glyph[r][c] !== '1') continue;
            g.fillRect(x0 + dx + (ci * advance + c) * scale - grow, y + dy + r * scale - grow, scale + grow * 2, scale + grow * 2);
          }
        }
      });
    };
    if (outline) {
      pass(scale, 0, outline, 1); pass(-scale, 0, outline, 1); pass(0, scale, outline, 1); pass(0, -scale, outline, 1);
      pass(scale, scale, outline, 1); pass(-scale, scale, outline, 1); pass(scale, -scale, outline, 1); pass(-scale, -scale, outline, 1);
    }
    if (shadow) pass(0, scale * 2, shadow, 0);
    // gradient fill by drawing pass in bands is expensive; fill via gradient rectangle composite
    const tmp = mk(360, 100);
    const tg = tmp.getContext('2d');
    tg.imageSmoothingEnabled = false;
    const drawGlyphs = (dx, dy, col, grow) => {
      tg.fillStyle = col;
      chars.forEach((ch, ci) => {
        const glyph = FONT5[ch];
        if (!glyph) return;
        for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
          if (glyph[r][c] !== '1') continue;
          tg.fillRect(x0 + dx + (ci * advance + c) * scale - grow, (y - 0) + dy + r * scale - grow, scale + grow * 2, scale + grow * 2);
        }
      });
    };
    drawGlyphs(0, 0, '#ffffff', 0);
    tg.globalCompositeOperation = 'source-in';
    const grad = tg.createLinearGradient(0, y, 0, y + 7 * scale);
    grad.addColorStop(0, fill[0]);
    grad.addColorStop(0.45, fill[1]);
    grad.addColorStop(0.55, fill[2]);
    grad.addColorStop(1, fill[3]);
    tg.fillStyle = grad;
    tg.fillRect(0, 0, 360, 100);
    tg.globalCompositeOperation = 'source-over';
    g.drawImage(tmp, 0, 0);
    return total;
  }

  // ---------------------------------------------------------------- state
  // The knight's body grows at every level (crisp nearest-neighbour scaled sprites).
  const BODY_W = [22, 25, 28, 31, 34];
  const BODY_H = [27, 30, 34, 38, 42];
  function knightSize(level) {
    const lv = Math.max(1, Math.min(5, Number(level) || 1));
    return { w: BODY_W[lv - 1], h: BODY_H[lv - 1] };
  }
  // DASH energy colours shift from cyan toward violet → magenta → crimson as the knight levels up.
  const DASH_TINT_COLORS = [null,
    ['#9ce9ff', '#ffffff'],
    ['#b79aff', '#d68cff', '#ffffff'],
    ['#c86bff', '#ff6fd8', '#ffffff'],
    ['#ff5ca8', '#ff6a5c', '#d66bff', '#ffffff'],
    ['#ff4d55', '#ff8a3a', '#ff5ce0', '#b45cff', '#ffffff'],
  ];
  const SPR = {
    knights: [], knightFlash: [], knightTint: [], knightLv: [],
    knightsFront: [], knightFlashFront: [], knightTintFront: [], knightLvFront: [],
    knightsSide: [], knightFlashSide: [], knightTintSide: [], knightLvSide: [],
    dashGhost: { back: [null], front: [null], side: [null] },
    localOutline: { back: [], front: [], side: [] },
    bashText: null, parachute: null, slime: null, slimeFlash: null, goblin: null, goblinFlash: null,
  };
  function scaleCanvas(src, w, h) {
    const c = mk(w, h);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 0, 0, w, h);
    return c;
  }
  const STAGE = {
    V: null, skyDay: null, skyDusk: null, skyNight: null, arena: null, clouds: [], stars: [], cloudSea: [],
  };
  let spritesBuilt = false;

  function buildSprites() {
    if (spritesBuilt) return;
    for (let i = 0; i < 6; i++) {
      const b = buildKnight(i);
      SPR.knights.push(b); SPR.knightFlash.push(makeFlash(b, '#ffffff')); SPR.knightTint.push(makeFlash(b, KNIGHT_COLORS[i].q));
      const f = buildKnightFront(i);
      SPR.knightsFront.push(f); SPR.knightFlashFront.push(makeFlash(f, '#ffffff')); SPR.knightTintFront.push(makeFlash(f, KNIGHT_COLORS[i].q));
      const s = buildKnightSide(i);
      SPR.knightsSide.push(s); SPR.knightFlashSide.push(makeFlash(s, '#ffffff')); SPR.knightTintSide.push(makeFlash(s, KNIGHT_COLORS[i].q));
    }
    // scaled level variants (normal / hit flash / tinted) + DASH ghost tints per view
    const scaleLevels = (normal, flash, tint) => {
      const levels = [];
      for (let lv = 0; lv < 5; lv++) {
        levels.push({
          n: scaleCanvas(normal, BODY_W[lv], BODY_H[lv]),
          f: scaleCanvas(flash, BODY_W[lv], BODY_H[lv]),
          t: scaleCanvas(tint, BODY_W[lv], BODY_H[lv]),
        });
      }
      return levels;
    };
    for (let c = 0; c < 6; c++) {
      SPR.knightLv.push(scaleLevels(SPR.knights[c], SPR.knightFlash[c], SPR.knightTint[c]));
      SPR.knightLvFront.push(scaleLevels(SPR.knightsFront[c], SPR.knightFlashFront[c], SPR.knightTintFront[c]));
      SPR.knightLvSide.push(scaleLevels(SPR.knightsSide[c], SPR.knightFlashSide[c], SPR.knightTintSide[c]));
    }
    const viewTables = { back: SPR.knightLv, front: SPR.knightLvFront, side: SPR.knightLvSide };
    for (const view of ['back', 'front', 'side']) {
      SPR.dashGhost[view] = [null];
      for (let lv = 1; lv <= 5; lv++) {
        const shape = viewTables[view][0][lv - 1].n;
        SPR.dashGhost[view][lv] = DASH_TINT_COLORS[lv].map((col) => makeFlash(shape, col));
      }
    }
    // Pre-rendered pulsing outer outlines for the local hero (cyan / white flash /
    // orange for HOLD / cyan for climb). They sit behind the body sprite.
    const buildOutlineCanvas = (shape, innerCol, outerCol) => {
      const P = 3, w = shape.width, h = shape.height;
      const c = mk(w + P * 2, h + P * 2);
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      const inner = makeFlash(shape, innerCol);
      const outer = makeFlash(shape, outerCol);
      g.globalAlpha = 0.55;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== 2) continue;
          g.drawImage(outer, P + dx, P + dy);
        }
      }
      g.globalAlpha = 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) g.drawImage(inner, P + dx, P + dy);
      }
      return c;
    };
    for (const view of ['back', 'front', 'side']) {
      SPR.localOutline[view] = [];
      for (let lv = 0; lv < 5; lv++) {
        const shape = viewTables[view][0][lv].n;
        SPR.localOutline[view].push({
          gold: buildOutlineCanvas(shape, '#a8f6ff', '#2fc0ff'),  // canonical local cyan rim
          light: buildOutlineCanvas(shape, '#ffffff', '#8ff3ff'),
          alert: buildOutlineCanvas(shape, '#ffe1b8', '#ff7a3d'),  // HOLD warning stays orange
          cool: buildOutlineCanvas(shape, '#e8ffff', '#59dcff'),
        });
      }
    }
    SPR.bashText = mk(112, 30);
    const bg2 = SPR.bashText.getContext('2d');
    bg2.imageSmoothingEnabled = false;
    drawPixelText(bg2, 'BASHOO!', 56, 5, 2, ['#ffffff', '#fff3b0', '#ffb84d', '#ff5a4a'], '#071023', '#2a1638');
    // Native-resolution parachute canopy + ropes, cached so the drop sequence
    // can shrink → grow it with crisp nearest-neighbour scaling.
    SPR.parachute = mk(38, 28);
    const pg = SPR.parachute.getContext('2d');
    pg.imageSmoothingEnabled = false;
    drawParachute(pg, 19, 14, 0, 0);
    SPR.slime = buildSlime(); SPR.slimeFlash = makeFlash(SPR.slime);
    SPR.goblin = buildGoblin(); SPR.goblinFlash = makeFlash(SPR.goblin);
    spritesBuilt = true;
  }

  // Pick the right directional sprite set for a knight's facing angle & level.
  const VERTICAL_VIEW_RATIO = 0.82;
  function knightViewFor(faceAng) {
    const cx = Math.cos(faceAng || 0), sy = Math.sin(faceAng || 0);
    if (Math.abs(sy) >= Math.abs(cx) * VERTICAL_VIEW_RATIO) return sy >= 0 ? 'front' : 'back';
    return 'side';
  }
  function knightSpriteSet(color, lv, view) {
    const l = clamp(lv || 1, 1, 5) - 1;
    const tables = {
      back: [SPR.knightLv, SPR.knights, SPR.knightFlash, SPR.knightTint],
      front: [SPR.knightLvFront, SPR.knightsFront, SPR.knightFlashFront, SPR.knightTintFront],
      side: [SPR.knightLvSide, SPR.knightsSide, SPR.knightFlashSide, SPR.knightTintSide],
    };
    const t = tables[view] || tables.back;
    const set = t[0][color] && t[0][color][l];
    if (set) return set;
    return { n: t[1][color] || t[1][0], f: t[2][color] || t[2][0], t: t[3][color] || t[3][0] };
  }

  // ---------------------------------------------------------------- sky + arena backgrounds
  const DAY_STOPS = ['#12164a', '#1c2c78', '#2f54b6', '#4b84da', '#77b6ee', '#b5e0f7', '#f6e2b8'];
  const DUSK_STOPS = ['#180d3d', '#3b165c', '#7a286b', '#c44763', '#f0785c', '#ffb065', '#ffe0a0'];
  const NIGHT_STOPS = ['#08051c', '#120b36', '#231455', '#3a1f78', '#562b92', '#7c43aa', '#bd86c9'];

  function sampleStops(stops, t) {
    const n = stops.length - 1;
    const f = clamp(t, 0, 0.99999) * n;
    const i = Math.floor(f);
    return mixHex(stops[i], stops[i + 1], f - i);
  }

  function buildSky(V, dusk, night) {
    const { Bw, Bh } = V;
    const c = mk(Bw, Bh), g = c.getContext('2d');
    const stops = night ? NIGHT_STOPS : (dusk ? DUSK_STOPS : DAY_STOPS);
    const bands = Math.max(20, Math.round(Bh / 9));
    const cols = [];
    for (let i = 0; i < bands; i++) cols.push(sampleStops(stops, Math.pow(i / (bands - 1), 0.92)));
    // horizontal banded gradient with one-row pixel dithering at the seams
    for (let i = 0; i < bands; i++) {
      const y0 = Math.floor((i * Bh) / bands);
      const y1 = Math.floor(((i + 1) * Bh) / bands);
      R(g, 0, y0, Bw, y1 - y0, cols[i]);
      if (i > 0) {
        for (let x = (i % 2); x < Bw; x += 2) P(g, x, y0, cols[i - 1]);
        for (let x = ((i + 1) % 2); x < Bw; x += 2) P(g, x, y0 + 1, cols[i - 1]);
      }
    }
    // stars (higher density in dusk)
    const rnd = lcg(night ? 7751 : (dusk ? 9871 : 4411));
    const starCol = night ? '#f1e6ff' : (dusk ? '#ffe6c4' : '#f6f3ff');
    const n = Math.round((Bw * Bh) / (night ? 1250 : (dusk ? 1900 : 3100)));
    for (let i = 0; i < n; i++) {
      const x = Math.floor(rnd() * Bw);
      const y = Math.floor(rnd() * rnd() * Bh * 0.62);
      P(g, x, y, starCol);
      if (rnd() < 0.16) { P(g, x - 1, y, starCol); P(g, x + 1, y, starCol); P(g, x, y - 1, starCol); P(g, x, y + 1, starCol); }
    }
    // pixel moon / sun
    const mr = Math.max(8, Math.round(Math.min(Bw, Bh) * 0.062));
    const mx = Math.round(Bw * 0.8), my = Math.round(Bh * 0.105);
    const glowCol = night ? '#b99aff' : (dusk ? '#ff9a70' : '#ffe3a0');
    const bodyCol = night ? '#e9dcff' : (dusk ? '#ffc27a' : '#fff0bd');
    const shadeCol = night ? '#a58ad9' : (dusk ? '#e78362' : '#f0c987');
    for (let y = -mr - 5; y <= mr + 5; y++) {
      for (let x = -mr - 5; x <= mr + 5; x++) {
        const d = Math.hypot(x, y);
        if (d <= mr) {
          const col = (x + y * 0.6 > mr * 0.55) ? shadeCol : bodyCol;
          P(g, mx + x, my + y, col);
        } else if (d <= mr + 4 && ((x + y) & 1) === 0) {
          P(g, mx + x, my + y, mixHex(glowCol, cols[Math.floor((my + y) / Bh * bands)] || cols[0], dusk ? 0.35 : 0.45));
        }
      }
    }
    // craters / details
    R(g, mx - Math.round(mr * 0.35), my - Math.round(mr * 0.2), 2, 2, shadeCol);
    R(g, mx + Math.round(mr * 0.25), my + Math.round(mr * 0.25), 3, 2, shadeCol);
    P(g, mx + Math.round(mr * 0.1), my - Math.round(mr * 0.45), bodyCol);
    // tiny halo rings
    for (let k = 0; k < 2; k++) {
      const rr = mr + 7 + k * 3;
      for (let a = 0; a < TAU; a += 0.09) {
        if ((Math.floor(a * 10) + k) % 3 !== 0) continue;
        P(g, mx + Math.round(Math.cos(a) * rr), my + Math.round(Math.sin(a) * rr), blendToward(glowCol, dusk ? 0.25 : 0.2));
      }
    }
    // distant floating islands
    const s = clamp(Math.round(Math.min(Bw, Bh) * 0.085), 11, 28);
    drawDistantIsle(g, Math.round(Bw * 0.15), Math.round(Bh * 0.24), s, dusk || night);
    drawDistantIsle(g, Math.round(Bw * 0.87), Math.round(Bh * 0.4), Math.round(s * 0.8), dusk || night);
    drawDistantIsle(g, Math.round(Bw * 0.09), Math.round(Bh * 0.66), Math.round(s * 0.72), dusk || night);
    drawDistantIsle(g, Math.round(Bw * 0.91), Math.round(Bh * 0.72), s, dusk || night);
    // soft cloud sea gradient near the very bottom
    for (let y = Math.floor(Bh * 0.78); y < Bh; y++) {
      const t = (y - Bh * 0.78) / (Bh * 0.22);
      for (let x = 0; x < Bw; x++) {
        const h = hash2(x >> 1, y >> 1);
        if (t + (h - 0.5) * 0.55 > 0.3) {
          P(g, x, y, night ? '#d7bdf2' : (dusk ? '#ffcf9a' : '#e9f5ff'));
        } else if (t > 0.5) {
          P(g, x, y, night ? '#8160b5' : (dusk ? '#f29a7c' : '#c3e4fa'));
        }
      }
    }
    return c;
  }

  function blendToward(hex, alpha) {
    // lighten a colour slightly (used for tiny glints)
    return mixHex(hex, '#ffffff', alpha);
  }

  function drawDistantIsle(g, cx, cy, s, dusk) {
    const grass = dusk ? '#b06a55' : '#62b56f';
    const grassHi = dusk ? '#e69a6f' : '#9ee28a';
    const grassDk = dusk ? '#703e54' : '#317a5b';
    const rock = dusk ? '#5d3b64' : '#5b5478';
    const rockDk = dusk ? '#35224a' : '#373352';
    const rockHi = dusk ? '#8d5671' : '#847894';
    // rock cone
    for (let y = 0; y < Math.round(s * 1.25); y++) {
      const t = y / (s * 1.25);
      const half = Math.max(1, Math.round(s * 0.5 * (1 - t) + Math.sin(y * 1.7) * 0.8));
      for (let x = -half; x <= half; x++) {
        let col = rock;
        if (y % 5 === 0) col = rockDk;
        if (x < -half * 0.35) col = rockHi;
        if (x > half * 0.55) col = rockDk;
        P(g, cx + x, cy + y, col);
      }
    }
    P(g, cx, cy + Math.round(s * 1.25), rockDk);
    // grass cap
    for (let x = -Math.round(s * 0.55); x <= Math.round(s * 0.55); x++) {
      P(g, cx + x, cy, grass);
      if (Math.abs(x) < s * 0.45) P(g, cx + x, cy - 1, grassHi);
      if (Math.abs(x) < s * 0.52) P(g, cx + x, cy + 1, grassDk);
    }
    // little tower / tree
    R(g, cx - Math.round(s * 0.22), cy - Math.round(s * 0.34), Math.max(1, Math.round(s * 0.12)), Math.round(s * 0.34), dusk ? '#3d2a55' : '#3f4d79');
    P(g, cx - Math.round(s * 0.22), cy - Math.round(s * 0.38), dusk ? '#ffc27a' : '#ffe59e');
    R(g, cx + Math.round(s * 0.18), cy - Math.round(s * 0.2), 2, Math.max(2, Math.round(s * 0.2)), dusk ? '#5a354d' : '#3d6d54');
    R(g, cx + Math.round(s * 0.18) - 1, cy - Math.round(s * 0.28), 4, 2, grass);
    // waterfall
    const wx = cx + Math.round(s * 0.05);
    for (let y = 0; y < Math.round(s * 1.7); y++) {
      if ((y + Math.round(s)) % 5 !== 3) P(g, wx, cy + 1 + y, dusk ? '#ffd7b0' : '#e6f8ff');
      if (y % 3 === 0) P(g, wx + 1, cy + 1 + y, dusk ? '#ffb58e' : '#9bdff5');
    }
    // mist puffs at base
    R(g, wx - 2, cy + 1 + Math.round(s * 1.7), 5, 1, dusk ? '#ffd7b0' : '#f4fbff');
    P(g, wx - 3, cy + Math.round(s * 1.7), dusk ? '#ffd7b0' : '#d4f1ff');
  }

  // Slightly desaturated & darkened so knights, sparks and slash trails pop.
  const FLOOR = {
    grout: '#2f444e', groutDk: '#243740',
    teal: ['#526f72', '#5c7b7a', '#4a666b', '#667f7e', '#567278', '#4f6a73'],
    tealDk: ['#455f68', '#506b6f', '#3e5862', '#577176'],
    moss: ['#46695b', '#527566', '#3e6157'],
    sand: ['#a89a79', '#988b6e', '#b5a684', '#877b62', '#a09273'],
  };

  function buildArena(V) {
    const { Bw, Bh, cx, cy, sc } = V;
    const Rs = 100 * sc;
    const c = mk(Bw, Bh), g = c.getContext('2d');
    const rnd = lcg(90210);
    const ICX = Math.round(cx), ICY = Math.round(cy);

    // ---------- floating island underside
    const rockTop = ICY - Rs * 0.2;
    const rockBot = ICY + Rs * 1.55;
    const rockCols = ['#4a3d63', '#3f355a', '#574868', '#33294e'];
    const rockSpec = rnd;
    for (let y = Math.floor(rockTop); y <= Math.ceil(rockBot); y++) {
      const t = (y - ICY) / Rs; // -0.2 .. 1.55
      let half;
      if (t <= 0.22) half = Rs * 0.97;
      else {
        const u = clamp((t - 0.22) / 1.33, 0, 1);
        half = Rs * Math.pow(1 - u, 0.72) * (0.94 + hash2(y, 7) * 0.1);
      }
      if (half < 0.6) half = 0.6;
      const xl = Math.round(ICX - half), xr = Math.round(ICX + half);
      const band = Math.floor(y / 7) % 4;
      for (let x = xl; x <= xr; x++) {
        const u = (x - ICX) / half;
        let col = rockCols[band];
        if (u < -0.55) col = '#67516f';
        else if (u > 0.62) col = '#2d2545';
        if ((y + x) % 13 === 0 && u > -0.6) col = '#3a3054';
        if (x === xl || x === xr || y >= rockBot - 1) col = '#1b1535';
        P(g, x, y, col);
      }
    }
    // hanging crystals / stones under the island
    for (let i = 0; i < 8; i++) {
      const a = rnd() * Math.PI + 0.1;
      const rr = Rs * (0.25 + rnd() * 0.5);
      const x = Math.round(ICX + Math.cos(a) * rr * 0.85);
      const y = Math.round(ICY + Rs * 0.4 + Math.sin(a) * rr * 0.8 + Rs * 0.35);
      if (y > rockBot - 4) continue;
      const h = 3 + Math.floor(rnd() * 4);
      for (let k = 0; k < h; k++) {
        const w = k === 0 ? 3 : (k === 1 ? 2 : 1);
        R(g, x - Math.floor(w / 2), y + k, w, 1, k === 0 ? '#7f6a92' : '#5b4a72');
      }
      P(g, x, y + h, '#2a2142');
    }
    // glowing rim crystals
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * (0.08 + rnd() * 0.84) + Math.PI * 0.5 * (rnd() < 0.5 ? 0 : 1);
      const x = Math.round(ICX + Math.cos(a + 0.55) * Rs * (0.72 + rnd() * 0.2));
      const y = Math.round(ICY + Rs * 0.33 + rnd() * Rs * 0.2);
      P(g, x, y, '#8ff4ff'); P(g, x, y + 1, '#47b8e8'); P(g, x + 1, y + 1, '#2b6ea8');
    }
    // waterfall streaming off the rim (left-lower)
    const wx = Math.round(ICX - Rs * 0.52);
    const wy0 = Math.round(ICY + Rs * 0.1);
    const wy1 = Math.round(ICY + Rs * 1.62);
    for (let y = wy0; y < wy1; y++) {
      const u = (y - wy0) / (wy1 - wy0);
      const w = 2 + Math.round(u * 2.4);
      for (let x = 0; x < w; x++) {
        const n = hash2(x + 3, Math.floor(y / 2));
        if (n < 0.16) continue;
        P(g, wx + x, y, x === 0 ? '#e9fbff' : (x === w - 1 ? '#6ec7ee' : '#a7e7f8'));
      }
      if (y % 9 === 0) P(g, wx - 1 - Math.round(u * 2), y, '#d6f6ff');
    }
    // foam mist at the waterfall base
    for (let i = 0; i < 10; i++) {
      const mx = wx - 8 + Math.floor(rnd() * 22);
      const my = wy1 - 3 + Math.floor(rnd() * 9);
      R(g, mx, my, 2 + Math.floor(rnd() * 3), 1, rnd() < 0.5 ? '#e9f8ff' : '#c3e6f7');
    }
    // hanging vines
    for (let i = 0; i < 7; i++) {
      const ang = 0.25 + rnd() * 2.6;
      const x = Math.round(ICX + Math.cos(ang) * Rs * 0.9);
      const y0 = Math.round(ICY + Math.abs(Math.sin(ang)) * Rs * 0.35 + Rs * 0.12);
      const len = Math.round(Rs * (0.18 + rnd() * 0.3));
      for (let k = 0; k < len; k++) {
        if (k % 5 === 4) continue;
        P(g, x + Math.round(Math.sin(k * 0.6) * 1.2), y0 + k, k < 3 ? '#4d8a62' : '#326a55');
      }
    }

    // ---------- arena disc (per-pixel, crisp)
    const Rint = Math.ceil(Rs) + 2;
    for (let y = ICY - Rint; y <= ICY + Rint; y++) {
      for (let x = ICX - Rint; x <= ICX + Rint; x++) {
        const dx = x - ICX, dy = y - ICY;
        const rr = Math.hypot(dx, dy);
        if (rr > Rs + 0.3) continue;
        if (rr > Rs - 0.8) { P(g, x, y, '#172335'); continue; }
        if (rr > Rs - 1.8) { P(g, x, y, (dx + dy < -Rs * 0.4) ? '#f0dfae' : (dx + dy > Rs * 0.5 ? '#6e6555' : '#a38f68')); continue; }
        const q = rr / Rs;
        const ang = Math.atan2(dy, dx);
        if (q > 0.845) {
          // rim blocks
          const secs = 40;
          const sf = ((ang + Math.PI) / TAU) * secs;
          const sec = Math.floor(sf);
          const frac = sf - sec;
          const radial = q > 0.918 ? 1 : 0;
          const rb = Math.abs(q - 0.918) * Rs;
          if (frac < 0.075 || rb < 0.9) { P(g, x, y, '#4d4b47'); continue; }
          let ci = (sec * 3 + radial * 5 + Math.floor(hash2(sec, radial) * 3)) % FLOOR.sand.length;
          let col = FLOOR.sand[ci];
          // top-left highlight on each block
          if (frac < 0.16 && radial === 0) col = mixHex(col, '#ffffff', 0.18);
          if (radial === 1 && frac > 0.88) col = mixHex(col, '#000000', 0.14);
          P(g, x, y, col);
          continue;
        }
        // main tiled floor
        const rowH = 6;
        const row = Math.floor(dy / rowH);
        const off = (row & 1) ? 4 : 0;
        const tx = Math.floor((dx + off + 400) / 9) - Math.floor((off + 400) / 9);
        const localX = ((dx + off) % 9 + 9) % 9;
        const localY = ((dy % rowH) + rowH) % rowH;
        if (localX === 0 || localY === 0) { P(g, x, y, (q > 0.62 ? FLOOR.grout : FLOOR.groutDk)); continue; }
        const h = hash2(tx + 31, row + 17);
        let pal;
        if (q > 0.63) {
          pal = (h < 0.14) ? FLOOR.moss : ((h > 0.86) ? FLOOR.sand : FLOOR.teal);
        } else if (q > 0.38) {
          pal = (h < 0.08) ? FLOOR.moss : FLOOR.tealDk;
        } else {
          pal = FLOOR.tealDk;
        }
        let col = pal[Math.floor(h * 997) % pal.length];
        // tiny bevel on tile top-left
        if (localX === 1 && localY === 1) col = mixHex(col, '#ffffff', 0.14);
        else if (localX === 8 || localY === rowH - 1) col = mixHex(col, '#000000', 0.1);
        P(g, x, y, col);
      }
    }

    // ---------- faint inlaid rune glyphs around the floor
    const glyphs = [
      ['101', '111', '101'], ['110', '101', '011'], ['010', '111', '010'], ['111', '001', '111'],
      ['100', '111', '001'], ['011', '010', '110'], ['101', '010', '101'], ['111', '100', '110'],
    ];
    for (let k = 0; k < 8; k++) {
      const a = k * (TAU / 8) + Math.PI / 8;
      const gr = Rs * 0.61;
      const gx = Math.round(ICX + Math.cos(a) * gr), gy = Math.round(ICY + Math.sin(a) * gr);
      const rot = Math.floor(a / (TAU / 8)) % 4;
      const pat = glyphs[k % glyphs.length];
      for (let ry = 0; ry < 3; ry++) for (let rx = 0; rx < 3; rx++) {
        let px0 = rx, py0 = ry;
        if (rot === 1) { px0 = 2 - ry; py0 = rx; } else if (rot === 2) { px0 = 2 - rx; py0 = 2 - ry; } else if (rot === 3) { px0 = ry; py0 = 2 - rx; }
        if (pat[py0][px0] !== '1') continue;
        P(g, gx + rx - 1 + 1, gy + ry - 1 + 1, '#3a5961');
        P(g, gx + rx - 1, gy + ry - 1, '#86d4cf');
      }
    }

    // ---------- central sun / compass emblem
    const Rem = Rs * 0.335;
    const eint = Math.ceil(Rem) + 2;
    for (let y = ICY - eint; y <= ICY + eint; y++) {
      for (let x = ICX - eint; x <= ICX + eint; x++) {
        const dx = x - ICX, dy = y - ICY;
        const rr = Math.hypot(dx, dy);
        const q = rr / Rem;
        if (q > 1.04) continue;
        const ang = Math.atan2(dy, dx);
        let col = null;
        if (q > 0.97) col = '#1d2d44';
        else if (q > 0.9) {
          col = ((Math.floor((ang + Math.PI) / TAU * 32) & 1) === 0) ? '#efcb72' : '#d3a552';
        } else if (q > 0.85) col = '#22456e';
        else if (q > 0.8) col = '#b78943';
        else {
          // field
          col = '#2c5a88';
          const sec = Math.floor((ang + Math.PI) / TAU * 16);
          if (sec & 1) col = '#315f8e';
          const u = dx / Rem, v = dy / Rem;
          const ray = Math.min(Math.abs(u), Math.abs(v), Math.abs(Math.abs(u) - Math.abs(v)) * 0.75);
          if (q > 0.3 && q < 0.76 && ray < 0.045) col = '#e6c36b';
          if (q < 0.28) {
            col = (q < 0.11) ? '#a9f2ff' : (dx + dy * 0.5 < -Rem * 0.08 ? '#ffe9a3' : '#ecc871');
            if (q > 0.24) col = '#b98a40';
          } else if (q > 0.56 && q < 0.66) {
            // small orbiting jewels
            const seg = Math.floor((ang + Math.PI) / TAU * 8);
            const af = ((ang + Math.PI) / TAU * 8) - seg;
            if (Math.abs(af - 0.5) < 0.11) col = '#8fe9ff';
          }
        }
        if (col) P(g, x, y, col);
      }
    }
    // compass points peeking beyond the disc
    const pts = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (const [px0, py0] of pts) {
      for (let k = Math.ceil(Rem * 1.0); k < Rem * 1.19; k++) {
        const w = k > Rem * 1.1 ? 1 : 2;
        R(g, ICX + px0 * k - (px0 === 0 ? Math.floor(w / 2) : (px0 > 0 ? 0 : w - 1)), ICY + py0 * k - (py0 === 0 ? Math.floor(w / 2) : (py0 > 0 ? 0 : w - 1)), px0 === 0 ? w : 1, py0 === 0 ? w : 1, '#e2bc64');
      }
    }
    // a few cracks near the rim
    const cracks = [[-0.62, 0.3, 0.2, -0.12], [0.55, -0.45, 0.16, 0.16], [0.18, 0.68, -0.14, -0.13], [-0.36, -0.62, 0.13, 0.16]];
    for (const [sx0, sy0, ddx, ddy] of cracks) {
      let px0 = Math.round(ICX + sx0 * Rs), py0 = Math.round(ICY + sy0 * Rs);
      for (let k = 0; k < 10; k++) {
        P(g, px0, py0, '#2a404b');
        if (k % 3 === 1) P(g, px0 + 1, py0, '#2a404b');
        px0 += Math.round(ddx * 8 + (k % 2 ? 0.5 : -0.5));
        py0 += Math.round(ddy * 8 + (k % 3 === 0 ? 0.4 : -0.2));
      }
    }
    return c;
  }

  function buildStage(Bw, Bh) {
    // The arena uses the same projection maths as the renderer.
    const sc = clamp(Math.min((Bw - 16) / 200, (Bh * 0.62) / 200), 0.5, 1.8);
    const cx = Bw / 2;
    const cy = Math.round(Bh * 0.47);
    const V = { Bw, Bh, cx, cy, sc };
    STAGE.V = V;
    STAGE.skyDay = buildSky(V, false, false);
    STAGE.skyDusk = buildSky(V, true, false);
    STAGE.skyNight = buildSky(V, false, true);
    STAGE.arena = buildArena(V);
    // cloud field (normalised coordinates so resizing keeps the composition)
    const rnd = lcg(13579);
    STAGE.clouds = [];
    const cloudCount = clamp(Math.round(Bw / 26) + 6, 9, 22);
    for (let i = 0; i < cloudCount; i++) {
      const depth = rnd(); // 0 far, 1 near
      STAGE.clouds.push({
        xn: rnd(), yn: 0.05 + rnd() * 0.82, w: 18 + rnd() * 30 + depth * 14,
        speed: 1.2 + depth * 3.2, depth: depth, front: false,
      });
    }
    // foreground low clouds (drawn after the arena so the island floats in the sky)
    for (let i = 0; i < 6; i++) {
      STAGE.clouds.push({
        xn: rnd(), yn: 0.78 + rnd() * 0.2, w: 34 + rnd() * 34, speed: 2.0 + rnd() * 2.0, depth: 0.6 + rnd() * 0.4, front: true,
      });
    }
    return V;
  }

  // ---------------------------------------------------------------- clouds
  function drawCloud(g, x, y, w, depth, dusk, front, night) {
    const white = night ? mixHex('#d9c0ff', '#6f4fa8', depth * 0.55) : (dusk ? mixHex('#ffd9b0', '#f08c78', depth * 0.6) : mixHex('#ffffff', '#c7e4f8', depth * 0.45));
    const shade = night ? '#49357d' : (dusk ? '#c56a78' : '#8fb9df');
    const light = night ? '#f1e4ff' : (dusk ? '#fff0d0' : '#ffffff');
    const W = Math.round(w), H = Math.max(5, Math.round(w * 0.34));
    const xi = Math.round(x), yi = Math.round(y);
    // puffs: three rounded lumps
    const lumps = [
      [0.0, 0.55, 0.42, 0.55], [0.24, 0.28, 0.52, 0.72], [0.55, 0.42, 0.45, 0.6], [0.7, 0.62, 0.3, 0.38],
    ];
    for (const [lx, ly, lw, lh] of lumps) {
      const lwPx = Math.max(3, Math.round(W * lw * 0.55));
      const lhPx = Math.max(2, Math.round(H * lh));
      const cx0 = xi + Math.round(W * lx) - Math.floor(lwPx / 2);
      const cy0 = yi + Math.round(H * ly) - Math.floor(lhPx / 2);
      for (let yy = 0; yy < lhPx; yy++) {
        const rowT = yy / Math.max(1, lhPx - 1);
        const inset = Math.round(Math.pow(Math.abs(rowT - 0.5) * 2, 2.2) * lwPx * 0.38);
        const xa = cx0 + inset, xb = cx0 + lwPx - 1 - inset;
        if (xb < xa) continue;
        for (let xx = xa; xx <= xb; xx++) {
          if (front && !dot(xx, yy + cy0, 99999, 99999)) continue;
          let col = white;
          if (yy === lhPx - 1 || (yy >= lhPx - 2 && (xx + yy) % 2 === 0)) col = shade;
          else if (yy === 0 && !front) col = light;
          P(g, xx, cy0 + yy, col);
        }
      }
    }
    if (!front) {
      // flat base
      for (let xx = Math.round(xi - W * 0.25); xx < xi + W * 0.78; xx++) {
        if (hash2(xx, yi + 3) < 0.22) continue;
        P(g, xx, yi + Math.round(H * 0.78), shade);
        P(g, xx, yi + Math.round(H * 0.78) - 1, white);
      }
    }
  }

  function drawClouds(g, V, time, duskMix, front, wind, nightMix) {
    const { Bw, Bh } = V;
    for (const c of STAGE.clouds) {
      if (!!c.front !== front) continue;
      const w = c.w * clamp(Math.min(Bw, Bh * 1.5) / 230, 0.62, 1.5);
      const span = Bw + w * 2 + 40;
      let x = ((c.xn * span + time * c.speed * (wind || 1)) % span) - w - 20;
      const y = c.yn * Bh + (front ? Math.sin(time * 0.3 + c.xn * 12) * 2 : 0);
      // day cloud then a dusk-coloured copy for a smooth phase change
      drawCloud(g, x, y, w, c.depth, false, front, false);
      if (duskMix > 0.01) {
        g.globalAlpha = duskMix;
        drawCloud(g, x, y, w, c.depth, true, front, false);
        g.globalAlpha = 1;
      }
      if (nightMix > 0.01) {
        g.globalAlpha = nightMix;
        drawCloud(g, x, y, w, c.depth, false, front, true);
        g.globalAlpha = 1;
      }
    }
  }

  // ---------------------------------------------------------------- dynamic drawing helpers
  function fencePoints(V) {
    const pts = [];
    for (let k = 0; k < 8; k++) {
      const a = k * (TAU / 8) + Math.PI / 8;
      pts.push({
        a: a,
        x: V.cx + Math.cos(a) * (100 + 4.5) * V.sc,
        y: V.cy + Math.sin(a) * (100 + 4.5) * V.sc,
      });
    }
    return pts;
  }

  function drawRuneFence(g, V, time, warn) {
    const cx = V.cx, cy = V.cy;
    const Rs = 100 * V.sc;
    const fr = (100 + 2.8) * V.sc;
    const pulse = (Math.sin(time * 6) + 1) * 0.5;
    const cols = ['#6ff1ff', '#9af7ff', '#45c9ea'];
    const warm = ['#ffe27a', '#ff9c62', '#ffce6a'];
    const pal = warn > 0.5 ? (Math.floor(time * 9) % 2 === 0 ? warm : cols) : (warn > 0.1 && Math.sin(time * 12) > 0.6 ? ['#ffe27a', '#ffffff', '#ffcf6a'] : cols);
    // energy arc
    const steps = Math.max(120, Math.round(fr * TAU));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * TAU;
      const wave = (i + Math.floor(time * 14)) % 11;
      if (wave > 7) continue;
      const x = Math.round(cx + Math.cos(a) * fr);
      const y = Math.round(cy + Math.sin(a) * fr);
      if (wave === 0) { P(g, x, y, pal[0]); P(g, x, y + 1, pal[2]); }
      else if (wave === 3) { P(g, x, y, pal[1]); P(g, x, y - 1, pal[2]); }
      else { P(g, x, y, pal[2]); if ((i & 3) === 0) P(g, x, y + 1, pal[0]); }
      // inner faint ring
      if (i % 5 === 0) {
        P(g, Math.round(cx + Math.cos(a) * (fr - 2.2)), Math.round(cy + Math.sin(a) * (fr - 2.2)), pal[2]);
      }
    }
    // floating rune glyphs between posts
    for (let k = 0; k < 16; k++) {
      const a = k * (TAU / 16) + 0.12 + Math.sin(time * 0.8 + k) * 0.02;
      const rr = fr + 2 + Math.sin(time * 2 + k * 1.3) * 1.4;
      const x = Math.round(cx + Math.cos(a) * rr), y = Math.round(cy + Math.sin(a) * rr);
      const fl = (k * 3 + Math.floor(time * 5)) % 7;
      if (fl < 2) continue;
      P(g, x, y, pal[0]);
      if (fl > 3) { P(g, x + 1, y, pal[1]); P(g, x, y + 1, pal[2]); P(g, x - 1, y, pal[2]); }
      if (fl > 5) P(g, x, y - 1, pal[1]);
    }
    // posts
    for (const p of fencePoints(V)) {
      const bx = Math.round(p.x), by = Math.round(p.y);
      // shadow
      R(g, bx - 3, by + 1, 7, 2, 'rgba(10,20,38,0.45)');
      // pillar
      R(g, bx - 3, by - 7, 6, 8, '#19263e');
      R(g, bx - 2, by - 6, 4, 7, '#8e98b5');
      R(g, bx - 2, by - 6, 1, 7, '#d9e3f2');
      R(g, bx + 1, by - 6, 1, 7, '#5c6a8d');
      R(g, bx - 4, by, 8, 2, '#19263e');
      R(g, bx - 3, by, 6, 1, '#a8b1c8');
      // rune crystal on top
      const bob = Math.round(Math.sin(time * 3 + p.a * 3) * 1);
      R(g, bx - 1, by - 11 + bob, 2, 3, '#19263e');
      P(g, bx, by - 12 + bob, pal[0]);
      P(g, bx - 1, by - 11 + bob, pal[1]); P(g, bx + 1, by - 11 + bob, pal[2]);
      P(g, bx, by - 10 + bob, pulse > 0.5 ? '#ffffff' : pal[0]);
      P(g, bx, by - 9 + bob, pal[2]);
      // tiny rune marks on the pillar
      P(g, bx, by - 4, pal[0]); P(g, bx - 1, by - 3, pal[2]); P(g, bx + 1, by - 3, pal[2]);
    }
  }

  function drawFenceStubs(g, V) {
    for (const p of fencePoints(V)) {
      const bx = Math.round(p.x), by = Math.round(p.y);
      R(g, bx - 3, by - 3, 2, 4, '#19263e'); R(g, bx - 2, by - 2, 1, 3, '#7d88a3');
      R(g, bx + 1, by - 4, 2, 5, '#19263e'); R(g, bx + 1, by - 3, 1, 4, '#5e6a8a');
      R(g, bx - 4, by, 8, 2, '#19263e'); R(g, bx - 3, by, 6, 1, '#5b6684');
      P(g, bx - 2, by - 3, '#36445f'); P(g, bx + 2, by - 4, '#36445f');
      if (Math.floor(bx * 3 + by) % 3 === 0) P(g, bx, by - 4, '#4b7e9e');
    }
  }

  function drawMagicCircle(g, cx, cy, rad, time, tint, alpha) {
    const rx = rad, ry = Math.max(2, rad * 0.5);
    const c1 = tint || '#74f0ff', c2 = '#ffe27a', c3 = '#ffffff';
    const ca = alpha == null ? 1 : alpha;
    const x0 = Math.floor(cx - rx - 2), x1 = Math.ceil(cx + rx + 2);
    const y0 = Math.floor(cy - ry - 2), y1 = Math.ceil(cy + ry + 2);
    const rot = time * 1.6;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        const q = Math.hypot(dx, dy);
        if (q > 1.06) continue;
        const ang = Math.atan2(dy, dx);
        let col = null;
        if (q > 0.95 && q <= 1.04) {
          const seg = Math.sin((ang + rot) * 9);
          col = seg > -0.2 ? c1 : c2;
        } else if (q > 0.83 && q <= 0.88) {
          col = ((Math.floor((ang + Math.PI + rot * 0.6) / TAU * 24) & 1) === 0) ? c2 : null;
        } else if (q > 0.63 && q <= 0.68) {
          col = c1;
        } else if (q > 0.3 && q <= 1.0) {
          // rotating spokes
          const spoke = Math.abs(Math.sin((ang + rot) * 4));
          if (spoke > 0.965 && (q < 0.82 || Math.sin((ang - rot) * 8) > 0.4)) col = c2;
          else if (q < 0.62 && Math.sin((ang - rot) * 6) > 0.92 && (q > 0.34 && q < 0.58)) col = c3;
        }
        if (q < 0.27) {
          const s = Math.sin((dx + dy) * 9 + time * 4);
          if (q < 0.2 && s > 0.25) col = c1;
          if (q < 0.09) col = c3;
        }
        if (col) {
          g.globalAlpha = ca;
          P(g, x, y, col);
          if ((x + y) % 3 === 0 && q > 0.5) P(g, x, y + 1, col);
          g.globalAlpha = 1;
        }
      }
    }
    // rising light motes
    for (let i = 0; i < 7; i++) {
      const a = time * 1.3 + i * 1.9;
      const rr = 0.55 + 0.35 * Math.sin(time * 2 + i);
      const mx = Math.round(cx + Math.cos(a) * rx * rr);
      const rise = ((time * 18 + i * 9) % 28);
      const my = Math.round(cy + Math.sin(a) * ry * rr - rise);
      if (my < y0 - 20) continue;
      g.globalAlpha = ca * Math.max(0, 1 - rise / 28);
      P(g, mx, my, i % 2 ? c2 : c1);
      if (i % 3 === 0) { P(g, mx + 1, my, c1); P(g, mx, my + 1, c1); }
      g.globalAlpha = 1;
    }
  }

  function drawLightPillar(g, cx, cy, height, time, alpha) {
    const top = Math.round(cy - height);
    for (let y = top; y < cy; y++) {
      const t = (y - top) / Math.max(1, height);
      const w = Math.round(2 + 5 * (1 - t));
      for (let x = -w; x <= w; x++) {
        if ((x + y + Math.floor(time * 10)) % 3 === 0) continue;
        if (Math.abs(x) > w - 1 && (y % 2 === 0)) continue;
        g.globalAlpha = alpha * (0.25 + 0.5 * (1 - t));
        P(g, cx + x, y, Math.abs(x) <= 1 ? '#ffffff' : '#8ef3ff');
      }
    }
    g.globalAlpha = 1;
  }

  function drawParachute(g, cx, cy, time, swing) {
    // canopy 30x13 centred on (cx, cy-top)
    const W = 30, H = 13;
    const x0 = Math.round(cx - W / 2), y0 = Math.round(cy - H);
    for (let yy = 0; yy < H; yy++) {
      const t = yy / (H - 1);
      // dome profile: wider in the middle, scalloped bottom
      const inset = Math.round((1 - Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI * 0.62)) * W * 0.46);
      const xa = x0 + inset, xb = x0 + W - 1 - inset;
      for (let xx = xa; xx <= xb; xx++) {
        const stripe = Math.floor(((xx - x0) / W) * 8);
        let col = stripe % 2 === 0 ? '#2f7df6' : '#f4fbff';
        if (stripe % 4 === 0) col = '#2459c4';
        if (tx(stripe, xx)) col = '#e4f2ff';
        // scallop along the bottom edge
        if (yy === H - 1) {
          const scallop = ((xx - xa) % 6);
          if (scallop === 5) continue;
          col = stripe % 2 === 0 ? '#1c49a8' : '#c8def4';
        } else if (yy === H - 2) {
          col = mixHex(col, '#0b1226', 0.25);
        }
        if (yy === 0) col = '#d8efff';
        P(g, xx, y0 + yy, col);
      }
    }
    // outline pixels (top/side) & ribs
    for (let xx = x0 + 6; xx < x0 + W - 6; xx++) P(g, xx, y0 - 1, '#0b1226');
    R(g, x0 + W / 2 - 1, y0 - 1, 2, 1, '#0b1226');
    // ropes
    const handY = cy + 7;
    const rope = (x1, y1, x2, y2) => {
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      for (let i = 0; i <= steps; i++) {
        const t = i / Math.max(1, steps);
        P(g, Math.round(lerp(x1, x2, t) + Math.sin(t * Math.PI) * swing * 0.6), Math.round(lerp(y1, y2, t)), (i % 3 === 0) ? '#c8b68c' : '#f4e6c0');
      }
    };
    rope(x0 + 5, y0 + H - 1, cx - 6, cy + 1);
    rope(x0 + W - 6, y0 + H - 1, cx + 6, cy + 1);
    rope(cx, y0 + H - 1, cx + 2, handY);
    // toggle handles
    P(g, cx - 7, cy + 1, '#ffd35c'); P(g, cx + 7, cy + 1, '#ffd35c');
  }
  function tx(stripe, xx) { return false; }

  function drawBubble(g, cx, cy, rad, time, ratio) {
    cx = Math.round(cx); cy = Math.round(cy);
    // faint fill
    for (let y = -rad; y <= rad; y++) {
      for (let x = -rad; x <= rad; x++) {
        const d = Math.hypot(x, y);
        if (d <= rad - 1) {
          if (((x + y) & 1) === 0 || d < rad * 0.55) {
            g.globalAlpha = 0.1 + 0.04 * Math.sin(time * 5 + x);
            P(g, cx + x, cy + y, '#7cecff');
          }
        }
      }
    }
    g.globalAlpha = 1;
    // pixel octagon-ish ring
    const steps = Math.ceil(rad * TAU * 1.4);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * TAU;
      const rr = rad + (Math.sin(time * 6 + a * 3) > 0.5 ? 0.6 : 0);
      const x = Math.round(cx + Math.cos(a) * rr);
      const y = Math.round(cy + Math.sin(a) * rr);
      const bright = (Math.floor((a / TAU) * 16 + time * 3) & 1) === 0;
      P(g, x, y, bright ? '#d6fbff' : '#55d7ff');
      if (i % 4 === 0) P(g, x, y + 1, '#2ca8de');
      if (i % 7 === 0) P(g, x, y - 1, '#ffffff');
    }
    // rotating glints
    for (let k = 0; k < 3; k++) {
      const a = -time * 2.2 + k * (TAU / 3);
      const gx = Math.round(cx + Math.cos(a) * rad * 0.72), gy = Math.round(cy + Math.sin(a) * rad * 0.72);
      P(g, gx, gy, '#ffffff'); P(g, gx + 1, gy, '#9af4ff'); P(g, gx, gy + 1, '#9af4ff'); P(g, gx - 1, gy, '#9af4ff'); P(g, gx, gy - 1, '#9af4ff');
    }
    // countdown arc on the top-left rim
    const frac = clamp(ratio == null ? 1 : ratio, 0, 1);
    const arcSteps = Math.round(frac * 28);
    for (let i = 0; i < arcSteps; i++) {
      const a = -Math.PI * 1.25 + (i / 28) * TAU * 0.75;
      P(g, Math.round(cx + Math.cos(a) * (rad + 2)), Math.round(cy + Math.sin(a) * (rad + 2)), '#ffe27a');
      P(g, Math.round(cx + Math.cos(a) * (rad + 2)), Math.round(cy + Math.sin(a) * (rad + 3)), '#c99844');
    }
  }

  function drawKnightSpriteAt(g, sprite, x, y, flip, alpha) {
    // anchor is the body centre near the feet; feet sit 6 px below the anchor.
    // Works for every level size (22×27 at Lv1 up to 34×42 at Lv5).
    const w = sprite.width, h = sprite.height;
    const dx = Math.round(x - w / 2), dy = Math.round(y - (h - 6));
    if (alpha != null) g.globalAlpha = alpha;
    if (flip) {
      g.save();
      g.translate(dx + w, dy);
      g.scale(-1, 1);
      g.drawImage(sprite, 0, 0);
      g.restore();
    } else {
      g.drawImage(sprite, dx, dy);
    }
    if (alpha != null) g.globalAlpha = 1;
  }

  // Draws the normal sprite with a translucent white hit-flash overlay so the
  // knight's colors stay readable even during hitstop / inside smoke.
  function drawKnightWithFlash(g, sprite, flash, x, y, flip, hit) {
    drawKnightSpriteAt(g, sprite, x, y, flip, 1);
    if (hit) drawKnightSpriteAt(g, flash, x, y, flip, 0.42);
  }

  function pixelLine(g, x1, y1, x2, y2, col, thick, outline) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))));
    if (outline) {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        R(g, Math.round(lerp(x1, x2, t)) - 1, Math.round(lerp(y1, y2, t)) - 1, (thick || 1) + 2, (thick || 1) + 2, outline);
      }
    }
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      R(g, Math.round(lerp(x1, x2, t)), Math.round(lerp(y1, y2, t)), thick || 1, thick || 1, col);
    }
  }

  function drawSword(g, x, y, angle, len, thick, alpha, hot, time) {
    // hilt at (x,y), blade extends along angle
    const bx = x + Math.cos(angle) * len, by = y + Math.sin(angle) * len;
    const th = thick || 2;
    if (hot) {
      // NPC attack telegraph: the blade flashes bright orange just before the swing.
      const pulse = 0.62 + 0.38 * Math.sin((time || 0) * 44);
      const baseA = alpha != null ? alpha : 1;
      g.globalAlpha = baseA * (0.22 + 0.28 * pulse);
      pixelLine(g, x, y, bx, by, '#ff7a2e', th + 6, null);
      g.globalAlpha = baseA * (0.4 + 0.35 * pulse);
      pixelLine(g, x, y, bx, by, '#ffb347', th + 2, null);
      g.globalAlpha = baseA;
      pixelLine(g, x, y, bx, by, '#4a1a0c', th + 1, null);
      pixelLine(g, x, y, bx, by, '#ff9b3a', th, null);
      pixelLine(g, x + Math.cos(angle) * 2, y + Math.sin(angle) * 2, bx, by, '#fff3b0', 1, null);
      const gx = x + Math.cos(angle) * 2, gy = y + Math.sin(angle) * 2;
      const px0 = -Math.sin(angle), py0 = Math.cos(angle);
      pixelLine(g, gx - px0 * 3, gy - py0 * 3, gx + px0 * 3, gy + py0 * 3, '#ffe27a', 2, '#4a1a0c');
      // blinking hot tip spark
      if (Math.sin((time || 0) * 30) > -0.2) drawStar4(g, Math.round(bx), Math.round(by), '#fff3b0', pulse > 0.6);
      P(g, Math.round(bx), Math.round(by), '#ffffff');
      g.globalAlpha = 1;
      return;
    }
    if (alpha != null) g.globalAlpha = alpha;
    pixelLine(g, x, y, bx, by, '#0b1226', th + 1, null);
    pixelLine(g, x, y, bx, by, '#eaf4ff', th, null);
    pixelLine(g, x + Math.cos(angle) * 2, y + Math.sin(angle) * 2, bx, by, '#9fc3e8', 1, null);
    // guard
    const gx = x + Math.cos(angle) * 2, gy = y + Math.sin(angle) * 2;
    const px0 = -Math.sin(angle), py0 = Math.cos(angle);
    pixelLine(g, gx - px0 * 3, gy - py0 * 3, gx + px0 * 3, gy + py0 * 3, '#ffd35c', 2, '#0b1226');
    if (alpha != null) g.globalAlpha = 1;
  }

  // SAO-flavoured sword skill streak: a bright white core, glowing cyan→violet→
  // crimson comet ribbon, ghost blade swings, tip star flare and digital shards.
  const SLASH_STYLES = [null,
    { core: '#ffffff', hot: '#c8f8ff', main: '#5cdcff', accent: '#3eb5ff', deep: '#246fe0', spark: '#e8fdff' },
    { core: '#ffffff', hot: '#d8eeff', main: '#78b8ff', accent: '#7d8cff', deep: '#4a5be0', spark: '#eef4ff' },
    { core: '#ffffff', hot: '#f0dcff', main: '#c08aff', accent: '#a06bff', deep: '#6f45d8', spark: '#ffe6ff' },
    { core: '#ffffff', hot: '#ffe0ea', main: '#ff7cae', accent: '#ff5f8a', deep: '#c73f8c', spark: '#fff0f6' },
    { core: '#ffffff', hot: '#ffe8d6', main: '#ff6a5c', accent: '#ff4d6e', deep: '#b93a7a', spark: '#ffe27a' },
  ];

  function drawSlash(g, p, sx, sy, time, view) {
    const raw = clamp((p.atkAnim || 0) / 0.2, 0, 1);
    const progress = clamp(1 - raw, 0, 1);
    if (progress >= 1) return;
    const lv = clamp(p.level || 1, 1, 5);
    const st = SLASH_STYLES[lv];
    const dir = p.atkDir || 0;
    const sign = ((p.atkSeq || 0) & 1) ? 1 : -1; // alternate swing orientation per slash
    const ease = 1 - Math.pow(1 - progress, 2.35);
    const SWEEP_HALF = 1.42;
    const start = dir - sign * SWEEP_HALF;
    const span = 0.5 + 2.34 * ease;
    const edge = start + sign * span;
    const fade = progress < 0.72 ? 1 : Math.max(0, (1 - progress) / 0.28);
    if (fade <= 0.01) return;
    const cx = Math.round(sx), cy = Math.round(sy - 8 - (lv - 1) * 1.8);
    const upRange = (p.up && p.up.range) || 0;
    const R = 19.5 + (lv - 1) * 2.0 + upRange * 2.4;
    const wMax = 5.2 + lv * 0.55 + upRange * 0.3;
    const handR = 5.5 + (lv - 1) * 0.85;
    const bladeLen = R - handR + 1.5;
    const steps = Math.max(4, Math.round(span * R * 1.15));

    // 1) faint outer halo arc hugging the tip path
    g.globalAlpha = 0.55 * fade;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (t < 0.3) continue;
      if ((i * 3 + lv) % 7 === 0) continue;
      const a = start + sign * span * t;
      const rr = R + 2 + (lv >= 4 && i % 4 === 0 ? 1 : 0);
      P(g, Math.round(cx + Math.cos(a) * rr), Math.round(cy + Math.sin(a) * rr), t > 0.78 ? st.hot : st.accent);
    }
    g.globalAlpha = 1;

    // 2) main comet ribbon (thick near the blade, tapering to a point behind)
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = start + sign * span * t;
      const prof = 0.15 + 0.85 * Math.pow(t, 0.72);
      const th = Math.max(1, Math.round(wMax * prof));
      const tailFade = Math.min(1, 0.2 + t * 3.8);
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let d = 0; d < th; d++) {
        const depth = d / Math.max(1, th - 1);
        let col, al;
        if (d === 0) { col = st.core; al = 0.98; }
        else if (d === 1) { col = st.hot; al = 0.95; }
        else if (depth < 0.5) { col = st.main; al = 0.9; }
        else if (depth < 0.8) { col = st.accent; al = 0.76; }
        else { col = st.deep; al = 0.64; }
        if (d >= 2) {
          if (t < 0.72 && ((i + d * 2) % 6 === 0)) continue;
          if (t < 0.24 && ((i + d) & 1)) continue;
        }
        g.globalAlpha = al * tailFade * fade;
        P(g, Math.round(cx + ca * (R - d)), Math.round(cy + sa * (R - d)), col);
      }
    }
    g.globalAlpha = 1;

    // 2.5) detached outer slash wave: peels ahead of the ribbon as a razor-thin arc
    if (progress > 0.16 && fade > 0.12) {
      const waveSpan = Math.min(span, 1.35 + lv * 0.12);
      const wSteps = Math.max(7, Math.round(waveSpan * (R + 7) * 1.05));
      const wR = R + 3.4 + progress * (3.2 + lv * 0.55);
      g.globalAlpha = 0.72 * fade;
      for (let i = 0; i <= wSteps; i++) {
        const t = i / wSteps;
        if (t > 0.8) continue;
        if (i % 5 === 0 && t > 0.3) continue;
        const a = edge - sign * waveSpan * t;
        P(g, Math.round(cx + Math.cos(a) * wR), Math.round(cy + Math.sin(a) * wR), t < 0.24 ? st.core : (t < 0.52 ? st.hot : st.main));
        if (t < 0.4 && i % 2 === 0) P(g, Math.round(cx + Math.cos(a) * (wR + 1)), Math.round(cy + Math.sin(a) * (wR + 1)), st.main);
      }
      g.globalAlpha = 0.34 * fade;
      for (let i = 0; i <= wSteps; i++) {
        const t = i / wSteps;
        if (t > 0.52 || i % 4 === 0) continue;
        const a = edge - sign * waveSpan * 0.84 * t;
        P(g, Math.round(cx + Math.cos(a) * (wR + 2.3)), Math.round(cy + Math.sin(a) * (wR + 2.3)), st.accent);
      }
      g.globalAlpha = 1;
    }

    // 3) ghost blades trailing the swing (more at higher levels)
    const ghostN = lv <= 1 ? 1 : (lv <= 3 ? 2 : 3);
    for (let k = ghostN; k >= 1; k--) {
      const off = 0.17 * k;
      if (span < off + 0.14) continue;
      const a = edge - sign * off;
      const ca = Math.cos(a), sa = Math.sin(a);
      const x1 = Math.round(cx + ca * handR), y1 = Math.round(cy + sa * handR);
      const x2 = Math.round(cx + ca * (R + 1.5)), y2 = Math.round(cy + sa * (R + 1.5));
      const fadeK = (ghostN - k) / Math.max(1, ghostN);
      const al = (0.2 + fadeK * 0.22) * fade * (0.55 + 0.45 * progress);
      g.globalAlpha = Math.min(0.55, al * 1.05);
      pixelLine(g, x1, y1, x2, y2, st.deep, 4, null);
      g.globalAlpha = Math.min(0.78, al * 1.5);
      pixelLine(g, x1, y1, x2, y2, st.main, 2, null);
      g.globalAlpha = Math.min(0.94, al * 2.1);
      pixelLine(g, x1, y1, x2, y2, st.hot, 1, null);
    }
    g.globalAlpha = 1;

    // 4) the blade itself at the leading edge with a glowing sheath
    const ec = Math.cos(edge), es = Math.sin(edge);
    const handX = Math.round(cx + ec * handR), handY = Math.round(cy + es * handR);
    const tipX = Math.round(cx + ec * (R + 1.5)), tipY = Math.round(cy + es * (R + 1.5));
    g.globalAlpha = 0.42 * fade;
    pixelLine(g, handX, handY, tipX, tipY, st.main, 5, null);
    g.globalAlpha = 0.72 * fade;
    pixelLine(g, handX, handY, tipX, tipY, st.hot, 3, null);
    g.globalAlpha = 1;
    drawSword(g, handX, handY, edge, bladeLen, 2, fade);

    // 5) star flare / cross rays at the blade tip
    const glintPulse = Math.sin(clamp(progress, 0, 1) * Math.PI);
    if (glintPulse > 0.04) {
      const big = lv >= 4 || progress < 0.35;
      g.globalAlpha = Math.min(1, 0.7 + glintPulse * 0.3) * fade;
      drawStar4(g, tipX, tipY, st.spark, big);
      const rayLen = 2 + Math.round(glintPulse * 2) + (lv >= 3 ? 1 : 0);
      for (let r = 2; r <= rayLen + 1; r++) {
        P(g, tipX + r, tipY + r, st.hot);
        P(g, tipX - r, tipY - r, st.hot);
        if (lv >= 3) {
          P(g, tipX + r, tipY - r, st.main);
          P(g, tipX - r, tipY + r, st.main);
        }
      }
      if (lv >= 5) {
        P(g, tipX + 1, tipY + 2, '#ffffff'); P(g, tipX - 2, tipY - 1, st.spark);
        P(g, tipX + 2, tipY - 1, st.accent); P(g, tipX - 1, tipY + 2, st.accent);
      }
      g.globalAlpha = 1;
    }

    // 6) digital shards / diamonds peeling off the trail
    const shardN = 3 + lv;
    for (let k = 0; k < shardN; k++) {
      const h1 = dashHash(k * 3.17 + lv * 7.3 + (p.atkSeq || 0) * 11.1);
      const h2 = dashHash(k * 5.31 + lv * 2.9 + 4.7 + (p.atkSeq || 0) * 3.1);
      const lag = 0.12 + 0.82 * h1 * Math.min(1, progress * 1.8 + 0.15);
      if (span < lag) continue;
      const a = edge - sign * lag;
      const rr = R + 1.5 + h2 * (4 + lv) + progress * (3 + k * 0.5);
      const px0 = Math.round(cx + Math.cos(a) * rr), py0 = Math.round(cy + Math.sin(a) * rr);
      const tw = Math.sin((progress * 9 + k * 1.7 + lv) * 3);
      if (tw < -0.45) continue;
      g.globalAlpha = (0.5 + 0.45 * h2) * fade * Math.min(1, progress * 2.2 + 0.2);
      if (k % 3 === 0) {
        P(g, px0, py0, st.hot);
        P(g, px0 - 1, py0, st.hot); P(g, px0 + 1, py0, st.hot);
        P(g, px0, py0 - 1, st.main); P(g, px0, py0 + 1, st.main);
        P(g, px0, py0, '#ffffff');
      } else {
        P(g, px0, py0, st.spark);
        P(g, px0 + 1, py0, st.main);
        P(g, px0, py0 + 1, st.accent);
      }
    }
    g.globalAlpha = 1;

    // 7) tangent streak peels away from the blade at Lv2+
    if (lv >= 2 && progress > 0.1 && progress < 0.9) {
      const lag = 0.34;
      if (span > lag) {
        const a = edge - sign * lag;
        const ca = Math.cos(a), sa = Math.sin(a);
        const tx = -sa * sign, ty = ca * sign;
        const dist = 2 + progress * (5 + lv * 1.2);
        const x1 = Math.round(cx + ca * (R - 1));
        const y1 = Math.round(cy + sa * (R - 1));
        g.globalAlpha = 0.62 * fade;
        for (let k = 0; k < dist; k++) {
          if ((k + lv) % 3 === 0) continue;
          P(g, Math.round(x1 + tx * k), Math.round(y1 + ty * k), k < 2 ? '#ffffff' : st.main);
        }
        g.globalAlpha = 1;
      }
    }
  }

  // ---------------------------------------------------------------- dash VFX (levels 1-5)
  const DASH_TRAIL = [
    null,
    ['#ffffff', '#9ce9ff', '#4fc3e8', '#82bdff'],
    ['#ffffff', '#b79aff', '#d68cff', '#8ff3ff', '#e0b8ff'],
    ['#ffffff', '#c86bff', '#ff6fd8', '#d68cff', '#9d7bff'],
    ['#ffffff', '#ff6a5c', '#ff5ca8', '#d66bff', '#ffb06a', '#b45cff'],
    ['#ffffff', '#ff4d55', '#ff8a3a', '#ff5ce0', '#b45cff', '#ff2e6e', '#ffd35c'],
  ];

  function dashHash(i) {
    const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  function drawStar4(g, x, y, col, big) {
    x = Math.round(x); y = Math.round(y);
    P(g, x, y, '#ffffff');
    P(g, x - 1, y, col); P(g, x + 1, y, col); P(g, x, y - 1, col); P(g, x, y + 1, col);
    if (big) {
      P(g, x - 2, y, col); P(g, x + 2, y, col); P(g, x, y - 2, col); P(g, x, y + 2, col);
      P(g, x - 2, y, col); P(g, x + 2, y, col);
    }
  }

  function drawDashArc(g, cx, cy, rad, dir, span, col, alpha, skipCenter, thick, coreCol) {
    const steps = Math.max(10, Math.round(rad * span * 1.7));
    g.globalAlpha = alpha;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const off = (t - 0.5) * 2 * span;
      if (skipCenter && Math.abs(off) < 0.26) continue;
      const taper = 1 - Math.abs(off) / (span || 1);
      if (taper < 0.16) continue;
      const a = dir + off;
      const x = Math.round(cx + Math.cos(a) * rad);
      const y = Math.round(cy + Math.sin(a) * rad);
      P(g, x, y, col);
      if (thick) { P(g, x, y + 1, col); P(g, x + 1, y, col); }
      if (i % 4 === 0) P(g, x, y - 1, coreCol || '#ffffff');
      if (thick && i % 3 === 0) P(g, x - 1, y, coreCol || '#ffffff');
    }
    g.globalAlpha = 1;
  }

  // The dash trail is intentionally readable in a still frame: each level adds
  // longer speed lines, more afterimages, a ground sigil, orbiting sparks and a
  // front charge aura. Level 1 stays close to the original simple afterimage.
  function drawDashEffect(g, p, sx, sy, flip, time, view) {
    const lv = clamp(p.level || 1, 1, 5);
    const style = DASH_TRAIL[lv].slice();
    const dx = p.dashDirX || Math.cos(p.face || 0);
    const dy = p.dashDirY || Math.sin(p.face || 0);
    const px = -dy, py = dx; // perpendicular
    const cx = Math.round(sx), cy = Math.round(sy);
    const vw = view === 'front' || view === 'side' ? view : 'back';
    const lset = knightSpriteSet(p.color, lv, vw);
    const sprite = lset.n;
    const flash = lset.f;
    const dashTints = (SPR.dashGhost[vw] && SPR.dashGhost[vw][lv]) || SPR.dashGhost.back[lv] || SPR.dashGhost.back[1];

    // 1) ground sigil: Lv3 one ring, Lv4 double ring, Lv5 rotating rune sun
    if (lv >= 3) {
      const rx = 11 + lv * 2.2, ry = 4.6 + lv * 0.85;
      const steps = 28 + lv * 4;
      const spin = time * (lv >= 5 ? 2.6 : 1.4);
      g.globalAlpha = 0.62 + 0.06 * lv;
      for (let i = 0; i < steps; i++) {
        if (i % 5 === 0) continue;
        const a = (i / steps) * TAU + spin;
        const x = Math.round(cx + Math.cos(a) * rx), y = Math.round(cy + 4 + Math.sin(a) * ry);
        P(g, x, y, style[i % style.length]);
        if (lv >= 4 && i % 6 === 0) P(g, x, y + 1, style[(i + 2) % style.length]);
      }
      if (lv >= 4) {
        const rx2 = rx * 0.62, ry2 = ry * 0.62;
        for (let i = 0; i < 24; i++) {
          if (i % 3 === 0) continue;
          const a = (i / 24) * TAU - spin * 1.3;
          P(g, Math.round(cx + Math.cos(a) * rx2), Math.round(cy + 4 + Math.sin(a) * ry2), style[(i + lv) % style.length]);
        }
      }
      if (lv >= 5) {
        for (let k = 0; k < 8; k++) {
          const a = k * TAU / 8 + spin * 0.7;
          const x = Math.round(cx + Math.cos(a) * rx * 1.14), y = Math.round(cy + 4 + Math.sin(a) * ry * 1.14);
          P(g, x, y, k % 2 ? '#ffe27a' : '#ffffff');
          P(g, x + 1, y, style[(k + 3) % style.length]);
        }
      }
      g.globalAlpha = 1;
    }

    const nLines = 1 + lv;                 // 2..6
    const lenBase = 13 + lv * 5 + (lv === 5 ? 4 : 0);
    const lineGap = 2 + lv * 0.45;

    // 2) afterimages first: bright tinted silhouettes read as an energy trail;
    // the nearest ghost keeps the real sprite so it stays anchored to the knight.
    const ghostN = 3;                      // 3 clearly fading afterimages (2–3体分)
    const spacing = 6.2 + lv * 0.65;
    for (let k = ghostN; k >= 1; k--) {
      const gx = cx - dx * k * spacing;
      const gy = cy - dy * k * spacing - 1;
      const fade = 1 - (k - 1) / (ghostN + 0.5);
      // cycling tinted silhouettes: cyan → violet → magenta → crimson/purple
      let spr = dashTints[(k - 1 + lv) % dashTints.length];
      if (lv >= 3 && k === 1) spr = sprite;
      else if (lv >= 5 && k === ghostN) spr = flash;
      const alpha = (spr === sprite) ? 0.3 : Math.min(0.8, (0.3 + 0.065 * lv) * fade + 0.08);
      if (lv >= 4 && k % 2 === 0) {
        g.globalAlpha = Math.min(0.75, alpha * 1.35);
        for (const side of [-1, 1]) {
          const ox = px * side, oy = py * side;
          pixelLine(g,
            Math.round(gx + ox * (8 + lv)), Math.round(gy + oy * (8 + lv) + 2),
            Math.round(gx - dx * (7 + lv) + ox * (12 + lv * 1.4)), Math.round(gy - dy * (7 + lv) + oy * (12 + lv * 1.4) + 2),
            style[(k + (side > 0 ? 1 : 3)) % style.length], 2, null);
        }
        g.globalAlpha = 1;
      }
      drawKnightSpriteAt(g, spr, gx, gy, flip, alpha);
      P(g, Math.round(gx + px * (k % 2 ? 2 : -2)), Math.round(gy + 6), style[k % style.length]);
      if (lv >= 4) P(g, Math.round(gx - px * (k % 2 ? 2 : -2)), Math.round(gy - 5), '#ffffff');
    }

    // 3) speed lines streaming over the afterimages
    g.globalAlpha = 1;
    for (let i = 0; i < nLines; i++) {
      const center = (nLines - 1) / 2;
      const o = i - center;
      const lat = o * lineGap;
      const taper = 1 - (Math.abs(o) / (center || 1)) * 0.45;
      const len = lenBase * taper * (0.86 + 0.14 * Math.sin(time * 24 + i * 1.9));
      const start = 7 + (i % 2) * 4;
      const col = style[(i + lv) % style.length];
      g.globalAlpha = 0.58 + lv * 0.065 - (i % 2) * 0.09;
      const steps = Math.max(4, Math.round(len / 2));
      for (let k = 0; k <= steps; k++) {
        if ((k + i * 2 + Math.floor(time * 28)) % 5 === 0) continue;
        const d = start + (k / steps) * len;
        const wob = Math.sin(k * 0.8 + i * 1.7 + time * 12) * (lv >= 4 ? 1.1 : 0.5);
        const x = Math.round(cx - dx * d + px * (lat + wob));
        const y = Math.round(cy - 3 - dy * d + py * (lat + wob));
        const sz = lv >= 3 && k % 3 === 0 ? 2 : 1;
        R(g, x, y, sz, sz, col);
      }
    }
    g.globalAlpha = 1;

    // 3.5) white-hot core streaks (1 at Lv1, up to 3 at Lv4+)
    const coreN = lv >= 4 ? 3 : (lv >= 2 ? 2 : 1);
    for (let i = 0; i < coreN; i++) {
      const o = i - (coreN - 1) / 2;
      const lat = o * (2.4 + lv * 0.5);
      const len = (lenBase + 4) * (0.88 - i * 0.1);
      const start = 5 + (i % 2) * 3;
      g.globalAlpha = 0.76 + 0.035 * lv;
      const steps = Math.max(5, Math.round(len / 1.6));
      for (let k = 0; k <= steps; k++) {
        if ((k + i * 3 + Math.floor(time * 34)) % 6 === 0) continue;
        const d = start + (k / steps) * len;
        const x = Math.round(cx - dx * d + px * lat);
        const y = Math.round(cy - 4 - dy * d + py * lat);
        const sz = (lv >= 4 && i === 1) ? 2 : 1;
        R(g, x, y, sz, sz, i === Math.floor(coreN / 2) ? '#ffffff' : style[(i + 1) % style.length]);
      }
    }
    g.globalAlpha = 1;

    // 4) drifting trail sparks / 4-point stars (Lv2+)
    const nSparks = lv === 1 ? 0 : (lv - 1) * 3; // 3,6,9,12
    for (let i = 0; i < nSparks; i++) {
      const orbit = (time * (64 + lv * 13) + i * 37 + Math.floor(dashHash(i + lv * 9) * 80)) % (lenBase + 26);
      const lat = Math.sin(i * 2.3 + time * 9 + lv * 1.7) * (6 + lv * 1.4);
      const d = 9 + orbit;
      const x = cx - dx * d + px * lat;
      const y = cy - 5 - dy * d + py * lat + 3 + Math.cos(i * 1.7 + time * 8) * 2;
      const col = style[(i + lv) % style.length];
      if (lv >= 3 && i % 3 === 0) drawStar4(g, x, y, col, lv >= 5);
      else P(g, Math.round(x), Math.round(y), col);
      if (lv >= 4) P(g, Math.round(x) + 1, Math.round(y), style[(i + 2) % style.length]);
    }

    // 5) front charge aura (Lv4 crescent, Lv5 double prismatic arc + orbiting stars)
    if (lv >= 4) {
      const dir = Math.atan2(dy, dx);
      const fx0 = cx + dx * 10, fy0 = cy - 5 + dy * 10;
      const rad = 11 + lv * 1.7;
      drawDashArc(g, fx0, fy0, rad, dir, 0.95, style[2], 0.72, true, lv >= 5, '#ffffff');
      if (lv >= 5) {
        drawDashArc(g, fx0, fy0, rad + 3.6, dir, 1.18, '#ffe27a', 0.8, false, true, '#ffffff');
        for (let i = 0; i < 3; i++) {
          const a = time * 11 + i * TAU / 3;
          const sx0 = cx + dx * (5 + Math.cos(a) * 7) + px * Math.sin(a) * (12 + i * 2);
          const sy0 = cy - 6 + dy * (5 + Math.cos(a) * 7) + py * Math.sin(a) * (12 + i * 2);
          drawStar4(g, sx0, sy0, style[i % style.length], true);
        }
      } else {
        drawStar4(g, fx0 + dx * 6, fy0 + dy * 6, '#ffe27a', false);
      }
    }
  }

  // ---------------------------------------------------------------- Smash-style launch / fall
  // Flight (screen-space) completes a little before FALL_TIME so the BASHOO
  // burst gets a moment to pop before the magic-circle respawn begins.
  const FALL_FLIGHT = 0.74;

  // Shared with app.js so the 'bash' FX rings/particles land at the same exit.
  function fallPath(V, dx, dy) {
    const R = 100;
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    const sx = V.cx + dx * R * V.sc;
    const sy = V.cy + dy * R * V.sc;
    let ex, ey;
    if (dy > 0.2) {
      // lower rim → blast out through the bottom
      ex = clamp(sx + dx * 26, 14, V.Bw - 14);
      ey = V.Bh + 14;
    } else if (dy < -0.2) {
      // upper rim → blast out through the top
      ex = clamp(sx + dx * 28, 14, V.Bw - 14);
      ey = -14;
    } else {
      // side rim: swoop up along the edge and pop out of the top corner
      ex = clamp(sx - dx * 22, 18, V.Bw - 18);
      ey = -14;
    }
    let vx = ex - sx, vy = ey - sy;
    const dist = Math.hypot(vx, vy);
    if (dist < 70) {
      const k = 70 / Math.max(1, dist);
      ex = sx + vx * k; ey = sy + vy * k;
      vx = ex - sx; vy = ey - sy;
    }
    return { sx, sy, ex, ey, vx, vy, dx, dy };
  }

  function fallPointAt(path, t) {
    const e = Math.pow(clamp(t, 0, 1), 1.08);
    const arc = Math.sin(Math.PI * e);
    return {
      x: lerp(path.sx, path.ex, e) - path.dx * arc * 10,
      y: lerp(path.sy, path.ey, e) - path.dy * arc * 6,
    };
  }

  // Screen-safe centre for the exit starburst + BASHOO text (keeps clear of
  // the DOM HUD up top and the touch buttons at the bottom).
  function fallBurstPoint(V, path) {
    const topY = Math.max(48, Math.round(V.Bh * 0.145));
    const bottomY = Math.max(topY + 40, Math.min(Math.round(V.Bh * 0.8), V.Bh - 96));
    let y;
    if (path.ey < 0) y = topY;
    else if (path.ey > V.Bh) y = bottomY;
    else y = clamp(path.ey, topY, bottomY);
    return { x: clamp(path.ex, 18, V.Bw - 18), y: y };
  }

  function drawScaledKnight(g, sprite, x, y, scale, flip, alpha, rot) {
    const w = sprite.width, h = sprite.height;
    g.save();
    g.globalAlpha = alpha == null ? 1 : alpha;
    g.imageSmoothingEnabled = false;
    g.translate(Math.round(x), Math.round(y));
    if (rot) g.rotate(rot);
    if (scale !== 1) g.scale(scale, scale);
    if (flip) g.scale(-1, 1);
    g.drawImage(sprite, -w / 2, -(h - 6));
    g.restore();
    g.globalAlpha = 1;
  }

  function drawFallBurst(g, V, path, t, time, pal, lv) {
    const bp = fallBurstPoint(V, path);
    const ex = bp.x;
    const ey = bp.y;
    const age = clamp(t / 0.26, 0, 1);
    const pop = 1 - Math.pow(1 - age, 2.2);
    const fade = 1 - age;
    // comic starburst rays fanning out from the exit point
    const baseA = Math.atan2(path.vy, path.vx);
    g.globalAlpha = Math.max(0, fade * 0.92);
    const rays = 11;
    for (let i = 0; i < rays; i++) {
      const a = baseA + (i - (rays - 1) / 2) * 0.27;
      const inner = 4 + pop * 6;
      const outer = inner + (i % 2 ? 12 : 22) * (0.45 + pop * 0.65) * (1.05 + lv * 0.04);
      const col = i % 3 === 0 ? '#ffffff' : (i % 3 === 1 ? '#ffe27a' : pal.q);
      pixelLine(g, ex + Math.cos(a) * inner, ey + Math.sin(a) * inner, ex + Math.cos(a) * outer, ey + Math.sin(a) * outer, col, i % 2 ? 1 : 2, null);
    }
    g.globalAlpha = Math.max(0, fade);
    drawStar4(g, ex, ey, '#ffe27a', pop > 0.25);
    if (pop < 0.85) drawStar4(g, ex, ey, '#ffffff', true);
    // radial impact lines bursting out at the first frames
    if (age < 0.55) {
      g.globalAlpha = (1 - age / 0.55) * 0.9;
      for (let i = 0; i < 8; i++) {
        const a = baseA + (i % 2 ? 1 : -1) * (0.35 + i * 0.14);
        const r1 = 8 + pop * 10, r2 = r1 + 10 + pop * 16;
        pixelLine(g, ex + Math.cos(a) * r1, ey + Math.sin(a) * r1, ex + Math.cos(a) * r2, ey + Math.sin(a) * r2, i % 2 ? pal.q : '#ffffff', 1, null);
      }
    }
    g.globalAlpha = 1;
    // dark plate splash behind the pop-in "BASHOO!" so it reads over any sky
    const txt = SPR.bashText;
    if (txt) {
      const ts = Math.min(1, age / 0.2);
      const overshoot = 0.75 + 0.55 * ts + 0.22 * Math.sin(ts * Math.PI);
      const isBottom = path.ey > V.Bh;
      const tx = clamp(ex - txt.width / 2, 4, Math.max(4, V.Bw - txt.width - 4));
      const ty = clamp(ey + (isBottom ? -txt.height - 22 : 20), 4, Math.max(4, V.Bh - txt.height - 4));
      const jitter = Math.round(Math.sin((time || 0) * 42) * 1.1 * fade);
      g.save();
      g.imageSmoothingEnabled = false;
      g.globalAlpha = Math.min(1, ts * 1.6) * Math.max(0, 1 - Math.max(0, age - 0.62) * 2.6);
      g.translate(tx + txt.width / 2 + jitter, ty + txt.height / 2);
      g.scale(overshoot, overshoot);
      // offset dark shadow for contrast
      g.globalAlpha *= 0.75;
      g.drawImage(txt, -txt.width / 2 + 2, -txt.height / 2 + 2);
      g.globalAlpha = Math.min(1, ts * 1.6) * Math.max(0, 1 - Math.max(0, age - 0.62) * 2.6);
      g.drawImage(txt, -txt.width / 2, -txt.height / 2);
      g.restore();
      g.globalAlpha = 1;
    }
  }

  function drawFallKnight(g, V, p, time, lv, pal) {
    let dx = p.fallDirX || 0, dy = p.fallDirY || 0;
    if (!dx && !dy) {
      const m = Math.hypot(p.x, p.y) || 1;
      dx = p.x / m; dy = p.y / m;
    }
    const path = fallPath(V, dx, dy);
    const st = Math.max(0, p.stT || 0);
    const pr = clamp(st / FALL_FLIGHT, 0, 1);
    const idx = (p.spawnSlot || 0) + 1;
    const flyAng = Math.atan2(path.vy, path.vx);
    const view = knightViewFor(flyAng);
    const flip = view === 'side' && Math.cos(flyAng) < -0.12;
    const set = knightSpriteSet(p.color, lv, view);
    const scaleAt = (t) => 1 - 0.82 * Math.pow(clamp(t, 0, 1), 0.9);

    // launch puff ring + speed rays at the rim
    if (pr < 0.34) {
      const q = pr / 0.34;
      const rad = 5 + 16 * q;
      g.globalAlpha = (1 - q) * 0.85;
      for (let i = 0; i < 20; i++) {
        if (i % 3 === 0) continue;
        const a = (i / 20) * TAU + idx * 0.7;
        P(g, Math.round(path.sx + Math.cos(a) * rad), Math.round(path.sy + Math.sin(a) * rad), i % 2 ? '#ffffff' : pal.q);
      }
      g.globalAlpha = 1;
    }
    if (pr < 0.5) {
      const q = pr / 0.5;
      const ang0 = Math.atan2(path.vy, path.vx);
      g.globalAlpha = (1 - q) * 0.75;
      for (let i = -3; i <= 3; i++) {
        const a = ang0 + i * 0.24;
        const r1 = 4 + q * 8, r2 = r1 + 8 + q * 10;
        if (i === 0) continue;
        pixelLine(g, path.sx + Math.cos(a) * r1, path.sy + Math.sin(a) * r1, path.sx + Math.cos(a) * r2, path.sy + Math.sin(a) * r2, i % 2 ? pal.q : '#ffffff', 1, null);
      }
      g.globalAlpha = 1;
    }

    if (pr < 1) {
      const cur = fallPointAt(path, pr);
      const sc = scaleAt(pr);
      // comet afterimages shrinking along the path
      const ghostN = 7;
      for (let k = ghostN; k >= 1; k--) {
        const et = pr - k * 0.048;
        if (et <= 0.01) continue;
        const pp = fallPointAt(path, et);
        const s2 = scaleAt(et) * 0.9;
        const fallK = 1 - (k - 1) / (ghostN + 1);
        drawScaledKnight(g, set.t, pp.x, pp.y, s2, flip, Math.min(0.55, 0.14 + fallK * 0.34), 0);
        if (k % 2 === 0) drawScaledKnight(g, set.f, pp.x, pp.y, s2 * 0.72, flip, Math.min(0.4, 0.08 + fallK * 0.24), 0);
      }
      // long speed streaks trailing back from the flying body
      const prev = fallPointAt(path, Math.max(0, pr - 0.04));
      let tx = cur.x - prev.x, ty = cur.y - prev.y;
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const nx = -ty, ny = tx;
      const lines = 6 + lv;
      for (let i = 0; i < lines; i++) {
        const side = (i - (lines - 1) / 2) * (2.2 + sc * 1.5);
        const backA = 10 + (i % 3) * 8;
        const backB = backA + 14 + sc * 22 + ((i * 7 + Math.floor(time * 60)) % 10);
        const x1 = cur.x - tx * backA + nx * side;
        const y1 = cur.y - ty * backA + ny * side;
        const x2 = cur.x - tx * backB + nx * side * 1.35;
        const y2 = cur.y - ty * backB + ny * side * 1.35;
        g.globalAlpha = (0.26 + 0.09 * (i % 3)) * (1 - pr * 0.3);
        pixelLine(g, x1, y1, x2, y2, i % 3 === 0 ? '#ffffff' : (i % 3 === 1 ? pal.q : pal.p), 1, null);
      }
      g.globalAlpha = 1;
      // white-hot comet core hugging the curved flight path
      let prevPt = cur;
      for (let k = 1; k <= 7; k++) {
        const et = pr - k * 0.032;
        if (et <= 0) break;
        const pp = fallPointAt(path, et);
        const wCore = Math.max(1, Math.round(3 * scaleAt(et)));
        const ak = 1 - (k - 1) / 8;
        g.globalAlpha = 0.62 * ak;
        pixelLine(g, prevPt.x, prevPt.y, pp.x, pp.y, pal.q, wCore + 1, null);
        g.globalAlpha = 0.92 * ak;
        pixelLine(g, prevPt.x, prevPt.y, pp.x, pp.y, '#ffffff', Math.max(1, wCore - 1), null);
        prevPt = pp;
      }
      g.globalAlpha = 1;
      // drifting launch stars peeled off the trail
      for (let k = 0; k < 5; k++) {
        const et = pr - 0.07 - k * 0.085;
        if (et <= 0.02) continue;
        const pp = fallPointAt(path, et);
        const side = (k % 2 ? 1 : -1) * (4 + k * 1.7 + Math.sin(time * 9 + k) * 1.6);
        const sp2 = scaleAt(et);
        g.globalAlpha = clamp(0.55 + 0.4 * Math.sin(time * 11 + k * 1.9), 0.15, 0.95);
        drawStar4(g, pp.x + side, pp.y - 2 + (k % 3) * 2, k % 2 ? '#ffffff' : '#ffe27a', k === 0);
      }
      g.globalAlpha = 1;
      // flying hero: flashes white at launch, shrinks and wobbles like a launch
      const rot = Math.sin(pr * 11 + idx * 1.3) * (0.36 * (0.4 + pr));
      const flash = pr < 0.08 || (pr < 0.14 && (Math.floor(time * 30) & 1));
      drawScaledKnight(g, flash ? set.f : set.n, cur.x, cur.y, sc, flip, 1, rot);
      // tiny rim glint at launch
      if (pr < 0.2) {
        g.globalAlpha = 1 - pr / 0.2;
        drawStar4(g, cur.x, cur.y - 6 * sc, '#ffffff', true);
        g.globalAlpha = 1;
      }
    }
    if (st >= FALL_FLIGHT - 0.03) {
      drawFallBurst(g, V, path, st - (FALL_FLIGHT - 0.03), time, pal, lv);
    }
  }

  // Soft cyan glow ring + pulsing dots under the local hero so they stand out
  // in a crowded brawl without hiding the sprite.
  function drawLocalRing(g, cx, cy, rx, ry, time) {
    cx = Math.round(cx); cy = Math.round(cy);
    const breathe = 0.5 + 0.5 * Math.sin(time * 5.2);
    // faint inner glow pool (very low alpha)
    g.save();
    g.globalAlpha = 0.16 + 0.06 * breathe;
    g.fillStyle = '#6fe9ff';
    g.beginPath();
    g.ellipse(cx, cy, rx * 1.04, ry * 1.08, 0, 0, TAU);
    g.fill();
    g.globalAlpha = 0.36 + 0.14 * breathe;
    g.strokeStyle = '#8ff3ff';
    g.lineWidth = 1;
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    g.stroke();
    g.restore();
    // pixel orbit dots (cyan/white)
    const steps = Math.max(18, Math.round(rx * 2.4));
    const rot = time * 1.5;
    for (let i = 0; i < steps; i++) {
      if (i % 5 === 0) continue;
      const a = (i / steps) * TAU + rot;
      const x = cx + Math.round(Math.cos(a) * rx), y = cy + Math.round(Math.sin(a) * (ry + 0.6));
      g.globalAlpha = 0.55 + 0.35 * breathe;
      P(g, x, y, i % 3 === 0 ? '#ffffff' : '#8ff3ff');
      if (i % 8 === 0) P(g, x, y + 1, '#2fc0ff');
    }
    g.globalAlpha = 1;
  }

  // Thick animated pixel outline hugging only the locally controlled knight.
  function drawLocalOutline(g, view, lv, x, y, flip, time, alpha, state, scale) {
    const l = clamp(lv || 1, 1, 5);
    const set = SPR.localOutline[view] && SPR.localOutline[view][l - 1];
    if (!set) return;
    const PAD = 3;
    const w = BODY_W[l - 1], h = BODY_H[l - 1];
    const sc = scale && scale !== 1 ? scale : 1;
    const dx = Math.round(x - w / 2) - PAD, dy = Math.round(y - (h - 6)) - PAD;
    const blit = (cv, a) => {
      g.globalAlpha = a * (alpha == null ? 1 : alpha);
      if (sc !== 1) {
        const ax = Math.round(x), ay = Math.round(y);
        const ox = ax - (w / 2 + PAD) * sc, oy = ay - ((h - 6) + PAD) * sc;
        const dw = Math.max(1, cv.width * sc), dh = Math.max(1, cv.height * sc);
        g.imageSmoothingEnabled = false;
        if (flip) {
          g.save();
          g.translate(ox + dw, oy);
          g.scale(-1, 1);
          g.drawImage(cv, 0, 0, dw, dh);
          g.restore();
        } else {
          g.drawImage(cv, ox, oy, dw, dh);
        }
      } else if (flip) {
        g.save();
        g.translate(dx + cv.width, dy);
        g.scale(-1, 1);
        g.drawImage(cv, 0, 0);
        g.restore();
      } else {
        g.drawImage(cv, dx, dy);
      }
      g.globalAlpha = 1;
    };
    if (state === 'hang') {
      const flash = 0.5 + 0.5 * Math.sin(time * 18);
      blit(set.alert, 0.96);
      blit(set.light, 0.18 + 0.6 * flash);
    } else if (state === 'climb') {
      blit(set.cool, 0.96);
      blit(set.light, 0.45 + 0.35 * Math.sin(time * 10));
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(time * 8.5);
      blit(set.gold, 0.97);
      blit(set.light, 0.22 + 0.68 * pulse);
    }
  }

  // Filled by drawPlayer for the local hero and rendered above every entity.
  let localCursor = null;

  // Bold bouncing downward cursor above the local hero's head.
  function drawLocalCursor(g, cur, time) {
    const x = Math.round(cur.x);
    const bob = Math.round(Math.sin(time * 7.4) * 1.6);
    const topRow = Math.round(cur.top) - 14 + bob;
    const rows = [5, 5, 4, 4, 3, 2, 1, 0];
    const dark = '#071023';
    // soft pulsing halo behind the arrow
    const pulse = 0.5 + 0.5 * Math.sin(time * 7.4);
    const gy = topRow + 4;
    g.globalAlpha = 0.24 + 0.3 * pulse;
    P(g, x, gy - 8, '#ffe27a'); P(g, x - 9, gy, '#ffd35c'); P(g, x + 9, gy, '#ffd35c');
    P(g, x - 7, gy - 5, '#ffb52e'); P(g, x + 7, gy - 5, '#ffb52e');
    P(g, x - 7, gy + 5, '#ffb52e'); P(g, x + 7, gy + 5, '#ffb52e');
    g.globalAlpha = 1;
    // chunky dark outline
    R(g, x - rows[0] - 1, topRow - 1, rows[0] * 2 + 3, 1, dark);
    for (let i = 0; i < rows.length; i++) {
      const hw = rows[i];
      R(g, x - hw - 1, topRow + i, hw * 2 + 3, 1, dark);
    }
    R(g, x - 1, topRow + rows.length, 3, 1, dark);
    // gold body with highlights & shade
    const shine = Math.floor(time * 9) & 1;
    for (let i = 0; i < rows.length; i++) {
      const hw = rows[i];
      const y = topRow + i;
      for (let dx = -hw; dx <= hw; dx++) {
        let col = '#ffd35c';
        if (dx <= -hw + 1 && i < 5) col = '#fff3b0';
        else if (dx >= hw - 1 && i > 0) col = '#e09a22';
        if (i === 0 && Math.abs(dx) <= 1) col = '#fff9db';
        if (i === 1 && dx === 0 && shine) col = '#ffffff';
        if (i === 2 && dx === -2 && !shine) col = '#ffffff';
        P(g, x + dx, y, col);
      }
    }
    // white inner chevron glint
    P(g, x - 1, topRow + 2, '#fffbe6'); P(g, x + 1, topRow + 2, '#fffbe6');
    // orbiting sparkles either side
    const tw = Math.sin(time * 6.3);
    if (tw > -0.25) drawStar4(g, x - 10 - (tw > 0.55 ? 1 : 0), topRow + 3, '#ffe27a', false);
    if (tw < 0.25) drawStar4(g, x + 10 + (tw < -0.55 ? 1 : 0), topRow + 4, '#ffffff', false);
    // tiny tip glint
    if (Math.floor(time * 10) & 1) {
      P(g, x, topRow - 2, '#ffffff'); P(g, x - 1, topRow - 2, '#ffe27a'); P(g, x + 1, topRow - 2, '#ffe27a');
    }
  }

  // Hanging at the ledge / climbing back in. The knight dangles outside the
  // rim, clings with both arms, and has a shrinking HOLD bar (plus a warning
  // mark) so everyone can read that a follow-up hit is possible.
  function drawLedgeKnight(g, V, p, time, localId, lv, sprite, flash, pal) {
    const sx = V.cx + p.x * V.sc, sy = V.cy + p.y * V.sc;
    let nx = Math.cos(p.face || 0), ny = Math.sin(p.face || 0);
    if (typeof p.hangX === 'number' && typeof p.hangY === 'number' && (p.hangX !== 0 || p.hangY !== 0)) { nx = p.hangX; ny = p.hangY; }
    const px = -ny, py = nx;
    const isLocal = p.id === localId;
    const isClimb = p.state === 'climb';
    const pr = isClimb ? clamp((p.stT || 0) / 0.32, 0, 1) : 0;
    const baseX = sx, baseY = sy;

    if (!isClimb) {
      // broken ledge / corner chunk at the rim
      const gx0 = Math.round(baseX), gy0 = Math.round(baseY);
      for (let i = -5; i <= 5; i++) {
        P(g, gx0 + i, gy0 + 1, '#141d30');
        P(g, gx0 + i, gy0 + 2, i % 3 === 0 ? '#9a8d73' : '#5c5866');
        if (i % 2 === 0) P(g, gx0 + i, gy0 + 3, '#34364e');
      }
      const c1x = Math.round(baseX + nx * 5), c1y = Math.round(baseY + ny * 5);
      R(g, c1x - 2, c1y - 1, 5, 3, '#141d30'); R(g, c1x - 1, c1y, 3, 1, '#c9b483'); P(g, c1x, c1y + 1, '#6f6657');
      const c2x = Math.round(baseX + nx * 8 + px * 4), c2y = Math.round(baseY + ny * 8 + py * 4);
      R(g, c2x - 1, c2y, 3, 2, '#141d30'); P(g, c2x, c2y, '#a3906a');
    }

    const sway = Math.round(Math.sin(time * 15 + (p.spawnSlot || 0)) * 1.8);
    const shake = Math.round(Math.sin(time * 22 + 1.3) * 0.6);
    let bx, by;
    if (!isClimb) {
      const bob = Math.round(Math.sin(time * 13 + 0.5) * 1.5) + 2;
      bx = Math.round(baseX + nx * 6 + px * sway + shake);
      by = Math.round(baseY + ny * 5 + py * sway + bob);
      // keep the dangling body fully visible near left/right screen edges
      const minBx = Math.ceil(sprite.width / 2) + 4, maxBx = V.Bw - Math.ceil(sprite.width / 2) - 4;
      if (bx < minBx) bx = minBx; else if (bx > maxBx) bx = maxBx;
      // cape fluttering outward
      const fx = Math.round(bx + nx * 7 + px * (sway + 2)), fy = Math.round(by - 4 + ny * 4);
      R(g, fx - 2, fy, 4, 7, pal.p); R(g, fx - 1, fy + 1, 2, 5, pal.q); P(g, fx - 3, fy + 2, pal.o); P(g, fx + 2, fy + 3, pal.r);
      // dangling legs and boots below the body
      R(g, bx - 4, by + 8, 3, 4, '#3b261c'); R(g, bx + 2, by + 8, 3, 4, '#3b261c');
      P(g, bx - 4, by + 12, '#1a1420'); P(g, bx + 2, by + 12, '#1a1420');
      if (isLocal) drawLocalRing(g, bx, by + 7, 13 + lv * 1.5, 4.5 + lv * 0.35, time);
    } else {
      const hop = -Math.round(Math.sin(pr * Math.PI) * 3);
      bx = Math.round(baseX); by = Math.round(baseY - 4 + hop);
      const minBx2 = Math.ceil(sprite.width / 2) + 4, maxBx2 = V.Bw - Math.ceil(sprite.width / 2) - 4;
      if (bx < minBx2) bx = minBx2; else if (bx > maxBx2) bx = maxBx2;
      R(g, Math.round(baseX - 8), Math.round(baseY + 5), 16, 2, 'rgba(8,16,34,' + (0.18 + 0.24 * pr).toFixed(2) + ')');
      if (isLocal) drawLocalRing(g, baseX, baseY + 5, 12 + lv * 1.4, 4.2 + lv * 0.3, time);
    }

    if (!isClimb) {
      // gripping arms reaching back to the ledge
      const handX = Math.round(baseX + nx * 1), handY = Math.round(baseY + ny * 1 - 1);
      const shX = Math.round(bx - nx * 4), shY = Math.round(by - 8 + ny * 2);
      pixelLine(g, shX, shY, handX, handY, '#0b1226', 4, null);
      pixelLine(g, shX, shY, handX, handY, pal.h || '#c0cee1', 2, null);
      P(g, handX, handY, '#f2c69b'); P(g, handX + 1, handY, '#f2c69b');
      // sparks where the hands grip the corner
      const gripPulse = Math.floor(time * 12) % 4;
      P(g, Math.round(baseX + nx * 3 + px * 3), Math.round(baseY + ny * 3 + py * 3), '#ffffff');
      P(g, Math.round(baseX + nx * 4 - px * 2), Math.round(baseY + ny * 4 - py * 2), gripPulse < 2 ? '#ffe27a' : '#8ff3ff');
      // pebbles falling into the sky
      for (let k = 0; k < 3; k++) {
        const ft = ((time * 1.4 + k * 0.37) % 1);
        const pebX = Math.round(baseX + nx * (9 + k * 3) + px * (k * 3 - 3));
        const pebY = Math.round(baseY + ny * 8 + 5 + ft * 24);
        P(g, pebX, pebY, k % 2 ? '#7a6d62' : '#34364e');
      }
    }

    if (isLocal) drawLocalOutline(g, 'back', lv, bx, by, nx < -0.15, time, 1, p.state);
    drawKnightWithFlash(g, sprite, flash, bx, by, nx < -0.15, p.hitT > 0.05);

    if (!isClimb) {
      const topY = Math.round(by - (sprite.height - 6));
      // HOLD timer bar above the head
      const bw = 26, bx0 = Math.round(bx - bw / 2), by0 = topY - 10;
      const rem = clamp(1 - ((p.stT || 0) / 1.35), 0, 1);
      R(g, bx0 - 2, by0 - 2, bw + 4, 7, '#071023');
      R(g, bx0, by0, bw, 3, '#241a36');
      const fw = Math.max(0, Math.round((bw - 2) * rem));
      if (fw > 0) {
        const col = rem > 0.5 ? '#8ff3ff' : (rem > 0.22 ? '#ffe27a' : '#ff6b63');
        R(g, bx0 + 1, by0 + 1, fw, 1, col);
        if (rem <= 0.22 && Math.floor(time * 14) % 2 === 0) R(g, bx0 + 1, by0 + 1, fw, 1, '#ffffff');
      }
      // warning mark
      const ex = Math.round(baseX - px * 17 + nx * -1), ey = Math.round(baseY - 24 - ny * 2 + Math.sin(time * 16));
      R(g, ex - 1, ey, 3, 6, '#071023'); R(g, ex, ey + 1, 1, 4, '#ffe27a'); P(g, ex, ey + 6, '#ffe27a');
      // bright icon over the bar for everyone (bigger for the local player)
      drawStar4(g, bx0 - 6, by0 + 1, '#ffe27a', false);
    } else {
      // returning knight: little hop sparks and local arrow
      const sparkN = Math.round(4 + pr * 4);
      for (let k = 0; k < sparkN; k++) {
        const a = k * 1.9 + time * 3;
        P(g, Math.round(baseX + Math.cos(a) * (8 + k)), Math.round(baseY + 3 + Math.sin(a) * 4), k % 2 ? '#ffe27a' : '#8ff3ff');
      }
    }
  }

  // Visualizes BREAK thresholds on every knight:
  // 50% yellow embers → 100% orange → 150% red sparks → 200%+ red lightning arcs.
  // Drawn behind the body so the sprite stays readable.
  function drawBreakAura(g, p, sx, sy, time, lv, sprite) {
    const br = p.breakPct || 0;
    const cx = Math.round(sx), cy = Math.round(sy);
    const w = sprite.width, h = sprite.height;
    if (br >= 50) {
      const col = br >= 150 ? '#ff6b63' : (br >= 100 ? '#ff9b4a' : '#ffe27a');
      const col2 = br >= 150 ? '#ffd35c' : (br >= 100 ? '#ffe27a' : '#fff3b0');
      const pulse = 0.5 + 0.5 * Math.sin(time * 9 + (p.spawnSlot || 0));
      // color-coded break ring under the feet (yellow 50 → orange 100 → red 150+)
      const ringSteps = 20;
      const rotB = time * (1.2 + (br >= 150 ? 1.2 : 0));
      g.globalAlpha = 0.42 + 0.32 * pulse;
      for (let i = 0; i < ringSteps; i++) {
        if (br >= 150 && i % 4 === 0) continue;
        const a = (i / ringSteps) * TAU + rotB;
        const rx0 = w * 0.62, ry0 = 4.4 + (br >= 150 ? 0.6 : 0);
        P(g, Math.round(cx + Math.cos(a) * rx0), Math.round(cy + 4 + Math.sin(a) * ry0), i % 3 === 0 ? col2 : col);
        if (br >= 150 && i % 2 === 0) P(g, Math.round(cx + Math.cos(a) * (rx0 + 1.5)), Math.round(cy + 4 + Math.sin(a) * (ry0 + 0.5)), col);
      }
      g.globalAlpha = 1;
      const n = Math.min(14, Math.floor((br - 50) / 18) + 3);
      for (let i = 0; i < n; i++) {
        const h1 = dashHash(i * 3.17 + (p.spawnSlot || 0) * 2.3 + br * 0.07);
        const h2 = dashHash(i * 5.31 + 1.7 + (p.spawnSlot || 0));
        const ph = (time * (0.9 + h2 * 0.6) + h1) % 1;
        const angle = h1 * TAU + time * 0.8;
        const rx = w * 0.52 + 3 + Math.sin(time * 3 + i) * 2;
        const x = Math.round(cx + Math.cos(angle) * rx);
        const y = Math.round(cy - 4 - h * 0.42 + Math.sin(angle) * h * 0.5 - ph * 12);
        g.globalAlpha = (1 - ph) * 0.72;
        P(g, x, y, i % 2 ? col : col2);
        if (br >= 100 && i % 3 === 0) P(g, x + 1, y, col);
      }
      g.globalAlpha = 1;
      if (br >= 150) {
        g.globalAlpha = 0.45 + 0.35 * pulse;
        for (let i = 0; i < 8; i++) {
          if ((i + Math.floor(time * 12)) % 3 === 0) continue;
          const a = i * TAU / 8 + time * 1.8;
          const x = Math.round(cx + Math.cos(a) * (w * 0.68));
          const y = Math.round(cy - h * 0.34 + Math.sin(a) * (h * 0.58));
          P(g, x, y, col);
          if (i % 2 === 0) P(g, x + 1, y, col2);
        }
        g.globalAlpha = 1;
      }
      if (br >= 200) {
        // jagged red lightning crawling off the silhouette
        const seedT = Math.floor((time * 15 + (p.spawnSlot || 0) * 3) % 1000);
        for (let b = 0; b < 4; b++) {
          const baseA = b * TAU / 4 + dashHash(b * 7.1 + seedT * 0.37) * 1.5 + time * 0.5;
          const ca = Math.cos(baseA), sa = Math.sin(baseA);
          const ox = cx + ca * (w * 0.46), oy = cy - h * 0.36 + sa * (h * 0.44);
          const boltLen = 11 + dashHash(b * 3.3 + seedT) * 11;
          let px0 = ox, py0 = oy;
          g.globalAlpha = 0.74 + 0.24 * pulse;
          for (let seg = 1; seg <= 4; seg++) {
            const t = seg / 4;
            const jag = (dashHash(b * 11.7 + seg * 5.3 + seedT * 0.7) - 0.5) * 9;
            const nx = -sa, ny = ca;
            const px1 = ox + ca * boltLen * t + nx * jag;
            const py1 = oy + sa * boltLen * t + ny * jag;
            pixelLine(g, Math.round(px0), Math.round(py0), Math.round(px1), Math.round(py1), '#ff3d4a', 1, null);
            if (seg < 3) P(g, Math.round(px1), Math.round(py1), '#fff3b0');
            px0 = px1; py0 = py1;
          }
        }
        g.globalAlpha = 0.5 + 0.35 * pulse;
        for (let i = 0; i < 6; i++) {
          const a = i * TAU / 6 - time * 3.4;
          const x = Math.round(cx + Math.cos(a) * (w * 0.58));
          const y = Math.round(cy - h * 0.28 + Math.sin(a) * (h * 0.5));
          P(g, x, y, '#ff4d55');
          if (i % 2 === 0) P(g, x + 1, y, '#ffe27a');
        }
        g.globalAlpha = 1;
      }
    }
    // Just-dodge counter window: a few cyan sparks orbiting the hero.
    if ((p.justCounterT || 0) > 0) {
      const k = clamp(p.justCounterT / 1.2, 0, 1);
      g.globalAlpha = 0.55 + 0.35 * Math.sin(time * 20);
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4 + time * 7;
        P(g, Math.round(cx + Math.cos(a) * (w * 0.58)), Math.round(cy - h * 0.35 + Math.sin(a) * (h * 0.5)), i % 2 ? '#8ff3ff' : '#ffffff');
      }
      g.globalAlpha = 1;
    }
  }

  function drawPlayer(g, V, p, time, localId, mix) {
    const sx = V.cx + p.x * V.sc, sy = V.cy + p.y * V.sc;
    const pal = KNIGHT_COLORS[p.color] || KNIGHT_COLORS[0];
    const lv = clamp(p.level || 1, 1, 5);
    const backSet = knightSpriteSet(p.color, lv, 'back');
    const sprite = backSet.n;
    const flash = backSet.f;
    const idx = (p.spawnSlot || 0) + 1;
    const isLocal = p.id === localId;

    if (p.state === 'eliminated') return;
    if (p.state === 'hang' || p.state === 'climb') {
      drawLedgeKnight(g, V, p, time, localId, lv, sprite, flash, pal);
      return;
    }

    if (p.state === 'fall') {
      drawFallKnight(g, V, p, time, lv, pal);
      return;
    }

    if (p.state === 'circle') {
      const pr = clamp(p.stT / 0.55, 0, 1);
      const rad = 8 + 8 * pr;
      drawMagicCircle(g, Math.round(sx), Math.round(sy), rad, time, pal.q, 0.95);
      drawLightPillar(g, Math.round(sx), Math.round(sy), 30 + 12 * pr, time, 0.8);
      return;
    }

    if (p.state === 'drop') {
      const pr = clamp(p.stT / 0.95, 0, 1);
      const sc = 0.44 + 0.56 * Math.pow(pr, 0.85); // grows small → full size on touchdown
      // ground magic circle + pillar
      drawMagicCircle(g, Math.round(sx), Math.round(sy), 17, time, pal.q, 1);
      drawLightPillar(g, Math.round(sx), Math.round(sy), 28, time, 0.55);
      // shadow scales with the descending knight (tiny far away → full near the floor)
      const fullHalf = Math.round(sprite.width * 0.34);
      const shW = Math.max(2, Math.round(fullHalf * sc));
      const shH = Math.max(2, Math.round(1 + 3 * sc));
      const shX = Math.round(sx - shW), shY = Math.round(sy + 5);
      R(g, shX + 1, shY - 1, Math.max(1, shW * 2 - 2), shH + 2, 'rgba(4,8,18,0.34)');
      R(g, shX, shY, shW * 2, shH, 'rgba(4,8,18,0.68)');
      R(g, shX + 2, shY + shH - 1, Math.max(1, shW * 2 - 4), 1, 'rgba(4,8,18,0.5)');
      const height = Math.round(Math.pow(1 - pr, 1.15) * 86);
      const sway = Math.round(Math.sin(time * 3.2 + idx * 1.7) * 3.5 * (1 - pr * 0.6));
      const kx = Math.round(sx + sway);
      const anchorY = Math.round(sy - height) + 4;
      // descending sparkle trail around the scaled canopy top
      const canopyTopY = anchorY - (sprite.height + 4) * sc;
      for (let k = 0; k < 5; k++) {
        const ty0 = Math.round(canopyTopY - 3 - k * 6 - ((time * 22 + k * 5) % 8));
        const off = Math.round((k % 3 - 1) * 3 * sc);
        if (k % 2 === 0) P(g, kx + off, ty0, pal.q); else P(g, kx - Math.round(2 * sc) + k, ty0, '#ffe27a');
      }
      // parachute canopy + ropes from the cached native sprite, nearest-neighbour scaled
      const rec = SPR.parachute;
      if (rec) {
        const dw = Math.max(1, Math.round(rec.width * sc));
        const dh = Math.max(1, Math.round(rec.height * sc));
        const dxP = Math.round(kx - 19 * sc);
        const dyP = Math.round(anchorY - (sprite.height + 5) * sc);
        g.imageSmoothingEnabled = false;
        g.drawImage(rec, dxP, dyP, dw, dh);
      }
      // front-facing knight + local gold outline both scale up together
      if (isLocal) drawLocalOutline(g, 'front', lv, kx, anchorY, false, time, 1, p.state, sc);
      drawScaledKnight(g, knightSpriteSet(p.color, lv, 'front').n, kx, anchorY, sc, false, 1, 0);
    } else {
      // normal (or returning from a ledge climb)
      const bob = p.moving ? ((Math.floor(p.walkT * 0.105) & 1) ? -1 : 0) : ((Math.sin(time * 2.6 + idx) > 0.55) ? -1 : 0);
      const faceAng = p.atkAnim > 0 ? (p.atkDir || 0) : (p.face || 0);
      const view = knightViewFor(faceAng);
      const flip = view === 'side' && Math.cos(faceAng) < -0.12;
      const set = knightSpriteSet(p.color, lv, view);
      const curSprite = set.n, curFlash = set.f;
      // local-only highlight ring under the hero (scales with the growing body)
      if (isLocal) {
        drawLocalRing(g, sx, sy + 5, curSprite.width * 0.56 + Math.sin(time * 5) * 0.9, 4.3 + lv * 0.38, time);
        localCursor = { x: sx, top: sy + bob - (curSprite.height - 6), lv: lv };
      }
      // shadow
      const shW = Math.round(curSprite.width * 0.34);
      R(g, Math.round(sx - shW), Math.round(sy + 5), shW * 2, 2, 'rgba(8,16,34,0.42)');
      R(g, Math.round(sx - shW + 2), Math.round(sy + 7), shW * 2 - 4, 1, 'rgba(8,16,34,0.28)');
      // dash VFX: afterimages + trails + sigil + aura, upgraded with knight level
      if (p.dashT > 0) drawDashEffect(g, p, sx, sy, flip, time, view);
      drawBreakAura(g, p, sx, sy - 2, time, lv, curSprite);
      const windHot = p.windT > 0 && p.windMax > 0;
      const windHotTime = time + (p.spawnSlot || 0) * 0.17;
      if (p.atkAnim > 0) {
        // draw the sword trail after the body so the SAO-style streak stays readable
        if (isLocal) drawLocalOutline(g, view, lv, sx, sy + bob, flip, time, 1, p.state);
        drawKnightWithFlash(g, curSprite, curFlash, sx, sy + bob, flip, p.hitT > 0.05);
        drawSlash(g, p, sx, sy + bob, time, view);
      } else if (view === 'back') {
        // rear view keeps the original hand/sword placement
        const bladeAngle = (p.moving || p.moving !== undefined) ? (p.face || -0.6) : -0.6;
        const handSide = flip ? -1 : 1;
        const hx = sx + handSide * (6 + (lv - 1) * 1.7), hy = sy - 10 - (lv - 1) * 1.5 + bob;
        if (isLocal) drawLocalOutline(g, view, lv, sx, sy + bob, flip, time, 1, p.state);
        if (!p.moving) {
          drawSword(g, hx, hy, -1.05, 12 + (lv - 1) * 1.5, 2, 1, windHot, windHotTime);
        }
        drawKnightWithFlash(g, curSprite, curFlash, sx, sy + bob, flip, p.hitT > 0.05);
        if (p.moving) drawSword(g, hx, hy, bladeAngle, 11 + (lv - 1) * 1.5, 2, 1, windHot, windHotTime);
      } else if (view === 'front') {
        // front view: body first, sword held in the viewer-left (knight's right) hand
        if (isLocal) drawLocalOutline(g, view, lv, sx, sy + bob, flip, time, 1, p.state);
        drawKnightWithFlash(g, curSprite, curFlash, sx, sy + bob, flip, p.hitT > 0.05);
        const hx = Math.round(sx - (6.5 + (lv - 1) * 0.9));
        const hy = Math.round(sy + bob - 4.5 - (lv - 1) * 1.46);
        const bladeA = 2.36 + (p.moving ? Math.sin(time * 8 + idx) * 0.075 : Math.sin(time * 2.4 + idx) * 0.055);
        drawSword(g, hx, hy, bladeA, 12 + (lv - 1) * 1.65, 2, 1, windHot, windHotTime);
      } else {
        // side view (sprite faces right; mirrored when facing left)
        if (isLocal) drawLocalOutline(g, view, lv, sx, sy + bob, flip, time, 1, p.state);
        drawKnightWithFlash(g, curSprite, curFlash, sx, sy + bob, flip, p.hitT > 0.05);
        const right = !flip;
        const hx = Math.round(sx + (right ? 1 : -1) * (2.5 + (lv - 1) * 0.35));
        const hy = Math.round(sy + bob - 6 - (lv - 1) * 1.67);
        const baseA = p.moving ? -0.62 + Math.sin(time * 9 + idx) * 0.065 : -0.92 + Math.sin(time * 2.3 + idx) * 0.05;
        const bladeA = right ? baseA : Math.PI - baseA;
        drawSword(g, hx, hy, bladeA, 12 + (lv - 1) * 1.65, 2, 1, windHot, windHotTime);
      }
      // hit sparkle
      if (p.hitT > 0.08) {
        P(g, Math.round(sx - curSprite.width * 0.42), Math.round(sy - curSprite.height * 0.5), '#ffffff');
        P(g, Math.round(sx + curSprite.width * 0.45), Math.round(sy - curSprite.height * 0.35), '#ffe27a');
      }
      // invincibility bubble (grows with the body)
      if (p.invuln > 0 && p.stocks > 0) {
        drawBubble(g, sx, sy - 4 - (lv - 1) * 1.3, 15.5 + (lv - 1) * 2.4 + (Math.sin(time * 5 + idx) > 0.7 ? 1 : 0), time, p.invuln / 3);
      }
    }
  }

  function drawMonster(g, V, m, time, mix) {
    const sx = Math.round(V.cx + m.x * V.sc), sy = Math.round(V.cy + m.y * V.sc);
    const wob = Math.sin((m.wob || 0) * 2.4) * 1.2;
    R(g, sx - 6, sy + 2, 12, 2, 'rgba(8,16,30,0.36)');
    if (m.type === 'slime') {
      const flash = m.hitT > 0.06;
      const spr = flash ? SPR.slimeFlash : SPR.slime;
      const hop = Math.round(Math.abs(Math.sin((m.wob || 0) * 1.7)) * 2);
      // spawn-in puff ring
      if (m.hitT > 0.1) { P(g, sx - 9, sy - 2, '#ffffff'); P(g, sx + 9, sy - 2, '#ffe27a'); }
      g.drawImage(spr, sx - 8, sy - 7 - hop + Math.round(wob * 0.3));
      // face glint
      if (!flash) P(g, sx - 3, sy - 4 - hop, '#ffffff');
    } else {
      const flash = m.hitT > 0.06;
      const spr = flash ? SPR.goblinFlash : SPR.goblin;
      const flip = Math.cos(m.face) < 0;
      const bob = Math.round(Math.sin((m.wob || 0) * 2) * 0.8);
      const wind = m.windup > 0;
      const thrusting = m.atkCd > 1.5;
      // spear behind/front
      const side = flip ? -1 : 1;
      const hx = sx + side * 5, hy = sy - 8 + bob;
      let ang = m.face;
      let len = 21;
      if (wind) { ang = m.windDir; len = 17; }
      if (thrusting) { ang = m.windDir || m.face; len = 27; }
      const tx0 = Math.round(hx + Math.cos(ang) * len), ty0 = Math.round(hy + Math.sin(ang) * len);
      const isWindBlink = wind && Math.floor(time * 14) % 2 === 0;
      pixelLine(g, hx, hy, tx0, ty0, '#10222a', 3, null);
      pixelLine(g, hx, hy, tx0, ty0, isWindBlink ? '#ffe27a' : '#c99b62', 2, null);
      // spear head
      R(g, tx0 - 1, ty0 - 1, 3, 3, '#10222a');
      R(g, tx0, ty0, 2, 2, wind ? '#fff3a8' : '#e6eff8');
      // body
      drawGoblinAt(g, spr, sx, sy, flip, bob);
      // windup warning "!"
      if (wind) {
        const ex = sx, ey = sy - 31 - (Math.floor(time * 12) % 2);
        R(g, ex - 1, ey, 3, 5, '#1a1420'); R(g, ex, ey, 1, 3, '#ffe27a'); P(g, ex, ey + 4, '#ffe27a');
      }
      // small hp bar when wounded
      if (m.hp < m.maxHp) {
        const bw = 14, bx = sx - 7, by = sy - 25;
        R(g, bx - 1, by - 1, bw + 2, 3, '#101a2a');
        R(g, bx, by, bw, 1, '#3a1f2a');
        R(g, bx, by, Math.max(1, Math.round((m.hp / m.maxHp) * bw)), 1, '#8fe36b');
      }
    }
  }

  function drawGoblinAt(g, spr, sx, sy, flip, bob) {
    const dx = sx - 9, dy = sy - 18 + (bob || 0);
    if (flip) {
      g.save(); g.translate(dx + 18, dy); g.scale(-1, 1); g.drawImage(spr, 0, 0); g.restore();
    } else g.drawImage(spr, dx, dy);
  }

  function drawOrb(g, V, o, time) {
    const sx = Math.round(V.cx + o.x * V.sc), sy = Math.round(V.cy + o.y * V.sc);
    const bob = Math.round(Math.sin(time * 5 + (o.wob || 0)) * 1.2);
    const tw = Math.sin(time * 8 + (o.wob || 0) * 2) > 0.3;
    const gold = o.kind === 'goblin';
    const c1 = gold ? '#ffe27a' : '#8ff6ff';
    const c2 = gold ? '#ffb84d' : '#3fc9ee';
    // glow halo
    P(g, sx - 3, sy + bob, c2); P(g, sx + 3, sy + bob, c2); P(g, sx, sy + bob - 3, c2); P(g, sx, sy + bob + 3, c2);
    // diamond
    P(g, sx, sy - 2 + bob, c1); P(g, sx - 1, sy - 1 + bob, c1); P(g, sx + 1, sy - 1 + bob, c1);
    P(g, sx - 2, sy + bob, c1); P(g, sx + 2, sy + bob, c1); P(g, sx, sy + bob, '#ffffff');
    P(g, sx - 1, sy + 1 + bob, c2); P(g, sx + 1, sy + 1 + bob, c2); P(g, sx, sy + 2 + bob, c2);
    if (tw) { P(g, sx, sy - 4 + bob, '#ffffff'); P(g, sx, sy + 4 + bob, '#ffffff'); P(g, sx - 4, sy + bob, '#ffffff'); P(g, sx + 4, sy + bob, '#ffffff'); }
  }

  // ---------------------------------------------------------------- enhanced FX layers
  function drawRimHazard(g, V, rim, time) {
    if (!rim || !rim.length) return;
    const cx = V.cx, cy = V.cy, Rs = 100 * V.sc;
    const secSpan = TAU / 8;
    const baseA = -Math.PI / 2;
    for (let s = 0; s < rim.length; s++) {
      const info = rim[s];
      if (!info) continue;
      // Accept both live host state {state,t,dur} and snapshot shape {st,p}.
      const st = (info.st != null ? info.st : info.state) | 0;
      if (st === 0) continue;
      const a0 = baseA + s * secSpan;
      const a1 = a0 + secSpan;
      if (st === 2) {
        // collapsed outer rim: dark abyss wedge + glowing broken lip
        const inner = 0.86 * Rs;
        const outer = 1.045 * Rs;
        g.save();
        g.beginPath();
        g.moveTo(cx + Math.cos(a0) * inner, cy + Math.sin(a0) * inner);
        g.arc(cx, cy, outer, a0, a1);
        g.lineTo(cx + Math.cos(a1) * inner, cy + Math.sin(a1) * inner);
        g.arc(cx, cy, inner, a1, a0, true);
        g.closePath();
        g.fillStyle = '#130b29';
        g.fill();
        g.restore();
        // jagged inner lip
        const steps = Math.max(10, Math.round(secSpan * Rs * 0.28));
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const a = a0 + secSpan * (0.04 + u * 0.92);
          const jag = (hash2(s * 7 + 3, i + 5) - 0.5) * 5;
          const rr0 = inner + jag;
          const x = Math.round(cx + Math.cos(a) * rr0);
          const y = Math.round(cy + Math.sin(a) * rr0);
          const pulse = 0.55 + 0.35 * Math.sin(time * 8 + i * 0.6 + s);
          g.globalAlpha = pulse;
          R(g, x, y, 2, 2, i % 3 === 0 ? '#ffd35c' : '#ff7a4a');
          g.globalAlpha = 0.8;
          P(g, x, y + 1, '#5b2a3a');
        }
        // inner cracks creeping toward the center
        g.globalAlpha = 0.72;
        for (let k = 0; k < 4; k++) {
          const a = a0 + secSpan * (0.18 + k * 0.21);
          let px0 = cx + Math.cos(a) * (inner - 1), py0 = cy + Math.sin(a) * (inner - 1);
          const len = 7 + k * 3;
          for (let i = 0; i < len; i++) {
            const aa = a + (hash2(k + s * 5, i + 11) - 0.5) * 0.15;
            const nx = px0 - Math.cos(aa) * 1.4;
            const ny = py0 - Math.sin(aa) * 1.4;
            P(g, Math.round(nx), Math.round(ny), i < 2 ? '#ffb36b' : '#ff5a4a');
            px0 = nx; py0 = ny;
          }
        }
        // floating embers rising from the broken lip
        g.globalAlpha = 0.8;
        for (let k = 0; k < 6; k++) {
          const ph = (time * (0.5 + k * 0.07) + k * 0.19) % 1;
          const a = a0 + secSpan * (0.15 + ((k * 37 + s * 13) % 70) / 100);
          const rr0 = inner + 1 + Math.sin(time * 4 + k) * 3;
          const x = Math.round(cx + Math.cos(a) * rr0);
          const y = Math.round(cy + Math.sin(a) * rr0 - 3 - ph * 16);
          P(g, x, y, k % 2 ? '#ffb36b' : '#ffe27a');
        }
        g.globalAlpha = 1;
        // side broken edges
        for (const ea of [a0 + 0.025, a1 - 0.025]) {
          g.globalAlpha = 0.85;
          pixelLine(g,
            cx + Math.cos(ea) * inner, cy + Math.sin(ea) * inner,
            cx + Math.cos(ea) * Rs * 0.99, cy + Math.sin(ea) * Rs * 0.99,
            '#7a3a4a', 2, null);
          g.globalAlpha = 0.65;
          for (let k = 0; k < 5; k++) {
            const rr0 = inner + (Rs * 0.14) * k;
            P(g, Math.round(cx + Math.cos(ea) * rr0), Math.round(cy + Math.sin(ea) * rr0), k % 2 ? '#ffb36b' : '#3a2448');
          }
          g.globalAlpha = 1;
        }
      } else {
        // warning stage: glowing red cracks spreading along the outer rim
        const prog = info.p != null ? clamp(info.p, 0, 1) : clamp((info.t || 0) / (info.dur || 1), 0, 1);
        const pulse = 0.55 + 0.45 * Math.sin(time * (10 + prog * 12));
        const alpha = 0.72 + 0.28 * pulse + prog * 0.22;
        g.globalAlpha = Math.min(1, alpha);
        const cracks = 4 + Math.floor(prog * 4);
        for (let k = 0; k < cracks; k++) {
          const a = a0 + secSpan * (0.08 + (k + 0.5) / cracks * 0.84);
          let px0 = cx + Math.cos(a) * Rs * 0.995;
          let py0 = cy + Math.sin(a) * Rs * 0.995;
          const inward = 0.80 + hash2(s * 3 + 1, k + 2) * 0.06;
          const len = Math.round((0.995 - inward) * Rs * (0.65 + prog * 0.5));
          for (let i = 0; i < len; i++) {
            const tang = (hash2(k * 5 + s, i * 3 + 7) - 0.5) * 0.22;
            const aa = a + tang;
            px0 -= Math.cos(aa) * 1.2;
            py0 -= Math.sin(aa) * 1.2;
            const xx = Math.round(px0), yy = Math.round(py0);
            const hot = i < 3 || i % 7 === 0;
            P(g, xx, yy, hot ? '#fff3b0' : (i % 3 === 0 ? '#ffb36b' : '#ff4a3e'));
            R(g, xx + 1, yy, 1, 1, '#ff7a3a');
            if (i % 4 === 0) R(g, xx, yy + 1, 2, 1, '#ff4a3e');
            if (i % 7 === 0) P(g, xx - 1, yy, '#ffd35c');
            if (i % 11 === 0) { P(g, xx + 2, yy, '#ffd35c'); P(g, xx - 2, yy + 1, '#ff6b3e'); }
          }
        }
        // pulsing warning arc along the outer edge (hot red-orange band)
        g.globalAlpha = 0.58 + 0.32 * pulse;
        const steps = Math.max(14, Math.round(secSpan * Rs * 0.42));
        for (let i = 0; i < steps; i++) {
          if ((i + Math.floor(time * 14)) % 5 === 0) continue;
          const a = a0 + secSpan * (0.05 + (i / steps) * 0.90);
          const px0 = Math.round(cx + Math.cos(a) * Rs * 0.955), py0 = Math.round(cy + Math.sin(a) * Rs * 0.955);
          R(g, px0, py0, 2, 2, i % 3 === 0 ? '#ffe27a' : '#ff5a3e');
          if (i % 4 === 0) P(g, Math.round(cx + Math.cos(a) * Rs * 0.91), Math.round(cy + Math.sin(a) * Rs * 0.91), '#ff9b4a');
          if (i % 2 === 0) P(g, Math.round(cx + Math.cos(a) * Rs * 0.98), Math.round(cy + Math.sin(a) * Rs * 0.98), '#ffb36b');
        }
        // red rim dust / embers lifting off
        g.globalAlpha = 0.75;
        for (let k = 0; k < 5 + Math.floor(prog * 4); k++) {
          const ph = (time * 0.8 + k * 0.21) % 1;
          const a = a0 + secSpan * (0.1 + ((k * 29 + s * 17) % 80) / 100);
          const rr0 = Rs * (0.88 + (k % 3) * 0.035);
          P(g, Math.round(cx + Math.cos(a) * rr0), Math.round(cy + Math.sin(a) * rr0 - 2 - ph * 14), k % 2 ? '#ffb36b' : '#ff5a4a');
        }
        g.globalAlpha = 1;
      }
    }
  }

  function drawPillars(g, fx, V, time) {
    if (!fx || !fx.pillars) return;
    for (const p of fx.pillars) {
      const k = clamp(p.life / p.max, 0, 1);
      const prog = 1 - k;
      const sx = Math.round(V.cx + p.wx * V.sc);
      const sy = Math.round(V.cy + p.wy * V.sc);
      if (p.style === 'fall') {
        const fade = Math.pow(k, 0.75);
        const h = p.height;
        const w = p.width;
        const flick = 0.85 + 0.15 * Math.sin(time * 26 + p.wx);
        g.globalAlpha = 0.28 * fade * flick;
        R(g, sx - w * 0.5, sy - h, Math.round(w), h, p.color);
        g.globalAlpha = 0.42 * fade * flick;
        R(g, sx - w * 0.28, sy - h, Math.max(2, Math.round(w * 0.56)), h, p.color2);
        g.globalAlpha = 0.78 * fade;
        R(g, sx - 1, sy - h, 2, h, '#ffffff');
        // rising pixel streaks
        g.globalAlpha = 0.75 * fade;
        for (let i = 0; i < 9; i++) {
          const xx = sx + Math.round(Math.sin(i * 2.1 + time * 1.7) * w * 0.42);
          const ph = (time * (1.6 + (i % 3) * 0.45) + i * 0.17) % 1;
          const yy = sy - Math.floor(ph * h);
          P(g, xx, yy, i % 3 === 0 ? '#ffffff' : p.color2);
          if (i % 4 === 0) P(g, xx, yy + 1, p.color);
        }
        // ground impact glow
        g.globalAlpha = 0.34 * fade;
        R(g, sx - w - 4, sy - 2, (w + 4) * 2, 3, p.color2);
        g.globalAlpha = 0.7 * fade;
        for (let i = -w; i <= w; i += 2) {
          if (i % 4 === 0) P(g, sx + i, sy - 2, '#ffffff');
        }
        g.globalAlpha = 1;
      } else {
        // golden level-up column rising from the feet
        const rise = Math.sin(Math.min(1, prog / 0.42) * Math.PI * 0.5);
        const fade = Math.pow(k, 0.8);
        const h = Math.max(4, Math.round(p.height * rise));
        const w = p.width * (1 - prog * 0.35);
        g.globalAlpha = 0.34 * fade;
        R(g, sx - w * 0.5, sy - h, Math.round(w), h, p.color);
        g.globalAlpha = 0.24 * fade;
        R(g, sx - w * 0.72, sy - h, Math.round(w * 1.44), h, p.color);
        g.globalAlpha = 0.62 * fade;
        R(g, sx - w * 0.28, sy - h, Math.max(3, Math.round(w * 0.56)), h, p.color2);
        g.globalAlpha = 0.95 * fade;
        R(g, sx - 2, sy - h, 4, h, '#ffffff');
        // rising gold bands / pixels
        g.globalAlpha = 0.82 * fade;
        for (let i = 0; i < 8; i++) {
          const ph = (time * (1.8 + (i % 3) * 0.5) + i * 0.13) % 1;
          const xx = sx + Math.round(Math.sin(i * 1.9 + time * 2.4) * w * 0.36);
          const yy = sy - Math.floor(ph * h);
          P(g, xx, yy, i % 2 ? '#fff6c2' : '#ffe27a');
        }
        // glowing foot ring
        g.globalAlpha = 0.55 * fade;
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU + time * 2;
          P(g, Math.round(sx + Math.cos(a) * (w * 0.85)), Math.round(sy + Math.sin(a) * 3), i % 2 ? '#ffffff' : '#ffe27a');
        }
        g.globalAlpha = 1;
      }
    }
  }

  function drawSmoke(g, fx) {
    if (!fx || !fx.smoke) return;
    for (const m of fx.smoke) {
      const k = clamp(m.life / m.max, 0, 1);
      const prog = 1 - k;
      const rad = lerp(m.r0, m.r1, Math.pow(prog, 0.7));
      const alpha = m.alpha * 0.62 * Math.pow(k, 0.9);
      if (alpha <= 0.01) continue;
      const seed = Math.sin(m.x * 0.37 + m.y * 0.71 + m.r0 * 3.1) * 43.7;
      g.globalAlpha = alpha;
      for (let i = 0; i < 5; i++) {
        const a = seed + i * 1.25;
        const dist = rad * (0.36 + ((i * 37) % 10) / 17);
        const sz = Math.max(1, Math.round(rad * (0.34 + ((i * 13) % 5) * 0.07)));
        const px0 = Math.round(m.x + Math.cos(a) * dist);
        const py0 = Math.round(m.y + Math.sin(a) * dist * 0.8 - prog * 3);
        R(g, px0, py0, sz, Math.max(1, sz - 1), m.color);
        if (i % 3 === 0) P(g, px0, py0, '#ffffff');
      }
      g.globalAlpha = 1;
    }
  }

  function drawFxGhosts(g, fx, V, time) {
    if (!fx || !fx.ghosts) return;
    for (const gh of fx.ghosts) {
      const k = clamp(gh.life / gh.max, 0, 1);
      const a = clamp(gh.alpha * Math.pow(k, 1.15), 0, 0.8);
      if (a <= 0.01) continue;
      const sx = V.cx + gh.wx * V.sc;
      const sy = V.cy + gh.wy * V.sc;
      const lv = clamp(gh.level || 1, 1, 5);
      const faceAng = gh.face || 0;
      const view = knightViewFor(faceAng);
      const flip = view === 'side' && Math.cos(faceAng) < -0.12;
      const set = knightSpriteSet(gh.color || 0, lv, view);
      if (gh.kind === 'dodge') {
        const cyanTint = SPR.dashGhost[view] && SPR.dashGhost[view][1] && SPR.dashGhost[view][1][0];
        drawKnightSpriteAt(g, cyanTint || set.f, sx, sy, flip, Math.min(0.82, a * 1.25));
        drawKnightSpriteAt(g, set.f, sx, sy, flip, a * 0.35);
      } else {
        drawKnightSpriteAt(g, set.t, sx, sy, flip, a * 0.55);
        drawKnightSpriteAt(g, set.f, sx, sy, flip, a * 0.5);
      }
    }
  }

  function drawTrails(g, fx, V, time) {
    if (!fx || !fx.trails) return;
    for (const tr of fx.trails) {
      const k = clamp(tr.life / tr.max, 0, 1);
      const prog = 1 - k;
      const fade = Math.pow(k, 1.35);
      if (fade <= 0.01) continue;
      const lv = clamp(tr.level || 1, 1, 5);
      const sx = V.cx + tr.wx * V.sc;
      const sy = V.cy + tr.wy * V.sc - (8 + (lv - 1) * 1.6);
      const R = 19.5 + (lv - 1) * 1.8;
      const SWEEP = 1.42;
      const sign = tr.sign || 1;
      const start = (tr.dir || 0) - sign * SWEEP;
      const ease = 1 - Math.pow(1 - prog, 2.15);
      const span = Math.min(2.9, 0.55 + 2.34 * (0.55 + ease * 0.68));
      const steps = Math.max(10, Math.round(span * R * 1.25));
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const a = start + sign * span * u;
        const ca = Math.cos(a), sa = Math.sin(a);
        const taper = 0.2 + 0.8 * Math.pow(u, 0.75);
        const th = Math.max(1, Math.round((4.4 + lv * 0.35) * taper * (0.85 + prog * 0.25)));
        // tail dissolves into sparse pixels as the trail fades
        if (u < 0.34 && ((i + Math.floor(time * 40)) % 3 === 0)) continue;
        for (let d = 0; d < th; d++) {
          if (d >= 2 && u < 0.26 && ((i + d) & 1)) continue;
          let col, al;
          if (d === 0) { col = '#ffffff'; al = 0.82; }
          else if (d === 1) { col = '#e9fdff'; al = 0.64; }
          else if (d < 3) { col = '#a8f4ff'; al = 0.46; }
          else { col = '#54cfff'; al = 0.3; }
          g.globalAlpha = Math.min(0.84, al * fade * (0.45 + 0.55 * taper) * (tr.counter ? 1.15 : 1));
          P(g, Math.round(sx + ca * (R - d)), Math.round(sy + sa * (R - d)), col);
        }
      }
      // sparkle glints riding the white core
      g.globalAlpha = 0.75 * fade;
      for (let j = 0; j < 4; j++) {
        const u = 0.42 + j * 0.16;
        const a = start + sign * span * u;
        P(g, Math.round(sx + Math.cos(a) * (R - 1)), Math.round(sy + Math.sin(a) * (R - 1) - 1), '#ffffff');
        P(g, Math.round(sx + Math.cos(a) * (R + 1)), Math.round(sy + Math.sin(a) * (R + 1)), '#bff7ff');
      }
      g.globalAlpha = 1;
    }
  }

  function drawParticles(g, fx, time) {
    if (!fx || !fx.parts) return;
    for (const p of fx.parts) {
      const k = p.life / p.max;
      g.globalAlpha = clamp(k * 1.5, 0, 0.94);
      const sz = p.size || 1;
      R(g, p.x, p.y, sz, sz, p.color);
      if (p.big) { P(g, p.x + sz, p.y, p.color); P(g, p.x, p.y + sz, p.color); P(g, p.x - 1, p.y, p.color); }
    }
    g.globalAlpha = 1;
  }
  function drawSparks(g, fx) {
    if (!fx || !fx.sparks) return;
    for (const p of fx.sparks) {
      const k = clamp(p.life / p.max, 0, 1);
      g.globalAlpha = clamp(Math.pow(k, 0.7) * 1.25, 0, 1);
      const spd = Math.hypot(p.vx, p.vy) || 1;
      const len = Math.max(1, Math.round((p.len || 2) * (0.5 + k * 0.9)));
      const ux = p.vx / spd, uy = p.vy / spd;
      const x1 = Math.round(p.x), y1 = Math.round(p.y);
      if (p.size >= 2) {
        pixelLine(g, Math.round(x1 - ux * len), Math.round(y1 - uy * len), x1, y1, p.color, 2, null);
        P(g, x1, y1, '#ffffff');
      } else {
        pixelLine(g, Math.round(x1 - ux * len), Math.round(y1 - uy * len), x1, y1, p.color, 1, null);
        if (k > 0.55) P(g, x1, y1, '#ffffff');
      }
    }
    g.globalAlpha = 1;
  }
  function drawShards(g, fx) {
    if (!fx || !fx.shards) return;
    for (const s of fx.shards) {
      const x = Math.round(s.x), y = Math.round(s.y);
      g.globalAlpha = clamp(s.life / 0.5, 0, 1);
      if (s.kind === 'stone') {
        R(g, x, y, 3, 2, '#7f88a3'); P(g, x, y, '#c9d4e6'); P(g, x + 2, y + 1, '#3e4b68');
      } else if (s.kind === 'dot') {
        const sz = s.size || 2;
        R(g, x, y, sz, sz, s.color || '#ffffff');
        P(g, x, y, '#ffffff');
        if (sz > 2) P(g, x + sz - 1, y + sz - 1, 'rgba(7,16,35,0.5)');
      } else {
        R(g, x, y, 2, 2, s.color);
        P(g, x + 1, y - 1, '#ffffff');
      }
    }
    g.globalAlpha = 1;
  }
  function drawRings(g, fx) {
    if (!fx || !fx.rings) return;
    for (const r of fx.rings) {
      const pr = 1 - r.life / r.max;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - pr, 2));
      g.globalAlpha = clamp(r.life / r.max, 0, 1);
      const steps = Math.max(14, Math.round(rad * 2.4));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * TAU;
        if ((i + Math.floor(pr * 12)) % 3 === 0) continue;
        P(g, Math.round(r.x + Math.cos(a) * rad), Math.round(r.y + Math.sin(a) * rad * (r.squash || 1)), r.color);
      }
      g.globalAlpha = 1;
    }
  }

  // ---------------------------------------------------------------- main render
  function render(ctx, view, opts) {
    buildSprites();
    const V = STAGE.V;
    if (!V) return;
    const { Bw, Bh } = V;
    const time = opts.time || 0;
    const mix = clamp(opts.mix || 0, 0, 1);
    const nightMix = clamp(opts.night || 0, 0, 1);
    const fx = opts.fx;
    const localId = opts.localId || '';
    const attract = !!opts.attract;
    localCursor = null;
    const shake = fx && fx.shake > 0 ? fx.shake : 0;
    const shx = shake > 0 ? Math.round((Math.random() * 2 - 1) * shake) : 0;
    const shy = shake > 0 ? Math.round((Math.random() * 2 - 1) * shake * 0.7) : 0;
    const cam = opts.cam && opts.cam.zoom ? opts.cam : null;
    const zoom = cam ? cam.zoom : 1;
    const camX = cam ? cam.x : Bw / 2;
    const camY = cam ? cam.y : Bh / 2;
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    // world camera (tiny zoom-punch + cinematic finish) & screen shake
    ctx.translate(Math.round(Bw / 2 + shx), Math.round(Bh / 2 + shy));
    if (zoom !== 1) ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    // sky (drawn inside camera space so zoom never reveals empty edges)
    ctx.drawImage(STAGE.skyDay, 0, 0);
    if (mix > 0.003) {
      ctx.globalAlpha = mix;
      ctx.drawImage(STAGE.skyDusk, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (nightMix > 0.003 && STAGE.skyNight) {
      ctx.globalAlpha = nightMix;
      ctx.drawImage(STAGE.skyNight, 0, 0);
      ctx.globalAlpha = 1;
    }
    // back clouds
    drawClouds(ctx, V, time, mix, false, attract ? 0.55 : 1, nightMix);

    // island + arena
    ctx.drawImage(STAGE.arena, 0, 0);

    // late-match collapsing outer rim cracks / gaps
    if (!attract && view.rim) drawRimHazard(ctx, V, view.rim, time);

    // rune fence / broken stubs
    if (!attract) {
      if (view.phase === 'rune') {
        const warn = clamp((30 - view.time) / 5, 0, 1);
        const warnVal = view.time > 25 ? warn : 0;
        drawRuneFence(ctx, V, time, warnVal);
      } else {
        drawFenceStubs(ctx, V);
      }
    } else {
      const tcycle = time % 30;
      drawRuneFence(ctx, V, time, clamp((30 - (30 - tcycle)) / 5, 0, 1) * 0 + 0);
    }

    // ground magic circles under current entities
    for (const p of Object.values(view.players || {})) {
      if (p.state === 'circle' || p.state === 'drop') continue; // drawn with player
      if (p.state === 'normal' && p.invuln > 0 && p.stocks > 0) {
        const sx = Math.round(V.cx + p.x * V.sc), sy = Math.round(V.cy + p.y * V.sc);
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * TAU + time * 1.2;
          if (i % 3 === 0) P(ctx, Math.round(sx + Math.cos(a) * 11), Math.round(sy + 4 + Math.sin(a) * 5), '#6fe9ff');
        }
      }
    }

    // ground FX (rings / pillars / smoke / afterimages / lingering slash trails)
    drawRings(ctx, fx);
    drawPillars(ctx, fx, V, time);
    drawFxGhosts(ctx, fx, V, time);
    drawSmoke(ctx, fx);
    drawTrails(ctx, fx, V, time);

    // orbs
    if (!attract) for (const o of view.orbs || []) drawOrb(ctx, V, o, time);

    const players = Object.values(view.players || {});
    if (!attract) {
      const monsters = (view.monsters || []).slice().sort((a, b) => (a.y || 0) - (b.y || 0));
      for (const m of monsters) drawMonster(ctx, V, m, time, mix);
      const vis = players.filter((p) => p.state !== 'eliminated');
      const drops = vis.filter((p) => p.state === 'drop' && p.id !== localId).sort((a, b) => (a.y || 0) - (b.y || 0));
      const locals = vis.filter((p) => p.id === localId);
      const others = vis.filter((p) => p.id !== localId && p.state !== 'drop').sort((a, b) => (a.y || 0) - (b.y || 0));
      for (const p of drops) drawPlayer(ctx, V, p, time, localId, mix);
      for (const p of others) drawPlayer(ctx, V, p, time, localId, mix);
      // Local hero is always drawn last (even while dropping) so overlap never hides them.
      for (const p of locals) drawPlayer(ctx, V, p, time, localId, mix);
    } else {
      // attract mode: a lone knight standing guard near the centre, purely decorative
      const px = V.cx + Math.cos(time * 0.35) * 22 * V.sc;
      const py = V.cy + Math.sin(time * 0.35) * 22 * V.sc + 8;
      drawKnightSpriteAt(ctx, SPR.knightsFront[0], px, py - 8, false, 1);
      drawBubble(ctx, px, py - 14, 17, time, 1);
    }

    // local hero cursor floats above every knight / monster
    if (!attract && localCursor) drawLocalCursor(ctx, localCursor, time);

    // debris / sparks / accent particles above actors but short-lived & translucent
    drawShards(ctx, fx);
    drawSparks(ctx, fx);
    drawParticles(ctx, fx, time);
    ctx.restore();

    // foreground clouds hug the bottom edge (kept clear of the fight itself)
    drawClouds(ctx, V, time, mix, true, attract ? 0.55 : 1.35, nightMix);

    // full-screen flash overlay (not affected by camera)
    if (fx && fx.flash > 0.01) {
      ctx.globalAlpha = clamp(fx.flash, 0, 1);
      R(ctx, 0, 0, Bw, Bh, fx.flashColor || '#ffffff');
      ctx.globalAlpha = 1;
    }
  }

  function project(x, y) {
    const V = STAGE.V;
    if (!V) return { x: 0, y: 0 };
    return { x: V.cx + x * V.sc, y: V.cy + y * V.sc };
  }

  function makeFx() {
    return {
      parts: [], shards: [], rings: [], sparks: [], smoke: [], trails: [], ghosts: [], pillars: [],
      shake: 0, flash: 0, flashColor: '#ffffff',
    };
  }

  function makeEmptyView() {
    return { time: 0, phase: 'rune', players: {}, monsters: [], orbs: [] };
  }

  // ---------------------------------------------------------------- animated title logo
  const LOGO = { built: false };

  function logoMask(text, x, y, scale) {
    const c = mk(360, 104), g = c.getContext('2d');
    const chars = text.toUpperCase().split('');
    const adv = 6, total = (chars.length * adv - 1) * scale;
    const x0 = x - Math.floor(total / 2);
    g.fillStyle = '#ffffff';
    chars.forEach((ch, ci) => {
      const glyph = FONT5[ch];
      if (!glyph) return;
      for (let r = 0; r < 7; r++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[r][col] !== '1') continue;
          g.fillRect(x0 + (ci * adv + col) * scale, y + r * scale, scale, scale);
        }
      }
    });
    return c;
  }

  function logoGlow(mask, color, rad) {
    const c = mk(360, 104), g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    const tint = makeFlash(mask, color);
    g.globalAlpha = 0.11;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const d = Math.hypot(dx, dy);
        if (d < rad * 0.55 || d > rad + 0.2) continue;
        g.drawImage(tint, dx, dy);
      }
    }
    g.globalAlpha = 0.20;
    const near = Math.min(2, rad);
    for (let dy = -near; dy <= near; dy++) {
      for (let dx = -near; dx <= near; dx++) {
        if (!dx && !dy) continue;
        if (Math.abs(dx) + Math.abs(dy) > 3) continue;
        g.drawImage(tint, dx, dy);
      }
    }
    g.globalAlpha = 1;
    return c;
  }

  function ensureLogo() {
    if (LOGO.built) return;
    LOGO.sky = mk(360, 104);
    drawPixelText(LOGO.sky.getContext('2d'), 'SKYFALL', 180, 10, 6, ['#fff7c2', '#ffd35c', '#f0a63a', '#c46f27'], '#0b1226', '#2a1d4a');
    LOGO.col = mk(360, 104);
    drawPixelText(LOGO.col.getContext('2d'), 'COLISEUM', 180, 64, 3, ['#f0feff', '#9af4ff', '#4bc6ee', '#2b7fc4'], '#0b1226', '#15224d');
    LOGO.maskSky = logoMask('SKYFALL', 180, 10, 6);
    LOGO.maskCol = logoMask('COLISEUM', 180, 64, 3);
    LOGO.glowSky = logoGlow(LOGO.maskSky, '#ffb43a', 5);
    LOGO.glowCol = logoGlow(LOGO.maskCol, '#3fc9ee', 4);
    LOGO.shine = mk(360, 104);
    LOGO.built = true;
  }

  function logoStar(g, x, y, color, arm, alpha, big) {
    x = Math.round(x); y = Math.round(y);
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = alpha;
    P(g, x, y, '#ffffff');
    for (let d = 1; d <= arm; d++) {
      P(g, x - d, y, color); P(g, x + d, y, color);
      P(g, x, y - d, color); P(g, x, y + d, color);
    }
    if (big) {
      P(g, x - 1, y - 1, color); P(g, x + 1, y - 1, color);
      P(g, x - 1, y + 1, color); P(g, x + 1, y + 1, color);
    }
    g.restore();
  }

  // diagonal pixel bands masked to the letter shapes — a metallic shine sweep
  function logoShinePass(g, mask, bx, dy, alpha) {
    const tg = LOGO.shine.getContext('2d');
    tg.setTransform(1, 0, 0, 1, 0, 0);
    tg.globalCompositeOperation = 'source-over';
    tg.globalAlpha = 1;
    tg.clearRect(0, 0, 360, 104);
    const band = (x, w, color, a) => {
      tg.fillStyle = color;
      tg.globalAlpha = a;
      for (let y = 0; y < 104; y++) {
        tg.fillRect(Math.round(x + y * 0.56), y, w, 1);
      }
    };
    band(bx - 30, 58, '#69dcff', 0.38);
    band(bx, 36, '#ffffff', 0.54);
    band(bx + 11, 12, '#ffffff', 0.95);
    tg.globalCompositeOperation = 'source-in';
    tg.globalAlpha = 1;
    tg.drawImage(mask, 0, 0);
    tg.globalCompositeOperation = 'source-over';
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = alpha;
    g.drawImage(LOGO.shine, 0, dy);
    g.restore();
  }

  function logoBeam(g, x, color, thick, alpha) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = alpha;
    g.fillStyle = color;
    for (let y = 0; y < 104; y++) {
      g.fillRect(Math.round(x + y * 0.56), y, thick, 1);
    }
    g.restore();
  }

  function drawLogoDecor(g, t, bobSky, bobCol) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.1);
    const y = 52;
    const ext = 3 + Math.round(pulse * 4);
    // animated wings / divider rails
    R(g, 54, y, 22 + ext, 2, '#ffd35c');
    R(g, 316 - 22 - ext, y, 22 + ext, 2, '#ffd35c');
    R(g, 80 + ext, y, 5, 2, '#8ff4ff');
    R(g, 275 - ext, y, 5, 2, '#8ff4ff');
    // glints sliding outwards along the rails
    for (let k = 0; k < 3; k++) {
      const ph = ((t * 0.55 + k / 3) % 1 + 1) % 1;
      const lx = Math.round(56 + ph * (18 + ext));
      const rx = Math.round(304 - ph * (18 + ext));
      g.globalAlpha = 0.35 + 0.6 * Math.sin(ph * Math.PI);
      P(g, lx, y - 1, '#ffffff'); P(g, rx, y - 1, '#ffffff');
      P(g, lx, y + 1, '#8ff4ff'); P(g, rx, y + 1, '#8ff4ff');
    }
    g.globalAlpha = 1;
    // twinkling wing stars
    const starDefs = [
      [22, 33 + bobSky, '#ffd35c', t * 2.2],
      [338, 33 + bobSky, '#ffd35c', t * 2.2 + 1.7],
      [14, 78 + bobCol, '#8ff4ff', t * 2.5 + 0.8],
      [346, 78 + bobCol, '#8ff4ff', t * 2.5 + 2.4],
    ];
    for (const [sx, sy, col, ph] of starDefs) {
      const tw = 0.5 + 0.5 * Math.sin(ph);
      logoStar(g, sx, sy, col, 2 + (tw > 0.72 ? 1 : 0), 0.55 + 0.45 * tw, tw > 0.55);
    }
    // drifting stardust motes
    const motes = [
      [44, 58, 0.9, '#ffe27a'], [316, 44, 0.7, '#8ff4ff'], [62, 88, 0.6, '#ffffff'],
      [302, 18, 0.8, '#ffe27a'], [28, 16, 0.5, '#8ff4ff'], [332, 88, 0.65, '#ffffff'],
    ];
    for (let i = 0; i < motes.length; i++) {
      const [mx, my, sp, col] = motes[i];
      const rise = ((t * 10 * sp + i * 9) % 24 + 24) % 24;
      const yy = Math.round(my - rise);
      const xx = Math.round(mx + Math.sin(t * 1.6 + i * 1.4) * 3);
      g.globalAlpha = Math.max(0, 0.75 * (1 - rise / 24)) * (0.6 + 0.4 * Math.sin(t * 5 + i));
      if (yy > 0 && yy < 104) {
        P(g, xx, yy, col);
        if (i % 2 === 0) P(g, xx + 1, yy, '#ffffff');
      }
    }
    g.globalAlpha = 1;
  }

  // Animated main title. `time` drives the looping effects, `age` (seconds since
  // the title screen appeared) adds a short slash-wipe + sparkle on entrance.
  function drawLogo(canvas, time, age) {
    canvas.width = 360;
    canvas.height = 104;
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, 360, 104);
    ensureLogo();
    const t = typeof time === 'number' ? time : 0;
    const introRunning = typeof age === 'number' && age < 0.52;
    const skyOpen = typeof age === 'number' ? clamp(age / 0.25, 0, 1) : 1;
    const colOpen = typeof age === 'number' ? clamp((age - 0.12) / 0.26, 0, 1) : 1;
    const skyEase = 1 - Math.pow(1 - skyOpen, 3);
    const colEase = 1 - Math.pow(1 - colOpen, 3);
    const bobSky = Math.round(Math.sin(t * 1.7) * 1.3);
    const bobCol = Math.round(Math.sin(t * 1.7 + 1.4) * 1.0);

    // pulsing aura behind the letters
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = (0.36 + 0.22 * Math.sin(t * 2.6)) * Math.min(1, skyOpen * 1.5);
    g.drawImage(LOGO.glowSky, 0, bobSky);
    g.globalAlpha = (0.30 + 0.20 * Math.sin(t * 2.6 + 1.6)) * Math.min(1, colOpen * 1.5);
    g.drawImage(LOGO.glowCol, 0, bobCol);
    g.restore();

    drawLogoDecor(g, t, bobSky, bobCol);

    // main lettering (with quick slash-wipe reveal on entrance)
    const reveal = (open, fn) => {
      if (open >= 0.999) { fn(); return; }
      if (open <= 0) return;
      g.save();
      g.beginPath();
      g.rect(0, 0, Math.round(360 * open), 104);
      g.clip();
      fn();
      g.restore();
    };
    reveal(skyEase, () => g.drawImage(LOGO.sky, 0, bobSky));
    reveal(colEase, () => g.drawImage(LOGO.col, 0, bobCol));

    if (introRunning) {
      if (skyOpen > 0 && skyOpen < 1) {
        const rx = Math.round(360 * skyEase);
        logoBeam(g, rx, '#ffffff', 3, 0.95);
        logoBeam(g, rx - 8, '#8ff4ff', 1, 0.7);
        logoStar(g, Math.min(350, rx + 2), 25 + bobSky, '#ffe27a', 3, 0.95, true);
      }
      if (colOpen > 0 && colOpen < 1) {
        const rx = Math.round(360 * colEase);
        logoBeam(g, rx, '#bff7ff', 2, 0.85);
      }
    }

    // looping diagonal shine sweep + thin light slash across the whole logo
    const period = 4.6;
    const cyc = ((t % period) + period) % period / period;
    if (cyc < 0.3) {
      const p = cyc / 0.3;
      const bx = -140 + p * (360 + 140 + 150);
      const env = Math.sin(clamp(p, 0, 1) * Math.PI);
      logoShinePass(g, LOGO.maskSky, bx, bobSky, 1.0);
      logoShinePass(g, LOGO.maskCol, bx + 10, bobCol, 0.95);
      logoBeam(g, bx + 45, '#8ff4ff', 5, 0.26 * env);
      logoBeam(g, bx + 47, '#ffffff', 2, 0.55 + 0.42 * env);
      logoBeam(g, bx + 39, '#ffd35c', 1, 0.48 * env);
      logoBeam(g, bx + 55, '#69dcff', 1, 0.42 * env);
      logoStar(g, clamp(bx + 47 + 86 * 0.56 + 3, 6, 354), 88, '#fff6c8', 3, 0.85 * env, true);
      logoStar(g, clamp(bx + 47 + 14 * 0.56 - 2, 6, 354), 16 + bobSky, '#ffffff', 2, 0.7 * env, false);
    }
    return canvas;
  }

  window.ART = {
    KNIGHT_COLORS: KNIGHT_COLORS,
    buildSprites: buildSprites,
    buildStage: buildStage,
    render: render,
    project: project,
    makeFx: makeFx,
    makeEmptyView: makeEmptyView,
    drawLogo: drawLogo,
    knightSize: knightSize,
    fallPath: fallPath,
    fallBurstPoint: fallBurstPoint,
    drawMagicCircle: drawMagicCircle,
    drawBubble: drawBubble,
    getStage: function () { return STAGE; },
  };
})();
