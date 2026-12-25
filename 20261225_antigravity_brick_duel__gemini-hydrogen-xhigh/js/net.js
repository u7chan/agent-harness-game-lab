// BRICK DUEL — Host-Authoritative Star-Topology P2P Room Multiplayer (PeerJS/WebRTC)
// Follows peerjs-room-multiplayer protocol:
// - 4-char unambiguous room code (PREFIX-CODE), collision retry on unavailable-id
// - Max 1 Host + 5 Guests (6 total), host-validated init / start / roster / profile / pos (8Hz) / edit / app / bye
// - Late-joiner snapshot + buffered edits, signaling reconnect without dropping DataChannels, 15s ICE grace
(function (global) {
  'use strict';

  const B = global.BREAKOUT;

  const NET_CFG = {
    prefix: 'brickduel26-',
    codeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    codeLen: 4,
    maxGuests: 5,
    sendHz: 8,
    peerOpenTimeoutMs: 10000,
    connectTimeoutMs: 15000,
    joinRetryMax: 2,
    joinRetryDelayMs: 800,
    signalingRetryMaxMs: 8000,
    iceGraceMs: 15000,
    maxBufferedBytes: 65536,
    iceServers: null,
    iceTransportPolicy: null,
    protocolVersion: 1,
  };

  const VALID_EDIT_KINDS = ['cells', 'grid', 'attack', 'wave', 'rule'];
  const VALID_ATK_TYPES = ['garbage', 'fortify', 'narrow'];
  const VALID_EMOTES = ['🔥', '⚡', '😱', '👏', '💪', '👑'];

  const NET = {
    peer: null,
    hostConn: null,
    conns: new Map(),
    mode: 'solo',          // 'solo' | 'host' | 'guest'
    room: '',
    myId: '',
    hostId: '',
    roster: new Map(),     // id -> { id, name, color, host }
    disconnected: false,
    closing: false,
    acc: 0,
    connectTimer: 0,
    joinRetryTimer: 0,
    signalingTimer: 0,
    signalingRetry: 0,
    signalingBlocked: false,
    pending: null,
    pendingMessages: [],
    worldReady: false,
    rateMap: new Map(),
  };

  let APP = null;

  function peerOptions() {
    const q = new URLSearchParams(global.location.search).get('peerserver');
    if (q) {
      const m = /^([^:]+):(\d+)(?:\/(.*))?$/.exec(q);
      if (m) {
        return {
          host: m[1],
          port: Number(m[2]),
          path: '/' + (m[3] || ''),
          secure: false,
          debug: 0,
          config: { iceServers: [] },
        };
      }
    }
    const options = { debug: 0 };
    if (NET_CFG.iceServers) {
      options.config = { iceServers: NET_CFG.iceServers };
      if (NET_CFG.iceTransportPolicy) {
        options.config.iceTransportPolicy = NET_CFG.iceTransportPolicy;
      }
    }
    return options;
  }

  function randomCode() {
    let out = '';
    const chars = NET_CFG.codeChars;
    for (let i = 0; i < NET_CFG.codeLen; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function validCode(raw) {
    const code = String(raw == null ? '' : raw).trim().toUpperCase();
    if (code.length !== NET_CFG.codeLen) return '';
    for (let i = 0; i < code.length; i++) {
      if (NET_CFG.codeChars.indexOf(code[i]) === -1) return '';
    }
    return code;
  }

  function sanitizeName(raw, fallback) {
    const cleaned = String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
      .trim()
      .slice(0, 14);
    return cleaned || fallback || 'PLAYER';
  }

  function clampColor(raw) {
    const n = Number(raw);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(7, Math.floor(n)));
  }

  function rosterArray() {
    return [...NET.roster.values()].map((p) => ({
      id: p.id,
      name: p.name,
      color: clampColor(p.color),
      host: !!p.host,
    }));
  }

  function whenSignalingReady(timeoutMs = 10000) {
    if (typeof global.Peer === 'function') return Promise.resolve();
    if (global.__peerFail) return Promise.reject(new Error('peer_lib_failed'));
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        reject(new Error('peer_lib_timeout'));
      }, timeoutMs);
      const onReady = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const onFail = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('peer_lib_failed'));
      };
      global.addEventListener('peerready', onReady, { once: true });
      global.addEventListener('peerfail', onFail, { once: true });
    });
  }

  function ensurePeerLib() {
    if (typeof global.Peer === 'function') return true;
    if (global.__peerFail) {
      if (APP) APP.onStatus('P2P通信ライブラリの読込に失敗しました。VS CPU / SOLOで遊べます。', 'error');
      return false;
    }
    if (APP) APP.onStatus('通信ライブラリを読み込み中です…');
    return false;
  }

  function isSignalingError(err) {
    const type = err && err.type ? err.type : '';
    return type === 'network' || type === 'server-error' ||
      type === 'socket-error' || type === 'socket-closed';
  }

  function isRetryableJoinError(err) {
    const type = err && err.type ? err.type : '';
    return [
      'timeout', 'peer-unavailable', 'network', 'server-error',
      'socket-error', 'socket-closed', 'webrtc',
      'negotiation-failed', 'connection-closed',
    ].includes(type);
  }

  function clearSignalingRetry() {
    clearTimeout(NET.signalingTimer);
    NET.signalingTimer = 0;
    NET.signalingRetry = 0;
  }

  function scheduleSignalingReconnect(peer) {
    if (!peer || peer !== NET.peer || NET.closing || NET.disconnected ||
        NET.signalingBlocked || peer.destroyed) return;
    if (NET.signalingTimer) return;
    const delay = Math.min(
      1000 * Math.pow(2, NET.signalingRetry),
      NET_CFG.signalingRetryMaxMs
    );
    NET.signalingRetry = Math.min(NET.signalingRetry + 1, 4);
    if (APP) APP.onStatus('シグナリングサーバーへ再接続中…');
    NET.signalingTimer = setTimeout(() => {
      NET.signalingTimer = 0;
      if (peer !== NET.peer || NET.closing || NET.disconnected ||
          NET.signalingBlocked || peer.destroyed) return;
      if (!peer.disconnected) {
        if (peer.open) {
          clearSignalingRetry();
          return;
        }
        scheduleSignalingReconnect(peer);
        return;
      }
      try {
        peer.reconnect();
      } catch (e) {
        scheduleSignalingReconnect(peer);
      }
    }, delay);
  }

  function broadcast(msg, exceptId, lowPriority = false) {
    for (const [id, conn] of NET.conns) {
      if (id === exceptId) continue;
      if (!conn || !conn.open) continue;
      if (lowPriority && conn.dataChannel &&
          conn.dataChannel.bufferedAmount > NET_CFG.maxBufferedBytes) continue;
      try {
        conn.send(msg);
      } catch (e) { /* handled by close listener */ }
    }
  }

  function sendToHost(msg, lowPriority = false) {
    if (NET.hostConn && NET.hostConn.open) {
      const dc = NET.hostConn.dataChannel;
      if (lowPriority && dc && dc.bufferedAmount > NET_CFG.maxBufferedBytes) return;
      try {
        NET.hostConn.send(msg);
      } catch (e) { /* ignore */ }
    }
  }

  function watchIce(conn, onDead) {
    const pc = conn && conn.peerConnection;
    if (!pc || !pc.addEventListener) return;
    let timer = 0;
    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      clearTimeout(timer);
      onDead();
    };
    const check = () => {
      const st = pc.iceConnectionState;
      const cs = pc.connectionState;
      if (st === 'failed' || st === 'closed' || cs === 'failed' || cs === 'closed') {
        fire();
      } else if (st === 'disconnected' || cs === 'disconnected') {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (pc.iceConnectionState === 'disconnected' ||
              pc.iceConnectionState === 'failed' ||
              pc.connectionState === 'disconnected' ||
              pc.connectionState === 'failed') {
            fire();
          }
        }, NET_CFG.iceGraceMs);
      } else {
        clearTimeout(timer);
      }
    };
    pc.addEventListener('iceconnectionstatechange', check);
    pc.addEventListener('connectionstatechange', check);
    check();
  }

  function checkRate(fromId, bucket) {
    const now = performance.now();
    let rec = NET.rateMap.get(fromId);
    if (!rec || now - rec.windowStart > 1000) {
      rec = { posCount: 0, appCount: 0, windowStart: now };
      NET.rateMap.set(fromId, rec);
    }
    if (bucket === 'pos') {
      rec.posCount++;
      return rec.posCount <= 28;
    }
    if (bucket === 'app') {
      rec.appCount++;
      return rec.appCount <= 12;
    }
    return true;
  }

  // ---- VALIDATORS ----
  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function sanitizePos(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (!Number.isFinite(raw.px) || !Number.isFinite(raw.bx) || !Number.isFinite(raw.by)) return null;
    return {
      px: clampNum(raw.px, 0, 1, 0.5),
      bx: clampNum(raw.bx, 0, 1, 0.5),
      by: clampNum(raw.by, 0, 1, 0.7),
      sc: Math.floor(clampNum(raw.sc, 0, 99999999, 0)),
      lv: Math.floor(clampNum(raw.lv, 0, 9, 3)),
      wv: Math.floor(clampNum(raw.wv, 1, 999, 1)),
      cb: Math.floor(clampNum(raw.cb, 0, 999, 0)),
      al: raw.al !== false,
      inc: Math.floor(clampNum(raw.inc, 0, 99, 0)),
      pw: Math.floor(clampNum(raw.pw, 0, 31, 0)),
    };
  }

  function validateEdit(raw, fromId) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = String(raw.kind || '');
    if (!VALID_EDIT_KINDS.includes(kind)) return null;

    if (kind === 'cells') {
      const wave = Math.floor(clampNum(raw.wave, 1, 999, 0));
      if (!wave || !Array.isArray(raw.changes) || raw.changes.length === 0 || raw.changes.length > B.GRID_LEN) {
        return null;
      }
      const clean = [];
      for (const pair of raw.changes) {
        if (!Array.isArray(pair) || pair.length < 2) return null;
        const idx = Number(pair[0]);
        const cell = pair[1];
        if (!Number.isInteger(idx) || idx < 0 || idx >= B.GRID_LEN) return null;
        if (!B.isValidCell(cell)) return null;
        clean.push([idx, cell]);
      }
      return { t: 'edit', kind: 'cells', id: fromId, wave, changes: clean };
    }

    if (kind === 'grid' || kind === 'wave') {
      const wave = Math.floor(clampNum(raw.wave, 1, 999, 0));
      if (!wave || !B.isValidGrid(raw.grid)) return null;
      return { t: 'edit', kind, id: fromId, wave, grid: raw.grid };
    }

    if (kind === 'attack') {
      const targetId = typeof raw.targetId === 'string' ? raw.targetId : '';
      if (!NET.roster.has(targetId) || targetId === fromId) return null;
      const atkType = String(raw.atkType || '');
      if (!VALID_ATK_TYPES.includes(atkType)) return null;
      const amount = Math.floor(clampNum(raw.amount, 1, 3, 1));
      return { t: 'edit', kind: 'attack', id: fromId, targetId, atkType, amount };
    }

    if (kind === 'rule') {
      if (fromId !== NET.myId) return null; // Host only
      const mode = raw.mode === 'blitz' ? 'blitz' : 'survival';
      return { t: 'edit', kind: 'rule', id: fromId, mode };
    }

    return null;
  }

  // ---- HOST ----
  function hostRoom() {
    if (!ensurePeerLib()) return false;
    cleanupNet();
    NET.mode = 'host';
    NET.disconnected = false;
    if (APP) APP.onStatus('部屋を作成しています…');
    openHostPeer(0);
    return true;
  }

  function openHostPeer(attempt) {
    if (NET.peer) {
      try { NET.peer.destroy(); } catch (e) {}
      NET.peer = null;
    }
    const code = randomCode();
    NET.room = code;
    const hostId = NET_CFG.prefix + code;
    let opened = false;
    let openTimer = 0;
    let p = null;

    try {
      p = new global.Peer(hostId, peerOptions());
      NET.peer = p;
    } catch (e) {
      NET.mode = 'solo';
      if (APP) APP.onStatus('通信を開始できませんでした', 'error');
      return;
    }

    openTimer = setTimeout(() => {
      if (opened || NET.peer !== p) return;
      handlePeerError({ type: 'timeout' });
    }, NET_CFG.peerOpenTimeoutMs);

    p.on('open', (id) => {
      if (NET.peer !== p) return;
      clearTimeout(openTimer);
      clearSignalingRetry();
      if (opened) {
        if (APP) APP.onStatus('シグナリングへ再接続しました');
        return;
      }
      opened = true;
      NET.myId = id;
      NET.hostId = id;
      NET.roster.clear();
      const myName = sanitizeName(APP ? APP.name : 'HOST', 'HOST');
      const myColor = clampColor(APP ? APP.color : 0);
      NET.roster.set(id, { id, name: myName, color: myColor, host: true });
      NET.mode = 'host';
      if (APP) {
        APP.onHostReady(code);
        APP.onRoster(rosterArray());
      }
    });

    p.on('connection', (conn) => {
      if (NET.peer !== p) {
        try { conn.close(); } catch (e) {}
        return;
      }
      onHostConnection(conn);
    });

    p.on('error', (err) => {
      if (NET.peer !== p) return;
      if (!opened && err && err.type === 'unavailable-id' && attempt < 3) {
        clearTimeout(openTimer);
        setTimeout(() => {
          if (NET.peer !== p || NET.mode !== 'host') return;
          openHostPeer(attempt + 1);
        }, 400);
        return;
      }
      if (!opened) {
        clearTimeout(openTimer);
        handlePeerError(err);
        return;
      }
      if (err && err.type === 'unavailable-id') {
        NET.signalingBlocked = true;
        clearSignalingRetry();
        if (APP) APP.onStatus('ホストIDを再取得できません。新規参加は一時不可です', 'error');
        return;
      }
      if (isSignalingError(err)) {
        scheduleSignalingReconnect(p);
      }
    });

    p.on('disconnected', () => {
      if (NET.closing || NET.disconnected || NET.peer !== p) return;
      scheduleSignalingReconnect(p);
    });
  }

  function onHostConnection(conn) {
    const phase = APP ? APP.getPhase() : 'title';
    const rejectConn = (reason) => {
      const msg = reason === 'full' ? 'この部屋は満員です（最大6人）' : '現在参加できない状態です';
      if (APP && reason === 'full') APP.onStatus(msg, 'error');
      const sendRejectAndClose = () => {
        try { conn.send({ t: 'reject', reason }); } catch (e) {}
        setTimeout(() => { try { conn.close(); } catch (e) {} }, 60);
      };
      if (conn.open) sendRejectAndClose();
      else {
        conn.on('open', sendRejectAndClose);
        setTimeout(() => { if (!conn.open) try { conn.close(); } catch (e) {} }, 4000);
      }
    };

    if (!['lobby', 'playing', 'pause'].includes(phase)) {
      rejectConn('phase');
      return;
    }
    if (NET.roster.size >= 1 + NET_CFG.maxGuests) {
      rejectConn('full');
      return;
    }

    let added = false;
    const setup = () => {
      if (added) return;
      if (!NET.peer || NET.conns.has(conn.peer) || NET.roster.size >= 1 + NET_CFG.maxGuests) {
        try { conn.close(); } catch (e) {}
        return;
      }
      added = true;

      const meta = conn.metadata || {};
      const id = conn.peer;
      const name = sanitizeName(meta.name, 'GUEST');
      const color = clampColor(meta.color);
      const guestInfo = { id, name, color, host: false };

      NET.conns.set(id, conn);
      NET.roster.set(id, guestInfo);

      watchIce(conn, () => {
        if (NET.conns.get(conn.peer) === conn) removeGuest(conn.peer);
      });

      const started = APP ? APP.isStarted() : false;
      if (APP && APP.onGuestAdded) {
        APP.onGuestAdded(guestInfo, started);
      }

      try {
        conn.send({
          t: 'init',
          v: NET_CFG.protocolVersion,
          room: NET.room,
          hostId: NET.peer.id,
          started,
          roster: rosterArray(),
          snapshot: APP ? APP.snapshot() : {},
        });
      } catch (e) { /* handled by close listener */ }

      if (APP) APP.onRoster(rosterArray());
      broadcast({ t: 'roster', roster: rosterArray() }, id);
      if (started && APP && APP.broadcastPlayerJoin) {
        APP.broadcastPlayerJoin(guestInfo);
      }
      if (APP) APP.onStatus(`${name} が参加しました`);
    };

    if (conn.open) setup();
    else conn.on('open', setup);

    conn.on('data', (data) => onHostData(data, conn.peer));
    conn.on('close', () => {
      if (NET.conns.get(conn.peer) === conn) removeGuest(conn.peer);
    });
    conn.on('error', () => {
      if (NET.conns.get(conn.peer) === conn) removeGuest(conn.peer);
    });
  }

  function onHostData(data, fromId) {
    if (!data || typeof data !== 'object') return;
    if (!NET.roster.has(fromId)) return;

    switch (data.t) {
      case 'pos': {
        if (!checkRate(fromId, 'pos')) return;
        const clean = sanitizePos(data);
        if (!clean) return;
        const msg = { t: 'pos', id: fromId, ...clean };
        if (APP) APP.onMessage(msg, fromId);
        broadcast(msg, fromId, true);
        break;
      }

      case 'edit': {
        const cleanEdit = validateEdit(data, fromId);
        if (!cleanEdit) return;
        if (APP && APP.applyRemoteEdit(cleanEdit, fromId)) {
          broadcast(cleanEdit, fromId);
        }
        break;
      }

      case 'profile': {
        const info = NET.roster.get(fromId);
        if (!info) return;
        info.name = sanitizeName(data.name, info.name);
        info.color = clampColor(data.color);
        const list = rosterArray();
        if (APP) APP.onRoster(list);
        broadcast({ t: 'roster', roster: list });
        break;
      }

      case 'app': {
        if (!checkRate(fromId, 'app')) return;
        const kind = String(data.kind || '');
        if (kind === 'emote') {
          const emote = String(data.emote || '');
          if (!VALID_EMOTES.includes(emote)) return;
          const msg = { t: 'app', kind: 'emote', id: fromId, emote };
          if (APP) APP.onMessage(msg, fromId);
          broadcast(msg, fromId);
        } else if (kind === 'ko') {
          const msg = { t: 'app', kind: 'ko', id: fromId };
          if (APP) APP.onMessage(msg, fromId);
          broadcast(msg, fromId);
        }
        break;
      }

      case 'bye': {
        removeGuest(fromId);
        break;
      }

      default:
        break;
    }
  }

  function hostStart() {
    if (NET.mode !== 'host' || !APP) return false;
    if (APP.getPhase() !== 'lobby') return false;
    const snapshot = APP.prepareStartSnapshot();
    const startMsg = { t: 'start', snapshot };
    broadcast(startMsg);
    APP.start(snapshot);
    return true;
  }

  function removeGuest(id) {
    if (NET.closing) return;
    const info = NET.roster.get(id);
    const conn = NET.conns.get(id);
    if (conn) {
      try { conn.close(); } catch (e) {}
    }
    NET.conns.delete(id);
    NET.roster.delete(id);
    NET.rateMap.delete(id);
    const list = rosterArray();
    if (APP) {
      APP.onRoster(list);
      if (APP.onGuestRemoved) APP.onGuestRemoved(id);
      if (info) APP.onStatus(`${info.name} が退出しました`);
    }
    broadcast({ t: 'roster', roster: list });
  }

  // ---- GUEST ----
  function joinRoom(rawCode, attempt = 0) {
    if (!ensurePeerLib()) return false;
    const code = validCode(rawCode);
    if (!code) {
      if (APP) APP.onStatus('4文字の有効なルームコードを入力してください', 'error');
      return false;
    }
    cleanupNet();
    NET.mode = 'guest';
    NET.room = code;
    NET.disconnected = false;
    if (APP) APP.onStatus(attempt ? `接続を再試行中… (${attempt}/${NET_CFG.joinRetryMax})` : `部屋 ${code} を探しています…`);

    let opened = false;
    let connected = false;
    let joined = false;
    let connectStarted = false;
    let failed = false;
    let p = null;

    const failJoin = (err) => {
      if (failed) return;
      failed = true;
      if (isRetryableJoinError(err) && attempt < NET_CFG.joinRetryMax) {
        retryJoin(code, attempt + 1);
        return;
      }
      handlePeerError(err);
    };

    try {
      p = new global.Peer(undefined, peerOptions());
      NET.peer = p;
    } catch (e) {
      NET.mode = 'solo';
      if (APP) APP.onStatus('通信を開始できませんでした', 'error');
      return false;
    }

    clearTimeout(NET.connectTimer);
    NET.connectTimer = setTimeout(() => {
      if (connected || NET.peer !== p) return;
      failJoin({ type: 'timeout' });
    }, NET_CFG.peerOpenTimeoutMs);

    p.on('open', (id) => {
      if (NET.peer !== p || NET.disconnected || NET.closing) return;
      clearSignalingRetry();
      if (connectStarted) {
        if (connected && APP) APP.onStatus('シグナリングに再接続しました');
        return;
      }
      connectStarted = true;
      opened = true;
      NET.myId = id;
      clearTimeout(NET.connectTimer);
      NET.connectTimer = setTimeout(() => {
        if (connected || NET.peer !== p) return;
        failJoin({ type: 'timeout' });
      }, NET_CFG.connectTimeoutMs);

      let conn = null;
      try {
        conn = p.connect(NET_CFG.prefix + code, {
          reliable: true,
          metadata: {
            name: sanitizeName(APP ? APP.name : 'PLAYER', 'PLAYER'),
            color: clampColor(APP ? APP.color : 0),
          },
        });
      } catch (e) {
        failJoin({ type: 'webrtc' });
        return;
      }

      NET.hostConn = conn;
      conn.on('open', () => {
        if (NET.hostConn !== conn) return;
        connected = true;
        clearTimeout(NET.connectTimer);
        clearSignalingRetry();
        watchIce(conn, () => {
          if (NET.hostConn === conn) onHostLost();
        });
        if (APP) APP.onStatus('接続完了！データ同期中…');
      });

      conn.on('data', (data) => {
        if (data && data.t === 'reject') {
          failed = true;
          const reasonMsg = data.reason === 'full'
            ? 'この部屋は満員です（最大6人）'
            : '現在この部屋には参加できません';
          cleanupNet();
          NET.mode = 'solo';
          if (APP) APP.onStatus(reasonMsg, 'error');
          return;
        }
        if (data && data.t === 'init') joined = true;
        onGuestData(data);
      });
      conn.on('close', () => {
        if (NET.hostConn !== conn) return;
        if (!connected) failJoin({ type: 'webrtc' });
        else if (!joined) {
          cleanupNet();
          NET.mode = 'solo';
          if (APP) APP.onStatus('部屋に入室できませんでした（満員または受付終了）', 'error');
        } else onHostLost();
      });
      conn.on('error', (err) => {
        if (NET.hostConn !== conn) return;
        if (!connected) failJoin(err && err.type ? err : { type: 'webrtc' });
        else if (!joined) {
          cleanupNet();
          NET.mode = 'solo';
          if (APP) APP.onStatus('部屋に入室できませんでした（満員または受付終了）', 'error');
        } else onHostLost();
      });
    });

    p.on('error', (err) => {
      if (NET.peer !== p) return;
      if (!connected) {
        if (!opened || !isSignalingError(err)) {
          clearTimeout(NET.connectTimer);
          failJoin(err);
        } else {
          scheduleSignalingReconnect(p);
        }
        return;
      }
      if (err && err.type === 'unavailable-id') {
        NET.signalingBlocked = true;
        clearSignalingRetry();
        if (APP) APP.onStatus('シグナリングへ再接続できません（対戦は継続）', 'error');
        return;
      }
      if (isSignalingError(err)) {
        scheduleSignalingReconnect(p);
      }
    });

    p.on('disconnected', () => {
      if (NET.disconnected || NET.closing || NET.peer !== p) return;
      scheduleSignalingReconnect(p);
    });

    return true;
  }

  function retryJoin(code, nextAttempt) {
    cleanupNet();
    NET.mode = 'solo';
    if (APP) APP.onStatus(`接続を再試行中… (${nextAttempt}/${NET_CFG.joinRetryMax})`);
    NET.joinRetryTimer = setTimeout(() => {
      NET.joinRetryTimer = 0;
      joinRoom(code, nextAttempt);
    }, NET_CFG.joinRetryDelayMs * nextAttempt);
  }

  function normalizeRosterFromHost(rawList) {
    const out = new Map();
    if (Array.isArray(rawList)) {
      for (const item of rawList.slice(0, 1 + NET_CFG.maxGuests)) {
        if (!item || typeof item.id !== 'string') continue;
        out.set(item.id, {
          id: item.id,
          name: sanitizeName(item.name, 'PLAYER'),
          color: clampColor(item.color),
          host: !!item.host,
        });
      }
    }
    if (NET.myId && !out.has(NET.myId) && APP) {
      out.set(NET.myId, {
        id: NET.myId,
        name: sanitizeName(APP.name, 'PLAYER'),
        color: clampColor(APP.color),
        host: false,
      });
    }
    NET.roster = out;
    return rosterArray();
  }

  function onGuestData(data) {
    if (!data || typeof data !== 'object') return;
    if (NET.disconnected) return;

    if (data.t === 'bye') {
      onHostLost();
      return;
    }

    if (data.t === 'init') {
      if (data.v != null && data.v !== NET_CFG.protocolVersion) {
        if (APP) APP.onStatus('アプリのバージョンが一致しません。ページを更新してください', 'error');
        cleanupNet();
        NET.mode = 'solo';
        return;
      }
      NET.room = data.room || NET.room;
      NET.hostId = data.hostId || '';
      NET.myId = NET.peer ? NET.peer.id : NET.myId;
      clearTimeout(NET.connectTimer);
      const rosterList = normalizeRosterFromHost(data.roster);
      if (APP) APP.onRoster(rosterList);

      if (data.started) {
        NET.worldReady = false;
        NET.pendingMessages = [];
        if (APP) APP.start(data.snapshot || {}, true);
      } else {
        NET.pending = data.snapshot || {};
        if (APP) APP.onLobby(NET.pending);
      }
      return;
    }

    if (data.t === 'start') {
      const snap = data.snapshot || NET.pending || {};
      NET.worldReady = false;
      NET.pendingMessages = [];
      if (APP) APP.start(snap);
      return;
    }

    if (data.t === 'roster') {
      const list = normalizeRosterFromHost(data.roster);
      if (APP) APP.onRoster(list);
      return;
    }

    if (APP && APP.isStarted() && !NET.worldReady) {
      if (data.t === 'edit' || data.t === 'app') {
        if (NET.pendingMessages.length < 120) NET.pendingMessages.push(data);
      }
      return;
    }

    if (APP) APP.onMessage(data, data.id || NET.hostId);
  }

  function markWorldReady() {
    NET.worldReady = true;
    const queued = NET.pendingMessages;
    NET.pendingMessages = [];
    for (const msg of queued) {
      if (APP) APP.onMessage(msg, msg.id || NET.hostId);
    }
  }

  // ---- OUTGOING API ----
  function sendPos(posObj) {
    if (NET.mode === 'solo' || NET.disconnected || !NET.worldReady) return;
    const clean = sanitizePos(posObj);
    if (!clean) return;
    if (NET.mode === 'host') {
      broadcast({ t: 'pos', id: NET.myId, ...clean }, undefined, true);
    } else {
      sendToHost({ t: 'pos', ...clean }, true);
    }
  }

  function sendEdit(editObj) {
    if (NET.mode === 'solo' || NET.disconnected) return;
    if (NET.mode === 'host') {
      const clean = validateEdit(editObj, NET.myId);
      if (!clean) return;
      if (APP && APP.applyLocalHostEdit) APP.applyLocalHostEdit(clean);
      broadcast(clean);
    } else {
      sendToHost({ t: 'edit', ...editObj }, false);
    }
  }

  function sendApp(appObj) {
    if (NET.mode === 'solo' || NET.disconnected) return;
    if (NET.mode === 'host') {
      broadcast({ t: 'app', id: NET.myId, ...appObj }, undefined, false);
    } else {
      sendToHost({ t: 'app', ...appObj }, false);
    }
  }

  function updateProfile(name, color) {
    const cleanName = sanitizeName(name, 'PLAYER');
    const cleanColor = clampColor(color);
    if (APP) {
      APP.name = cleanName;
      APP.color = cleanColor;
    }
    if (NET.mode === 'host' && NET.roster.has(NET.myId)) {
      const me = NET.roster.get(NET.myId);
      me.name = cleanName;
      me.color = cleanColor;
      const list = rosterArray();
      if (APP) APP.onRoster(list);
      broadcast({ t: 'roster', roster: list });
    } else if (NET.mode === 'guest') {
      sendToHost({ t: 'profile', name: cleanName, color: cleanColor }, false);
    }
  }

  function onHostLost() {
    if (NET.disconnected || NET.closing) return;
    NET.disconnected = true;
    clearTimeout(NET.connectTimer);
    clearSignalingRetry();
    if (APP) APP.onHostLost();
  }

  function cleanupNet() {
    if (NET.closing) return;
    NET.closing = true;
    if (NET.mode === 'host' && NET.peer) {
      try { broadcast({ t: 'bye' }); } catch (e) {}
    } else if (NET.mode === 'guest' && NET.hostConn && NET.hostConn.open) {
      try { NET.hostConn.send({ t: 'bye' }); } catch (e) {}
    }
    clearTimeout(NET.connectTimer);
    clearTimeout(NET.joinRetryTimer);
    NET.connectTimer = 0;
    NET.joinRetryTimer = 0;
    clearSignalingRetry();

    const conns = [...NET.conns.values()];
    NET.conns.clear();
    for (const conn of conns) {
      try { conn.close(); } catch (e) {}
    }
    const hostConn = NET.hostConn;
    NET.hostConn = null;
    if (hostConn) {
      try { hostConn.close(); } catch (e) {}
    }
    const peer = NET.peer;
    NET.peer = null;
    if (peer) {
      try { peer.destroy(); } catch (e) {}
    }
    NET.roster.clear();
    NET.rateMap.clear();
    NET.pending = null;
    NET.pendingMessages = [];
    NET.worldReady = false;
    NET.hostId = '';
    NET.myId = '';
    NET.room = '';
    NET.signalingBlocked = false;
    NET.closing = false;
  }

  function handlePeerError(err) {
    const type = err && err.type ? err.type : '';
    const msg =
      type === 'peer-unavailable' ? 'そのコードの部屋が見つかりません' :
      type === 'unavailable-id' ? '部屋コードが重複しました。もう一度お試しください' :
      type === 'network' || type === 'server-error' ||
      type === 'socket-error' || type === 'socket-closed'
        ? 'シグナリングサーバーに接続できません。通信環境をご確認ください' :
      type === 'timeout' ? '応答がありません。コードと接続をご確認ください' :
      type === 'browser-incompatible' ? 'このブラウザはP2P通信に非対応です' :
      type === 'webrtc' || type === 'negotiation-failed' ||
      type === 'connection-closed'
        ? 'P2P接続に失敗しました。通信環境をご確認ください' :
      '通信に失敗しました';
    cleanupNet();
    NET.mode = 'solo';
    if (APP) APP.onStatus(msg, 'error');
  }

  function init(appHooks) {
    APP = appHooks;
  }

  const onUnload = () => {
    if (NET.mode !== 'solo') cleanupNet();
  };
  global.addEventListener('pagehide', onUnload);
  global.addEventListener('beforeunload', onUnload);

  global.NET_API = {
    NET_CFG,
    NET,
    init,
    peerOptions,
    validCode,
    sanitizeName,
    clampColor,
    rosterArray,
    whenSignalingReady,
    ensurePeerLib,
    hostRoom,
    joinRoom,
    hostStart,
    cleanupNet,
    markWorldReady,
    sendPos,
    sendEdit,
    sendApp,
    updateProfile,
    broadcast,
    VALID_EMOTES,
    VALID_ATK_TYPES,
  };
})(window);
