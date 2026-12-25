// BRICK DUEL — Main Application Controller
// Wires BreakoutEngine, BreakoutAI, ArenaRenderer, SoundEngine, NET_API (PeerJS), QR_API, and Mobile Touch Input
(function (global) {
  'use strict';

  const B = global.BREAKOUT;
  const R = global.RENDERER;
  const NET_API = global.NET_API;
  const QR_API = global.QR_API;

  const $ = (id) => document.getElementById(id);
  const PROFILE_KEY = 'brickduel_profile_v1';
  const BLITZ_MS = 90000;

  const state = {
    phase: 'title',       // 'title' | 'lobby' | 'playing' | 'pause' | 'result'
    gameMode: 'cpu',      // 'cpu' | 'solo' | 'p2p'
    rule: 'survival',     // 'survival' | 'blitz'
    cpuDiff: 'normal',    // 'easy' | 'normal' | 'hard'
    seed: 123456,
    started: false,
    startedAt: 0,
    elapsedMs: 0,
    countdownMs: 0,
    lastCountNum: 0,
    spectating: false,
    hostLost: false,
    matchEnded: false,
    targetId: null,

    // Authoritative / mirrored player states keyed by id
    players: new Map(),
    edits: [],            // Capped log of recent edits for late joiners

    // Local & CPU engines
    engine: null,
    cpuEngine: null,
    cpuAI: null,
  };

  function loadProfile() {
    let name = 'PLAYER';
    let color = Math.floor(Math.random() * 8);
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.name) name = NET_API.sanitizeName(parsed.name, 'PLAYER');
        if (Number.isInteger(parsed.color)) color = NET_API.clampColor(parsed.color);
      }
    } catch (e) { /* ignore */ }
    return { name, color };
  }

  function saveProfile(name, color) {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ name, color }));
    } catch (e) { /* ignore */ }
  }

  const profile = loadProfile();
  const audio = new global.SoundEngine();
  const renderer = new R.ArenaRenderer($('game-canvas'), $('arena-wrap'));
  const titleBg = new R.TitleBgRenderer($('title-bg'));

  const rivalCards = new Map();
  let toastTimer = 0;
  let lastFrameTs = 0;
  let posAcc = 0;
  let editAcc = 0;
  let hudAcc = 0;

  // ---- INPUT STATE ----
  const INPUT = {
    keys: new Set(),
    padPointerId: null,
    padDownTs: 0,
    padDownX: 0,
    padMoved: false,
    canvasPointerId: null,
    canvasLastX: 0,
    canvasDownTs: 0,
    canvasMoved: false,
  };

  function resetInput() {
    INPUT.keys.clear();
    INPUT.padPointerId = null;
    INPUT.canvasPointerId = null;
  }

  // ---- UI HELPERS ----
  function showScreen(name) {
    $('screen-title').classList.toggle('hidden', name !== 'title');
    $('screen-lobby').classList.toggle('hidden', name !== 'lobby');
    $('screen-game').classList.toggle('hidden', name !== 'game');
    if (name === 'game') {
      requestAnimationFrame(() => renderer.resize());
    } else if (name === 'title') {
      titleBg.resize();
    }
  }

  function setStatus(text, kind) {
    const el1 = $('join-status');
    const el2 = $('lobby-status');
    if (el1) {
      el1.textContent = text || '';
      el1.dataset.kind = kind || '';
    }
    if (el2) {
      el2.textContent = text || '';
      el2.dataset.kind = kind || '';
    }
  }

  function showToast(text, durationMs) {
    const el = $('toast-banner');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, durationMs || 2100);
  }

  function updateMuteButton() {
    const btn = $('btn-mute');
    if (btn) btn.textContent = audio.muted ? '🔇' : '🔊';
  }

  function updateRuleChips(containerId, rule, interactive) {
    const wrap = $(containerId);
    if (!wrap) return;
    for (const btn of wrap.querySelectorAll('.chip')) {
      btn.classList.toggle('active', btn.dataset.rule === rule);
      btn.disabled = !interactive;
    }
  }

  function buildColorSwatches() {
    const box = $('color-swatches');
    if (!box) return;
    box.innerHTML = '';
    R.PLAYER_COLORS.forEach((hex, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch' + (idx === profile.color ? ' active' : '');
      btn.style.background = hex;
      btn.setAttribute('aria-label', `カラー ${idx + 1}`);
      btn.addEventListener('click', () => {
        profile.color = idx;
        saveProfile(profile.name, profile.color);
        for (const s of box.querySelectorAll('.swatch')) s.classList.remove('active');
        btn.classList.add('active');
        NET_API.updateProfile(profile.name, profile.color);
      });
      box.appendChild(btn);
    });
  }

  function renderLobbyRoster(roster) {
    const ul = $('lobby-roster');
    const cnt = $('lobby-count');
    if (!ul) return;
    ul.innerHTML = '';
    const myId = NET_API.NET.myId;
    if (cnt) cnt.textContent = `${roster.length}/6`;

    for (const p of roster) {
      const li = document.createElement('li');
      li.className = 'roster-item';

      const dot = document.createElement('span');
      dot.className = 'roster-dot';
      dot.style.background = R.PLAYER_COLORS[p.color % R.PLAYER_COLORS.length];

      const nameEl = document.createElement('span');
      nameEl.className = 'roster-name';
      nameEl.textContent = p.name;

      li.appendChild(dot);
      li.appendChild(nameEl);

      if (p.host) {
        const tag = document.createElement('span');
        tag.className = 'roster-tag';
        tag.textContent = 'HOST';
        li.appendChild(tag);
      }
      if (p.id === myId) {
        const you = document.createElement('span');
        you.className = 'roster-tag you';
        you.textContent = 'YOU';
        li.appendChild(you);
      }
      ul.appendChild(li);
    }

    const isHost = NET_API.NET.mode === 'host';
    const startBtn = $('btn-start');
    const waitMsg = $('guest-wait-msg');
    if (startBtn) {
      startBtn.classList.toggle('hidden', !isHost);
      startBtn.textContent = roster.length >= 2
        ? `対戦スタート（${roster.length}人）`
        : '対戦スタート（後から参加OK）';
    }
    if (waitMsg) {
      waitMsg.classList.toggle('hidden', isHost);
      if (!isHost && !state.hostLost) {
        waitMsg.textContent = 'ホストの開始を待っています…';
      }
    }
  }

  // ---- PLAYER STATE SYNC & SNAPSHOT ----
  function makeInitialPlayerEntry(info, gridStr) {
    return {
      id: info.id,
      name: info.name,
      color: info.color || 0,
      host: !!info.host,
      grid: gridStr,
      wv: 1,
      sc: 0,
      lv: 3,
      cb: 0,
      al: true,
      inc: 0,
      pw: 0,
      px: 0.5,
      bx: 0.5,
      by: 0.85,
      drawPx: 0.5,
      drawBx: 0.5,
      drawBy: 0.85,
      fresh: true,
    };
  }

  function recordEdit(entry) {
    state.edits.push(entry);
    if (state.edits.length > 150) {
      state.edits.splice(0, state.edits.length - 150);
    }
  }

  function syncLocalToPlayerMap() {
    if (!state.engine) return;
    const myId = state.gameMode === 'p2p' ? NET_API.NET.myId : 'local';
    const p = state.players.get(myId);
    if (!p) return;
    p.grid = state.engine.exportGridString();
    p.wv = state.engine.wave;
    p.sc = state.engine.score;
    p.lv = state.engine.lives;
    p.cb = state.engine.combo;
    p.al = state.engine.alive;
    p.inc = state.engine.incoming.length;
    p.pw = state.engine.powerMask();
    p.px = state.engine.paddleX / B.WIDTH;
    const ball = state.engine.balls[0];
    if (ball) {
      p.bx = ball.x / B.WIDTH;
      p.by = ball.y / B.HEIGHT;
    }
  }

  function applyEditToPlayer(edit) {
    if (!edit || !edit.id) return false;
    let p = state.players.get(edit.id);
    if (!p && edit.kind === 'wave') {
      const rosterInfo = NET_API.NET.roster.get(edit.id);
      if (rosterInfo) {
        p = makeInitialPlayerEntry(rosterInfo, edit.grid);
        state.players.set(edit.id, p);
      }
    }
    if (!p) return false;

    if (edit.kind === 'cells') {
      if (edit.wave >= p.wv) {
        const arr = p.grid.split('');
        for (const [idx, ch] of edit.changes) {
          if (idx >= 0 && idx < B.GRID_LEN) arr[idx] = ch;
        }
        p.grid = arr.join('');
        p.wv = edit.wave;
      }
      recordEdit(edit);
      return true;
    }

    if (edit.kind === 'grid' || edit.kind === 'wave') {
      p.grid = edit.grid;
      p.wv = edit.wave;
      recordEdit(edit);
      return true;
    }

    if (edit.kind === 'attack') {
      recordEdit(edit);
      const myId = NET_API.NET.myId;
      if (edit.targetId === myId && state.engine && state.engine.alive) {
        state.engine.queueIncomingAttack(edit.atkType, edit.amount, edit.id);
      }
      return true;
    }

    if (edit.kind === 'rule') {
      state.rule = edit.mode === 'blitz' ? 'blitz' : 'survival';
      updateRuleChips('lobby-rule-group', state.rule, NET_API.NET.mode === 'host');
      return true;
    }

    return false;
  }

  function pickTargetId() {
    const myId = state.gameMode === 'p2p' ? NET_API.NET.myId : 'local';
    if (state.gameMode === 'cpu') return 'cpu';
    if (state.targetId && state.targetId !== myId) {
      const cur = state.players.get(state.targetId);
      if (cur && cur.al) return state.targetId;
    }
    let best = null;
    for (const p of state.players.values()) {
      if (p.id === myId || !p.al) continue;
      if (!best || p.sc > best.sc) best = p;
    }
    if (best) {
      state.targetId = best.id;
      return best.id;
    }
    // Fallback to any non-self player
    for (const p of state.players.values()) {
      if (p.id !== myId) return p.id;
    }
    return null;
  }

  // ---- ENGINE EVENT HANDLER ----
  function handleLocalEngineEvent(ev) {
    if (!ev) return;
    switch (ev.type) {
      case 'paddle':
        audio.paddle(ev.smash);
        break;
      case 'wall':
        audio.wall();
        break;
      case 'brickHit':
        audio.brickHit();
        renderer.spawnBurst(ev.x, ev.y, '#94a3b8', 4);
        break;
      case 'brickBreak': {
        audio.brickBreak(ev.combo);
        const pal = R.BRICK_PALETTE[ev.ch] || R.BRICK_PALETTE.a;
        renderer.spawnBurst(ev.x, ev.y, pal.glow, ev.ch === 'G' ? 14 : 8);
        if (ev.combo >= 4 && ev.combo % 2 === 0) {
          renderer.spawnPopup(ev.x, ev.y - 8, `×${ev.combo}`, '#fde047');
        }
        break;
      }
      case 'bomb':
        audio.bomb();
        renderer.addShake(7);
        renderer.spawnRing(ev.x, ev.y, '#fb7185', 58);
        renderer.spawnBurst(ev.x, ev.y, '#ff7043', 18);
        break;
      case 'powerup':
        audio.powerup();
        renderer.spawnPopup(ev.x, ev.y - 16, ev.pType, '#00e5ff');
        break;
      case 'laser':
        audio.laser();
        break;
      case 'smashWave':
        audio.smashWave();
        break;
      case 'smashHit':
        audio.paddle(true);
        renderer.addShake(5);
        renderer.spawnRing(ev.x, ev.y, '#00e5ff', 42);
        renderer.spawnPopup(ev.x, ev.y - 14, 'SMASH!', '#00e5ff');
        break;
      case 'shieldSave':
        audio.paddle(false);
        renderer.spawnRing(ev.x, ev.y, '#60a5fa', 34);
        renderer.spawnPopup(ev.x, ev.y - 16, 'SHIELD SAVE', '#60a5fa');
        break;
      case 'counter':
        audio.counter();
        renderer.spawnPopup(ev.x, ev.y, 'COUNTER!', '#00e676');
        break;
      case 'attackOut': {
        audio.attackSend();
        if (state.gameMode === 'cpu' && state.cpuEngine && state.cpuEngine.alive) {
          state.cpuEngine.queueIncomingAttack(ev.atkType, ev.amount, 'PLAYER');
          showToast(`⚡ ATTACK → CPU (${ev.atkType.toUpperCase()})`, 1300);
        } else if (state.gameMode === 'p2p') {
          const targetId = pickTargetId();
          if (targetId) {
            const targetName = state.players.get(targetId)?.name || 'RIVAL';
            NET_API.sendEdit({ kind: 'attack', targetId, atkType: ev.atkType, amount: ev.amount });
            showToast(`⚡ ATTACK → ${targetName}`, 1300);
          }
        }
        break;
      }
      case 'incomingWarn':
        audio.attackWarn();
        showToast(`⚠ 攻撃が来る！ ブロック破壊で迎撃！`, 1400);
        break;
      case 'hazardApplied':
        audio.damage();
        renderer.addShake(6);
        renderer.addFlash('#ff3d71', 0.24);
        if (ev.atkType === 'narrow') renderer.spawnPopup(B.WIDTH / 2, B.PADDLE_Y - 26, 'NARROW CURSE!', '#fb7185');
        else if (ev.atkType === 'fortify') renderer.spawnPopup(B.WIDTH / 2, 160, 'ARMOR UP!', '#94a3b8');
        else renderer.spawnPopup(B.WIDTH / 2, 80, 'GARBAGE ROW!', '#ff3d71');
        if (state.gameMode === 'p2p' && state.engine) {
          state.engine.dirtyCells.length = 0;
          NET_API.sendEdit({
            kind: 'grid',
            wave: state.engine.wave,
            grid: state.engine.exportGridString(),
          });
          syncLocalToPlayerMap();
        }
        break;
      case 'waveClear':
        audio.waveClear();
        renderer.addFlash('#00e5ff', 0.22);
        renderer.spawnPopup(B.WIDTH / 2, B.HEIGHT / 2, `WAVE ${ev.wave}`, '#00e5ff');
        if (state.gameMode === 'p2p') {
          NET_API.sendEdit({
            kind: 'wave',
            wave: state.engine.wave,
            grid: state.engine.exportGridString(),
          });
        }
        break;
      case 'lifeLost':
      case 'dropPenalty':
        audio.damage();
        renderer.addShake(7);
        renderer.addFlash('#ff3d71', 0.3);
        break;
      case 'ko':
        audio.ko();
        renderer.addShake(10);
        renderer.addFlash('#ff3d71', 0.45);
        state.spectating = true;
        if (state.gameMode === 'p2p') {
          syncLocalToPlayerMap();
          NET_API.sendApp({ kind: 'ko' });
        }
        break;
      default:
        break;
    }
  }

  // ---- RIVALS STRIP DOM ----
  function rebuildRivalsStrip() {
    const strip = $('rivals-strip');
    if (!strip) return;
    strip.innerHTML = '';
    rivalCards.clear();

    if (state.gameMode === 'solo') {
      const box = document.createElement('div');
      box.className = 'solo-strip-info';
      box.innerHTML = `<span>SOLO ENDLESS</span><span>COMBO <strong id="solo-combo">0</strong></span><span>WAVE <strong id="solo-wave">1</strong></span>`;
      strip.appendChild(box);
      return;
    }

    const myId = state.gameMode === 'p2p' ? NET_API.NET.myId : 'local';
    const targetId = pickTargetId();
    for (const p of state.players.values()) {
      if (p.id === myId) continue;
      const card = document.createElement('div');
      card.className = 'rival-card' + (p.id === targetId ? ' target' : '') + (p.al === false ? ' dead' : '');
      card.dataset.pid = p.id;

      const mini = document.createElement('canvas');
      mini.className = 'rival-mini';
      mini.width = 68;
      mini.height = 86;

      const info = document.createElement('div');
      info.className = 'rival-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'rival-name';
      nameEl.textContent = p.name;
      nameEl.style.color = R.PLAYER_COLORS[p.color % R.PLAYER_COLORS.length];

      const statsEl = document.createElement('span');
      statsEl.className = 'rival-stats';
      statsEl.textContent = `W${p.wv} · ${p.sc}`;

      const heartsEl = document.createElement('span');
      heartsEl.className = 'rival-hearts';
      heartsEl.textContent = state.rule === 'blitz' ? `CB ×${p.cb}` : '♥'.repeat(Math.max(0, p.lv));

      info.appendChild(nameEl);
      info.appendChild(statsEl);
      info.appendChild(heartsEl);
      card.appendChild(mini);
      card.appendChild(info);

      card.addEventListener('click', () => {
        if (state.gameMode === 'p2p' && p.al) {
          state.targetId = p.id;
          for (const [rid, rec] of rivalCards) {
            rec.card.classList.toggle('target', rid === state.targetId);
          }
          showToast(`🎯 ターゲット変更: ${p.name}`, 1100);
        }
      });

      strip.appendChild(card);
      rivalCards.set(p.id, { card, mini, nameEl, statsEl, heartsEl });
    }
  }

  function updateRivalsStrip(dt) {
    if (state.gameMode === 'solo') {
      const c = $('solo-combo');
      const w = $('solo-wave');
      if (c && state.engine) c.textContent = String(state.engine.combo);
      if (w && state.engine) w.textContent = String(state.engine.wave);
      return;
    }

    const myId = state.gameMode === 'p2p' ? NET_API.NET.myId : 'local';
    if (state.gameMode === 'cpu' && state.cpuEngine) {
      const cp = state.players.get('cpu');
      if (cp) {
        cp.grid = state.cpuEngine.exportGridString();
        cp.wv = state.cpuEngine.wave;
        cp.sc = state.cpuEngine.score;
        cp.lv = state.cpuEngine.lives;
        cp.cb = state.cpuEngine.combo;
        cp.al = state.cpuEngine.alive;
        cp.px = state.cpuEngine.paddleX / B.WIDTH;
        const cb = state.cpuEngine.balls[0];
        if (cb) {
          cp.bx = cb.x / B.WIDTH;
          cp.by = cb.y / B.HEIGHT;
        }
        cp.drawPx = cp.px;
        cp.drawBx = cp.bx;
        cp.drawBy = cp.by;
      }
    }

    const k = 1 - Math.exp(-14 * dt);
    for (const [pid, rec] of rivalCards) {
      const p = state.players.get(pid);
      if (!p || pid === myId) continue;
      if (state.gameMode === 'p2p') {
        p.drawPx += (p.px - p.drawPx) * k;
        p.drawBx += (p.bx - p.drawBx) * k;
        p.drawBy += (p.by - p.drawBy) * k;
      }
      rec.card.classList.toggle('target', pid === state.targetId);
      rec.card.classList.toggle('dead', p.al === false);
      rec.nameEl.textContent = p.name;
      rec.nameEl.style.color = R.PLAYER_COLORS[p.color % R.PLAYER_COLORS.length];
      rec.statsEl.textContent = `W${p.wv} · ${p.sc}`;
      rec.heartsEl.textContent = state.rule === 'blitz'
        ? `CB ×${p.cb}`
        : (p.al ? '♥'.repeat(Math.max(0, p.lv)) : 'K.O.');
      R.drawMiniBoard(rec.mini, p, pid === state.targetId);
    }
  }

  // ---- MATCH LIFECYCLE ----
  function startLocalOrCpuMatch(mode) {
    NET_API.cleanupNet();
    NET_API.NET.mode = 'solo';
    state.gameMode = mode; // 'cpu' | 'solo'
    state.seed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
    state.started = true;
    state.hostLost = false;
    state.matchEnded = false;
    state.spectating = false;
    state.elapsedMs = 0;
    state.countdownMs = 2400;
    state.lastCountNum = 4;
    state.edits = [];
    state.players.clear();

    const startGrid = B.generateWaveGrid(state.seed, 1);
    state.players.set('local', makeInitialPlayerEntry({
      id: 'local',
      name: profile.name,
      color: profile.color,
      host: true,
    }, startGrid));

    state.engine = new B.BreakoutEngine({
      id: 'local',
      seed: state.seed,
      mode: state.rule,
      onEvent: handleLocalEngineEvent,
    });

    if (mode === 'cpu') {
      state.players.set('cpu', makeInitialPlayerEntry({
        id: 'cpu',
        name: `CPU (${state.cpuDiff.toUpperCase()})`,
        color: 3,
        host: false,
      }, startGrid));
      state.cpuEngine = new B.BreakoutEngine({
        id: 'cpu',
        seed: state.seed,
        mode: state.rule,
        isCpu: true,
        onEvent: (ev) => {
          if (ev.type === 'attackOut' && state.engine && state.engine.alive) {
            state.engine.queueIncomingAttack(ev.atkType, ev.amount, 'CPU');
          }
        },
      });
      state.cpuAI = new B.BreakoutAI(state.cpuDiff);
      state.targetId = 'cpu';
    } else {
      state.cpuEngine = null;
      state.cpuAI = null;
      state.targetId = null;
    }

    enterGameScreen();
  }

  function enterGameScreen() {
    resetInput();
    renderer.clearFx();
    $('pause-modal').classList.add('hidden');
    $('result-modal').classList.add('hidden');
    $('qr-modal').classList.add('hidden');
    $('emote-bar').classList.toggle('hidden', state.gameMode !== 'p2p');

    const hudRoom = $('hud-room');
    if (hudRoom) {
      hudRoom.textContent = state.gameMode === 'p2p'
        ? `ROOM ${NET_API.NET.room} · ${state.players.size}P`
        : state.gameMode === 'cpu'
          ? `VS CPU (${state.cpuDiff.toUpperCase()})`
          : 'SOLO';
    }

    state.phase = 'playing';
    showScreen('game');
    rebuildRivalsStrip();
    updateHud();
  }

  function checkMatchEnd() {
    if (state.matchEnded || state.phase !== 'playing') return;

    if (state.rule === 'blitz' && state.elapsedMs >= BLITZ_MS) {
      finishMatch();
      return;
    }

    if (state.rule === 'survival') {
      if (state.gameMode === 'solo') {
        if (state.engine && !state.engine.alive) finishMatch();
        return;
      }
      if (state.gameMode === 'cpu') {
        if ((state.engine && !state.engine.alive) || (state.cpuEngine && !state.cpuEngine.alive)) {
          finishMatch();
        }
        return;
      }
      if (state.gameMode === 'p2p') {
        const list = [...state.players.values()];
        const alive = list.filter((p) => p.al !== false);
        if (list.length >= 2 && alive.length <= 1) {
          finishMatch();
        } else if (list.length === 1 && state.engine && !state.engine.alive) {
          finishMatch();
        }
      }
    }
  }

  function finishMatch() {
    if (state.matchEnded) return;
    state.matchEnded = true;
    state.phase = 'result';
    syncLocalToPlayerMap();

    const list = [...state.players.values()].sort((a, b) => {
      if (state.rule === 'survival' && (a.al !== b.al)) return a.al ? -1 : 1;
      return b.sc - a.sc;
    });

    const myId = state.gameMode === 'p2p' ? NET_API.NET.myId : 'local';
    const winner = list[0];
    const iWon = winner && winner.id === myId;

    if (iWon) audio.victory();
    else audio.ko();

    $('result-title').textContent = state.gameMode === 'solo'
      ? 'GAME OVER'
      : (iWon ? 'VICTORY!' : 'DEFEAT');
    $('result-badge').textContent = state.rule === 'blitz' ? '90秒スコア決着' : 'サバイバル決着';
    $('result-summary').textContent = state.gameMode === 'solo'
      ? `到達 WAVE ${state.engine?.wave || 1} / スコア ${state.engine?.score || 0}`
      : (winner ? `${winner.name} の勝利！` : '対戦終了');

    const ul = $('result-standings');
    ul.innerHTML = '';
    list.forEach((p, idx) => {
      const li = document.createElement('li');
      li.className = 'standing-row';
      const left = document.createElement('span');
      left.textContent = `#${idx + 1} ${p.name}${p.id === myId ? ' (YOU)' : ''}`;
      left.style.color = R.PLAYER_COLORS[p.color % R.PLAYER_COLORS.length];
      const right = document.createElement('span');
      right.textContent = `${p.sc} pts · W${p.wv}`;
      li.appendChild(left);
      li.appendChild(right);
      ul.appendChild(li);
    });

    const rematchBtn = $('btn-rematch');
    if (rematchBtn) {
      rematchBtn.classList.toggle('hidden', state.hostLost);
      rematchBtn.textContent = state.gameMode === 'p2p' ? 'ロビーに戻る' : 'もう一度';
    }
    $('result-modal').classList.remove('hidden');
  }

  function pauseGame(reason, disableResume) {
    if (state.phase === 'pause' && !disableResume) return;
    if (state.phase === 'playing') state.phase = 'pause';
    resetInput();

    $('pause-title').textContent = disableResume ? '接続が切れました' : 'PAUSE';
    $('pause-desc').textContent = reason || '対戦を一時停止しています。';

    const resumeBtn = $('btn-resume');
    resumeBtn.disabled = !!disableResume;
    resumeBtn.classList.toggle('hidden', !!disableResume);

    const inviteRow = $('pause-invite-row');
    const showInvite = !disableResume && state.gameMode === 'p2p' && NET_API.NET.mode === 'host';
    inviteRow.classList.toggle('hidden', !showInvite);
    if (showInvite) $('pause-room-code').textContent = NET_API.NET.room;

    $('pause-modal').classList.remove('hidden');
  }

  function resumeGame() {
    if (state.hostLost || state.phase !== 'pause') return;
    $('pause-modal').classList.add('hidden');
    state.phase = 'playing';
  }

  function returnToTitle() {
    NET_API.cleanupNet();
    NET_API.NET.mode = 'solo';
    state.started = false;
    state.hostLost = false;
    state.matchEnded = false;
    state.engine = null;
    state.cpuEngine = null;
    state.players.clear();
    state.edits = [];
    $('pause-modal').classList.add('hidden');
    $('result-modal').classList.add('hidden');
    $('qr-modal').classList.add('hidden');
    state.phase = 'title';
    showScreen('title');
    setStatus('');
  }

  // ---- HUD UPDATES ----
  function updateHud() {
    const eng = state.engine;
    if (!eng) return;

    const timerEl = $('hud-timer');
    if (timerEl) {
      const ms = state.rule === 'blitz'
        ? Math.max(0, BLITZ_MS - state.elapsedMs)
        : state.elapsedMs;
      const totalSec = Math.floor(ms / 1000);
      const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const sec = String(totalSec % 60).padStart(2, '0');
      timerEl.textContent = `${min}:${sec}`;
    }

    const livesEl = $('hud-lives');
    if (livesEl) {
      livesEl.textContent = state.rule === 'blitz'
        ? `W${eng.wave}`
        : ('♥'.repeat(eng.lives) + '♡'.repeat(Math.max(0, 3 - eng.lives)));
    }

    const scoreEl = $('hud-score');
    if (scoreEl) scoreEl.textContent = eng.score.toLocaleString();

    const pct = Math.min(100, Math.round(eng.attackGauge));
    $('gauge-fill').style.width = `${pct}%`;
    $('gauge-pct').textContent = `${pct}%`;

    // Active powers & curses
    const pwWrap = $('power-badges');
    if (pwWrap) {
      pwWrap.innerHTML = '';
      const list = [
        ['wide', '↔', false],
        ['pierce', '🔥', false],
        ['laser', '⚡', false],
        ['shield', '🛡', false],
        ['narrow', 'NARROW', true],
      ];
      for (const [k, label, curse] of list) {
        if (eng.powers[k] > 0) {
          const sp = document.createElement('span');
          sp.className = 'pw-chip' + (curse ? ' curse' : '');
          sp.textContent = `${label} ${Math.ceil(eng.powers[k])}s`;
          pwWrap.appendChild(sp);
        }
      }
    }

    const incWrap = $('incoming-badges');
    if (incWrap) {
      incWrap.innerHTML = '';
      if (eng.incoming.length > 0) {
        const sp = document.createElement('span');
        sp.className = 'inc-chip';
        sp.textContent = `⚠ ×${eng.incoming.length}`;
        incWrap.appendChild(sp);
      }
    }

    // Trackpad thumb & Smash button state
    const thumb = $('paddle-thumb');
    if (thumb) {
      const pctX = (eng.paddleX / B.WIDTH) * 100;
      thumb.style.left = `${pctX}%`;
    }

    const smashBtn = $('btn-smash');
    if (smashBtn) {
      const docked = eng.balls.some((b) => b.docked);
      const tEl = smashBtn.querySelector('.smash-title');
      const sEl = smashBtn.querySelector('.smash-sub');
      if (docked) {
        smashBtn.classList.add('ready');
        smashBtn.classList.remove('cooling');
        tEl.textContent = 'LAUNCH';
        sEl.textContent = 'TAP / SPACE';
      } else if (eng.smashCd <= 0) {
        smashBtn.classList.add('ready');
        smashBtn.classList.remove('cooling');
        tEl.textContent = 'SMASH ⚡';
        sEl.textContent = 'READY';
      } else {
        smashBtn.classList.remove('ready');
        smashBtn.classList.add('cooling');
        tEl.textContent = 'SMASH';
        sEl.textContent = `${eng.smashCd.toFixed(1)}s`;
      }
    }
  }

  // ---- NET APP HOOKS ----
  const APP_HOOKS = {
    name: profile.name,
    color: profile.color,

    getPhase: () => state.phase,
    isStarted: () => state.started,

    prepareStartSnapshot() {
      state.seed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
      state.started = true;
      state.elapsedMs = 0;
      state.edits = [];
      state.players.clear();
      const startGrid = B.generateWaveGrid(state.seed, 1);
      const players = [];
      for (const p of NET_API.NET.roster.values()) {
        const entry = makeInitialPlayerEntry(p, startGrid);
        state.players.set(p.id, entry);
        players.push({
          id: entry.id,
          name: entry.name,
          color: entry.color,
          host: entry.host,
          grid: entry.grid,
          wv: entry.wv,
          sc: entry.sc,
          lv: entry.lv,
          cb: entry.cb,
          al: entry.al,
          px: entry.px,
          bx: entry.bx,
          by: entry.by,
        });
      }
      return {
        seed: state.seed,
        mode: state.rule,
        elapsedMs: 0,
        players,
        edits: [],
      };
    },

    snapshot() {
      syncLocalToPlayerMap();
      const players = [];
      for (const p of state.players.values()) {
        players.push({
          id: p.id,
          name: p.name,
          color: p.color,
          host: p.host,
          grid: p.grid,
          wv: p.wv,
          sc: p.sc,
          lv: p.lv,
          cb: p.cb,
          al: p.al,
          px: p.px,
          bx: p.bx,
          by: p.by,
        });
      }
      return {
        seed: state.seed,
        mode: state.rule,
        elapsedMs: state.elapsedMs,
        players,
        edits: state.edits.slice(-120),
      };
    },

    onGuestAdded(info, started) {
      if (!started) return;
      if (!state.players.has(info.id)) {
        const g = B.generateWaveGrid(state.seed, 1);
        state.players.set(info.id, makeInitialPlayerEntry(info, g));
        if (state.phase === 'playing') rebuildRivalsStrip();
      }
    },

    broadcastPlayerJoin(info) {
      const p = state.players.get(info.id);
      if (!p) return;
      NET_API.broadcast({
        t: 'edit',
        kind: 'wave',
        id: info.id,
        wave: p.wv,
        grid: p.grid,
      }, info.id);
    },

    onGuestRemoved(id) {
      state.players.delete(id);
      if (state.targetId === id) state.targetId = null;
      if (state.phase === 'playing' || state.phase === 'pause') {
        rebuildRivalsStrip();
        const hudRoom = $('hud-room');
        if (hudRoom) hudRoom.textContent = `ROOM ${NET_API.NET.room} · ${state.players.size}P`;
      }
    },

    onHostReady(code) {
      state.gameMode = 'p2p';
      state.started = false;
      state.hostLost = false;
      state.phase = 'lobby';
      $('lobby-code').textContent = code;
      updateRuleChips('lobby-rule-group', state.rule, true);
      showScreen('lobby');
      setStatus('部屋を作成しました。コードを共有してください');
    },

    onLobby(pendingSnap) {
      state.gameMode = 'p2p';
      state.started = false;
      state.hostLost = false;
      state.phase = 'lobby';
      if (pendingSnap && pendingSnap.mode) {
        state.rule = pendingSnap.mode === 'blitz' ? 'blitz' : 'survival';
      }
      $('lobby-code').textContent = NET_API.NET.room;
      updateRuleChips('lobby-rule-group', state.rule, false);
      showScreen('lobby');
      setStatus('ロビーに参加しました');
    },

    onRoster(roster) {
      if (state.phase === 'lobby') {
        renderLobbyRoster(roster);
      } else if (state.phase === 'playing' || state.phase === 'pause') {
        const ids = new Set(roster.map((r) => r.id));
        for (const pid of [...state.players.keys()]) {
          if (!ids.has(pid)) state.players.delete(pid);
        }
        const defaultGrid = B.generateWaveGrid(state.seed, 1);
        for (const r of roster) {
          const cur = state.players.get(r.id);
          if (cur) {
            cur.name = r.name;
            cur.color = r.color;
          } else {
            state.players.set(r.id, makeInitialPlayerEntry(r, defaultGrid));
          }
        }
        rebuildRivalsStrip();
        const hudRoom = $('hud-room');
        if (hudRoom) hudRoom.textContent = `ROOM ${NET_API.NET.room} · ${state.players.size}P`;
      }
    },

    start(snap, fromLateInit) {
      state.gameMode = 'p2p';
      state.started = true;
      state.hostLost = false;
      state.matchEnded = false;
      state.spectating = false;
      state.seed = (snap.seed || 123456) >>> 0;
      state.rule = snap.mode === 'blitz' ? 'blitz' : 'survival';
      state.elapsedMs = Number(snap.elapsedMs) || 0;
      const isLateJoin = !!fromLateInit || state.elapsedMs > 1200;
      state.countdownMs = isLateJoin ? 0 : 2400;
      state.lastCountNum = 4;
      state.players.clear();
      state.edits = Array.isArray(snap.edits) ? snap.edits.slice(-120) : [];

      const fallbackGrid = B.generateWaveGrid(state.seed, 1);
      if (Array.isArray(snap.players)) {
        for (const sp of snap.players) {
          const entry = makeInitialPlayerEntry(sp, B.isValidGrid(sp.grid) ? sp.grid : fallbackGrid);
          entry.wv = sp.wv || 1;
          entry.sc = sp.sc || 0;
          entry.lv = sp.lv != null ? sp.lv : 3;
          entry.cb = sp.cb || 0;
          entry.al = sp.al !== false;
          entry.px = sp.px != null ? sp.px : 0.5;
          entry.bx = sp.bx != null ? sp.bx : 0.5;
          entry.by = sp.by != null ? sp.by : 0.85;
          entry.drawPx = entry.px;
          entry.drawBx = entry.bx;
          entry.drawBy = entry.by;
          state.players.set(entry.id, entry);
        }
      }
      for (const r of NET_API.NET.roster.values()) {
        if (!state.players.has(r.id)) {
          state.players.set(r.id, makeInitialPlayerEntry(r, fallbackGrid));
        }
      }

      const myId = NET_API.NET.myId;
      const mySnap = state.players.get(myId);
      state.engine = new B.BreakoutEngine({
        id: myId,
        seed: state.seed,
        mode: state.rule,
        onEvent: handleLocalEngineEvent,
      });
      if (mySnap && B.isValidGrid(mySnap.grid)) {
        state.engine.wave = mySnap.wv || 1;
        state.engine.applyGridString(mySnap.grid);
        state.engine.score = mySnap.sc || 0;
        state.engine.lives = mySnap.lv != null ? mySnap.lv : 3;
      }

      state.targetId = null;
      pickTargetId();
      enterGameScreen();
      NET_API.markWorldReady();
      if (isLateJoin) {
        showToast('進行中の試合に合流しました！', 2000);
      }
    },

    applyLocalHostEdit(cleanEdit) {
      applyEditToPlayer(cleanEdit);
    },

    applyRemoteEdit(cleanEdit) {
      return applyEditToPlayer(cleanEdit);
    },

    onMessage(data, fromId) {
      if (!data || typeof data !== 'object') return;
      if (data.t === 'pos') {
        const pid = data.id || fromId;
        const p = state.players.get(pid);
        if (!p) return;
        p.px = data.px;
        p.bx = data.bx;
        p.by = data.by;
        p.sc = data.sc;
        p.lv = data.lv;
        p.wv = data.wv;
        p.cb = data.cb;
        p.al = data.al;
        p.inc = data.inc;
        p.pw = data.pw;
        if (p.fresh) {
          p.drawPx = p.px;
          p.drawBx = p.bx;
          p.drawBy = p.by;
          p.fresh = false;
        }
      } else if (data.t === 'edit') {
        applyEditToPlayer(data);
      } else if (data.t === 'app') {
        const pid = data.id || fromId;
        const sender = state.players.get(pid)?.name || 'RIVAL';
        if (data.kind === 'emote' && data.emote) {
          showToast(`${sender}: ${data.emote}`, 1600);
        } else if (data.kind === 'ko') {
          const p = state.players.get(pid);
          if (p) p.al = false;
          showToast(`💥 ${sender} が K.O.!`, 1800);
        }
      }
    },

    onHostLost() {
      state.hostLost = true;
      if (state.phase === 'lobby') {
        setStatus('ホストが退出しました', 'error');
        const waitMsg = $('guest-wait-msg');
        if (waitMsg) {
          waitMsg.textContent = 'ホストが退出したため部屋が閉じられました';
          waitMsg.classList.remove('hidden');
        }
        return;
      }
      if (state.phase === 'playing' || state.phase === 'pause') {
        pauseGame('ホストが退出したため対戦を終了します。', true);
        return;
      }
      if (state.phase === 'result') {
        $('btn-rematch').classList.add('hidden');
        $('result-summary').textContent = 'ホストが退出しました';
        return;
      }
      setStatus('ホストとの接続が切れました', 'error');
      NET_API.cleanupNet();
      NET_API.NET.mode = 'solo';
    },

    onStatus: setStatus,
  };

  // ---- MAIN LOOP ----
  function tick(ts) {
    if (!lastFrameTs) lastFrameTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    if (state.phase === 'title') {
      titleBg.render(dt);
    } else if (state.phase === 'playing') {
      const eng = state.engine;
      if (state.countdownMs > 0) {
        state.countdownMs = Math.max(0, state.countdownMs - dt * 1000);
        const num = Math.ceil(state.countdownMs / 800);
        const ov = $('countdown-overlay');
        if (state.countdownMs > 0) {
          ov.classList.remove('hidden');
          ov.textContent = String(Math.max(1, num));
          if (num !== state.lastCountNum) {
            state.lastCountNum = num;
            audio.countdown(false);
          }
        } else {
          ov.classList.add('hidden');
          audio.countdown(true);
        }
      } else if (eng) {
        state.elapsedMs += dt * 1000;

        // Keyboard paddle movement
        let moveDir = 0;
        if (INPUT.keys.has('ArrowLeft') || INPUT.keys.has('KeyA')) moveDir -= 1;
        if (INPUT.keys.has('ArrowRight') || INPUT.keys.has('KeyD')) moveDir += 1;
        if (moveDir !== 0 && eng.alive) {
          eng.movePaddleBy(moveDir * 410 * dt);
        }

        eng.step(dt);

        if (state.gameMode === 'cpu' && state.cpuEngine && state.cpuAI) {
          state.cpuAI.update(state.cpuEngine, dt);
          state.cpuEngine.step(dt);
        }

        // Flush P2P dirty cell edits (~15Hz) & 8Hz pos sync
        if (state.gameMode === 'p2p') {
          editAcc += dt;
          if (editAcc >= 0.066 && eng.dirtyCells.length > 0) {
            editAcc = 0;
            const batch = eng.dirtyCells.splice(0, 64);
            NET_API.sendEdit({ kind: 'cells', wave: eng.wave, changes: batch });
            syncLocalToPlayerMap();
          }

          posAcc += dt;
          if (posAcc >= 1 / NET_API.NET_CFG.sendHz) {
            posAcc = 0;
            syncLocalToPlayerMap();
            const b = eng.balls[0];
            NET_API.sendPos({
              px: eng.paddleX / B.WIDTH,
              bx: b ? b.x / B.WIDTH : 0.5,
              by: b ? b.y / B.HEIGHT : 0.85,
              sc: eng.score,
              lv: eng.lives,
              wv: eng.wave,
              cb: eng.combo,
              al: eng.alive,
              inc: eng.incoming.length,
              pw: eng.powerMask(),
            });
          }
        }

        checkMatchEnd();
      }

      renderer.stepFx(dt);
      renderer.render(eng, profile.color, ts);
      updateRivalsStrip(dt);

      hudAcc += dt;
      if (hudAcc >= 0.05) {
        hudAcc = 0;
        updateHud();
      }
    }

    requestAnimationFrame(tick);
  }

  // ---- WIRE EVENTS ----
  function wireTouchAndKeys() {
    const pad = $('paddle-pad');
    const canvas = $('game-canvas');

    const mapPadClientX = (clientX) => {
      if (!pad || !state.engine) return;
      const rect = pad.getBoundingClientRect();
      const padMargin = Math.min(28, rect.width * 0.08);
      const usable = Math.max(40, rect.width - padMargin * 2);
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left - padMargin) / usable));
      state.engine.setPaddleX(ratio * B.WIDTH);
    };

    if (pad) {
      pad.addEventListener('pointerdown', (e) => {
        audio.unlock();
        if (state.phase !== 'playing' || !state.engine || !state.engine.alive) return;
        e.preventDefault();
        INPUT.padPointerId = e.pointerId;
        INPUT.padDownTs = performance.now();
        INPUT.padDownX = e.clientX;
        INPUT.padMoved = false;
        try { pad.setPointerCapture(e.pointerId); } catch (err) {}
        mapPadClientX(e.clientX);
      });

      pad.addEventListener('pointermove', (e) => {
        if (e.pointerId !== INPUT.padPointerId || !state.engine || !state.engine.alive) return;
        if (Math.abs(e.clientX - INPUT.padDownX) > 7) INPUT.padMoved = true;
        mapPadClientX(e.clientX);
      });

      const endPad = (e) => {
        if (e.pointerId !== INPUT.padPointerId) return;
        INPUT.padPointerId = null;
        if (
          !INPUT.padMoved &&
          performance.now() - INPUT.padDownTs < 240 &&
          state.countdownMs <= 0 &&
          state.engine &&
          state.engine.balls.some((b) => b.docked)
        ) {
          state.engine.launchBalls();
        }
      };
      pad.addEventListener('pointerup', endPad);
      pad.addEventListener('pointercancel', endPad);
    }

    if (canvas) {
      canvas.addEventListener('pointerdown', (e) => {
        audio.unlock();
        if (state.phase !== 'playing' || !state.engine || !state.engine.alive) return;
        e.preventDefault();
        INPUT.canvasPointerId = e.pointerId;
        INPUT.canvasLastX = e.clientX;
        INPUT.canvasDownTs = performance.now();
        INPUT.canvasMoved = false;
        try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      });

      canvas.addEventListener('pointermove', (e) => {
        if (e.pointerId !== INPUT.canvasPointerId || !state.engine || !state.engine.alive) return;
        const dx = e.clientX - INPUT.canvasLastX;
        if (Math.abs(dx) > 2) INPUT.canvasMoved = true;
        INPUT.canvasLastX = e.clientX;
        const cssW = Math.max(120, canvas.getBoundingClientRect().width);
        state.engine.movePaddleBy(dx * (B.WIDTH / cssW) * 1.15);
      });

      const endCanvas = (e) => {
        if (e.pointerId !== INPUT.canvasPointerId) return;
        INPUT.canvasPointerId = null;
        if (
          !INPUT.canvasMoved &&
          performance.now() - INPUT.canvasDownTs < 240 &&
          state.countdownMs <= 0 &&
          state.engine
        ) {
          if (state.engine.balls.some((b) => b.docked)) {
            state.engine.launchBalls();
          }
        }
      };
      canvas.addEventListener('pointerup', endCanvas);
      canvas.addEventListener('pointercancel', endCanvas);
    }

    $('btn-smash')?.addEventListener('click', () => {
      audio.unlock();
      if (state.phase !== 'playing' || state.countdownMs > 0 || !state.engine) return;
      state.engine.triggerSmash();
    });

    global.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (['ArrowLeft', 'ArrowRight', 'Space', 'ArrowUp'].includes(e.code)) {
        if (state.phase === 'playing') e.preventDefault();
      }
      INPUT.keys.add(e.code);
      if (state.phase === 'playing' && state.countdownMs <= 0 && state.engine) {
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
          audio.unlock();
          state.engine.triggerSmash();
        } else if (e.code === 'Escape' || e.code === 'KeyP') {
          pauseGame('対戦を一時停止しています。', false);
        }
      } else if (state.phase === 'pause' && (e.code === 'Escape' || e.code === 'KeyP')) {
        resumeGame();
      }
    });

    global.addEventListener('keyup', (e) => {
      INPUT.keys.delete(e.code);
    });
  }

  function wireUI() {
    buildColorSwatches();
    updateMuteButton();

    const nameInput = $('player-name');
    if (nameInput) {
      nameInput.value = profile.name;
      nameInput.addEventListener('input', () => {
        profile.name = NET_API.sanitizeName(nameInput.value, 'PLAYER');
        saveProfile(profile.name, profile.color);
        NET_API.updateProfile(profile.name, profile.color);
      });
    }

    // Rule & Difficulty chips on Title
    $('rule-group')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn || !btn.dataset.rule) return;
      state.rule = btn.dataset.rule === 'blitz' ? 'blitz' : 'survival';
      updateRuleChips('rule-group', state.rule, true);
    });

    $('diff-group')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn || !btn.dataset.diff) return;
      state.cpuDiff = btn.dataset.diff;
      for (const c of $('diff-group').querySelectorAll('.chip')) {
        c.classList.toggle('active', c.dataset.diff === state.cpuDiff);
      }
    });

    $('lobby-rule-group')?.addEventListener('click', (e) => {
      if (NET_API.NET.mode !== 'host') return;
      const btn = e.target.closest('.chip');
      if (!btn || !btn.dataset.rule) return;
      state.rule = btn.dataset.rule === 'blitz' ? 'blitz' : 'survival';
      updateRuleChips('lobby-rule-group', state.rule, true);
      NET_API.sendEdit({ kind: 'rule', mode: state.rule });
    });

    $('btn-cpu')?.addEventListener('click', () => {
      audio.unlock();
      startLocalOrCpuMatch('cpu');
    });

    $('btn-solo')?.addEventListener('click', () => {
      audio.unlock();
      startLocalOrCpuMatch('solo');
    });

    $('btn-host')?.addEventListener('click', () => {
      audio.unlock();
      NET_API.hostRoom();
    });

    const joinInput = $('join-code');
    if (joinInput) {
      joinInput.addEventListener('input', () => {
        joinInput.value = joinInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      });
      joinInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') $('btn-join-go')?.click();
      });
    }

    $('btn-join-go')?.addEventListener('click', () => {
      audio.unlock();
      const raw = $('join-code')?.value || '';
      const code = NET_API.validCode(raw);
      if (!code) {
        setStatus('4文字の有効なルームコードを入力してください', 'error');
        return;
      }
      NET_API.joinRoom(code);
    });

    $('btn-copy-code')?.addEventListener('click', async () => {
      const url = global.location.protocol === 'file:' ? '' : QR_API.makeInviteUrl(NET_API.NET.room);
      const ok = await QR_API.copyText(url || NET_API.NET.room);
      setStatus(ok ? (url ? '招待リンクをコピーしました' : 'コードをコピーしました') : 'コピーできませんでした');
    });

    $('btn-pause-copy')?.addEventListener('click', async () => {
      const url = global.location.protocol === 'file:' ? '' : QR_API.makeInviteUrl(NET_API.NET.room);
      const ok = await QR_API.copyText(url || NET_API.NET.room);
      showToast(ok ? '招待リンクをコピーしました' : 'コピーできませんでした', 1400);
    });

    $('btn-share-invite')?.addEventListener('click', async () => {
      const code = NET_API.NET.room;
      const url = global.location.protocol === 'file:' ? '' : QR_API.makeInviteUrl(code);
      if (navigator.share && url) {
        try {
          await navigator.share({
            title: 'BRICK DUEL — P2P対戦',
            text: `部屋 ${code} でブロック崩し対戦しよう！`,
            url,
          });
          return;
        } catch (e) { /* cancelled or unsupported -> fallback copy */ }
      }
      const ok = await QR_API.copyText(url || code);
      setStatus(ok ? '招待リンクをコピーしました' : '共有できませんでした');
    });

    $('btn-start')?.addEventListener('click', () => {
      audio.unlock();
      NET_API.hostStart();
    });

    $('btn-leave-lobby')?.addEventListener('click', returnToTitle);
    $('btn-quit-match')?.addEventListener('click', returnToTitle);
    $('btn-back-title')?.addEventListener('click', returnToTitle);

    $('btn-pause')?.addEventListener('click', () => {
      pauseGame('対戦を一時停止しています。', false);
    });
    $('btn-resume')?.addEventListener('click', resumeGame);

    $('btn-rematch')?.addEventListener('click', () => {
      if (state.gameMode === 'p2p') {
        if (state.hostLost) {
          returnToTitle();
          return;
        }
        state.started = false;
        state.matchEnded = false;
        state.phase = 'lobby';
        $('result-modal').classList.add('hidden');
        showScreen('lobby');
        renderLobbyRoster(NET_API.rosterArray());
        updateRuleChips('lobby-rule-group', state.rule, NET_API.NET.mode === 'host');
      } else {
        startLocalOrCpuMatch(state.gameMode);
      }
    });

    $('btn-mute')?.addEventListener('click', () => {
      audio.setMuted(!audio.muted);
      updateMuteButton();
    });

    $('emote-bar')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.emote-btn');
      if (!btn || !btn.dataset.emote || state.gameMode !== 'p2p') return;
      const emote = btn.dataset.emote;
      NET_API.sendApp({ kind: 'emote', emote });
      showToast(`${profile.name}: ${emote}`, 1200);
    });

    global.addEventListener('resize', () => {
      if (state.phase === 'playing' || state.phase === 'pause') renderer.resize();
      else if (state.phase === 'title') titleBg.resize();
    });

    // PeerJS CDN failure notification
    const disableP2pOnFail = () => {
      setStatus('P2P通信ライブラリの読込に失敗しました。VS CPU / SOLOで遊べます。', 'error');
      const h = $('btn-host');
      const j = $('btn-join-go');
      const q = $('qr-scan-btn');
      if (h) h.disabled = true;
      if (j) j.disabled = true;
      if (q) q.disabled = true;
    };
    if (global.__peerFail) disableP2pOnFail();
    global.addEventListener('peerfail', disableP2pOnFail);
  }

  // ---- INIT & DEBUG HOOK ----
  NET_API.init(APP_HOOKS);
  QR_API.init({
    getRoomCode: () => NET_API.NET.room,
    joinRoom: (code) => NET_API.joinRoom(code),
    setJoinStatus: setStatus,
    whenSignalingReady: () => NET_API.whenSignalingReady(),
  });

  wireUI();
  wireTouchAndKeys();
  showScreen('title');
  titleBg.resize();
  QR_API.consumeJoinLink();

  global.__dbg = {
    state,
    net: NET_API.NET,
    qr: QR_API,
    api: {
      getPhase: () => state.phase,
      getSeed: () => state.seed,
      getMode: () => state.gameMode,
      getRoom: () => NET_API.NET.room,
      getRosterSize: () => NET_API.NET.roster.size,
      getPlayersCount: () => state.players.size,
      getLocalGrid: () => (state.engine ? state.engine.exportGridString() : ''),
      getPlayerGrid: (id) => (state.players.get(id)?.grid || ''),
      getPlayerPaddle: (id) => (state.players.get(id)?.px ?? null),
      editBrick: (idx, cell) => {
        if (!state.engine || idx < 0 || idx >= B.GRID_LEN || !B.isValidCell(cell)) return false;
        state.engine.grid[idx] = cell;
        state.engine.hpGrid[idx] = B.cellHp(cell);
        state.engine.dirtyCells.push([idx, cell]);
        NET_API.sendEdit({ kind: 'cells', wave: state.engine.wave, changes: [[idx, cell]] });
        syncLocalToPlayerMap();
        return true;
      },
      sendAttack: (targetId, atkType) => {
        NET_API.sendEdit({ kind: 'attack', targetId, atkType: atkType || 'garbage', amount: 1 });
      },
      getIncomingCount: () => (state.engine ? state.engine.incoming.length : 0),
      getInviteUrl: () => QR_API.makeInviteUrl(NET_API.NET.room),
      forcePlayCpu: () => startLocalOrCpuMatch('cpu'),
      triggerSmash: () => state.engine ? state.engine.triggerSmash() : false,
    },
  };

  requestAnimationFrame(tick);
})(window);
