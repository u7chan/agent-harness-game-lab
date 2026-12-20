// Arc Strike - Main Controller, State Persistence, UI & Game Loop

import {
  HEROES,
  HERO_MAP,
  QUESTS,
  ELEMENTS,
  ABILITIES,
  GIMMICKS,
  DEFAULT_PARTIES,
  getHeroStats,
} from './data.js';
import { audio } from './audio.js';
import { BattleEngine } from './engine.js';
import { BattleRenderer } from './renderer.js';

const SAVE_KEY = 'arc_strike_save_v1';

function createDefaultSave() {
  const levels = {};
  HEROES.forEach((h) => (levels[h.id] = 50));
  return {
    rank: 12,
    exp: 0,
    orbs: 10,
    gems: 450,
    medals: 0,
    parties: DEFAULT_PARTIES.map((p) => [...p]),
    activeParty: 0,
    heroLevels: levels,
    clears: {}, // { [questId]: { rank: 'S'|'A'|'B', count: n } }
    sound: { bgm: 52, sfx: 78, muted: false },
  };
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw);
    const base = createDefaultSave();
    return {
      ...base,
      ...parsed,
      heroLevels: { ...base.heroLevels, ...(parsed.heroLevels || {}) },
      sound: { ...base.sound, ...(parsed.sound || {}) },
      parties:
        Array.isArray(parsed.parties) && parsed.parties.length === 3
          ? parsed.parties
          : base.parties,
    };
  } catch {
    return createDefaultSave();
  }
}

const state = loadSave();
function saveGame() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

// Apply sound prefs
audio.setBgmVolume(state.sound.bgm / 100);
audio.setSfxVolume(state.sound.sfx / 100);
audio.setMuted(state.sound.muted);

// App UI state
let currentScreen = 'title';
let selectedQuest = null;
let selectedSlotIdx = 0;
let selectedHeroId = state.parties[state.activeParty][0];
let boxFilter = 'all';
let paused = false;
let pendingResult = null;
let chestOpened = false;
let rafId = null;
let lastTs = 0;
let cutinTimer = null;

// DOM helpers
const $ = (id) => document.getElementById(id);

const canvas = $('battle-canvas');
const renderer = new BattleRenderer(canvas);
renderer.preload([
  ...HEROES.map((h) => h.img),
  ...QUESTS.map((q) => q.bg),
  ...QUESTS.map((q) => q.bossImg),
  'assets/mob_slime.png',
  'assets/mob_mage.png',
  'assets/mob_knight.svg',
  'assets/mob_turret.svg',
  'assets/mob_crystal.svg',
  'assets/mob_miniboss.svg',
]);

const engine = new BattleEngine({
  onHUDUpdate: (snap) => updateBattleHUD(snap),
  onSSCutin: (hero) => showSSCutin(hero),
  onVictory: (summary) => showClearScreen(summary),
  onDefeat: (summary) => showGameOverScreen(summary),
});

// ---------- Screen Navigation ----------
function showScreen(name) {
  currentScreen = name;
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  const target = $(`screen-${name}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-btn[data-nav]').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === name);
  });

  if (name === 'home') {
    renderHome();
    audio.playBGM('home');
  } else if (name === 'party') {
    selectedHeroId = state.parties[state.activeParty][selectedSlotIdx] || HEROES[0].id;
    renderPartyScreen();
    audio.playBGM('home');
  } else if (name === 'battle') {
    requestAnimationFrame(() => renderer.resize());
  }
}

function updateSoundIcons() {
  const onSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9.5 9.5 0 0 1 0 14"/></svg>';
  const offSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#ff7a8a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="#ff7a8a"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';
  const html = state.sound.muted ? offSvg : onSvg;
  $('btn-sound-home').innerHTML = html;
  $('btn-battle-sound').innerHTML = html;
  $('btn-toggle-mute').textContent = `ミュート切替：${state.sound.muted ? 'ON' : 'OFF'}`;
  $('rng-bgm').value = state.sound.bgm;
  $('rng-sfx').value = state.sound.sfx;
}

// ---------- Home / Quest List ----------
function renderMiniParty(containerId, partyIds) {
  const el = $(containerId);
  el.innerHTML = '';
  partyIds.forEach((id) => {
    const h = HERO_MAP[id];
    const elem = ELEMENTS[h.element];
    const lv = state.heroLevels[id] || 50;
    const div = document.createElement('div');
    div.className = 'mini-unit';
    div.innerHTML = `
      <div class="mini-unit-ring" style="--el-col:${elem.color}">
        <img src="${h.img}" alt="${h.name}" />
      </div>
      <span class="mini-unit-shot ${h.shotType}">${h.shotType === 'pierce' ? '貫' : '反'}</span>
      <span class="mini-unit-lv">Lv.${lv}</span>
    `;
    el.appendChild(div);
  });
}

function renderHome() {
  $('hud-rank').textContent = state.rank;
  $('hud-orbs').textContent = state.orbs;
  $('hud-gems').textContent = state.gems;
  $('hud-medals').textContent = state.medals;

  const pNames = ['パーティA', 'パーティB', 'パーティC'];
  $('home-party-name').textContent = pNames[state.activeParty];
  renderMiniParty('home-party-icons', state.parties[state.activeParty]);

  const clearCount = Object.keys(state.clears).length;
  $('progress-label').textContent = `${clearCount} / ${QUESTS.length} クリア`;

  const list = $('quest-list');
  list.innerHTML = '';
  QUESTS.forEach((q, idx) => {
    const el = ELEMENTS[q.element];
    const clr = state.clears[q.id];
    const prevCleared = idx === 0 || Boolean(state.clears[QUESTS[idx - 1].id]);
    const isNew = !clr && prevCleared;
    const card = document.createElement('button');
    card.className = `quest-card${clr ? ' cleared' : ''}`;
    card.style.setProperty('--q-col', el.color);
    card.style.setProperty('--q-bg-a', el.dark);

    const gChips = q.gimmicks.length
      ? q.gimmicks
          .map((g) => `<span class="gim-chip" style="background:${GIMMICKS[g].color}">${GIMMICKS[g].short}</span>`)
          .join('')
      : `<span class="gim-chip none">ギミックなし</span>`;

    const badge = clr
      ? `<div class="q-rank-circle ${clr.rank.toLowerCase()}">${clr.rank}</div><small style="font-size:9px;color:#ffe08a">CLEAR ×${clr.count}</small>`
      : isNew
      ? `<span class="q-new-pill">NEW!</span>`
      : `<span style="font-size:11px;color:#9eb0cf">挑戦可</span>`;

    card.innerHTML = `
      <div class="quest-card-bg" style="background-image:url('${q.bg}')"></div>
      <div class="quest-boss-thumb"><img src="${q.bossImg}" alt="${q.bossName}" /></div>
      <div class="quest-meta">
        <div class="quest-top-line">
          <span class="quest-code">${q.code}</span>
          <span class="quest-stars">${'★'.repeat(q.difficulty)}</span>
        </div>
        <div class="quest-name">${q.name}</div>
        <div class="quest-sub">BOSS: ${q.bossName} ／ ${el.name}属性</div>
        <div class="gimmick-row">${gChips}</div>
      </div>
      <div class="quest-rank-badge">${badge}</div>
    `;
    card.addEventListener('click', () => {
      audio.unlock();
      audio.sfx('ui_select');
      openQuestModal(q);
    });
    list.appendChild(card);
  });
}

function openQuestModal(quest) {
  selectedQuest = quest;
  const el = ELEMENTS[quest.element];
  $('qm-boss-img').src = quest.bossImg;
  $('qm-boss-img').style.borderColor = el.color;
  $('qm-code').textContent = `${quest.code} ／ ${el.name}属性`;
  $('qm-name').textContent = quest.name;
  $('qm-stars').textContent = '★'.repeat(quest.difficulty);
  $('qm-boss-name').textContent = `BOSS: ${quest.bossName}（全${quest.waves.length}バトル）`;

  const partyIds = state.parties[state.activeParty];
  const gimEl = $('qm-gimmicks');
  if (quest.gimmicks.length === 0) {
    gimEl.innerHTML = '<span class="gim-match-pill">基本ステージ（ギミックなし）</span>';
  } else {
    const mapAbi = { GB: 'AG', DW: 'ADW', W: 'AW', MINE: 'MS' };
    gimEl.innerHTML = quest.gimmicks
      .map((g) => {
        const abi = mapAbi[g];
        const matchCount = partyIds.filter((id) => HERO_MAP[id].abilities.includes(abi)).length;
        return `<span class="gim-match-pill">${GIMMICKS[g].short}：対応 <b>${matchCount}/4</b>体</span>`;
      })
      .join('');
  }

  renderMiniParty('qm-party', partyIds);
  $('qm-rewards').textContent = `ジェム+${quest.rewards.gems} / オーブ+${quest.rewards.orbs} / メダル+${quest.rewards.medal}`;
  $('modal-quest').classList.remove('hidden');
}

// ---------- Party Formation & Level Up ----------
function renderPartyScreen() {
  $('party-gems').textContent = state.gems;
  document.querySelectorAll('#party-tabs .tab-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.party) === state.activeParty);
  });

  const party = state.parties[state.activeParty];
  const slotsEl = $('party-slots');
  slotsEl.innerHTML = '';
  let totalHp = 0;
  const abiCount = { AG: 0, ADW: 0, AW: 0, MS: 0 };

  party.forEach((id, i) => {
    const h = HERO_MAP[id];
    const el = ELEMENTS[h.element];
    const lv = state.heroLevels[id] || 50;
    const stats = getHeroStats(h, lv);
    totalHp += stats.hp;
    h.abilities.forEach((ab) => (abiCount[ab] = (abiCount[ab] || 0) + 1));

    const div = document.createElement('div');
    div.className = `slot-card${i === selectedSlotIdx ? ' selected' : ''}`;
    div.style.setProperty('--el-col', el.color);
    div.innerHTML = `
      <span class="slot-num">${i + 1}</span>
      <img src="${h.img}" alt="${h.name}" />
      <div class="slot-name">${h.name}</div>
      <div class="slot-lv">Lv.${lv} / ${h.shotType === 'pierce' ? '貫通' : '反射'}</div>
    `;
    div.addEventListener('click', () => {
      audio.sfx('ui_tap');
      selectedSlotIdx = i;
      selectedHeroId = id;
      renderPartyScreen();
    });
    slotsEl.appendChild(div);
  });

  $('party-total-hp').textContent = totalHp.toLocaleString();
  $('party-abi-summary').textContent = Object.entries(abiCount)
    .filter(([, c]) => c > 0)
    .map(([k, c]) => `${k}:${c}`)
    .join(' ');

  renderHeroDetail();
  renderHeroBox();
}

function renderHeroDetail() {
  const h = HERO_MAP[selectedHeroId] || HEROES[0];
  const el = ELEMENTS[h.element];
  const lv = state.heroLevels[h.id] || 50;
  const stats = getHeroStats(h, lv);
  const cost = 60 + Math.floor(lv / 10) * 20;
  const isMax = lv >= 99;
  const abis = h.abilities
    .map((a) => `<span class="abi-pill" style="background:${ABILITIES[a].color}">${ABILITIES[a].short} ${ABILITIES[a].name}</span>`)
    .join('');

  $('hero-detail').innerHTML = `
    <div class="hd-top">
      <img src="${h.img}" class="hd-portrait" style="--el-col:${el.color}" alt="${h.name}" />
      <div class="hd-info">
        <div class="hd-name-row">
          <span class="hd-name">${h.name}</span>
          <span class="hd-badge" style="background:${el.color}">${el.name}</span>
          <span class="hd-badge" style="background:${h.shotType === 'pierce' ? '#1976d2' : '#d84315'}">${h.shotType === 'pierce' ? '貫通' : '反射'}</span>
        </div>
        <div class="hd-sub">★${h.rarity} ${h.title} ／ ${h.battleClass} ／ Lv.${lv}</div>
        <div class="hd-stats">
          <span>HP <b>${stats.hp.toLocaleString()}</b></span>
          <span>攻撃 <b>${stats.atk.toLocaleString()}</b></span>
          <span>速度 <b>${stats.spd}</b></span>
        </div>
      </div>
    </div>
    <div class="hd-skills">
      <div class="hd-skill-box"><b>友情: ${h.friendship.name}</b>${h.friendship.desc}</div>
      <div class="hd-skill-box"><b>SS (${h.ss.turn}T): ${h.ss.name}</b>${h.ss.desc}</div>
    </div>
    <div class="hd-actions">
      <div class="hd-abi-row">${abis}</div>
      <button id="btn-hero-lvup" class="btn-lvup" ${isMax || state.gems < cost ? 'disabled' : ''}>
        ${isMax ? 'Lv.MAX' : `強化 +5Lv (✦${cost})`}
      </button>
    </div>
  `;

  const lvBtn = $('btn-hero-lvup');
  if (lvBtn) {
    lvBtn.addEventListener('click', () => {
      if (isMax || state.gems < cost) return;
      state.gems -= cost;
      state.heroLevels[h.id] = Math.min(99, lv + 5);
      saveGame();
      audio.sfx('levelup');
      renderPartyScreen();
    });
  }
}

function renderHeroBox() {
  const box = $('hero-box');
  box.innerHTML = '';
  const party = state.parties[state.activeParty];
  const filtered = boxFilter === 'all' ? HEROES : HEROES.filter((h) => h.element === boxFilter);

  filtered.forEach((h) => {
    const el = ELEMENTS[h.element];
    const inPartyIdx = party.indexOf(h.id);
    const lv = state.heroLevels[h.id] || 50;
    const div = document.createElement('div');
    div.className = `box-unit${inPartyIdx >= 0 ? ' in-party' : ''}${selectedHeroId === h.id ? ' selected' : ''}`;
    div.style.setProperty('--el-col', el.color);
    div.innerHTML = `
      ${inPartyIdx >= 0 ? `<span class="box-in-tag">枠${inPartyIdx + 1}</span>` : ''}
      <img src="${h.img}" alt="${h.name}" />
      <div class="box-unit-name">${h.name}</div>
      <div class="slot-lv">Lv.${lv}</div>
    `;
    div.addEventListener('click', () => {
      audio.sfx('ui_select');
      selectedHeroId = h.id;
      // Swap into active slot!
      if (inPartyIdx >= 0 && inPartyIdx !== selectedSlotIdx) {
        const tmp = party[selectedSlotIdx];
        party[selectedSlotIdx] = h.id;
        party[inPartyIdx] = tmp;
      } else {
        party[selectedSlotIdx] = h.id;
      }
      saveGame();
      renderPartyScreen();
    });
    box.appendChild(div);
  });
}

// ---------- Battle Lifecycle ----------
function launchQuest(quest) {
  selectedQuest = quest;
  paused = false;
  $('modal-quest').classList.add('hidden');
  $('modal-pause').classList.add('hidden');
  $('screen-clear').classList.add('hidden');
  $('screen-gameover').classList.add('hidden');
  showScreen('battle');
  renderer.resize();
  engine.startQuest(quest, state.parties[state.activeParty], state.heroLevels);
  startLoop();
}

function startLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  lastTs = performance.now();
  const tick = (ts) => {
    const dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (currentScreen === 'battle' && !paused) {
      engine.update(dt);
      renderer.render(engine);
    }
    if (currentScreen === 'battle') {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  };
  rafId = requestAnimationFrame(tick);
}

function updateBattleHUD(snap) {
  if (!snap.quest) return;
  const waveEl = $('b-wave-label');
  waveEl.textContent = snap.waveLabel;
  waveEl.classList.toggle('boss', snap.isBossWave);
  $('b-quest-name').textContent = snap.quest.name;
  $('b-turn').textContent = snap.turn;
  $('b-speed-turn').textContent = snap.speedTurn;

  // Boss HP bar
  const bossBar = $('b-boss-bar');
  if (snap.boss) {
    bossBar.classList.remove('hidden');
    $('b-boss-name').textContent = snap.boss.name;
    $('b-boss-el').style.background = ELEMENTS[snap.boss.element].color;
    $('b-boss-hp-text').textContent = `${snap.boss.hp.toLocaleString()} / ${snap.boss.maxHp.toLocaleString()}`;
    $('b-boss-fill').style.width = `${Math.max(0, (snap.boss.hp / snap.boss.maxHp) * 100)}%`;
  } else {
    bossBar.classList.add('hidden');
  }

  // Combo badge
  const cb = $('b-combo-badge');
  if (snap.combo >= 2 && (snap.phase === 'moving' || snap.phase === 'post_shot')) {
    cb.classList.remove('hidden');
    $('b-combo-num').textContent = snap.combo;
    $('b-combo-dmg').textContent = `${snap.totalShotDmg.toLocaleString()} DMG`;
  } else {
    cb.classList.add('hidden');
  }

  // Aim tip
  const tip = $('b-aim-tip');
  if (snap.phase === 'aim') {
    tip.classList.remove('hidden');
    tip.textContent = snap.ssArmed
      ? 'SS発動待機中！引っ張って放とう！'
      : snap.allies[snap.activeIdx]?.ssReady
      ? '光っている味方をタップでSS発動！／引っ張ってショット'
      : '画面を引っ張ってショット！（味方に当てて友情コンボ）';
  } else {
    tip.classList.add('hidden');
  }

  // Team HP
  const hpPct = Math.max(0, Math.min(100, (snap.hp / snap.maxHp) * 100));
  const fill = $('b-hp-fill');
  fill.style.width = `${hpPct}%`;
  fill.classList.toggle('low', hpPct <= 30);
  $('b-hp-delay').style.width = `${hpPct}%`;
  $('b-hp-text').textContent = `${snap.hp.toLocaleString()} / ${snap.maxHp.toLocaleString()}`;

  // Ally dock
  const dock = $('b-ally-dock');
  dock.innerHTML = '';
  snap.allies.forEach((a) => {
    const el = ELEMENTS[a.element];
    const isActive = a.idx === snap.activeIdx && (snap.phase === 'aim' || snap.phase === 'moving');
    const isArmed = isActive && snap.ssArmed;
    const div = document.createElement('button');
    div.type = 'button';
    div.className = `dock-slot${isActive ? ' active' : ''}${a.ssReady ? ' ss-ready' : ''}${isArmed ? ' ss-armed' : ''}`;
    div.style.setProperty('--el-col', el.color);
    div.innerHTML = `
      ${isActive && snap.phase === 'aim' ? `<span class="dock-go">${isArmed ? 'SS ON!' : a.ssReady ? 'TAP SS!' : 'TURN'}</span>` : ''}
      <img src="${a.img}" alt="${a.name}" />
      <span class="dock-ss ${a.ssReady ? 'ok' : ''}">${a.ssReady ? 'SS OK!' : `SS ${a.ssCd}T`}</span>
    `;
    div.addEventListener('click', () => {
      if (isActive && snap.phase === 'aim' && a.ssReady) {
        engine.toggleSS();
      }
    });
    dock.appendChild(div);
  });
}

function showSSCutin(hero) {
  const el = $('ss-cutin');
  $('cutin-img').src = hero.img;
  $('cutin-name').textContent = hero.ss.name;
  $('cutin-hero').textContent = `${hero.name} — ${hero.title}`;
  el.classList.remove('hidden');
  // Restart animation cleanly
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  if (cutinTimer) clearTimeout(cutinTimer);
  cutinTimer = setTimeout(() => el.classList.add('hidden'), 1150);
}

// ---------- Clear & Game Over Screens ----------
function spawnConfetti() {
  const layer = $('confetti-layer');
  layer.innerHTML = '';
  const colors = ['#ffe047', '#ff5277', '#40e0ff', '#6bff9f', '#c47dff', '#ff9f43', '#ffffff'];
  for (let i = 0; i < 42; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = `${2.2 + Math.random() * 2.2}s`;
    c.style.animationDelay = `${Math.random() * 0.6}s`;
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    layer.appendChild(c);
  }
}

function grantRewards(summary) {
  if (chestOpened) return;
  chestOpened = true;
  state.gems += summary.rewards.gems;
  state.orbs += summary.rewards.orbs;
  state.medals += summary.rewards.medal;
  state.exp += 40 * summary.quest.difficulty;
  if (state.exp >= 100) {
    state.rank += Math.floor(state.exp / 100);
    state.exp %= 100;
  }
  const prev = state.clears[summary.quest.id];
  const order = { S: 3, A: 2, B: 1 };
  state.clears[summary.quest.id] = {
    rank: prev && order[prev.rank] > order[summary.rank] ? prev.rank : summary.rank,
    count: (prev ? prev.count : 0) + 1,
  };
  saveGame();

  $('chest-emoji').textContent = '🎁';
  $('chest-emoji').classList.add('opened');
  $('chest-label').textContent = '報酬を獲得しました！';
  const rewEl = $('res-rewards');
  rewEl.classList.remove('hidden');
  rewEl.innerHTML = `
    <span class="reward-pill">✦ ジェム +${summary.rewards.gems}</span>
    <span class="reward-pill">◆ オーブ +${summary.rewards.orbs}</span>
    <span class="reward-pill">● メダル +${summary.rewards.medal}</span>
  `;
}

function showClearScreen(summary) {
  pendingResult = summary;
  chestOpened = false;
  spawnConfetti();

  $('res-quest-name').textContent = `${summary.quest.code}  ${summary.quest.name}`;
  const stamp = $('res-rank-stamp');
  stamp.textContent = summary.rank;
  stamp.style.animation = 'none';
  void stamp.offsetWidth;
  stamp.style.animation = '';

  const badges = [];
  if (summary.speedClear) badges.push(`<span class="res-badge gold">スピードクリア！</span>`);
  if (summary.noContinue) badges.push(`<span class="res-badge">ノーコンティニュー</span>`);
  if (summary.noDmgTaken) badges.push(`<span class="res-badge gold">ノーダメージ!!</span>`);
  $('res-badges').innerHTML = badges.join('');

  $('res-turns').textContent = `${summary.turns}T (目標${summary.speedTurn}T)`;
  $('res-time').textContent = `${summary.elapsedSec}s`;
  $('res-combo').textContent = `${summary.maxCombo} HIT`;
  $('res-dmg').textContent = summary.maxSingleDmg.toLocaleString();

  $('chest-emoji').textContent = '🧰';
  $('chest-emoji').classList.remove('opened');
  $('chest-label').textContent = 'タップして報酬宝箱を開封！';
  $('res-rewards').classList.add('hidden');
  $('res-rewards').innerHTML = '';

  const nextQuest = QUESTS.find((q) => q.id === summary.quest.id + 1);
  const unlockNote = $('res-unlock-note');
  if (nextQuest && !state.clears[nextQuest.id]) {
    unlockNote.classList.remove('hidden');
    unlockNote.textContent = `NEW QUEST!! 「${nextQuest.name}」に挑戦しよう！`;
  } else {
    unlockNote.classList.add('hidden');
  }

  $('btn-res-next').textContent = nextQuest ? '次のステージへ ▸' : 'もう一度挑む';
  $('screen-clear').classList.remove('hidden');
}

function showGameOverScreen(summary) {
  $('go-sub').textContent = `${summary.quest.name} — ターン ${summary.turns} で敗北…`;
  $('screen-gameover').classList.remove('hidden');
}

// ---------- Event Listeners ----------
$('btn-start').addEventListener('click', () => {
  audio.unlock();
  audio.sfx('ui_select');
  showScreen('home');
});

$('btn-go-party').addEventListener('click', () => {
  audio.unlock();
  audio.sfx('ui_select');
  showScreen('party');
});

$('btn-party-back').addEventListener('click', () => {
  audio.sfx('ui_back');
  showScreen('home');
});

document.querySelectorAll('.nav-btn[data-nav]').forEach((b) => {
  b.addEventListener('click', () => {
    audio.unlock();
    audio.sfx('ui_tap');
    showScreen(b.dataset.nav);
  });
});

document.querySelectorAll('#party-tabs .tab-btn').forEach((b) => {
  b.addEventListener('click', () => {
    audio.sfx('ui_tap');
    state.activeParty = Number(b.dataset.party);
    selectedHeroId = state.parties[state.activeParty][selectedSlotIdx];
    saveGame();
    renderPartyScreen();
  });
});

document.querySelectorAll('#box-filters .filt-btn').forEach((b) => {
  b.addEventListener('click', () => {
    audio.sfx('ui_tap');
    boxFilter = b.dataset.el;
    document.querySelectorAll('#box-filters .filt-btn').forEach((x) => x.classList.toggle('active', x === b));
    renderHeroBox();
  });
});

// Quest modal
$('btn-quest-close').addEventListener('click', () => {
  audio.sfx('ui_back');
  $('modal-quest').classList.add('hidden');
});
$('btn-qm-edit').addEventListener('click', () => {
  audio.sfx('ui_select');
  $('modal-quest').classList.add('hidden');
  showScreen('party');
});
$('btn-qm-launch').addEventListener('click', () => {
  audio.unlock();
  audio.sfx('ui_select');
  if (selectedQuest) launchQuest(selectedQuest);
});

// Sound modal
function openSoundModal() {
  audio.unlock();
  audio.sfx('ui_tap');
  updateSoundIcons();
  $('modal-sound').classList.remove('hidden');
}
$('btn-sound-home').addEventListener('click', openSoundModal);
$('btn-nav-sound').addEventListener('click', openSoundModal);
$('btn-battle-sound').addEventListener('click', openSoundModal);
$('btn-sound-close').addEventListener('click', () => {
  audio.sfx('ui_back');
  $('modal-sound').classList.add('hidden');
});
$('rng-bgm').addEventListener('input', (e) => {
  state.sound.bgm = Number(e.target.value);
  audio.setBgmVolume(state.sound.bgm / 100);
  saveGame();
});
$('rng-sfx').addEventListener('input', (e) => {
  state.sound.sfx = Number(e.target.value);
  audio.setSfxVolume(state.sound.sfx / 100);
  saveGame();
});
$('btn-toggle-mute').addEventListener('click', () => {
  state.sound.muted = !state.sound.muted;
  audio.setMuted(state.sound.muted);
  updateSoundIcons();
  saveGame();
});

// Pause modal
$('btn-battle-pause').addEventListener('click', () => {
  audio.sfx('ui_tap');
  paused = true;
  $('modal-pause').classList.remove('hidden');
});
$('btn-pause-resume').addEventListener('click', () => {
  audio.sfx('ui_tap');
  paused = false;
  $('modal-pause').classList.add('hidden');
  lastTs = performance.now();
});
$('btn-pause-retry').addEventListener('click', () => {
  audio.sfx('ui_select');
  if (selectedQuest) launchQuest(selectedQuest);
});
$('btn-pause-retire').addEventListener('click', () => {
  audio.sfx('ui_back');
  paused = false;
  $('modal-pause').classList.add('hidden');
  showScreen('home');
});

// Clear overlay
$('btn-open-chest').addEventListener('click', () => {
  if (!pendingResult || chestOpened) return;
  audio.sfx('chest_open');
  grantRewards(pendingResult);
});
$('btn-res-home').addEventListener('click', () => {
  if (pendingResult && !chestOpened) grantRewards(pendingResult);
  audio.sfx('ui_tap');
  $('screen-clear').classList.add('hidden');
  showScreen('home');
});
$('btn-res-next').addEventListener('click', () => {
  if (pendingResult && !chestOpened) grantRewards(pendingResult);
  audio.sfx('ui_select');
  $('screen-clear').classList.add('hidden');
  const next = QUESTS.find((q) => q.id === pendingResult.quest.id + 1) || pendingResult.quest;
  launchQuest(next);
});

// Game Over overlay
$('btn-go-continue').addEventListener('click', () => {
  audio.sfx('ui_select');
  $('screen-gameover').classList.add('hidden');
  engine.continueBattle();
});
$('btn-go-retry').addEventListener('click', () => {
  audio.sfx('ui_select');
  if (selectedQuest) launchQuest(selectedQuest);
});
$('btn-gameover-party').addEventListener('click', () => {
  audio.sfx('ui_select');
  $('screen-gameover').classList.add('hidden');
  showScreen('party');
});
$('btn-go-home').addEventListener('click', () => {
  audio.sfx('ui_back');
  $('screen-gameover').classList.add('hidden');
  showScreen('home');
});

// Battle Pointer Events (Slingshot Pull)
canvas.addEventListener('pointerdown', (e) => {
  if (currentScreen !== 'battle' || paused) return;
  audio.unlock();
  canvas.setPointerCapture(e.pointerId);
  const pt = renderer.clientToWorld(e.clientX, e.clientY);
  engine.pointerDown(pt.x, pt.y);
});
canvas.addEventListener('pointermove', (e) => {
  if (!engine.aiming) return;
  const pt = renderer.clientToWorld(e.clientX, e.clientY);
  engine.pointerMove(pt.x, pt.y);
});
const finishPull = (e) => {
  if (!engine.aiming) return;
  try { canvas.releasePointerCapture(e.pointerId); } catch {}
  engine.pointerUp();
};
canvas.addEventListener('pointerup', finishPull);
canvas.addEventListener('pointercancel', finishPull);

// Resize handling
window.addEventListener('resize', () => {
  if (currentScreen === 'battle') renderer.resize();
});

updateSoundIcons();
