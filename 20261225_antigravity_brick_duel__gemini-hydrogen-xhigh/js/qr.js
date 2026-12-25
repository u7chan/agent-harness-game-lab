// BRICK DUEL — QR Invite & Join Module
// Follows qr-invite-join skill:
// - 1px = 1 module QR canvas with 4-module quiet zone & pixelated rendering
// - Absolute invite URL (?join=CODE) preserving peerserver, strict exact-length validation
// - history.replaceState cleanup before joinRoom (prevents reload double-join)
// - Feature-detected BarcodeDetector + getUserMedia in-app scanner + iOS OS-camera guidance
(function (global) {
  'use strict';

  const QR_CFG = {
    codePattern: /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/,
    joinParam: 'join',
    keepParams: ['peerserver'],
    scheme: 'BRICKDUEL',
  };

  const $ = (id) => document.getElementById(id);

  let hooks = {
    getRoomCode: () => '',
    joinRoom: () => {},
    setJoinStatus: () => {},
    whenSignalingReady: () => Promise.resolve(),
  };

  let autoJoinDone = false;

  const scan = {
    open: false,
    busy: false,
    stream: null,
    timer: 0,
    detector: null,
    video: null,
  };

  async function copyText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fall through */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function makeInviteUrl(code) {
    const u = new URL(global.location.href);
    const keep = new URLSearchParams();
    for (const [k, v] of new URLSearchParams(global.location.search)) {
      if (QR_CFG.keepParams.includes(k)) keep.set(k, v);
    }
    u.search = '';
    for (const [k, v] of keep) u.searchParams.set(k, v);
    u.searchParams.set(QR_CFG.joinParam, code);
    u.hash = '';
    return u.toString();
  }

  function invitePayload(code) {
    if (global.location.protocol === 'file:') return QR_CFG.scheme + ':' + code;
    return makeInviteUrl(code);
  }

  function renderQr(canvas, text) {
    if (!canvas || !text) return false;
    const lib = global.qrcode;
    if (typeof lib !== 'function') return false;
    let qr = null;
    try {
      qr = lib(0, 'M');
      qr.addData(text, 'Byte');
      qr.make();
    } catch (e) {
      return false;
    }
    const count = qr.getModuleCount();
    const margin = 4; // 4-module quiet zone required
    const size = count + margin * 2;
    canvas.width = size;
    canvas.height = size;
    const c = canvas.getContext('2d');
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, size, size);
    c.fillStyle = '#000000';
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) c.fillRect(margin + col, margin + row, 1, 1);
      }
    }
    return true;
  }

  function parseInviteText(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    const norm = (v) => {
      const c = String(v == null ? '' : v).trim().toUpperCase();
      return QR_CFG.codePattern.test(c) ? c : '';
    };
    let code = norm(s);
    if (code) return code;
    let m = new RegExp('^' + QR_CFG.scheme + ':(?:JOIN:)?([A-Z0-9]{4})$', 'i').exec(s);
    if (m) return norm(m[1]);
    try {
      const u = new URL(s);
      for (const key of ['join', 'room', 'code']) {
        code = norm(u.searchParams.get(key));
        if (code) return code;
      }
      if (u.hash) {
        const h = new URLSearchParams(u.hash.replace(/^#/, ''));
        for (const key of ['join', 'room', 'code']) {
          code = norm(h.get(key));
          if (code) return code;
        }
      }
    } catch (e) { /* not a URL */ }
    m = /[?&#](?:join|room|code)=([A-Za-z0-9]{4})(?:[&#]|$)/i.exec(s);
    return m ? norm(m[1]) : '';
  }

  function readJoinCodeFromLocation() {
    const q = new URLSearchParams(global.location.search);
    const raw = (q.get(QR_CFG.joinParam) || '').trim().toUpperCase();
    if (QR_CFG.codePattern.test(raw)) return raw;
    const h = new URLSearchParams(global.location.hash.replace(/^#/, ''));
    const rawHash = (h.get(QR_CFG.joinParam) || '').trim().toUpperCase();
    return QR_CFG.codePattern.test(rawHash) ? rawHash : '';
  }

  async function consumeJoinLink() {
    if (autoJoinDone) return false;
    autoJoinDone = true;
    const code = readJoinCodeFromLocation();
    if (!code) return false;

    const u = new URL(global.location.href);
    u.searchParams.delete(QR_CFG.joinParam);
    if (u.hash && /(?:^|[&#])join=/i.test(u.hash)) u.hash = '';
    global.history.replaceState(null, '', u.pathname + u.search + u.hash);

    const input = $('join-code');
    if (input) input.value = code;
    hooks.setJoinStatus(`招待リンクから部屋 ${code} に参加しています…`);

    try {
      await hooks.whenSignalingReady();
    } catch (e) {
      hooks.setJoinStatus('通信の準備ができませんでした。再読み込みかコード参加をお試しください', 'error');
      return false;
    }
    hooks.joinRoom(code);
    return true;
  }

  // ---- HOST QR MODAL ----
  function openQrModal(code) {
    if (!code) return;
    const payload = invitePayload(code);
    if (!renderQr($('qr-canvas'), payload)) {
      hooks.setJoinStatus('QRコードを作成できませんでした。リンクまたはコードを共有してください', 'error');
      return;
    }
    $('qr-code').textContent = code;
    $('qr-status').textContent = '';
    $('qr-copy').textContent = global.location.protocol === 'file:' ? 'コードをコピー' : 'リンクをコピー';

    const file = global.location.protocol === 'file:';
    const local = file || /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(global.location.hostname);
    $('qr-note').textContent = file
      ? 'file:// で開いているため、QRリンクを他端末から開けません。4文字コードを共有してください。'
      : local
        ? '現在はローカルURL（localhost/127.0.0.1）です。別端末からは公開HTTPS URLでアクセスしてください。'
        : '相手のカメラで読み取るか招待リンクを開くと自動で参加できます。';
    $('qr-modal').classList.remove('hidden');
  }

  function closeQrModal() {
    $('qr-modal').classList.add('hidden');
    $('qr-status').textContent = '';
  }

  // ---- IN-APP SCANNER ----
  function scanSupported() {
    return !!global.isSecureContext &&
      typeof global.BarcodeDetector === 'function' &&
      !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  function scanStatus(text, error) {
    const el = $('qr-scan-status');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', !!error);
  }

  function stopScanner() {
    scan.open = false;
    scan.busy = false;
    clearTimeout(scan.timer);
    scan.timer = 0;
    if (scan.stream) {
      scan.stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
      scan.stream = null;
    }
    if (scan.video) {
      try { scan.video.pause(); } catch (e) {}
      scan.video.srcObject = null;
    }
    scan.detector = null;
    scan.video = null;
    const el = $('qr-scan');
    if (el) el.classList.add('hidden');
    scanStatus('');
  }

  function handleScanned(raw) {
    const code = parseInviteText(raw);
    if (!code) {
      scanStatus('このQRコードは招待用ではありません。別のQRを写してください', true);
      return false;
    }
    stopScanner();
    const input = $('join-code');
    if (input) input.value = code;
    hooks.setJoinStatus(`QRから部屋 ${code} に参加しています…`);
    setTimeout(() => hooks.joinRoom(code), 60);
    return true;
  }

  function scanLoop() {
    if (!scan.open || !scan.detector) return;
    const tick = async () => {
      if (!scan.open || !scan.detector) return;
      const video = scan.video;
      if (!scan.busy && video && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const codes = await scan.detector.detect(video);
          if (codes && codes.length) {
            scan.busy = true;
            const ok = handleScanned(codes[0].rawValue);
            if (ok) return;
            scan.busy = false;
          }
        } catch (e) { /* ignore single frame errors */ }
      }
      scan.timer = setTimeout(tick, 180);
    };
    tick();
  }

  async function openScanner() {
    if (scan.open) return;
    if (!scanSupported()) {
      const msg = !global.isSecureContext
        ? 'アプリ内カメラはHTTPS環境で利用できます。スマホのカメラアプリで招待QRを読み取ってください。'
        : 'この端末はアプリ内QR読み取りに非対応です。OSのカメラアプリで招待QRを読み取ると自動で参加できます。';
      hooks.setJoinStatus(msg);
      return;
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    scan.open = true;
    scan.busy = false;
    scan.detector = null;
    scan.video = $('qr-video');
    $('qr-scan').classList.remove('hidden');
    scanStatus('カメラを起動しています…');

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } },
        });
      } catch (e) {
        if (e && e.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        } else {
          throw e;
        }
      }
      if (!scan.open) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch (err) {} });
        return;
      }
      scan.stream = stream;
      scan.video.srcObject = stream;
      await scan.video.play().catch(() => {});
      if (!scan.open) {
        stopScanner();
        return;
      }
      try {
        scan.detector = new global.BarcodeDetector({ formats: ['qr_code'] });
      } catch (e) {
        scanStatus('この端末はQRコード検出に対応していません', true);
        if (scan.stream) {
          scan.stream.getTracks().forEach((t) => { try { t.stop(); } catch (err) {} });
          scan.stream = null;
        }
        return;
      }
      scanStatus('招待QRコードを探しています…');
      scanLoop();
    } catch (e) {
      scanStatus(
        e && e.name === 'NotAllowedError' ? 'カメラの使用が許可されませんでした。ブラウザ設定をご確認ください' :
        e && e.name === 'NotFoundError' ? 'カメラが見つかりません。4文字コードで参加してください' :
        'カメラを起動できませんでした。4文字コードで参加してください',
        true
      );
    }
  }

  function init(appHooks) {
    hooks = { ...hooks, ...appHooks };

    $('invite-btn')?.addEventListener('click', () => openQrModal(hooks.getRoomCode()));
    $('btn-pause-qr')?.addEventListener('click', () => openQrModal(hooks.getRoomCode()));
    $('qr-close')?.addEventListener('click', closeQrModal);
    $('qr-close2')?.addEventListener('click', closeQrModal);
    $('qr-modal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeQrModal();
    });
    $('qr-copy')?.addEventListener('click', async () => {
      const code = hooks.getRoomCode();
      const url = global.location.protocol === 'file:' ? '' : makeInviteUrl(code);
      const ok = await copyText(url || code);
      $('qr-status').textContent = ok
        ? (url ? '招待リンクをコピーしました' : 'コードをコピーしました')
        : 'コピーできませんでした';
    });

    $('qr-scan-btn')?.addEventListener('click', openScanner);
    $('qr-scan-close')?.addEventListener('click', stopScanner);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopScanner();
    });
    global.addEventListener('pagehide', stopScanner);
  }

  global.QR_API = {
    QR_CFG,
    init,
    copyText,
    makeInviteUrl,
    invitePayload,
    renderQr,
    parseInviteText,
    readJoinCodeFromLocation,
    consumeJoinLink,
    openQrModal,
    closeQrModal,
    openScanner,
    stopScanner,
    scanSupported,
  };
})(window);
