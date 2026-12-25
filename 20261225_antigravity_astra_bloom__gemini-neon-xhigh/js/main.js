import {
  ORB_META,
  OBJECTIVE_META,
  LUMI_CHARGE_MAX,
  SUNBURST_THRESHOLD,
  PRISM_THRESHOLD,
  STORAGE_KEY,
} from './config.js';
import { EXPEDITION_STAGES } from './stages.js';
import { PuzzleEngine } from './engine.js';
import { PuzzleRenderer } from './renderer.js';
import { SoundEngine } from './audio.js';

const engine = new PuzzleEngine();
const sound = new SoundEngine();

const canvas = document.getElementById('board-canvas');
const boardFrame = document.getElementById('board-frame');
const renderer = new PuzzleRenderer(canvas, engine);

// UI elements
const elStageKicker = document.getElementById('stage-kicker');
const elStageTitle = document.getElementById('stage-title');
const elMovesBox = document.getElementById('moves-box');
const elMovesVal = document.getElementById('moves-value');
const elGoalsRow = document.getElementById('goals-row');
const elScoreVal = document.getElementById('score-value');
const elHudStars = document.getElementById('hud-stars');
const elStatusText = document.getElementById('status-text');

const btnLumi = document.getElementById('btn-lumi');
const elLumiRing = document.getElementById('lumi-ring');
const elLumiTag = document.getElementById('lumi-tag');
const btnMute = document.getElementById('btn-mute');
const btnStages = document.getElementById('btn-stages');
const btnHelp = document.getElementById('btn-help');
const btnRestart = document.getElementById('btn-restart');
const btnHint = document.getElementById('btn-hint');

const overlayTitle = document.getElementById('overlay-title');
const overlayStages = document.getElementById('overlay-stages');
const overlayHelp = document.getElementById('overlay-help');
const overlayResult = document.getElementById('overlay-result');

const elLoadingBar = document.getElementById('loading-bar');
const elLoadingFill = document.getElementById('loading-fill');
const elStageGrid = document.getElementById('stage-grid');
const elTotalStars = document.getElementById('total-stars-label');

const elResultKicker = document.getElementById('result-kicker');
const elResultTitle = document.getElementById('result-title');
const elResultStars = document.getElementById('result-stars');
const elResultSub = document.getElementById('result-sub');
const elStatScore = document.getElementById('stat-score');
const elStatChain = document.getElementById('stat-chain');
const elStatLoops = document.getElementById('stat-loops');
const btnResultNext = document.getElementById('btn-result-next');
const btnResultRetry = document.getElementById('btn-result-retry');
const btnResultMap = document.getElementById('btn-result-map');

// Save Data
function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        stars: parsed.stars || {},
        lastStage: Number.isInteger(parsed.lastStage) ? parsed.lastStage : 0,
        endlessBest: Number.isFinite(parsed.endlessBest) ? parsed.endlessBest : 0,
      };
    }
  } catch {
    /* ignore */
  }
  return { stars: {}, lastStage: 0, endlessBest: 0 };
}

function persistSave() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saveData));
  } catch {
    /* ignore */
  }
}

const saveData = loadSave();
let activePointerId = null;
let resultTimer = null;

// HUD Sync
function updateMuteIcon() {
  btnMute.classList.toggle('muted', sound.muted);
  btnMute.style.opacity = sound.muted ? '0.6' : '1';
  btnMute.setAttribute('aria-pressed', String(sound.muted));
}

function cheerLumi() {
  btnLumi.classList.remove('cheer');
  void btnLumi.offsetWidth;
  btnLumi.classList.add('cheer');
}

function syncHUD() {
  const stage = engine.stage;
  if (!stage) return;

  if (engine.mode === 'endless') {
    elStageKicker.textContent = `ENDLESS · BEST ${saveData.endlessBest.toLocaleString()}`;
  } else {
    elStageKicker.textContent = `STAGE ${stage.id} / ${EXPEDITION_STAGES.length}`;
  }
  elStageTitle.textContent = stage.title;

  elMovesVal.textContent = String(engine.movesLeft);
  elMovesBox.classList.toggle('low', engine.movesLeft <= 4 && engine.status === 'playing');

  elScoreVal.textContent = engine.score.toLocaleString();

  // Mini star progress in HUD
  const [s1, s2, s3] = stage.starScores || [1000, 2500, 4500];
  const starEls = elHudStars.querySelectorAll('span');
  const litCount = engine.score >= s3 ? 3 : engine.score >= s2 ? 2 : engine.score >= s1 ? 1 : 0;
  starEls.forEach((s, i) => s.classList.toggle('lit', i < litCount));

  // Goals pills
  elGoalsRow.innerHTML = '';
  for (const g of engine.goals) {
    const meta = OBJECTIVE_META[g.type] || { label: g.type, icon: null, glyph: '✦' };
    const rem = Math.max(0, g.target - g.current);
    const pill = document.createElement('div');
    pill.className = 'goal-pill' + (rem === 0 ? ' done' : '');
    if (meta.icon) {
      const img = document.createElement('img');
      img.src = meta.icon;
      img.alt = meta.label;
      pill.appendChild(img);
    } else {
      const glyph = document.createElement('span');
      glyph.className = 'goal-glyph';
      glyph.textContent = meta.glyph || '✦';
      pill.appendChild(glyph);
    }
    const countSpan = document.createElement('span');
    countSpan.textContent = rem === 0 ? '✓' : String(rem);
    pill.appendChild(countSpan);
    elGoalsRow.appendChild(pill);
  }

  // Lumi Starlight Gauge
  const pct = Math.min(100, Math.round((engine.lumiCharge / LUMI_CHARGE_MAX) * 100));
  elLumiRing.style.setProperty('--pct', `${pct}%`);
  const ready = engine.lumiCharge >= LUMI_CHARGE_MAX && engine.status === 'playing';
  btnLumi.classList.toggle('ready', ready);
  elLumiTag.textContent = ready ? '祝福!' : `${pct}%`;

  syncChainStatus();
}

function syncChainStatus() {
  const preview = engine.getChainPreview();
  elStatusText.classList.remove('active', 'loop');

  if (!preview) {
    if (engine.lumiCharge >= LUMI_CHARGE_MAX && engine.status === 'playing') {
      elStatusText.textContent = '✦ ルミが満タン！タップで特殊結晶を2つ授かるよ';
      elStatusText.classList.add('loop');
    } else {
      elStatusText.textContent = engine.stage?.subtitle || '同じ色の結晶を3つ以上なぞって収穫しよう';
    }
    return;
  }

  elStatusText.classList.add('active');
  if (preview.isLoop) {
    const colorNames = preview.loopColors
      .map((c) => ORB_META[c]?.name || c)
      .join('・');
    elStatusText.textContent = `✦ 月蝕ループ成立！${colorNames}を盤面全消し！`;
    elStatusText.classList.add('loop');
    return;
  }

  if (preview.length === 1 && preview.hasSunburst) {
    elStatusText.textContent = '✦ 太陽の結晶：そのまま離すと周囲＋十字を爆破！';
    elStatusText.classList.add('loop');
    return;
  }

  if (preview.craftKind === 'prism') {
    elStatusText.textContent = `✦ ${preview.length}連鎖！虹のプリズム精製確定！`;
    elStatusText.classList.add('loop');
  } else if (preview.craftKind === 'sunburst') {
    const toPrism = PRISM_THRESHOLD - preview.length;
    elStatusText.textContent = `✦ ${preview.length}連鎖！太陽の結晶精製（あと${toPrism}で虹プリズム）`;
    elStatusText.classList.add('loop');
  } else if (preview.valid) {
    const toSun = SUNBURST_THRESHOLD - preview.length;
    const bridge = preview.isMultiColor ? '🌈異色コンボ ' : '';
    elStatusText.textContent = `${bridge}${preview.length}連鎖 OK！（あと${toSun}で太陽の結晶）`;
  } else {
    const need = Math.max(1, 3 - preview.length);
    elStatusText.textContent = `${preview.length}個選択中 · あと${need}個つなげよう`;
  }
}

function buildStageGrid() {
  elStageGrid.innerHTML = '';
  let totalStars = 0;

  EXPEDITION_STAGES.forEach((st, idx) => {
    const earned = saveData.stars[st.id] || 0;
    totalStars += earned;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stage-card' + (engine.mode === 'expedition' && engine.stageIndex === idx ? ' active' : '');
    const starsStr = '★'.repeat(earned) + '☆'.repeat(3 - earned);
    btn.innerHTML = `
      <div class="stage-card-top">
        <span>STAGE ${st.id}</span>
        <span class="stage-card-stars">${starsStr}</span>
      </div>
      <div class="stage-card-name">${st.title}</div>
    `;
    btn.addEventListener('click', () => {
      sound.unlock();
      sound.playTap();
      startExpedition(idx);
      overlayStages.hidden = true;
    });
    elStageGrid.appendChild(btn);
  });

  elTotalStars.textContent = `獲得スター ★ ${totalStars} / ${EXPEDITION_STAGES.length * 3}`;
}

function startExpedition(idx) {
  if (resultTimer) {
    clearTimeout(resultTimer);
    resultTimer = null;
  }
  overlayTitle.hidden = true;
  overlayStages.hidden = true;
  overlayResult.hidden = true;
  engine.loadExpedition(idx);
  saveData.lastStage = idx;
  persistSave();
  syncHUD();
}

function startEndless() {
  if (resultTimer) {
    clearTimeout(resultTimer);
    resultTimer = null;
  }
  overlayTitle.hidden = true;
  overlayStages.hidden = true;
  overlayResult.hidden = true;
  engine.loadEndless(1, false);
  syncHUD();
}

function showResultModal() {
  const won = engine.status === 'won';
  const stars = won ? engine.getEarnedStars() : 0;

  if (engine.mode === 'expedition' && won) {
    const prev = saveData.stars[engine.stage.id] || 0;
    if (stars > prev) saveData.stars[engine.stage.id] = stars;
    if (engine.stageIndex + 1 < EXPEDITION_STAGES.length) {
      saveData.lastStage = Math.max(saveData.lastStage, engine.stageIndex + 1);
    }
    persistSave();
  } else if (engine.mode === 'endless') {
    if (engine.score > saveData.endlessBest) {
      saveData.endlessBest = engine.score;
      persistSave();
    }
  }

  if (engine.mode === 'endless') {
    elResultKicker.textContent = `ENDLESS LV.${engine.endlessLevel}`;
    elResultTitle.textContent = 'おつかれさま！';
    elResultSub.textContent = `ハイスコア: ${saveData.endlessBest.toLocaleString()}`;
    btnResultNext.hidden = true;
  } else if (won) {
    elResultKicker.textContent = `STAGE ${engine.stage.id} CLEAR!`;
    elResultTitle.textContent =
      engine.stageIndex + 1 >= EXPEDITION_STAGES.length
        ? '全温室マスター達成！'
        : '温室が美しく輝いた！';
    elResultSub.textContent = `残り手数ボーナス込みスコア`;
    btnResultNext.hidden = engine.stageIndex + 1 >= EXPEDITION_STAGES.length;
    btnResultNext.textContent = '次のステージへ';
  } else {
    elResultKicker.textContent = `STAGE ${engine.stage.id}`;
    elResultTitle.textContent = '手数が足りなかった…';
    elResultSub.textContent = '4つ以上の輪(ループ)やルミの祝福を狙ってみよう！';
    btnResultNext.hidden = true;
  }

  const starSpans = elResultStars.querySelectorAll('span');
  starSpans.forEach((s, i) => {
    s.classList.remove('lit');
    s.style.animationDelay = `${i * 0.14}s`;
    if (i < stars) s.classList.add('lit');
  });
  elResultStars.style.display = engine.mode === 'endless' ? 'none' : 'flex';

  elStatScore.textContent = engine.score.toLocaleString();
  elStatChain.textContent = String(engine.bestChain);
  elStatLoops.textContent = String(engine.loopsMade);

  if (won) sound.playVictory();
  else sound.playDefeat();

  overlayResult.hidden = false;
}

// Pointer / Touch Drag Handling
function getCanvasLocal(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
  };
}

canvas.addEventListener('pointerdown', (e) => {
  if (engine.status !== 'playing') return;
  if (!overlayTitle.hidden || !overlayStages.hidden || !overlayHelp.hidden || !overlayResult.hidden) return;
  if (activePointerId !== null) return;

  sound.unlock();
  const pt = getCanvasLocal(e);
  const hit = renderer.hitTest(pt.x, pt.y, false);
  if (!hit) return;

  const res = engine.startChain(hit.r, hit.c);
  if (res.action === 'start') {
    activePointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    renderer.setPointer(pt.x, pt.y);
    sound.playLink(0, res.isPrism);
    syncChainStatus();
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (activePointerId !== e.pointerId) return;
  const pt = getCanvasLocal(e);
  renderer.setPointer(pt.x, pt.y);

  const hit = renderer.hitTest(pt.x, pt.y, true);
  if (!hit) return;

  const res = engine.extendChain(hit.r, hit.c);
  if (res.action === 'add') {
    sound.playLink(res.length - 1, res.isPrism);
    syncChainStatus();
  } else if (res.action === 'backtrack') {
    sound.playBacktrack(res.length - 1);
    syncChainStatus();
  } else if (res.action === 'loop') {
    sound.playLoopLock();
    cheerLumi();
    syncChainStatus();
  } else if (res.action === 'unloop') {
    sound.playBacktrack(res.length - 1);
    syncChainStatus();
  }
});

function finishPointerDrag(e) {
  if (activePointerId !== e.pointerId) return;
  activePointerId = null;
  renderer.clearPointer();

  const events = engine.commitChain();
  if (!events.committed) {
    sound.playCancel();
    syncChainStatus();
    return;
  }

  // Trigger synchronized audio + visual feedback
  renderer.triggerEvents(events);
  sound.playHarvest(events.cleared.length, events.isLoop);
  if (events.sunburstBlasts.length > 0) sound.playSunburst();
  if (events.frostCracked.length > 0) sound.playFrostCrack();
  if (events.budsDamaged.some((b) => b.bloomed)) sound.playBudBloom();
  if (events.keysDelivered.length > 0) sound.playKeyAltar();

  if (events.isLoop || events.chainLength >= 5 || events.budsDamaged.some((b) => b.bloomed)) {
    cheerLumi();
  }

  if (engine.mode === 'endless' && engine.score > saveData.endlessBest) {
    saveData.endlessBest = engine.score;
    persistSave();
  }

  syncHUD();

  if (engine.status === 'won' || engine.status === 'lost') {
    resultTimer = setTimeout(showResultModal, 680);
  }
}

canvas.addEventListener('pointerup', finishPointerDrag);
canvas.addEventListener('pointercancel', finishPointerDrag);

// Lumi Familiar Starlight Blessing button
btnLumi.addEventListener('click', () => {
  sound.unlock();
  if (engine.status !== 'playing') return;
  const res = engine.useLumiBlessing();
  if (res) {
    sound.playLumiBlessing();
    renderer.triggerLumiEffect(res.transformed);
    cheerLumi();
    syncHUD();
  } else {
    sound.playTap();
    cheerLumi();
    const remain = Math.max(0, LUMI_CHARGE_MAX - engine.lumiCharge);
    elStatusText.textContent = `ルミの祝福まであと結晶 ${remain} 個！`;
  }
});

// Header & Modal Buttons
btnMute.addEventListener('click', () => {
  sound.toggleMute();
  updateMuteIcon();
});

btnStages.addEventListener('click', () => {
  sound.unlock();
  sound.playTap();
  buildStageGrid();
  overlayStages.hidden = false;
});

btnHelp.addEventListener('click', () => {
  sound.unlock();
  sound.playTap();
  overlayHelp.hidden = false;
});

btnRestart.addEventListener('click', () => {
  sound.unlock();
  sound.playTap();
  if (engine.mode === 'endless') startEndless();
  else startExpedition(engine.stageIndex);
});

btnHint.addEventListener('click', () => {
  sound.unlock();
  sound.playTap();
  if (engine.status !== 'playing') return;
  engine.hintPath = engine.findBestMove();
  engine.idleSeconds = 8;
  if (engine.hintPath) {
    elStatusText.textContent = '✦ 光る点線をなぞってみよう！';
  }
});

document.getElementById('btn-play-expedition').addEventListener('click', () => {
  sound.unlock();
  sound.playTap();
  startExpedition(saveData.lastStage || 0);
});

document.getElementById('btn-play-endless').addEventListener('click', () => {
  sound.unlock();
  sound.playTap();
  startEndless();
});

document.getElementById('btn-switch-endless').addEventListener('click', () => {
  sound.unlock();
  sound.playTap();
  startEndless();
});

document.getElementById('btn-close-stages').addEventListener('click', () => {
  sound.playTap();
  overlayStages.hidden = true;
});

document.getElementById('btn-close-help').addEventListener('click', () => {
  sound.playTap();
  overlayHelp.hidden = true;
});

btnResultNext.addEventListener('click', () => {
  sound.playTap();
  startExpedition(Math.min(engine.stageIndex + 1, EXPEDITION_STAGES.length - 1));
});

btnResultRetry.addEventListener('click', () => {
  sound.playTap();
  if (engine.mode === 'endless') startEndless();
  else startExpedition(engine.stageIndex);
});

btnResultMap.addEventListener('click', () => {
  sound.playTap();
  overlayResult.hidden = true;
  buildStageGrid();
  overlayStages.hidden = false;
});

// Keyboard conveniences for desktop play
window.addEventListener('keydown', (e) => {
  if (e.key === 'h' || e.key === 'H') btnHint.click();
  else if (e.key === 'm' || e.key === 'M') btnMute.click();
  else if (e.key === 'r' || e.key === 'R') {
    if (overlayTitle.hidden && overlayStages.hidden && overlayHelp.hidden && overlayResult.hidden) {
      btnRestart.click();
    }
  }
});

// Resize Observer for crisp responsive board fit
function handleResize() {
  const rect = boardFrame.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    renderer.resize(rect.width, rect.height);
  }
}

const resizeObserver = new ResizeObserver(handleResize);
resizeObserver.observe(boardFrame);
window.addEventListener('resize', handleResize);

// Animation Loop
let lastTime = performance.now();
function loop(now) {
  const dt = (now - lastTime) / 1000;
  lastTime = now;
  engine.stepAnimation(dt);
  renderer.update(dt);
  renderer.render();
  requestAnimationFrame(loop);
}

// Boot
async function boot() {
  updateMuteIcon();
  engine.loadExpedition(saveData.lastStage || 0);
  syncHUD();
  handleResize();

  await renderer.loadAssets((progress) => {
    elLoadingFill.style.width = `${Math.round(progress * 100)}%`;
  });

  setTimeout(() => {
    elLoadingBar.style.opacity = '0';
  }, 220);

  requestAnimationFrame(loop);
}

// Expose safe read-only hooks for automated QA / debugging
window.__ASTRA_BLOOM__ = {
  engine,
  renderer,
  startExpedition,
  startEndless,
};

boot();
