// BOMBER DUEL — Main Application Controller
// Wires BomberWorld engine, Smart CPU AI, HiDPI Sprite Renderer, Web Audio SFX,
// Virtual Joystick + Bomb Touch Deck, Keyboard, PeerJS P2P Multiplayer, and QR Invite/Scan.
(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const PROFILE_KEY = 'bomberduel_profile_v1';
  const EMOTES = ['💣', '🔥', '😱', '👏', '⚡', '👑'];
  const BOT_NAMES = ['BOT CYAN', 'BOT CRIMSON', 'BOT GOLD', 'BOT VIOLET', 'BOT EMERALD', 'BOT PINK'];

  const state = {
    phase: 'title',     // 'title' | 'lobby' | 'playing' | 'pause' | 'result'
    gameMode: 'cpu',    // 'cpu' | 'p2p'
    cpuDiff: 'normal',
    cpuTotal: 4,        // 2 or 4 in offline VS CPU
    botFill: 0,         // 0 or 4 in P2P lobby
    seed: 123456,
    round: 0,
    countdownMs: 0,
    spectating: false,
    hostLost: false,
    matchEnded: false,
    winnerId: null,
    myPlayerId: 'local',

    world: null,
    bots: [],           // BomberAI instances (active on Host or offline CPU)
    editsLog: [],       // Capped recent edits
  };

  function loadProfile() {
    let name = 'BOMBER';
    let color = Math.floor(Math.random() * 6);
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.name) name = global.NET_API.sanitizeName(p.name, 'BOMBER');
        if (Number.isInteger(p.color)) color = global.NET_API.clampColor(p.color);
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
  const renderer = new global.RENDERER.ArenaRenderer($('arena-canvas'), $('arena-wrap'));

  let toastTimer = 0;
  let lastFrameTs = 0;
  let posAcc = 0;
  let lastCountdownSec = -1;
  let lastKickSentTs = 0;

  // ---- INPUT (Virtual Joystick + Keyboard) ----
  const INPUT = {
    stickPointerId: null,
    stickX: 0,
    stickY: 0,
    keys: new Set(),
  };

  function resetAllInput() {
    INPUT.stickPointerId = null;
    INPUT.stickX = 0;
    INPUT.stickY = 0;
    INPUT.keys.clear();
    const knob = $('stick-knob');
    if (knob) knob.style.transform = 'translate(0px, 0px)';
    const bombBtn = $('btn-bomb');
    if (bombBtn) bombBtn.classList.remove('active');
  }

  function getMoveVector() {
    let dx = INPUT.stickX;
    let dy = INPUT.stickY;
    if (INPUT.keys.has('ArrowLeft') || INPUT.keys.has('KeyA')) dx -= 1;
    if (INPUT.keys.has('ArrowRight') || INPUT.keys.has('KeyD')) dx += 1;
    if (INPUT.keys.has('ArrowUp') || INPUT.keys.has('KeyW')) dy -= 1;
    if (INPUT.keys.has('ArrowDown') || INPUT.keys.has('KeyS')) dy += 1;
    return [dx, dy];
  }

  function canControl() {
    if (state.phase !== 'playing' || state.countdownMs > 0 || state.spectating || state.matchEnded || !state.world) {
      return false;
    }
    const me = state.world.players.get(state.myPlayerId);
    return !!(me && me.alive);
  }

  function requestPlaceBomb() {
    audio.unlock();
    if (!canControl()) return;
    const me = state.world.players.get(state.myPlayerId);
    if (!me) return;
    const tx = Math.floor(me.x);
    const ty = Math.floor(me.y);

    if (state.gameMode === 'cpu' || global.NET.mode === 'host') {
      const b = state.world.spawnBomb(me.id, tx, ty);
      if (b && state.gameMode === 'p2p') {
        global.NET_API.hostBroadcastEdit({
          kind: 'bomb_spawn',
          id: b.id,
          owner: b.owner,
          tx,
          ty,
          range: b.range,
        });
      }
    } else if (state.gameMode === 'p2p' && global.NET.mode === 'guest') {
      if (state.world.countActiveBombs(me.id) < me.bombsMax && !state.world.getBombAt(tx, ty)) {
        global.NET_API.sendEdit({ kind: 'bomb_req', tx, ty });
      }
    }
  }

  function requestKickBomb(pl, bomb, dx, dy) {
    const now = performance.now();
    if (now - lastKickSentTs < 140) return;
    lastKickSentTs = now;
    if (state.gameMode === 'cpu' || global.NET.mode === 'host') {
      if (state.world.kickBomb(bomb.id, dx, dy) && state.gameMode === 'p2p') {
        global.NET_API.hostBroadcastEdit({ kind: 'bomb_kick', bombId: bomb.id, dx, dy });
      }
    } else if (state.gameMode === 'p2p' && global.NET.mode === 'guest') {
      global.NET_API.sendEdit({ kind: 'kick_req', bombId: bomb.id, dx, dy });
    }
  }

  // ---- STATUS & UI ----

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
    if (state.phase === 'playing' && text) {
      showGameToast(text);
    }
  }

  function showGameToast(text) {
    const el = $('game-toast');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2500);
  }

  function updateMuteIcons() {
    const svg = audio.muted
      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    if ($('title-mute-btn')) $('title-mute-btn').innerHTML = svg;
    if ($('btn-mute')) $('btn-mute').innerHTML = svg;
  }

  function syncProfileUI() {
    const src = `assets/bomber_${profile.color % 6}.webp`;
    if ($('title-avatar-img')) $('title-avatar-img').src = src;
    if ($('lobby-avatar-img')) $('lobby-avatar-img').src = src;
    if ($('player-name') && document.activeElement !== $('player-name')) {
      $('player-name').value = profile.name;
    }
    if ($('lobby-name-input') && document.activeElement !== $('lobby-name-input')) {
      $('lobby-name-input').value = profile.name;
    }
  }

  function showScreen(name) {
    $('screen-title').classList.toggle('hidden', name !== 'title');
    $('screen-lobby').classList.toggle('hidden', name !== 'lobby');
    $('screen-game').classList.toggle('hidden', name !== 'game');
    if (name === 'game') {
      requestAnimationFrame(() => renderer.resize());
    }
  }

  function updateBotPillsUI() {
    const isHost = global.NET.mode === 'host';
    document.querySelectorAll('#lobby-bot-pills .pill').forEach((btn) => {
      const val = Number(btn.dataset.bots);
      btn.classList.toggle('active', val === state.botFill);
      btn.disabled = !isHost;
    });
  }

  function renderRosterUI(roster) {
    const listEl = $('lobby-roster');
    if (listEl) {
      listEl.textContent = '';
      for (const p of roster) {
        const li = document.createElement('li');
        li.className = 'roster-item';

        const img = document.createElement('img');
        img.className = 'roster-avatar';
        img.src = `assets/bomber_${(p.color || 0) % 6}.webp`;
        img.alt = '';

        const nm = document.createElement('span');
        nm.className = 'roster-name';
        nm.textContent = p.name; // Never innerHTML!

        li.appendChild(img);
        li.appendChild(nm);

        if (p.host) {
          const tag = document.createElement('span');
          tag.className = 'roster-tag';
          tag.textContent = 'HOST';
          li.appendChild(tag);
        }
        if (p.id === global.NET.myId) {
          const you = document.createElement('span');
          you.className = 'roster-tag you';
          you.textContent = 'YOU';
          li.appendChild(you);
        }
        listEl.appendChild(li);
      }
    }

    if ($('lobby-count')) {
      $('lobby-count').textContent = `${roster.length} / ${1 + global.NET_CFG.maxGuests} 人`;
    }
    if (state.gameMode === 'p2p' && $('hud-room-info')) {
      $('hud-room-info').textContent = `${global.NET.room} · ${roster.length}人`;
    }

    // Also update live world player names & colors on profile change!
    if (state.world) {
      for (const p of roster) {
        const wp = state.world.players.get(p.id);
        if (wp) {
          wp.name = p.name;
          wp.color = p.color;
        }
      }
      renderFighterStrip();
    }
  }

  function renderFighterStrip() {
    const strip = $('fighter-strip');
    if (!strip || !state.world) return;
    strip.textContent = '';

    let alive = 0;
    let total = 0;
    for (const pl of state.world.players.values()) {
      total++;
      if (pl.alive) alive++;

      const chip = document.createElement('div');
      chip.className = 'fighter-chip';
      if (pl.id === state.myPlayerId) chip.classList.add('me');
      if (!pl.alive) chip.classList.add('dead');

      const img = document.createElement('img');
      img.src = `assets/bomber_${(pl.color || 0) % 6}.webp`;
      img.alt = '';

      const meta = document.createElement('div');
      meta.className = 'fighter-meta';
      const nm = document.createElement('span');
      nm.className = 'fighter-name';
      nm.textContent = pl.name;
      const sub = document.createElement('span');
      sub.className = 'fighter-sub';
      sub.textContent = pl.alive ? `★${pl.kills || 0}` : 'K.O.';
      meta.appendChild(nm);
      meta.appendChild(sub);

      chip.appendChild(img);
      chip.appendChild(meta);
      strip.appendChild(chip);
    }

    if ($('hud-alive')) $('hud-alive').textContent = `${alive}/${total}`;
  }

  function updatePowerStatsUI() {
    if (!state.world) return;
    const me = state.world.players.get(state.myPlayerId);
    if (!me) return;
    $('st-bomb').textContent = String(me.bombsMax);
    $('st-fire').textContent = String(me.fire);
    $('st-speed').textContent = String(me.speed);
    $('st-kick').textContent = me.kick ? 'ON' : '-';
    $('st-kick-chip').classList.toggle('off', !me.kick);
    const active = state.world.countActiveBombs(me.id);
    $('bomb-stock').textContent = String(Math.max(0, me.bombsMax - active));
  }

  // ---- WORLD EVENTS ----

  function handleWorldEvent(ev) {
    switch (ev.type) {
      case 'bomb_spawn':
        audio.plant();
        updatePowerStatsUI();
        break;
      case 'bomb_kick':
        audio.kick();
        break;
      case 'explode':
        audio.explode((ev.cells && ev.cells.length) > 7);
        renderer.addExplosionFX(ev.cx, ev.cy, ev.cells, ev.brokenCrates);
        updatePowerStatsUI();
        if (state.gameMode === 'p2p' && global.NET.mode === 'host') {
          global.NET_API.hostBroadcastEdit({
            kind: 'explode',
            bombId: ev.bombId,
            owner: ev.owner,
            cx: ev.cx,
            cy: ev.cy,
            cells: ev.cells,
            brokenCrates: ev.brokenCrates,
            spawnedItems: ev.spawnedItems,
            hits: ev.hits,
          });
          setTimeout(checkMatchEnd, 60);
        } else if (state.gameMode === 'cpu') {
          setTimeout(checkMatchEnd, 60);
        }
        break;
      case 'pickup': {
        audio.pickup();
        const labels = { bomb: '+BOMB', fire: '+FIRE', speed: '+SPEED', kick: 'KICK!' };
        const cols = { bomb: '#22e6ff', fire: '#ff8c2e', speed: '#38ef7d', kick: '#ffd633' };
        renderer.addPopup(ev.tx, ev.ty, labels[ev.itemType] || 'UP!', cols[ev.itemType] || '#22e6ff');
        updatePowerStatsUI();
        if (state.gameMode === 'p2p' && global.NET.mode === 'host') {
          global.NET_API.hostBroadcastEdit({
            kind: 'pickup',
            playerId: ev.playerId,
            tx: ev.tx,
            ty: ev.ty,
            itemType: ev.itemType,
          });
        }
        break;
      }
      case 'ko': {
        audio.ko();
        const v = state.world && state.world.players.get(ev.victimId);
        if (v) renderer.addPopup(Math.floor(v.x), Math.floor(v.y), 'K.O.!', '#ff4769');
        renderFighterStrip();
        break;
      }
      case 'flame_ko': {
        if (state.gameMode === 'p2p' && global.NET.mode === 'host') {
          global.NET_API.hostBroadcastEdit({
            kind: 'ko',
            victimId: ev.victimId,
            killerId: ev.killerId || '',
          });
          setTimeout(checkMatchEnd, 60);
        } else if (state.gameMode === 'cpu') {
          setTimeout(checkMatchEnd, 60);
        }
        break;
      }
      case 'sudden_death':
        showGameToast('⚠ SUDDEN DEATH — ブロック落下開始！');
        break;
      case 'crusher':
        audio.crusher();
        renderer.addCrusherFX(ev.tx, ev.ty);
        if (state.gameMode === 'p2p' && global.NET.mode === 'host') {
          global.NET_API.hostBroadcastEdit({ kind: 'crusher', tx: ev.tx, ty: ev.ty });
          if (ev.crushed && ev.crushed.length) setTimeout(checkMatchEnd, 60);
        } else if (state.gameMode === 'cpu' && ev.crushed && ev.crushed.length) {
          setTimeout(checkMatchEnd, 60);
        }
        break;
      default:
        break;
    }
  }

  // ---- MATCH LIFECYCLE ----

  function startOfflineMatch(totalPlayers) {
    global.NET_API.cleanupNet();
    global.NET.mode = 'solo';
    state.gameMode = 'cpu';
    state.cpuTotal = totalPlayers;
    state.hostLost = false;
    state.spectating = false;
    state.matchEnded = false;
    state.winnerId = null;
    state.myPlayerId = 'local';
    state.seed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
    state.round++;
    state.countdownMs = 2100;
    lastCountdownSec = -1;

    state.world = new global.BOMBER.BomberWorld(state.seed, {
      authoritative: true,
      onEvent: handleWorldEvent,
    });
    state.world.addPlayer({
      id: 'local',
      name: profile.name,
      color: profile.color,
      host: true,
      isBot: false,
    }, 0);

    state.bots = [];
    const usedColors = new Set([profile.color]);
    for (let i = 1; i < totalPlayers; i++) {
      let col = i % 6;
      while (usedColors.has(col)) col = (col + 1) % 6;
      usedColors.add(col);
      const bid = `bot_${i}`;
      state.world.addPlayer({
        id: bid,
        name: BOT_NAMES[col],
        color: col,
        host: false,
        isBot: true,
      }, i);
      state.bots.push(new global.BOMBER.BomberAI(state.world, bid, state.cpuDiff));
    }

    $('hud-mode-badge').textContent = totalPlayers === 2 ? '1v1 CPU' : '4P CPU';
    $('hud-room-info').textContent = state.cpuDiff.toUpperCase();
    $('btn-emote-toggle').classList.add('hidden');
    $('emote-bar').classList.add('hidden');
    $('spectator-banner').classList.add('hidden');
    $('modal-pause').classList.add('hidden');
    $('modal-result').classList.add('hidden');

    state.phase = 'playing';
    resetAllInput();
    showScreen('game');
    renderFighterStrip();
    updatePowerStatsUI();
    renderer.resize();
  }

  function startP2PMatchFromSnapshot(snapshot, opts = {}) {
    const lateJoin = !!opts.lateJoin;
    const isHost = global.NET.mode === 'host';
    state.gameMode = 'p2p';
    state.hostLost = false;
    state.spectating = lateJoin;
    state.matchEnded = !!snapshot.matchEnded;
    state.winnerId = snapshot.winnerId || null;
    state.seed = (Number(snapshot.seed) >>> 0) || 123456;
    state.round = Number(snapshot.round) || 1;
    state.botFill = Number(snapshot.botFill) === 4 ? 4 : 0;
    state.myPlayerId = global.NET.myId;
    state.countdownMs = lateJoin ? 0 : 2100;
    lastCountdownSec = -1;

    state.world = new global.BOMBER.BomberWorld(state.seed, {
      authoritative: isHost,
      onEvent: handleWorldEvent,
    });
    state.world.hydrateFromSnapshot(snapshot);

    // Sync roster names/colors cleanly
    for (const [id, r] of global.NET.roster) {
      const p = state.world.players.get(id);
      if (p) {
        p.name = r.name;
        p.color = r.color;
      }
    }

    // Host drives any CPU bots in the arena
    state.bots = [];
    if (isHost) {
      for (const p of state.world.players.values()) {
        if (p.isBot) {
          state.bots.push(new global.BOMBER.BomberAI(state.world, p.id, 'normal'));
        }
      }
    }

    $('hud-mode-badge').textContent = 'P2P';
    $('hud-room-info').textContent = `${global.NET.room} · ${global.NET.roster.size}人`;
    $('btn-emote-toggle').classList.remove('hidden');
    $('emote-bar').classList.add('hidden');
    $('spectator-banner').classList.toggle('hidden', !lateJoin);
    $('modal-pause').classList.add('hidden');
    $('modal-result').classList.add('hidden');
    global.QR_API.closeQrModal();

    state.phase = 'playing';
    global.NET.worldReady = true;
    resetAllInput();
    showScreen('game');
    renderFighterStrip();
    updatePowerStatsUI();
    renderer.resize();
    global.NET_API.flushPendingMessages();

    if (state.matchEnded) {
      showMatchResult(state.winnerId);
    }
  }

  function checkMatchEnd() {
    if (state.matchEnded || !state.world || state.phase !== 'playing') return;
    if (state.gameMode === 'p2p' && global.NET.mode !== 'host') return;

    const all = [...state.world.players.values()];
    const living = all.filter((p) => p.alive);
    if (all.length === 1) {
      if (living.length === 0) {
        if (state.gameMode === 'p2p') global.NET_API.hostBroadcastEdit({ kind: 'match_end', winnerId: '' });
        showMatchResult('');
      }
      return;
    }

    if (living.length <= 1) {
      const winnerId = living.length === 1 ? living[0].id : '';
      if (state.gameMode === 'p2p') {
        global.NET_API.hostBroadcastEdit({ kind: 'match_end', winnerId });
      }
      showMatchResult(winnerId);
    }
  }

  function showMatchResult(winnerId) {
    if (state.matchEnded && state.phase === 'result') return;
    state.matchEnded = true;
    state.winnerId = winnerId;
    state.phase = 'result';
    resetAllInput();

    const winner = winnerId && state.world ? state.world.players.get(winnerId) : null;
    const isMeWin = winnerId && winnerId === state.myPlayerId;
    if (isMeWin) audio.win();
    else audio.ko();

    $('result-winner-img').src = `assets/bomber_${winner ? (winner.color % 6) : 0}.webp`;
    $('result-title').textContent = isMeWin ? 'VICTORY!' : winner ? 'BATTLE OVER' : 'DRAW!';
    $('result-sub').textContent = winner ? `勝者: ${winner.name}` : '全員相打ち！';

    const listEl = $('result-standings');
    listEl.textContent = '';
    if (state.world) {
      const sorted = [...state.world.players.values()].sort((a, b) => {
        if (a.id === winnerId) return -1;
        if (b.id === winnerId) return 1;
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        return (b.kills || 0) - (a.kills || 0);
      });
      sorted.forEach((p, idx) => {
        const li = document.createElement('li');
        li.className = 'standing-row';
        const rk = document.createElement('span');
        rk.className = 'standing-rank';
        rk.textContent = `#${idx + 1}`;
        const av = document.createElement('img');
        av.className = 'roster-avatar';
        av.src = `assets/bomber_${(p.color || 0) % 6}.webp`;
        av.alt = '';
        const nm = document.createElement('span');
        nm.className = 'roster-name';
        nm.textContent = p.name;
        const sc = document.createElement('span');
        sc.textContent = `★${p.kills || 0} ${p.alive ? 'WIN' : 'K.O.'}`;
        li.appendChild(rk);
        li.appendChild(av);
        li.appendChild(nm);
        li.appendChild(sc);
        listEl.appendChild(li);
      });
    }

    const canRematch = state.gameMode === 'cpu' || global.NET.mode === 'host';
    $('btn-rematch').classList.toggle('hidden', !canRematch);
    $('result-wait-note').classList.toggle('hidden', canRematch);
    $('modal-result').classList.remove('hidden');
  }

  function openPauseModal(reason, lockedHostLost = false) {
    if (state.phase !== 'playing' && state.phase !== 'pause') return;
    resetAllInput();
    state.phase = 'pause';
    state.hostLost = !!lockedHostLost;

    $('pause-kicker').textContent = lockedHostLost ? 'DISCONNECTED' : 'PAUSED';
    $('pause-title').textContent = lockedHostLost ? 'ホストが退出しました' : '一時停止';
    $('pause-desc').textContent = reason || (
      state.gameMode === 'p2p'
        ? 'オンライン対戦中はアリーナが進行します。'
        : '準備ができたら再開してください。'
    );

    const resumeBtn = $('btn-resume');
    resumeBtn.disabled = !!lockedHostLost;
    resumeBtn.classList.toggle('hidden', !!lockedHostLost);

    const qrBtn = $('btn-pause-qr');
    qrBtn.classList.toggle('hidden', !(state.gameMode === 'p2p' && global.NET.mode === 'host' && !lockedHostLost));

    $('modal-pause').classList.remove('hidden');
  }

  function resumeFromPause() {
    if (state.hostLost || state.phase !== 'pause') return;
    $('modal-pause').classList.add('hidden');
    state.phase = 'playing';
  }

  function exitToTitle() {
    global.QR_API.closeQrModal();
    global.QR_API.stopScanner();
    global.NET_API.cleanupNet();
    global.NET.mode = 'solo';
    resetAllInput();
    state.phase = 'title';
    state.hostLost = false;
    state.spectating = false;
    state.matchEnded = false;
    state.world = null;
    state.bots = [];
    $('modal-pause').classList.add('hidden');
    $('modal-result').classList.add('hidden');
    $('emote-bar').classList.add('hidden');
    showScreen('title');
  }

  // ---- P2P APP CONTRACT (peerjs-room-multiplayer) ----

  const APP = {
    name: profile.name,
    color: profile.color,

    getPhase() {
      return state.phase;
    },

    isStarted() {
      return state.phase === 'playing' || state.phase === 'pause' || state.phase === 'result';
    },

    snapshot() {
      if (state.world) {
        return {
          ...state.world.serializeState(),
          round: state.round,
          botFill: state.botFill,
          matchEnded: state.matchEnded,
          winnerId: state.winnerId,
        };
      }
      return {
        seed: state.seed,
        round: state.round,
        botFill: state.botFill,
        matchEnded: false,
        winnerId: null,
      };
    },

    prepareMatchSnapshot() {
      state.seed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
      state.round += 1;
      state.matchEnded = false;
      state.winnerId = null;

      const tmp = new global.BOMBER.BomberWorld(state.seed, { authoritative: true });
      const roster = global.NET_API.rosterArray();
      const usedColors = new Set();
      roster.forEach((r, idx) => {
        usedColors.add(r.color);
        tmp.addPlayer({
          id: r.id,
          name: r.name,
          color: r.color,
          host: r.host,
          isBot: false,
        }, idx);
      });

      if (state.botFill === 4 && roster.length < 4) {
        let idx = roster.length;
        for (let b = 0; idx < 4; b++, idx++) {
          let col = idx % 6;
          while (usedColors.has(col)) col = (col + 1) % 6;
          usedColors.add(col);
          tmp.addPlayer({
            id: `bot_${idx}`,
            name: BOT_NAMES[col],
            color: col,
            host: false,
            isBot: true,
          }, idx);
        }
      }

      return {
        ...tmp.serializeState(),
        round: state.round,
        botFill: state.botFill,
        matchEnded: false,
        winnerId: null,
      };
    },

    start(snapshot, opts) {
      startP2PMatchFromSnapshot(snapshot, opts);
    },

    applyRemoteEdit(data, fromId) {
      if (!data || typeof data !== 'object') return null;

      // Lobby BOT fill rule (Host only)
      if (data.kind === 'rule_bots') {
        if (fromId !== global.NET.hostId) return null;
        const v = Number(data.botFill) === 4 ? 4 : 0;
        state.botFill = v;
        updateBotPillsUI();
        return { kind: 'rule_bots', botFill: v };
      }

      if (!state.world || state.phase !== 'playing' || state.matchEnded) return null;

      // Guest bomb plant request (validated by host)
      if (data.kind === 'bomb_req') {
        const pl = state.world.players.get(fromId);
        if (!pl || !pl.alive) return null;
        const tx = Math.floor(Number(data.tx));
        const ty = Math.floor(Number(data.ty));
        if (!state.world.inBounds(tx, ty)) return null;
        // Sanity check: guest must be near requested tile
        if (Math.hypot(pl.x - (tx + 0.5), pl.y - (ty + 0.5)) > 1.65) return null;
        const b = state.world.spawnBomb(fromId, tx, ty);
        if (!b) return null;
        return {
          kind: 'bomb_spawn',
          id: b.id,
          owner: b.owner,
          tx,
          ty,
          range: b.range,
        };
      }

      // Guest kick bomb request (validated by host)
      if (data.kind === 'kick_req') {
        const pl = state.world.players.get(fromId);
        if (!pl || !pl.alive || !pl.kick) return null;
        const dx = Math.sign(Number(data.dx) || 0);
        const dy = Math.sign(Number(data.dy) || 0);
        if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
        const bombId = String(data.bombId || '');
        if (!state.world.kickBomb(bombId, dx, dy)) return null;
        return { kind: 'bomb_kick', bombId, dx, dy };
      }

      return null;
    },

    onMessage(data, fromId) {
      if (!data || typeof data !== 'object') return;

      if (data.t === 'pos') {
        const id = data.id || fromId;
        if (!id || id === state.myPlayerId || !state.world) return;
        const pl = state.world.players.get(id);
        if (!pl) return;
        pl.tx = data.x;
        pl.ty = data.y;
        pl.dir = data.dir;
        pl.moving = !!data.moving;
        if (pl.fresh || Math.hypot(pl.x - pl.tx, pl.y - pl.ty) > 2.8) {
          pl.x = pl.tx;
          pl.y = pl.ty;
          pl.fresh = false;
        }
        return;
      }

      if (data.t === 'edit') {
        if (data.kind === 'rule_bots') {
          state.botFill = Number(data.botFill) === 4 ? 4 : 0;
          updateBotPillsUI();
          return;
        }
        if (!state.world) return;
        if (data.kind === 'bomb_spawn') {
          if (!state.world.bombs.has(data.id)) {
            const b = state.world.spawnBomb(data.owner, data.tx, data.ty, data.id);
            if (b && Number.isFinite(data.range)) b.range = data.range;
          }
          return;
        }
        if (data.kind === 'bomb_kick') {
          state.world.kickBomb(data.bombId, data.dx, data.dy);
          return;
        }
        if (data.kind === 'explode') {
          state.world.applyExplosion(data);
          return;
        }
        if (data.kind === 'pickup') {
          state.world.applyPickup(data.playerId, data.tx, data.ty, data.itemType);
          return;
        }
        if (data.kind === 'ko') {
          state.world.applyKill(data.victimId, data.killerId);
          return;
        }
        if (data.kind === 'crusher') {
          state.world.applyCrusher(data.tx, data.ty);
          return;
        }
        if (data.kind === 'match_end') {
          showMatchResult(data.winnerId || '');
          return;
        }
      }

      if (data.t === 'app' && data.kind === 'emote') {
        const sender = data.id || fromId;
        if (sender && sender !== state.myPlayerId) {
          audio.emote();
          renderer.addPlayerEmote(sender, EMOTES[data.emote] || '💣');
        }
      }
    },

    onHostReady(code) {
      state.phase = 'lobby';
      state.gameMode = 'p2p';
      state.hostLost = false;
      $('lobby-role-badge').textContent = 'HOST';
      $('lobby-code').textContent = code;
      $('btn-start').classList.remove('hidden');
      $('guest-wait-note').classList.add('hidden');
      updateBotPillsUI();
      setStatus(`部屋 ${code} を作成しました。コードまたはQRで招待してください`);
      showScreen('lobby');
    },

    onLobby(snapshot) {
      state.phase = 'lobby';
      state.gameMode = 'p2p';
      state.hostLost = false;
      if (snapshot && snapshot.botFill != null) {
        state.botFill = Number(snapshot.botFill) === 4 ? 4 : 0;
      }
      $('lobby-role-badge').textContent = 'GUEST';
      $('lobby-code').textContent = global.NET.room || '----';
      $('btn-start').classList.add('hidden');
      $('guest-wait-note').classList.remove('hidden');
      updateBotPillsUI();
      setStatus('部屋に参加しました。ホストの開始を待っています…');
      showScreen('lobby');
    },

    onRoster(roster) {
      const me = roster.find((r) => r.id === global.NET.myId);
      if (me && me.color !== profile.color) {
        profile.color = me.color;
        APP.color = me.color;
        syncProfileUI();
      }
      renderRosterUI(roster);
    },

    onGuestLeft(id) {
      if (state.world && state.world.players.has(id)) {
        state.world.applyKill(id, '');
        if (global.NET.mode === 'host') {
          global.NET_API.hostBroadcastEdit({ kind: 'ko', victimId: id, killerId: '' });
          checkMatchEnd();
        }
      }
    },

    onHostLost() {
      global.QR_API.closeQrModal();
      if (state.phase === 'lobby') {
        setStatus('ホストが退出したため部屋が閉じられました', 'error');
        $('guest-wait-note').textContent = 'ホストが退出しました。「退出」からタイトルへ戻ってください。';
        return;
      }
      if (state.phase === 'result') {
        $('result-wait-note').textContent = 'ホストが退出しました。「タイトルへ戻る」を押してください。';
        return;
      }
      if (state.phase === 'playing' || state.phase === 'pause') {
        openPauseModal('ホストとの接続が切れました。再開できません。タイトルへ戻ってください。', true);
      }
    },

    onStatus(text, kind) {
      setStatus(text, kind);
    },
  };

  // ---- MAIN LOOP ----

  function formatTimer(ms) {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function tickLoop(ts) {
    if (!lastFrameTs) lastFrameTs = ts;
    const rawDt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;
    const dtMs = rawDt * 1000;

    if ((state.phase === 'playing' || state.phase === 'pause') && state.world) {
      const simActive = state.phase === 'playing' && !state.matchEnded;

      if (simActive) {
        if (state.countdownMs > 0) {
          state.countdownMs = Math.max(0, state.countdownMs - dtMs);
          const sec = Math.ceil(state.countdownMs / 700);
          if (state.countdownMs <= 0) {
            renderer.setCountdown('GO!');
            audio.countdown(true);
            setTimeout(() => renderer.setCountdown(''), 480);
            lastCountdownSec = 0;
          } else if (sec !== lastCountdownSec) {
            lastCountdownSec = sec;
            renderer.setCountdown(String(sec));
            audio.countdown(false);
          }
        } else {
          // Move local player smoothly
          if (canControl()) {
            const me = state.world.players.get(state.myPlayerId);
            const [dx, dy] = getMoveVector();
            state.world.movePlayer(me, dx, dy, rawDt, requestKickBomb);
          }

          // Tick AI bots (offline or P2P Host)
          for (const bot of state.bots) {
            bot.tick(dtMs);
          }

          // Tick world (bombs, explosions, flames, items, sudden death)
          state.world.tick(dtMs);

          // Interpolate remote players smoothly
          const k = 1 - Math.exp(-15 * rawDt);
          for (const pl of state.world.players.values()) {
            if (pl.id === state.myPlayerId) continue;
            if (state.gameMode === 'cpu' || (global.NET.mode === 'host' && pl.isBot)) continue;
            if (pl.alive) {
              pl.x += (pl.tx - pl.x) * k;
              pl.y += (pl.ty - pl.y) * k;
              if (pl.moving) pl.walkPhase += rawDt * 12;
            }
          }

          // P2P 12Hz position broadcast
          if (state.gameMode === 'p2p' && global.NET.mode !== 'solo' && !global.NET.disconnected) {
            posAcc += rawDt;
            if (posAcc >= 1 / global.NET_CFG.sendHz) {
              posAcc = 0;
              const me = state.world.players.get(state.myPlayerId);
              if (me && me.alive && !state.spectating) {
                global.NET_API.sendPos({
                  x: Math.round(me.x * 100) / 100,
                  y: Math.round(me.y * 100) / 100,
                  dir: me.dir,
                  moving: me.moving,
                });
              }
              if (global.NET.mode === 'host') {
                for (const pl of state.world.players.values()) {
                  if (pl.isBot && pl.alive) {
                    global.NET_API.hostBroadcastPos(pl.id, {
                      x: Math.round(pl.x * 100) / 100,
                      y: Math.round(pl.y * 100) / 100,
                      dir: pl.dir,
                      moving: pl.moving,
                    });
                  }
                }
              }
            }
          }
        }
      }

      const timerEl = $('hud-timer');
      if (timerEl) {
        timerEl.textContent = formatTimer(state.world.elapsedMs);
        timerEl.classList.toggle('danger', state.world.suddenDeath);
      }
      updatePowerStatsUI();
      renderer.update(rawDt);
      renderer.render(state.world, state.myPlayerId);
    }

    global.requestAnimationFrame(tickLoop);
  }

  // ---- CONTROLS BINDING ----

  function bindTouchControls() {
    const zone = $('stick-zone');
    const knob = $('stick-knob');
    const maxRadius = 36;

    const updateStick = (clientX, clientY) => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRadius) {
        dx = (dx / dist) * maxRadius;
        dy = (dy / dist) * maxRadius;
      }
      knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      if (dist < 8) {
        INPUT.stickX = 0;
        INPUT.stickY = 0;
      } else {
        INPUT.stickX = dx / maxRadius;
        INPUT.stickY = dy / maxRadius;
      }
    };

    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audio.unlock();
      if (INPUT.stickPointerId !== null) return;
      INPUT.stickPointerId = e.pointerId;
      try { zone.setPointerCapture(e.pointerId); } catch (err) {}
      updateStick(e.clientX, e.clientY);
    });

    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== INPUT.stickPointerId) return;
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    });

    const releaseStick = (e) => {
      if (e.pointerId !== INPUT.stickPointerId) return;
      INPUT.stickPointerId = null;
      INPUT.stickX = 0;
      INPUT.stickY = 0;
      knob.style.transform = 'translate(0px, 0px)';
    };
    zone.addEventListener('pointerup', releaseStick);
    zone.addEventListener('pointercancel', releaseStick);
    zone.addEventListener('lostpointercapture', releaseStick);

    const bombBtn = $('btn-bomb');
    bombBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { bombBtn.setPointerCapture(e.pointerId); } catch (err) {}
      bombBtn.classList.add('active');
      requestPlaceBomb();
    });
    const relBomb = () => bombBtn.classList.remove('active');
    bombBtn.addEventListener('pointerup', relBomb);
    bombBtn.addEventListener('pointercancel', relBomb);
    bombBtn.addEventListener('lostpointercapture', relBomb);
  }

  function bindKeyboardControls() {
    global.addEventListener('keydown', (e) => {
      if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (state.phase === 'playing') {
          e.preventDefault();
          openPauseModal('', false);
        } else if (state.phase === 'pause' && !state.hostLost) {
          e.preventDefault();
          resumeFromPause();
        }
        return;
      }
      if (state.phase !== 'playing') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
        e.preventDefault();
        INPUT.keys.add(e.code);
      } else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyZ') {
        e.preventDefault();
        if (!e.repeat) requestPlaceBomb();
      }
    });

    global.addEventListener('keyup', (e) => {
      INPUT.keys.delete(e.code);
    });

    global.addEventListener('blur', () => {
      resetAllInput();
      if (state.phase === 'playing' && state.gameMode !== 'p2p') {
        openPauseModal('ウィンドウが非アクティブになったため一時停止しました。', false);
      }
    });
  }

  function bindUIEvents() {
    const cycleColor = () => {
      profile.color = (profile.color + 1) % 6;
      saveProfile(profile.name, profile.color);
      syncProfileUI();
      global.NET_API.updateProfile(profile.name, profile.color);
    };
    $('title-color-btn').addEventListener('click', cycleColor);
    $('lobby-color-btn').addEventListener('click', cycleColor);

    $('player-name').addEventListener('change', () => {
      profile.name = global.NET_API.sanitizeName($('player-name').value, 'BOMBER');
      saveProfile(profile.name, profile.color);
      syncProfileUI();
      APP.name = profile.name;
    });

    const saveLobbyName = () => {
      profile.name = global.NET_API.sanitizeName($('lobby-name-input').value, profile.name);
      saveProfile(profile.name, profile.color);
      syncProfileUI();
      global.NET_API.updateProfile(profile.name, profile.color);
    };
    $('lobby-name-save').addEventListener('click', saveLobbyName);
    $('lobby-name-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') saveLobbyName();
    });

    const toggleMute = () => {
      audio.toggleMute();
      updateMuteIcons();
    };
    $('title-mute-btn').addEventListener('click', toggleMute);
    $('btn-mute').addEventListener('click', toggleMute);

    document.querySelectorAll('.panel-solo .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cpuDiff = btn.dataset.diff || 'normal';
        document.querySelectorAll('.panel-solo .pill').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });

    document.querySelectorAll('#lobby-bot-pills .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.NET.mode !== 'host') return;
        global.NET_API.sendEdit({ kind: 'rule_bots', botFill: Number(btn.dataset.bots) });
      });
    });

    $('btn-host').addEventListener('click', () => {
      audio.unlock();
      profile.name = global.NET_API.sanitizeName($('player-name').value, profile.name);
      APP.name = profile.name;
      APP.color = profile.color;
      saveProfile(profile.name, profile.color);
      global.NET_API.hostRoom();
    });

    $('join-code').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    });

    const doJoin = () => {
      audio.unlock();
      profile.name = global.NET_API.sanitizeName($('player-name').value, profile.name);
      APP.name = profile.name;
      APP.color = profile.color;
      saveProfile(profile.name, profile.color);
      const code = global.NET_API.validCode($('join-code').value);
      if (!code) {
        setStatus('4文字の有効なコードを入力してください（I/O/0/1は使用不可）', 'error');
        return;
      }
      global.NET_API.joinRoom(code);
    };
    $('join-go').addEventListener('click', doJoin);
    $('join-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doJoin();
    });

    $('btn-cpu4').addEventListener('click', () => {
      audio.unlock();
      startOfflineMatch(4);
    });
    $('btn-cpu2').addEventListener('click', () => {
      audio.unlock();
      startOfflineMatch(2);
    });

    $('btn-copy-code').addEventListener('click', async () => {
      const code = global.NET.room;
      const url = global.location.protocol === 'file:' ? '' : global.QR_API.makeInviteUrl(code);
      const ok = await global.QR_API.copyText(url || code);
      setStatus(ok ? (url ? '招待リンクをコピーしました' : `コード ${code} をコピーしました`) : 'コピーに失敗しました');
    });

    $('btn-share-link').addEventListener('click', async () => {
      const res = await global.QR_API.shareInvite(global.NET.room);
      if (res === 'shared') setStatus('招待リンクを共有しました');
      else if (res === 'copied') setStatus('招待リンクをコピーしました');
      else if (res === 'failed') setStatus('共有できませんでした', 'error');
    });

    $('invite-btn').addEventListener('click', () => global.QR_API.openQrModal(global.NET.room));
    $('btn-start').addEventListener('click', () => {
      audio.unlock();
      global.NET_API.hostStart();
    });
    $('btn-leave-lobby').addEventListener('click', exitToTitle);

    $('btn-pause').addEventListener('click', () => openPauseModal('', false));
    $('btn-resume').addEventListener('click', resumeFromPause);
    $('btn-pause-qr').addEventListener('click', () => global.QR_API.openQrModal(global.NET.room));
    $('btn-exit-match').addEventListener('click', exitToTitle);

    $('btn-emote-toggle').addEventListener('click', () => $('emote-bar').classList.toggle('hidden'));
    document.querySelectorAll('.emote-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.emote);
        $('emote-bar').classList.add('hidden');
        audio.emote();
        renderer.addPlayerEmote(state.myPlayerId, EMOTES[idx] || '💣');
        global.NET_API.sendEmote(idx);
      });
    });

    $('btn-rematch').addEventListener('click', () => {
      audio.unlock();
      if (state.gameMode === 'p2p') {
        if (global.NET.mode === 'host') global.NET_API.hostStart();
      } else {
        startOfflineMatch(state.cpuTotal);
      }
    });
    $('btn-result-exit').addEventListener('click', exitToTitle);

    const handlePeerLibFail = () => {
      $('btn-host').disabled = true;
      $('join-go').disabled = true;
      $('qr-scan-btn').disabled = true;
      setStatus('P2P通信ライブラリの読み込みに失敗しました。VS CPUはそのまま遊べます。', 'error');
    };
    if (global.__peerFail) handlePeerLibFail();
    global.addEventListener('peerfail', handlePeerLibFail, { once: true });

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (state.phase === 'playing' || state.phase === 'pause' || state.phase === 'result') {
          renderer.resize();
        }
      });
      ro.observe($('arena-wrap'));
    }
    global.addEventListener('resize', () => {
      if (state.phase === 'playing' || state.phase === 'pause' || state.phase === 'result') {
        renderer.resize();
      }
    });
  }

  function boot() {
    global.NET_API.init(APP);
    global.QR_API.init({
      joinRoom: (code) => global.NET_API.joinRoom(code),
      setJoinStatus: (text, kind) => setStatus(text, kind),
      whenSignalingReady: () => global.NET_API.whenSignalingReady(),
      getRoomCode: () => global.NET.room,
    });

    syncProfileUI();
    updateMuteIcons();
    bindUIEvents();
    bindTouchControls();
    bindKeyboardControls();

    const q = new URLSearchParams(global.location.search);
    if (q.get('debug') === '1') {
      const mg = Number(q.get('maxguests'));
      if (Number.isInteger(mg) && mg >= 1 && mg <= 5) {
        global.NET_CFG.maxGuests = mg;
      }
      global.__dbg = {
        state,
        NET: global.NET,
        NET_CFG: global.NET_CFG,
        NET_API: global.NET_API,
        QR_API: global.QR_API,
        renderer,
        api: {
          skipCountdown: () => { state.countdownMs = 0; renderer.setCountdown(''); },
          getInviteUrl: () => global.QR_API.makeInviteUrl(global.NET.room),
          getRosterSize: () => global.NET.roster.size,
          placeBomb: () => requestPlaceBomb(),
          getBombCount: () => state.world ? state.world.bombs.size : 0,
          getGridStr: () => state.world ? global.BOMBER.serializeGrid(state.world.grid) : '',
          getMyPos: () => {
            const p = state.world && state.world.players.get(state.myPlayerId);
            return p ? { x: p.x, y: p.y } : null;
          },
          getPlayerPos: (id) => {
            const p = state.world && state.world.players.get(id);
            return p ? { x: p.x, y: p.y } : null;
          },
        },
      };
    }

    global.QR_API.consumeJoinLink();
    global.requestAnimationFrame(tickLoop);
  }

  boot();
})(window);
