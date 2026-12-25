// TETRO DUEL — Main Application Controller
// Wires Tetris engine, CPU AI, Canvas Renderer, Audio, Mobile Touch/Gesture/Keyboard,
// PeerJS Room Multiplayer (host-authoritative star), and QR Invite/Scan!
(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const PROFILE_KEY = 'tetroduel_profile_v1';
  const EMOTES = ['🔥', '⚡', '😱', '👏', '💪', '👑'];
  const EMPTY_BOARD_200 = '.'.repeat(200);

  const state = {
    phase: 'title',        // 'title' | 'lobby' | 'playing' | 'pause' | 'result'
    gameMode: 'cpu',       // 'cpu' | 'solo' | 'p2p'
    cpuDiff: 'normal',     // 'easy' | 'normal' | 'hard'
    startLevel: 1,
    seed: 123456,
    round: 0,
    startedAt: 0,
    elapsedMs: 0,
    countdownMs: 0,
    spectating: false,
    hostLost: false,
    targetId: null,        // Current opponent ID being targeted in P2P
    matchEnded: false,
    winnerId: null,

    // Shared snapshot state (authoritative on host, mirrored on guests)
    players: new Map(),    // id -> { id, name, color, host, b, a, drawY, s, l, g, k, al, c, as, fresh }
    attacksLog: [],        // Capped last 40 attacks for late-joiner sync

    // Local engines
    board: null,
    cpuBoard: null,
    cpuAI: null,
  };

  // Load/save local player profile
  function loadProfile() {
    let name = 'PLAYER';
    let color = Math.floor(Math.random() * 8);
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.name) name = global.NET_API.sanitizeName(parsed.name, 'PLAYER');
        if (Number.isInteger(parsed.color)) color = global.NET_API.clampColor(parsed.color);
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
  const renderer = new global.RENDERER.ArenaRenderer(
    $('board-canvas'),
    $('board-wrap'),
    $('fx-canvas')
  );

  // Opponent DOM cache: id -> { card, canvas, nameEl, metaEl }
  const oppCards = new Map();
  let toastTimer = 0;
  let lastFrameTs = 0;
  let posAcc = 0;

  // ---- INPUT (DAS / ARR + Multi-touch pointerId + Board Swipe Gestures) ----
  const INPUT = {
    dasMs: 135,
    arrMs: 38,
    softMs: 42,
    heldDir: 0,          // -1 or 1
    dirTimer: 0,
    dasCharged: false,
    softHeld: false,
    softTimer: 0,
    activePointers: new Map(), // pointerId -> { act, btn }
    activeKeys: new Set(),
  };

  function resetAllInput() {
    INPUT.heldDir = 0;
    INPUT.dirTimer = 0;
    INPUT.dasCharged = false;
    INPUT.softHeld = false;
    INPUT.softTimer = 0;
    INPUT.activeKeys.clear();
    for (const rec of INPUT.activePointers.values()) {
      if (rec.btn) rec.btn.classList.remove('active');
    }
    INPUT.activePointers.clear();
  }

  function canControlBoard() {
    return state.phase === 'playing' &&
      state.countdownMs <= 0 &&
      !state.spectating &&
      state.board &&
      state.board.alive &&
      !state.matchEnded;
  }

  function triggerAction(act) {
    audio.unlock();
    if (!canControlBoard()) return;
    switch (act) {
      case 'left':
        state.board.move(-1);
        break;
      case 'right':
        state.board.move(1);
        break;
      case 'down':
        state.board.softDropStep();
        break;
      case 'cw':
        state.board.rotate(1);
        break;
      case 'ccw':
        state.board.rotate(-1);
        break;
      case 'hard':
        state.board.hardDrop();
        break;
      case 'hold':
        state.board.hold();
        break;
      default:
        break;
    }
  }

  function startHoldAction(act) {
    if (act === 'left' || act === 'right') {
      const dir = act === 'left' ? -1 : 1;
      INPUT.heldDir = dir;
      INPUT.dirTimer = 0;
      INPUT.dasCharged = false;
      triggerAction(act);
    } else if (act === 'down') {
      INPUT.softHeld = true;
      INPUT.softTimer = 0;
      triggerAction('down');
    } else {
      triggerAction(act);
    }
  }

  function stopHoldAction(act) {
    if (act === 'left' && INPUT.heldDir === -1) {
      INPUT.heldDir = 0;
      INPUT.dasCharged = false;
    } else if (act === 'right' && INPUT.heldDir === 1) {
      INPUT.heldDir = 0;
      INPUT.dasCharged = false;
    } else if (act === 'down') {
      INPUT.softHeld = false;
    }
  }

  function tickInput(dtMs) {
    if (!canControlBoard()) return;
    if (INPUT.heldDir !== 0) {
      INPUT.dirTimer += dtMs;
      if (!INPUT.dasCharged) {
        if (INPUT.dirTimer >= INPUT.dasMs) {
          INPUT.dasCharged = true;
          INPUT.dirTimer -= INPUT.dasMs;
          state.board.move(INPUT.heldDir);
        }
      } else {
        while (INPUT.dirTimer >= INPUT.arrMs) {
          INPUT.dirTimer -= INPUT.arrMs;
          if (!state.board.move(INPUT.heldDir)) break;
        }
      }
    }
    if (INPUT.softHeld) {
      INPUT.softTimer += dtMs;
      while (INPUT.softTimer >= INPUT.softMs) {
        INPUT.softTimer -= INPUT.softMs;
        if (!state.board.softDropStep()) break;
      }
    }
  }

  // ---- STATUS & UI HELPERS ----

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
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 2600);
  }

  function updateMuteIcons() {
    const svg = audio.muted
      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
    if ($('title-mute-btn')) $('title-mute-btn').innerHTML = svg;
    if ($('btn-mute')) $('btn-mute').innerHTML = svg;
  }

  function syncProfileUI() {
    const col = global.RENDERER.PLAYER_COLORS[profile.color] || '#22e6ff';
    if ($('title-color-dot')) {
      $('title-color-dot').style.background = col;
      $('title-color-dot').style.color = col;
    }
    if ($('lobby-color-dot')) {
      $('lobby-color-dot').style.background = col;
      $('lobby-color-dot').style.color = col;
    }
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

  function updateLevelPillsUI() {
    const isHost = global.NET.mode === 'host';
    document.querySelectorAll('#lobby-level-pills .pill').forEach((btn) => {
      const lv = Number(btn.dataset.level);
      btn.classList.toggle('active', lv === state.startLevel);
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

        const dot = document.createElement('span');
        dot.className = 'roster-dot';
        dot.style.background = global.RENDERER.PLAYER_COLORS[p.color] || '#22e6ff';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'roster-name';
        nameSpan.textContent = p.name; // Always textContent, never innerHTML!

        li.appendChild(dot);
        li.appendChild(nameSpan);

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

    // Sync roster metadata (name, color) into live players map AND opponent cards!
    const activeIds = new Set(roster.map((r) => r.id));
    for (const r of roster) {
      let pl = state.players.get(r.id);
      if (!pl) {
        pl = {
          id: r.id,
          name: r.name,
          color: r.color,
          host: !!r.host,
          b: EMPTY_BOARD_200,
          a: null,
          drawY: 0,
          s: 0,
          l: 0,
          g: 0,
          k: 0,
          al: state.phase !== 'playing',
          c: 0,
          as: 0,
          fresh: true,
        };
        state.players.set(r.id, pl);
      } else {
        pl.name = r.name;
        pl.color = r.color;
        pl.host = !!r.host;
      }
    }
    for (const id of [...state.players.keys()]) {
      if (!activeIds.has(id)) {
        state.players.delete(id);
      }
    }

    if (state.phase === 'playing' || state.phase === 'pause' || state.phase === 'result') {
      rebuildOpponentCards();
    }
  }

  // ---- OPPONENT CARDS RENDERING ----

  function getRemoteOpponents() {
    if (state.gameMode === 'cpu') {
      const cpu = state.players.get('cpu');
      return cpu ? [cpu] : [];
    }
    if (state.gameMode === 'solo') return [];
    const list = [];
    for (const pl of state.players.values()) {
      if (pl.id !== global.NET.myId) list.push(pl);
    }
    return list;
  }

  function ensureValidTarget() {
    const remotes = getRemoteOpponents().filter((r) => r.al);
    if (!remotes.length) {
      state.targetId = null;
      return null;
    }
    if (state.targetId && remotes.some((r) => r.id === state.targetId)) {
      return state.targetId;
    }
    state.targetId = remotes[0].id;
    return state.targetId;
  }

  function rebuildOpponentCards() {
    const grid = $('opponents-grid');
    if (!grid) return;
    grid.textContent = '';
    oppCards.clear();

    if (state.gameMode === 'solo') {
      grid.classList.remove('multi');
      $('opp-title').textContent = 'SOLO';
      $('opp-alive').textContent = '';
      const info = document.createElement('div');
      info.className = 'solo-info-card';
      info.innerHTML = '';
      const p1 = document.createElement('p');
      p1.textContent = 'MAX COMBO';
      const b1 = document.createElement('b');
      b1.id = 'solo-max-combo';
      b1.textContent = String(state.board ? state.board.maxCombo : 0);
      p1.appendChild(b1);

      const p2 = document.createElement('p');
      p2.textContent = 'SPEED';
      const b2 = document.createElement('b');
      b2.id = 'solo-speed';
      b2.textContent = `LV.${state.board ? state.board.getLevel() : 1}`;
      p2.appendChild(b2);

      info.appendChild(p1);
      info.appendChild(p2);
      grid.appendChild(info);
      return;
    }

    const remotes = getRemoteOpponents();
    grid.classList.toggle('multi', remotes.length > 1);
    $('opp-title').textContent = remotes.length > 1 ? 'RIVALS' : 'RIVAL';

    const aliveAll = (state.board && state.board.alive && !state.spectating ? 1 : 0) +
      remotes.filter((r) => r.al).length;
    const totalAll = (state.spectating ? 0 : 1) + remotes.length;
    $('opp-alive').textContent = `${aliveAll}/${totalAll}`;

    ensureValidTarget();

    if (remotes.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'solo-info-card';
      const p = document.createElement('p');
      p.textContent = '対戦相手待機中';
      empty.appendChild(p);
      grid.appendChild(empty);
      return;
    }

    for (const r of remotes) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'opp-card';
      if (r.id === state.targetId) card.classList.add('targeted');
      if (!r.al) card.classList.add('dead');
      card.setAttribute('aria-label', `ターゲット: ${r.name}`);

      const nameEl = document.createElement('span');
      nameEl.className = 'opp-name';
      nameEl.textContent = r.name;
      nameEl.style.color = global.RENDERER.PLAYER_COLORS[r.color] || '#22e6ff';

      const canvas = document.createElement('canvas');
      canvas.className = 'opp-canvas';

      const metaEl = document.createElement('div');
      metaEl.className = 'opp-meta';
      const lSpan = document.createElement('span');
      lSpan.textContent = `L:${r.l}`;
      const kSpan = document.createElement('span');
      kSpan.textContent = `KO:${r.k}`;
      metaEl.appendChild(lSpan);
      metaEl.appendChild(kSpan);

      card.appendChild(nameEl);
      card.appendChild(canvas);
      card.appendChild(metaEl);

      card.addEventListener('click', () => {
        if (r.al) {
          state.targetId = r.id;
          for (const [oid, rec] of oppCards) {
            rec.card.classList.toggle('targeted', oid === state.targetId);
          }
        }
      });

      grid.appendChild(card);
      oppCards.set(r.id, { card, canvas, nameEl, lSpan, kSpan });
    }
  }

  function showOpponentEmote(fromId, emoteIdx) {
    const emoji = EMOTES[emoteIdx] || '🔥';
    audio.emote();
    const rec = oppCards.get(fromId);
    if (rec && rec.card) {
      const b = document.createElement('span');
      b.className = 'opp-emote';
      b.textContent = emoji;
      rec.card.appendChild(b);
      setTimeout(() => b.remove(), 1550);
    } else {
      const pl = state.players.get(fromId);
      showGameToast(`${pl ? pl.name : '相手'} ${emoji}`);
    }
  }

  // ---- ENGINE EVENTS & ATTACK PIPELINE ----

  function handleLocalBoardEvent(ev) {
    switch (ev.type) {
      case 'move':
        audio.move();
        break;
      case 'rotate':
        audio.rotate();
        break;
      case 'softdrop':
        audio.softDrop();
        break;
      case 'hold':
        audio.hold();
        break;
      case 'lock':
        audio.lock();
        break;
      case 'harddrop':
        audio.hardDrop();
        renderer.addHardDropFX(ev.pieceType, ev.cells, ev.dist);
        break;
      case 'garbage_queued':
        audio.garbageIn(ev.lines);
        renderer.addCallout(`+${ev.lines} GARBAGE`, '', '#ff4769');
        break;
      case 'garbage_applied':
        renderer.addGarbageShake(ev.lines);
        break;
      case 'clear': {
        audio.lineClear(ev.lines, ev.combo, ev.tSpin !== 'none');
        const subParts = [];
        if (ev.b2b) subParts.push('B2B');
        if (ev.combo >= 1) subParts.push(`REN ×${ev.combo}`);
        if (ev.allClear) subParts.push('ALL CLEAR!');
        if (ev.offsetLines > 0) subParts.push(`OFFSET -${ev.offsetLines}`);
        if (ev.outgoing > 0) subParts.push(`ATK +${ev.outgoing}`);
        renderer.addLineClearFX(ev.rows, ev.rowColors, ev.clearName, subParts.join(' · '));
        if (ev.offsetLines > 0) audio.offset();
        if (ev.outgoing > 0) {
          audio.attack();
          dispatchOutgoingAttack(ev);
        }
        break;
      }
      case 'topout':
        audio.ko();
        handleLocalTopOut(ev.attackerId);
        break;
      default:
        break;
    }
  }

  function dispatchOutgoingAttack(ev) {
    if (state.gameMode === 'solo') return;
    if (state.gameMode === 'cpu') {
      if (state.cpuBoard && state.cpuBoard.alive) {
        state.cpuBoard.queueGarbage(ev.outgoing, ev.holeCol, 'local');
        const rec = oppCards.get('cpu');
        if (rec) renderer.addAttackBeam($('board-canvas'), rec.card, '#22e6ff', ev.outgoing);
      }
      return;
    }
    if (state.gameMode === 'p2p') {
      const targetId = ensureValidTarget();
      if (!targetId) return;
      const rec = oppCards.get(targetId);
      if (rec) renderer.addAttackBeam($('board-canvas'), rec.card, '#22e6ff', ev.outgoing);
      global.NET_API.sendEdit({
        kind: 'attack',
        lines: ev.outgoing,
        targetId,
        holeCol: ev.holeCol,
        clearName: ev.clearName,
        combo: ev.combo,
      });
    }
  }

  function handleLocalTopOut(attackerId) {
    if (state.matchEnded) return;
    if (state.gameMode === 'solo') {
      finishMatch('solo_end', null);
      return;
    }
    if (state.gameMode === 'cpu') {
      finishMatch('defeat', 'cpu');
      return;
    }
    if (state.gameMode === 'p2p') {
      const me = state.players.get(global.NET.myId);
      if (me) me.al = false;
      global.NET_API.sendPos(state.board.serializeSnapshotPlayer());
      global.NET_API.sendEdit({
        kind: 'ko',
        attackerId: attackerId || '',
      });
    }
  }

  function handleCpuBoardEvent(ev) {
    if (ev.type === 'clear' && ev.outgoing > 0 && state.board && state.board.alive) {
      state.board.queueGarbage(ev.outgoing, ev.holeCol, 'cpu');
      const rec = oppCards.get('cpu');
      if (rec) renderer.addAttackBeam(rec.card, $('board-canvas'), '#ff4769', ev.outgoing);
    } else if (ev.type === 'topout') {
      if (!state.matchEnded) {
        if (state.board) state.board.ko += 1;
        audio.win();
        finishMatch('victory', 'local');
      }
    }
  }

  // ---- MATCH START / END / PAUSE ----

  function startOfflineMatch(mode) {
    global.NET_API.cleanupNet();
    global.NET.mode = 'solo';
    state.gameMode = mode;
    state.hostLost = false;
    state.spectating = false;
    state.matchEnded = false;
    state.winnerId = null;
    state.seed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
    state.round++;
    state.elapsedMs = 0;
    state.countdownMs = 2400;
    state.players.clear();
    state.attacksLog = [];

    state.board = new global.TETRIS.TetrisBoard(state.seed, {
      level: 1,
      onEvent: handleLocalBoardEvent,
    });

    if (mode === 'cpu') {
      state.cpuBoard = new global.TETRIS.TetrisBoard(state.seed, {
        level: 1,
        onEvent: handleCpuBoardEvent,
      });
      state.cpuAI = new global.TETRIS.TetrisAI(state.cpuBoard, state.cpuDiff);
      state.players.set('cpu', {
        id: 'cpu',
        name: `CPU (${state.cpuDiff.toUpperCase()})`,
        color: 1,
        host: false,
        b: state.cpuBoard.serializeBoard(),
        a: state.cpuBoard.serializeActive(),
        drawY: 0,
        s: 0,
        l: 0,
        g: 0,
        k: 0,
        al: true,
        c: 0,
        as: 0,
        fresh: true,
      });
      $('hud-mode-badge').textContent = 'VS CPU';
      $('hud-room-info').textContent = state.cpuDiff.toUpperCase();
    } else {
      state.cpuBoard = null;
      state.cpuAI = null;
      $('hud-mode-badge').textContent = 'SOLO';
      $('hud-room-info').textContent = 'ENDLESS';
    }

    $('btn-emote-toggle').classList.add('hidden');
    $('emote-bar').classList.add('hidden');
    $('spectator-banner').classList.add('hidden');
    $('modal-pause').classList.add('hidden');
    $('modal-result').classList.add('hidden');

    state.phase = 'playing';
    resetAllInput();
    showScreen('game');
    rebuildOpponentCards();
    renderer.resize();
  }

  function startP2PMatchFromSnapshot(snapshot, opts = {}) {
    const lateJoin = !!opts.lateJoin;
    state.gameMode = 'p2p';
    state.hostLost = false;
    state.matchEnded = !!snapshot.matchEnded;
    state.winnerId = snapshot.winnerId || null;
    state.seed = (Number(snapshot.seed) >>> 0) || 123456;
    state.round = Number(snapshot.round) || 1;
    state.startLevel = Math.max(1, Math.min(10, Number(snapshot.level) || 1));
    state.elapsedMs = Math.max(0, Number(snapshot.elapsedMs) || 0);
    state.attacksLog = Array.isArray(snapshot.attacksLog) ? snapshot.attacksLog.slice(-40) : [];
    state.cpuBoard = null;
    state.cpuAI = null;

    // Hydrate players from snapshot + current roster
    const snapPlayers = (snapshot.players && typeof snapshot.players === 'object') ? snapshot.players : {};
    for (const [id, r] of global.NET.roster) {
      const sp = snapPlayers[id];
      state.players.set(id, {
        id,
        name: r.name,
        color: r.color,
        host: !!r.host,
        b: (sp && global.TETRIS.sanitizeBoardString(sp.b)) || EMPTY_BOARD_200,
        a: (sp && global.TETRIS.sanitizeActivePiece(sp.a)) || null,
        drawY: (sp && sp.a && Number.isFinite(sp.a.y)) ? sp.a.y : 0,
        s: (sp && Number(sp.s)) || 0,
        l: (sp && Number(sp.l)) || 0,
        g: (sp && Number(sp.g)) || 0,
        k: (sp && Number(sp.k)) || 0,
        al: sp ? !!sp.al : !lateJoin,
        c: (sp && Number(sp.c)) || 0,
        as: (sp && Number(sp.as)) || 0,
        fresh: true,
      });
    }

    // Late joiners spectate the ongoing round with synchronized snapshot and join on next round
    state.spectating = lateJoin;
    state.countdownMs = lateJoin ? 0 : 2400;

    state.board = new global.TETRIS.TetrisBoard(state.seed, {
      level: state.startLevel,
      onEvent: handleLocalBoardEvent,
    });
    if (lateJoin) {
      state.board.alive = false;
      state.board.active = null;
      const me = state.players.get(global.NET.myId);
      if (me) me.al = false;
    } else {
      const me = state.players.get(global.NET.myId);
      if (me) {
        me.al = true;
        me.b = state.board.serializeBoard();
        me.a = state.board.serializeActive();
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
    rebuildOpponentCards();
    renderer.resize();
    global.NET_API.flushPendingMessages();

    if (state.matchEnded) {
      showP2PResult(state.winnerId);
    }
  }

  function finishMatch(outcome, winnerId) {
    if (state.matchEnded) return;
    state.matchEnded = true;
    state.winnerId = winnerId;
    state.phase = 'result';
    resetAllInput();

    const titleEl = $('result-title');
    const subEl = $('result-sub');
    if (outcome === 'victory') {
      titleEl.textContent = 'VICTORY!';
      subEl.textContent = state.gameMode === 'cpu'
        ? `CPU (${state.cpuDiff.toUpperCase()}) に勝利しました！`
        : '最後まで生き残りました！';
    } else if (outcome === 'solo_end') {
      titleEl.textContent = 'FINISH!';
      subEl.textContent = `スコア ${state.board.score.toLocaleString()}`;
    } else {
      titleEl.textContent = 'K.O.!';
      subEl.textContent = 'ブロックが上限に達しました';
    }

    renderResultStats(null);
    $('btn-rematch').classList.remove('hidden');
    $('result-wait-note').classList.add('hidden');
    $('modal-result').classList.remove('hidden');
  }

  function showP2PResult(winnerId) {
    state.matchEnded = true;
    state.winnerId = winnerId;
    state.phase = 'result';
    resetAllInput();

    const winner = winnerId ? state.players.get(winnerId) : null;
    const isMeWin = winnerId && winnerId === global.NET.myId;
    if (isMeWin) audio.win();
    else audio.ko();

    $('result-title').textContent = isMeWin ? 'VICTORY!' : state.spectating ? 'ROUND OVER' : 'K.O.!';
    $('result-sub').textContent = winner ? `勝者: ${winner.name}` : 'ラウンド終了';

    const standings = [...state.players.values()].sort((a, b) => {
      if (a.id === winnerId) return -1;
      if (b.id === winnerId) return 1;
      if (a.al !== b.al) return a.al ? -1 : 1;
      if (b.k !== a.k) return b.k - a.k;
      return b.s - a.s;
    });

    renderResultStats(standings);

    const isHost = global.NET.mode === 'host';
    $('btn-rematch').classList.toggle('hidden', !isHost);
    $('result-wait-note').classList.toggle('hidden', isHost);
    $('modal-result').classList.remove('hidden');
  }

  function renderResultStats(standings) {
    const statsEl = $('result-stats');
    statsEl.textContent = '';
    const b = state.board;
    const sec = Math.floor(state.elapsedMs / 1000);
    const items = [
      ['LINES', String(b ? b.lines : 0)],
      ['ATTACK', String(b ? b.attackSent : 0)],
      ['MAX COMBO', String(b ? b.maxCombo : 0)],
      ['TIME', `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`],
    ];
    for (const [k, v] of items) {
      const box = document.createElement('div');
      box.className = 'rstat';
      const s = document.createElement('span');
      s.textContent = k;
      const val = document.createElement('b');
      val.textContent = v;
      box.appendChild(s);
      box.appendChild(val);
      statsEl.appendChild(box);
    }

    const stEl = $('result-standings');
    stEl.textContent = '';
    if (standings && standings.length > 0) {
      stEl.classList.remove('hidden');
      standings.forEach((p, idx) => {
        const li = document.createElement('li');
        li.className = 'standing-row';
        const rk = document.createElement('span');
        rk.className = 'standing-rank';
        rk.textContent = `#${idx + 1}`;
        const dot = document.createElement('span');
        dot.className = 'roster-dot';
        dot.style.background = global.RENDERER.PLAYER_COLORS[p.color] || '#22e6ff';
        const nm = document.createElement('span');
        nm.className = 'roster-name';
        nm.textContent = p.name;
        const sc = document.createElement('span');
        sc.textContent = `KO:${p.k} / L:${p.l}`;
        li.appendChild(rk);
        li.appendChild(dot);
        li.appendChild(nm);
        li.appendChild(sc);
        stEl.appendChild(li);
      });
    } else {
      stEl.classList.add('hidden');
    }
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
        ? 'オンライン対戦中は相手の盤面は進行します。'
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
    state.players.clear();
    state.attacksLog = [];
    $('modal-pause').classList.add('hidden');
    $('modal-result').classList.add('hidden');
    $('emote-bar').classList.add('hidden');
    showScreen('title');
  }

  // ---- P2P APP CONTRACT (peerjs-room-multiplayer) ----

  function checkHostMatchEnd() {
    if (global.NET.mode !== 'host' || state.gameMode !== 'p2p' || state.matchEnded) return;
    const totalPlayers = state.players.size;
    if (totalPlayers < 2) {
      // Single-player host test room: end when host itself tops out
      const me = state.players.get(global.NET.myId);
      if (me && !me.al) {
        const endEdit = { kind: 'match_end', winnerId: '' };
        global.NET_API.hostBroadcastEdit(endEdit);
        showP2PResult('');
      }
      return;
    }
    const living = [...state.players.values()].filter((p) => p.al);
    if (living.length <= 1) {
      const winnerId = living.length === 1 ? living[0].id : '';
      const endEdit = { kind: 'match_end', winnerId };
      global.NET_API.hostBroadcastEdit(endEdit);
      showP2PResult(winnerId);
    }
  }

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
      // Sync host's own latest board into players map first
      if (state.board && global.NET.myId && state.players.has(global.NET.myId)) {
        const me = state.players.get(global.NET.myId);
        Object.assign(me, state.board.serializeSnapshotPlayer());
      }
      const playersObj = {};
      for (const [id, p] of state.players) {
        playersObj[id] = {
          b: p.b || EMPTY_BOARD_200,
          a: p.a || null,
          s: p.s || 0,
          l: p.l || 0,
          g: p.g || 0,
          k: p.k || 0,
          al: !!p.al,
          c: p.c || 0,
          as: p.as || 0,
        };
      }
      return {
        seed: state.seed,
        round: state.round,
        level: state.startLevel,
        elapsedMs: Math.round(state.elapsedMs),
        matchEnded: state.matchEnded,
        winnerId: state.winnerId,
        players: playersObj,
        attacksLog: state.attacksLog.slice(-40),
      };
    },

    prepareMatchSnapshot() {
      state.seed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
      state.round += 1;
      state.elapsedMs = 0;
      state.matchEnded = false;
      state.winnerId = null;
      state.attacksLog = [];
      const playersObj = {};
      for (const [id, r] of global.NET.roster) {
        playersObj[id] = {
          b: EMPTY_BOARD_200,
          a: null,
          s: 0,
          l: 0,
          g: 0,
          k: 0,
          al: true,
          c: 0,
          as: 0,
        };
        state.players.set(id, {
          id,
          name: r.name,
          color: r.color,
          host: !!r.host,
          ...playersObj[id],
          drawY: 0,
          fresh: true,
        });
      }
      return {
        seed: state.seed,
        round: state.round,
        level: state.startLevel,
        elapsedMs: 0,
        matchEnded: false,
        winnerId: null,
        players: playersObj,
        attacksLog: [],
      };
    },

    start(snapshot, opts) {
      startP2PMatchFromSnapshot(snapshot, opts);
    },

    applyRemoteEdit(data, fromId) {
      if (!data || typeof data !== 'object') return null;

      // Room speed level change (Host only)
      if (data.kind === 'rule_level') {
        if (fromId !== global.NET.hostId) return null;
        const lv = Number(data.level);
        if (![1, 3, 5, 8].includes(lv)) return null;
        state.startLevel = lv;
        updateLevelPillsUI();
        return { kind: 'rule_level', level: lv };
      }

      // Garbage attack (validated by host)
      if (data.kind === 'attack') {
        if (state.phase !== 'playing' || state.matchEnded) return null;
        const sender = state.players.get(fromId);
        if (!sender || !sender.al) return null;
        const lines = Math.floor(Number(data.lines));
        if (!Number.isFinite(lines) || lines < 1 || lines > 14) return null;
        const holeCol = Math.floor(Number(data.holeCol));
        const safeHole = (Number.isFinite(holeCol) && holeCol >= 0 && holeCol < 10)
          ? holeCol : Math.floor(Math.random() * 10);

        // Choose valid living target != fromId
        let targetId = typeof data.targetId === 'string' ? data.targetId : '';
        const candidate = state.players.get(targetId);
        if (!candidate || !candidate.al || targetId === fromId) {
          const livingOthers = [...state.players.values()].filter((p) => p.al && p.id !== fromId);
          if (!livingOthers.length) return null;
          targetId = livingOthers[Math.floor(Math.random() * livingOthers.length)].id;
        }

        const record = {
          kind: 'attack',
          fromId,
          targetId,
          lines,
          holeCol: safeHole,
          seq: ++global.NET.seq,
        };
        state.attacksLog.push(record);
        if (state.attacksLog.length > 40) state.attacksLog.shift();

        // Apply on host if host is the target
        if (targetId === global.NET.myId && state.board && state.board.alive && !state.spectating) {
          state.board.queueGarbage(lines, safeHole, fromId);
          const rec = oppCards.get(fromId);
          if (rec) renderer.addAttackBeam(rec.card, $('board-canvas'), '#ff4769', lines);
        }
        return record;
      }

      // Player KO report (validated by host)
      if (data.kind === 'ko') {
        if (state.phase !== 'playing' || state.matchEnded) return null;
        const victim = state.players.get(fromId);
        if (!victim || !victim.al) return null;
        victim.al = false;
        const attackerId = typeof data.attackerId === 'string' && state.players.has(data.attackerId) && data.attackerId !== fromId
          ? data.attackerId : '';
        if (attackerId) {
          const att = state.players.get(attackerId);
          if (att) att.k += 1;
          if (attackerId === global.NET.myId && state.board) {
            state.board.ko += 1;
            renderer.addCallout('K.O.!', `${victim.name} 撃破`, '#ffd633');
          }
        }
        const koMsg = { kind: 'ko', victimId: fromId, attackerId };
        rebuildOpponentCards();
        setTimeout(checkHostMatchEnd, 50);
        return koMsg;
      }

      return null;
    },

    onMessage(data, fromId) {
      if (!data || typeof data !== 'object') return;

      if (data.t === 'pos') {
        const id = data.id || fromId;
        if (!id || id === global.NET.myId) return;
        let pl = state.players.get(id);
        if (!pl) {
          const r = global.NET.roster.get(id);
          pl = {
            id,
            name: r ? r.name : 'ゲスト',
            color: r ? r.color : 0,
            host: r ? !!r.host : false,
            b: data.b,
            a: data.a,
            drawY: data.a ? data.a.y : 0,
            s: data.s,
            l: data.l,
            g: data.g,
            k: data.k,
            al: data.al,
            c: data.c,
            as: data.as || 0,
            fresh: true,
          };
          state.players.set(id, pl);
          rebuildOpponentCards();
        } else {
          const prevType = pl.a ? pl.a.t : null;
          const nextType = data.a ? data.a.t : null;
          const prevY = pl.a ? pl.a.y : 0;
          const nextY = data.a ? data.a.y : 0;
          pl.b = data.b;
          pl.a = data.a;
          // Snap on first frame, piece switch, or respawn upward; interpolate smoothly downward
          if (pl.fresh || prevType !== nextType || nextY < prevY) {
            pl.drawY = nextY;
            pl.fresh = false;
          }
          pl.s = data.s;
          pl.l = data.l;
          pl.g = data.g;
          pl.k = data.k;
          pl.al = data.al;
          pl.c = data.c;
          pl.as = data.as || 0;
        }
        return;
      }

      if (data.t === 'edit') {
        if (data.kind === 'rule_level') {
          const lv = Number(data.level);
          if ([1, 3, 5, 8].includes(lv)) {
            state.startLevel = lv;
            updateLevelPillsUI();
          }
          return;
        }
        if (data.kind === 'attack') {
          state.attacksLog.push(data);
          if (state.attacksLog.length > 40) state.attacksLog.shift();
          if (data.targetId === global.NET.myId && state.board && state.board.alive && !state.spectating) {
            state.board.queueGarbage(data.lines, data.holeCol, data.fromId);
            const rec = oppCards.get(data.fromId);
            if (rec) renderer.addAttackBeam(rec.card, $('board-canvas'), '#ff4769', data.lines);
          } else if (data.fromId !== global.NET.myId) {
            const fromCard = oppCards.get(data.fromId);
            const toCard = oppCards.get(data.targetId);
            if (fromCard && toCard) {
              renderer.addAttackBeam(fromCard.card, toCard.card, '#ffd633', data.lines);
            }
          }
          return;
        }
        if (data.kind === 'ko') {
          const v = state.players.get(data.victimId);
          if (v) v.al = false;
          if (data.attackerId) {
            const a = state.players.get(data.attackerId);
            if (a) a.k += 1;
            if (data.attackerId === global.NET.myId && state.board) {
              state.board.ko += 1;
              renderer.addCallout('K.O.!', `${v ? v.name : 'ライバル'} 撃破`, '#ffd633');
            }
          }
          rebuildOpponentCards();
          return;
        }
        if (data.kind === 'match_end') {
          showP2PResult(data.winnerId || '');
          return;
        }
      }

      if (data.t === 'app' && data.kind === 'emote') {
        const sender = data.id || fromId;
        if (sender && sender !== global.NET.myId) {
          showOpponentEmote(sender, data.emote);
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
      updateLevelPillsUI();
      setStatus(`部屋 ${code} を作成しました。コードまたはQRで招待してください`);
      showScreen('lobby');
    },

    onLobby(snapshot) {
      state.phase = 'lobby';
      state.gameMode = 'p2p';
      state.hostLost = false;
      if (snapshot && [1, 3, 5, 8].includes(Number(snapshot.level))) {
        state.startLevel = Number(snapshot.level);
      }
      $('lobby-role-badge').textContent = 'GUEST';
      $('lobby-code').textContent = global.NET.room || '----';
      $('btn-start').classList.add('hidden');
      $('guest-wait-note').classList.remove('hidden');
      updateLevelPillsUI();
      setStatus('部屋に参加しました。ホストの開始を待っています…');
      showScreen('lobby');
    },

    onRoster(roster) {
      renderRosterUI(roster);
    },

    onGuestLeft(id) {
      state.players.delete(id);
      if (state.phase === 'playing' || state.phase === 'pause') {
        rebuildOpponentCards();
        checkHostMatchEnd();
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
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  let lastCountdownSec = -1;

  function tickLoop(ts) {
    if (!lastFrameTs) lastFrameTs = ts;
    const rawDt = Math.min(0.05, Math.max(0.001, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;
    const dtMs = rawDt * 1000;

    if (state.phase === 'playing' || state.phase === 'pause') {
      // Note: in offline solo/cpu, pause freezes simulation.
      // In P2P, host-lost freezes simulation; normal menu pause stops local input.
      const simActive = state.phase === 'playing';

      if (simActive && !state.matchEnded) {
        if (state.countdownMs > 0) {
          state.countdownMs = Math.max(0, state.countdownMs - dtMs);
          const sec = Math.ceil(state.countdownMs / 800);
          if (state.countdownMs <= 0) {
            renderer.setCountdown('GO!');
            audio.countdown(true);
            setTimeout(() => renderer.setCountdown(''), 500);
            lastCountdownSec = 0;
          } else if (sec !== lastCountdownSec) {
            lastCountdownSec = sec;
            renderer.setCountdown(String(sec));
            audio.countdown(false);
          }
        } else {
          state.elapsedMs += dtMs;
          tickInput(dtMs);

          if (state.board && !state.spectating) {
            state.board.tick(dtMs);
          }

          if (state.gameMode === 'cpu' && state.cpuBoard && state.cpuAI) {
            state.cpuBoard.tick(dtMs);
            state.cpuAI.tick(dtMs);
            const cpuPl = state.players.get('cpu');
            if (cpuPl) {
              Object.assign(cpuPl, state.cpuBoard.serializeSnapshotPlayer());
              cpuPl.drawY = cpuPl.a ? cpuPl.a.y : 0;
            }
          }

          // 8Hz P2P board state sync
          if (state.gameMode === 'p2p' && global.NET.mode !== 'solo' && !global.NET.disconnected && state.board) {
            posAcc += rawDt;
            if (posAcc >= 1 / global.NET_CFG.sendHz) {
              posAcc = 0;
              const snap = state.board.serializeSnapshotPlayer();
              if (state.spectating) snap.al = false;
              const me = state.players.get(global.NET.myId);
              if (me) Object.assign(me, snap);
              global.NET_API.sendPos(snap);
            }
          }
        }
      }

      // Smooth interpolation for remote active pieces + draw opponent mini-boards
      const k = 1 - Math.exp(-13 * rawDt);
      for (const [id, rec] of oppCards) {
        const pl = state.players.get(id);
        if (!pl) continue;
        if (pl.a && Number.isFinite(pl.a.y)) {
          pl.drawY += (pl.a.y - pl.drawY) * k;
        }
        const accent = global.RENDERER.PLAYER_COLORS[pl.color] || '#22e6ff';
        global.RENDERER.drawRemoteBoard(rec.canvas, pl, accent);
        rec.card.classList.toggle('dead', !pl.al);
        rec.lSpan.textContent = `L:${pl.l}`;
        rec.kSpan.textContent = `KO:${pl.k}`;
      }

      // Update HUD stats
      if (state.board) {
        $('hud-timer').textContent = formatTimer(state.elapsedMs);
        $('hud-level').textContent = `LV.${state.board.getLevel()}`;
        $('stat-lines').textContent = String(state.board.lines);
        $('stat-atk').textContent = String(state.board.attackSent);
        $('stat-score').textContent = state.board.score.toLocaleString();
        $('stat-ko').textContent = String(state.board.ko);
        $('hold-box').classList.toggle('locked', state.board.holdUsed);

        if (state.gameMode === 'solo') {
          const mc = $('solo-max-combo');
          const sp = $('solo-speed');
          if (mc) mc.textContent = String(state.board.maxCombo);
          if (sp) sp.textContent = `LV.${state.board.getLevel()}`;
        }

        global.RENDERER.drawMiniPiece($('hold-canvas'), state.board.holdType, state.board.holdUsed);
        global.RENDERER.drawNextQueue($('next-canvas'), state.board.queue);
      }

      renderer.update(rawDt);
      renderer.render(state.board, { hideKoOverlay: state.spectating });
    }

    global.requestAnimationFrame(tickLoop);
  }

  // ---- WIRE CONTROLS & EVENTS ----

  function bindTouchControls() {
    const buttons = document.querySelectorAll('#touch-dock .pad-btn');
    buttons.forEach((btn) => {
      const act = btn.dataset.act;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        audio.unlock();
        try { btn.setPointerCapture(e.pointerId); } catch (err) {}
        INPUT.activePointers.set(e.pointerId, { act, btn });
        btn.classList.add('active');
        startHoldAction(act);
      });

      const release = (e) => {
        const rec = INPUT.activePointers.get(e.pointerId);
        if (!rec) return;
        INPUT.activePointers.delete(e.pointerId);
        rec.btn.classList.remove('active');
        stopHoldAction(rec.act);
      };

      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    });

    // Direct hold tap
    $('hold-box').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      triggerAction('hold');
    });

    // Direct board touch gestures (drag left/right, tap rotate, flick down hard-drop, flick up hold)
    const wrap = $('board-wrap');
    let gId = null;
    let startX = 0, startY = 0, lastStepX = 0, lastStepY = 0;
    let moved = false;
    let startTs = 0;

    wrap.addEventListener('pointerdown', (e) => {
      if (!canControlBoard() || gId !== null) return;
      e.preventDefault();
      audio.unlock();
      gId = e.pointerId;
      startX = lastStepX = e.clientX;
      startY = lastStepY = e.clientY;
      moved = false;
      startTs = performance.now();
      try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
    });

    wrap.addEventListener('pointermove', (e) => {
      if (e.pointerId !== gId || !canControlBoard()) return;
      const cellPx = Math.max(18, renderer.cell);
      const dx = e.clientX - lastStepX;
      const dy = e.clientY - lastStepY;

      if (Math.abs(dx) >= cellPx * 0.85) {
        const steps = Math.trunc(dx / (cellPx * 0.85));
        const dir = steps > 0 ? 1 : -1;
        for (let i = 0; i < Math.abs(steps); i++) state.board.move(dir);
        lastStepX += steps * cellPx * 0.85;
        moved = true;
      }
      if (dy >= cellPx * 1.15 && Math.abs(e.clientY - startY) > Math.abs(e.clientX - startX)) {
        state.board.softDropStep();
        lastStepY = e.clientY;
        moved = true;
      }
    });

    const endGesture = (e) => {
      if (e.pointerId !== gId) return;
      const dt = performance.now() - startTs;
      const totalX = e.clientX - startX;
      const totalY = e.clientY - startY;
      gId = null;
      if (!canControlBoard()) return;

      // Fast downward flick -> Hard drop
      if (dt < 260 && totalY > 54 && Math.abs(totalY) > Math.abs(totalX) * 1.5) {
        state.board.hardDrop();
        return;
      }
      // Fast upward flick -> Hold
      if (dt < 260 && totalY < -48 && Math.abs(totalY) > Math.abs(totalX) * 1.5) {
        state.board.hold();
        return;
      }
      // Clean quick tap -> Rotate CW
      if (!moved && dt < 240 && Math.hypot(totalX, totalY) < 16) {
        state.board.rotate(1);
      }
    };

    wrap.addEventListener('pointerup', endGesture);
    wrap.addEventListener('pointercancel', () => { gId = null; });
  }

  function bindKeyboardControls() {
    const mapKey = (code) => {
      if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
      if (code === 'ArrowRight' || code === 'KeyD') return 'right';
      if (code === 'ArrowDown' || code === 'KeyS') return 'down';
      if (code === 'ArrowUp' || code === 'KeyX' || code === 'KeyW') return 'cw';
      if (code === 'KeyZ' || code === 'ControlLeft' || code === 'ControlRight') return 'ccw';
      if (code === 'Space') return 'hard';
      if (code === 'KeyC' || code === 'ShiftLeft' || code === 'ShiftRight') return 'hold';
      return '';
    };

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
      const act = mapKey(e.code);
      if (!act) return;
      if (state.phase !== 'playing') return;
      e.preventDefault();
      if (e.repeat) return;
      INPUT.activeKeys.add(e.code);
      startHoldAction(act);
    });

    global.addEventListener('keyup', (e) => {
      if (!INPUT.activeKeys.has(e.code)) return;
      INPUT.activeKeys.delete(e.code);
      const act = mapKey(e.code);
      if (act) stopHoldAction(act);
    });

    global.addEventListener('blur', () => {
      resetAllInput();
      if (state.phase === 'playing' && state.gameMode !== 'p2p') {
        openPauseModal('ウィンドウが非アクティブになったため一時停止しました。', false);
      }
    });
  }

  function bindUIEvents() {
    // Profile name & color
    const cycleColor = () => {
      profile.color = (profile.color + 1) % 8;
      saveProfile(profile.name, profile.color);
      syncProfileUI();
      global.NET_API.updateProfile(profile.name, profile.color);
    };
    $('title-color-btn').addEventListener('click', cycleColor);
    $('lobby-color-btn').addEventListener('click', cycleColor);

    $('player-name').addEventListener('change', () => {
      profile.name = global.NET_API.sanitizeName($('player-name').value, 'PLAYER');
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

    // Sound mute toggles
    const toggleMute = () => {
      audio.toggleMute();
      updateMuteIcons();
    };
    $('title-mute-btn').addEventListener('click', toggleMute);
    $('btn-mute').addEventListener('click', toggleMute);

    // Difficulty pills
    document.querySelectorAll('.panel-solo .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cpuDiff = btn.dataset.diff || 'normal';
        document.querySelectorAll('.panel-solo .pill').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });

    // Lobby start speed level pills (host authoritative edit)
    document.querySelectorAll('#lobby-level-pills .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.NET.mode !== 'host') return;
        const lv = Number(btn.dataset.level);
        global.NET_API.sendEdit({ kind: 'rule_level', level: lv });
      });
    });

    // Title buttons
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

    $('btn-cpu').addEventListener('click', () => {
      audio.unlock();
      startOfflineMatch('cpu');
    });

    $('btn-solo').addEventListener('click', () => {
      audio.unlock();
      startOfflineMatch('solo');
    });

    // Lobby buttons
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

    $('invite-btn').addEventListener('click', () => {
      global.QR_API.openQrModal(global.NET.room);
    });

    $('btn-start').addEventListener('click', () => {
      audio.unlock();
      global.NET_API.hostStart();
    });

    $('btn-leave-lobby').addEventListener('click', exitToTitle);

    // Game HUD buttons
    $('btn-pause').addEventListener('click', () => openPauseModal('', false));
    $('btn-resume').addEventListener('click', resumeFromPause);
    $('btn-pause-qr').addEventListener('click', () => global.QR_API.openQrModal(global.NET.room));
    $('btn-exit-match').addEventListener('click', exitToTitle);

    $('btn-emote-toggle').addEventListener('click', () => {
      $('emote-bar').classList.toggle('hidden');
    });

    document.querySelectorAll('.emote-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.emote);
        $('emote-bar').classList.add('hidden');
        audio.emote();
        renderer.addCallout(EMOTES[idx] || '🔥', '', '#ffd633');
        global.NET_API.sendEmote(idx);
      });
    });

    // Result buttons
    $('btn-rematch').addEventListener('click', () => {
      audio.unlock();
      if (state.gameMode === 'p2p') {
        if (global.NET.mode === 'host') global.NET_API.hostStart();
      } else {
        startOfflineMatch(state.gameMode);
      }
    });
    $('btn-result-exit').addEventListener('click', exitToTitle);

    // PeerJS library fail handling (gracefully degrade multiplayer, guide to VS CPU)
    const handlePeerLibFail = () => {
      $('btn-host').disabled = true;
      $('join-go').disabled = true;
      $('qr-scan-btn').disabled = true;
      setStatus('P2P通信ライブラリの読み込みに失敗しました。VS CPU・ソロ練習はそのまま遊べます。', 'error');
    };
    if (global.__peerFail) handlePeerLibFail();
    global.addEventListener('peerfail', handlePeerLibFail, { once: true });

    // ResizeObserver for crisp board sizing across mobile orientations
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (state.phase === 'playing' || state.phase === 'pause' || state.phase === 'result') {
          renderer.resize();
        }
      });
      ro.observe($('board-wrap'));
    }
    global.addEventListener('resize', () => {
      if (state.phase === 'playing' || state.phase === 'pause' || state.phase === 'result') {
        renderer.resize();
      }
    });
  }

  // ---- BOOT ----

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

    // Debug/E2E hook when ?debug=1 is present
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
        api: {
          sendAttack: (lines, holeCol = 4) => {
            if (state.gameMode === 'p2p') {
              const targetId = ensureValidTarget();
              global.NET_API.sendEdit({ kind: 'attack', lines, targetId, holeCol });
            }
          },
          setStartLevel: (lv) => global.NET_API.sendEdit({ kind: 'rule_level', level: lv }),
          triggerTopOut: () => handleLocalTopOut(''),
          getPendingGarbage: () => state.board ? state.board.getPendingGarbageCount() : 0,
          getInviteUrl: () => global.QR_API.makeInviteUrl(global.NET.room),
          getAttacksLogCount: () => state.attacksLog.length,
          skipCountdown: () => { state.countdownMs = 0; renderer.setCountdown(''); },
          getRosterSize: () => global.NET.roster.size,
        },
      };
    }

    // Consume ?join=CODE / #join=CODE once on boot
    global.QR_API.consumeJoinLink();

    global.requestAnimationFrame(tickLoop);
  }

  boot();
})(window);
