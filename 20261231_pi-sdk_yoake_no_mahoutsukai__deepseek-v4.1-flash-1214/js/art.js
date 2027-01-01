/* =============================================================================
   夜明けまでの魔法使い — プロシージャル・ピクセルアート
   外部画像・画像生成APIは一切使わない。すべてCanvas2Dで1px単位に描き、
   描画エンジンでテクスチャとして使う。
   ========================================================================== */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------ ピクセル道具 */
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  function ctxOf(cv) {
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = false;
    return g;
  }
  function px(g, x, y, w, h, c) {
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  }
  function dot(g, x, y, c) { px(g, x, y, 1, 1, c); }
  // 画素中心判定の楕円（アンチエイリアス無し）
  function ellipse(g, cx, cy, rx, ry, c) {
    const x0 = Math.floor(cx - rx - 1), x1 = Math.ceil(cx + rx + 1);
    const y0 = Math.floor(cy - ry - 1), y1 = Math.ceil(cy + ry + 1);
    g.fillStyle = c;
    for (let y = y0; y <= y1; y++) {
      const dy = (y + 0.5 - cy) / ry;
      let start = null;
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - cx) / rx;
        if (dx * dx + dy * dy <= 1) {
          if (start === null) start = x;
        } else if (start !== null) {
          g.fillRect(start, y, x - start, 1); start = null;
        }
      }
      if (start !== null) g.fillRect(start, y, x1 - start + 1, 1);
    }
  }
  function ellipseStipple(g, cx, cy, rx, ry, c, prob, rand, inset) {
    const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
    const k = inset || 0;
    g.fillStyle = c;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        const d = dx * dx + dy * dy;
        if (d <= 1 && d >= k * k && rand() < prob) g.fillRect(x, y, 1, 1);
      }
    }
  }
  function poly(g, pts, c) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    g.fillStyle = c;
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const yc = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) {
          xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.ceil(xs[k] - 0.5), xb = Math.floor(xs[k + 1] - 0.5);
        if (xb >= xa) g.fillRect(xa, y, xb - xa + 1, 1);
      }
    }
  }
  function line(g, x0, y0, x1, y1, c, thick) {
    thick = thick || 1;
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, guard = 0;
    g.fillStyle = c;
    const o = thick > 1 ? -Math.floor(thick / 2) : 0;
    while (guard++ < 2000) {
      g.fillRect(x0 + o, y0 + o, thick, thick);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function diamond(g, cx, cy, rx, ry, c) {
    g.fillStyle = c;
    for (let y = -ry; y <= ry; y++) {
      const w = Math.floor(rx * (1 - Math.abs(y) / (ry + 0.5)));
      if (w >= 0) g.fillRect(cx - w, cy + y, w * 2 + 1, 1);
    }
  }
  function star4(g, cx, cy, r, c, core) {
    g.fillStyle = c;
    g.fillRect(cx - r, cy, r * 2 + 1, 1);
    g.fillRect(cx, cy - r, 1, r * 2 + 1);
    if (r > 2) {
      g.fillRect(cx - r + 2, cy - 1, 2, 3); g.fillRect(cx + r - 2, cy - 1, 2, 3);
      g.fillRect(cx - 1, cy - r + 2, 3, 2); g.fillRect(cx - 1, cy + r - 2, 3, 2);
    }
    g.fillRect(cx - 1, cy - 1, 3, 3);
    if (core) g.fillRect(cx, cy, 1, 1);
  }
  function outlined(src, color) {
    const w = src.width + 2, h = src.height + 2;
    const out = makeCanvas(w, h), g = ctxOf(out);
    const data = src.getContext('2d').getImageData(0, 0, src.width, src.height).data;
    const A = (x, y) => (x < 0 || y < 0 || x >= src.width || y >= src.height) ? 0 : data[(y * src.width + x) * 4 + 3];
    g.fillStyle = color;
    for (let y = -1; y <= src.height; y++) {
      for (let x = -1; x <= src.width; x++) {
        if (A(x, y) > 0) continue;
        if (A(x - 1, y) > 0 || A(x + 1, y) > 0 || A(x, y - 1) > 0 || A(x, y + 1) > 0 ||
            A(x - 1, y - 1) > 0 || A(x + 1, y - 1) > 0 || A(x - 1, y + 1) > 0 || A(x + 1, y + 1) > 0) {
          g.fillRect(x + 1, y + 1, 1, 1);
        }
      }
    }
    g.drawImage(src, 1, 1);
    return out;
  }
  function seeded(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function silhouette(src, color) {
    const cv = makeCanvas(src.width, src.height), g = ctxOf(cv);
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color || '#ffffff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = 'source-over';
    return cv;
  }
  function tintCanvas(src, color, alpha) {
    const cv = makeCanvas(src.width, src.height), g = ctxOf(cv);
    g.drawImage(src, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.globalAlpha = alpha == null ? 1 : alpha;
    g.fillStyle = color;
    g.fillRect(0, 0, cv.width, cv.height);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    return cv;
  }

  /* --------------------------------------------------------------- アトラス */
  function Packer(w, h) {
    this.w = w; this.h = h;
    this.canvas = makeCanvas(w, h);
    this.g = ctxOf(this.canvas);
    this.x = 1; this.y = 1; this.rowH = 0;
    this.frames = {};
  }
  Packer.prototype.place = function (name, cv, ax, ay, meta) {
    const pad = 1;
    if (this.x + cv.width + pad > this.w) {
      this.x = 1; this.y += this.rowH + pad; this.rowH = 0;
    }
    if (this.y + cv.height + pad > this.h) throw new Error('Atlas overflow at ' + name);
    this.g.drawImage(cv, this.x, this.y);
    const f = {
      name, x: this.x, y: this.y, w: cv.width, h: cv.height,
      ax: ax == null ? cv.width / 2 : ax, ay: ay == null ? cv.height : ay,
    };
    if (meta) Object.assign(f, meta);
    this.frames[name] = f;
    this.x += cv.width + pad;
    if (cv.height > this.rowH) this.rowH = cv.height;
    return f;
  };

  /* ============================================================= 魔法使い */
  const WP = {
    hatD: '#1b1a52', hat: '#2d2e86', hatL: '#4a52c8', hatH: '#7480ec',
    band: '#1f9c95', bandL: '#54d9c4', bandH: '#b2fff2',
    gold: '#ffc857', goldL: '#fff1b6', goldD: '#c47a24',
    robeD: '#151848', robe: '#242a78', robeL: '#3a48ad', robeH: '#5d6fd8',
    capeD: '#103d4a', cape: '#1a6d70', capeL: '#2ba39a', capeH: '#6be0c8',
    skinD: '#d9937c', skin: '#ffcfb2', skinL: '#ffe6d4',
    hairD: '#19163a', hair: '#2c2960', hairL: '#4d4892',
    eye: '#231a44', iris: '#6ee7ff', white: '#fff9ee',
    blush: '#ff9ca4', mouth: '#9c4c58', nose: '#d9937c',
    bootD: '#3d2518', boot: '#6b4329', bootL: '#9d6a3c',
    woodD: '#4c2b17', wood: '#7a4a29', woodL: '#b57a45',
    gemD: '#c45a23', gem: '#ff9d3c', gemL: '#ffd479', gemH: '#fff8d6',
    cream: '#f3e7c8', creamD: '#c7b184',
  };

  function drawStaff(g, sx, topY, bottomY, raise) {
    const x = sx;
    // 杖
    px(g, x - 1, topY + 1, 2, bottomY - topY, WP.wood);
    px(g, x - 1, topY + 1, 1, bottomY - topY, WP.woodL);
    px(g, x, topY + 1, 1, bottomY - topY, WP.woodD);
    for (let y = topY + 8; y < bottomY - 2; y += 9) px(g, x - 1, y, 2, 1, WP.woodD);
    // 金の飾り
    px(g, x - 2, topY + 5, 4, 2, WP.gold);
    px(g, x - 1, topY + 5, 2, 1, WP.goldL);
    px(g, x - 2, topY + 6, 4, 1, WP.goldD);
    // 先端の結晶（炎の勾玉）
    const cy = topY - 2 + (raise ? -2 : 0);
    diamond(g, x, cy, 4, 6, WP.gemD);
    diamond(g, x, cy, 3, 5, WP.gem);
    diamond(g, x - 1, cy - 1, 2, 3, WP.gemL);
    px(g, x - 1, cy - 3, 1, 2, WP.gemH);
    px(g, x - 2, cy, 1, 2, WP.gemH);
    px(g, x, cy + 2, 2, 2, WP.gemD);
    // 結晶を包む木の枝
    line(g, x - 3, cy + 4, x - 3, cy + 1, WP.wood, 1);
    line(g, x + 2, cy + 4, x + 3, cy + 2, WP.wood, 1);
  }

  function wizardDown(frame, casting) {
    const cv = makeCanvas(36, 44), g = ctxOf(cv);
    const stride = frame === 1 ? 1 : frame === 2 ? -1 : 0;
    // 後ろ髪
    ellipse(g, 18, 21.5, 9.5, 9, WP.hairD);
    // ローブ
    poly(g, [[12, 24], [24, 24], [27.2, 38.6], [9, 38.6]], WP.robe);
    poly(g, [[12, 25], [14.5, 25], [13, 38.5], [10, 38.5]], WP.robeL);
    poly(g, [[20.5, 25], [24, 25], [26.3, 38.5], [22, 38.5]], WP.robeD);
    // 裾のギザギザ
    poly(g, [[9, 36.5], [27.2, 36.5], [27, 39], [24.5, 39], [23.5, 37.8], [21, 39], [18.5, 37.8], [16, 39], [13.5, 37.8], [11.5, 39], [9.2, 39]], WP.robe);
    // 裾の青緑飾り
    for (let x = 10; x <= 26; x += 2) {
      px(g, x, 37.2 + (x % 4 === 0 ? 1 : 0), 2, 1, WP.band);
      if (x % 4 === 0) px(g, x, 37.2 + 1, 1, 1, WP.bandL);
    }
    px(g, 9.6, 36.4, 17.2, 1, WP.band);
    // 金の前飾り
    px(g, 17, 30, 2, 7, WP.goldD);
    px(g, 17, 30, 1, 7, WP.gold);
    px(g, 17, 35, 2, 2, WP.goldL);
    // 星の紋章
    star4(g, 13, 32, 2, WP.goldL, WP.gold);
    dot(g, 13, 32, WP.hatH);
    // ブーツ
    const lf = stride, rf = -stride;
    px(g, 11 + lf, 38, 5, 4, WP.boot);
    px(g, 11 + lf, 38, 5, 1, WP.bootL);
    px(g, 10 + lf, 41, 6, 2, WP.bootD);
    px(g, 19 + rf, 38, 5, 4, WP.boot);
    px(g, 19 + rf, 38, 5, 1, WP.bootL);
    px(g, 19 + rf, 41, 6, 2, WP.bootD);
    px(g, 12 + lf, 39, 2, 2, WP.bootL);
    px(g, 20 + rf, 39, 2, 2, WP.bootL);

    // ケープ（肩）
    poly(g, [[10, 24.5], [26, 24.5], [27.5, 30], [24.5, 31.5], [22, 30.2], [19.5, 31.8], [17, 30.2], [14.5, 31.8], [12, 30.2], [8.5, 30.5]], WP.cape);
    poly(g, [[10, 25], [14, 25], [12, 29.5], [9, 30]], WP.capeL);
    poly(g, [[22, 25], [26, 25], [27, 29.5], [24, 30.8]], WP.capeD);
    px(g, 9, 30.2, 5, 1, WP.capeH);
    px(g, 13, 31, 3, 1, WP.capeH);
    // 金の留め具
    px(g, 17, 25, 2, 2, WP.gold);
    px(g, 17, 25, 1, 1, WP.goldL);

    // 頭と顔
    ellipse(g, 18, 22.8, 8, 7.8, WP.skin);
    // 頬の陰
    px(g, 23, 23, 2, 3, WP.skinD);
    px(g, 21, 27, 2, 1, WP.skinD);
    // 横髪
    ellipse(g, 11.2, 22.4, 2.4, 6.4, WP.hair);
    ellipse(g, 24.8, 22.4, 2.4, 6.4, WP.hair);
    px(g, 10, 25, 2, 3, WP.hairD);
    px(g, 25, 25, 2, 3, WP.hairD);
    px(g, 11, 20, 1, 3, WP.hairL);
    px(g, 24, 20, 1, 3, WP.hairL);
    // 前髪
    poly(g, [[10.5, 18.6], [25.5, 18.6], [26, 21.4], [23.5, 20.2], [22, 22], [19.6, 20.2], [17.6, 21.8], [15.2, 20.2], [13.4, 21.8], [11.2, 20.4], [10, 21.6]], WP.hair);
    px(g, 12, 19.4, 3, 1, WP.hairL);
    px(g, 20, 19.4, 2, 1, WP.hairL);
    // 目（大きな少年少女漫画寄り）
    function eye(cx) {
      px(g, cx, 22, 2, 3, WP.eye);
      px(g, cx, 23, 2, 2, WP.iris);
      px(g, cx, 22, 1, 1, WP.white);
      if (cx < 18) px(g, cx, 24, 1, 1, WP.eye);
      else px(g, cx + 1, 24, 1, 1, WP.eye);
    }
    eye(14);
    eye(20);
    // まつ毛
    px(g, 14, 21, 2, 1, WP.hairD);
    px(g, 20, 21, 2, 1, WP.hairD);
    px(g, 13, 21, 1, 1, WP.hairD);
    px(g, 22, 21, 1, 1, WP.hairD);
    // 頬・口
    px(g, 11, 26, 2, 1, WP.blush);
    px(g, 23, 26, 2, 1, WP.blush);
    px(g, 17, 27, 2, 1, WP.mouth);
    dot(g, 18, 28, WP.mouth);
    dot(g, 16, 27, WP.skinD);
    // 鼻の光
    dot(g, 18, 25, WP.nose);

    // 腕（左は杖へ、右は下へ）
    if (casting) {
      // 杖を掲げる
      drawStaff(g, 5, 10, 40, true);
      poly(g, [[10.5, 25.5], [14, 27], [11, 30], [8, 31], [7, 28]], WP.robeL);
      px(g, 7, 27, 3, 3, WP.skin);
      px(g, 7, 27, 3, 1, WP.skinL);
      px(g, 24, 27, 2.4, 7, WP.robeD);
      px(g, 24, 33, 2, 3, WP.skin);
    } else {
      drawStaff(g, 5, 12, 42, false);
      poly(g, [[11, 26], [14, 27.5], [11, 31], [8.5, 31.5], [8, 29]], WP.robeL);
      px(g, 7, 28, 4, 3, WP.skin);
      px(g, 7, 28, 4, 1, WP.skinL);
      px(g, 24, 27, 3, 6, WP.robeD);
      px(g, 24.5, 32.5, 2.5, 3, WP.skin);
      px(g, 24.5, 32.5, 2, 1, WP.skinL);
    }
    // 杖の手を上から
    px(g, 6, 29, 2, 2, WP.skin);
    dot(g, 6, 29, WP.skinL);

    // 帽子のつば
    ellipse(g, 18, 16.6, 12.5, 4.6, WP.hatD);
    ellipse(g, 18, 16.0, 12.5, 4.2, WP.hat);
    // つばの光
    for (let i = 0; i < 12; i++) {
      const a = Math.PI * (1.06 + i * 0.055);
      px(g, 18 + Math.cos(a) * 11.4 - 0.5, 16.2 + Math.sin(a) * 3.6 - 0.5, 2, 1, WP.hatL);
    }
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * (1.18 + i * 0.06);
      px(g, 18 + Math.cos(a) * 10.6 - 0.5, 16.1 + Math.sin(a) * 3.2 - 0.5, 2, 1, WP.hatH);
    }
    // 帽子の円錐（つばの上に重ねる）
    const sway = frame === 1 ? -1 : frame === 2 ? 1 : 0;
    const tip = [27 + sway, 4.5];
    poly(g, [[10.5, 16], [12.8, 12.5], [15.2, 8.5], [18.5, 4.4], [22, 1.6], [25.2, 1.0], [28.2, 2.2], [29.2, 4.6], [27, 6.2], [24.8, 5.6], [24.8, 8.4], [26, 12.2], [26.8, 16]], WP.hat);
    // 帽子の影
    poly(g, [[22.6, 2.2], [25.2, 1.3], [28.2, 2.4], [29.0, 4.4], [27, 6.2], [25, 5.8], [25.4, 9], [26.4, 12.6], [26.8, 16], [24.8, 16], [22.8, 8.5]], WP.hatD);
    // ハイライト
    poly(g, [[12.4, 13.2], [16.2, 8.2], [19.8, 5.0], [22.6, 3.4], [21.4, 5.6], [18.8, 8.4], [16.6, 12.6], [15.4, 14.2]], WP.hatL);
    line(g, 15.2, 10.8, 17.4, 7.4, WP.hatH, 1);
    dot(g, 19.6, 5.2, WP.hatH);
    // 帽子の帯
    poly(g, [[11.2, 14.2], [25.8, 14.2], [26.4, 16.4], [10.6, 16.4]], WP.band);
    poly(g, [[11.4, 14.2], [17, 14.2], [16.4, 16.2], [10.9, 16.2]], WP.bandL);
    for (let x = 12; x < 25; x += 3) {
      px(g, x, 14.6 + (x % 2), 2, 1, WP.bandL);
    }
    px(g, 13, 14.4, 3, 1, WP.bandH);
    px(g, 20, 15.1, 2, 1, WP.bandH);
    // 帯の月飾り
    circleMoon(g, 18, 12.6, 3.2, WP.gold, WP.hat);
    px(g, 16, 11, 1, 2, WP.goldL);
    // 先端の星飾り（吊り下げ）
    const tx = 29 + sway, ty = 4;
    line(g, tx - 2, ty + 2, tx, ty + 5, WP.goldD, 1);
    star4(g, tx, ty + 8, 3, WP.gold, WP.goldL);
    dot(g, tx, ty + 8, WP.goldL);
    // 足元の影は描画側で別途
    return cv;
  }

  function circleMoon(g, cx, cy, r, c, cutColor) {
    ellipse(g, cx, cy, r, r, c);
    ellipse(g, cx + r * 0.62, cy - r * 0.15, r * 0.85, r * 0.9, cutColor);
  }

  function wizardUp(frame, casting) {
    const cv = makeCanvas(36, 44), g = ctxOf(cv);
    const stride = frame === 1 ? 1 : frame === 2 ? -1 : 0;
    // 後ろ頭（髪）
    ellipse(g, 18, 21.5, 8.6, 8.4, WP.hairD);
    ellipse(g, 18, 20.6, 7.6, 7.2, WP.hair);
    // 毛束のハイライト
    px(g, 13, 19, 2, 4, WP.hairL);
    px(g, 15, 24, 2, 2, WP.hairL);
    px(g, 22, 22, 2, 3, WP.hair);
    px(g, 18, 25, 2, 2, WP.hairD);
    px(g, 12, 24, 2, 3, WP.hairD);
    // ローブ（背面）
    poly(g, [[12, 24], [24, 24], [27.2, 38.6], [9, 38.6]], WP.robe);
    poly(g, [[12, 25], [14.5, 25], [13, 38.5], [10, 38.5]], WP.robeL);
    poly(g, [[20.5, 25], [24, 25], [26.3, 38.5], [22, 38.5]], WP.robeD);
    poly(g, [[9, 36.5], [27.2, 36.5], [27, 39], [24.5, 39], [23.5, 37.8], [21, 39], [18.5, 37.8], [16, 39], [13.5, 37.8], [11.5, 39], [9.2, 39]], WP.robe);
    for (let x = 10; x <= 26; x += 2) px(g, x, 37.2 + (x % 4 === 0 ? 1 : 0), 2, 1, WP.band);
    px(g, 9.6, 36.4, 17.2, 1, WP.band);
    // 背中の月の紋章
    circleMoon(g, 18, 32, 4.2, WP.gold, WP.robe);
    px(g, 17, 29, 1, 1, WP.goldL);
    star4(g, 13, 29, 1, WP.goldL, WP.goldL);
    star4(g, 23, 34, 1, WP.gold, WP.goldL);
    // ブーツ
    const lf = stride, rf = -stride;
    px(g, 11 + lf, 38, 5, 4, WP.boot);
    px(g, 19 + rf, 38, 5, 4, WP.boot);
    px(g, 10 + lf, 41, 6, 2, WP.bootD);
    px(g, 19 + rf, 41, 6, 2, WP.bootD);
    px(g, 12 + lf, 39, 2, 2, WP.bootL);
    px(g, 20 + rf, 39, 2, 2, WP.bootL);

    // ケープ
    poly(g, [[10, 24.5], [26, 24.5], [27.5, 30], [24.5, 31.5], [22, 30.2], [19.5, 31.8], [17, 30.2], [14.5, 31.8], [12, 30.2], [8.5, 30.5]], WP.cape);
    poly(g, [[10, 25], [14, 25], [12, 29.5], [9, 30]], WP.capeL);
    poly(g, [[22, 25], [26, 25], [27, 29.5], [24, 30.8]], WP.capeD);
    px(g, 17, 25, 2, 2, WP.gold);
    px(g, 17, 25, 1, 1, WP.goldL);

    // 杖
    if (casting) drawStaff(g, 5, 10, 40, true);
    else drawStaff(g, 5, 12, 42, false);
    // 持つ手
    px(g, 6, 28, 3, 3, WP.skin);
    px(g, 6, 28, 3, 1, WP.skinL);
    // 右腕
    poly(g, [[24, 26], [26.5, 27.5], [27, 32], [25, 33]], WP.robeD);
    px(g, 25, 32, 2, 2, WP.skin);

    // 帽子（後ろ姿）
    ellipse(g, 18, 16.6, 12.5, 4.6, WP.hatD);
    ellipse(g, 18, 16.2, 12.5, 4.3, WP.hat);
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * (1.08 + i * 0.06);
      px(g, 18 + Math.cos(a) * 11.4 - 0.5, 16.3 + Math.sin(a) * 3.6 - 0.5, 2, 1, WP.hatL);
    }
    const sway = frame === 1 ? -1 : frame === 2 ? 1 : 0;
    poly(g, [[10.5, 16], [12.8, 12.5], [15.2, 8.5], [18.5, 4.4], [22, 1.6], [25.2, 1.0], [28.2, 2.2], [29.2, 4.6], [27, 6.2], [24.8, 5.6], [24.8, 8.4], [26, 12.2], [26.8, 16]], WP.hat);
    poly(g, [[22.2, 2.4], [25.2, 1.3], [28.2, 2.4], [29.0, 4.4], [27, 6.2], [25, 5.8], [25.6, 9], [26.4, 12.6], [26.8, 16], [23.6, 16], [22.2, 9]], WP.hatD);
    poly(g, [[12.4, 13.2], [16.2, 8.2], [19.8, 5.0], [22.6, 3.4], [21.4, 5.6], [18.8, 8.4], [16.6, 12.6], [15.4, 14.2]], WP.hatL);
    line(g, 15.2, 10.8, 17.4, 7.4, WP.hatH, 1);
    // 帯
    poly(g, [[11.2, 14.2], [25.8, 14.2], [26.4, 16.4], [10.6, 16.4]], WP.band);
    poly(g, [[11.4, 14.2], [17, 14.2], [16.4, 16.2], [10.9, 16.2]], WP.bandL);
    for (let x = 12; x < 25; x += 3) px(g, x, 14.6 + (x % 2), 2, 1, WP.bandL);
    px(g, 13, 14.4, 3, 1, WP.bandH);
    // 帯の結び目（後ろ）
    poly(g, [[20, 14.2], [24, 15.2], [22, 18.8], [19.6, 17.8]], WP.band);
    px(g, 20, 14, 2, 2, WP.bandL);
    line(g, 21.5, 18, 22.5, 21, WP.band, 1);
    px(g, 22, 20, 2, 2, WP.bandL);
    // 星飾り
    const tx = 29 + sway, ty = 4;
    line(g, tx - 2, ty + 2, tx, ty + 5, WP.goldD, 1);
    star4(g, tx, ty + 8, 3, WP.gold, WP.goldL);
    dot(g, tx, ty + 8, WP.goldL);
    return cv;
  }

  function wizardSide(frame, casting) {
    const cv = makeCanvas(36, 44), g = ctxOf(cv);
    const stride = frame === 1 ? 1 : frame === 2 ? -1 : 0;
    // 後ろに流れる髪
    ellipse(g, 16, 22, 6.6, 7.8, WP.hairD);
    poly(g, [[10, 22], [14, 26], [12, 29], [8.5, 27], [9, 24]], WP.hair);
    // マントの後ろ裾
    poly(g, [[14, 24], [21, 24], [22, 34], [10, 40], [6.5, 38.5], [10, 33]], WP.capeD);
    poly(g, [[14, 25], [18, 25], [14, 35], [8, 39], [7, 37.5], [12, 32]], WP.cape);
    px(g, 8, 37, 4, 1, WP.capeL);
    // ローブ
    poly(g, [[13, 24], [22, 24], [24.6, 38.6], [9.2, 38.6], [11, 32]], WP.robe);
    poly(g, [[13, 25], [16, 25], [14, 38.5], [9.8, 38.5], [11.6, 32]], WP.robeL);
    poly(g, [[19, 25], [22, 25], [24, 38.5], [20.6, 38.5]], WP.robeD);
    // 裾
    poly(g, [[9.4, 37], [24.2, 37], [24.7, 39], [22, 39], [21, 37.8], [18.5, 39], [16, 37.8], [13.5, 39], [11.5, 37.8], [9.6, 39]], WP.robe);
    px(g, 9.6, 36.6, 14.4, 1, WP.band);
    for (let x = 10; x <= 23; x += 2) px(g, x, 37.4 + (x % 4 === 0 ? 1 : 0), 2, 1, WP.band);
    px(g, 11, 36, 1, 2, WP.bandL);
    // 金の飾り
    px(g, 17, 30, 2, 7, WP.goldD);
    px(g, 17, 30, 1, 7, WP.gold);
    // 星紋
    star4(g, 15, 33, 2, WP.goldL, WP.gold);
    // ブーツ
    const front = stride > 0 ? 2 : 0, back = stride < 0 ? -2 : 0;
    px(g, 16 + front, 38.5, 6, 3, WP.boot);
    px(g, 17 + front, 38.5, 5, 1, WP.bootL);
    px(g, 16 + front, 40.5, 6, 2, WP.bootD);
    px(g, 10 + stride + back, 39, 5, 3, WP.boot);
    px(g, 10 + stride + back, 41, 5, 1, WP.bootD);
    // 手前の靴のつま先
    px(g, 21 + front, 40.5, 2, 2, WP.boot);
    // ケープ
    poly(g, [[12.5, 24.5], [22.5, 24.5], [24, 29.2], [21, 31.4], [18, 30.2], [15, 31.6], [12.5, 30], [10.2, 30.8]], WP.cape);
    poly(g, [[13, 25], [18, 25], [16, 30], [13, 30]], WP.capeL);
    poly(g, [[20, 25], [22.5, 25], [23.6, 29.4], [21, 31]], WP.capeD);
    px(g, 12.5, 30, 4, 1, WP.capeH);
    px(g, 19.5, 25, 2, 2, WP.gold);
    dot(g, 19.5, 25, WP.goldL);
    // 頭（横顔）
    ellipse(g, 19.6, 22.2, 6.8, 7.6, WP.skin);
    // あごの陰
    px(g, 21, 28, 2, 1, WP.skinD);
    px(g, 24, 24, 1, 3, WP.skinD);
    // 横髪（手前）
    poly(g, [[12.8, 18.6], [19, 18.4], [18, 21], [16.6, 23], [15.4, 27], [12, 27.4], [11.4, 22]], WP.hair);
    poly(g, [[13.4, 19.4], [16.6, 19.2], [15, 22.4], [13.8, 25.6], [12.4, 25.6]], WP.hairL);
    // 横顔の目
    px(g, 22, 22, 2, 3, WP.eye);
    px(g, 22, 23, 2, 2, WP.iris);
    px(g, 22, 22, 1, 1, WP.white);
    px(g, 23, 24, 1, 1, WP.eye);
    px(g, 21, 21, 3, 1, WP.hairD);
    // 頬・口
    px(g, 23, 26, 2, 1, WP.blush);
    px(g, 24, 27, 1, 1, WP.mouth);
    // 鼻
    px(g, 26, 23.4, 1, 2, WP.skin);
    px(g, 25, 23.4, 1, 1, WP.skinL);

    // 杖（手前）
    if (casting) drawStaff(g, 28, 10, 40, true);
    else drawStaff(g, 28, 12, 42, false);
    // 手前の腕
    poly(g, [[18, 26], [22, 27.6], [26, 29], [26, 31], [22, 30.6], [17.5, 29]], WP.robeL);
    px(g, 25, 28, 3, 3, WP.skin);
    px(g, 25, 28, 3, 1, WP.skinL);
    px(g, 26, 29, 2, 2, WP.skin);

    // 帽子（つば）
    ellipse(g, 18.4, 16.4, 12, 4.2, WP.hatD);
    ellipse(g, 18.4, 15.8, 12, 3.9, WP.hat);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (1.12 + i * 0.07);
      px(g, 18.4 + Math.cos(a) * 10.8 - 0.5, 15.8 + Math.sin(a) * 3.3 - 0.5, 2, 1, WP.hatL);
    }
    // 円錐（後ろへしなる）
    const sway = frame === 1 ? -1 : frame === 2 ? 1 : 0;
    poly(g, [[9.8, 16], [12, 11.8], [14.8, 7.8], [18.2, 4.4], [21.4, 2.2], [19.4, 3.6], [16.6, 6.6], [12.8, 11.4], [13.8, 13.4], [18.6, 12.4], [25.8, 15.6], [26.2, 16]], WP.hat);
    // 円錐のポリゴンを正しく描く（上から後ろへ曲がる）
    poly(g, [[10.2, 15.4], [11.6, 11.2], [14.6, 7.2], [18.4, 3.8], [21.8, 1.6], [22.6, 3.2], [20.4, 4.8], [17.6, 7.4], [15.2, 11.2], [16.4, 13.4], [25.6, 15.4], [26.2, 16.4], [10.4, 16.4]], WP.hat);
    poly(g, [[18.4, 4.0], [21.8, 1.8], [22.4, 3.2], [20.4, 4.8], [17.6, 7.4], [15.4, 11.2], [16.4, 13.4], [25.4, 15.4], [25.8, 16.2], [22, 16.2], [18.2, 13.2], [17, 8.8]], WP.hatD);
    poly(g, [[11.6, 12.2], [14.4, 8.4], [17.6, 5.4], [19.4, 4.4], [17.4, 6.8], [14.8, 10.2], [13.6, 13.2]], WP.hatL);
    px(g, 15.4, 8.4, 2, 1, WP.hatH);
    px(g, 18.6, 5.2, 2, 1, WP.hatH);
    // 帯
    poly(g, [[10.8, 14.2], [26, 14.2], [26.6, 16.4], [10.4, 16.4]], WP.band);
    poly(g, [[11.2, 14.2], [16.4, 14.2], [16, 16.2], [10.6, 16.2]], WP.bandL);
    for (let x = 12; x < 25; x += 3) px(g, x, 14.6 + (x % 2), 2, 1, WP.bandL);
    // 帯の星
    star4(g, 19, 13.4, 2, WP.gold, WP.goldL);
    // 星飾り（後ろ）
    const tx = 22 + sway, ty = 1;
    line(g, tx - 2, ty + 2, tx - 1, ty + 5, WP.goldD, 1);
    star4(g, tx - 1, ty + 8, 3, WP.gold, WP.goldL);
    return cv;
  }

  /* ============================================================= 魔物たち */
  const EP = {
    out: '#080b1e',
    slimeD: '#162b63', slime: '#2849a0', slimeL: '#3f73d4', slimeH: '#7fa9ff', slimeHH: '#c3dcff',
    slimeEye: '#f7fbff', slimePupil: '#101a3d', slimeBlush: '#ff8fa8', slimeMoon: '#ffe08a',
    batD: '#24143f', bat: '#3b2466', batL: '#5a3b91', batH: '#8663c4', batEye: '#ffd166', batWingD: '#2a1949', batWing: '#4b2f7c',
    wispOuter: '#1b7d9c', wisp: '#35c3d8', wispL: '#8ff4f4', wispH: '#e8ffff', wispEye: '#0c3149',
    wolfD: '#1c1a48', wolf: '#2b2d70', wolfL: '#474aa0', wolfH: '#7a7fd6', wolfEye: '#8af4ff', wolfFang: '#e8e6ff',
    thornD: '#14352e', thorn: '#20573d', thornL: '#358a53', thornH: '#6ac477', thornSpike: '#3a2048', thornSpikeL: '#773c7e', thornEye: '#ffbe5a',
    wraithD: '#140e30', wraith: '#241b52', wraithL: '#3d2f7e', wraithH: '#8671d6', wraithEye: '#e9c8ff', wraithGlow: '#b48cff',
    treantD: '#2a2036', treant: '#45324e', treantL: '#6d4f68', treantH: '#a17a91', treantEye: '#ffbe5a', treantMoss: '#2a7059', treantMossL: '#62c18a',
    bossCloakD: '#0e0a24', bossCloak: '#1b1345', bossCloakL: '#2c1f6b', bossCloakH: '#4a36a8',
    bossMask: '#b9b0e6', bossMaskD: '#6e63a8', bossMaskL: '#e8e2ff', bossEye: '#ff86de', bossCore: '#ff5fd2', bossCoreL: '#ffd0f4',
    bossGold: '#d8ab54', bossGoldD: '#8a5f26', bossHorn: '#251b50', bossHornL: '#5d4aa8', bossHornH: '#a58aff',
  };

  function slime(frame) {
    const cv = makeCanvas(24, 20), g = ctxOf(cv);
    const squish = frame ? 1 : 0;
    const cy = 13 - (frame ? -1 : 0);
    ellipse(g, 12, 14, 8.4 + squish * 0.6, 6.2 - squish * 1.1, EP.slimeD);
    ellipse(g, 12, 13.4, 7.6 + squish * 0.7, 5.8 - squish * 1.1, EP.slime);
    ellipse(g, 11.5, 12.6, 6.2 + squish * 0.5, 4.5 - squish * 0.9, EP.slimeL);
    // ハイライト
    ellipse(g, 9.2, 10.6, 2.3, 1.5, EP.slimeH);
    px(g, 8, 9.5, 2, 1, EP.slimeHH);
    // 底面の影
    ellipse(g, 12, 16.6, 6.5, 1.6, EP.slimeD);
    // 月の紋
    circleMoon(g, 15.5, 10.4, 1.8, EP.slimeMoon, EP.slimeL);
    // 目
    px(g, 8, 11.2, 3, 3, EP.slimeEye);
    px(g, 14, 11.2, 3, 3, EP.slimeEye);
    px(g, 9, 12, 2, 2, EP.slimePupil);
    px(g, 15, 12, 2, 2, EP.slimePupil);
    dot(g, 9, 12, EP.slimeHH); dot(g, 15, 12, EP.slimeHH);
    // ほお
    px(g, 6.5, 14.2, 2, 1, EP.slimeBlush);
    px(g, 16.6, 14.2, 2, 1, EP.slimeBlush);
    // 口
    px(g, 11.4, 15, 2, 1, EP.slimeD);
    return cv;
  }

  function bat(frame) {
    const cv = makeCanvas(28, 20), g = ctxOf(cv);
    const cx = 14, cy = 10;
    const up = frame === 0 ? -1 : frame === 1 ? 0 : 1;
    function wing(side) {
      // side: -1 left, +1 right
      const s = side;
      if (frame === 0) {
        poly(g, [[cx + s * 2, 9], [cx + s * 8, 5 + up * 1], [cx + s * 12.5, 2], [cx + s * 12, 8], [cx + s * 9, 8.4], [cx + s * 11, 11.8], [cx + s * 6, 10.6], [cx + s * 3, 12]], EP.batWingD);
        poly(g, [[cx + s * 3, 9], [cx + s * 8, 5.4], [cx + s * 11.6, 3.4], [cx + s * 11, 7.4], [cx + s * 8, 8], [cx + s * 9, 10.4], [cx + s * 5.4, 10]], EP.batWing);
        line(g, cx + s * 3, 9, cx + s * 11.5, 3.4, EP.batL, 1);
        line(g, cx + s * 3, 9.2, cx + s * 9, 10.4, EP.batL, 1);
      } else if (frame === 1) {
        poly(g, [[cx + s * 2, 9], [cx + s * 9, 8], [cx + s * 13.5, 7.2], [cx + s * 11.4, 11.2], [cx + s * 8, 10.2], [cx + s * 9, 13.6], [cx + s * 5.4, 11.4], [cx + s * 3, 12.4]], EP.batWingD);
        poly(g, [[cx + s * 3, 9.2], [cx + s * 9, 8.4], [cx + s * 12.6, 7.8], [cx + s * 10.8, 10.6], [cx + s * 8, 9.8], [cx + s * 8.4, 12.2], [cx + s * 5.4, 10.8]], EP.batWing);
        line(g, cx + s * 3, 9.2, cx + s * 12.6, 7.8, EP.batL, 1);
      } else {
        poly(g, [[cx + s * 2, 9], [cx + s * 8, 10.6], [cx + s * 12, 11.6], [cx + s * 10.4, 14.2], [cx + s * 7.4, 12.6], [cx + s * 8, 16], [cx + s * 4.8, 13.2], [cx + s * 2.4, 13]], EP.batWingD);
        poly(g, [[cx + s * 3, 9.6], [cx + s * 8, 10.8], [cx + s * 11.2, 11.8], [cx + s * 9.6, 13.4], [cx + s * 7.2, 12], [cx + s * 6.6, 14.4], [cx + s * 4.6, 12.4]], EP.batWing);
        line(g, cx + s * 3, 9.6, cx + s * 11.2, 11.8, EP.batL, 1);
      }
    }
    wing(-1); wing(1);
    // 耳
    poly(g, [[cx - 4, 6], [cx - 5.5, 1.8], [cx - 2, 4.4]], EP.bat);
    poly(g, [[cx + 4, 6], [cx + 5.5, 1.8], [cx + 2, 4.4]], EP.bat);
    px(g, cx - 5, 3, 1, 2, EP.batL);
    px(g, cx + 4, 3, 1, 2, EP.batL);
    // 体
    ellipse(g, cx, cy + 0.6, 4.2, 4.8, EP.bat);
    ellipse(g, cx, cy + 1.6, 2.8, 3.2, EP.batL);
    px(g, cx - 2, cy - 2, 2, 2, EP.batH);
    // 目
    px(g, cx - 2, cy, 2, 2, EP.batEye);
    px(g, cx + 1, cy, 2, 2, EP.batEye);
    dot(g, cx - 1, cy + 1, EP.batD); dot(g, cx + 1, cy + 1, EP.batD);
    // 牙
    dot(g, cx - 1, cy + 3, EP.batFang); dot(g, cx + 1, cy + 3, EP.batFang);
    // 足
    px(g, cx - 2, cy + 5, 1, 2, EP.batD);
    px(g, cx + 2, cy + 5, 1, 2, EP.batD);
    return cv;
  }

  function wisp(frame) {
    const cv = makeCanvas(18, 22), g = ctxOf(cv);
    const f = frame || 0;
    const sway = f === 1 ? -1 : f === 2 ? 1 : 0;
    // 外炎
    ellipse(g, 9 + sway, 13, 5.2, 6.4, EP.wispOuter);
    poly(g, [[5 + sway, 11], [4 + sway * 2, 5], [8 + sway, 8], [8 + sway * 2, 2], [11, 7], [14 + sway, 3], [14 + sway, 10]], EP.wispOuter);
    // 中炎
    ellipse(g, 9 + sway, 13.4, 3.8, 4.8, EP.wisp);
    poly(g, [[7 + sway, 11], [7 + sway * 2, 6], [9 + sway * 2, 3 + f], [11, 7], [12 + sway, 11]], EP.wisp);
    // 芯
    ellipse(g, 9 + sway * 0.5, 12.4, 2.2, 3, EP.wispL);
    ellipse(g, 9, 13, 1.2, 1.8, EP.wispH);
    // 顔（すっとぼけた目）
    px(g, 7 + sway, 12, 2, 3, EP.wispEye);
    px(g, 11 + sway, 12, 2, 3, EP.wispEye);
    dot(g, 7 + sway, 12, EP.wispH); dot(g, 11 + sway, 12, EP.wispH);
    // 舌先
    poly(g, [[6, 18], [9, 20.5], [12, 18], [10, 18.8], [9, 17.8], [8, 19]], EP.wispL);
    px(g, 8, 19, 2, 1, EP.wisp);
    return cv;
  }

  function wolf(frame) {
    const cv = makeCanvas(32, 26), g = ctxOf(cv);
    const f = frame || 0;
    // 尾
    poly(g, [[6, 12], [1.5, 7 + f], [2.5, 12 + f], [6, 16]], EP.wolfD);
    poly(g, [[5, 12.6], [2.6, 8.6 + f], [3.4, 12 + f], [6, 14.4]], EP.wolf);
    // 胴
    ellipse(g, 13, 14.6, 8.2, 5.2, EP.wolfD);
    ellipse(g, 13, 13.8, 7.6, 4.8, EP.wolf);
    ellipse(g, 13.4, 12.6, 6, 2.4, EP.wolfL);
    // 背中の毛並み
    poly(g, [[7, 10.5], [9, 8.6], [10.4, 10], [12, 8.2], [13.6, 9.8], [15.4, 8.4], [17, 10]], EP.wolfL);
    px(g, 9, 10, 2, 1, EP.wolfH);
    px(g, 13, 9.6, 2, 1, EP.wolfH);
    // 脚
    const a = f ? 2 : 0, b = f ? 0 : 2;
    px(g, 8 + a, 17, 3, 6, EP.wolfD); px(g, 8 + a, 17, 2, 4, EP.wolf);
    px(g, 17 - a, 17, 3, 6, EP.wolfD); px(g, 17 - a, 17, 2, 4, EP.wolf);
    px(g, 12 + b, 18, 3, 5, EP.wolfD); px(g, 12 + b, 18, 2, 3, EP.wolf);
    px(g, 21 - b, 18, 3, 5, EP.wolfD); px(g, 21 - b, 18, 2, 3, EP.wolf);
    // 足先
    px(g, 7 + a, 22, 4, 2, EP.wolfD); px(g, 16 - a, 22, 4, 2, EP.wolfD);
    // 首・頭
    ellipse(g, 22, 11.4, 5.8, 5.2, EP.wolf);
    ellipse(g, 22, 10.6, 4.8, 4.2, EP.wolfL);
    // 耳
    poly(g, [[19, 7.6], [18.4, 2.4], [22, 5.6]], EP.wolfD);
    poly(g, [[22.4, 6], [24.6, 2], [26, 7.2]], EP.wolf);
    px(g, 19.6, 3.4, 1, 2, EP.wolfH);
    px(g, 24, 3.4, 1, 2, EP.wolfH);
    // マズル
    poly(g, [[24, 11], [29.4, 12], [31, 14.6], [28.4, 16], [24, 15.6]], EP.wolfL);
    px(g, 29, 13, 2, 1, EP.wolfD);
    px(g, 26, 15, 3, 1, EP.wolfD);
    // 目
    px(g, 23.4, 9.6, 3, 2, EP.wolfEye);
    px(g, 24.4, 10.4, 2, 1, EP.wolfD);
    dot(g, 23.4, 9.6, EP.wolfH);
    // 牙
    px(g, 27, 15.6, 1, 2, EP.wolfFang);
    px(g, 25, 15.6, 1, 1, EP.wolfFang);
    // 胸の毛
    poly(g, [[19, 15], [21, 18], [22.4, 16], [24, 18.4], [25, 15.6]], EP.wolfL);
    // 首輪（紫の呪い）
    line(g, 18.4, 13.4, 21, 16.6, EP.bossHornL, 1);
    return cv;
  }

  function thornImp(frame) {
    const cv = makeCanvas(26, 30), g = ctxOf(cv);
    const f = frame || 0;
    const bob = f ? 1 : 0;
    // 背中のツタ
    line(g, 7, 18 + bob, 3, 11 + bob, EP.thornSpike, 2);
    line(g, 4, 12 + bob, 2, 8 + bob, EP.thornSpikeL, 1);
    line(g, 19, 18 + bob, 23, 12 + bob, EP.thornSpike, 2);
    line(g, 22, 13 + bob, 24, 8 + bob, EP.thornSpikeL, 1);
    line(g, 12, 8 + bob, 10, 2 + bob, EP.thornSpike, 2);
    line(g, 11, 4 + bob, 8, 1 + bob, EP.thornSpikeL, 1);
    line(g, 14, 8 + bob, 17, 3 + bob, EP.thornSpike, 2);
    // 体
    ellipse(g, 13, 18 + bob, 7.6, 7.6, EP.thornD);
    ellipse(g, 13, 17.2 + bob, 7, 6.8, EP.thorn);
    ellipse(g, 13, 16 + bob, 5.2, 4.6, EP.thornL);
    // トゲ
    line(g, 6, 15 + bob, 3, 15 + bob, EP.thornSpike, 1);
    line(g, 20, 15 + bob, 23, 15 + bob, EP.thornSpike, 1);
    line(g, 7, 21 + bob, 4, 23 + bob, EP.thornSpikeL, 1);
    line(g, 19, 21 + bob, 22, 23 + bob, EP.thornSpikeL, 1);
    // 苔ハイライト
    px(g, 8, 11 + bob, 3, 1, EP.thornH);
    px(g, 15, 10.4 + bob, 2, 1, EP.thornH);
    px(g, 9, 13 + bob, 1, 2, EP.thornH);
    // 顔（切り株のような目）
    px(g, 8, 15 + bob, 3, 2, EP.thornEye);
    px(g, 15, 15 + bob, 3, 2, EP.thornEye);
    px(g, 9, 16 + bob, 1, 1, EP.thornD);
    px(g, 16, 16 + bob, 1, 1, EP.thornD);
    // 口（ギザギザ）
    px(g, 10, 20 + bob, 6, 2, EP.thornD);
    px(g, 11, 20 + bob, 1, 1, EP.thornEye);
    px(g, 13, 20 + bob, 1, 1, EP.thornEye);
    px(g, 15, 20 + bob, 1, 1, EP.thornEye);
    // 足
    px(g, 8, 24 + bob, 4, 4, EP.thornD);
    px(g, 14, 24 + bob, 4, 4, EP.thornD);
    px(g, 7, 27 + bob, 5, 2, EP.thorn);
    px(g, 14, 27 + bob, 5, 2, EP.thorn);
    // 手
    px(g, 3, 19 + bob, 3, 3, EP.thorn);
    px(g, 21, 19 + bob, 3, 3, EP.thorn);
    dot(g, 3, 19 + bob, EP.thornH); dot(g, 23, 19 + bob, EP.thornH);
    return cv;
  }

  function wraith(frame) {
    const cv = makeCanvas(26, 34), g = ctxOf(cv);
    const f = frame || 0;
    const sway = f ? 1 : -1;
    // 後ろの霧
    ellipse(g, 13 - sway, 25, 7.5, 5.6, EP.wraithD);
    // フード・胴
    poly(g, [[13, 3], [19, 7], [21, 15], [22, 24], [24 + sway, 29], [20, 27.6], [18, 31 + (f ? 1 : 0)], [15.4, 27.4], [13, 31], [10.2, 27.4], [8, 30 + (f ? 0 : 1)], [6, 27.6], [2 - sway, 29], [4.6, 23], [6, 15], [8, 7]], EP.wraith);
    poly(g, [[13, 4], [17.6, 7.4], [19, 14], [15.6, 12], [10, 14], [8.4, 8.2]], EP.wraithL);
    poly(g, [[13, 5], [15.4, 8], [16, 12], [13, 14.6], [10, 12], [10.8, 8]], EP.wraithD);
    // フードの縁
    line(g, 7.4, 8, 6, 16, EP.wraithH, 1);
    line(g, 19, 8, 20.4, 16, EP.wraithL, 1);
    // 目
    px(g, 10.2, 11, 2.6, 2, EP.wraithEye);
    px(g, 14.8, 11, 2.6, 2, EP.wraithEye);
    dot(g, 11.4, 12, EP.wraithD); dot(g, 16, 12, EP.wraithD);
    px(g, 11, 9.6, 1, 1, EP.wraithH);
    px(g, 15.5, 9.6, 1, 1, EP.wraithH);
    // 口の裂け目
    px(g, 12, 16, 3, 1, EP.wraithD);
    dot(g, 13, 15.4, EP.wraithEye);
    // 袖と手
    poly(g, [[6, 16], [2.6, 20], [4, 24], [7, 22]], EP.wraith);
    poly(g, [[20, 16], [23.4, 20], [22, 24], [19, 22]], EP.wraith);
    px(g, 3, 22, 2, 2, EP.wraithH);
    px(g, 21, 22, 2, 2, EP.wraithH);
    // 裾の光
    px(g, 8, 29 + (f ? 0 : 1), 2, 1, EP.wraithH);
    px(g, 18, 29, 2, 1, EP.wraithL);
    px(g, 13, 29.4, 2, 1, EP.wraithH);
    // 胸のランタン
    px(g, 12, 19, 3, 3, EP.wraithGlow);
    px(g, 13, 20, 1, 1, EP.wraithEye);
    return cv;
  }

  function treant(frame) {
    const cv = makeCanvas(42, 48), g = ctxOf(cv);
    const f = frame || 0;
    // 根
    poly(g, [[14, 40], [6, 44], [2, 44], [8, 39], [11, 36]], EP.treantD);
    poly(g, [[28, 40], [36, 44], [40, 44], [34, 39], [31, 36]], EP.treantD);
    poly(g, [[16, 41], [11, 46], [15, 46], [19, 42]], EP.treant);
    poly(g, [[26, 41], [31, 46], [27, 46], [23, 42]], EP.treant);
    // 幹
    poly(g, [[14, 12], [28, 12], [31, 30], [28, 42], [14, 42], [11, 30]], EP.treantD);
    poly(g, [[15, 12], [25, 12], [27.6, 30], [25, 41], [15, 41], [12.6, 30]], EP.treant);
    // 樹皮のハイライト・筋
    poly(g, [[15, 15], [18, 15], [16.6, 32], [14, 30]], EP.treantL);
    line(g, 22, 17, 24, 28, EP.treantD, 1);
    line(g, 19, 29, 21, 39, EP.treantD, 1);
    line(g, 13.6, 26, 16, 23, EP.treantD, 1);
    px(g, 16, 20, 1, 4, EP.treantH);
    px(g, 18.6, 15, 2, 2, EP.treantH);
    // 苔
    ellipse(g, 15, 35, 3.6, 2, EP.treantMoss);
    ellipse(g, 24, 37, 3.2, 2, EP.treantMoss);
    px(g, 14, 34, 3, 1, EP.treantMossL);
    px(g, 23, 36, 2, 1, EP.treantMossL);
    px(g, 27, 22, 1, 4, EP.treantMoss);
    // 顔
    ellipse(g, 20, 24, 5.2, 4.4, EP.treantD);
    px(g, 17, 23, 3, 2, EP.treantEye);
    px(g, 22, 23, 3, 2, EP.treantEye);
    px(g, 18, 24, 1, 1, EP.treantD);
    px(g, 23, 24, 1, 1, EP.treantD);
    px(g, 18, 28, 5, 2, EP.treantD);
    px(g, 19, 28, 1, 1, EP.treantEye);
    px(g, 21, 28, 1, 1, EP.treantEye);
    // 腕（枝）
    const arm = f ? 1 : 0;
    poly(g, [[13, 17], [8, 14 + arm], [4, 11 + arm], [2, 13 + arm], [6, 18 + arm], [11, 22]], EP.treantD);
    poly(g, [[12.4, 18], [8, 15.6 + arm], [4.4, 13 + arm], [5, 17 + arm], [10, 21]], EP.treant);
    line(g, 5, 13 + arm, 2, 8 + arm, EP.treant, 2);
    line(g, 3, 10 + arm, 0.5, 8 + arm, EP.treantL, 1);
    poly(g, [[29, 17], [34, 14 - arm], [39, 11 - arm], [41, 13 - arm], [36, 18 - arm], [31, 22]], EP.treantD);
    poly(g, [[29.6, 18], [34, 15.6 - arm], [38.6, 13 - arm], [37, 17 - arm], [32, 21]], EP.treant);
    line(g, 37, 13 - arm, 40, 8 - arm, EP.treant, 2);
    line(g, 39, 10 - arm, 41.4, 8 - arm, EP.treantL, 1);
    // 葉の冠
    ellipse(g, 20, 8, 10, 6.2, '#0f3342');
    ellipse(g, 14, 7, 5.6, 4.4, '#154854');
    ellipse(g, 26, 7.4, 5.6, 4.2, '#123d4e');
    ellipse(g, 20, 5.4, 6, 4.2, '#1c5d63');
    ellipse(g, 16, 4.8, 4, 2.8, '#267a72');
    ellipse(g, 23.6, 4.4, 3.4, 2.4, '#328d7c');
    px(g, 13, 4, 3, 1, '#59c09f');
    px(g, 21, 3, 3, 1, '#59c09f');
    px(g, 26, 5, 2, 1, '#46a88e');
    // 葉の赤い実
    px(g, 31, 9, 2, 2, '#ffbf5e');
    px(g, 8, 10, 2, 2, '#ff8f7a');
    px(g, 22, 10, 1, 1, '#ffe08a');
    // 肩のキノコ
    px(g, 27, 15, 3, 2, EP.treantMossL);
    px(g, 28, 13, 2, 2, '#8ff4dc');
    px(g, 28, 13, 1, 1, '#e8ffff');
    // 光る目
    dot(g, 18.4, 23, '#fff1b0'); dot(g, 23.4, 23, '#fff1b0');
    return cv;
  }

  function bossNox(frame) {
    const cv = makeCanvas(80, 88), g = ctxOf(cv);
    const f = frame || 0;
    const sway = f === 0 ? -1 : f === 1 ? 1 : 0;
    const cx = 40;
    // ---- 後光（背後に薄い紫のオーラは加算グローで描く） ----
    // ---- マントの後ろ / 裾 ----
    const hem = (f === 1 ? 2 : 0);
    poly(g, [[cx - 22, 34], [cx + 22, 34], [cx + 31, 60], [cx + 30, 72], [cx + 25, 68], [cx + 22 + sway, 82 + hem], [cx + 17, 74], [cx + 12 + sway, 84 + hem], [cx + 7, 74], [cx + 2, 82 + hem], [cx - 4, 74], [cx - 9 + sway, 85 + hem], [cx - 14, 74], [cx - 19, 82 + hem], [cx - 23 + sway, 70], [cx - 24, 74], [cx - 31, 72], [cx - 30, 60]], EP.bossCloakD);
    poly(g, [[cx - 19, 36], [cx + 19, 36], [cx + 27, 60], [cx + 26, 72], [cx + 20, 67], [cx + 17 + sway, 78 + hem], [cx + 11, 69], [cx + 6 + sway, 80 + hem], [cx, 69], [cx - 6, 79 + hem], [cx - 12, 69], [cx - 17 + sway, 80 + hem], [cx - 22, 67], [cx - 27, 71], [cx - 28, 60]], EP.bossCloak);
    // マントのひだ（明るい面）
    poly(g, [[cx - 16, 38], [cx + 2, 38], [cx + 4, 62], [cx - 2, 76 + hem], [cx - 12, 69], [cx - 20, 61]], EP.bossCloakL);
    poly(g, [[cx - 10, 42], [cx - 2, 42], [cx - 3, 64], [cx - 8, 69], [cx - 14, 60]], EP.bossCloakH);
    // 裾の内側の光
    poly(g, [[cx - 15, 72], [cx - 9, 78 + hem], [cx - 12, 68], [cx - 20, 64]], EP.bossCloakH);
    poly(g, [[cx + 12, 69], [cx + 17, 78 + hem], [cx + 21, 68], [cx + 25, 65]], EP.bossCloakL);
    // 裾の星屑
    px(g, cx - 21, 65, 2, 1, EP.bossHornH);
    px(g, cx + 20, 63, 2, 1, EP.bossHornH);
    px(g, cx + 7, 74, 1, 1, EP.bossHornH);
    px(g, cx - 13, 75, 1, 1, EP.bossHornH);

    // ---- 腕・袖 ----
    poly(g, [[cx - 19, 36], [cx - 27, 40], [cx - 34, 52], [cx - 32, 60], [cx - 26, 58], [cx - 22, 48]], EP.bossCloak);
    poly(g, [[cx + 19, 36], [cx + 27, 40], [cx + 34, 52], [cx + 32, 60], [cx + 26, 58], [cx + 22, 48]], EP.bossCloak);
    poly(g, [[cx - 24, 42], [cx - 30, 47], [cx - 30, 55], [cx - 26, 54]], EP.bossCloakL);
    poly(g, [[cx + 24, 42], [cx + 30, 47], [cx + 30, 55], [cx + 26, 54]], EP.bossCloakL);
    // 手（長い指）
    function hand(hx, hy, dir) {
      ellipse(g, hx, hy, 4.2, 3.2, EP.bossMaskD);
      ellipse(g, hx, hy - 0.6, 3.2, 2.4, EP.bossMask);
      line(g, hx + dir * 2, hy + 1, hx + dir * 6, hy + 5, EP.bossMask, 1);
      line(g, hx + dir * 1, hy + 2, hx + dir * 3, hy + 7, EP.bossMask, 1);
      line(g, hx - dir * 1.4, hy + 1, hx - dir * 2.6, hy + 6, EP.bossMaskD, 1);
      px(g, hx - dir * 2, hy + 5, 2, 2, EP.bossMask);
    }
    hand(cx - 31, 59, -1);
    hand(cx + 31, 59, 1);
    // 手のひらの魔光
    px(g, cx - 32, 60, 2, 2, EP.bossCore);
    px(g, cx + 31, 60, 2, 2, EP.bossCore);

    // ---- 体内の螺旋・コア ----
    ellipse(g, cx, 51, 10, 12, EP.bossCloakD);
    ellipse(g, cx, 51, 7.6, 9.4, EP.bossCloakL);
    // 胸の魔核（脈動）
    const pulse = f === 2 ? 1 : 0;
    ellipse(g, cx, 50, 5.2 + pulse * 0.6, 6 + pulse * 0.6, EP.bossCore);
    ellipse(g, cx, 50, 3.2 + pulse * 0.4, 4 + pulse * 0.4, EP.bossCoreL);
    ellipse(g, cx, 50, 1.4, 2, '#fff5fd');
    // コアへ伸びる呪いの線
    line(g, cx - 5, 45, cx - 10, 40, EP.bossHornH, 1);
    line(g, cx + 5, 45, cx + 10, 40, EP.bossHornH, 1);
    line(g, cx - 4, 56, cx - 10, 60, EP.bossCore, 1);
    line(g, cx + 4, 56, cx + 10, 60, EP.bossCore, 1);
    px(g, cx - 11, 39, 2, 2, EP.bossCoreL);
    px(g, cx + 10, 39, 2, 2, EP.bossCoreL);

    // ---- 肩の月飾り ----
    ellipse(g, cx - 21, 39, 5.4, 3.6, EP.bossGoldD);
    ellipse(g, cx - 21, 38.4, 4.6, 3, EP.bossGold);
    px(g, cx - 23, 37, 2, 2, EP.bossGoldD);
    ellipse(g, cx + 21, 39, 5.4, 3.6, EP.bossGoldD);
    ellipse(g, cx + 21, 38.4, 4.6, 3, EP.bossGold);
    px(g, cx + 21, 37, 2, 2, EP.bossGoldD);
    circleMoon(g, cx - 21, 38, 2.8, EP.bossCloak, EP.bossGold);
    circleMoon(g, cx + 21, 38, 2.8, EP.bossCloak, EP.bossGold);

    // ---- 頭（仮面） ----
    // 首
    poly(g, [[cx - 5, 30], [cx + 5, 30], [cx + 6, 38], [cx - 6, 38]], EP.bossCloakD);
    // 仮面の輪郭（縦長の能面）
    ellipse(g, cx, 23, 10.2, 11.6, EP.bossMaskD);
    ellipse(g, cx, 22.4, 8.6, 10.2, EP.bossMask);
    ellipse(g, cx - 2, 20, 5.6, 7, EP.bossMaskL);
    // あご
    poly(g, [[cx - 5, 30], [cx + 5, 30], [cx + 3, 35], [cx, 37], [cx - 3, 35]], EP.bossMaskD);
    poly(g, [[cx - 4, 30], [cx + 4, 30], [cx + 2, 34], [cx, 35.4], [cx - 2, 34]], EP.bossMask);
    // 額の第三の目
    ellipse(g, cx, 15.4, 2.4, 1.8, EP.bossGold);
    px(g, cx - 1, 14.6, 2, 2, EP.bossGoldD);
    px(g, cx, 15, 1, 1, '#fff4cf');
    // 目（吊り上がった紫の瞳）
    poly(g, [[cx - 8, 21], [cx - 2, 22], [cx - 3, 24.6], [cx - 7, 24]], EP.bossCloakD);
    poly(g, [[cx + 8, 21], [cx + 2, 22], [cx + 3, 24.6], [cx + 7, 24]], EP.bossCloakD);
    px(g, cx - 6, 22, 3, 2, EP.bossEye);
    px(g, cx + 4, 22, 3, 2, EP.bossEye);
    px(g, cx - 5, 22, 1, 1, '#fff2fc');
    px(g, cx + 5, 22, 1, 1, '#fff2fc');
    // 目の下の涙模様
    px(g, cx - 5, 25, 1, 2, EP.bossMaskD);
    px(g, cx + 5, 25, 1, 2, EP.bossMaskD);
    // 口（静かな微笑）
    px(g, cx - 3, 29, 6, 1, EP.bossCloakD);
    px(g, cx - 3, 29, 1, 1, EP.bossMaskD);
    px(g, cx + 2, 29, 1, 1, EP.bossMaskD);
    px(g, cx - 1, 30, 2, 1, EP.bossGoldD);

    // ---- 王冠・枝角（アントラー） ----
    // 中央の冠
    poly(g, [[cx - 7, 12], [cx - 8, 5], [cx - 4, 8.4], [cx, 3], [cx + 4, 8.4], [cx + 8, 5], [cx + 7, 12]], EP.bossHorn);
    poly(g, [[cx - 4, 11], [cx - 4.4, 7], [cx - 1.6, 9], [cx, 5.4], [cx + 1.6, 9], [cx + 4.4, 7], [cx + 4, 11]], EP.bossHornL);
    px(g, cx, 4, 2, 2, EP.bossGold);
    px(g, cx - 6, 6, 1, 3, EP.bossGold);
    px(g, cx + 5, 6, 1, 3, EP.bossGold);
    // 左右の枝角
    function antler(side) {
      const s = side;
      const baseX = cx + s * 8, baseY = 13;
      // 主枝
      line(g, baseX, baseY, cx + s * 17, 8, EP.bossHorn, 3);
      line(g, cx + s * 17, 8, cx + s * 24, 7, EP.bossHorn, 2);
      line(g, cx + s * 24, 7, cx + s * 31, 10, EP.bossHorn, 2);
      line(g, cx + s * 31, 10, cx + s * 36, 8, EP.bossHorn, 1);
      // 枝分かれ
      line(g, cx + s * 15, 9.6, cx + s * 16, 3, EP.bossHorn, 2);
      line(g, cx + s * 16, 3, cx + s * 20, 1, EP.bossHorn, 1);
      line(g, cx + s * 22, 7, cx + s * 24, 2, EP.bossHorn, 2);
      line(g, cx + s * 24, 2, cx + s * 27, 0.6, EP.bossHorn, 1);
      line(g, cx + s * 29, 9, cx + s * 33, 15, EP.bossHorn, 2);
      line(g, cx + s * 33, 15, cx + s * 38, 16, EP.bossHorn, 1);
      // ハイライト
      line(g, baseX + s, baseY - 1.6, cx + s * 16.6, 7.6, EP.bossHornL, 1);
      line(g, cx + s * 17, 6.4, cx + s * 23, 5.8, EP.bossHornL, 1);
      line(g, cx + s * 15.8, 8, cx + s * 16.4, 3.6, EP.bossHornL, 1);
      line(g, cx + s * 24, 1, cx + s * 25.6, 1, EP.bossHornL, 1);
      // 角の先の光
      px(g, cx + s * 36, 8 - (s > 0 ? 1 : 0), 2, 2, EP.bossHornH);
      px(g, cx + s * 20, 0, 2, 2, EP.bossHornH);
      px(g, cx + s * 27, 0, 2, 2, EP.bossCore);
      px(g, cx + s * 38, 16, 2, 2, EP.bossHornH);
      // 角のリング飾り
      px(g, cx + s * 20, 8, 2, 3, EP.bossGoldD);
      px(g, cx + s * 20, 8, 1, 2, EP.bossGold);
    }
    antler(-1); antler(1);

    // ---- 浮遊する呪いの結晶 ----
    diamond(g, cx - 25 + sway, 29, 2, 4, EP.bossCore);
    px(g, cx - 26 + sway, 28, 1, 2, EP.bossCoreL);
    diamond(g, cx + 25 - sway, 27, 2, 4, EP.bossCore);
    px(g, cx + 24 - sway, 26, 1, 2, EP.bossCoreL);
    // 星屑
    star4(g, cx - 35, 22, 2, EP.bossHornH, EP.bossHornL);
    star4(g, cx + 35, 33, 2, EP.bossHornH, EP.bossHornL);
    return cv;
  }

  /* ========================================================== アイテム・FX */
  function crystal(frame) {
    const cv = makeCanvas(14, 16), g = ctxOf(cv);
    const f = frame || 0;
    const squeeze = f === 1 ? 1 : 0;
    // 外枠
    diamond(g, 7, 8, 4 - squeeze * 0.4, 6.4, '#0f5c78');
    diamond(g, 7, 8, 3.2 - squeeze * 0.3, 5.4, '#27b7c9');
    diamond(g, 7, 8, 2.2, 4.2, '#6fe9ea');
    // 面の明暗
    poly(g, [[7, 3], [10, 8], [7, 13]], '#45d5dd');
    poly(g, [[7, 3], [4, 8], [7, 13]], '#9ffcfa');
    px(g, 6, 5, 2, 3, '#e8ffff');
    dot(g, 5, 9, '#d2ffff');
    // きらり
    if (f === 2) star4(g, 11, 4, 2, '#ffffff', '#bffcff');
    else dot(g, 10, 5, '#bffcff');
    return cv;
  }

  /* ---- 氷結：敵に張り付く氷の結晶・霜・雪紋（回収アイテムの菱形とは別意匠） ---- */
  function iceShard(g, bx, by, w, h, lean) {
    // 外郭（濃紺）
    poly(g, [[bx - w / 2, by], [bx - w / 2 + 1, by - h * 0.44], [bx + lean, by - h], [bx + w / 2 - 1, by - h * 0.42], [bx + w / 2, by]], '#0a2a49');
    // 本体（氷青）
    poly(g, [[bx - w / 2 + 1.2, by], [bx - w / 2 + 1.8, by - h * 0.40], [bx + lean, by - h + 2.4], [bx + w / 2 - 1.6, by - h * 0.38], [bx + w / 2 - 1.2, by]], '#4da8d6');
    // 左の明るい面
    poly(g, [[bx - w / 2 + 1.2, by - 0.5], [bx - w / 2 + 1.8, by - h * 0.40], [bx + lean, by - h + 2.4], [bx + lean - 0.7, by - 1.5]], '#8fdcf7');
    // 左端のハイライト面
    poly(g, [[bx - w / 2 + 2.3, by - 2], [bx - w / 2 + 2.6, by - h * 0.40], [bx + lean - 0.4, by - h + 3.6], [bx + lean - 1.1, by - 3.2]], '#d9f8ff');
    // 右の深い面
    poly(g, [[bx + lean, by - h + 2.4], [bx + w / 2 - 1.6, by - h * 0.38], [bx + w / 2 - 1.2, by - 0.5], [bx + lean + 0.5, by - 1]], '#2b79ae');
    // 白い反射
    px(g, Math.round(bx + lean - 1), Math.round(by - h * 0.66), 1, 2, '#ffffff');
    px(g, Math.round(bx - w * 0.12), Math.round(by - h * 0.30), 1, 1, '#e8fcff');
  }

  function iceCluster(frame) {
    const cv = makeCanvas(24, 22), g = ctxOf(cv);
    if (frame === 0) {
      iceShard(g, 7, 21, 6, 11, -2);
      iceShard(g, 17, 21, 6, 12, 2);
      iceShard(g, 12, 21, 7, 19, 0);
      px(g, 10, 7, 1, 3, '#ffffff'); dot(g, 12, 4, '#ffffff');
      dot(g, 6, 14, '#e8fcff'); dot(g, 18, 13, '#d4f5ff');
      px(g, 14, 12, 1, 2, '#c9f4ff');
    } else {
      iceShard(g, 9, 21, 6, 15, -3);
      iceShard(g, 15.5, 21, 6, 10, 2);
      poly(g, [[1, 19], [3.4, 15.5], [4.6, 21]], '#0a2a49');
      poly(g, [[1.8, 19.5], [3.4, 16.8], [4, 20.6]], '#8fdcf7');
      px(g, 6, 10, 1, 2, '#ffffff');
      px(g, 15, 15, 1, 2, '#e8fcff');
      dot(g, 20, 20, '#bdefff');
    }
    return cv;
  }

  function iceBit(frame) {
    const cv = makeCanvas(6, 8), g = ctxOf(cv);
    if (frame === 0) {
      poly(g, [[3, 0], [5, 4], [4, 7], [1, 6], [1, 3]], '#0a2a49');
      poly(g, [[3, 1.2], [4.2, 4.1], [3.5, 6.2], [1.8, 5.4], [1.8, 3.4]], '#8fdcf7');
      poly(g, [[3, 1.2], [3.1, 5], [1.8, 4.2]], '#d9f8ff');
      px(g, 3, 2, 1, 2, '#ffffff');
    } else {
      poly(g, [[2, 0], [5, 3], [4, 7], [1, 5]], '#0a2a49');
      poly(g, [[2.2, 1.4], [4.2, 3.4], [3.4, 6.2], [1.8, 4.7]], '#5bb8e2');
      poly(g, [[2.2, 1.4], [2.6, 4.8], [1.8, 4.4]], '#c9f4ff');
      px(g, 2, 3, 1, 1, '#ffffff');
    }
    return cv;
  }

  function frostFx() {
    const cv = makeCanvas(32, 32), g = ctxOf(cv);
    const cx = 16, cy = 16;
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 + Math.PI / 6;
      const x1 = cx + Math.cos(a) * 14, y1 = cy + Math.sin(a) * 14;
      line(g, cx, cy, x1, y1, '#7fd2f2', 1);
      const bx = cx + Math.cos(a) * 8, by = cy + Math.sin(a) * 8;
      for (const sg of [-1, 1]) {
        const b = a + sg * Math.PI / 3;
        line(g, bx, by, bx + Math.cos(b) * 4.6, by + Math.sin(b) * 4.6, '#b9f0ff', 1);
      }
      dot(g, Math.round(x1), Math.round(y1), '#f4feff');
      dot(g, Math.round(cx + Math.cos(a) * 11), Math.round(cy + Math.sin(a) * 11), '#ffffff');
    }
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      dot(g, Math.round(cx + Math.cos(a) * 5.4), Math.round(cy + Math.sin(a) * 5.4), '#9fe3fb');
    }
    diamond(g, cx, cy, 2, 3, '#d9f8ff');
    px(g, 15, 15, 2, 2, '#ffffff');
    return cv;
  }

  function frostPatch() {
    const cv = makeCanvas(32, 16), g = ctxOf(cv);
    const cx = 16, cy = 8;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 32; x++) {
        const dx = (x + 0.5 - cx) / 14.5, dy = (y + 0.5 - cy) / 6.4;
        const d = dx * dx + dy * dy;
        if (d <= 1 && d >= 0.58 && ((x + y) % 2 === 0 || d > 0.84)) dot(g, x, y, '#6fc9ee');
      }
    }
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 + Math.PI / 6;
      line(g, cx, cy, cx + Math.cos(a) * 11, cy + Math.sin(a) * 4.2, '#9fe3fb', 1);
      if (k % 2 === 0) {
        const bx = cx + Math.cos(a) * 6, by = cy + Math.sin(a) * 2.3;
        line(g, bx, by, bx + Math.cos(a + 0.9) * 3, by + Math.sin(a + 0.9) * 2, '#d3f6ff', 1);
      }
    }
    px(g, 15, 7, 2, 2, '#eafcff');
    dot(g, 10, 8, '#d3f6ff'); dot(g, 22, 8, '#d3f6ff');
    return cv;
  }

  function iceBadge() {
    const cv = makeCanvas(11, 11), g = ctxOf(cv);
    const cx = 5, cy = 5;
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 + Math.PI / 6;
      const x1 = cx + Math.cos(a) * 4.7, y1 = cy + Math.sin(a) * 4.7;
      line(g, cx, cy, x1, y1, '#0a2a49', 1);
      dot(g, Math.round(x1), Math.round(y1), '#0a2a49');
    }
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 + Math.PI / 6;
      const x1 = cx + Math.cos(a) * 4.1, y1 = cy + Math.sin(a) * 4.1;
      line(g, cx, cy, x1, y1, '#aeeeff', 1);
      if (k % 2 === 0) {
        const bx = cx + Math.cos(a) * 3, by = cy + Math.sin(a) * 3;
        const b1 = a + Math.PI / 3, b2 = a - Math.PI / 3;
        dot(g, Math.round(bx + Math.cos(b1) * 1.6), Math.round(by + Math.sin(b1) * 1.6), '#e3faff');
        dot(g, Math.round(bx + Math.cos(b2) * 1.6), Math.round(by + Math.sin(b2) * 1.6), '#e3faff');
      }
    }
    px(g, 4, 4, 3, 3, '#e3faff');
    dot(g, 5, 5, '#ffffff');
    return cv;
  }

  function heart(frame) {
    const cv = makeCanvas(14, 14), g = ctxOf(cv);
    const f = frame || 0;
    // 月のしずく形のハート
    ellipse(g, 5.2, 5.4, 3.4, 3.4, '#c93b62');
    ellipse(g, 9.4, 5.4, 3.4, 3.4, '#c93b62');
    poly(g, [[2.2, 7.4], [12.4, 7.4], [7.3, 13.2]], '#c93b62');
    ellipse(g, 5.2, 5.2, 2.8, 2.8, '#ff6d8d');
    ellipse(g, 9.4, 5.2, 2.8, 2.8, '#ff6d8d');
    poly(g, [[2.8, 7.4], [11.8, 7.4], [7.3, 12.2]], '#ff6d8d');
    px(g, 4, 4, 2, 2, '#ffd6de');
    px(g, 8, 4, 2, 1, '#ffb3c2');
    if (f) dot(g, 11, 3, '#fff2b6');
    return cv;
  }

  function fireball(frame) {
    const cv = makeCanvas(16, 16), g = ctxOf(cv);
    const f = frame || 0;
    // 尾（進行方向は描画側で回転できないので、中心の玉として描く）
    ellipse(g, 8, 8, 5.4, 5.0, '#c8461f');
    ellipse(g, 8, 8, 4.4, 4.2, '#f0782c');
    ellipse(g, 7.6, 7.6, 3.2, 3.0, '#ffb347');
    ellipse(g, 7.2, 7.2, 2.0, 1.8, '#ffe58f');
    px(g, 6, 6, 2, 2, '#fff8d6');
    // 炎の粒
    if (f === 0) { px(g, 2, 5, 2, 2, '#f0782c'); px(g, 12, 10, 2, 2, '#ffb347'); px(g, 4, 12, 1, 1, '#ffe58f'); }
    else { px(g, 3, 10, 2, 2, '#f0782c'); px(g, 11, 5, 2, 2, '#ffb347'); px(g, 12, 12, 1, 1, '#ffe58f'); }
    return cv;
  }

  function homingOrb(frame) {
    const cv = makeCanvas(16, 16), g = ctxOf(cv);
    const f = frame || 0;
    // 描画側で虹色に染めるため、白〜淡い青の星芒で描く
    poly(g, [[8, 0.8], [9.4, 5.4], [14, 8], [9.4, 10.6], [8, 15.2], [6.6, 10.6], [2, 8], [6.6, 5.4]], '#a9bce8');
    poly(g, [[8, 2.8], [9.1, 6.1], [12.6, 8], [9.1, 9.9], [8, 13.2], [6.9, 9.9], [3.4, 8], [6.9, 6.1]], '#e1ebff');
    ellipse(g, 8, 8, 2.5, 2.5, '#ffffff');
    px(g, 7, 7, 2, 2, '#ffffff');
    if (f === 0) {
      dot(g, 3, 3, '#ffffff'); dot(g, 13, 4, '#d3e2ff');
      px(g, 12, 12, 2, 2, '#ffffff'); dot(g, 4, 12, '#b9c9ff');
    } else {
      dot(g, 12, 3, '#ffffff'); dot(g, 3, 5, '#d3e2ff');
      px(g, 3, 11, 2, 2, '#ffffff'); dot(g, 12, 13, '#b9c9ff');
    }
    return cv;
  }

  function darkOrb(frame) {
    const cv = makeCanvas(14, 14), g = ctxOf(cv);
    const f = frame || 0;
    ellipse(g, 7, 7, 6.2, 6.2, '#3a1466');
    ellipse(g, 7, 7, 5.2, 5.2, '#6a27a8');
    ellipse(g, 7, 7, 3.8, 3.8, '#a24ae0');
    px(g, 5, 5, 3, 2, '#e0a0ff');
    px(g, 6, 6, 1, 1, '#fff2ff');
    px(g, 7, 3 - f, 2, 2, '#ff86de');
    dot(g, 2, 9, '#b46cff'); dot(g, 11, 4, '#b46cff');
    return cv;
  }

  function spiritMote(frame) {
    const cv = makeCanvas(14, 14), g = ctxOf(cv);
    const f = frame || 0;
    const c = f ? 1 : 0;
    ellipse(g, 7, 7, 4.4 + c * 0.4, 4.4 - c * 0.3, '#1d9eab');
    ellipse(g, 7, 7, 3.4, 3.4, '#43d9d6');
    ellipse(g, 7, 7, 2.2, 2.2, '#c9ffff');
    px(g, 6, 6, 2, 2, '#ffffff');
    // 小さな羽
    poly(g, [[3, 5], [0.6, 3 + c], [2.4, 6.6]], '#7ff2e7');
    poly(g, [[11, 5], [13.4, 3 + c], [11.6, 6.6]], '#7ff2e7');
    dot(g, 7, 1 + c, '#d8ffff');
    dot(g, 3, 10, '#8ff7ec');
    return cv;
  }

  function skillIcon(kind) {
    const cv = makeCanvas(28, 28), g = ctxOf(cv);
    // 丸い星のメダル
    ellipse(g, 14, 14, 12.5, 12.5, '#1a1c4a');
    ellipse(g, 14, 14, 11.4, 11.4, '#28306e');
    ellipse(g, 13.4, 13.2, 10.2, 10.2, '#35438f');
    ellipseStipple(g, 14, 14, 11.2, 11.2, '#4a5ab5', 0.25, seeded(4));
    if (kind === 'fire') {
      ellipse(g, 14, 16, 5.4, 5.6, '#c8461f');
      ellipse(g, 14, 15.4, 4.4, 4.8, '#f0782c');
      ellipse(g, 13.6, 15, 3, 3.2, '#ffb347');
      ellipse(g, 13.4, 14.6, 1.6, 1.8, '#fff2b0');
      poly(g, [[10.6, 11.6], [12, 6.4], [13.8, 10], [14.6, 4], [16.4, 10], [18.2, 7], [17.6, 12.4]], '#c8461f');
      poly(g, [[12, 11], [13, 7.6], [14.2, 10.4], [14.8, 6.4], [16, 11]], '#ff9d3c');
      px(g, 17, 20, 2, 2, '#ffe58f');
    } else if (kind === 'ice') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.26;
        line(g, 14, 14, 14 + Math.cos(a) * 9, 14 + Math.sin(a) * 9, '#8fefff', 2);
      }
      diamond(g, 14, 14, 3.6, 6.2, '#c9f8ff');
      diamond(g, 14, 14, 2.2, 4.4, '#5fd6ea');
      px(g, 13, 10, 1, 3, '#ffffff');
      px(g, 9, 5, 2, 2, '#d7fbff'); px(g, 19, 19, 2, 2, '#d7fbff');
    } else if (kind === 'lightning') {
      poly(g, [[16.4, 3.6], [8, 14.4], [13, 14.4], [10.6, 24.4], [20, 12.2], [14.6, 12.2]], '#ffd45c');
      poly(g, [[15.2, 6], [10.4, 13], [14.2, 13], [12.4, 20.4], [17.6, 12.6], [13.6, 12.6]], '#fff4b0');
      px(g, 7, 7, 2, 2, '#fff4b0'); px(g, 20, 19, 2, 2, '#ffd45c');
    } else if (kind === 'spirit') {
      ellipse(g, 14, 14, 7, 7, '#1b8796');
      ellipse(g, 14, 14, 5.6, 5.6, '#3ed1cf');
      ellipse(g, 14, 14, 3.6, 3.6, '#c9ffff');
      px(g, 13, 13, 2, 2, '#ffffff');
      poly(g, [[8, 11], [3.6, 7.4], [6, 13]], '#8ff6ec');
      poly(g, [[20, 11], [24.4, 7.4], [22, 13]], '#8ff6ec');
      dot(g, 14, 4, '#e8ffff'); dot(g, 7, 22, '#8ff6ec'); dot(g, 22, 21, '#8ff6ec');
    } else if (kind === 'homing') {
      // 虹色の曲線を描いて星へ誘導する魔弾
      const cols = ['#ff7b9c', '#ffb45c', '#ffe66d', '#8dffb0', '#6ee7ff', '#8f9bff', '#d38cff'];
      const p0x = 5, p0y = 22, p1x = 23.5, p1y = 22, p2x = 20.5, p2y = 8;
      for (let i = 1; i <= 18; i++) {
        const t = i / 18, u = 1 - t;
        const x = u * u * p0x + 2 * u * t * p1x + t * t * p2x;
        const y = u * u * p0y + 2 * u * t * p1y + t * t * p2y;
        const sz = i % 3 === 0 ? 3 : 2;
        px(g, Math.round(x - sz / 2), Math.round(y - sz / 2), sz, sz, cols[i % cols.length]);
        if (i % 3 === 0) dot(g, Math.round(x), Math.round(y), '#ffffff');
      }
      dot(g, 18, 16, '#ffffff'); dot(g, 7, 14, '#fff4d0'); dot(g, 24, 13, '#bff7ff');
      // 星の照準リング
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
        dot(g, 20.5 + Math.cos(a) * 6.2, 8 + Math.sin(a) * 6.2, a % (Math.PI / 2) < 0.1 ? '#ffe08a' : '#8ff6ff');
      }
      star4(g, 20.5, 8, 5.2, '#ffe08a', '#ffffff');
      star4(g, 20.5, 8, 2.8, '#ffffff', '#ffffff');
      star4(g, 5, 22, 3.2, '#c9b8ff', '#ffffff');
    } else if (kind === 'rune') {
      // 地面に光る魔法陣
      ellipse(g, 14, 14, 9.4, 9.4, '#0c2744');
      ellipse(g, 14, 14, 8.4, 8.4, '#14516a');
      for (let a = 0; a < Math.PI * 2; a += 0.25) {
        px(g, 14 + Math.cos(a) * 8, 14 + Math.sin(a) * 8, 2, 2, Math.floor(a / 0.25) % 2 ? '#8ff6ff' : '#4fcfe0');
      }
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        line(g, 14 + Math.cos(a) * 5.4, 14 + Math.sin(a) * 5.4, 14 + Math.cos(a + Math.PI) * 5.4, 14 + Math.sin(a + Math.PI) * 5.4, '#63dbe6', 1);
      }
      star4(g, 14, 14, 3, '#ffe08a', '#ffffff');
      px(g, 8, 5, 3, 3, '#bffcff'); px(g, 20, 19, 2, 2, '#fff0b0');
    } else if (kind === 'barrier') {
      // 盾と防御の結界
      poly(g, [[14, 4.6], [22.4, 7.8], [21.4, 17], [14, 23.6], [6.6, 17], [5.6, 7.8]], '#0d3552');
      poly(g, [[14, 6.2], [20.6, 8.8], [19.8, 16.4], [14, 21.6], [8.2, 16.4], [7.4, 8.8]], '#2d9fbd');
      poly(g, [[14, 7.4], [19.4, 9.6], [18.8, 15.8], [14, 20], [9.6, 15.8], [9, 9.6]], '#62dbe8');
      poly(g, [[14, 8.8], [17.8, 10.4], [17.2, 15], [14, 18.2], [10.8, 15], [10.2, 10.4]], '#b7fbff');
      circleMoon(g, 13.4, 13.4, 3.6, '#0d5270', '#b7fbff');
      star4(g, 18, 9, 2, '#fff2b0', '#ffffff');
      px(g, 5, 19, 2, 2, '#8ff6ff'); px(g, 22, 5, 2, 2, '#8ff6ff');
    } else if (kind === 'swift') {
      // 翼のついた靴
      poly(g, [[6, 11], [13, 10], [19, 14], [17, 18], [9, 18], [5, 15]], '#d9a35d');
      poly(g, [[8, 13], [14, 12], [16, 15], [9, 16]], '#ffe3a6');
      px(g, 6, 17, 13, 3, '#7a4525');
      poly(g, [[10, 10], [4, 5], [6, 9], [2, 8], [7, 12]], '#8ff6ec');
      poly(g, [[15, 12], [17, 6], [18, 10], [22, 7], [19, 14]], '#6be0d4');
      line(g, 4, 21, 11, 21, '#b8fff4', 1);
      line(g, 13, 23, 22, 23, '#6be0d4', 1);
    } else if (kind === 'magnet') {
      // 引き寄せる渦
      for (let r = 9; r >= 3; r -= 3) {
        for (let a = 0.5; a < 4.6; a += 0.26) {
          px(g, 14 + Math.cos(a + r) * r, 14 + Math.sin(a + r) * r, 2, 2, r > 6 ? '#2c88b5' : '#6fe4ff');
        }
      }
      diamond(g, 14, 14, 2.4, 3.6, '#c9f8ff');
      px(g, 13, 12, 1, 2, '#ffffff');
      star4(g, 22, 6, 2, '#fff0a8', '#fff8d4');
      star4(g, 6, 21, 2, '#8ff6ec', '#d6ffff');
    } else if (kind === 'moon') {
      ellipse(g, 14, 14, 9, 9, '#ffe08a');
      ellipse(g, 14, 14, 7.6, 7.6, '#ffc857');
      ellipse(g, 18, 11.6, 6.6, 6.8, '#28306e');
      px(g, 9, 10, 2, 3, '#fff7d1');
      star4(g, 20, 20, 2, '#fff3ba', '#ffffff');
    } else {
      // star
      star4(g, 14, 14, 9, '#ffe08a', '#fff8d4');
      star4(g, 14, 14, 5, '#fff8d4', '#ffffff');
    }
    return cv;
  }

  /* ========================================================== 情景・UI */
  function shadowBlob() {
    const cv = makeCanvas(32, 14), g = ctxOf(cv);
    ellipse(g, 16, 7, 14, 5.4, 'rgba(4,8,20,0.55)');
    ellipse(g, 16, 7, 9, 3.2, 'rgba(4,8,20,0.35)');
    return cv;
  }
  function softRing(size, inner, outer, color) {
    const cv = makeCanvas(size, size), g = ctxOf(cv);
    const c = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
        if (d >= inner && d <= outer) {
          const a = 1 - Math.abs((d - (inner + outer) / 2) / ((outer - inner) / 2 + 0.01)) * 0.35;
          g.fillStyle = color;
          g.globalAlpha = Math.max(0, Math.min(1, a));
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    g.globalAlpha = 1;
    return cv;
  }
  function glowCanvas() {
    const s = 96;
    const cv = makeCanvas(s, s), g = ctxOf(cv);
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const dx = (x + 0.5) / s * 2 - 1, dy = (y + 0.5) / s * 2 - 1;
        const d = Math.min(1, Math.hypot(dx, dy));
        let a = Math.pow(1 - d, 2.2);
        // わずかに芯を強く
        a = Math.min(1, a * 0.85 + Math.pow(1 - d, 6) * 0.3);
        const i = (y * s + x) * 4;
        img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(a * 255);
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  function grassTuft(frame) {
    const cv = makeCanvas(14, 12), g = ctxOf(cv);
    const sway = frame === 0 ? 0 : frame === 1 ? 1 : -1;
    // 3〜4本の葉
    line(g, 7.5, 11, 7 + sway, 4.5, '#2f7f64', 1);
    line(g, 8.5, 11, 10 + sway, 5.5, '#3c9a74', 1);
    line(g, 6, 11, 4 + sway, 6.5, '#276b5e', 1);
    line(g, 7 + sway, 5, 8 + sway, 2.5, '#64c08e', 1);
    line(g, 10 + sway, 6, 11.6 + sway, 4.2, '#7bd29e', 1);
    dot(g, 4 + sway, 6, '#58b184');
    px(g, 6, 10, 4, 1, '#1b4a48');
    return cv;
  }

  function bush(variant) {
    const cv = makeCanvas(38, 28), g = ctxOf(cv);
    const r = seeded(71 + variant * 13);
    const blobs = variant === 0
      ? [[19, 16, 13, 9], [11, 14, 7, 6], [27, 15, 8, 7], [17, 11, 8, 6]]
      : [[19, 17, 15, 8], [10, 17, 6, 5], [29, 17, 6, 5], [13, 11, 7, 6], [25, 10, 7, 6]];
    for (const b of blobs) ellipse(g, b[0], b[1], b[2] + 1, b[3] + 1, '#0a2530');
    ellipse(g, 19, 20, 15, 6, '#123c3f');
    for (const b of blobs) ellipse(g, b[0], b[1], b[2], b[3], '#175658');
    for (const b of blobs) ellipse(g, b[0] - 2, b[1] - 2, b[2] * 0.72, b[3] * 0.66, '#217466');
    for (let i = 0; i < 6; i++) {
      const bx = 6 + Math.floor(r() * 26), by = 6 + Math.floor(r() * 9);
      px(g, bx, by, 2, 1, '#48ac8a');
      px(g, bx, by - 1, 1, 1, '#86dfb4');
    }
    ellipseStipple(g, 19, 14, 15, 9, '#0f3c46', 0.22, r, 0.55);
    // 実
    const berries = variant === 0 ? [[11, 12], [26, 10], [20, 17]] : [[8, 15], [28, 13], [17, 9], [23, 19]];
    for (const [x, y] of berries) {
      px(g, x, y, 2, 2, '#8ff4dc');
      dot(g, x, y, '#f2ffff');
      dot(g, x + 1, y + 1, '#2fa89f');
    }
    return cv;
  }

  function rock(variant) {
    const cv = makeCanvas(32, 24), g = ctxOf(cv);
    if (variant === 0) {
      poly(g, [[4, 18], [6, 10], [12, 5], [21, 5], [28, 11], [29, 19], [24, 22], [9, 22]], '#141b36');
      poly(g, [[6, 17], [8, 11], [13, 7], [20, 7], [26, 12], [27, 18], [23, 20], [10, 20]], '#343c64');
      poly(g, [[8, 14], [11, 8], [17, 6], [20, 8], [14, 11], [10, 16]], '#5c679c');
      poly(g, [[11, 9], [16, 7], [18, 8], [13, 10]], '#98a4d6');
      poly(g, [[19, 9], [25, 13], [26, 18], [21, 19], [20, 14]], '#252c50');
      line(g, 14, 12, 19, 17, '#101630', 1);
      // 苔
      ellipse(g, 10, 19, 4, 1.6, '#266a58');
      px(g, 8, 18, 3, 1, '#57b389');
      px(g, 17, 21, 2, 1, '#1d5149');
    } else {
      poly(g, [[3, 19], [8, 12], [16, 9], [20, 5], [26, 9], [29, 16], [27, 21], [8, 22]], '#141b36');
      poly(g, [[5, 18], [9, 13], [16, 11], [20, 7], [24, 10], [27, 16], [25, 19], [9, 20]], '#3b416b');
      poly(g, [[18, 8], [22, 8], [25, 12], [21, 12], [17, 11]], '#8792c4');
      poly(g, [[8, 14], [13, 12], [16, 13], [11, 17]], '#5d679c');
      line(g, 18, 12, 22, 17, '#111735', 1);
      ellipse(g, 21, 20, 4, 1.5, '#256353');
      px(g, 19, 19, 3, 1, '#5bb88d');
    }
    return cv;
  }

  function mushroomCluster(variant) {
    const cv = makeCanvas(22, 20), g = ctxOf(cv);
    const r = seeded(311 + variant * 7);
    const caps = variant === 0
      ? [[8, 10, 5, 4], [15, 13, 4, 3.2], [12, 16, 2.6, 2]]
      : [[13, 9, 5.4, 4.2], [6, 14, 3.8, 3], [16, 17, 2.2, 1.8]];
    for (const [x, y, rx, ry] of caps) {
      // 茎
      px(g, x - 1, y, 2, ry + 3, '#9db9bd');
      px(g, x - 1, y, 1, ry + 3, '#d6e9e8');
      // 傘
      ellipse(g, x, y, rx, ry, '#12606b');
      ellipse(g, x, y - 0.6, rx - 0.8, ry - 0.9, '#1fa59c');
      ellipse(g, x - 1, y - 1.2, rx * 0.55, ry * 0.5, '#6fe8d1');
      px(g, x - 1, y - 2, 2, 1, '#d6fff5');
      px(g, x + rx * 0.35, y, 1, 1, '#b8fff0');
      // 胞子
      if (r() < 0.7) px(g, x + 3, y - 4, 1, 1, '#9ff9e5');
    }
    px(g, 3, 17, 3, 1, '#1c4c47');
    px(g, 16, 19, 3, 1, '#173f3e');
    return cv;
  }

  function stoneLantern() {
    const cv = makeCanvas(26, 44), g = ctxOf(cv);
    // 台座
    poly(g, [[4, 41], [7, 36], [19, 36], [22, 41], [21, 43], [5, 43]], '#1b2038');
    poly(g, [[6, 40], [8, 36.5], [18, 36.5], [20, 40]], '#3d4566');
    px(g, 8, 37, 5, 1, '#6f7da8');
    // 苔
    ellipse(g, 8, 39, 4, 2, '#246456');
    px(g, 6, 38, 3, 1, '#5bb88c');
    ellipse(g, 19, 40, 3, 1.6, '#1e544c');
    // 柱
    poly(g, [[11, 27], [16, 27], [16.6, 36.4], [10.4, 36.4]], '#232a47');
    poly(g, [[11.4, 27], [13, 27], [13, 36.4], [11, 36.4]], '#4a547c');
    line(g, 13, 29, 12.6, 35, '#1a2038', 1);
    px(g, 14, 29, 1, 3, '#6f7da8');
    // 灯籠の箱
    poly(g, [[8, 18], [19, 18], [20, 28], [7, 28]], '#1a2038');
    poly(g, [[9, 19], [18, 19], [19, 27], [8, 27]], '#3c4569');
    // 窓（暖色の灯）
    poly(g, [[10, 20.4], [17, 20.4], [17.6, 26], [9.4, 26]], '#8a4a22');
    poly(g, [[11, 21.2], [16, 21.2], [16.4, 25.2], [10.6, 25.2]], '#ffb347');
    ellipse(g, 13.5, 23.2, 2.2, 2.3, '#ffe08a');
    px(g, 12, 22, 2, 2, '#fff8d6');
    // 窓の桟
    px(g, 13, 20, 1, 6, '#3c2a1e');
    px(g, 10, 23, 7, 1, '#3c2a1e');
    // 屋根
    poly(g, [[3, 18], [7, 12], [10, 10], [16, 10], [19, 12], [23, 18], [21, 19.4], [5, 19.4]], '#161b33');
    poly(g, [[5, 17], [8.4, 12.6], [10.6, 11.2], [15.4, 11.2], [17.6, 12.6], [21, 17]], '#323b63');
    poly(g, [[8, 13], [11, 10.8], [13, 10.8], [10.6, 13.4]], '#6370a6');
    px(g, 15, 12, 3, 1, '#8593c4');
    // 屋根の苔とつらら
    ellipse(g, 7, 15.4, 3, 1.4, '#266a58');
    px(g, 6, 14.6, 3, 1, '#61bd90');
    px(g, 20, 18, 1, 3, '#bfe9e4');
    // 宝珠
    diamond(g, 13, 7.6, 2.4, 3.2, '#3a456e');
    px(g, 12, 6, 2, 2, '#7f91c8');
    px(g, 13, 4.6, 1, 1, '#d9e6ff');
    // 灯籠の光漏れ
    px(g, 9, 28.4, 2, 2, '#ffb347');
    // 風化
    px(g, 17, 28, 2, 1, '#5d6a98');
    px(g, 6, 28, 2, 1, '#4a557c');
    return cv;
  }

  /* ================================================================ 木々 */
  function tree(variant) {
    const cv = makeCanvas(88, 108), g = ctxOf(cv);
    const seed = 101 + variant * 37;
    const r = seeded(seed);
    const cx = 44 + (variant === 2 ? -3 : variant === 3 ? 3 : 0);
    const cy = 40 + (variant === 1 ? -4 : variant === 3 ? 3 : 0);
    const spread = variant === 1 ? 30 : variant === 3 ? 38 : 34;
    // 根元
    poly(g, [[cx - 8, 78], [cx - 24, 100], [cx - 11, 98], [cx - 4, 86], [cx + 3, 98], [cx + 12, 102], [cx + 7, 84], [cx + 22, 98], [cx + 8, 76]], '#251a35');
    poly(g, [[cx - 7, 80], [cx - 18, 97], [cx - 10, 94], [cx - 3, 84]], '#49345c');
    poly(g, [[cx + 3, 82], [cx + 12, 98], [cx + 6, 86]], '#3c2a50');
    // 幹
    poly(g, [[cx - 8, 56], [cx + 8, 56], [cx + 11, 82], [cx + 5, 92], [cx - 6, 92], [cx - 11, 80]], '#281c3c');
    poly(g, [[cx - 6, 57], [cx + 2, 57], [cx + 2, 90], [cx - 6, 90], [cx - 8, 78]], '#4a3662');
    poly(g, [[cx - 4, 58], [cx - 1, 58], [cx - 1, 84], [cx - 4, 86]], '#6e5488');
    // 樹皮
    line(g, cx + 3.4, 62, cx + 5, 86, '#1c132c', 1);
    line(g, cx - 2.4, 66, cx - 3, 82, '#362846', 1);
    px(g, cx - 1, 62, 1, 5, '#8d72a8');
    px(g, cx + 1, 70, 1, 3, '#8d72a8');
    px(g, cx - 4, 74, 1, 4, '#2e2142');
    // 根元の苔
    ellipse(g, cx - 6, 88, 7, 3.4, '#1e5b50');
    ellipse(g, cx + 5, 91, 7, 2.8, '#194b48');
    px(g, cx - 9, 86, 5, 1, '#4ea987');
    px(g, cx + 3, 90, 4, 1, '#3f9279');
    // 洞（小さな月の灯）
    ellipse(g, cx + 1, 74, 2.2, 3.2, '#161026');
    px(g, cx, 73, 2, 2, '#4fe0d0');
    px(g, cx, 73, 1, 1, '#d8ffff');
    // 葉の塊（3層）
    const lobes = [
      [cx, cy, spread, 22],
      [cx - spread * 0.72, cy + 8, spread * 0.62, 19],
      [cx + spread * 0.74, cy + 9, spread * 0.66, 19],
      [cx - spread * 0.36, cy - 13, spread * 0.6, 17],
      [cx + spread * 0.38, cy - 12, spread * 0.62, 18],
      [cx, cy + 19, spread * 0.74, 17],
      [cx - spread * 0.86, cy - 2, spread * 0.38, 13],
      [cx + spread * 0.9, cy - 1, spread * 0.36, 13],
    ];
    // 最も暗い縁
    for (const l of lobes) ellipse(g, l[0], l[1], l[2] + 2.6, l[3] + 2.6, '#081d2a');
    for (const l of lobes) ellipse(g, l[0], l[1] + 1, l[2], l[3], '#0e2f3e');
    for (const l of lobes) ellipse(g, l[0] - 1.5, l[1] - 2.2, l[2] * 0.88, l[3] * 0.84, '#154752');
    for (const l of lobes) ellipse(g, l[0] - 2.5, l[1] - 4.4, l[2] * 0.68, l[3] * 0.62, '#1c6164');
    for (const l of lobes) ellipse(g, l[0] - 3.5, l[1] - 6, l[2] * 0.46, l[3] * 0.4, '#267c72');
    // ディザと葉の粒
    for (const l of lobes) {
      ellipseStipple(g, l[0] + 2, l[1] + 2, l[2] * 0.96, l[3] * 0.94, '#0a2534', 0.16, r, 0.25);
      ellipseStipple(g, l[0] - 3, l[1] - 4, l[2] * 0.74, l[3] * 0.66, '#329887', 0.15, r, 0.15);
    }
    // 左上の月明かり
    for (let i = 0; i < 36; i++) {
      const a = Math.PI * (1.02 + r() * 0.55);
      const rad = 0.45 + r() * 0.46;
      const lx = cx + Math.cos(a) * spread * rad;
      const ly = cy + Math.sin(a) * 24 * rad - 5;
      px(g, lx, ly, 2 + (r() < 0.3 ? 1 : 0), 1, r() < 0.4 ? '#79d7b4' : '#4bb396');
      if (r() < 0.25) dot(g, lx, ly - 1, '#b3f3d6');
    }
    // 葉の影の房
    for (let i = 0; i < 22; i++) {
      const a = 0.15 + r() * 2.8;
      const rad = 0.55 + r() * 0.42;
      const lx = cx + Math.cos(a) * spread * rad;
      const ly = cy + Math.sin(a) * 23 * rad + 3;
      px(g, lx, ly, 2, 2, '#0b2838');
      if (r() < 0.5) px(g, lx - 1, ly, 1, 1, '#164656');
    }
    // 光る花・実
    const blossoms = 7;
    for (let i = 0; i < blossoms; i++) {
      const a = Math.PI * (0.85 + r() * 1.4);
      const rad = 0.35 + r() * 0.5;
      const bx = cx + Math.cos(a) * spread * rad;
      const by = cy + Math.sin(a) * 20 * rad - 2;
      const warm = r() < 0.35;
      const c1 = warm ? '#ffe08a' : '#8ff4e0';
      const c2 = warm ? '#fff8d6' : '#e8ffff';
      px(g, bx - 1, by, 3, 1, c1);
      px(g, bx, by - 1, 1, 3, c1);
      dot(g, bx, by, c2);
      if (r() < 0.5) dot(g, bx + 2, by + 2, c1);
    }
    // 垂れ下がるツタ
    for (let i = 0; i < 4; i++) {
      const vx = cx - spread * 0.7 + i * (spread * 0.46) + (r() - 0.5) * 8;
      const vlen = 8 + r() * 12;
      for (let k = 0; k < vlen; k++) {
        px(g, vx + Math.round(Math.sin(k * 0.8) * 1.2), cy + 22 + k, 1, 1, k % 4 === 0 ? '#2e8f77' : '#175056');
      }
      px(g, vx, cy + 22 + vlen, 2, 2, '#7df0d0');
    }
    return cv;
  }

  /* ==================================================== 魔法陣・バリアの絵 */
  function runeCircle() {
    const S = 96, cv = makeCanvas(S, S), g = ctxOf(cv);
    const cx = 48, cy = 48;
    // 半透明の敷き布 + ドットの星屑
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        const d = Math.hypot(dx, dy);
        if (d <= 43.2) {
          const a = d > 38 ? 0.46 : (d > 20 ? 0.34 : 0.42);
          g.fillStyle = 'rgba(7,14,38,' + a + ')';
          g.fillRect(x, y, 1, 1);
          if (d < 38 && (x * 7 + y * 13) % 37 === 0) {
            g.fillStyle = 'rgba(120,235,255,0.35)';
            g.fillRect(x, y, 1, 1);
          }
        }
        // 外周の魔法円（光の当たり方で色を変える）
        if (d > 39.6 && d <= 43.2) {
          const hi = (-dx - dy) / (d * 1.414 + 0.0001);
          const ang = Math.atan2(dy, dx);
          const seg = Math.floor((ang + Math.PI) / (Math.PI * 2) * 32);
          if (seg % 8 === 3 && d > 40.8) continue;
          let c;
          if (hi > 0.52) c = 'rgba(214,255,255,0.96)';
          else if (hi > 0.12) c = 'rgba(123,237,246,0.9)';
          else if (hi > -0.42) c = 'rgba(58,190,214,0.86)';
          else c = 'rgba(30,116,152,0.86)';
          g.fillStyle = c;
          g.fillRect(x, y, 1, 1);
        }
        // 内側の細い円
        if (d > 36.2 && d <= 37.3) {
          const ang = Math.atan2(dy, dx);
          const seg = Math.floor((ang + Math.PI) / (Math.PI * 2) * 30);
          if (seg % 3 !== 2) {
            g.fillStyle = 'rgba(108,224,236,0.66)';
            g.fillRect(x, y, 1, 1);
          }
        }
        if (d > 28.8 && d <= 30.4) {
          g.fillStyle = (dx + dy < 0) ? 'rgba(143,239,248,0.88)' : 'rgba(66,176,204,0.82)';
          g.fillRect(x, y, 1, 1);
        }
        if (d > 22.2 && d <= 22.9 && ((x + y) & 1) === 0) {
          g.fillStyle = 'rgba(190,250,255,0.55)';
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    // 星形の幾何学模様（八芒星）
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      pts.push([cx + Math.cos(a) * 29.6, cy + Math.sin(a) * 29.6]);
    }
    for (let i = 0; i < 8; i++) {
      const a = pts[i], b = pts[(i + 3) % 8];
      line(g, a[0], a[1], b[0], b[1], 'rgba(137,237,247,0.62)', 1);
    }
    for (let i = 0; i < 4; i++) {
      const a = pts[i * 2], b = pts[(i * 2 + 2) % 8];
      line(g, a[0], a[1], b[0], b[1], 'rgba(255,223,150,0.5)', 1);
    }
    // 外周の目盛り（ルーン風）
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + Math.PI / 16;
      const rr = (k % 4 === 0) ? 34.4 : 33.2;
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      if (k % 4 === 0) {
        px(g, x - 1, y - 1, 2, 2, '#fff0b0');
        dot(g, x, y - 2, '#c9fbff'); dot(g, x, y + 1, '#c9fbff');
      } else {
        px(g, x, y, (k % 2) ? 1 : 2, (k % 2) ? 2 : 1, '#9ff4ff');
      }
    }
    // 中央の月印
    ellipse(g, cx, cy, 13, 13, 'rgba(9,18,42,0.9)');
    ellipse(g, cx, cy, 11.4, 11.4, 'rgba(48,104,132,0.92)');
    ellipse(g, cx - 1, cy - 1, 9.2, 9.2, 'rgba(104,200,214,0.65)');
    circleMoon(g, cx - 1.6, cy, 8, '#ffe08a', '#2b617a');
    star4(g, cx + 7, cy - 7, 3, '#c9fbff', '#ffffff');
    dot(g, cx - 10, cy + 7, '#bffcff'); dot(g, cx + 9, cy + 9, '#ffe6a6');
    return cv;
  }

  function barrierBubble() {
    const S = 80, cv = makeCanvas(S, S), g = ctxOf(cv);
    const cx = 40, cy = 40, rx = 33, ry = 35;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        const d = Math.hypot(dx, dy);
        if (d > 1) continue;
        if (d <= 0.86) {
          if (d > 0.5 && ((x + y) & 1) === 0) {
            g.fillStyle = 'rgba(112,224,255,0.045)';
            g.fillRect(x, y, 1, 1);
          }
          continue;
        }
        // 外周のガラス膜
        const ang = Math.atan2(dy, dx);
        const seg = Math.floor((ang + Math.PI) / (Math.PI * 2) * 24);
        if (d < 0.9 && seg % 3 === 0) continue;
        const hi = (-dx - dy) / (Math.hypot(dx, dy) * 1.414 + 0.0001);
        let c;
        if (d > 0.975) c = 'rgba(9,44,76,0.86)';
        else if (hi > 0.38) c = 'rgba(226,255,255,0.94)';
        else if (hi > -0.1) c = 'rgba(120,232,250,0.86)';
        else if (hi > -0.55) c = 'rgba(64,176,224,0.82)';
        else c = 'rgba(42,124,188,0.84)';
        g.fillStyle = c;
        g.fillRect(x, y, 1, 1);
      }
    }
    // 内側のきらめく点線
    for (let a = 0.2; a < Math.PI * 2; a += 0.34) {
      const x = cx + Math.cos(a) * rx * 0.8, y = cy + Math.sin(a) * ry * 0.8;
      px(g, x, y, 1, 1, 'rgba(157,243,255,0.7)');
    }
    // 四方の星と月
    star4(g, cx, cy - 24, 3, '#d8ffff', '#ffffff');
    star4(g, cx + 22, cy - 10, 2, '#b8f8ff', '#ffffff');
    star4(g, cx - 23, cy + 8, 2, '#b8f8ff', '#ffffff');
    px(g, cx - 4, cy - 28, 3, 1, '#e8ffff');
    px(g, cx + 14, cy - 29 - 0, 2, 2, '#a8f2ff');
    return cv;
  }

  function buildArt(CFG) {
    const W = CFG ? CFG.W : 960, H = CFG ? CFG.H : 1280;
    const packer = new Packer(1024, 1024);
    const frames = packer.frames;
    const O = '#070917';

    function add(name, cv, ax, ay, opts) {
      const o = opts || {};
      let c = cv, x = ax, y = ay;
      if (o.outline !== false) {
        c = outlined(cv, o.outline || O);
        x += 1; y += 1;
      }
      packer.place(name, c, x, y, o.meta);
      return frames[name];
    }

    /* ---- 魔法使い ---- */
    const wizDefs = [
      ['down_0', () => wizardDown(0, false)], ['down_1', () => wizardDown(1, false)],
      ['down_2', () => wizardDown(2, false)], ['down_cast', () => wizardDown(0, true)],
      ['up_0', () => wizardUp(0, false)], ['up_1', () => wizardUp(1, false)],
      ['up_2', () => wizardUp(2, false)], ['up_cast', () => wizardUp(0, true)],
      ['side_0', () => wizardSide(0, false)], ['side_1', () => wizardSide(1, false)],
      ['side_2', () => wizardSide(2, false)], ['side_cast', () => wizardSide(0, true)],
    ];
    for (const [suffix, fn] of wizDefs) {
      const cv = fn();
      add('wiz_' + suffix, cv, 18, 42);
      // 残像用の白シルエット（描画側で色と透明度を付ける）
      add('wizg_' + suffix, silhouette(cv), 18, 42, { outline: false });
    }

    /* ---- 魔物 ---- */
    for (let i = 0; i < 2; i++) add('slime_' + i, slime(i), 12, 18, { outline: '#06091b' });
    for (let i = 0; i < 3; i++) add('bat_' + i, bat(i), 14, 10, { outline: '#070818' });
    for (let i = 0; i < 3; i++) add('wisp_' + i, wisp(i), 9, 11, { outline: '#082233' });
    for (let i = 0; i < 2; i++) add('wolf_' + i, wolf(i), 16, 23, { outline: '#070818' });
    for (let i = 0; i < 2; i++) add('thorn_' + i, thornImp(i), 13, 27, { outline: '#061712' });
    for (let i = 0; i < 2; i++) add('wraith_' + i, wraith(i), 13, 30, { outline: '#08061a' });
    for (let i = 0; i < 2; i++) add('treant_' + i, treant(i), 21, 45, { outline: '#07131b' });
    for (let i = 0; i < 3; i++) add('boss_' + i, bossNox(i), 40, 83, { outline: '#05040e' });

    /* ---- アイテム ---- */
    for (let i = 0; i < 3; i++) add('crystal_' + i, crystal(i), 7, 12, { outline: 'rgba(7,30,52,0)' });
    for (let i = 0; i < 2; i++) add('heart_' + i, heart(i), 7, 12, { outline: 'rgba(7,12,30,0)' });
    add('fireball_0', fireball(0), 8, 8, { outline: false });
    add('fireball_1', fireball(1), 8, 8, { outline: false });
    add('darkorb_0', darkOrb(0), 7, 7, { outline: false });
    add('darkorb_1', darkOrb(1), 7, 7, { outline: false });
    add('spirit_0', spiritMote(0), 7, 7, { outline: false });
    add('spirit_1', spiritMote(1), 7, 7, { outline: false });
    add('homing_0', homingOrb(0), 8, 8, { outline: false });
    add('homing_1', homingOrb(1), 8, 8, { outline: false });
    add('frost_fx', frostFx(), 16, 16, { outline: false });
    add('frost_patch', frostPatch(), 16, 8, { outline: false });
    add('ice_badge', iceBadge(), 5, 5, { outline: false });
    add('ice_cluster_0', iceCluster(0), 12, 21, { outline: false });
    add('ice_cluster_1', iceCluster(1), 12, 21, { outline: false });
    add('ice_bit_0', iceBit(0), 3, 4, { outline: false });
    add('ice_bit_1', iceBit(1), 3, 4, { outline: false });

    /* ---- スキルアイコン ---- */
    for (const k of ['fire', 'ice', 'lightning', 'spirit', 'homing', 'rune', 'barrier', 'swift', 'magnet', 'moon', 'star']) {
      add('icon_' + k, skillIcon(k), 14, 14, { outline: '#0c0f2a' });
    }
    /* ---- 設置魔法陣・バリア ---- */
    add('rune_circle', runeCircle(), 48, 48, { outline: false });
    add('barrier_fx', barrierBubble(), 40, 40, { outline: false });

    /* ---- 情景 ---- */
    for (let v = 0; v < 4; v++) add('tree_' + v, tree(v), 44, 100, { outline: '#05121d' });
    for (let v = 0; v < 2; v++) add('bush_' + v, bush(v), 19, 25, { outline: '#06161f' });
    for (let v = 0; v < 2; v++) add('rock_' + v, rock(v), 16, 21, { outline: '#080b1c' });
    for (let v = 0; v < 2; v++) add('mushroom_' + v, mushroomCluster(v), 11, 18, { outline: '#07161c' });
    add('lantern', stoneLantern(), 13, 42, { outline: '#070917' });
    for (let f = 0; f < 3; f++) add('grass_' + f, grassTuft(f), 7, 11, { outline: false });
    add('shadow', shadowBlob(), 16, 7, { outline: false });
    add('ring_fx', softRing(48, 13, 17, '#ffffff'), 24, 24, { outline: false });
    add('ring_fx_thin', softRing(48, 19, 21, '#ffffff'), 24, 24, { outline: false });
    // 光の粒（白）
    const starCv = makeCanvas(9, 9), sg = ctxOf(starCv);
    star4(sg, 4, 4, 4, '#ffffff', '#ffffff');
    add('star_fx', starCv, 4, 4, { outline: false });
    const whiteCv = makeCanvas(2, 2); px(ctxOf(whiteCv), 0, 0, 2, 2, '#ffffff');
    add('white', whiteCv, 1, 1, { outline: false });

    /* ---- ジョイスティック ---- */
    const joyRing = makeCanvas(112, 112), jg = ctxOf(joyRing);
    ellipse(jg, 56, 56, 50, 50, 'rgba(10,18,42,0.30)');
    // 外周の点線リング
    for (let a = 0; a < Math.PI * 2; a += 0.075) {
      if (Math.floor(a / 0.075) % 3 === 2) continue;
      const x = 56 + Math.cos(a) * 48, y = 56 + Math.sin(a) * 48;
      px(jg, x - 1, y - 1, 3, 3, 'rgba(255,224,150,0.82)');
      px(jg, x - 1, y - 2, 2, 1, 'rgba(255,248,214,0.9)');
    }
    for (let a = 0.3; a < Math.PI * 2; a += 0.21) {
      const x = 56 + Math.cos(a) * 36, y = 56 + Math.sin(a) * 36;
      dot(jg, x, y, 'rgba(126,232,216,0.55)');
    }
    add('joy_ring', joyRing, 56, 56, { outline: false });
    const joyKnob = makeCanvas(56, 56), kg = ctxOf(joyKnob);
    ellipse(kg, 28, 28, 24, 24, 'rgba(8,14,36,0.55)');
    ellipse(kg, 28, 27, 21, 21, '#e8b054');
    ellipse(kg, 28, 26, 19, 19, '#ffd27a');
    ellipse(kg, 26, 23, 14, 12, '#ffe9b3');
    ellipse(kg, 24, 20, 7, 5, '#fff8e3');
    // 月のマーク
    circleMoon(kg, 30, 28, 7, '#b97524', '#ffd27a');
    px(kg, 22, 33, 5, 2, '#b97524');
    add('joy_knob', joyKnob, 28, 28, { outline: false });
    // ボス方向マーカー
    const arrow = makeCanvas(22, 22), ag = ctxOf(arrow);
    diamond(ag, 11, 11, 9, 9, '#2a1246');
    diamond(ag, 11, 11, 7.4, 7.4, '#ff7bd8');
    diamond(ag, 11, 11, 5, 5, '#2a1246');
    diamond(ag, 11, 11, 3.2, 3.2, '#ffe0fa');
    add('boss_marker', arrow, 11, 11, { outline: '#10061f' });

    /* ---- 地面 ---- */
    const ground = buildGround(W, H);

    /* ---- 光テクスチャ ---- */
    const glow = glowCanvas();

    return {
      atlas: packer.canvas,
      frames,
      ground,
      glow,
      atlasW: packer.w, atlasH: packer.h,
    };
  }

  /* ============================================================ 地面の絵 */
  function buildGround(W, H) {
    const cv = makeCanvas(W, H), g = ctxOf(cv);
    const r = seeded(20261231);
    const PX = { x: 480, y: 704 };
    const POND = { x: 640, y: 600, rx: 92, ry: 58 };

    function inEllipse(x, y, cx, cy, rx, ry) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }
    function inPond(x, y, pad) { return inEllipse(x, y, POND.x, POND.y, POND.rx + (pad || 0), POND.ry + (pad || 0)); }
    function inDais(x, y, pad) { return Math.hypot(x - PX.x, y - PX.y) < 78 + (pad || 0); }

    // ベース
    g.fillStyle = '#1b4b47';
    g.fillRect(0, 0, W, H);
    // 大きな苔むら（縁をディザでほぐして自然なむらにする）
    for (let i = 0; i < 235; i++) {
      const x = r() * W, y = r() * H, rx = 16 + r() * 62, ry = 10 + r() * 34;
      if (inPond(x, y, 50) || inDais(x, y, 20)) continue;
      const cols = ['#1a4743', '#1f4e48', '#194341', '#22564c', '#1d4a46', '#204f48'];
      const col = cols[Math.floor(r() * cols.length)];
      ellipse(g, x, y, rx, ry, col);
      const fringe = Math.min(34, Math.floor(8 + rx * 0.28));
      for (let k = 0; k < fringe; k++) {
        const a = r() * Math.PI * 2, rr = 0.82 + r() * 0.24;
        const fx = x + Math.cos(a) * rx * rr, fy = y + Math.sin(a) * ry * rr;
        if (inPond(fx, fy, 46) || inDais(fx, fy, 18)) continue;
        px(g, fx, fy, r() < 0.35 ? 2 : 1, 1, col);
      }
    }
    // ディザの濃淡（広い面をなめらかに）
    for (let i = 0; i < 4600; i++) {
      const x = Math.floor(r() * W), y = Math.floor(r() * H);
      if (inPond(x, y, 8) || inDais(x, y, 4)) continue;
      dot(g, x, y, r() < 0.5 ? '#163e3e' : '#255e50');
    }

    // 月あかりの道（中心から左下へうっすら）
    for (let i = 0; i < 160; i++) {
      const t = i / 160;
      const x = PX.x - 20 - t * 280 + Math.sin(t * 6) * 30 + (r() - 0.5) * 70;
      const y = PX.y + 20 + t * 330 + Math.cos(t * 4) * 20 + (r() - 0.5) * 44;
      if (inPond(x, y, 12)) continue;
      ellipse(g, x, y, 8 + r() * 16, 4 + r() * 7, r() < 0.5 ? '#28554c' : '#2a5a50');
    }

    // 池の縁
    ellipse(g, POND.x, POND.y + 4, POND.rx + 16, POND.ry + 13, '#173b3e');
    ellipse(g, POND.x, POND.y + 1, POND.rx + 13, POND.ry + 10, '#234b4e');
    ellipse(g, POND.x, POND.y, POND.rx + 8, POND.ry + 6, '#2e5b59');
    // 水
    ellipse(g, POND.x, POND.y, POND.rx, POND.ry, '#0e2c4c');
    ellipse(g, POND.x - 2, POND.y - 1, POND.rx - 5, POND.ry - 4, '#123b5a');
    ellipse(g, POND.x + 4, POND.y + 4, POND.rx * 0.8, POND.ry * 0.76, '#0d2e4b');
    // 水面の月あかり
    ellipse(g, POND.x - 20, POND.y - 12, 30, 14, '#1a5268');
    ellipse(g, POND.x - 24, POND.y - 16, 18, 8, '#2a7483');
    ellipse(g, POND.x - 26, POND.y - 18, 10, 4.4, '#64bcc0');
    ellipse(g, POND.x - 28, POND.y - 19, 5, 2.2, '#c8f0ea');
    px(g, POND.x - 32, POND.y - 21, 4, 1, '#f4fffb');
    // 波紋（横線）
    for (let i = 0; i < 18; i++) {
      const wx = POND.x - 60 + r() * 100, wy = POND.y - 30 + r() * 58;
      if (!inEllipse(wx, wy, POND.x, POND.y, POND.rx - 10, POND.ry - 8)) continue;
      const len = 4 + Math.floor(r() * 12);
      px(g, wx, wy, len, 1, r() < 0.45 ? '#3f8d9a' : '#1d5f74');
    }
    // 岸辺の草と葦
    for (let i = 0; i < 42; i++) {
      const a = r() * Math.PI * 2;
      const rx = POND.rx + 10 + r() * 10, ry = POND.ry + 8 + r() * 8;
      const x = POND.x + Math.cos(a) * rx, y = POND.y + Math.sin(a) * ry;
      px(g, x, y, 1, 2 + r() * 3, r() < 0.5 ? '#2c7a62' : '#3b9675');
      if (r() < 0.4) px(g, x + 1, y - 2, 1, 4, '#4dae83');
    }
    // 蓮の葉
    const pads = [[POND.x - 45, POND.y + 18, 12], [POND.x + 34, POND.y - 22, 10], [POND.x + 56, POND.y + 12, 8], [POND.x - 8, POND.y + 28, 9], [POND.x - 62, POND.y - 8, 7]];
    for (const [lx, ly, lr] of pads) {
      ellipse(g, lx, ly + 1, lr, lr * 0.55, '#0a2538');
      ellipse(g, lx, ly, lr, lr * 0.55, '#1f6f5e');
      ellipse(g, lx - 1, ly - 1, lr * 0.75, lr * 0.4, '#2f9375');
      poly(g, [[lx, ly], [lx + lr, ly - lr * 0.3], [lx + lr, ly + lr * 0.2]], '#123b5a');
      px(g, lx - 2, ly - 2, 2, 1, '#6fc89c');
    }
    // 蓮の花（光る）
    const flowers = [[POND.x - 38, POND.y + 14], [POND.x + 30, POND.y - 26], [POND.x + 52, POND.y + 10], [POND.x - 6, POND.y + 24]];
    for (const [fx, fy] of flowers) {
      px(g, fx - 1, fy - 3, 2, 3, '#ffc2d8');
      px(g, fx - 3, fy - 1, 2, 2, '#ff8fb8');
      px(g, fx + 1, fy - 2, 2, 2, '#ffd6e6');
      px(g, fx, fy - 2, 2, 2, '#fff8d6');
      px(g, fx, fy, 2, 1, '#ffe08a');
    }

    // 月の祭壇（中心の円舞台）
    // 外周の土
    ellipse(g, PX.x, PX.y + 2, 92, 86, '#153a3a');
    ellipse(g, PX.x, PX.y, 86, 80, '#264a52');
    // 敷石をリング状に
    const stoneCols = ['#3b4c62', '#43546c', '#36465c', '#4a5d75'];
    const stoneEdge = '#1a2c3c';
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 14 : 9;
      const rr = ring === 0 ? 70 : 38;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (ring ? 0.35 : 0.12);
        const sx = PX.x + Math.cos(a) * rr, sy = PX.y + Math.sin(a) * rr * 0.92;
        const sw = ring === 0 ? 14 : 11, sh = ring === 0 ? 9 : 8;
        ellipse(g, sx, sy, sw + 2, sh + 2, stoneEdge);
        ellipse(g, sx, sy, sw, sh, stoneCols[(i + ring) % stoneCols.length]);
        ellipse(g, sx - 1.4, sy - 1.2, sw * 0.72, sh * 0.66, '#586b86');
        px(g, sx - sw * 0.4, sy - sh * 0.7, sw * 0.5, 1, '#7e93ad');
        // 苔の縁
        if (r() < 0.55) px(g, sx + sw * 0.3, sy + sh * 0.45, 3, 1, '#2c7562');
        if (r() < 0.3) line(g, sx - 2, sy - 1, sx + 2, sy + 2, '#26374b', 1);
      }
    }
    // 中心の敷石
    ellipse(g, PX.x, PX.y, 34, 31, '#18293a');
    ellipse(g, PX.x, PX.y, 31, 28, '#3d5068');
    ellipse(g, PX.x - 1, PX.y - 1, 27, 24, '#495e78');
    ellipse(g, PX.x - 2, PX.y - 3, 20, 17, '#58708b');
    // ひび
    line(g, PX.x - 18, PX.y - 8, PX.x - 7, PX.y - 2, '#2b3e52', 1);
    line(g, PX.x - 7, PX.y - 2, PX.x - 10, PX.y + 6, '#2b3e52', 1);
    line(g, PX.x + 12, PX.y - 14, PX.x + 16, PX.y - 4, '#2b3e52', 1);
    line(g, PX.x + 16, PX.y - 4, PX.x + 23, PX.y + 2, '#2b3e52', 1);
    line(g, PX.x + 5, PX.y + 14, PX.x + 12, PX.y + 19, '#344a60', 1);
    // 苔
    ellipse(g, PX.x - 24, PX.y + 18, 8, 3, '#236458');
    ellipse(g, PX.x + 22, PX.y + 20, 7, 2.6, '#1f5a52');
    px(g, PX.x - 28, PX.y + 17, 4, 1, '#4ba98a');
    // ルーン文字の円環
    const runeR = 25;
    for (let a = 0; a < Math.PI * 2; a += 0.055) {
      if ((Math.floor(a / 0.055) % 4) === 0) continue;
      const x = PX.x + Math.cos(a) * runeR, y = PX.y + Math.sin(a) * runeR * 0.9;
      dot(g, x, y, '#7fe9d8');
    }
    for (let a = 0; a < Math.PI * 2; a += 0.13) {
      const x = PX.x + Math.cos(a) * 46, y = PX.y + Math.sin(a) * 46 * 0.9;
      px(g, x - 1, y, 3, 1, (Math.floor(a / 0.13) % 2) ? '#69cdbf' : '#3a8788');
      if (Math.floor(a / 0.13) % 3 === 0) px(g, x, y - 2, 1, 4, '#69cdbf');
    }
    // 中央の三日月と星
    const mc = '#ffd87a';
    ellipse(g, PX.x, PX.y + 1, 15, 15, '#2c3f56');
    ellipse(g, PX.x, PX.y, 13, 13, '#44607c');
    circleMoon(g, PX.x - 2, PX.y - 1, 9, mc, '#44607c');
    px(g, PX.x - 12, PX.y - 10, 2, 1, '#fff2b8');
    px(g, PX.x - 8, PX.y - 12, 1, 2, '#fff2b8');
    // 四方の星
    for (const [ox, oy] of [[-18, -16], [18, -15], [-17, 17], [18, 17]]) {
      star4(g, PX.x + ox, PX.y + oy, 3, '#89e4d4', '#d8fff7');
    }

    // 草むら（敷石・池を避ける）
    const grassCols = ['#2d7058', '#357f60', '#235a4c', '#3f8f6a', '#1c4a44', '#4ca174', '#2a6454'];
    for (let i = 0; i < 6200; i++) {
      const x = Math.floor(r() * W), y = Math.floor(r() * H);
      if (inPond(x, y, 14) || inDais(x, y, 8)) continue;
      // 境界付近は濃く
      const edge = Math.min(x, W - 1 - x, y, H - 1 - y);
      const c = grassCols[Math.floor(r() * grassCols.length)];
      if (r() < 0.6) {
        dot(g, x, y, c);
        if (r() < 0.45) dot(g, x + 1, y - 1, c);
        if (r() < 0.3) dot(g, x - 1, y - 2, r() < 0.5 ? '#4d9c74' : c);
      } else {
        px(g, x, y, 1, 2 + (r() < 0.3 ? 1 : 0), c);
        if (r() < 0.4) dot(g, x + 1, y, '#57a87b');
      }
      if (edge < 46 && r() < 0.25) dot(g, x + 2, y + 1, '#163c3c');
    }
    // 小さな花
    const flowerCols = [['#8fe9df', '#e8ffff'], ['#c9b8ff', '#f3edff'], ['#ffe08a', '#fff8d6'], ['#ff9fc0', '#ffe0ec'], ['#77d8ff', '#e8fbff']];
    for (let i = 0; i < 260; i++) {
      const x = 10 + Math.floor(r() * (W - 20)), y = 10 + Math.floor(r() * (H - 20));
      if (inPond(x, y, 20) || inDais(x, y, 6)) continue;
      const fc = flowerCols[Math.floor(r() * flowerCols.length)];
      const big = r() < 0.3;
      dot(g, x, y + 1, '#2a6b54');
      if (big) {
        px(g, x - 1, y, 3, 1, fc[0]); px(g, x, y - 1, 1, 3, fc[0]); dot(g, x, y, fc[1]);
      } else {
        dot(g, x, y, fc[0]); if (r() < 0.5) dot(g, x + 1, y, r() < 0.5 ? fc[1] : fc[0]);
      }
    }
    // 小石・落ち葉・枯れ枝
    for (let i = 0; i < 190; i++) {
      const x = 12 + Math.floor(r() * (W - 24)), y = 12 + Math.floor(r() * (H - 24));
      if (inPond(x, y, 12) || inDais(x, y, 4)) continue;
      const t = r();
      if (t < 0.4) {
        px(g, x, y, 2 + Math.floor(r() * 2), 1, '#566a80');
        dot(g, x, y - 1, '#8ca0b8');
        dot(g, x + 2, y + 1, '#1c343e');
      } else if (t < 0.75) {
        px(g, x, y, 2, 1, r() < 0.5 ? '#7a5a3a' : '#3e8a6a');
        if (r() < 0.4) dot(g, x + 1, y - 1, '#b18a58');
      } else {
        line(g, x, y, x + 3 + r() * 4, y + (r() < 0.5 ? 1 : -1), '#4c3a4c', 1);
      }
    }
    // キノコの群生（地面に小さく）
    for (let i = 0; i < 46; i++) {
      let x, y, tries = 0;
      do {
        x = 20 + r() * (W - 40); y = 20 + r() * (H - 40); tries++;
      } while ((inPond(x, y, 22) || inDais(x, y, 14)) && tries < 8);
      if (inPond(x, y, 16) || inDais(x, y, 8)) continue;
      // 株元
      px(g, x, y, 1, 2, '#b8d8d4');
      px(g, x - 1, y - 1, 3, 2, '#1fa59c');
      dot(g, x, y - 1, '#9ffff0');
      if (r() < 0.5) { px(g, x + 3, y + 1, 1, 2, '#9fc6c4'); px(g, x + 2, y, 3, 2, '#1b8d88'); dot(g, x + 3, y, '#7ff5df'); }
    }
    // 大きな切り株・苔の岩など（地面の装飾、当たり判定なし）
    for (let i = 0; i < 7; i++) {
      let x, y, tries = 0;
      do { x = 90 + r() * (W - 180); y = 100 + r() * (H - 200); tries++; }
      while ((inPond(x, y, 70) || inDais(x, y, 95)) && tries < 12);
      if (inPond(x, y, 60) || inDais(x, y, 90)) continue;
      // 根付きの倒木風の岩
      ellipse(g, x, y + 3, 16, 6, '#14333a');
      ellipse(g, x, y, 14, 5, '#3a465f');
      ellipse(g, x - 2, y - 2, 10, 3, '#62718d');
      ellipse(g, x + 1, y - 3, 5, 1.4, '#8fa1bd');
      ellipse(g, x + 8, y + 1, 4, 2, '#286856');
      px(g, x + 6, y, 4, 1, '#58b18d');
    }
    // 四隅の茂みの影（木はスプライトで重ねる）
    // 端を少し暗く
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, 'rgba(5,15,25,0.0)');
    grd.addColorStop(1, 'rgba(5,15,25,0.16)');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
    return cv;
  }

  /* ============================================================ 背景の配置 */
  function buildScenery(W, H) {
    W = W || 960; H = H || 1280;
    const r = seeded(77123);
    const items = [];
    const glowSpots = [];
    function blocked(x, y) {
      if (Math.hypot(x - 480, y - 704) < 105) return true;
      if (((x - 640) / 112) ** 2 + ((y - 600) / 76) ** 2 < 1) return true;
      return false;
    }
    // 木：外周をぐるり
    const trees = [];
    function tryTree(x, y, variant) {
      for (const t of trees) if (Math.hypot(t.x - x, t.y - y) < 46) return false;
      trees.push({ x, y, v: variant });
      items.push({ kind: 'tree', x, y, v: variant });
      return true;
    }
    const treeVars = [0, 1, 2, 3];
    for (let x = 30; x <= W - 30; x += 66) {
      tryTree(x + (r() - 0.5) * 22, 36 + r() * 18, treeVars[Math.floor(r() * 4)]);
      tryTree(x + (r() - 0.5) * 22, H - 8 - r() * 12, treeVars[Math.floor(r() * 4)]);
    }
    for (let y = 110; y <= H - 90; y += 74) {
      tryTree(10 + r() * 20, y + (r() - 0.5) * 22, treeVars[Math.floor(r() * 4)]);
      tryTree(W - 10 - r() * 20, y + (r() - 0.5) * 22, treeVars[Math.floor(r() * 4)]);
    }
    // 内側の木（四隅寄りに少し）
    for (const [x, y] of [[95, 120], [W - 95, 150], [85, H - 150], [W - 90, H - 170], [140, 300], [W - 140, 360], [130, H - 330], [W - 120, H - 360]]) {
      tryTree(x + (r() - 0.5) * 20, y + (r() - 0.5) * 20, treeVars[Math.floor(r() * 4)]);
    }
    // 灯籠
    const lanternPos = [[322, 596], [646, 826], [308, 858], [676, 462]];
    for (const [x, y] of lanternPos) {
      items.push({ kind: 'lantern', x, y, v: 0 });
      glowSpots.push({ x, y: y - 14, r: 26, c: 'warm' });
    }
    // 茂み・岩・キノコ
    for (let i = 0; i < 34; i++) {
      let x, y, tries = 0;
      do {
        const side = Math.floor(r() * 4);
        if (side === 0) { x = 52 + r() * (W - 104); y = 70 + r() * 70; }
        else if (side === 1) { x = 52 + r() * (W - 104); y = H - 100 + r() * 44; }
        else if (side === 2) { x = 54 + r() * 60; y = 120 + r() * (H - 240); }
        else { x = W - 114 + r() * 60; y = 120 + r() * (H - 240); }
        tries++;
      } while ((blocked(x, y) || items.some((it) => it.kind === 'tree' && Math.hypot(it.x - x, it.y - y) < 34)) && tries < 10);
      if (blocked(x, y)) continue;
      items.push({ kind: 'bush', x, y, v: Math.floor(r() * 2) });
    }
    for (let i = 0; i < 18; i++) {
      let x, y, tries = 0;
      do {
        const side = Math.floor(r() * 4);
        if (side === 0) { x = 60 + r() * (W - 120); y = 70 + r() * 90; }
        else if (side === 1) { x = 60 + r() * (W - 120); y = H - 120 + r() * 60; }
        else if (side === 2) { x = 60 + r() * 80; y = 130 + r() * (H - 260); }
        else { x = W - 140 + r() * 80; y = 130 + r() * (H - 260); }
        tries++;
      } while ((blocked(x, y) || items.some((it) => it.kind !== 'grass' && Math.hypot(it.x - x, it.y - y) < 28)) && tries < 10);
      if (blocked(x, y)) continue;
      items.push({ kind: 'rock', x, y, v: Math.floor(r() * 2) });
    }
    for (let i = 0; i < 20; i++) {
      let x, y, tries = 0;
      do {
        const side = Math.floor(r() * 4);
        if (side === 0) { x = 70 + r() * (W - 140); y = 80 + r() * 110; }
        else if (side === 1) { x = 70 + r() * (W - 140); y = H - 130 + r() * 70; }
        else if (side === 2) { x = 66 + r() * 90; y = 140 + r() * (H - 280); }
        else { x = W - 156 + r() * 90; y = 140 + r() * (H - 280); }
        tries++;
      } while ((blocked(x, y) || items.some((it) => it.kind !== 'grass' && Math.hypot(it.x - x, it.y - y) < 30)) && tries < 10);
      if (blocked(x, y)) continue;
      items.push({ kind: 'mushroom', x, y, v: Math.floor(r() * 2) });
      glowSpots.push({ x, y: y - 4, r: 12, c: 'teal' });
    }
    // 揺れる草むら
    for (let i = 0; i < 170; i++) {
      const x = 46 + r() * (W - 92), y = 60 + r() * (H - 110);
      if (blocked(x, y)) continue;
      items.push({ kind: 'grass', x, y, v: Math.floor(r() * 3), phase: r() * 6.28 });
    }
    // 池のほとりの光る花
    for (let i = 0; i < 8; i++) {
      const a = r() * Math.PI * 2;
      const gx = 640 + Math.cos(a) * (100 + r() * 16), gy = 600 + Math.sin(a) * (64 + r() * 12);
      glowSpots.push({ x: gx, y: gy, r: 11, c: 'teal' });
    }
    // 祭壇のルーン
    glowSpots.push({ x: 480, y: 704, r: 54, c: 'rune' });
    return { items, glowSpots };
  }

  global.Art = { build: buildArt, buildScenery };
})(typeof window !== 'undefined' ? window : globalThis);
