/* SKYFALL COLISEUM — PeerJS room networking.
   Host-authoritative star topology: host 1 + guests up to 5. Guests send
   inputs; host simulates the match and broadcasts state + events. */
(function () {
  'use strict';

  const NET_CFG = {
    prefix: 'skyfall-colosseum-v1-',
    codeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    codeLen: 4,
    maxGuests: 5,
    sendHz: 10,
    inputHz: 20,
    peerOpenTimeoutMs: 10000,
    connectTimeoutMs: 15000,
    joinRetryMax: 2,
    joinRetryDelayMs: 800,
    signalingRetryMaxMs: 8000,
    iceGraceMs: 15000,
    maxBufferedBytes: 65536,
    inputBufferedBytes: 16384,
    iceServers: null,
    iceTransportPolicy: null,
    preferSameOrigin: false,
    protocolVersion: 1,
  };

  const NET = {
    peer: null,
    hostConn: null,
    conns: new Map(),
    mode: 'solo',           // 'solo' | 'host' | 'guest'
    room: '',
    myId: '',
    hostId: '',
    roster: new Map(),
    disconnected: false,
    closing: false,
    connecting: false,
    acc: 0,
    inAcc: 0,
    connectTimer: 0,
    joinRetryTimer: 0,
    signalingTimer: 0,
    signalingRetry: 0,
    signalingBlocked: false,
    rate: new Map(),
    sameOrigin: false,
    signalChecked: false,
    signalCheck: null,
    fallbackTried: false,
  };

  function APP() { return window.APP || {}; }

  // Decide where signaling lives. This static build has no same-origin
  // signaling server, so it uses the default PeerJS cloud options.
  // ?peerserver=host:port overrides them for a custom local server.
  function detectSignaling() {
    if (NET.signalCheck) return NET.signalCheck;
    NET.signalCheck = (async () => {
      try {
        if (!NET_CFG.preferSameOrigin) return false;
        if (new URLSearchParams(location.search).get('peerserver')) return false;
        if (location.protocol === 'file:' || typeof fetch !== 'function') return false;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1800);
        const res = await fetch(location.origin + '/signaling/peerjs/id?probe=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const text = (await res.text()).trim();
          if (text && text.length <= 80) { NET.sameOrigin = true; return true; }
        }
      } catch (e) { /* fall back to public PeerJS cloud */ }
      return false;
    })().then((ok) => {
      NET.signalChecked = true;
      NET.sameOrigin = !!ok;
      return ok;
    }, () => {
      NET.signalChecked = true;
      NET.sameOrigin = false;
      return false;
    });
    return NET.signalCheck;
  }

  function peerOptions() {
    // Explicit local / custom PeerServer: ?peerserver=127.0.0.1:19000
    const q = new URLSearchParams(location.search).get('peerserver');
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
    if (NET.sameOrigin) {
      // Same-origin signaling on our own server; keep PeerJS default STUN/TURN.
      options.host = location.hostname || 'localhost';
      options.port = location.port ? Number(location.port) : (location.protocol === 'https:' ? 443 : 80);
      options.path = '/signaling/';
      options.secure = location.protocol === 'https:';
      options.key = 'peerjs';
    }
    if (NET_CFG.iceServers) {
      options.config = { iceServers: NET_CFG.iceServers };
      if (NET_CFG.iceTransportPolicy) options.config.iceTransportPolicy = NET_CFG.iceTransportPolicy;
    }
    return options;
  }

  // If same-origin signaling was detected over HTTP but the WebSocket path is
  // blocked (e.g. a proxy that drops upgrades), try the public PeerJS cloud once.
  function fallbackFromSameOrigin(retryFn) {
    if (!NET.sameOrigin || NET.fallbackTried) return false;
    NET.fallbackTried = true;
    NET.sameOrigin = false;
    NET.signalChecked = true;
    APP().onNetStatus && APP().onNetStatus('別の接続先で再試行している…');
    if (typeof retryFn === 'function') setTimeout(retryFn, 60);
    return true;
  }

  function ensurePeerLib() {
    if (typeof window.Peer === 'function') return true;
    if (typeof APP().onJoinError === 'function') {
      APP().onJoinError('通信ライブラリを読み込めなかった。ソロプレイは遊べるよ。');
    }
    return false;
  }

  async function whenSignalingReady() {
    await detectSignaling();
    if (typeof window.Peer !== 'function') throw new Error('PeerJS is not available');
  }

  function sanitizeName(raw) {
    const s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 10);
    return s || '騎士';
  }

  function randomCode() {
    let out = '';
    const chars = NET_CFG.codeChars;
    for (let i = 0; i < NET_CFG.codeLen; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function validCode(raw) {
    const code = String(raw || '').trim().toUpperCase();
    if (code.length !== NET_CFG.codeLen) return '';
    for (const ch of code) if (!NET_CFG.codeChars.includes(ch)) return '';
    return code;
  }

  function clearSignalingRetry() {
    clearTimeout(NET.signalingTimer);
    NET.signalingTimer = 0;
    NET.signalingRetry = 0;
  }

  function rosterArray() {
    return [...NET.roster.values()].map((p) => ({ id: p.id, name: p.name, color: p.color || 0, host: !!p.host }));
  }

  function isSignalingError(err) {
    const type = err && err.type ? err.type : '';
    return type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed';
  }

  function isRetryableJoinError(err) {
    const type = err && err.type ? err.type : '';
    return ['timeout', 'peer-unavailable', 'network', 'server-error', 'socket-error', 'socket-closed', 'webrtc',
      'negotiation-failed', 'connection-closed'].includes(type);
  }

  function broadcast(msg, exceptId, lowPriority) {
    for (const [id, conn] of NET.conns) {
      if (id === exceptId) continue;
      if (!conn || !conn.open) continue;
      if (lowPriority && conn.dataChannel && conn.dataChannel.bufferedAmount > NET_CFG.maxBufferedBytes) continue;
      try { conn.send(msg); } catch (e) { /* close handler cleans up */ }
    }
  }

  function sendToHost(msg, lowPriority) {
    if (NET.hostConn && NET.hostConn.open) {
      const dc = NET.hostConn.dataChannel;
      if (lowPriority && dc && dc.bufferedAmount > NET_CFG.inputBufferedBytes) return;
      try { NET.hostConn.send(msg); } catch (e) { /* ignore */ }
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
      if (st === 'failed' || st === 'closed' || cs === 'failed' || cs === 'closed') fire();
      else if (st === 'disconnected' || cs === 'disconnected') {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed' ||
              pc.connectionState === 'disconnected' || pc.connectionState === 'failed') fire();
        }, NET_CFG.iceGraceMs);
      } else {
        clearTimeout(timer);
      }
    };
    pc.addEventListener('iceconnectionstatechange', check);
    pc.addEventListener('connectionstatechange', check);
    check();
  }

  function scheduleSignalingReconnect(peer) {
    if (!peer || peer !== NET.peer || NET.closing || NET.disconnected || NET.signalingBlocked || peer.destroyed) return;
    if (NET.signalingTimer) return;
    const delay = Math.min(1000 * Math.pow(2, NET.signalingRetry), NET_CFG.signalingRetryMaxMs);
    NET.signalingRetry = Math.min(NET.signalingRetry + 1, 4);
    APP().onNetStatus && APP().onNetStatus('シグナリングに再接続中…');
    NET.signalingTimer = setTimeout(() => {
      NET.signalingTimer = 0;
      if (peer !== NET.peer || NET.closing || NET.disconnected || NET.signalingBlocked || peer.destroyed) return;
      if (!peer.disconnected) { scheduleSignalingReconnect(peer); return; }
      try { peer.reconnect(); } catch (e) { scheduleSignalingReconnect(peer); }
    }, delay);
  }

  // ------------------------------------------------------------------ host
  function createRoom() {
    if (!ensurePeerLib()) return false;
    cleanupNet();
    NET.mode = 'host';
    NET.disconnected = false;
    NET.connecting = true;
    APP().onNetStatus && APP().onNetStatus('部屋を開いている…');
    openHostPeer(0);
    return true;
  }

  function openHostPeer(attempt) {
    if (NET.peer) { try { NET.peer.destroy(); } catch (e) {} NET.peer = null; }
    const code = randomCode();
    NET.room = code;
    const hostId = NET_CFG.prefix + code;
    let opened = false;
    let openTimer = 0;
    let p = null;

    try {
      p = new window.Peer(hostId, peerOptions());
      NET.peer = p;
    } catch (e) {
      NET.mode = 'solo';
      NET.connecting = false;
      APP().onJoinError && APP().onJoinError('通信を開始できなかった。ソロで遊んでね。');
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
        APP().onNetStatus && APP().onNetStatus('シグナリングに再接続した');
        return;
      }
      opened = true;
      NET.connecting = false;
      NET.myId = id;
      NET.hostId = id;
      NET.roster.clear();
      NET.roster.set(id, { id: id, name: sanitizeName(APP().name || '蒼騎'), color: 0, host: true });
      NET.mode = 'host';
      if (typeof APP().onHostReady === 'function') APP().onHostReady(code, rosterArray());
    });

    p.on('connection', (conn) => {
      if (NET.peer !== p) { try { conn.close(); } catch (e) {} return; }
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
        if ((isSignalingError(err) || err.type === 'server-error' || err.type === 'socket-error') &&
            fallbackFromSameOrigin(() => {
              if (NET.mode !== 'host') return;
              cleanupNet();
              NET.mode = 'host';
              NET.connecting = true;
              openHostPeer(0);
            })) return;
        handlePeerError(err);
        return;
      }
      if (err && err.type === 'unavailable-id') {
        NET.signalingBlocked = true;
        clearSignalingRetry();
        APP().onNetStatus && APP().onNetStatus('シグナリングIDを再取得できない。新規参加は一時不可', 'error');
        return;
      }
      if (isSignalingError(err)) scheduleSignalingReconnect(p);
    });

    p.on('disconnected', () => {
      if (NET.mode === 'host') scheduleSignalingReconnect(p);
    });
  }

  function rejectConnection(conn, reason) {
    try { conn.send({ t: 'reject', reason: reason }); } catch (e) {}
    setTimeout(() => { try { conn.close(); } catch (e) {} }, 300);
  }

  function onHostConnection(conn) {
    if (NET.mode !== 'host' || !NET.peer) { try { conn.close(); } catch (e) {} return; }
    let added = false;
    const setup = () => {
      if (added || NET.mode !== 'host' || !NET.peer) return;
      if (conn.peer === NET.peer.id) { try { conn.close(); } catch (e) {} return; }
      if (NET.conns.has(conn.peer)) { try { conn.close(); } catch (e) {} return; }
      if (NET.roster.size >= 1 + NET_CFG.maxGuests) { rejectConnection(conn, 'full'); return; }
      added = true;
      const meta = conn.metadata && typeof conn.metadata === 'object' ? conn.metadata : {};
      const name = sanitizeName(meta.name);
      const used = new Set([...NET.roster.values()].map((r) => r.color));
      let color = Number.isInteger(meta.color) && meta.color >= 1 && meta.color <= 5 && !used.has(meta.color) ? meta.color : -1;
      if (color < 0) { for (let c = 1; c <= 5; c++) { if (!used.has(c)) { color = c; break; } } }
      if (color < 0) { for (let c = 0; c <= 5; c++) { if (!used.has(c)) { color = c; break; } } }
      if (color < 0) color = 1;
      const entry = { id: conn.peer, name: name, color: color, host: false };
      NET.conns.set(conn.peer, conn);
      NET.roster.set(conn.peer, entry);

      watchIce(conn, () => {
        if (NET.conns.get(conn.peer) === conn) removeGuest(conn.peer);
      });
      conn.on('data', (data) => onHostData(data, conn.peer));
      conn.on('close', () => { if (NET.conns.get(conn.peer) === conn) removeGuest(conn.peer); });
      conn.on('error', () => { if (NET.conns.get(conn.peer) === conn) removeGuest(conn.peer); });

      let started = APP().phase === 'playing';
      // Let the app enrol a late-joining guest BEFORE we snapshot the match.
      if (started && typeof APP().onGuestJoined === 'function') {
        try { APP().onGuestJoined(entry); } catch (e) { console.error('[net] onGuestJoined failed', e); }
      }
      try {
        conn.send({
          t: 'init', v: NET_CFG.protocolVersion, room: NET.room, hostId: NET.peer.id,
          started: started, roster: rosterArray(), snapshot: started ? APP().getSnapshot() : {},
        });
      } catch (e) { /* handled by close */ }
      APP().onRoster && APP().onRoster(rosterArray());
      broadcast({ t: 'roster', roster: rosterArray() });
      APP().onNetStatus && APP().onNetStatus(name + 'が入ってきた');
      APP().onPeerJoined && APP().onPeerJoined(entry);
    };
    if (conn.open) setup(); else conn.on('open', setup);
    conn.on('close', () => { if (!added) { /* rejected or never opened */ } });
  }

  function removeGuest(id) {
    if (NET.closing) return;
    const info = NET.roster.get(id);
    const conn = NET.conns.get(id);
    NET.conns.delete(id);
    NET.roster.delete(id);
    NET.rate.delete(id);
    if (conn) { try { conn.close(); } catch (e) {} }
    if (!info) return;
    broadcast({ t: 'roster', roster: rosterArray() });
    APP().onRoster && APP().onRoster(rosterArray());
    APP().onNetStatus && APP().onNetStatus(info.name + 'が退出した');
    if (typeof APP().onGuestLeft === 'function') APP().onGuestLeft(id, info);
  }

  function onHostData(data, fromId) {
    if (!data || typeof data !== 'object' || !NET.roster.has(fromId)) return;
    const now = performance.now();
    let rl = NET.rate.get(fromId);
    if (!rl || now - rl.t > 1000) { rl = { t: now, n: 0 }; NET.rate.set(fromId, rl); }
    if (++rl.n > 70) return;
    if (data.t === 'in') {
      const inp = window.GAME.sanitizeInput(data);
      if (inp && typeof APP().onGuestInput === 'function') APP().onGuestInput(fromId, inp);
    } else if (data.t === 'pauseReq') {
      if (typeof APP().onPauseRequest === 'function') APP().onPauseRequest(fromId, !!data.on);
    }
  }

  function sendStart(snapshot) {
    broadcast({ t: 'start', snapshot: snapshot });
  }
  function sendState(snapshot) {
    broadcast({ t: 'state', snapshot: snapshot }, undefined, true);
  }
  function sendEvent(ev) {
    broadcast({ t: 'ev', ev: ev });
  }
  function sendPause(on, by) {
    broadcast({ t: 'pause', on: !!on, by: by || 'host' });
  }
  function sendLobbyTransition(roster) {
    broadcast({ t: 'lobby', roster: roster || rosterArray() });
  }
  function updateRoster() {
    broadcast({ t: 'roster', roster: rosterArray() });
    APP().onRoster && APP().onRoster(rosterArray());
  }

  // ------------------------------------------------------------------ guest
  function joinRoom(rawCode, attempt) {
    attempt = attempt || 0;
    if (!ensurePeerLib()) return false;
    const code = validCode(rawCode);
    if (!code) {
      APP().onJoinError && APP().onJoinError('4文字のルームコードを確認してね');
      return false;
    }
    cleanupNet();
    NET.mode = 'guest';
    NET.room = code;
    NET.disconnected = false;
    NET.connecting = true;
    APP().onNetStatus && APP().onNetStatus(attempt ? '接続を再試行している… (' + attempt + '/' + NET_CFG.joinRetryMax + ')' : '部屋を探している…');

    let opened = false;
    let connected = false;
    let connectStarted = false;
    let failed = false;
    let p = null;

    const failJoin = (err) => {
      if (failed) return;
      failed = true;
      const et = err && err.type ? err.type : '';
      if ((et === 'network' || et === 'server-error' || et === 'socket-error' || et === 'socket-closed') && fallbackFromSameOrigin(null)) {
        clearTimeout(NET.connectTimer);
        cleanupNet();
        NET.mode = 'solo';
        NET.joinRetryTimer = setTimeout(() => {
          NET.joinRetryTimer = 0;
          joinRoom(code, attempt);
        }, 180);
        return;
      }
      if (isRetryableJoinError(err) && attempt < NET_CFG.joinRetryMax) {
        clearTimeout(NET.connectTimer);
        cleanupNet();
        NET.mode = 'solo';
        APP().onNetStatus && APP().onNetStatus('接続を再試行している…');
        NET.joinRetryTimer = setTimeout(() => {
          NET.joinRetryTimer = 0;
          joinRoom(code, attempt + 1);
        }, NET_CFG.joinRetryDelayMs * (attempt + 1));
        return;
      }
      handlePeerError(err);
    };

    try {
      p = new window.Peer(undefined, peerOptions());
      NET.peer = p;
    } catch (e) {
      NET.connecting = false;
      NET.mode = 'solo';
      APP().onJoinError && APP().onJoinError('通信を開始できなかった');
      return true;
    }

    clearTimeout(NET.connectTimer);
    NET.connectTimer = setTimeout(() => {
      if (connected || NET.peer !== p) return;
      failJoin({ type: 'timeout' });
    }, NET_CFG.peerOpenTimeoutMs);

    p.on('open', () => {
      if (NET.peer !== p || NET.disconnected || NET.closing) return;
      clearSignalingRetry();
      if (connectStarted) {
        if (connected) APP().onNetStatus && APP().onNetStatus('再接続した');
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
          metadata: { name: sanitizeName(APP().name || '騎士'), color: Number.isInteger(APP().color) ? APP().color : 1 },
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
        NET.connecting = false;
        NET.myId = p.id;
        watchIce(conn, () => { if (NET.hostConn === conn) onHostLost(); });
        APP().onNetStatus && APP().onNetStatus('つながった。ホストの開始待ち…');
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
          failJoin(err || { type: 'unknown' });
        } else {
          scheduleSignalingReconnect(p);
        }
        return;
      }
      if (err && err.type === 'unavailable-id') {
        NET.signalingBlocked = true;
        clearSignalingRetry();
        APP().onNetStatus && APP().onNetStatus('シグナリングに再接続できない。進行中の通信は継続', 'error');
        return;
      }
      if (isSignalingError(err)) scheduleSignalingReconnect(p);
    });

    p.on('disconnected', () => {
      if (NET.disconnected || NET.closing) return;
      scheduleSignalingReconnect(p);
    });
    return true;
  }

  function onGuestData(data) {
    if (!data || typeof data !== 'object' || NET.disconnected) return;
    if (data.t === 'bye') { onHostLost(); return; }
    if (data.t === 'reject') {
      const msg = data.reason === 'full' ? 'この部屋は満員みたい。別の部屋に入ってね。' : 'ホストが参加を受け付けなかった。';
      cleanupNet();
      NET.mode = 'solo';
      NET.connecting = false;
      APP().onJoinError && APP().onJoinError(msg);
      return;
    }
    if (data.t === 'init') {
      if (data.v != null && data.v !== NET_CFG.protocolVersion) {
        cleanupNet();
        NET.mode = 'solo';
        APP().onJoinError && APP().onJoinError('アプリのバージョンが違うみたい。更新してね。');
        return;
      }
      NET.room = data.room || NET.room;
      NET.hostId = data.hostId || '';
      NET.myId = NET.peer ? NET.peer.id : NET.myId;
      NET.connecting = false;
      clearTimeout(NET.connectTimer);
      APP().onRoster && APP().onRoster(data.roster || []);
      if (data.started) APP().startFromSnapshot(data.snapshot || {}, true);
      else APP().onLobby && APP().onLobby();
      return;
    }
    if (data.t === 'start') {
      if (typeof APP().startMatch === 'function') APP().startMatch(data.snapshot || {});
      return;
    }
    if (data.t === 'roster') {
      APP().onRoster && APP().onRoster(data.roster || []);
      return;
    }
    if (data.t === 'lobby') {
      if (data.roster) APP().onRoster && APP().onRoster(data.roster);
      if (typeof APP().onReturnToLobby === 'function') APP().onReturnToLobby();
      return;
    }
    if (data.t === 'pause') {
      if (typeof APP().onRemotePause === 'function') APP().onRemotePause(!!data.on, data.by || '');
      return;
    }
    if (data.t === 'state') {
      if (typeof APP().onState === 'function') APP().onState(data.snapshot || {});
      return;
    }
    if (data.t === 'ev') {
      if (data.ev && typeof APP().onEvent === 'function') APP().onEvent(data.ev);
      return;
    }
  }

  function onHostLost() {
    if (NET.disconnected || NET.closing) return;
    NET.disconnected = true;
    NET.connecting = false;
    clearTimeout(NET.connectTimer);
    clearTimeout(NET.joinRetryTimer);
    clearSignalingRetry();
    // Close the transport but keep NET.disconnected/mode so nothing can resume.
    NET.closing = true;
    const conn = NET.hostConn; NET.hostConn = null;
    if (conn) { try { conn.close(); } catch (e) {} }
    const peer = NET.peer; NET.peer = null;
    if (peer) { try { peer.destroy(); } catch (e) {} }
    NET.closing = false;
    if (APP().phase === 'lobby') {
      if (typeof APP().onHostLeftLobby === 'function') APP().onHostLeftLobby();
    } else if (APP().phase === 'playing') {
      if (typeof APP().onHostLost === 'function') APP().onHostLost();
    } else {
      NET.mode = 'solo';
      APP().onJoinError && APP().onJoinError('ホストとの接続が切れた');
    }
  }

  function handlePeerError(err) {
    const type = err && err.type ? err.type : '';
    const msg =
      type === 'peer-unavailable' ? 'そのコードの部屋が見つからない。コードを確認してね。' :
      type === 'unavailable-id' ? '部屋コードがぶつかった。もう一度試してね。' :
      (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')
        ? 'シグナリングサーバーに繋がらない。ネット接続を確認してね。' :
      type === 'timeout' ? '応答がない。コードとネット接続を確認してね。' :
      type === 'browser-incompatible' ? 'このブラウザはP2P通信に対応していないみたい。' :
      (type === 'webrtc' || type === 'negotiation-failed' || type === 'connection-closed')
        ? 'P2P接続に失敗した。ネット接続を確認してね。' :
        '通信に失敗した。もう一度試してね。';
    cleanupNet();
    NET.mode = 'solo';
    NET.connecting = false;
    if (typeof APP().onJoinError === 'function') APP().onJoinError(msg);
    else APP().onStatus && APP().onStatus(msg, 'error');
  }

  function cleanupNet() {
    if (NET.closing) return;
    NET.closing = true;
    if (NET.mode === 'host' && NET.peer) {
      try { broadcast({ t: 'bye' }); } catch (e) {}
    }
    if (NET.mode === 'guest' && NET.hostConn && NET.hostConn.open) {
      try { NET.hostConn.send({ t: 'leave' }); } catch (e) {}
    }
    clearTimeout(NET.connectTimer);
    clearTimeout(NET.joinRetryTimer);
    NET.connectTimer = 0;
    NET.joinRetryTimer = 0;
    clearSignalingRetry();
    const conns = [...NET.conns.values()];
    NET.conns.clear();
    for (const conn of conns) { try { conn.close(); } catch (e) {} }
    const hostConn = NET.hostConn;
    NET.hostConn = null;
    if (hostConn) { try { hostConn.close(); } catch (e) {} }
    const peer = NET.peer;
    NET.peer = null;
    if (peer) { try { peer.destroy(); } catch (e) {} }
    NET.roster.clear();
    NET.rate.clear();
    NET.hostId = '';
    NET.room = '';
    NET.myId = '';
    NET.signalingBlocked = false;
    NET.disconnected = false;
    NET.connecting = false;
    NET.signalingRetry = 0;
    NET.acc = 0;
    NET.inAcc = 0;
    NET.mode = 'solo';
    NET.closing = false;
  }

  // Called every frame by the app. Host broadcasts snapshots, guest streams inputs.
  function update(dt) {
    const app = APP();
    if (NET.mode === 'host' && app.phase === 'playing') {
      if (typeof app.isPaused === 'function' && app.isPaused()) return;
      NET.acc += dt;
      const step = 1 / NET_CFG.sendHz;
      if (NET.acc >= step) {
        NET.acc = NET.acc % step;
        const snap = typeof app.getSnapshot === 'function' ? app.getSnapshot() : null;
        if (snap) sendState(snap);
      }
    } else if (NET.mode === 'guest' && app.phase === 'playing' && !NET.disconnected) {
      NET.inAcc += dt;
      const step = 1 / NET_CFG.inputHz;
      if (NET.inAcc >= step) {
        NET.inAcc = NET.inAcc % step;
        const inp = typeof app.getInputForNet === 'function' ? app.getInputForNet() : null;
        if (inp) sendToHost({ t: 'in', mx: inp.mx, my: inp.my, atk: !!inp.atk, dash: !!inp.dash, atkSeq: inp.atkSeq | 0, dashSeq: inp.dashSeq | 0, aim: inp.aim != null ? inp.aim : null, upPick: inp.upPick != null ? inp.upPick : -1, upPickSeq: inp.upPickSeq | 0 }, true);
      }
    }
  }

  window.NET_CFG = NET_CFG;
  window.NET = Object.assign(NET, {
    createRoom: createRoom,
    joinRoom: joinRoom,
    cleanupNet: cleanupNet,
    update: update,
    updateRoster: updateRoster,
    sendStart: sendStart,
    sendState: sendState,
    sendEvent: sendEvent,
    sendPause: sendPause,
    sendLobbyTransition: sendLobbyTransition,
    randomCode: randomCode,
    validCode: validCode,
    whenSignalingReady: whenSignalingReady,
    ensurePeerLib: ensurePeerLib,
    peerOptions: peerOptions,
    detectSignaling: detectSignaling,
  });

  // Start probing as soon as the script loads so button clicks don't have to wait.
  detectSignaling();
})();
