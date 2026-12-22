'use strict';

// ===== 定数 =====
const W = 360, H = 560;              // 盤面の論理サイズ
const R = 20, D = R * 2, ROW_H = D * Math.sqrt(3) / 2;
const COLS = 9;
const LINE_Y = 470;                  // 泡がこの線を越えたら負け
const SHOOTER = { x: W / 2, y: 520 };
const SPEED = 900;
const MAX_ANGLE = 80 * Math.PI / 180;
const DEAD_ZONE = 14;                // CSS px
const MISS_LIMIT = 5;
const COLORS = ['#ff5c7a', '#ffc93c', '#3ddc97', '#4aa8ff', '#b77bff'];
const MARKS = ['♥', '★', '♣', '◆', '●']; // 色が見分けにくくても区別できる記号

const $ = (id) => document.getElementById(id);
const sprites = new Image();         // 128px の泡が横に5色
sprites.src = 'assets/bubbles.png';
const canvas = $('game');
const ctx = canvas.getContext('2d');

// ===== 状態 =====
let state;
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let view = { scale: 1, ox: 0, oy: 0, dpr: 1 };
let best = 0;
try { best = Number(localStorage.getItem('bubble-best')) || 0; } catch { /* 保存できない環境 */ }

const randInt = (n) => Math.floor(Math.random() * n);
const shifted = (r) => (r + state.parity) & 1;
const colsOf = (r) => COLS - shifted(r);
const cellPos = (r, c) => ({ x: R + c * D + (shifted(r) ? R : 0), y: R + r * ROW_H });

function newGame() {
  state = { grid: [], parity: 0, score: 0, misses: 0, mode: 'title', shot: null, effects: [], angle: 0, current: 0, next: 0 };
  for (let r = 0; r < 6; r++) state.grid.push(randomRow(r));
  state.current = pickColor();
  state.next = pickColor();
  releaseStick();
}

function randomRow(r) {
  const row = [];
  for (let c = 0; c < colsOf(r); c++) {
    // 左隣と同色にしがちにして、かたまりを作る
    row.push(c > 0 && Math.random() < 0.45 ? row[c - 1] : randInt(COLORS.length));
  }
  return row;
}

function boardColors() {
  return [...new Set(state.grid.flat().filter((v) => v !== null))];
}

function pickColor() {
  const list = boardColors();
  return list.length ? list[randInt(list.length)] : randInt(COLORS.length);
}

// ===== 更新 =====
function neighbors(r, c) {
  const d = shifted(r) ? 0 : -1;
  return [[r, c - 1], [r, c + 1], [r - 1, c + d], [r - 1, c + d + 1], [r + 1, c + d], [r + 1, c + d + 1]]
    .filter(([y, x]) => y >= 0 && x >= 0 && x < colsOf(y));
}

const at = (r, c) => state.grid[r]?.[c] ?? null;

function cluster(r, c, match) {
  const seen = new Set([r + ',' + c]);
  const out = [[r, c]];
  for (let i = 0; i < out.length; i++) {
    for (const [y, x] of neighbors(...out[i])) {
      if (!seen.has(y + ',' + x) && at(y, x) !== null && match(at(y, x))) {
        seen.add(y + ',' + x);
        out.push([y, x]);
      }
    }
  }
  return out;
}

// 発射後の泡を dist だけ進める。何かに当たったら true
function advance(b, dist) {
  const steps = Math.ceil(dist / 4);
  for (let i = 0; i < steps; i++) {
    b.x += b.dx * dist / steps;
    b.y += b.dy * dist / steps;
    if (b.x < R) { b.x = 2 * R - b.x; b.dx = -b.dx; }
    if (b.x > W - R) { b.x = 2 * (W - R) - b.x; b.dx = -b.dx; }
    if (b.y <= R) return true;
    for (let r = 0; r < state.grid.length; r++) {
      for (let c = 0; c < state.grid[r].length; c++) {
        if (state.grid[r][c] === null) continue;
        const p = cellPos(r, c);
        if (Math.hypot(p.x - b.x, p.y - b.y) < D * 0.86) return true;
      }
    }
  }
  return false;
}

function fire() {
  if (state.mode !== 'play' || state.shot) return;
  state.shot = { x: SHOOTER.x, y: SHOOTER.y, dx: Math.sin(state.angle), dy: -Math.cos(state.angle), color: state.current };
  state.current = state.next;
  state.next = pickColor();
  sound(420, 0.08);
}

function land(b) {
  let found = null, bestDist = Infinity;
  for (let r = 0; r <= state.grid.length; r++) {
    for (let c = 0; c < colsOf(r); c++) {
      if (at(r, c) !== null) continue;
      if (r > 0 && !neighbors(r, c).some(([y, x]) => at(y, x) !== null)) continue;
      const p = cellPos(r, c);
      const dist = Math.hypot(p.x - b.x, p.y - b.y);
      if (dist < bestDist) { bestDist = dist; found = [r, c]; }
    }
  }
  const [r, c] = found;
  while (state.grid.length <= r) state.grid.push(Array(colsOf(state.grid.length)).fill(null));
  state.grid[r][c] = b.color;

  const same = cluster(r, c, (v) => v === b.color);
  if (same.length >= 3) {
    for (const [y, x] of same) remove(y, x, false);
    const dropped = dropFloating();
    state.score += same.length * 10 + dropped * 20;
    sound(660 + same.length * 40, 0.18);
  } else if (++state.misses >= MISS_LIMIT) {
    state.misses = 0;
    pushRow();
    sound(140, 0.25);
  }
  settle();
}

function remove(r, c, fall) {
  const p = cellPos(r, c);
  state.effects.push({ x: p.x, y: p.y, color: state.grid[r][c], t: 0, fall });
  state.grid[r][c] = null;
}

function dropFloating() {
  const held = new Set();
  (state.grid[0] || []).forEach((v, c) => {
    if (v !== null) for (const [y, x] of cluster(0, c, () => true)) held.add(y + ',' + x);
  });
  let count = 0;
  state.grid.forEach((row, r) => row.forEach((v, c) => {
    if (v !== null && !held.has(r + ',' + c)) { remove(r, c, true); count++; }
  }));
  return count;
}

function pushRow() {
  state.parity ^= 1;
  state.grid.unshift(randomRow(0));
}

function settle() {
  while (state.grid.length && state.grid.at(-1).every((v) => v === null)) state.grid.pop();
  // 盤面から消えた色は手元にも残さない
  const list = boardColors();
  if (list.length) {
    if (!list.includes(state.current)) state.current = pickColor();
    if (!list.includes(state.next)) state.next = pickColor();
  }
  if (state.score > best) {
    best = state.score;
    try { localStorage.setItem('bubble-best', String(best)); } catch { /* 無視 */ }
  }
  if (!state.grid.length) finish('won');
  else if (R + (state.grid.length - 1) * ROW_H + R > LINE_Y) finish('lost');
  updateHud();
}

function finish(mode) {
  state.mode = mode;
  releaseStick();
  sound(mode === 'won' ? 880 : 110, 0.5);
  showOverlay();
}

function update(dt) {
  if (state.mode === 'paused') return;
  if (state.shot && advance(state.shot, SPEED * dt)) {
    const b = state.shot;
    state.shot = null;
    land(b);
  }
  for (const e of state.effects) e.t += dt;
  state.effects = state.effects.filter((e) => e.t < (e.fall ? 0.7 : 0.25));
}

// ===== 描画 =====
function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const scale = Math.min(rect.width / W, rect.height / H);
  view = { scale, ox: (rect.width - W * scale) / 2, oy: (rect.height - H * scale) / 2, dpr };
}

function bubble(x, y, color, radius = R - 1) {
  if (sprites.complete && sprites.naturalWidth) {
    ctx.drawImage(sprites, color * 128, 0, 128, 128, x - radius, y - radius, radius * 2, radius * 2);
    return;
  }
  // 画像が読めないときは図形で描く
  ctx.fillStyle = COLORS[color];
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff66';
  ctx.beginPath(); ctx.arc(x - radius * 0.35, y - radius * 0.4, radius * 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#00000066';
  ctx.font = `${radius}px system-ui`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(MARKS[color], x, y + 1);
}

function draw() {
  const { scale, ox, oy, dpr } = view;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr);
  ctx.fillStyle = '#05083066';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = '#ff5c7a99'; ctx.lineWidth = 2; ctx.setLineDash([8, 6]);
  ctx.beginPath(); ctx.moveTo(0, LINE_Y); ctx.lineTo(W, LINE_Y); ctx.stroke();
  ctx.setLineDash([]);

  state.grid.forEach((row, r) => row.forEach((v, c) => {
    if (v !== null) { const p = cellPos(r, c); bubble(p.x, p.y, v); }
  }));

  if (stick.id !== null && aiming() && !state.shot) {
    const g = { x: SHOOTER.x, y: SHOOTER.y, dx: Math.sin(state.angle), dy: -Math.cos(state.angle) };
    ctx.fillStyle = COLORS[state.current];
    for (let i = 0; i < 40 && !advance(g, 18); i++) {
      ctx.beginPath(); ctx.arc(g.x, g.y, 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  for (const e of state.effects) {
    ctx.globalAlpha = Math.max(0, 1 - e.t / (e.fall ? 0.7 : 0.25));
    if (e.fall) bubble(e.x, e.y + 700 * e.t * e.t, e.color);
    else bubble(e.x, e.y, e.color, R * (1 + e.t * 3));
    ctx.globalAlpha = 1;
  }

  if (state.shot) bubble(state.shot.x, state.shot.y, state.shot.color);
  bubble(SHOOTER.x, SHOOTER.y, state.current);
  bubble(SHOOTER.x + 70, SHOOTER.y + 12, state.next, 13);
  ctx.fillStyle = '#aab2e8'; ctx.font = '12px system-ui';
  ctx.fillText('NEXT', SHOOTER.x + 70, SHOOTER.y - 12);

  if (stick.id !== null) {
    // スティックは画面座標（CSS px）で描く
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dx = stick.x - stick.ox, dy = stick.y - stick.oy;
    const k = Math.min(1, 44 / (Math.hypot(dx, dy) || 1));
    ctx.fillStyle = '#ffffff22'; ctx.strokeStyle = '#ffffff88'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 44, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffffaa';
    ctx.beginPath(); ctx.arc(stick.ox + dx * k, stick.oy + dy * k, 20, 0, Math.PI * 2); ctx.fill();
  }
}

// ===== 入力 =====
const aiming = () => Math.hypot(stick.x - stick.ox, stick.y - stick.oy) >= DEAD_ZONE;

function moveStick(e) {
  const rect = canvas.getBoundingClientRect();
  stick.x = e.clientX - rect.left;
  stick.y = e.clientY - rect.top;
  if (aiming()) {
    // 下方向に倒しても真横近くで止める
    const a = Math.atan2(stick.x - stick.ox, stick.oy - stick.y);
    state.angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, a));
  }
}

function releaseStick() {
  const id = stick.id;
  stick.id = null;
  if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (stick.id !== null || state.mode !== 'play' || e.button !== 0) return;
  stick.id = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  const rect = canvas.getBoundingClientRect();
  stick.ox = stick.x = e.clientX - rect.left;
  stick.oy = stick.y = e.clientY - rect.top;
});
canvas.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) moveStick(e); });
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerId !== stick.id) return;
  moveStick(e);
  const shoot = aiming();
  releaseStick();
  if (shoot) fire();
});
// 中断されたときは撃たずに止める
for (const type of ['pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, (e) => { if (e.pointerId === stick.id) stick.id = null; });
}

// ピンチ・ダブルタップ・長押しメニューを抑える
for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart']) {
  document.addEventListener(type, (e) => e.preventDefault());
}
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

function pause() {
  releaseStick();
  if (state.mode !== 'play') return;
  state.mode = 'paused';
  showOverlay();
}
window.addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// ===== UI =====
const TEXTS = {
  title: ['ぷくぷくバブル', '画面をドラッグして狙い、離すと発射。<br>同じ色を3個以上つなげて消そう。<br>全部消せば勝ち、下の線を越えたら負け。', 'あそぶ'],
  paused: ['ポーズ中', 'ボタンを押すと再開します。', '再開'],
  won: ['クリア！', '', 'もう一度'],
  lost: ['ゲームオーバー', '', 'もう一度'],
};

function showOverlay() {
  const [title, message, action] = TEXTS[state.mode];
  $('title').textContent = title;
  $('logo').hidden = state.mode !== 'title';
  $('title').classList.toggle('sr-only', state.mode === 'title');
  $('message').innerHTML = message || `スコア ${state.score}`;
  $('actionBtn').textContent = action;
  $('overlay').hidden = false;
}

function updateHud() {
  $('score').textContent = state.score;
  $('best').textContent = best;
  $('misses').textContent = `あと${MISS_LIMIT - state.misses}`;
}

$('actionBtn').addEventListener('click', () => {
  if (state.mode === 'won' || state.mode === 'lost') { newGame(); updateHud(); }
  state.mode = 'play';
  $('overlay').hidden = true;
});
$('pauseBtn').addEventListener('click', pause);
$('restartBtn').addEventListener('click', () => { newGame(); updateHud(); showOverlay(); });
$('swapBtn').addEventListener('click', () => {
  if (state.mode === 'play' && !state.shot) [state.current, state.next] = [state.next, state.current];
});

let muted = false, audio = null;
$('soundBtn').addEventListener('click', () => {
  muted = !muted;
  $('soundBtn').textContent = muted ? '🔇' : '🔊';
});

function sound(freq, len) {
  if (muted) return;
  try {
    audio ||= new AudioContext();
    audio.resume();
    const osc = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.5, t + len);
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + len);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + len);
  } catch { /* 音が出せなくても遊べる */ }
}

// ===== 起動 =====
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}
new ResizeObserver(resize).observe(canvas);
newGame();
updateHud();
showOverlay();
requestAnimationFrame(loop);
