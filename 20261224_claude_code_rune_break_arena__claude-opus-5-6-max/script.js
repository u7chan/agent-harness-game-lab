'use strict';
/*
  ルーンブレイク
  遊び: 触った所に出るスティックで青マントの騎士を動かし、柵に守られた30秒で魔物を狩ってレベルを上げ、
        柵が砕けたら斬撃と体当たりでライバルを場外へはじき飛ばす。90秒でKO数が一番多ければ勝ち。
  並び: 状態 → 更新 → 描画 → 入力 → UI
  単位: 長さは「ゲームドット」、時間は秒。闘技場の中心が原点で、y は下が正。
*/
const { PI, abs, min, max, hypot, sin, cos, atan2, exp, round, floor, ceil } = Math;
const clamp = (v, lo, hi) => min(hi, max(lo, v));
const dist = (a, b) => hypot(a.x - b.x, a.y - b.y);

/* ═════════ 状態 ═════════ */

const HUNT = 30, BRAWL = 60, END = HUNT + BRAWL;      // 柵の中の30秒 → 場外戦の60秒
const READY = 2.2, FALL = .65, DROP = .9, SHIELD = 3;
const TEAM = ['blue', 'red', 'yellow', 'purple'];     // 0番が自分
const MAX_LV = 9, NEED = [0, 2, 3, 4, 5, 5, 6, 7, 8]; // NEED[lv] = 次のレベルに必要な経験値
const REACH = [34, 40, 47];                           // 剣の長さ。レベル4と7で伸びる
const DASH_V = 330, DASH_T = .22, WINDUP = .24;       // WINDUP: CPU が体当たりの前に構える時間
const LV_GAP = 2;                                     // CPU は自分よりこれ以上先のレベルへは進まない
const MOBS = { slime: { hp: 2, xp: 1 }, goblin: { hp: 4, xp: 2 } };

// 時計回りの凸多角形。外向きの法線を辺ごとに持つ
function polygon(pts) {
  const sides = pts.map(([x, y], i) => {
    const [u, v] = pts[(i + 1) % pts.length], l = hypot(u - x, v - y), nx = (v - y) / l, ny = (x - u) / l;
    return { nx, ny, c: nx * x + ny * y };
  });
  return {
    pts, sides,
    edge(o) { // いちばん近い辺と、そこからはみ出した距離(内側は負)
      let best = null, d = -1e9;
      for (const s of sides) { const e = s.nx * o.x + s.ny * o.y - s.c; if (e > d) { d = e; best = s; } }
      return { d, nx: best.nx, ny: best.ny };
    },
    keep(o, margin) { // 内側へ押し戻す。当たった辺を返す
      let hit = null;
      for (const s of sides) {
        const e = s.nx * o.x + s.ny * o.y - s.c + margin;
        if (e > 0) { o.x -= s.nx * e; o.y -= s.ny * e; hit = s; }
      }
      return hit;
    },
  };
}
// arena.png の絵に合わせた3つの輪郭: 床 / 柵が立つ線 / 石縁の外側(ここを越えると落ちる)
const FLOOR = polygon([[-67, -115], [67, -115], [107, -83], [110, 75], [69, 116], [-68, 116], [-109, 75], [-105, -83]]);
const FENCE = polygon([[-73, -128], [73, -128], [117, -90], [121, 80], [74, 126], [-73, 126], [-120, 80], [-115, -90]]);
const RIM = polygon([[-78, -136], [78, -136], [126, -93], [131, 83], [79, 133], [-77, 133], [-130, 83], [-125, -93]]);
// 柵を「柱と柱の間」の板に分けたもの
const PANELS = FENCE.pts.flatMap(([x, y], i) => {
  const [u, v] = FENCE.pts[(i + 1) % 8], n = [3, 1, 4, 1, 3, 1, 4, 1][i], { nx, ny } = FENCE.sides[i];
  const at = (t) => [x + (u - x) * t, y + (v - y) * t];
  return Array.from({ length: n }, (_, j) => {
    const [x0, y0] = at(j / n), [x1, y1] = at((j + 1) / n);
    return { x0, y0, x1, y1, nx, ny, len: hypot(x1 - x0, y1 - y0), front: ny > .3 };
  });
});

const newKnight = (id) => {
  const [x, y] = [[-46, 52], [46, -52], [46, 52], [-46, -52]][id];
  return {
    id, x, y, z: 0, r: 9, dx: x < 0 ? 1 : -1, dy: 0,  // dx,dy は向き(単位ベクトル)
    kx: 0, ky: 0,                                     // はじかれている速度
    st: 'play', t: 9, walk: 0, moving: false,         // st: play | fall | drop
    lv: 1, xp: 0, ko: 0, falls: 0,
    cd: 0, swing: 0, wind: 0, dash: 0, dashCd: 0, hits: new Set(), trail: [],
    stun: 0, shield: 0, flash: 0, grow: 0, by: -1, byT: 0, // by: 最後に自分を攻撃した騎士
    ai: id ? { x: 0, y: 0, slash: false, dash: false, t: 0, keep: 0, foe: -1, nerve: [0, .6, .5, .7][id] } : null,
  };
};
const newGame = (seed) => ({
  t: -READY, seed, stop: 0, shake: 0, flash: 0, broken: false, over: false, spawn: 0,
  knights: TEAM.map((_, i) => newKnight(i)), mobs: [], fx: [],
  ev: [],                                             // 音と UI に伝える出来事。1フレームごとに空にする
});
const rnd = (s) => (s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0) / 4294967296;

const tier = (k) => (k.lv >= 7 ? 2 : k.lv >= 4 ? 1 : 0);
const sizeOf = (o) => (o.kind ? 1 : 1 + .07 * (o.lv - 1)); // 体の大きさ。レベル9で約1.6倍
const reach = (k) => REACH[tier(k)] + (sizeOf(k) - 1) * 10;
const guiding = (s) => !s.broken && s.t >= 0 && s.knights[0].lv < 3; // 育ち方の案内を出している間
const ranking = (s) => [...s.knights].sort((a, b) => b.ko - a.ko || a.falls - b.falls || b.lv - a.lv || a.id - b.id);

/* ═════════ 更新 ═════════ */

const STILL = { x: 0, y: 0, slash: false, dash: false };

function update(s, input, dt) {
  const was = s.t, passed = (T) => was < T && s.t >= T;
  s.t += dt;                                          // 試合の時計は、下のヒットストップ中も進む
  if (passed(0)) s.ev.push(['go']);
  for (let n = 1; n <= 5; n++) if (passed(HUNT - n) || passed(END - n)) s.ev.push(['tick', n]);
  if (passed(HUNT)) breakFence(s);
  if (passed(END)) { s.over = true; s.ev.push(['timeup']); }
  s.flash = max(0, s.flash - dt * 2.4);
  s.shake = max(0, s.shake - dt * 13);
  if (s.stop > 0) { s.stop -= dt; return; }           // ヒットストップ: 当たった瞬間だけ動きを止める
  updateFx(s, dt);
  if (s.t < 0) return;
  if (!s.over) spawnMobs(s, dt);
  for (const k of s.knights) updateKnight(s, k, s.over ? STILL : k.ai ? think(s, k, dt) : input, dt);
  for (const m of s.mobs) updateMob(s, m, dt);
  s.mobs = s.mobs.filter((m) => !m.gone);
  separate(s.knights.filter((k) => k.st === 'play' && k.dash <= 0), 14);
  separate(s.mobs.filter((m) => alive(m)), 15);
}

function breakFence(s) {
  s.broken = true; s.stop = .34; s.flash = 1; s.shake = 9;
  s.ev.push(['break']);
  for (const p of PANELS) {
    for (let i = 0; i < p.len / 7; i++) {             // 砕けたルーンの破片が外へ飛び散る
      const u = rnd(s), v = 30 + rnd(s) * 130;
      s.fx.push({ k: 'shard', i: floor(rnd(s) * 5), big: rnd(s) < .45, x: p.x0 + (p.x1 - p.x0) * u, y: p.y0 + (p.y1 - p.y0) * u, z: rnd(s) * 20,
        vx: p.nx * v + (rnd(s) - .5) * 60, vy: p.ny * v + (rnd(s) - .5) * 40, vz: 50 + rnd(s) * 130, t: 0, dur: 1.1 + rnd(s) * .7 });
    }
    s.fx.push({ k: 'post', x: p.x0, y: p.y0, t: 0, dur: .8 + rnd(s) * .7 }, { k: 'dust', x: p.x0, y: p.y0 - 8, t: 0, dur: .5 });
  }
}

/* ── 騎士 ── */

const speedOf = (k) => (k.ai ? 70 : 74) + k.lv;
const canHit = (k, o) => o !== k && (o.kind ? alive(o) : o.st === 'play');
const foes = (s, k) => [...s.knights, ...s.mobs].filter((o) => canHit(k, o));
const face = (k, x, y) => { const l = hypot(x, y); if (l > .01) { k.dx = x / l; k.dy = y / l; } };

function updateKnight(s, k, input, dt) {
  k.t += dt;
  for (const c of ['cd', 'swing', 'dashCd', 'stun', 'flash', 'grow']) k[c] = max(0, k[c] - dt);

  if (k.st === 'fall') {
    k.x += k.kx * dt; k.y += k.ky * dt; k.z -= (40 + 330 * k.t) * dt;
    k.kx *= 1 - 5 * dt; k.ky *= 1 - 5 * dt;           // 横への勢いはすぐ弱まり、真下へ落ちていく
    if (k.t >= FALL) respawn(s, k);
    return;
  }
  if (k.st === 'drop') {                              // パラシュートで降下中。スティックで着地点を少し動かせる
    if (!k.ai) { k.x = clamp(k.x + input.x * 70 * dt, -70, 70); k.y = clamp(k.y + input.y * 70 * dt, -72, 74); }
    k.z = 215 * max(0, 1 - max(0, k.t - .12) / (DROP - .12)) ** 1.35;
    if (k.t >= DROP) land(s, k);
    return;
  }
  k.shield = max(0, k.shield - dt);

  if (k.wind > 0) {                                   // 構えの途中で打たれたら不発。終わったら、その向きのまま突っ込む
    k.wind = k.stun > 0 ? 0 : k.wind - dt;
    if (k.wind <= 0 && k.stun <= 0) startDash(s, k);
  }
  const free = k.stun <= 0 && k.dash <= 0 && k.wind <= 0, push = min(1, hypot(input.x, input.y));
  if (free && push > .05 && (k.ai || k.swing <= 0)) face(k, input.x, input.y);
  if (free && input.dash && k.dashCd <= 0) {
    if (!(s.broken && aim(s, k, 100, push > .05 ? k.ai ? .82 : .6 : -1, true))) aim(s, k, 80, push > .05 ? .82 : -1);
    if (k.ai) k.wind = WINDUP; else startDash(s, k);  // 見て避けられるよう、CPU だけ構えを見せる
  } else if (free && input.slash && k.cd <= 0) slash(s, k, push);

  let vx, vy;
  if (k.dash > 0) {
    k.dash = max(0, k.dash - dt); vx = k.dx * DASH_V; vy = k.dy * DASH_V;
    k.trail.push({ x: k.x, y: k.y }); if (k.trail.length > 6) k.trail.shift();
    dashHits(s, k);
  } else {                                            // スティックを離せば input が 0 になり、その場で止まる
    const v = speedOf(k) * (k.wind > 0 ? 0 : k.stun > 0 ? .35 : k.swing > 0 ? .55 : 1);
    vx = input.x * v; vy = input.y * v; k.trail.length = 0;
  }
  k.moving = push > .05 && k.dash <= 0;
  k.walk = k.moving ? k.walk + dt * 9 : 0;
  k.x += (vx + k.kx) * dt; k.y += (vy + k.ky) * dt;
  slow(k, dt);

  if (!s.broken) {                                    // 柵がある間は絶対に落ちない
    const wall = FLOOR.keep(k, 4);
    if (wall) {
      const v = k.kx * wall.nx + k.ky * wall.ny;
      if (v > 30) { k.kx -= 1.6 * v * wall.nx; k.ky -= 1.6 * v * wall.ny; ripple(s, k, wall); }
      else if (k.dash > 0) { k.dash = 0; ripple(s, k, wall); }
    }
  } else if (hypot(k.kx, k.ky) > 45) {                // はじかれている時だけ縁を越えて落ちる
    const e = RIM.edge(k);
    if (e.d > 0) fall(s, k, e);
  } else RIM.keep(k, 5);                              // 自分の足では落ちない
}

function slow(o, dt) {
  const f = exp(-5.5 * dt); o.kx *= f; o.ky *= f;
  if (hypot(o.kx, o.ky) < 4) o.kx = o.ky = 0;
}

function ripple(s, k, wall) {
  s.fx.push({ k: 'cyan', x: k.x + wall.nx * 12, y: k.y + wall.ny * 10 - 12, t: 0, dur: .28 });
  s.ev.push(['bump', k.id]);
}

// 近い相手へ軽く向きを合わせる。スティックを倒している時は、その前方だけを見る
function aim(s, k, range, cone, knightsOnly) {
  let best = null, bd = range;
  for (const o of foes(s, k)) {
    if (knightsOnly && o.kind) continue;
    const d = dist(k, o);
    if (d < bd && ((o.x - k.x) * k.dx + (o.y - k.y) * k.dy) / (d || 1) > cone) { bd = d; best = o; }
  }
  if (best) face(k, best.x - k.x, best.y - k.y);
  return best;
}

// 届く範囲を優先しつつ、最寄りの敵へ向く。ほぼ同じ近さなら前にいる方を選ぶ
function aimNearest(s, k, R) {
  let best = null, bd = 1e9;
  for (const o of foes(s, k)) {
    const x = o.x - k.x, y = o.y - k.y, d = hypot(x, y / .86) - o.r;
    if (d > R + 12) continue;
    const e = d - (x * k.dx + y * k.dy) / (hypot(x, y) || 1) * 4 + (o.shield > 0 ? 60 : 0);
    if (e < bd) { bd = e; best = o; }
  }
  if (best) face(k, best.x - k.x, best.y - k.y);
}

function slash(s, k, push) {
  const R = reach(k);
  if (k.ai) aim(s, k, R + 16, push > .05 ? .2 : -1); else aimNearest(s, k, R); // 自分は、進む向きに関係なく最寄りの敵へ振り向いて斬る
  k.cd = k.ai ? .38 : .36; k.swing = .2;
  let hit = false;
  for (const o of foes(s, k)) {
    const x = o.x - k.x, y = o.y - k.y, d = hypot(x, y / .86);
    if (d > R + o.r || (d > 12 && (x * k.dx + y * k.dy) / hypot(x, y) < (k.ai ? .1 : -.15))) continue;
    strike(s, k, o, 1 + tier(k), 150, .2, x / (d || 1) + k.dx, y / (d || 1) + k.dy);
    hit = true;
  }
  if (hit && !k.ai) s.stop = max(s.stop, .03);        // 自分の斬撃が当たった手ごたえ
  s.ev.push([hit ? 'hit' : 'slash', k.id]);
}

function startDash(s, k) {
  k.wind = 0; k.dash = DASH_T; k.dashCd = k.ai ? 1.6 : 1.5; k.swing = 0; k.hits.clear();
  s.fx.push({ k: 'dust', x: k.x - k.dx * 8, y: k.y - k.dy * 8 + 2, t: 0, dur: .4 });
  s.ev.push(['dash', k.id]);
}

function dashHits(s, k) {
  for (const o of foes(s, k)) {
    if (k.hits.has(o) || dist(k, o) > 15 * sizeOf(k) + o.r) continue;
    k.hits.add(o);
    const x = o.x - k.x, y = o.y - k.y, d = hypot(x, y) || 1, guarded = o.shield > 0;
    strike(s, k, o, 3, 340, .5, k.dx * 1.6 + x / d, k.dy * 1.6 + y / d);
    if (o.kind) { s.ev.push(['hit', k.id]); continue; } // 魔物は突き抜ける
    k.dash = 0; k.kx = -k.dx * 40; k.ky = -k.dy * 40; k.cd = .15; // 反動。縁を越えない弱さにする
    if (guarded) return;                              // バリアにははじき返されるだけ
    if (!k.ai || !o.ai) { s.stop = .075; s.shake = max(s.shake, 4.5); } // 画面を止めるのは自分が関わる時だけ
    s.ev.push(['slam', k.id, o.id]);
    return;
  }
}

function strike(s, k, o, dmg, v, stun, x, y) {
  let l = hypot(x, y) || 1;
  const heavy = v > 300, c = hypot(o.x, o.y);
  x /= l; y /= l;
  if (!k.ai && c > 30 && x * o.x + y * o.y > 0) {     // 指での操作を助ける: 外向きに当てたら、さらに外へ向ける
    x += o.x / c * .6; y += o.y / c * .6; l = hypot(x, y); x /= l; y /= l;
  }
  if (o.shield > 0) {                                 // 復帰直後の無敵バリア
    s.fx.push({ k: 'cyan', x: o.x - x * 20, y: o.y - y * 20 - 18, t: 0, dur: .28 });
    s.ev.push(['guard', k.id]);
    return;
  }
  s.fx.push({ k: 'spark', x: o.x - x * 5, y: o.y - y * 5 - 15 * sizeOf(o), t: 0, dur: heavy ? .34 : .24, big: heavy });
  o.flash = .11; o.by = k.id; o.byT = s.t + 5;
  if (o.kind) {
    o.hp -= dmg; o.stun = .25; if (o.st !== 'jump') o.t = 0;
    o.kx = x * v * (s.broken ? 1.3 : .55); o.ky = y * v * (s.broken ? 1.3 : .55);
    if (o.hp <= 0) { o.st = 'die'; o.t = 0; reward(s, o); }
    return;
  }
  // レベル差が、はじき飛ばす距離の差になる
  const f = v * (1 + .09 * (k.lv - 1)) / (1 + .07 * (o.lv - 1)) * (s.broken ? 1 : .5);
  o.kx = x * f; o.ky = y * f; o.stun = stun; o.dash = o.swing = o.wind = 0;
  if (!o.ai) s.ev.push(['ouch', o.id]);
}

// 経験値。先頭から2レベル以上離された騎士は2倍もらえ、CPU は自分より LV_GAP を超えて先へは行かない
function gain(s, k, n, x, y) {
  if (k.lv >= MAX_LV) return;
  if (max(...s.knights.map((o) => o.lv)) - k.lv >= 2) n *= 2;
  if (!k.ai) s.fx.push({ k: 'gain', n: min(6, n), x, y, t: 0, dur: 1.1 });
  const cap = k.ai ? min(MAX_LV, s.knights[0].lv + LV_GAP) : MAX_LV;
  k.xp += n;
  while (k.lv < cap && k.xp >= NEED[k.lv]) {
    k.xp -= NEED[k.lv]; k.lv++; k.grow = .6; k.r = 9 * (1 + (sizeOf(k) - 1) * .5);
    s.fx.push({ k: 'beam', id: k.id, t: 0, dur: .7 });
    if (!k.ai) s.fx.push({ k: 'word', img: 'w-levelup-s', id: k.id, x: 0, y: -66, t: 0, dur: 1 });
    s.ev.push(['level', k.id]);
  }
  if (k.lv >= MAX_LV) k.xp = 0; else k.xp = min(k.xp, NEED[k.lv] - 1);
}

function fall(s, k, e) {
  const l = hypot(k.kx, k.ky) || 1, v = clamp(l * .3, 45, 75);
  s.fx.push({ k: 'spark', big: true, x: k.x, y: k.y - 12, t: 0, dur: .36 }, { k: 'ring', x: k.x, y: k.y - 8, t: 0, dur: .3 });
  Object.assign(k, { st: 'fall', t: 0, z: 0, back: e.ny < -.3, dash: 0, swing: 0, wind: 0, stun: 0, kx: (k.kx / l + e.nx) * v, ky: (k.ky / l + e.ny) * v });
  k.falls++; k.trail.length = 0;
  const by = k.byT > s.t && k.by !== k.id ? s.knights[k.by] : null;
  if (by && !s.over) {
    by.ko++;
    s.fx.push({ k: 'word', img: 'w-ko-s', id: by.id, x: 0, y: -70, t: 0, dur: 1.1 });
    s.ev.push(['ko', by.id, k.id]);
    s.shake = max(s.shake, by.ai && k.ai ? 1.5 : 4);
    gain(s, by, 3, by.x, by.y + 26);
  }
  s.ev.push(['fall', k.id]);
}

function respawn(s, k) {
  s.fx.push({ k: 'star', x: k.x, y: k.y - k.z, t: 0, dur: .4 });
  // 乱戦の真ん中を避け、ほかの騎士からいちばん離れた所へ降ろす
  const room = ([x, y]) => min(90, ...s.knights.filter((o) => o !== k && o.st !== 'fall').map((o) => hypot(o.x - x, o.y - y)));
  const [x, y] = [[0, 4], [-50, 4], [50, 4], [0, -56], [0, 60], [-46, -50], [46, -50], [-46, 56], [46, 56]].reduce((a, b) => (room(b) > room(a) ? b : a));
  Object.assign(k, { st: 'drop', t: 0, x, y, warp: { x, y }, z: 215, kx: 0, ky: 0, dx: 1, dy: 0, shield: SHIELD, by: -1, cd: 0, dashCd: 0 });
  s.ev.push(['warp', k.id]);
}

function land(s, k) {
  k.st = 'play'; k.t = 0; k.z = 0; k.shield = SHIELD;
  s.fx.push({ k: 'warp', ...k.warp, t: 0, dur: .3 }, { k: 'chute', x: k.x, y: k.y, id: k.id, t: 0, dur: .9 }, { k: 'ring', x: k.x, y: k.y, t: 0, dur: .35 }, { k: 'dust', x: k.x, y: k.y + 2, t: 0, dur: .4 });
  s.ev.push(['land', k.id]);
  for (const o of foes(s, k)) {                       // 着地の衝撃で場所を空ける
    const d = dist(k, o) || 1;
    if (d < 38 && !(o.shield > 0)) { o.kx = (o.x - k.x) / d * 170; o.ky = (o.y - k.y) / d * 170; o.stun = .2; }
  }
}

function separate(list, gap) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], d = dist(a, b) || .1, e = (gap * (sizeOf(a) + sizeOf(b)) / 2 - d) / 2;
    if (e <= 0) continue;
    const x = (b.x - a.x) / d * e, y = (b.y - a.y) / d * e;
    a.x -= x; a.y -= y; b.x += x; b.y += y;
  }
}

/* ── ライバル(CPU) ── */

function think(s, k, dt) {
  const a = k.ai;
  a.t -= dt; a.keep -= dt; a.dash = false;
  if (k.st !== 'play' || a.t > 0) return a;
  const pace = clamp(1.05 + (s.knights[0].ko - k.ko) * .3, .12, 1.8); // 自分との点差で、CPUの積極さが変わる
  a.t = (.1 + rnd(s) * .12) / pace; a.slash = false;
  const R = reach(k), mean = s.knights.reduce((n, o) => n + o.ko, 0) / 4;
  let goal = null, gap = 5;

  // 獲物: 近い魔物。ほかの騎士のほうが近いなら後回し
  let mob = null, near = s.broken ? 58 : 1e9;
  for (const m of s.mobs) {
    if (!alive(m)) continue;
    let d = dist(k, m);
    for (const o of s.knights) if (o !== k && dist(o, m) < d) d += 24;
    if (d < near) { near = d; mob = m; }
  }
  if (s.broken) {
    let foe = s.knights[a.foe];
    if (!foe || foe.st !== 'play' || foe.shield > 0 || a.keep <= 0) {
      let best = 1e9; foe = null;
      for (const o of s.knights) {
        if (o === k || o.st !== 'play' || o.shield > 0) continue;
        const crowd = s.knights.filter((q) => q.ai && q !== k && q.ai.foe === o.id).length; // 一人に集中しすぎない
        const d = dist(k, o) + crowd * 80 + rnd(s) * 60 - clamp(o.ko - mean, -4, 4) * 24; // KOの多い騎士ほど狙われる
        if (d < best) { best = d; foe = o; }
      }
      a.foe = foe ? foe.id : -1; a.keep = 1.5 + rnd(s) * 2;
    }
    if (foe) {                                        // 相手より中央側に回り込み、外へ押し出す
      const c = hypot(foe.x, foe.y) || 1, d = dist(k, foe) || 1;
      const out = ((foe.x - k.x) * foe.x + (foe.y - k.y) * foe.y) / (d * c);
      goal = { x: foe.x * (1 - 20 / max(c, 40)), y: foe.y * (1 - 20 / max(c, 40)) };
      if (d < R + 6) a.slash = rnd(s) < (out > -.2 ? .85 : .5) * pace;
      if (k.dashCd <= 0 && d > 18 && d < 82 && out > .15 && rnd(s) < a.nerve * pace * (foe.ai ? 1 : clamp(1 + (foe.ko - mean) * .18, .35, 1.4))) { a.dash = true; goal = foe; }
    }
  }
  if (mob && (!goal || near < 26)) {
    if (!goal) { goal = mob; gap = R * .6; }
    if (dist(k, mob) < R + 4) a.slash = rnd(s) < (k.lv > s.knights[0].lv + 1 ? .35 : .8); // 自分だけ先に育ちすぎない
  }
  if (s.broken && !a.dash && RIM.edge(k).d > -24) { goal = { x: 0, y: 0 }; } // 縁からは離れる
  const x = goal ? goal.x - k.x : -k.x, y = goal ? goal.y - k.y : -k.y, d = hypot(x, y) || 1;
  a.x = d > gap ? x / d : 0; a.y = d > gap ? y / d : 0;
  return a;
}

/* ── 魔物 ── */

const alive = (m) => m.st !== 'spawn' && m.st !== 'die' && m.st !== 'fall';

function spawnMobs(s, dt) {
  s.spawn -= dt;
  const want = s.broken ? 4 : 7;
  if (s.spawn > 0 || s.mobs.length >= want) return;
  s.spawn = s.t < .5 ? .05 : s.broken ? 2.2 : .55;
  for (let n = 0; n < 12; n++) {
    const p = { x: (rnd(s) - .5) * 190, y: (rnd(s) - .5) * 210 };
    if (FLOOR.edge(p).d > -16 || s.knights.some((k) => dist(k, p) < 42) || s.mobs.some((m) => dist(m, p) < 24)) continue;
    const kind = rnd(s) < (s.t < 6 ? .25 : .45) ? 'goblin' : 'slime';
    s.mobs.push({ kind, ...p, z: 0, r: 9, dx: 1, dy: 0, kx: 0, ky: 0, hp: MOBS[kind].hp, st: 'spawn', t: 0, birth: guiding(s) ? .9 : .6, wait: .3 + rnd(s) * .6, stun: 0, flash: 0, by: -1, byT: 0, gone: false });
    return;
  }
}

function reward(s, m) {
  const k = m.byT > s.t ? s.knights[m.by] : null;
  s.fx.push({ k: 'dust', x: m.x, y: m.y - 6, t: 0, dur: .45 });
  if (!k) return;
  s.ev.push(['kill', k.id]);
  for (let i = 0; i < MOBS[m.kind].xp + 1; i++) s.fx.push({ k: 'orb', id: k.id, x: m.x + (rnd(s) - .5) * 26, y: m.y - 8 + (rnd(s) - .5) * 20, t: -i * .05, dur: .34 });
  gain(s, k, MOBS[m.kind].xp, m.x, m.y - 26);
}

function updateMob(s, m, dt) {
  m.t += dt; m.stun = max(0, m.stun - dt); m.flash = max(0, m.flash - dt);
  if (m.st === 'spawn') { if (m.t > m.birth) { m.st = 'idle'; m.t = 0; } return; }
  if (m.st === 'die') { if (m.t > .22) m.gone = true; return; }
  if (m.st === 'fall') { m.x += m.kx * dt; m.y += m.ky * dt; m.z -= (40 + 330 * m.t) * dt; if (m.t > .9) m.gone = true; return; }

  if (s.over && m.st === 'jump') { m.z = max(0, m.z - 70 * dt); if (!m.z) m.st = 'idle'; } // 試合終了。空中にいたら着地させる

  let prey = null, d = 1e9;
  for (const k of s.knights) if (k.st === 'play') { const e = dist(m, k); if (e < d) { d = e; prey = k; } }
  let vx = 0, vy = 0;
  const go = (v) => { vx = m.dx * v; vy = m.dy * v; }, enter = (st) => { m.st = st; m.t = 0; };
  if (m.stun <= 0 && !s.over) {
    if (m.kind === 'slime') {                         // ぴょんと跳ねて体をぶつける
      if (m.st === 'jump') {
        const u = clamp((m.t - .14) / .4, 0, 1);
        m.z = sin(u * PI) * 13;
        if (u > 0) go(58);
        if (prey && d < 13 && u > .2 && u < .9) { shove(s, m, prey, 75, .12); m.wait = .9; enter('idle'); m.z = 0; }
        else if (m.t > .66) { m.wait = .25 + rnd(s) * .6; enter('idle'); m.z = 0; }
      } else if (m.t > m.wait) {
        if (prey && d < 130) face(m, prey.x - m.x, prey.y - m.y); else { const a = rnd(s) * 2 * PI; m.dx = cos(a); m.dy = sin(a); }
        enter('jump');
      }
    } else if (m.st === 'raise') { if (m.t > .5) {    // 棍棒を振りかぶって叩きつける
      enter('smash');
      for (const k of s.knights) if (k.st === 'play' && dist(m, k) < 29 && (k.x - m.x) * m.dx + (k.y - m.y) * m.dy > -4) shove(s, m, k, 190, .25);
      s.fx.push({ k: 'dust', x: m.x + m.dx * 16, y: m.y + m.dy * 14, t: 0, dur: .35 });
    } } else if (m.st === 'smash') { if (m.t > .45) { m.wait = .7; enter('idle'); }
    } else if (prey) {
      face(m, prey.x - m.x, prey.y - m.y);
      if (d < 23 && m.t > m.wait) enter('raise'); else if (d > 17) go(27);
    }
  }
  m.moving = vx || vy;
  m.x += (vx + m.kx) * dt; m.y += (vy + m.ky) * dt;
  const thrown = hypot(m.kx, m.ky) > 45;
  slow(m, dt);
  if (!s.broken) FLOOR.keep(m, 5);
  else if (!thrown) RIM.keep(m, 9);
  else { const e = RIM.edge(m); if (e.d > 0) { m.st = 'fall'; m.t = 0; m.back = e.ny < -.3; reward(s, m); } }
}

function shove(s, m, k, v, stun) {
  if (k.shield > 0 || k.dash > 0) return;
  const d = dist(m, k) || 1, f = v / (1 + .08 * (k.lv - 1)) * (s.broken ? 1 : .6);
  k.kx += (k.x - m.x) / d * f; k.ky += (k.y - m.y) / d * f; k.stun = max(k.stun, stun); k.flash = .1; k.swing = 0;
  s.fx.push({ k: 'spark', x: k.x, y: k.y - 14, t: 0, dur: .22 });
  s.ev.push(['ouch', k.id]);
}

/* ── 演出の粒 ── */

function updateFx(s, dt) {
  for (const f of s.fx) {
    f.t += dt;
    if (f.vz === undefined) continue;
    f.vz -= 300 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
  }
  s.fx = s.fx.filter((f) => f.t < f.dur);
}

/* ═════════ 描画 ═════════ */

const $ = (q) => document.querySelector(q);
const canvas = $('#game'), ctx = canvas.getContext('2d', { alpha: false });
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const view = { W: 0, H: 0, cx: 0, cy: 0, top: 0, px: 1, hud: 1, followX: 0, followY: 0 };
const cam = { x: 0, y: 0, lean: 0 };
let sky = null, fences = null, clock = 0, leader = null;
const banners = [];                                   // 画面中央に出す大きな文字(画像)

const IMG = {}, SHEETS = ['arena', 'sky', 'mobs', 'posts', 'shards', 'chutes', 'circle', 'bubble', 'fence', 'slash', 'fx', 'fx-big',
  ...TEAM.map((c) => 'knight-' + c), ...['w-ready', 'w-go', 'w-brk', 'w-timeup', 'w-ko-s', 'w-levelup-s', 'cap-hunt', 'cap-launch', 'cap-revive', 'digits-xl', 'crown', 't-gain', 't-you', 't-safe', 't-exp'].map((n) => 'hud/' + n)];
const loadImages = () => Promise.all(SHEETS.map((n) => new Promise((ok, ng) => {
  const i = new Image(); i.onload = ok; i.onerror = () => ng(new Error('画像を読み込めません: ' + n)); i.src = `assets/${n}.png`; IMG[n.split('/').pop()] = i;
}))).then(() => {
  for (const n of [...TEAM.map((c) => 'knight-' + c), 'mobs']) IMG[n + ':white'] = bleach(IMG[n]);
  for (const c of TEAM) IMG[`knight-${c}:ghost`] = tint(IMG['knight-' + c], { blue: '#6fd6ff', red: '#ff9a8c', yellow: '#ffe37a', purple: '#d6a4ff' }[c]);
  IMG['knight-blue:edge'] = tint(IMG['knight-blue'], '#5cf0ff'); IMG['knight-blue:hurt'] = tint(IMG['knight-blue'], '#ff3b3b');
  fences = [0, 1, 2, 3].map((v) => [fenceLayer(v, false), fenceLayer(v, true)]);
});

function layer(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tint(img, color) {
  const c = layer(img.width, img.height), g = c.getContext('2d');
  g.drawImage(img, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}

function bleach(img) {                                // 被弾の白フラッシュ。輪郭の濃い色だけは残す
  const c = layer(img.width, img.height), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  for (const [op, color] of [['saturation', '#888'], ['color-dodge', '#d0d0d0']]) { g.globalCompositeOperation = op; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); }
  g.globalCompositeOperation = 'destination-in'; g.drawImage(img, 0, 0);
  return c;
}

// 画面の大きさぴったりに、ディザをかけた空を作る
function makeSky(W, H) {
  const c = layer(W, H), g = c.getContext('2d'), d = g.createImageData(W, H), N = 18;
  const stops = [[0, 0, 91, 204], [.3, 14, 128, 236], [.62, 62, 176, 250], [.85, 132, 214, 255], [1, 190, 236, 255]];
  const bands = Array.from({ length: N }, (_, i) => {
    const t = i / (N - 1), j = max(1, stops.findIndex((s) => s[0] >= t)), a = stops[j - 1], b = stops[j], u = (t - a[0]) / (b[0] - a[0]);
    return [1, 2, 3].map((n) => a[n] + (b[n] - a[n]) * u);
  });
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0, p = 0; y < H; y++) {
    const f = y / max(1, H - 1) * (N - 1), i = floor(f), m = ((f - i) - .5) * 2.2 + .5;
    for (let x = 0; x < W; x++, p += 4) {
      const b = bands[min(N - 1, i + (m > (bayer[(y & 3) * 4 + (x & 3)] + .5) / 16 ? 1 : 0))];
      d.data[p] = b[0]; d.data[p + 1] = b[1]; d.data[p + 2] = b[2]; d.data[p + 3] = 255;
    }
  }
  g.putImageData(d, 0, 0);
  return c;
}

const FW = 300, FH = 330, FX = 150, FY = 180;         // 柵レイヤーの大きさと原点
function fenceLayer(v, front) {
  const c = layer(FW, FH), g = c.getContext('2d');
  g.translate(FX, FY);
  for (const p of PANELS) {
    if (p.front !== front) continue;
    const w = abs(p.x1 - p.x0), l = min(p.x0, p.x1), flip = p.x1 < p.x0;
    if (w > 8) for (let i = 0; i < w; i++) {          // 斜めの辺は1ドット幅の縦帯をずらして描く
      const u = i / w, y = flip ? p.y1 + (p.y0 - p.y1) * u : p.y0 + (p.y1 - p.y0) * u;
      g.drawImage(IMG.fence, floor(u * p.len) % 64, v * 24, 1, 24, round(l) + i, round(y) - 23, 1, 24);
    } else {                                          // 縦の辺は真横から見た光の帯になる
      const top = round(min(p.y0, p.y1)), h = round(p.len), x = round(p.x0), o = p.nx > 0 ? 1 : -1;
      g.fillStyle = ['#2696f078', '#28baff90', '#1868be60', '#beffffd0'][v];
      for (let i = 0; i < 7; i++) g.fillRect(x + o * (i - 3), top - 3 - i * 3, 1, h);
      g.fillStyle = ['#a8f8ff', '#e0ffff', '#60bae2', '#fff'][v];
      g.fillRect(x + o * 4, top - 23, 1, h); g.fillRect(x - o * 3, top - 2, 1, h);
    }
  }
  const post = [0, 0, 2, 1][v];
  for (const p of [...PANELS].sort((a, b) => a.y0 - b.y0)) {
    if ((p.y0 > 90) !== front) continue;
    g.drawImage(IMG.posts, post * 32, 0, 32, 40, round(p.x0) - 16, round(p.y0) - 35, 32, 40);
  }
  return c;
}

const CLOUDS = [[0, 0, 140, 68], [142, 0, 116, 71], [0, 73, 149, 53], [151, 73, 55, 27], [0, 128, 138, 19], [140, 128, 56, 28], [198, 128, 57, 66], [0, 196, 74, 62]];
// [絵, 横の初期位置, 縦(画面比), 流れる速さ, カメラに対する動き]
const DRIFT = [[6, 20, .74, 1.2, .1], [7, 330, .2, 1.4, .1], [3, 60, .3, 3, .12], [5, 250, .5, 3.4, .14], [4, 180, .1, 4, .16], [3, 400, .66, 3.2, .14], [4, 40, .88, 4.4, .18],
  [0, 10, .2, 6, .25], [1, 290, .62, 7, .28], [2, 480, .4, 6.4, .26],
  [2, 0, .93, 8, .34], [0, 120, .97, 9, .36], [1, 250, .94, 8.4, .35], [2, 390, .98, 9.4, .38], [0, 520, .95, 8.8, .36], [1, 660, .98, 9.2, .37]];
function drawSky() {
  const { W, H } = view;
  ctx.drawImage(sky, 0, 0);
  const span = max(W, 640) + 170;
  for (const [i, x, y, v, par] of DRIFT) {
    const [sx, sy, w, h] = CLOUDS[i];
    const px = ((x + clock * v - (cam.x + cam.lean) * par) % span + span) % span - 160;
    if (px < W) ctx.drawImage(IMG.sky, sx, sy, w, h, round(px), round(H * y - h / 2 - cam.y * par), w, h);
  }
}

function ellipse(x, y, rx, ry, color, alpha = 1) {
  ctx.globalAlpha = alpha; ctx.fillStyle = color;
  for (let j = -ry; j <= ry; j++) { const w = round(rx * Math.sqrt(1 - (j / (ry + .5)) ** 2)); ctx.fillRect(round(x) - w, round(y) + j, w * 2, 1); }
  ctx.globalAlpha = 1;
}
function ring(x, y, rx, ry, color, w = 2) {
  ctx.fillStyle = color;
  for (let i = 0, n = ceil(rx * 7); i < n; i++) { const a = i / n * 2 * PI; ctx.fillRect(round(x + cos(a) * rx), round(y + sin(a) * ry), w, w); }
}
function sprite(img, col, row, w, h, ax, ay, x, y, flip) {
  if (flip) {
    ctx.save(); ctx.translate(round(x), round(y)); ctx.scale(-1, 1);
    ctx.drawImage(img, col * w, row * h, w, h, -ax, -ay, w, h); ctx.restore();
  } else ctx.drawImage(img, col * w, row * h, w, h, round(x) - ax, round(y) - ay, w, h);
}

// 騎士はレベルに応じて大きく描く。拡大した絵は使う時に作って覚えておき、古いレベルの分は捨てる
const grown = new Map();
function big(name, w, h, lv) {
  const key = name + '/' + lv;
  if (grown.has(key)) return grown.get(key);
  const src = IMG[name], z = sizeOf({ lv }), W = round(w * z), H = round(h * z), cols = floor(src.width / w), rows = floor(src.height / h);
  const c = layer(cols * W, rows * H), g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) g.drawImage(src, x * w, y * h, w, h, x * W, y * H, W, H);
  grown.delete(name + '/' + (lv - 2)); grown.set(key, c);
  return c;
}
function grownSprite(name, lv, col, row, w, h, ax, ay, x, y, flip) {
  const z = sizeOf({ lv });
  sprite(lv > 1 ? big(name, w, h, lv) : IMG[name], col, row, round(w * z), round(h * z), round(ax * z), round(ay * z), x, y, flip);
}

function knightPose(s, k) {                           // [列, 行, 左右反転]
  const side = abs(k.dx) > abs(k.dy) * .85, row = side ? 1 : k.dy > 0 ? 0 : 2, left = k.dx < 0;
  if (k.st === 'drop') return [2, 3, false];
  if (s.over && k.st === 'play') return [k === ranking(s)[0] ? 4 : 5, 3, false];
  if (k.stun > 0) return [0, 3, k.kx > 0];
  if (k.dash > 0 || k.wind > 0) return [5, row, left];
  if (k.swing > 0) return [4, row, left];
  if (k.t < .22 && k.falls) return [3, 3, false];     // 着地
  if (k.moving) return [[0, 1, 2, 1][floor(k.walk) % 4], row, side && left];
  return [floor(clock * 2 + k.id * .5) % 2 ? 3 : 1, row, side && left];
}

function drawKnight(s, k) {
  const name = 'knight-' + TEAM[k.id], x = k.x + (k.wind > 0 ? floor(clock * 30) % 2 * 2 - 1 : 0), y = k.y - k.z, [col, row, flip] = knightPose(s, k);
  const lv = k.grow > 0 && !calm.matches && floor(k.grow * 12) % 2 ? k.lv - 1 : k.lv, z = sizeOf({ lv }); // 育った瞬間は前の大きさと交互に見せる
  const body = (v, px, py) => grownSprite(name + v, lv, col, row, 80, 52, 40, 47, px, py, flip);
  if (k.st === 'drop') sprite(IMG.chutes, 0, k.id, 64, 66, 32, 62, x + sin(k.t * 4) * 2, y - 34 * z);
  k.trail.forEach((p, i) => { if (i % 2 === 0) { ctx.globalAlpha = .22 + i * .1; body(':ghost', p.x, p.y); } });
  ctx.globalAlpha = 1;
  if (!k.ai) {                                        // 自分だけ太い輪郭。被弾中は体を白くせず、輪郭を赤くする
    for (const [i, j] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1]]) body(k.flash > 0 ? ':hurt' : ':edge', x + i, y + j);
  }
  body((k.ai && k.flash > 0) || (k.wind > 0 && floor(clock * 14) % 2) ? ':white' : '', x, y);
  if (k.swing > 0) {
    const q = clamp(round(atan2(k.dy, abs(k.dx)) / (PI / 4)), -2, 2) + 2, u = 1 - k.swing / .2;
    sprite(IMG.slash, q * 4 + (u < .2 ? 0 : u < .55 ? 1 : u < .8 ? 2 : 3), tier(k), 104, 104, 52, 52, x, y - 14 * z, k.dx < 0);
  }
  if (k.st === 'drop' || (k.shield > 0 && (k.shield > .9 || floor(k.shield * 12) % 2))) grownSprite('bubble', lv, floor(clock * 7) % 4, 0, 56, 58, 28, 48, x, y);
  if (k === leader && k.st === 'play') ctx.drawImage(IMG.crown, round(x) - 5, round(y - 47 * z) - 8);
}

// 自分の目印。何よりも手前に、画面からはみ出さない位置へ出す。無敵の間は名前の代わりに残り時間を見せる
function drawMarker(s, k) {
  if (s.over) return;
  const ox = view.cx - cam.x - cam.lean, oy = view.cy - cam.y, safe = k.st === 'drop' || (k.st === 'play' && k.shield > 0);
  const lift = k.st === 'fall' ? 34 : 47 * sizeOf(k) + (safe ? 6 : k === leader ? 10 : 2);
  const x = round(clamp(k.x, 28 - ox, view.W - 28 - ox)), y = round(clamp(k.y - k.z - lift, view.top + 28 - oy, view.H - 8 - oy)) + (floor(clock * 4) % 2);
  for (let i = 0; i < 7; i++) { ctx.fillStyle = '#0c0e3a'; ctx.fillRect(x - 8 + i, y - 9 + i, 17 - i * 2, 3); }
  for (let i = 0; i < 6; i++) { ctx.fillStyle = i ? (safe ? '#ffd23e' : '#4ad8ff') : '#fff'; ctx.fillRect(x - 6 + i, y - 8 + i, 13 - i * 2, 1); }
  const tag = IMG[safe ? 't-safe' : 't-you'];
  ctx.drawImage(tag, x - (tag.width >> 1), y - 10 - tag.height - (safe ? 5 : 0));
  if (safe) {
    ctx.fillStyle = '#0c0e3a'; ctx.fillRect(x - 17, y - 15, 34, 5);
    ctx.fillStyle = '#ffd23e'; ctx.fillRect(x - 16, y - 14, round(32 * min(1, k.shield / SHIELD)), 3);
  }
}

// 序盤の案内: 魔物が出る所に光の柱と矢印、最寄りの魔物にもらえる経験値、自分の足元にその方角
function drawGuide(s, me) {
  if (!guiding(s) || me.st !== 'play') return;
  let best = null, bd = 1e9;
  for (const m of s.mobs) {
    if (m.st === 'die' || m.st === 'fall') continue;
    const d = dist(me, m);
    if (d < bd) { bd = d; best = m; }
    if (m.st !== 'spawn') continue;
    const w = 9, x = round(m.x), y = round(m.y);
    for (let i = 0; i < 5; i++) { ctx.globalAlpha = .34 - i * .06; ctx.fillStyle = '#d9a0ff'; ctx.fillRect(x - w, y - 12 - i * 12, w * 2, 12); }
    ctx.globalAlpha = 1;
  }
  if (!best) return;
  const x = round(best.x), y = round(best.y - best.z) - (best.kind === 'slime' ? 26 : 38) - (floor(clock * 4) % 2) * 2, i = IMG['t-gain'];
  ctx.fillStyle = '#0c0e3a'; for (let j = 0; j < 6; j++) ctx.fillRect(x - 6 + j, y + j, 13 - j * 2, 3);
  ctx.fillStyle = '#ffd23e'; for (let j = 0; j < 5; j++) ctx.fillRect(x - 4 + j, y + 1 + j, 9 - j * 2, 1);
  ctx.drawImage(i, 0, (MOBS[best.kind].xp - 1) * 15, 50, 15, x - 25, y - 16, 50, 15);
  if (bd > 58) {
    const a = atan2(best.y - me.y, best.x - me.x);
    for (let j = 0; j < 3; j++) {
      const q = 22 + j * 7 + floor(clock * 6) % 3, px = round(me.x + cos(a) * q), py = round(me.y + sin(a) * q * .8);
      ctx.fillStyle = '#0c0e3a'; ctx.fillRect(px - 3, py - 3, 6, 6); ctx.fillStyle = '#ffd23e'; ctx.fillRect(px - 2, py - 2, 4, 4);
    }
  }
}

function drawMob(m) {
  if (m.st === 'spawn') {
    const u = m.t / m.birth; ring(m.x, m.y, 5 + u * 9, 2 + u * 5, '#b06cff', 1); ring(m.x, m.y, 3 + u * 6, 1 + u * 3, '#f2d8ff', 1);
    if (u < .45 || floor(m.t * 24) % 2) return;
  }
  let col, row = 0, flip = false;
  if (m.kind === 'slime') {
    const u = m.t;
    col = m.stun > 0 || m.st === 'die' ? 5 : m.st === 'jump' ? (u < .14 ? 1 : u < .24 ? 2 : u < .52 ? 3 : 4) : m.t < .1 && m.wait < .85 ? 1 : 0;
    flip = m.dx < 0;
  } else {
    const side = abs(m.dx) > abs(m.dy) * .85;
    row = side ? 2 : m.dy > 0 ? 1 : 3; flip = side && m.dx < 0;
    col = m.stun > 0 || m.st === 'die' ? 5 : m.st === 'raise' ? 3 : m.st === 'smash' ? 4 : m.moving ? [0, 1, 2, 1][floor(clock * 7 + m.wait * 9) % 4] : 1;
  }
  sprite(IMG[m.flash > 0 || m.st === 'die' ? 'mobs:white' : 'mobs'], col, row, 56, 52, 28, 46, m.x, m.y - m.z, flip);
}

function drawFaller(o) {                              // 小さくなりながら回って落ちる
  const size = [1, .86, .72, .58, .44, .32][min(5, floor(o.t / (o.kind ? .9 : FALL) * 6))] * sizeOf(o), turn = floor(o.t * 11) % 4;
  ctx.save(); ctx.translate(round(o.x), round(o.y - o.z - 16)); ctx.rotate(turn * PI / 2); ctx.scale(size, size);
  if (o.kind) ctx.drawImage(IMG.mobs, 5 * 56, (o.kind === 'slime' ? 0 : 1) * 52, 56, 52, -28, -32, 56, 52);
  else ctx.drawImage(IMG['knight-' + TEAM[o.id]], 80, 156, 80, 52, -40, -29, 80, 52);
  ctx.restore();
}

const STRIP = { spark: [0, 4], cyan: [1, 4], dust: [2, 5], star: [3, 5] };
function drawFx(s, f) {
  if (f.t < 0) return;
  const u = f.t / f.dur, k = f.id === undefined ? null : s.knights[f.id];
  if (STRIP[f.k]) {
    const [row, n] = STRIP[f.k], c = min(n - 1, floor(u * n));
    if (f.big) sprite(IMG['fx-big'], c, 0, 96, 96, 48, 48, f.x, f.y); else sprite(IMG.fx, c, row, 48, 48, 24, 24, f.x, f.y);
    return;
  }
  switch (f.k) {
    case 'shard': if (u < .7 || floor(f.t * 20) % 2) sprite(IMG.shards, f.i, f.big ? 0 : 1, 22, 22, 11, 11, f.x, f.y - f.z, floor(f.t * 9) % 2 === 0); break;
    case 'post': if (u < .7 || floor(f.t * 18) % 2) sprite(IMG.posts, 3, 0, 32, 40, 16, 35, f.x, f.y); break;
    case 'bit': ctx.fillStyle = f.c; ctx.fillRect(round(f.x), round(f.y - f.z), floor(f.t * 8 + f.i) % 2 ? 3 : 2, floor(f.t * 8 + f.i) % 2 ? 2 : 3); break;
    case 'orb': { const e = u * u, x = f.x + (k.x - f.x) * e, y = f.y + (k.y - 18 - f.y) * e; ctx.fillStyle = '#18a0e8'; ctx.fillRect(round(x) - 2, round(y) - 2, 5, 5); ctx.fillStyle = '#d8ffff'; ctx.fillRect(round(x) - 1, round(y) - 1, 3, 3); break; }
    case 'ring': ring(f.x, f.y, 8 + u * 40, 5 + u * 27, u < .5 ? '#fff' : '#8ff0ff', u < .6 ? 2 : 1); break;
    case 'beam': { // レベルアップの光の柱
      if (k.st !== 'play') break;
      const w = round(16 * (1 - u)); ctx.globalAlpha = .45; ctx.fillStyle = '#ffe88a'; ctx.fillRect(round(k.x) - w, round(k.y) - 92, w * 2, 94);
      ctx.globalAlpha = .8; ctx.fillStyle = '#fffbe0'; ctx.fillRect(round(k.x) - ceil(w / 2), round(k.y) - 92, w, 94); ctx.globalAlpha = 1;
      ring(k.x, k.y, 8 + u * 16, 5 + u * 10, '#ffe88a', 2); break;
    }
    case 'chute': sprite(IMG.chutes, 1, f.id, 64, 66, 32, 62, f.x + u * 26, f.y - 30 - u * u * 120, false); break;
    case 'gain': if (u < .8 || floor(f.t * 20) % 2) ctx.drawImage(IMG['t-gain'], 0, (f.n - 1) * 15, 50, 15, round(f.x) - 25, round(f.y - min(14, f.t * 50)) - 15, 50, 15); break;
    case 'word': { const i = IMG[f.img], up = min(8, floor(u * 24)); if (u < .8 || floor(f.t * 20) % 2) ctx.drawImage(i, round(k.x) - (i.width >> 1), round(k.y - k.z + f.y * sizeOf(k)) - up - i.height); break; }
  }
}

function drawWarp({ x, y }, open) {                   // 復帰: 中央の魔法陣と光の筋
  const f = floor(clock * 9) % 12, h = max(2, round(84 * open));
  ctx.drawImage(IMG.circle, f % 6 * 128, floor(f / 6) * 84, 128, 84, round(x) - 64, round(y) - (h >> 1), 128, h);
  ctx.fillStyle = '#a6f6ff';
  for (const [w, a] of [[34, .12], [22, .14], [10, .2]]) { ctx.globalAlpha = a * open; ctx.fillRect(round(x) - w, round(y) - 230, w * 2, 230); }
  ctx.globalAlpha = 1;
}

function draw(s, dt) {
  const me = s.knights[0], on = me.st === 'play', ease = 1 - exp(-(on ? 5 : 2.5) * dt);
  cam.x += ((on ? me.x * view.followX : 0) - cam.x) * ease; cam.y += ((on ? me.y * view.followY : 0) - cam.y) * ease;
  let lean = 0;                                       // 左右へ落ちた騎士が画面の外に切れないよう、カメラを寄せる
  for (const k of s.knights) if (k.st === 'fall') { const x = k.x - cam.x; lean += (x < 0 ? -1 : 1) * clamp(abs(x) + 24 - view.W / 2, 0, k.id && k.by ? 14 : 32); }
  cam.lean += (lean - cam.lean) * (1 - exp(-10 * dt));
  leader = ranking(s)[0]; if (!leader.ko) leader = null;
  drawSky();
  const q = calm.matches ? 0 : s.shake;
  ctx.setTransform(1, 0, 0, 1, round(view.cx - cam.x - cam.lean + sin(clock * 71) * q), round(view.cy - cam.y + cos(clock * 83) * q));

  const falling = [...s.knights, ...s.mobs].filter((o) => o.st === 'fall');
  for (const o of falling) if (o.back) drawFaller(o); // 奥へ落ちた者は島の後ろに隠れる
  ctx.drawImage(IMG.arena, -135, -144);
  for (const k of s.knights) if (k.st === 'drop') drawWarp(k.warp, min(1, k.t / .25));
  for (const f of s.fx) if (f.k === 'warp') drawWarp(f, 1 - f.t / f.dur);
  if (!s.broken) ctx.drawImage(fences[fenceState(s)][0], -FX, -FY);

  const actors = [...s.knights, ...s.mobs].filter((o) => o.st !== 'fall').sort((a, b) => (a === me) - (b === me) || a.y - b.y); // 自分は常に手前
  for (const o of actors) ellipse(o.x, o.y, max(5, 10 - o.z * .025) * sizeOf(o), round(max(2, 4 - o.z * .01) * sizeOf(o)), '#2a1c4a', o.st === 'spawn' || o.st === 'die' ? .12 : .3);
  if (me.st === 'play' && !s.over) { const z = sizeOf(me); ring(me.x, me.y, 14 * z, 7 * z, '#0c3cb8', 2); ring(me.x, me.y, 13 * z, 6 * z, '#4ad8ff', 2); }
  for (const o of actors) o.kind ? drawMob(o) : drawKnight(s, o);
  if (!s.broken) ctx.drawImage(fences[fenceState(s)][1], -FX, -FY);
  for (const o of falling) if (!o.back) drawFaller(o);
  drawGuide(s, me);
  for (const f of s.fx) drawFx(s, f);
  drawMarker(s, me);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawBanners(s, dt);
  if (s.flash > 0 && !calm.matches) { ctx.globalAlpha = min(.9, s.flash); ctx.fillStyle = '#f4ffff'; ctx.fillRect(0, 0, view.W, view.H); ctx.globalAlpha = 1; }
}

// 柵の見た目: ふだんは明滅 → 残り8秒でひび → 残り3秒は限界の点滅
function fenceState(s) {
  const left = HUNT - s.t;
  if (left < 3) return floor(clock * (left < 1.2 ? 20 : 11)) % 2 ? 3 : 2;
  if (left < 8) return floor(clock * 5) % 5 ? 2 : 1;
  return floor(clock * 2.4) % 2;
}

function drawBanners(s, dt) {
  const x = view.W >> 1, y = round(view.cy - 62);
  const pop = (t) => (calm.matches ? 1 : t < .05 ? 3 : t < .1 ? 2 : 1);
  for (const b of banners) {
    b.t += dt;
    if (b.t < 0 || b.t >= b.dur || (b.t > b.dur - .25 && floor(b.t * 24) % 2)) continue;
    const i = IMG[b.img], z = b.small ? 1 : pop(b.t);
    ctx.drawImage(i, x - (i.width * z >> 1), y + (b.dy || 0) - (i.height * z >> 1), i.width * z, i.height * z);
  }
  for (let i = banners.length; i--;) if (banners[i].t >= banners[i].dur) banners.splice(i, 1);
  const left = (s.broken ? END : HUNT) - s.t;         // 柵が砕ける前と、試合終了前の5カウント
  if (left > 0 && left <= 5) {
    const n = ceil(left), z = pop(n - left);
    ctx.drawImage(IMG['digits-xl'], n * 30, 0, 30, 42, x - 15 * z, y - 21 * z, 30 * z, 42 * z);
  }
}

/* ═════════ 入力 ═════════ */

const keys = new Set(), held = new Map();             // held: pointerId → 押しているボタン
let stick = null;
const tap = { slash: 0, dash: 0 };                    // 押した直後を少しだけ覚えておく(先行入力)
const STICK_R = 32;                                   // つまみが動く半径(ドット)。土台の半径51 − つまみの半径19

function readInput(dt) {
  tap.slash = max(0, tap.slash - dt); tap.dash = max(0, tap.dash - dt);
  let x = stick ? stick.x : 0, y = stick ? stick.y : 0;
  if (!stick) {
    const on = (...c) => (c.some((k) => keys.has(k)) ? 1 : 0);
    x = on('ArrowRight', 'KeyD') - on('ArrowLeft', 'KeyA'); y = on('ArrowDown', 'KeyS') - on('ArrowUp', 'KeyW');
    const l = hypot(x, y); if (l > 1) { x /= l; y /= l; }
  }
  return { x, y, slash: tap.slash > 0 || [...held.values()].includes('slash') || keys.has('Space') || keys.has('KeyJ'), dash: tap.dash > 0 };
}
function releaseStick() { stick = null; $('#stick').classList.remove('on'); }
function releaseAll() {                               // 指が離れた・画面を離れたら必ず全部止める
  releaseStick(); keys.clear(); held.clear(); tap.slash = tap.dash = 0;
  for (const b of [$('#slash'), $('#dash')]) b.classList.remove('on');
}
function moveStick(e) {
  const R = STICK_R * view.hud;
  let x = e.clientX - stick.x0, y = e.clientY - stick.y0;
  const d = hypot(x, y);
  if (d > R * 1.35) { stick.x0 += x * (1 - R * 1.35 / d); stick.y0 += y * (1 - R * 1.35 / d); } // 遠くへ引いたら台座がついてくる
  const l = min(1, d / R), m = l < .1 ? 0 : .08 + .92 * ((l - .1) / .9) ** 1.4; // 少し倒せばゆっくり、端で全速
  if (d > 0) { x /= d; y /= d; }
  stick.x = x * m; stick.y = y * m;
  $('#stick').style.transform = `translate(${stick.x0}px,${stick.y0}px)`;
  $('#knob').style.transform = `translate(${x * l * R}px,${y * l * R}px)`;
}
const grab = (el, id) => { try { el.setPointerCapture(id); } catch { /* 既に離れた指 */ } };

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (mode !== 'play' || stick || (e.pointerType === 'mouse' && e.button)) return;
  grab(canvas, e.pointerId);
  stick = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 };
  moveStick(e);
  $('#stick').classList.add('on');
});
canvas.addEventListener('pointermove', (e) => { e.preventDefault(); if (stick?.id === e.pointerId) moveStick(e); });
for (const b of ['slash', 'dash']) {
  const el = $('#' + b);
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (mode !== 'play' || (e.pointerType === 'mouse' && e.button)) return;
    grab(el, e.pointerId); held.set(e.pointerId, b); el.classList.add('on');
    tap[b] = .2;
  });
}
// 離した合図は要素の外でも届くように window で受ける
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) addEventListener(type, (e) => {
  if (stick?.id === e.pointerId) releaseStick();
  const b = held.get(e.pointerId);
  if (b) { held.delete(e.pointerId); if (![...held.values()].includes(b)) $('#' + b).classList.remove('on'); }
}, true);

const GAME_KEYS = /^(Arrow(Up|Down|Left|Right)|Key[WASDJKPX]|Space|Shift(Left|Right)|Escape)$/;
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || !GAME_KEYS.test(e.code)) return;
  if (mode === 'pause' && (e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) { e.preventDefault(); resume(); return; }
  if (mode !== 'play') return;
  e.preventDefault();
  if (e.code === 'Escape' || e.code === 'KeyP') { pause(); return; }
  keys.add(e.code);
  if (!e.repeat && /^(Shift|KeyK|KeyX)/.test(e.code)) tap.dash = .2;
});
addEventListener('keyup', (e) => keys.delete(e.code));

// ピンチ・ダブルタップ拡大・長押しメニュー・引っぱり更新を止める
for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu', 'dblclick', 'selectstart', 'dragstart', 'touchmove']) {
  document.addEventListener(type, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
}
for (const el of [canvas, $('#slash'), $('#dash')]) el.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });

/* ═════════ UI ═════════ */

let mode = 'title', game = newGame(1), last = 0, soundOn = true;
const tour = { step: 0, used: 0 };                    // 最初の試合だけ出す操作の案内
const setMode = (m) => { mode = m; document.body.dataset.mode = m; };

/* ── 音: 効果音はその場で合成、曲は mp3 ── */
const bgm = { hunt: new Audio('assets/audio/hunt.mp3'), brawl: new Audio('assets/audio/brawl.mp3') };
for (const a of Object.values(bgm)) { a.preload = 'auto'; a.loop = true; }
let ac = null, bus = null, hiss = null, playing = null, wokeAt = -1e9;

function unlockAudio() {                              // 必ずボタンの click から呼ぶ
  if (!ac && window.AudioContext) {
    ac = new AudioContext(); bus = ac.createGain(); bus.gain.value = soundOn ? .5 : 0;
    const comp = ac.createDynamicsCompressor(); bus.connect(comp).connect(ac.destination);
    hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    for (const a of Object.values(bgm)) { a.muted = true; a.play().then(() => { if (playing !== a) { a.pause(); a.currentTime = 0; } a.muted = !soundOn; }).catch(() => {}); }
  }
  if (ac && ac.state !== 'running') { wokeAt = performance.now(); ac.resume().catch(() => {}); }
}
function music(name) {
  if (playing) playing.pause();
  playing = name ? bgm[name] : null;
  if (playing) { playing.currentTime = 0; playing.muted = !soundOn; playing.play().catch(() => {}); }
}
// 曲に埋もれないよう、効果音ごとに実測して揃えた音量
const VOL = {
  slash: 11, hit: 8, kill: 5, dash: 11, slam: 3.2, ouch: 9, guard: 5, bump: 7, level: 2.5, fall: 2.9, ko: 3.9,
  warp: 2.4, land: 3.9, break: 1.8, tick: 11, ready: 4.2, go: 5.4, timeup: 1.4, win: 2.5, lose: 1.8, tap: 13,
};
let vol = 1;
function tone(type, f0, f1, t, v, at = 0) {
  const o = ac.createOscillator(), g = ac.createGain(), T = ac.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(f0, T); o.frequency.exponentialRampToValueAtTime(max(20, f1), T + t);
  g.gain.setValueAtTime(v * vol, T); g.gain.exponentialRampToValueAtTime(.0008, T + t);
  o.connect(g).connect(bus); o.start(T); o.stop(T + t + .02);
}
function noise(type, f0, f1, t, v, at = 0, q = 1) {
  const n = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(), T = ac.currentTime + at;
  n.buffer = hiss; n.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, T); b.frequency.exponentialRampToValueAtTime(f1, T + t);
  g.gain.setValueAtTime(v * vol, T); g.gain.exponentialRampToValueAtTime(.0008, T + t);
  n.connect(b).connect(g).connect(bus); n.start(T, Math.random() * .5); n.stop(T + t + .02);
}
const tune = (type, notes, step, len, v) => notes.forEach((f, i) => f && tone(type, f, f, len, v, i * step));
const SFX = {
  slash() { noise('bandpass', 1700, 5200, .12, .5, 0, 1.4); },
  hit() { noise('bandpass', 2400, 900, .09, .5); tone('square', 340, 120, .1, .2); },
  kill() { tune('square', [523, 784, 1047], .045, .09, .12); noise('lowpass', 1800, 300, .14, .4); },
  dash() { noise('bandpass', 420, 2600, .22, .6, 0, .8); tone('sawtooth', 110, 260, .18, .08); },
  slam() { tone('triangle', 170, 42, .32, .9); noise('lowpass', 1400, 200, .22, .8); tone('square', 620, 80, .14, .18); },
  ouch() { tone('square', 240, 90, .13, .2); noise('lowpass', 900, 200, .1, .4); },
  guard() { tone('sine', 1568, 1500, .22, .18); tone('sine', 2349, 2300, .16, .1); },
  bump() { tone('sine', 988, 1480, .16, .16); tone('triangle', 1976, 1400, .12, .08); },
  level() { tune('square', [523, 659, 784, 1047], .06, .12, .13); tune('triangle', [262, 330, 392, 523], .06, .16, .22); },
  tick(n) { tone('square', n > 1 ? 784 : 1175, n > 1 ? 784 : 1175, .1, .18); },
  ready() { tune('square', [392, 392], .28, .12, .14); },
  go() { tone('square', 784, 784, .34, .16); tone('square', 1175, 1175, .34, .12); },
  break() {
    tone('triangle', 110, 28, 1.1, 1); noise('lowpass', 900, 90, .8, 1); noise('highpass', 3000, 7000, .5, .5);
    for (let i = 0; i < 14; i++) tone('sine', 1800 + Math.random() * 4200, 1500 + Math.random() * 2000, .12 + Math.random() * .4, .13, Math.random() * .4);
  },
  fall() { tone('sine', 1300, 170, .85, .2); },
  ko() { tone('triangle', 220, 50, .3, .7); tune('square', [659, 988, 1319], .07, .14, .14); },
  warp() { tune('sine', [523, 784, 1047, 1568, 2093], .07, .3, .13); noise('highpass', 5000, 9000, .5, .08); },
  land() { tone('triangle', 130, 45, .18, .8); noise('lowpass', 700, 200, .14, .5); },
  timeup() { for (let i = 0; i < 8; i++) tone('square', i % 2 ? 1976 : 1760, i % 2 ? 1976 : 1760, .07, .11, i * .06); tone('triangle', 196, 98, .7, .5, .1); },
  win() { tune('square', [523, 523, 523, 698, 0, 622, 698, 0, 880, 1047], .12, .2, .14); tune('triangle', [175, 0, 175, 233, 0, 208, 233, 0, 294, 349], .12, .24, .35); },
  lose() { tune('square', [523, 494, 466, 440, 0, 349], .15, .22, .12); tune('triangle', [131, 0, 117, 0, 0, 87], .15, .3, .35); },
  tap() { tone('square', 659, 988, .08, .13); },
};
// 起動した直後は動き出す前でも予約しておく(最初の READY の音が抜けないように)
function sfx(name, arg, far) {
  if (!ac || !soundOn || (ac.state !== 'running' && performance.now() - wokeAt > 400)) return;
  vol = VOL[name] * (far ? .3 : 1);                   // 自分に関係ない音は遠くに
  SFX[name](arg);
}
function setSound(on) {
  soundOn = on;
  if (bus) bus.gain.value = on ? .5 : 0;
  for (const a of Object.values(bgm)) a.muted = !on;
  $('#sound').firstElementChild.src = `assets/hud/sound-${on ? 'on' : 'off'}.png`;
  $('#sound').setAttribute('aria-label', on ? '音を消す' : '音を出す');
  try { localStorage.setItem('runebreak-sound', on ? '1' : '0'); } catch { /* 保存できない環境 */ }
}

/* ── HUD(すべて画像) ── */
function sized(img) {                                 // 元画像の寸法を CSS に渡し、整数倍で表示する
  const set = () => { img.style.setProperty('--w', img.naturalWidth); img.style.setProperty('--h', img.naturalHeight); };
  img.addEventListener('load', set); if (img.complete && img.naturalWidth) set();
  return img;
}
const pic = (name, cls = '', alt = '') => { const i = new Image(); i.className = cls; i.alt = alt; i.src = `assets/hud/${name}.png`; return sized(i); };
const box = (cls, ...kids) => { const d = document.createElement('div'); d.className = cls; d.append(...kids); return d; };
function digits(el, value, row = 0) {                 // 数字をスプライトで並べる
  const key = value + '/' + row;
  if (el.dataset.v === key) return el;
  el.dataset.v = key; el.setAttribute('role', 'img'); el.setAttribute('aria-label', value);
  el.replaceChildren(...String(value).split('').map((n) => { const i = document.createElement('i'); i.style.setProperty('--n', n); i.style.setProperty('--r', row); return i; }));
  return el;
}
const number = (value, cls = 'num', row = 0) => { const s = document.createElement('span'); s.className = cls; return digits(s, value, row); };

const chips = TEAM.map((c, i) => {
  const el = box('chip', pic(i ? 'chip' : 'chip-me'), pic('face-' + c, 'face', ['自分', '赤', '黄', '紫'][i]), pic('crown', 'crown'), number(0));
  $('#score').append(el);
  return el;
});
const shown = {};
const changed = (k, v) => shown[k] !== v && ((shown[k] = v), true);

function updateHud(s) {
  const me = s.knights[0], left = clamp((s.broken ? END : HUNT) - max(0, s.t), 0, 60);
  digits($('#sec'), String(ceil(left)).padStart(2, '0'), left <= 10 ? 2 : s.broken ? 0 : 1);
  digits($('#lv'), me.lv);
  if (changed('phase', s.broken)) { $('#phase').src = `assets/hud/ic-${s.broken ? 'break' : 'fence'}.png`; $('#phase').alt = ''; $('#until').src = `assets/hud/t-${s.broken ? 'end' : 'fence'}.png`; $('#until').alt = s.broken ? '試合終了まで' : '柵が砕けるまで'; }
  if (changed('xp', me.lv * 10 + me.xp)) $('#xp').style.setProperty('--fill', me.lv >= MAX_LV ? 1 : me.xp / NEED[me.lv]);
  const wait = ceil(me.dashCd / 1.5 * 20) * 5;
  if (changed('wait', wait)) $('#dash').style.setProperty('--wait', wait + '%');
  const top = ranking(s)[0];
  s.knights.forEach((k, i) => {
    digits(chips[i].querySelector('.num'), k.ko);
    chips[i].classList.toggle('lead', k === top && k.ko > 0); chips[i].classList.toggle('two', k.ko > 9);
  });
  // 操作の案内: 動く → 斬る → 体当たり、の順に1つずつ
  const tip = tour.step === 0 ? 'move' : tour.step === 1 ? 'slash' : tour.step === 2 && s.t > 8 ? 'dash' : '';
  if (changed('tip', tip)) { const el = $('#tip'); if (tip) { el.src = `assets/hud/cap-${tip}.png`; el.alt = { move: 'ドラッグで移動', slash: '長押しで連続斬り', dash: '体当たり' }[tip]; $('#hud').dataset.tip = tip; } else delete $('#hud').dataset.tip; }
}
function followTour(s, input, dt) {
  if (tour.step > 2 || s.t < 0) return;
  if ([hypot(input.x, input.y) > .2, input.slash, s.knights[0].dash > 0][tour.step]) tour.used += dt;
  if (tour.used > [.5, .25, 0][tour.step]) { tour.step++; tour.used = 0; }
}

function react(s) {                                   // 出来事 → 音・大きな文字・HUD
  for (const [name, id, other] of s.ev) {
    const mine = id === 0 || other === 0;
    switch (name) {
      case 'go': sfx('go'); music('hunt'); banners.push({ img: 'w-go', t: 0, dur: .8 }, { img: 'cap-hunt', t: -.8, dur: 2.4, small: true }, { img: 't-exp', t: -.8, dur: 2.4, small: true, dy: 24 }); break;
      case 'tick': sfx('tick', id); break;
      case 'break': sfx('break'); music('brawl'); banners.push({ img: 'w-brk', t: 0, dur: 1.7 }, { img: 'cap-launch', t: -.5, dur: 2.6, small: true, dy: 44 }); break;
      case 'timeup': music(null); sfx('timeup'); banners.push({ img: 'w-timeup', t: 0, dur: 2 }); break;
      case 'ko': sfx('ko', 0, !mine); chips[id].classList.remove('pop'); void chips[id].offsetWidth; chips[id].classList.add('pop'); break;
      case 'warp': if (id === 0) { sfx('warp'); banners.push({ img: 'cap-revive', t: -.2, dur: 1.9, small: true, dy: 150 }); } break;
      case 'level': case 'kill': case 'slash': case 'dash': case 'guard': case 'bump': case 'ouch': case 'land': if (mine) sfx(name); break;
      default: sfx(name, 0, !mine);
    }
  }
  s.ev.length = 0;
}

/* ── 画面の切り替え ── */
function start() {
  releaseAll(); banners.length = 0; grown.clear(); music(null);
  game = newGame((Math.random() * 2 ** 32) >>> 0);
  cam.x = cam.y = cam.lean = 0;
  banners.push({ img: 'w-ready', t: -.25, dur: READY - .3 });
  sfx('ready'); setMode('play');
}
function pause() {
  if (mode !== 'play') return;
  releaseAll(); setMode('pause');
  if (playing) playing.pause();
  if (ac) ac.suspend().catch(() => {});
}
function resume() {
  if (mode !== 'pause') return;
  releaseAll();
  if (ac) unlockAudio();
  if (playing) playing.play().catch(() => {});
  last = performance.now(); setMode('play');
}
function finish() {
  releaseAll(); banners.length = 0;
  const order = ranking(game), place = order.indexOf(game.knights[0]) + 1;
  $('#rank').src = `assets/hud/rank${place}.png`; $('#rank').alt = ['優勝！', '2位', '3位', '4位'][place - 1];
  $('#board').replaceChildren(box('head', pic('t-ko', '', 'KO数'), pic('t-fall', '', '落下数')), ...order.map((k, i) => box('row' + (k.id ? '' : ' me'),
    number(i + 1, 'num', i ? 1 : 0), pic('face-' + TEAM[k.id], '', ['自分', '赤の騎士', '黄の騎士', '紫の騎士'][k.id]),
    box('lvs', pic('lv', '', 'レベル'), number(k.lv, 'num s')),
    box('kos', pic('ic-ko', '', 'KO数'), number(k.ko)),
    box('downs', pic('ic-chute', '', '落ちた数'), number(k.falls, 'num s')))));
  setMode('result');
  sfx(place === 1 ? 'win' : 'lose');
}
function confetti(s, dt) {
  if (ranking(s)[0].id || rnd(s) > dt * 34) return;
  s.fx.push({ k: 'bit', i: floor(rnd(s) * 2), c: ['#ffd23e', '#4ad8ff', '#ff5a5a', '#fff', '#b678ff'][floor(rnd(s) * 5)], x: (rnd(s) - .5) * 260, y: (rnd(s) - .5) * 200, z: 190, vx: (rnd(s) - .5) * 30, vy: 0, vz: 40, t: 0, dur: 1.5 });
}

function fit() {
  const dpr = devicePixelRatio || 1, w = innerWidth, h = innerHeight, wide = w > h * 1.1;
  // 1ドットが端末の整数ピクセルになる倍率を選ぶ。端数で拡大するとドットの太さが揃わない
  // HUD と闘技場は別々の倍率。縦画面では、床の横幅が画面いっぱいになるまで闘技場を大きくする
  const hud = max(1, floor((wide ? min(w * dpr / 480, h * dpr / 330) : min(w * dpr / 250, h * dpr / 400)) + .001));
  const scale = wide ? hud : max(hud, floor(min(w * dpr / 230, h * dpr / 400) + .001));
  const px = scale / dpr, W = ceil(w / px), H = ceil(h / px), rate = hud / scale;
  document.documentElement.style.setProperty('--px', hud / dpr + 'px');
  document.body.classList.toggle('wide', wide);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; sky = makeSky(W, H); }
  canvas.style.width = W * px + 'px'; canvas.style.height = H * px + 'px';
  ctx.imageSmoothingEnabled = false;
  Object.assign(view, { W, H, px, hud: hud / dpr });

  // 闘技場は、上の HUD と下のボタンの間に収める
  const css = getComputedStyle(document.documentElement), inset = (n) => (parseFloat(css.getPropertyValue(n)) || 0) / px;
  const top = wide ? 0 : inset('--top') + 88 * rate, bottom = H - inset('--bottom') - 66 * rate;
  view.top = top;
  view.cx = W >> 1;
  view.cy = round(wide ? H / 2 + 12 : top + 168 + max(0, bottom - top - 306) * .42);
  view.followX = clamp((270 - W) / 2 / 110 + .06, .06, .45);
  view.followY = clamp((320 - (H - top)) / 2 / 118 + .05, .05, .4);

  const art = $('#art img'), aw = art.naturalWidth, ah = art.naturalHeight;
  if (aw) {
    const m = ceil(max(w * dpr / aw, h * dpr / ah) - .001) / dpr;
    for (const [k, v] of [['--aw', aw * m], ['--ah', ah * m], ['--ax', (w - aw * m) * (wide ? .7 : .5)], ['--ay', (h - ah * m) * .55]]) art.style.setProperty(k, round(v * dpr) / dpr + 'px');
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = min(.1, max(0, (now - last) / 1000)); last = now;
  if (mode === 'title' || mode === 'pause') return;   // 止まっている画面では描き直さない
  clock += dt;
  const input = mode === 'play' ? readInput(dt) : STILL;
  followTour(game, input, dt);
  for (let left = dt; left > 1e-6; left -= 1 / 60) update(game, input, min(left, 1 / 60));
  if (game.over) confetti(game, dt);
  react(game);
  draw(game, dt);
  if (mode === 'play') { updateHud(game); if (game.over && game.t > END + 2.1) finish(); }
}

const click = (id, f) => $(id).addEventListener('click', () => {
  try { unlockAudio(); } catch { /* 音が出せない環境でも遊べるようにする */ }
  f(); sfx('tap');
});
click('#start', start); click('#again', start); click('#restart', start);
click('#home', () => setMode('title')); click('#quit', () => { music(null); setMode('title'); });
click('#sound', () => setSound(!soundOn));
$('#resume').addEventListener('click', resume);
$('#pause').addEventListener('click', pause);
addEventListener('blur', pause);
addEventListener('pagehide', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('resize', () => { fit(); if (mode === 'pause') draw(game, 0); });
$('#art img').addEventListener('load', fit);

for (const i of document.images) if (i.parentElement.id !== 'art') sized(i);
for (const n of ['rank1', 'rank2', 'rank3', 'rank4', 'ic-break', 'sound-off', 't-end', 't-ko', 't-fall']) pic(n); // 後から出す画像の先読み
try { if (localStorage.getItem('runebreak-sound') === '0') setSound(false); } catch { /* 保存できない環境 */ }
fit();
const boot = () => loadImages().then(() => { $('#start').disabled = false; requestAnimationFrame(frame); }).catch(() => setTimeout(boot, 1500)); // 読めなければやり直す
boot();
