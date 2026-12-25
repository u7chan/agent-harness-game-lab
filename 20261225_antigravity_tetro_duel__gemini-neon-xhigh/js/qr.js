// QR Invite & In-App Scanner Module following the qr-invite-join skill.
// - Encodes absolute invite URL (?join=CODE, preserving only peerserver) with qrcode-generator (MIT)
// - Renders 1px=1module canvas with 4-module quiet zone & image-rendering: pixelated
// - Auto-joins on ?join/#join with exact 4-char validation, stripping join via history.replaceState
// - Feature-detects isSecureContext + BarcodeDetector + getUserMedia (no UA sniffing),
//   guiding iOS / unsupported browsers to OS camera URL join
// - Always stops camera tracks on close, valid scan, visibilitychange(hidden), and pagehide
(function (global) {
  'use strict';

  const QR_CFG = {
    codePattern: /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/,
    joinParam: 'join',
    keepParams: ['peerserver'],
    scheme: 'TETRO',
  };

  let hooks = {
    joinRoom: () => {},
    setJoinStatus: () => {},
    whenSignalingReady: () => Promise.resolve(),
    getRoomCode: () => '',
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

  const $ = (id) => document.getElementById(id);

  async function copyText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* fall back to execCommand */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function makeInviteUrl(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!QR_CFG.codePattern.test(clean)) return '';
    const u = new URL(global.location.href);
    const keep = new URLSearchParams();
    for (const [k, v] of new URLSearchParams(global.location.search)) {
      if (QR_CFG.keepParams.includes(k)) keep.set(k, v);
    }
    u.search = '';
    for (const [k, v] of keep) u.searchParams.set(k, v);
    u.searchParams.set(QR_CFG.joinParam, clean);
    u.hash = '';
    return u.toString();
  }

  function invitePayload(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!QR_CFG.codePattern.test(clean)) return '';
    if (global.location.protocol === 'file:') return QR_CFG.scheme + ':' + clean;
    return makeInviteUrl(clean);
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
    const margin = 4; // Mandatory 4-module quiet zone inside canvas
    const size = count + margin * 2;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000000';
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) ctx.fillRect(margin + col, margin + row, 1, 1);
      }
    }
    return true;
  }

  // Strictly extracts an exact 4-char room code from a raw code, scheme, or URL.
  // Never slices arbitrary strings (e.g. ?join=HTTPXXXX is rejected).
  function parseInviteText(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    const norm = (v) => {
      const c = String(v == null ? '' : v).trim().toUpperCase();
      return QR_CFG.codePattern.test(c) ? c : '';
    };
    let code = norm(s);
    if (code) return code;

    const schemeRe = new RegExp('^' + QR_CFG.scheme + ':(?:JOIN:)?([A-Z0-9]{4})$', 'i');
    let m = schemeRe.exec(s);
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
    } catch (e) { /* not a full URL */ }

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

    // Check whether a join param was present even if invalid, so we can report cleanly without misjoining.
    const q = new URLSearchParams(global.location.search);
    const rawParam = q.get(QR_CFG.joinParam);
    const code = readJoinCodeFromLocation();

    if (!code) {
      if (rawParam !== null && rawParam.trim() !== '') {
        const u = new URL(global.location.href);
        u.searchParams.delete(QR_CFG.joinParam);
        history.replaceState(null, '', u.pathname + u.search + u.hash);
        hooks.setJoinStatus('招待リンクのコードが無効です（4文字コードを確認してください）', 'error');
      }
      return false;
    }

    const u = new URL(global.location.href);
    u.searchParams.delete(QR_CFG.joinParam);
    u.hash = '';
    history.replaceState(null, '', u.pathname + u.search + u.hash);

    const input = $('join-code');
    if (input) input.value = code;
    hooks.setJoinStatus(`招待リンクから部屋 ${code} に参加しています…`);

    try {
      await hooks.whenSignalingReady();
    } catch (e) {
      hooks.setJoinStatus('通信の準備ができませんでした。しばらく待ってから再試行してください', 'error');
      return false;
    }
    hooks.joinRoom(code);
    return true;
  }

  // ---- HOST QR MODAL ----

  function openQrModal(code) {
    const clean = String(code || hooks.getRoomCode() || '').trim().toUpperCase();
    if (!QR_CFG.codePattern.test(clean)) return;
    const payload = invitePayload(clean);
    if (!renderQr($('qr-canvas'), payload)) {
      hooks.setJoinStatus('QRコードを生成できませんでした。招待リンクを共有してください', 'error');
      return;
    }
    $('qr-code').textContent = clean;
    $('qr-status').textContent = '';
    $('qr-copy').textContent = global.location.protocol === 'file:' ? 'コードをコピー' : 'リンクをコピー';

    const isFile = global.location.protocol === 'file:';
    const isLocal = isFile || /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(global.location.hostname);
    $('qr-note').textContent = isFile
      ? 'ローカルファイル表示ではQRリンクを他端末から開けません。4文字コードを共有してください。'
      : isLocal
        ? 'このURLはこの端末専用です。公開URL（HTTPS）で開いたときに別端末からQR参加できます。'
        : 'スマホのカメラで読み取るかリンクを開くと自動で参加できます。';

    $('qr-modal').classList.remove('hidden');
  }

  function closeQrModal() {
    const modal = $('qr-modal');
    if (modal) modal.classList.add('hidden');
    const st = $('qr-status');
    if (st) st.textContent = '';
  }

  async function shareInvite(code) {
    const clean = String(code || hooks.getRoomCode() || '').trim().toUpperCase();
    if (!QR_CFG.codePattern.test(clean)) return false;
    const url = global.location.protocol === 'file:' ? '' : makeInviteUrl(clean);
    if (url && navigator.share) {
      try {
        await navigator.share({
          title: 'TETRO DUEL - 対戦テトリス',
          text: `部屋コード ${clean} で対戦しよう！`,
          url,
        });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    const ok = await copyText(url || clean);
    return ok ? 'copied' : 'failed';
  }

  // ---- IN-APP SCANNER (BarcodeDetector + getUserMedia) ----

  function scanSupported() {
    return !!global.isSecureContext &&
      typeof global.BarcodeDetector === 'function' &&
      !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  function scanStatus(text, isError) {
    const el = $('qr-scan-status');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('error', !!isError);
  }

  function stopScanner() {
    scan.open = false;
    scan.busy = false;
    clearTimeout(scan.timer);
    scan.timer = 0;
    if (scan.stream) {
      scan.stream.getTracks().forEach((t) => {
        try { t.stop(); } catch (e) {}
      });
      scan.stream = null;
    }
    if (scan.video) {
      try { scan.video.pause(); } catch (e) {}
      scan.video.srcObject = null;
    }
    scan.detector = null;
    scan.video = null;
    const overlay = $('qr-scan');
    if (overlay) overlay.classList.add('hidden');
    scanStatus('', false);
  }

  async function openScanner() {
    if (scan.open) return;
    if (!scanSupported()) {
      const msg = !global.isSecureContext
        ? 'カメラはHTTPSまたはlocalhostで利用できます。スマホのカメラアプリで招待QRを読み取ってください。'
        : 'この端末はアプリ内QRスキャンに非対応です。スマホのカメラアプリで招待QRを読み取ると自動で参加できます。';
      hooks.setJoinStatus(msg, 'info');
      return;
    }
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
    scan.open = true;
    scan.busy = false;
    scan.detector = null;
    scan.video = $('qr-video');
    $('qr-scan').classList.remove('hidden');
    scanStatus('カメラを起動しています…', false);

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 1280 },
          },
        });
      } catch (e) {
        if (e && e.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        } else {
          throw e;
        }
      }

      // If closed while awaiting camera permission/stream, stop immediately.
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
        scanStatus('この端末ではQRコードの読み取りに対応していません。OSのカメラをお使いください。', true);
        if (scan.stream) {
          scan.stream.getTracks().forEach((t) => { try { t.stop(); } catch (err) {} });
          scan.stream = null;
        }
        return;
      }

      scanStatus('招待QRを枠内に写してください…', false);
      scanLoop();
    } catch (e) {
      const name = e && e.name ? e.name : '';
      const msg =
        name === 'NotAllowedError' ? 'カメラの使用が許可されませんでした。ブラウザ設定を確認してください。' :
        name === 'NotFoundError' ? 'カメラが見つかりません。4文字コードで参加してください。' :
        'カメラを起動できませんでした。4文字コードで参加してください。';
      scanStatus(msg, true);
    }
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
        } catch (e) { /* ignore single frame error */ }
      }
      if (scan.open) {
        scan.timer = setTimeout(tick, 180);
      }
    };
    tick();
  }

  function handleScanned(raw) {
    const code = parseInviteText(raw);
    if (!code) {
      scanStatus('このQRは部屋の招待コードではありません。招待QRを写してください。', true);
      return false;
    }
    stopScanner();
    const input = $('join-code');
    if (input) input.value = code;
    hooks.setJoinStatus(`QRから部屋 ${code} に参加しています…`, 'info');
    setTimeout(() => hooks.joinRoom(code), 60);
    return true;
  }

  function init(appHooks) {
    hooks = { ...hooks, ...appHooks };

    const bind = (id, fn) => {
      const el = $(id);
      if (el) el.addEventListener('click', fn);
    };

    bind('qr-close', closeQrModal);
    bind('qr-close2', closeQrModal);
    bind('qr-copy', async () => {
      const code = hooks.getRoomCode();
      const url = global.location.protocol === 'file:' ? '' : makeInviteUrl(code);
      const ok = await copyText(url || code);
      const st = $('qr-status');
      if (st) {
        st.textContent = ok
          ? (url ? '招待リンクをコピーしました' : 'コードをコピーしました')
          : 'コピーできませんでした';
      }
    });

    const modal = $('qr-modal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) closeQrModal();
      });
    }

    bind('qr-scan-btn', openScanner);
    bind('qr-scan-close', stopScanner);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopScanner();
    });
    global.addEventListener('pagehide', stopScanner);
  }

  global.QR_CFG = QR_CFG;
  global.QR_API = {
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
    shareInvite,
    scanSupported,
    openScanner,
    stopScanner,
    isScannerOpen: () => scan.open,
  };
})(window);
