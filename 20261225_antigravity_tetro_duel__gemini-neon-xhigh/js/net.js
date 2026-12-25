// Host-authoritative Star-Topology P2P Room Networking via PeerJS/WebRTC.
// Implements the peerjs-room-multiplayer protocol:
// - Host 1 + Guests max 5, 4-char unambiguous room code (PREFIX-CODE)
// - init (full snapshot for lobby & late join), start (identical seed), roster, profile,
//   pos (8Hz low-priority with backpressure drop), edit (host-validated), app, bye
// - Signaling reconnect without dropping active DataChannels, ICE 15s grace window
(function (global) {
  'use strict';

  const NET_CFG = {
    prefix: 'tetroduel26-',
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
    iceServers: null,          // Optional custom STUN/TURN array for production
    iceTransportPolicy: null,  // Optional 'relay' when iceServers is configured
    protocolVersion: 1,
  };

  const NET = {
    peer: null,
    hostConn: null,        // Guest -> Host DataConnection
    conns: new Map(),      // Host -> Map<guestId, DataConnection>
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
    rateMap: new Map(),    // guestId -> { posCount, appCount, windowStart }
    seq: 0,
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
    return cleaned || fallback || 'プレイヤー';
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
      if (APP) APP.onStatus('P2P通信ライブラリの読み込みに失敗しました。VS CPUで遊べます。', 'error');
      return false;
    }
    if (APP) APP.onStatus('通信ライブラリを読み込み中…');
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
    if (APP) APP.onStatus('シグナリングへ再接続中…');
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
      return rec.appCount <= 10;
    }
    return true;
  }

  function sanitizePosPayload(data) {
    if (!data || typeof data !== 'object') return null;
    const b = global.TETRIS.sanitizeBoardString(data.b);
    if (!b) return null;
    const a = data.a ? global.TETRIS.sanitizeActivePiece(data.a) : null;
    const s = Number(data.s);
    const l = Number(data.l);
    const g = Number(data.g);
    const k = Number(data.k);
    const c = Number(data.c);
    const as = Number(data.as || 0);
    if (![s, l, g, k, c, as].every((n) => Number.isFinite(n))) return null;
    return {
      t: 'pos',
      b,
      a,
      s: Math.max(0, Math.min(99999999, Math.floor(s))),
      l: Math.max(0, Math.min(99999, Math.floor(l))),
      g: Math.max(0, Math.min(40, Math.floor(g))),
      k: Math.max(0, Math.min(999, Math.floor(k))),
      al: !!data.al,
      c: Math.max(0, Math.min(99, Math.floor(c))),
      as: Math.max(0, Math.min(99999, Math.floor(as))),
    };
  }

  function handlePeerError(err) {
    const type = err && err.type ? err.type : '';
    const msg =
      type === 'peer-unavailable' ? 'そのコードの部屋が見つかりません' :
      type === 'unavailable-id' ? '部屋コードが衝突しました。もう一度お試しください' :
      type === 'network' || type === 'server-error' ||
      type === 'socket-error' || type === 'socket-closed'
        ? 'シグナリングサーバーに接続できません。通信環境を確認してください' :
      type === 'timeout' ? '応答がありません。コードと通信環境を確認してください' :
      type === 'browser-incompatible' ? 'このブラウザはP2P通信に対応していません' :
      type === 'webrtc' || type === 'negotiation-failed' ||
      type === 'connection-closed'
        ? 'P2P接続に失敗しました。通信環境やTURN設定を確認してください' :
      '通信に失敗しました';
    cleanupNet();
    NET.mode = 'solo';
    if (APP) APP.onStatus(msg, 'error');
  }

  // ---- HOST ----

  function hostRoom() {
    if (!ensurePeerLib()) {
      if (!global.__peerFail) {
        whenSignalingReady().then(() => hostRoom()).catch(() => {
          if (APP) APP.onStatus('P2P通信ライブラリの読み込みに失敗しました。VS CPUで遊べます。', 'error');
        });
      }
      return;
    }
    cleanupNet();
    NET.mode = 'host';
    NET.disconnected = false;
    NET.worldReady = false;
    if (APP) APP.onStatus('部屋を作成中…');
    openHostPeer(0);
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
        if (APP) APP.onStatus('シグナリングに再接続しました');
        return;
      }
      opened = true;
      NET.myId = id;
      NET.hostId = id;
      NET.roster.clear();
      NET.roster.set(id, {
        id,
        name: sanitizeName(APP && APP.name, 'ホスト'),
        color: clampColor(APP && APP.color),
        host: true,
      });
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
        if (APP) APP.onStatus('シグナリングIDを再取得できません。新規参加は一時不可', 'error');
        return;
      }
      if (isSignalingError(err)) scheduleSignalingReconnect(p);
    });

    p.on('disconnected', () => {
      if (NET.peer !== p || NET.closing || NET.disconnected) return;
      scheduleSignalingReconnect(p);
    });
  }

  function onHostConnection(conn) {
    const phase = APP ? APP.getPhase() : 'title';
    if (!['lobby', 'playing', 'pause', 'result'].includes(phase)) {
      try { conn.close(); } catch (e) {}
      return;
    }
    if (NET.roster.size >= 1 + NET_CFG.maxGuests) {
      try { conn.close(); } catch (e) {}
      if (APP) APP.onStatus('この部屋は満員です', 'error');
      return;
    }

    let added = false;
    const setup = () => {
      if (added) return;
      if (!NET.peer || NET.closing || NET.conns.has(conn.peer)) return;
      if (NET.roster.size >= 1 + NET_CFG.maxGuests) {
        try { conn.close(); } catch (e) {}
        if (APP) APP.onStatus('この部屋は満員です', 'error');
        return;
      }
      added = true;

      const meta = (conn.metadata && typeof conn.metadata === 'object') ? conn.metadata : {};
      const id = conn.peer;
      const name = sanitizeName(meta.name, 'ゲスト');
      const color = clampColor(meta.color);
      NET.conns.set(id, conn);
      NET.roster.set(id, { id, name, color, host: false });

      watchIce(conn, () => {
        if (NET.conns.get(id) === conn) removeGuest(id);
      });

      const started = APP ? APP.isStarted() : false;
      const snap = APP ? APP.snapshot() : {};
      try {
        conn.send({
          t: 'init',
          v: NET_CFG.protocolVersion,
          room: NET.room,
          hostId: NET.peer.id,
          started,
          roster: rosterArray(),
          snapshot: snap,
        });
      } catch (e) { /* close handler will clean up */ }

      const list = rosterArray();
      if (APP) APP.onRoster(list);
      broadcast({ t: 'roster', roster: list });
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
        const clean = sanitizePosPayload(data);
        if (!clean) return;
        const relay = { ...clean, id: fromId };
        if (APP) APP.onMessage(relay, fromId);
        broadcast(relay, fromId, true);
        break;
      }
      case 'edit': {
        if (!APP) return;
        const normalized = APP.applyRemoteEdit(data, fromId);
        if (normalized) {
          broadcast({ t: 'edit', ...normalized }, normalized.excludeSender ? fromId : undefined);
        }
        break;
      }
      case 'profile': {
        const entry = NET.roster.get(fromId);
        if (!entry) return;
        entry.name = sanitizeName(data.name, entry.name);
        if (data.color !== undefined) entry.color = clampColor(data.color);
        const list = rosterArray();
        if (APP) APP.onRoster(list);
        broadcast({ t: 'roster', roster: list });
        break;
      }
      case 'app': {
        if (!checkRate(fromId, 'app')) return;
        if (data.kind === 'emote') {
          const idx = Number(data.emote);
          if (!Number.isInteger(idx) || idx < 0 || idx > 5) return;
          const msg = { t: 'app', kind: 'emote', emote: idx, id: fromId };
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
        // Unknown message type rejected
        break;
    }
  }

  function hostStart() {
    if (NET.mode !== 'host' || !APP) return false;
    const phase = APP.getPhase();
    if (phase !== 'lobby' && phase !== 'result') return false;
    const snapshot = APP.prepareMatchSnapshot();
    const startMsg = { t: 'start', snapshot };
    broadcast(startMsg);
    APP.start(snapshot, { lateJoin: false });
    return true;
  }

  function hostBroadcastEdit(normalizedPayload, exceptId) {
    if (NET.mode !== 'host') return;
    broadcast({ t: 'edit', ...normalizedPayload }, exceptId);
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
    if (APP && APP.onGuestLeft) APP.onGuestLeft(id);
    const list = rosterArray();
    broadcast({ t: 'roster', roster: list });
    if (APP) APP.onRoster(list);
    if (info && APP) APP.onStatus(`${info.name} が退出しました`);
  }

  // ---- GUEST ----

  function joinRoom(rawCode, attempt = 0) {
    const code = validCode(rawCode);
    if (!code) {
      if (APP) APP.onStatus('4文字の有効なルームコードを入力してください', 'error');
      return;
    }
    if (!ensurePeerLib()) {
      if (!global.__peerFail) {
        whenSignalingReady().then(() => joinRoom(code, attempt)).catch(() => {
          if (APP) APP.onStatus('P2P通信ライブラリの読み込みに失敗しました。VS CPUで遊べます。', 'error');
        });
      }
      return;
    }

    cleanupNet();
    NET.mode = 'guest';
    NET.room = code;
    NET.disconnected = false;
    NET.worldReady = false;
    NET.pendingMessages = [];
    if (APP) APP.onStatus(attempt ? `接続を再試行しています… (${attempt + 1}/${NET_CFG.joinRetryMax + 1})` : `部屋 ${code} を探しています…`);

    let opened = false;
    let connected = false;
    let connectStarted = false;
    let failed = false;
    let p = null;

    const failJoin = (err) => {
      if (failed) return;
      failed = true;
      clearTimeout(NET.connectTimer);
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
      return;
    }

    clearTimeout(NET.connectTimer);
    NET.connectTimer = setTimeout(() => {
      if (connected || NET.peer !== p) return;
      failJoin({ type: 'timeout' });
    }, NET_CFG.peerOpenTimeoutMs);

    p.on('open', (id) => {
      if (NET.peer !== p || NET.disconnected || NET.closing) return;
      clearSignalingRetry();
      NET.myId = id;
      if (connectStarted) {
        if (connected && APP) APP.onStatus('シグナリングに再接続しました');
        return;
      }
      connectStarted = true;
      opened = true;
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
            name: sanitizeName(APP && APP.name, 'ゲスト'),
            color: clampColor(APP && APP.color),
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
        if (APP) APP.onStatus('接続しました。部屋情報を同期中…');
      });

      conn.on('data', (data) => onGuestData(data));

      conn.on('close', () => {
        if (NET.hostConn !== conn) return;
        if (!connected) failJoin({ type: 'webrtc' });
        else onHostLost();
      });

      conn.on('error', (err) => {
        if (NET.hostConn !== conn) return;
        if (!connected) failJoin(err && err.type ? err : { type: 'webrtc' });
        else onHostLost();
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
        if (APP) APP.onStatus('シグナリングに再接続できません。進行中の対戦は継続します', 'error');
        return;
      }
      if (isSignalingError(err)) scheduleSignalingReconnect(p);
    });

    p.on('disconnected', () => {
      if (NET.peer !== p || NET.disconnected || NET.closing) return;
      scheduleSignalingReconnect(p);
    });
  }

  function retryJoin(code, nextAttempt) {
    cleanupNet();
    NET.mode = 'solo';
    if (APP) APP.onStatus(`接続を再試行しています… (${nextAttempt + 1}/${NET_CFG.joinRetryMax + 1})`);
    NET.joinRetryTimer = setTimeout(() => {
      NET.joinRetryTimer = 0;
      joinRoom(code, nextAttempt);
    }, NET_CFG.joinRetryDelayMs * nextAttempt);
  }

  function applyRosterFromHost(rawList) {
    NET.roster.clear();
    if (Array.isArray(rawList)) {
      for (const item of rawList.slice(0, 1 + NET_CFG.maxGuests)) {
        if (!item || typeof item.id !== 'string' || !item.id) continue;
        NET.roster.set(item.id, {
          id: item.id,
          name: sanitizeName(item.name, item.host ? 'ホスト' : 'ゲスト'),
          color: clampColor(item.color),
          host: !!item.host,
        });
      }
    }
    if (NET.myId && !NET.roster.has(NET.myId)) {
      NET.roster.set(NET.myId, {
        id: NET.myId,
        name: sanitizeName(APP && APP.name, 'ゲスト'),
        color: clampColor(APP && APP.color),
        host: false,
      });
    }
    if (APP) APP.onRoster(rosterArray());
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
        cleanupNet();
        NET.mode = 'solo';
        if (APP) APP.onStatus('アプリのバージョンが異なります。ページを更新してください', 'error');
        return;
      }
      NET.room = validCode(data.room) || NET.room;
      NET.hostId = typeof data.hostId === 'string' ? data.hostId : '';
      NET.myId = NET.peer ? NET.peer.id : NET.myId;
      clearTimeout(NET.connectTimer);
      applyRosterFromHost(data.roster || []);

      if (data.started) {
        if (APP) APP.start(data.snapshot || {}, { lateJoin: true });
      } else {
        NET.pending = data.snapshot || {};
        if (APP) APP.onLobby(NET.pending);
      }
      flushPendingMessages();
      return;
    }

    if (data.t === 'start') {
      if (APP) APP.start(data.snapshot || NET.pending || {}, { lateJoin: false });
      flushPendingMessages();
      return;
    }

    if (data.t === 'roster') {
      applyRosterFromHost(data.roster || []);
      return;
    }

    if (data.t === 'pos') {
      const clean = sanitizePosPayload(data);
      if (!clean) return;
      const msg = { ...clean, id: typeof data.id === 'string' ? data.id : NET.hostId };
      if (!NET.worldReady && APP && APP.isStarted()) {
        NET.pendingMessages.push({ msg, fromId: msg.id });
        return;
      }
      if (APP) APP.onMessage(msg, msg.id);
      return;
    }

    if (data.t === 'edit' || data.t === 'app') {
      const fromId = typeof data.id === 'string' ? data.id : NET.hostId;
      if (!NET.worldReady && APP && APP.isStarted()) {
        NET.pendingMessages.push({ msg: data, fromId });
        return;
      }
      if (APP) APP.onMessage(data, fromId);
    }
  }

  function flushPendingMessages() {
    if (!NET.worldReady || !NET.pendingMessages.length || !APP) return;
    const queued = NET.pendingMessages.splice(0, NET.pendingMessages.length);
    for (const item of queued) {
      APP.onMessage(item.msg, item.fromId);
    }
  }

  // ---- COMMON SEND / PROFILE / EMOTE / LIFECYCLE ----

  function sendPos(posPayload) {
    if (NET.mode === 'solo' || NET.disconnected) return;
    const msg = { t: 'pos', ...posPayload };
    if (NET.mode === 'host') {
      broadcast({ ...msg, id: NET.myId }, undefined, true);
    } else {
      sendToHost(msg, true);
    }
  }

  function sendEdit(editPayload) {
    if (NET.mode === 'solo' || NET.disconnected) return;
    if (NET.mode === 'host') {
      if (!APP) return;
      const normalized = APP.applyRemoteEdit(editPayload, NET.myId);
      if (normalized) {
        broadcast({ t: 'edit', ...normalized });
      }
    } else {
      sendToHost({ t: 'edit', ...editPayload }, false);
    }
  }

  function sendEmote(emoteIndex) {
    if (NET.mode === 'solo' || NET.disconnected) return;
    const idx = Math.max(0, Math.min(5, Math.floor(emoteIndex)));
    if (NET.mode === 'host') {
      broadcast({ t: 'app', kind: 'emote', emote: idx, id: NET.myId });
    } else {
      sendToHost({ t: 'app', kind: 'emote', emote: idx }, false);
    }
  }

  function updateProfile(name, color) {
    const cleanName = sanitizeName(name, APP && APP.name);
    const cleanColor = clampColor(color);
    if (APP) {
      APP.name = cleanName;
      APP.color = cleanColor;
    }
    if (NET.mode === 'host' && NET.myId) {
      const entry = NET.roster.get(NET.myId);
      if (entry) {
        entry.name = cleanName;
        entry.color = cleanColor;
        const list = rosterArray();
        if (APP) APP.onRoster(list);
        broadcast({ t: 'roster', roster: list });
      }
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
    NET.pendingMessages = [];
    NET.pending = null;
    NET.hostId = '';
    NET.room = '';
    NET.myId = '';
    NET.worldReady = false;
    NET.signalingBlocked = false;
    NET.closing = false;
  }

  function init(appHooks) {
    APP = appHooks;
    const teardown = () => {
      if (NET.mode !== 'solo' && NET.peer) {
        cleanupNet();
      }
    };
    global.addEventListener('pagehide', teardown);
    global.addEventListener('beforeunload', teardown);
  }

  global.NET_CFG = NET_CFG;
  global.NET = NET;
  global.NET_API = {
    init,
    peerOptions,
    randomCode,
    validCode,
    sanitizeName,
    clampColor,
    rosterArray,
    whenSignalingReady,
    ensurePeerLib,
    hostRoom,
    hostStart,
    hostBroadcastEdit,
    joinRoom,
    sendPos,
    sendEdit,
    sendEmote,
    updateProfile,
    flushPendingMessages,
    cleanupNet,
  };
})(window);
