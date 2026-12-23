(() => {
  "use strict";

  // =========================================================================
  // 1. 状態 (STATE)
  // =========================================================================
  const CONFIG = {
    ARENA_RX: 92,
    ARENA_Y_SCALE: 72 / 94,
    FENCE_RADIUS: 84,
    FALL_RADIUS: 91,
    PILLAR_COUNT: 16,
    HUNT_DURATION: 30,
    BATTLE_DURATION: 60,
    TOTAL_DURATION: 90,
    RESPAWN_FALL_TIME: 0.62,
    PARACHUTE_HEIGHT: 94,
    PARACHUTE_SPEED: 46,
    BARRIER_DURATION: 2.8,
    MAX_LEVEL: 10,
    MAX_MONSTERS: 12,
    STICK_MAX_PX: 42,
    FIXED_DT_CAP: 0.05,
  };

  const KNIGHT_SPECS = [
    { id: 0, key: "blue", slashKey: "cyan", spawnAng: Math.PI * 0.72, isPlayer: true, persona: "player", accent: "#6bf5ff" },
    { id: 1, key: "red", slashKey: "red", spawnAng: -Math.PI * 0.25, isPlayer: false, persona: "rusher", accent: "#ff6e7f" },
    { id: 2, key: "gold", slashKey: "gold", spawnAng: Math.PI * 0.25, isPlayer: false, persona: "hunter", accent: "#ffe470" },
    { id: 3, key: "purple", slashKey: "purple", spawnAng: -Math.PI * 0.75, isPlayer: false, persona: "opportunist", accent: "#d88aff" },
  ];

  const IMAGE_MANIFEST = {
    arena: "assets/arena_island.png",
    pillar: "assets/rune_pillar.png",
    shard: "assets/rune_shard.png",
    magicCircle: "assets/magic_circle.png",
    parachute: "assets/parachute.png",
    barrier: "assets/barrier.png",
    crown: "assets/crown_mini.png",
    xpGem: "assets/xp_gem.png",
    heart: "assets/heart_pickup.png",
    cloudLg: "assets/bg_cloud_lg.png",
    cloudSm: "assets/bg_cloud_sm.png",
    islandFar: "assets/bg_island_far.png",
    knight_blue: "assets/knight_blue.png",
    knight_red: "assets/knight_red.png",
    knight_gold: "assets/knight_gold.png",
    knight_purple: "assets/knight_purple.png",
    slash_cyan: "assets/slash_cyan.png",
    slash_red: "assets/slash_red.png",
    slash_gold: "assets/slash_gold.png",
    slash_purple: "assets/slash_purple.png",
    slime_green: "assets/slime_green.png",
    slime_blue: "assets/slime_blue.png",
    slime_king: "assets/slime_king.png",
    goblin: "assets/goblin.png",
    badge_lvup: "assets/ui_badge_lvup.png",
    badge_ko: "assets/ui_badge_ko.png",
  };

  const assets = {};
  for (const [k, src] of Object.entries(IMAGE_MANIFEST)) {
    const img = new Image();
    img.src = src;
    assets[k] = img;
  }

  // Lightweight procedural 16-bit chiptune Web Audio engine
  const audio = {
    ctx: null,
    master: null,
    muted: false,
    bgmTimer: null,
    bgmStep: 0,
    activePhase: 0,
    ensure() {
      if (this.ctx) {
        if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.24;
      this.master.connect(this.ctx.destination);
      return true;
    },
    setMuted(m) {
      this.muted = m;
      if (this.master) this.master.gain.value = m ? 0 : 0.24;
      if (m) this.stopBgm();
      else if (state.mode === "playing") this.startBgm(state.fenceIntact ? 1 : 2);
    },
    tone(freq, dur, type = "square", vol = 0.14, slide = 0) {
      if (this.muted || !this.ensure()) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(55, freq), now);
      if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(45, freq + slide), now + dur);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    },
    noise(dur, vol = 0.15) {
      if (this.muted || !this.ensure()) return;
      const bufSize = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = buf;
      g.gain.value = vol;
      src.connect(g);
      g.connect(this.master);
      src.start();
    },
    sfxSlash(combo) { this.tone(420 + combo * 90, 0.09, "sawtooth", 0.09, -220); this.noise(0.06, 0.05); },
    sfxHit(heavy) { this.tone(heavy ? 180 : 240, heavy ? 0.16 : 0.1, "square", 0.14, -120); this.noise(heavy ? 0.11 : 0.05, 0.08); },
    sfxDash() { this.tone(300, 0.13, "triangle", 0.14, 280); this.noise(0.11, 0.06); },
    sfxBounce() { this.tone(520, 0.11, "sine", 0.14, 240); this.tone(780, 0.07, "square", 0.06, -120); },
    sfxXp() { this.tone(880, 0.06, "triangle", 0.08, 220); },
    sfxHeal() { this.tone(587, 0.08, "triangle", 0.11, 0); setTimeout(() => this.tone(880, 0.12, "triangle", 0.11, 0), 65); },
    sfxLvUp() {
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.12, "square", 0.11, 0), i * 65));
    },
    sfxCountdown(go) { this.tone(go ? 880 : 440, go ? 0.28 : 0.11, "square", 0.12, go ? 180 : 0); },
    sfxShatter() {
      this.noise(0.45, 0.22);
      [980, 740, 520, 320, 190].forEach((f, i) => setTimeout(() => this.tone(f, 0.22, "sawtooth", 0.11, -180), i * 40));
    },
    sfxFall() { this.tone(420, 0.36, "triangle", 0.11, -300); },
    sfxKo() {
      this.noise(0.18, 0.18);
      [330, 523, 659, 988].forEach((f, i) => setTimeout(() => this.tone(f, 0.14, "square", 0.13, 40), i * 45));
    },
    sfxLand() { this.tone(260, 0.12, "sine", 0.12, 160); },
    sfxWin() { [523, 659, 784, 659, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.22, "square", 0.12, 0), i * 110)); },
    sfxLose() { [392, 349, 311, 261].forEach((f, i) => setTimeout(() => this.tone(f, 0.26, "triangle", 0.13, -30), i * 140)); },
    startBgm(phase) {
      if (this.muted || this.activePhase === phase && this.bgmTimer) return;
      this.stopBgm();
      this.activePhase = phase;
      const huntMel = [523, 0, 659, 784, 659, 0, 523, 392, 440, 0, 523, 659, 587, 0, 494, 0];
      const huntBas = [131, 0, 196, 0, 165, 0, 196, 0, 110, 0, 165, 0, 147, 0, 196, 0];
      const batMel = [659, 659, 0, 784, 880, 0, 784, 659, 587, 659, 784, 0, 880, 988, 784, 0];
      const batBas = [165, 165, 247, 0, 196, 196, 294, 0, 147, 147, 220, 0, 196, 220, 247, 0];
      const tempo = phase === 1 ? 195 : 142;
      this.bgmTimer = setInterval(() => {
        if (this.muted || state.mode !== "playing") return;
        const mel = phase === 1 ? huntMel : batMel;
        const bas = phase === 1 ? huntBas : batBas;
        const i = this.bgmStep % mel.length;
        if (mel[i]) this.tone(mel[i], tempo * 0.0007, "square", 0.036, 0);
        if (bas[i]) this.tone(bas[i], tempo * 0.0008, "triangle", 0.045, 0);
        this.bgmStep++;
      }, tempo);
    },
    stopBgm() {
      if (this.bgmTimer) {
        clearInterval(this.bgmTimer);
        this.bgmTimer = null;
      }
      this.activePhase = 0;
    },
  };

  function xpForNext(lv) {
    return 4 + (lv - 1) * 2;
  }

  function createKnight(spec) {
    const r = 44;
    const x = Math.cos(spec.spawnAng) * r;
    const y = Math.sin(spec.spawnAng) * r;
    return {
      id: spec.id,
      key: spec.key,
      slashKey: spec.slashKey,
      isPlayer: spec.isPlayer,
      persona: spec.persona,
      accent: spec.accent,
      x,
      y,
      z: 0,
      vx: 0,
      vy: 0,
      kvx: 0,
      kvy: 0,
      facingX: -Math.cos(spec.spawnAng),
      facingY: -Math.sin(spec.spawnAng),
      facingSign: x > 0 ? -1 : 1,
      radius: 9,
      hp: 100,
      maxHp: 100,
      lv: 1,
      xp: 0,
      nextXp: xpForNext(1),
      ko: 0,
      falls: 0,
      status: "active", // active | falling | parachute
      statusTimer: 0,
      barrierTimer: 0.7, // brief starting glow shield
      attackTimer: 0,
      attackCd: 0,
      combo: 0,
      comboReset: 0,
      dashTimer: 0,
      dashCd: 0,
      dashDirX: 1,
      dashDirY: 0,
      hitFlash: 0,
      hitStun: 0,
      lastAttackerId: null,
      lastHitTime: -99,
      animTime: spec.id * 0.4,
      aiDecisionTimer: 0.1 + spec.id * 0.08,
      aiDirX: 0,
      aiDirY: 0,
      aiWantAtk: false,
      aiWantDash: false,
      afterimageTick: 0,
      swaySeed: spec.id * 1.7,
    };
  }

  function createClouds() {
    return [
      { kind: "islandFar", x: -165, y: -96, speed: 3.5, bob: 0.2 },
      { kind: "islandFar", x: 172, y: -74, speed: 2.6, bob: 1.9 },
      { kind: "cloudLg", x: -120, y: -122, speed: 8.5, bob: 0 },
      { kind: "cloudSm", x: 96, y: -108, speed: 11, bob: 0 },
      { kind: "cloudLg", x: 140, y: 118, speed: 6.5, bob: 0 },
      { kind: "cloudSm", x: -135, y: 104, speed: 9.2, bob: 0 },
      { kind: "cloudLg", x: -20, y: 146, speed: 5.5, bob: 0 },
    ];
  }

  const state = {
    mode: "title", // title | playing | paused | result
    elapsed: 0,
    worldTime: 0,
    fenceIntact: true,
    shatterTriggered: false,
    lastHuntCd: -1,
    lastEndCd: -1,
    kingTimer: 12,
    spawnTimer: 0.8,
    knights: [],
    monsters: [],
    pickups: [],
    slashes: [],
    particles: [],
    shards: [],
    popups: [],
    afterimages: [],
    fenceRipples: [],
    clouds: createClouds(),
    nextMobId: 1,
    hitstop: 0,
    shake: 0,
    flash: 0,
    flashColor: "#ebffff",
    magicCircleAlpha: 0,
    banner: { key: null, timer: 0, maxTimer: 0 },
    input: {
      stickPointerId: null,
      stickOriginX: 0,
      stickOriginY: 0,
      moveX: 0,
      moveY: 0,
      atkPointerId: null,
      dashPointerId: null,
      atkPressed: false,
      dashPressed: false,
      atkBuffer: 0,
      dashBuffer: 0,
      keys: Object.create(null),
    },
    view: {
      vw: 390,
      vh: 844,
      cw: 260,
      ch: 560,
      pixelScale: 1.5,
      originX: 130,
      originY: 250,
    },
    uiCache: {
      lv: "",
      ko: "",
      timer: "",
      phase: -1,
      scoreKOs: ["", "", "", ""],
      leaderId: -1,
    },
  };

  const els = {
    canvas: document.getElementById("game-canvas"),
    stickLayer: document.getElementById("stick-layer"),
    stickBase: document.getElementById("stick-base"),
    stickKnob: document.getElementById("stick-knob"),
    hudTop: document.getElementById("hud-top"),
    hudLv: document.getElementById("hud-lv-digits"),
    hudKo: document.getElementById("hud-ko-digits"),
    hpFill: document.getElementById("hp-fill"),
    xpFill: document.getElementById("xp-fill"),
    phaseIcon: document.getElementById("hud-phase-icon"),
    timerDigits: document.getElementById("hud-timer-digits"),
    scoreChips: Array.from(document.querySelectorAll(".score-chip")),
    scoreKOs: [0, 1, 2, 3].map((i) => document.getElementById(`score-ko-${i}`)),
    btnSound: document.getElementById("btn-sound"),
    imgSound: document.getElementById("img-sound"),
    btnPause: document.getElementById("btn-pause"),
    bannerLayer: document.getElementById("banner-layer"),
    bannerImg: document.getElementById("banner-img"),
    controlsLayer: document.getElementById("controls-layer"),
    btnDash: document.getElementById("btn-dash"),
    imgDash: document.getElementById("img-dash"),
    dashCd: document.getElementById("dash-cd"),
    btnAttack: document.getElementById("btn-attack"),
    imgAttack: document.getElementById("img-attack"),
    atkCd: document.getElementById("atk-cd"),
    screenTitle: document.getElementById("screen-title"),
    btnPlay: document.getElementById("btn-play"),
    screenPause: document.getElementById("screen-pause"),
    btnResume: document.getElementById("btn-resume"),
    btnPauseRetry: document.getElementById("btn-pause-retry"),
    btnPauseTitle: document.getElementById("btn-pause-title"),
    screenResult: document.getElementById("screen-result"),
    resultBanner: document.getElementById("result-banner"),
    resultList: document.getElementById("result-list"),
    btnRetry: document.getElementById("btn-retry"),
    btnTitle: document.getElementById("btn-title"),
  };

  const ctx = els.canvas.getContext("2d");
  // Offscreen scratch canvas for clean sprite-masked white hit flashes (zero white-square artifacts)
  const flashCanvas = document.createElement("canvas");
  flashCanvas.width = 24;
  flashCanvas.height = 24;
  const flashCtx = flashCanvas.getContext("2d");
  flashCtx.imageSmoothingEnabled = false;

  function resetMatch() {
    state.elapsed = 0;
    state.fenceIntact = true;
    state.shatterTriggered = false;
    state.lastHuntCd = -1;
    state.lastEndCd = -1;
    state.kingTimer = 13;
    state.spawnTimer = 0.2;
    state.knights = KNIGHT_SPECS.map(createKnight);
    state.monsters = [];
    state.pickups = [];
    state.slashes = [];
    state.particles = [];
    state.shards = [];
    state.popups = [];
    state.afterimages = [];
    state.fenceRipples = [];
    state.hitstop = 0;
    state.shake = 0;
    state.flash = 0;
    state.magicCircleAlpha = 0.5;
    state.uiCache.lv = "";
    state.uiCache.ko = "";
    state.uiCache.timer = "";
    state.uiCache.phase = -1;
    state.uiCache.scoreKOs = ["", "", "", ""];
    state.uiCache.leaderId = -1;

    // Seed initial lively monsters around the arena
    for (let i = 0; i < 6; i++) {
      spawnMonster(i < 4 ? "slime_green" : i === 4 ? "slime_blue" : "goblin");
    }

    releaseAllInputs();
    showBanner("ui_banner_hunt.png", 1.7);
    audio.startBgm(1);
    setMode("playing");
  }

  // =========================================================================
  // 2. 更新 (UPDATE)
  // =========================================================================
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function showBanner(file, dur) {
    state.banner.key = file;
    state.banner.timer = dur;
    state.banner.maxTimer = dur;
    els.bannerImg.src = `assets/${file}`;
    els.bannerLayer.classList.remove("hidden");
    els.bannerLayer.classList.remove("pop");
    void els.bannerLayer.offsetWidth;
    els.bannerLayer.classList.add("pop");
  }

  function spawnParticle(x, y, z, vx, vy, vz, color, size, life, grav = 0) {
    state.particles.push({ x, y, z, vx, vy, vz, color, size, life, maxLife: life, grav });
  }

  function spawnBurst(x, y, z, color, count, speed = 55) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.45 + Math.random() * 0.75);
      spawnParticle(
        x, y, z,
        Math.cos(a) * s,
        Math.sin(a) * s,
        18 + Math.random() * 34,
        color,
        Math.random() < 0.45 ? 2 : 1,
        0.22 + Math.random() * 0.24,
        120
      );
    }
  }

  function spawnPopup(kind, x, y, z) {
    state.popups.push({ kind, x, y, z, life: 0.95, maxLife: 0.95 });
  }

  function spawnMonster(forceKind = null) {
    if (!forceKind && state.monsters.length >= CONFIG.MAX_MONSTERS) return;
    let kind = forceKind;
    if (!kind) {
      const r = Math.random();
      if (state.elapsed < CONFIG.HUNT_DURATION) {
        kind = r < 0.48 ? "slime_green" : r < 0.72 ? "slime_blue" : "goblin";
      } else {
        kind = r < 0.45 ? "slime_green" : r < 0.75 ? "goblin" : "slime_blue";
      }
    }
    const ang = Math.random() * Math.PI * 2;
    const dist = kind === "slime_king" ? 18 : 26 + Math.random() * 44;
    const stats = {
      slime_green: { hp: 28, r: 7, spd: 28, dmg: 7, xp: 2, kb: 105 },
      slime_blue: { hp: 44, r: 7.5, spd: 34, dmg: 9, xp: 3, kb: 120 },
      goblin: { hp: 52, r: 8, spd: 46, dmg: 12, xp: 3, kb: 135 },
      slime_king: { hp: 118, r: 12, spd: 26, dmg: 15, xp: 7, kb: 165 },
    }[kind];
    const mx = Math.cos(ang) * dist;
    const my = Math.sin(ang) * dist;
    state.monsters.push({
      id: state.nextMobId++,
      kind,
      x: mx,
      y: my,
      z: 22,
      vx: 0,
      vy: 0,
      kvx: 0,
      kvy: 0,
      hp: stats.hp,
      maxHp: stats.hp,
      radius: stats.r,
      speed: stats.spd,
      dmg: stats.dmg,
      xpDrop: stats.xp,
      kb: stats.kb,
      hopTimer: Math.random() * 0.6,
      atkCd: 0.7 + Math.random() * 0.5,
      windup: 0,
      swingTimer: 0,
      hitFlash: 0,
      lastAttackerId: null,
      facingSign: 1,
      falling: false,
      fallTimer: 0,
      animTime: Math.random() * 4,
    });
    spawnBurst(mx, my, 4, kind === "slime_king" ? "#ffe470" : "#8cf8ff", 8, 36);
  }

  function dropLoot(mob) {
    const gemCount = mob.xpDrop;
    for (let i = 0; i < gemCount; i++) {
      const a = (Math.PI * 2 * i) / gemCount + Math.random() * 0.5;
      const sp = 28 + Math.random() * 24;
      state.pickups.push({
        kind: "xp",
        x: mob.x,
        y: mob.y,
        z: 6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        vz: 48 + Math.random() * 22,
        life: 16,
        bob: Math.random() * 6,
      });
    }
    if (mob.kind === "slime_king" || Math.random() < (mob.kind === "goblin" ? 0.34 : 0.14)) {
      state.pickups.push({
        kind: "heart",
        x: mob.x,
        y: mob.y,
        z: 8,
        vx: (Math.random() - 0.5) * 28,
        vy: (Math.random() - 0.5) * 28,
        vz: 54,
        life: 18,
        bob: 0,
      });
    }
  }

  function grantXp(knight, amount) {
    if (knight.lv >= CONFIG.MAX_LEVEL) return;
    knight.xp += amount;
    while (knight.xp >= knight.nextXp && knight.lv < CONFIG.MAX_LEVEL) {
      knight.xp -= knight.nextXp;
      knight.lv++;
      knight.nextXp = xpForNext(knight.lv);
      knight.maxHp = 100 + (knight.lv - 1) * 10;
      knight.hp = Math.min(knight.maxHp, knight.hp + 26);
      spawnPopup("lvup", knight.x, knight.y, 18);
      spawnBurst(knight.x, knight.y, 10, "#ffe470", 14, 62);
      if (knight.isPlayer) {
        audio.sfxLvUp();
        state.shake = Math.max(state.shake, 2.2);
      }
    }
    if (knight.lv >= CONFIG.MAX_LEVEL) knight.xp = knight.nextXp;
  }

  function applyDamageToKnight(target, attackerId, dmg, kbX, kbY, heavy) {
    if (target.status !== "active" || target.barrierTimer > 0) {
      if (target.barrierTimer > 0) {
        spawnBurst(target.x, target.y, 10, "#6bf5ff", 5, 36);
        audio.sfxBounce();
      }
      return false;
    }
    // High level gives slight armor edge, low HP increases knockback vulnerability!
    const hpRatio = target.hp / target.maxHp;
    const kbScale = (1.0 + (1.0 - hpRatio) * 0.95) * (state.fenceIntact ? 0.85 : 1.18);
    target.hp = Math.max(0, target.hp - dmg);
    target.kvx += kbX * kbScale;
    target.kvy += kbY * kbScale;
    target.hitFlash = 0.16;
    target.hitStun = Math.max(target.hitStun, heavy ? 0.22 : 0.12);
    if (attackerId !== null && attackerId !== undefined) {
      target.lastAttackerId = attackerId;
      target.lastHitTime = state.elapsed;
    }
    spawnBurst(target.x, target.y, 9, heavy ? "#ffe470" : "#ffffff", heavy ? 11 : 6, heavy ? 70 : 48);
    state.hitstop = Math.max(state.hitstop, heavy ? 0.055 : 0.025);
    if (target.isPlayer || attackerId === 0) {
      state.shake = Math.max(state.shake, heavy ? 4.5 : 2.2);
      audio.sfxHit(heavy);
    }

    // In Phase 1, hitting 0 HP triggers an instant protective parachute rescue!
    // In Phase 2, hitting 0 HP launches you outward dramatically toward the cliff edge!
    if (target.hp <= 0) {
      if (state.fenceIntact) {
        target.hp = Math.round(target.maxHp * 0.7);
        startParachuteRespawn(target);
      } else {
        const len = Math.hypot(kbX, kbY) || 1;
        target.kvx = (kbX / len) * 285;
        target.kvy = (kbY / len) * 285;
      }
    }
    return true;
  }

  function startParachuteRespawn(k) {
    k.status = "parachute";
    k.statusTimer = 0;
    k.x = 0;
    k.y = 0;
    k.z = CONFIG.PARACHUTE_HEIGHT;
    k.vx = 0;
    k.vy = 0;
    k.kvx = 0;
    k.kvy = 0;
    k.dashTimer = 0;
    k.hitStun = 0;
    k.hp = k.maxHp;
    k.barrierTimer = 0.6;
    state.magicCircleAlpha = 1;
  }

  function triggerFenceShatter() {
    if (state.shatterTriggered) return;
    state.shatterTriggered = true;
    state.fenceIntact = false;
    state.hitstop = 0.14;
    state.shake = 9.0;
    state.flash = 0.68;
    state.flashColor = "#d8ffff";
    audio.sfxShatter();
    audio.startBgm(2);

    // Explode shards outward from all 16 rune pillars & barrier arcs!
    for (let i = 0; i < CONFIG.PILLAR_COUNT; i++) {
      const ang = (i / CONFIG.PILLAR_COUNT) * Math.PI * 2;
      const px = Math.cos(ang) * CONFIG.FENCE_RADIUS;
      const py = Math.sin(ang) * CONFIG.FENCE_RADIUS;
      for (let s = 0; s < 4; s++) {
        const outA = ang + (Math.random() - 0.5) * 0.6;
        const sp = 55 + Math.random() * 88;
        state.shards.push({
          x: px,
          y: py,
          z: 6 + Math.random() * 14,
          vx: Math.cos(outA) * sp,
          vy: Math.sin(outA) * sp,
          vz: 45 + Math.random() * 55,
          rot: Math.random() * 6.28,
          vrot: (Math.random() - 0.5) * 14,
          variant: s % 3,
          life: 1.0 + Math.random() * 0.6,
        });
      }
    }
    showBanner("ui_banner_shatter.png", 1.15);
    setTimeout(() => {
      if (state.mode === "playing" && !state.fenceIntact && state.elapsed < 36) {
        showBanner("ui_banner_ko_phase.png", 1.45);
      }
    }, 1180);
  }

  function performAttack(k) {
    if (k.status !== "active" || k.attackCd > 0 || k.hitStun > 0.05) return;
    k.combo = k.comboReset > 0 ? (k.combo % 3) + 1 : 1;
    k.comboReset = 0.7;
    const isHeavy = k.combo === 3;
    k.attackTimer = isHeavy ? 0.2 : 0.14;
    k.attackCd = isHeavy ? 0.34 : 0.27;

    // Auto-aim gently if nearly standing still
    let dirX = k.facingX;
    let dirY = k.facingY;
    if (k.isPlayer && Math.hypot(state.input.moveX, state.input.moveY) < 0.18) {
      let bestDist = 48;
      for (const m of state.monsters) {
        if (m.falling) continue;
        const d = Math.hypot(m.x - k.x, m.y - k.y);
        if (d < bestDist) {
          bestDist = d;
          dirX = (m.x - k.x) / (d || 1);
          dirY = (m.y - k.y) / (d || 1);
        }
      }
      for (const other of state.knights) {
        if (other.id === k.id || other.status !== "active") continue;
        const d = Math.hypot(other.x - k.x, other.y - k.y);
        if (d < bestDist) {
          bestDist = d;
          dirX = (other.x - k.x) / (d || 1);
          dirY = (other.y - k.y) / (d || 1);
        }
      }
    }
    const dl = Math.hypot(dirX, dirY) || 1;
    dirX /= dl;
    dirY /= dl;
    k.facingX = dirX;
    k.facingY = dirY;
    k.facingSign = dirX >= 0 ? 1 : -1;

    // Small forward lunge step for crisp game feel
    k.kvx += dirX * (isHeavy ? 62 : 34);
    k.kvy += dirY * (isHeavy ? 62 : 34);

    const reach = (isHeavy ? 32 : 27) + k.lv * 1.1;
    const baseDmg = (isHeavy ? 22 : 14) + k.lv * 2.4;
    const kbForce = (isHeavy ? 195 : 132) + k.lv * 10;

    state.slashes.push({
      key: k.slashKey,
      x: k.x + dirX * 12,
      y: k.y + dirY * 12,
      ang: Math.atan2(dirY * CONFIG.ARENA_Y_SCALE, dirX),
      scale: (isHeavy ? 1.25 : 0.96) + k.lv * 0.035,
      life: 0.16,
      maxLife: 0.16,
    });

    if (k.isPlayer) audio.sfxSlash(k.combo);

    // Hit monsters
    for (const m of state.monsters) {
      if (m.falling) continue;
      const dx = m.x - k.x;
      const dy = m.y - k.y;
      const d = Math.hypot(dx, dy);
      if (d <= reach + m.radius) {
        const dot = (dx * dirX + dy * dirY) / (d || 1);
        if (dot > -0.15 || d < 15) {
          const nx = dx / (d || 1);
          const ny = dy / (d || 1);
          m.hp -= baseDmg;
          m.kvx += nx * kbForce * 1.25;
          m.kvy += ny * kbForce * 1.25;
          m.hitFlash = 0.14;
          m.windup = 0;
          m.lastAttackerId = k.id;
          spawnBurst(m.x, m.y, 6, "#e8ffff", 6, 48);
          if (k.isPlayer) audio.sfxHit(isHeavy);
          if (m.hp <= 0) {
            dropLoot(m);
            spawnBurst(m.x, m.y, 6, m.kind === "goblin" ? "#a8e058" : "#6ee035", 10, 56);
            m.dead = true;
          }
        }
      }
    }

    // Hit rival knights
    for (const o of state.knights) {
      if (o.id === k.id || o.status !== "active") continue;
      const dx = o.x - k.x;
      const dy = o.y - k.y;
      const d = Math.hypot(dx, dy);
      if (d <= reach + o.radius) {
        const dot = (dx * dirX + dy * dirY) / (d || 1);
        if (dot > -0.1 || d < 14) {
          const nx = dx / (d || 1);
          const ny = dy / (d || 1);
          applyDamageToKnight(o, k.id, baseDmg * 0.85, nx * kbForce, ny * kbForce, isHeavy);
        }
      }
    }
  }

  function performDash(k) {
    if (k.status !== "active" || k.dashCd > 0 || k.hitStun > 0.08) return;
    let dx = k.facingX;
    let dy = k.facingY;
    if (k.isPlayer && Math.hypot(state.input.moveX, state.input.moveY) > 0.15) {
      dx = state.input.moveX;
      dy = state.input.moveY;
    }
    const dl = Math.hypot(dx, dy) || 1;
    k.dashDirX = dx / dl;
    k.dashDirY = dy / dl;
    k.facingX = k.dashDirX;
    k.facingY = k.dashDirY;
    k.facingSign = k.dashDirX >= 0 ? 1 : -1;
    k.dashTimer = 0.22;
    k.dashCd = 1.35;
    k.afterimageTick = 0;
    spawnBurst(k.x, k.y, 4, k.accent, 6, 38);
    if (k.isPlayer) audio.sfxDash();
  }

  function updateAI(k, dt) {
    k.aiDecisionTimer -= dt;
    k.aiWantAtk = false;
    k.aiWantDash = false;

    const distFromCenter = Math.hypot(k.x, k.y);
    if (k.aiDecisionTimer <= 0) {
      k.aiDecisionTimer = 0.14 + Math.random() * 0.16;

      // Stay safe from open cliff in Phase 2
      if (!state.fenceIntact && distFromCenter > 68) {
        const len = distFromCenter || 1;
        k.aiDirX = -k.x / len;
        k.aiDirY = -k.y / len;
        if (distFromCenter > 78 && k.dashCd <= 0) k.aiWantDash = true;
        return;
      }

      // Priority scoring based on persona
      let target = null;
      let bestScore = -1e9;

      // Look for nearby pickups
      for (const p of state.pickups) {
        const d = Math.hypot(p.x - k.x, p.y - k.y);
        let sc = 42 - d;
        if (p.kind === "heart" && k.hp < k.maxHp * 0.65) sc += 55;
        if (k.persona === "hunter") sc += 25;
        if (sc > bestScore) { bestScore = sc; target = { x: p.x, y: p.y, type: "pickup", d }; }
      }

      // Look for monsters
      for (const m of state.monsters) {
        if (m.falling) continue;
        const d = Math.hypot(m.x - k.x, m.y - k.y);
        let sc = (state.fenceIntact ? 92 : 48) - d;
        if (m.kind === "slime_king") sc += 45;
        if (k.persona === "hunter") sc += 32;
        if (sc > bestScore) { bestScore = sc; target = { x: m.x, y: m.y, type: "mob", d, obj: m }; }
      }

      // Look for rival knights
      for (const o of state.knights) {
        if (o.id === k.id || o.status !== "active" || o.barrierTimer > 0.3) continue;
        const d = Math.hypot(o.x - k.x, o.y - k.y);
        const oEdge = Math.hypot(o.x, o.y);
        let sc = (state.fenceIntact ? 46 : 96) - d * 0.9;
        if (k.persona === "rusher") sc += 32;
        if (k.persona === "opportunist") sc += (1 - o.hp / o.maxHp) * 52 + (oEdge > 50 ? 28 : 0);
        if (sc > bestScore) { bestScore = sc; target = { x: o.x, y: o.y, type: "knight", d, obj: o }; }
      }

      if (target) {
        const dx = target.x - k.x;
        const dy = target.y - k.y;
        const dl = Math.hypot(dx, dy) || 1;
        k.aiDirX = dx / dl;
        k.aiDirY = dy / dl;
        if ((target.type === "mob" || target.type === "knight") && target.d < 34) {
          k.aiWantAtk = true;
        }
        if (target.type === "knight" && target.d > 26 && target.d < 70 && k.dashCd <= 0 && !state.fenceIntact && Math.random() < 0.65) {
          k.aiWantDash = true;
        }
        if (target.type === "mob" && target.d > 38 && target.d < 66 && k.dashCd <= 0 && state.fenceIntact && Math.random() < 0.25) {
          k.aiWantDash = true;
        }
      } else {
        k.aiDirX = -k.x / (distFromCenter || 1);
        k.aiDirY = -k.y / (distFromCenter || 1);
      }
    }

    // Immediate swing check if target walked into reach
    if (!k.aiWantAtk && k.attackCd <= 0) {
      for (const m of state.monsters) {
        if (!m.falling && Math.hypot(m.x - k.x, m.y - k.y) < 28) { k.aiWantAtk = true; break; }
      }
      if (!k.aiWantAtk) {
        for (const o of state.knights) {
          if (o.id !== k.id && o.status === "active" && o.barrierTimer <= 0 && Math.hypot(o.x - k.x, o.y - k.y) < 30) {
            k.aiWantAtk = true;
            break;
          }
        }
      }
    }
  }

  function updateKnight(k, dt) {
    k.animTime += dt;
    if (k.attackTimer > 0) k.attackTimer -= dt;
    if (k.attackCd > 0) k.attackCd -= dt;
    if (k.comboReset > 0) k.comboReset -= dt;
    if (k.dashCd > 0) k.dashCd -= dt;
    if (k.hitFlash > 0) k.hitFlash -= dt;
    if (k.hitStun > 0) k.hitStun -= dt;
    if (k.barrierTimer > 0) k.barrierTimer -= dt;

    if (k.status === "falling") {
      k.statusTimer += dt;
      k.x += k.kvx * dt * 0.45;
      k.y += k.kvy * dt * 0.45;
      k.z -= 125 * dt;
      if (k.statusTimer >= CONFIG.RESPAWN_FALL_TIME) {
        // Award KO if recently hit
        if (k.lastAttackerId !== null && state.elapsed - k.lastHitTime <= 5.5) {
          const killer = state.knights[k.lastAttackerId];
          if (killer) {
            killer.ko++;
            killer.hp = Math.min(killer.maxHp, killer.hp + 20);
            grantXp(killer, 3);
            spawnPopup("ko", killer.x, killer.y, 20);
            spawnBurst(killer.x, killer.y, 12, "#ffe470", 14, 65);
          }
          audio.sfxKo();
          state.shake = Math.max(state.shake, 5.5);
        }
        k.falls++;
        k.lastAttackerId = null;
        startParachuteRespawn(k);
      }
      return;
    }

    if (k.status === "parachute") {
      k.statusTimer += dt;
      k.z -= CONFIG.PARACHUTE_SPEED * dt;
      k.x = Math.sin(k.statusTimer * 4.2 + k.swaySeed) * 6;
      k.y = 0;
      if (Math.random() < dt * 16) {
        const a = Math.random() * Math.PI * 2;
        const rr = 8 + Math.random() * 18;
        spawnParticle(Math.cos(a) * rr, Math.sin(a) * rr, 2, 0, 0, 26 + Math.random() * 20, "#6bf5ff", 1, 0.45, 0);
      }
      if (k.z <= 0) {
        k.z = 0;
        k.x = 0;
        k.y = 0;
        k.status = "active";
        k.barrierTimer = CONFIG.BARRIER_DURATION;
        spawnBurst(0, 0, 12, "#ebffff", 14, 52);
        spawnBurst(0, 0, 6, "#6bf5ff", 10, 42);
        if (k.isPlayer) audio.sfxLand();
      }
      return;
    }

    // Active gameplay movement
    let moveX = 0;
    let moveY = 0;
    if (k.isPlayer) {
      moveX = state.input.moveX;
      moveY = state.input.moveY;
      // Merge keyboard WASD / Arrows if stick not held
      if (state.input.stickPointerId === null) {
        let kx = 0, ky = 0;
        if (state.input.keys.ArrowLeft || state.input.keys.KeyA) kx -= 1;
        if (state.input.keys.ArrowRight || state.input.keys.KeyD) kx += 1;
        if (state.input.keys.ArrowUp || state.input.keys.KeyW) ky -= 1;
        if (state.input.keys.ArrowDown || state.input.keys.KeyS) ky += 1;
        if (kx || ky) {
          const kl = Math.hypot(kx, ky);
          moveX = kx / kl;
          moveY = ky / kl;
        }
      }
      if (state.input.dashBuffer > 0) {
        state.input.dashBuffer = 0;
        performDash(k);
      }
      if (state.input.atkBuffer > 0) {
        state.input.atkBuffer = 0;
        performAttack(k);
      }
      if (state.input.atkPressed && k.attackCd <= 0) {
        performAttack(k);
      }
    } else {
      updateAI(k, dt);
      moveX = k.aiDirX;
      moveY = k.aiDirY;
      if (k.aiWantDash) performDash(k);
      if (k.aiWantAtk) performAttack(k);
    }

    const baseSpeed = 76 + k.lv * 2.2;
    if (k.dashTimer > 0) {
      k.dashTimer -= dt;
      k.vx = k.dashDirX * 195;
      k.vy = k.dashDirY * 195;
      k.afterimageTick -= dt;
      if (k.afterimageTick <= 0) {
        k.afterimageTick = 0.045;
        state.afterimages.push({ key: k.key, x: k.x, y: k.y, life: 0.18, maxLife: 0.18 });
      }
      // Dash shoulder tackle collisions!
      for (const m of state.monsters) {
        if (m.falling) continue;
        const dx = m.x - k.x;
        const dy = m.y - k.y;
        const d = Math.hypot(dx, dy);
        if (d < k.radius + m.radius + 4) {
          const nx = dx / (d || 1);
          const ny = dy / (d || 1);
          m.hp -= 12 + k.lv * 1.5;
          m.kvx = nx * 240;
          m.kvy = ny * 240;
          m.hitFlash = 0.16;
          m.lastAttackerId = k.id;
          spawnBurst(m.x, m.y, 6, k.accent, 6, 48);
          if (m.hp <= 0) {
            dropLoot(m);
            m.dead = true;
          }
        }
      }
      for (const o of state.knights) {
        if (o.id === k.id || o.status !== "active") continue;
        const dx = o.x - k.x;
        const dy = o.y - k.y;
        const d = Math.hypot(dx, dy);
        if (d < k.radius + o.radius + 5) {
          const nx = dx / (d || 1);
          const ny = dy / (d || 1);
          if (o.dashTimer > 0) {
            // Epic shield clash!
            k.kvx = -nx * 140;
            k.kvy = -ny * 140;
            o.kvx = nx * 140;
            o.kvy = ny * 140;
            k.dashTimer = 0;
            o.dashTimer = 0;
            spawnBurst((k.x + o.x) / 2, (k.y + o.y) / 2, 10, "#ffe470", 12, 70);
            state.hitstop = 0.05;
            audio.sfxHit(true);
          } else {
            applyDamageToKnight(o, k.id, 14 + k.lv * 1.6, nx * (225 + k.lv * 12), ny * (225 + k.lv * 12), true);
            k.dashTimer = 0.04;
            k.kvx = -nx * 45;
            k.kvy = -ny * 45;
          }
        }
      }
    } else if (k.hitStun > 0) {
      k.vx = 0;
      k.vy = 0;
    } else {
      // STRICT STOP ON RELEASE ("離したら必ず止める"): no residual voluntary drift!
      const mag = Math.hypot(moveX, moveY);
      if (mag > 0.01) {
        const clamped = Math.min(1, mag);
        const nx = moveX / mag;
        const ny = moveY / mag;
        k.vx = nx * baseSpeed * clamped;
        k.vy = ny * baseSpeed * clamped;
        k.facingX = nx;
        k.facingY = ny;
        if (Math.abs(nx) > 0.1) k.facingSign = nx > 0 ? 1 : -1;
      } else {
        k.vx = 0;
        k.vy = 0;
      }
    }

    // Apply voluntary move + knockback velocity
    k.x += (k.vx + k.kvx) * dt;
    k.y += (k.vy + k.kvy) * dt;

    // Decay knockback cleanly
    const damp = Math.exp(-8.5 * dt);
    k.kvx *= damp;
    k.kvy *= damp;
    if (Math.hypot(k.kvx, k.kvy) < 2) {
      k.kvx = 0;
      k.kvy = 0;
    }

    // Boundary check: Phase 1 Rune Fence bounce vs Phase 2 Cliff Fall!
    const dist = Math.hypot(k.x, k.y);
    if (state.fenceIntact) {
      const limit = CONFIG.FENCE_RADIUS - k.radius + 1;
      if (dist > limit) {
        const nx = k.x / dist;
        const ny = k.y / dist;
        k.x = nx * limit;
        k.y = ny * limit;
        const outVel = k.kvx * nx + k.kvy * ny;
        if (outVel > 24) {
          k.kvx -= nx * outVel * 1.65;
          k.kvy -= ny * outVel * 1.65;
          state.fenceRipples.push({ ang: Math.atan2(ny, nx), life: 0.35, maxLife: 0.35 });
          spawnBurst(k.x + nx * 6, k.y + ny * 6, 9, "#6bf5ff", 7, 45);
          if (k.isPlayer || outVel > 65) audio.sfxBounce();
        }
      }
    } else if (dist > CONFIG.FALL_RADIUS) {
      k.status = "falling";
      k.statusTimer = 0;
      k.z = 0;
      k.vx = 0;
      k.vy = 0;
      const nx = k.x / dist;
      const ny = k.y / dist;
      k.kvx = nx * Math.max(58, Math.hypot(k.kvx, k.kvy) * 0.65);
      k.kvy = ny * Math.max(58, Math.hypot(k.kvx, k.kvy) * 0.65);
      if (k.isPlayer) audio.sfxFall();
    }
  }

  function updateMonsters(dt) {
    for (let i = state.monsters.length - 1; i >= 0; i--) {
      const m = state.monsters[i];
      if (m.dead) {
        state.monsters.splice(i, 1);
        continue;
      }
      m.animTime += dt;
      if (m.hitFlash > 0) m.hitFlash -= dt;
      if (m.z > 0 && !m.falling) m.z = Math.max(0, m.z - 55 * dt);

      if (m.falling) {
        m.fallTimer += dt;
        m.z -= 115 * dt;
        m.x += m.kvx * dt * 0.45;
        m.y += m.kvy * dt * 0.45;
        if (m.fallTimer > 0.6) {
          if (m.lastAttackerId !== null) {
            const killer = state.knights[m.lastAttackerId];
            if (killer) grantXp(killer, m.xpDrop);
          }
          state.monsters.splice(i, 1);
        }
        continue;
      }

      // Find nearest active knight
      let nearest = null;
      let bestD = 999;
      for (const k of state.knights) {
        if (k.status !== "active") continue;
        const d = Math.hypot(k.x - m.x, k.y - m.y);
        if (d < bestD) { bestD = d; nearest = k; }
      }

      if (nearest && m.hitFlash <= 0) {
        const dx = nearest.x - m.x;
        const dy = nearest.y - m.y;
        const dl = Math.hypot(dx, dy) || 1;
        m.facingSign = dx >= 0 ? 1 : -1;
        if (m.windup > 0) {
          m.windup -= dt;
          m.vx = 0;
          m.vy = 0;
          if (m.windup <= 0) {
            m.swingTimer = 0.16;
            if (dl < m.radius + nearest.radius + 14) {
              applyDamageToKnight(nearest, null, m.dmg, (dx / dl) * m.kb, (dy / dl) * m.kb, m.kind === "slime_king");
            }
          }
        } else {
          if (m.swingTimer > 0) m.swingTimer -= dt;
          m.atkCd -= dt;
          if (dl < m.radius + nearest.radius + 10 && m.atkCd <= 0) {
            m.windup = m.kind === "goblin" ? 0.28 : 0.18;
            m.atkCd = m.kind === "goblin" ? 1.15 : 1.0;
          } else {
            m.vx = (dx / dl) * m.speed;
            m.vy = (dy / dl) * m.speed;
          }
        }
      } else {
        m.vx = 0;
        m.vy = 0;
      }

      m.x += (m.vx + m.kvx) * dt;
      m.y += (m.vy + m.kvy) * dt;
      const damp = Math.exp(-7.5 * dt);
      m.kvx *= damp;
      m.kvy *= damp;

      const dist = Math.hypot(m.x, m.y);
      if (state.fenceIntact) {
        const limit = CONFIG.FENCE_RADIUS - m.radius;
        if (dist > limit) {
          const nx = m.x / dist;
          const ny = m.y / dist;
          m.x = nx * limit;
          m.y = ny * limit;
          const outVel = m.kvx * nx + m.kvy * ny;
          if (outVel > 20) {
            m.kvx -= nx * outVel * 1.5;
            m.kvy -= ny * outVel * 1.5;
          }
        }
      } else if (dist > CONFIG.FALL_RADIUS) {
        m.falling = true;
        m.fallTimer = 0;
      }
    }
  }

  function updatePickups(dt) {
    for (let i = state.pickups.length - 1; i >= 0; i--) {
      const p = state.pickups[i];
      p.life -= dt;
      p.bob += dt * 4;
      if (p.life <= 0) { state.pickups.splice(i, 1); continue; }
      if (p.z > 0 || p.vz > 0) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vz -= 180 * dt;
        if (p.z <= 0) { p.z = 0; p.vz = 0; p.vx *= 0.2; p.vy *= 0.2; }
      }
      const dEdge = Math.hypot(p.x, p.y);
      if (dEdge > 78) {
        p.x = (p.x / dEdge) * 78;
        p.y = (p.y / dEdge) * 78;
      }
      // Magnet pull to nearest active knight
      let taker = null;
      let bestD = 34;
      for (const k of state.knights) {
        if (k.status !== "active") continue;
        const d = Math.hypot(k.x - p.x, k.y - p.y);
        if (d < bestD) { bestD = d; taker = k; }
      }
      if (taker) {
        const dx = taker.x - p.x;
        const dy = taker.y - p.y;
        const dl = Math.hypot(dx, dy) || 1;
        p.x += (dx / dl) * 125 * dt;
        p.y += (dy / dl) * 125 * dt;
        if (dl < 12) {
          if (p.kind === "xp") {
            grantXp(taker, 1);
            if (taker.isPlayer) audio.sfxXp();
          } else {
            taker.hp = Math.min(taker.maxHp, taker.hp + 30);
            spawnBurst(taker.x, taker.y, 10, "#ff8596", 8, 42);
            if (taker.isPlayer) audio.sfxHeal();
          }
          state.pickups.splice(i, 1);
        }
      }
    }
  }

  function updateWorldFx(dt) {
    for (const cl of state.clouds) {
      cl.x += cl.speed * dt;
      if (cl.x > 290) cl.x = -290;
    }
    for (let i = state.slashes.length - 1; i >= 0; i--) {
      state.slashes[i].life -= dt;
      if (state.slashes[i].life <= 0) state.slashes.splice(i, 1);
    }
    for (let i = state.afterimages.length - 1; i >= 0; i--) {
      state.afterimages[i].life -= dt;
      if (state.afterimages[i].life <= 0) state.afterimages.splice(i, 1);
    }
    for (let i = state.fenceRipples.length - 1; i >= 0; i--) {
      state.fenceRipples[i].life -= dt;
      if (state.fenceRipples[i].life <= 0) state.fenceRipples.splice(i, 1);
    }
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) { state.particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z = Math.max(-60, pt.z + pt.vz * dt);
      pt.vz -= pt.grav * dt;
    }
    for (let i = state.shards.length - 1; i >= 0; i--) {
      const sh = state.shards[i];
      sh.life -= dt;
      if (sh.life <= 0) { state.shards.splice(i, 1); continue; }
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      sh.vz -= 165 * dt;
      sh.rot += sh.vrot * dt;
    }
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pp = state.popups[i];
      pp.life -= dt;
      pp.z += 22 * dt;
      if (pp.life <= 0) state.popups.splice(i, 1);
    }
    if (state.shake > 0) state.shake = Math.max(0, state.shake - 18 * dt);
    if (state.flash > 0) state.flash = Math.max(0, state.flash - 2.1 * dt);
    if (state.banner.timer > 0) {
      state.banner.timer -= dt;
      if (state.banner.timer <= 0) els.bannerLayer.classList.add("hidden");
    }
    const anyChute = state.knights.some((k) => k.status === "parachute");
    const targetAlpha = anyChute ? 1 : 0;
    state.magicCircleAlpha += (targetAlpha - state.magicCircleAlpha) * Math.min(1, dt * 6);
  }

  function stepSimulation(rawDt) {
    const dt = Math.min(CONFIG.FIXED_DT_CAP, Math.max(0, rawDt));
    state.worldTime += dt;
    if (state.mode !== "playing") {
      updateWorldFx(dt);
      return;
    }

    if (state.hitstop > 0) {
      state.hitstop -= dt;
      return;
    }

    state.elapsed += dt;
    if (state.input.atkBuffer > 0) state.input.atkBuffer -= dt;
    if (state.input.dashBuffer > 0) state.input.dashBuffer -= dt;

    // Countdown pips at 27, 28, 29 before Rune Shatter!
    if (state.fenceIntact && state.elapsed >= 27 && state.elapsed < 30) {
      const sec = Math.ceil(30 - state.elapsed);
      if (sec !== state.lastHuntCd && sec >= 1 && sec <= 3) {
        state.lastHuntCd = sec;
        audio.sfxCountdown(false);
        showBanner(`ui_cd_${sec}.png`, 0.8);
      }
    }

    if (state.elapsed >= CONFIG.HUNT_DURATION && !state.shatterTriggered) {
      triggerFenceShatter();
    }

    // Match end countdown at 87, 88, 89
    if (state.elapsed >= 87 && state.elapsed < CONFIG.TOTAL_DURATION) {
      const sec = Math.ceil(CONFIG.TOTAL_DURATION - state.elapsed);
      if (sec !== state.lastEndCd && sec >= 1 && sec <= 3) {
        state.lastEndCd = sec;
        audio.sfxCountdown(false);
        showBanner(`ui_cd_${sec}.png`, 0.8);
      }
    }

    if (state.elapsed >= CONFIG.TOTAL_DURATION) {
      finishMatch();
      return;
    }

    // Monster spawning cadence
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnMonster();
      state.spawnTimer = state.fenceIntact ? 2.15 : 4.2;
    }
    state.kingTimer -= dt;
    if (state.kingTimer <= 0) {
      spawnMonster("slime_king");
      state.kingTimer = state.fenceIntact ? 42 : 999;
    }

    // Solid knight-to-knight separation
    for (let i = 0; i < state.knights.length; i++) {
      for (let j = i + 1; j < state.knights.length; j++) {
        const a = state.knights[i];
        const b = state.knights[j];
        if (a.status !== "active" || b.status !== "active") continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const minD = a.radius + b.radius;
        if (d > 0.01 && d < minD) {
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }

    for (const k of state.knights) updateKnight(k, dt);
    updateMonsters(dt);
    updatePickups(dt);
    updateWorldFx(dt);
  }

  function finishMatch() {
    state.elapsed = CONFIG.TOTAL_DURATION;
    audio.stopBgm();
    releaseAllInputs();
    const ranked = getRankedKnights();
    const top = ranked[0];
    const second = ranked[1];
    const player = state.knights[0];
    const isDraw = top.ko === second.ko && (top.id === player.id || second.id === player.id) && top.lv === second.lv;
    if (isDraw) {
      els.resultBanner.src = "assets/ui_banner_draw.png";
      audio.sfxWin();
    } else if (top.id === player.id) {
      els.resultBanner.src = "assets/ui_banner_win.png";
      audio.sfxWin();
    } else {
      els.resultBanner.src = "assets/ui_banner_lose.png";
      audio.sfxLose();
    }
    buildResultList(ranked);
    setMode("result");
  }

  function getRankedKnights() {
    return [...state.knights].sort((a, b) => {
      if (b.ko !== a.ko) return b.ko - a.ko;
      if (b.lv !== a.lv) return b.lv - a.lv;
      return a.falls - b.falls;
    });
  }

  // =========================================================================
  // 3. 描画 (RENDER)
  // =========================================================================
  function resizeCanvas() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Frame entire floating arena (224x248) + parachute headroom comfortably on both mobile & PC
    const scaleX = vw / 236;
    const scaleY = vw > vh ? vh / 316 : vh / 356;
    const pixelScale = clamp(Math.min(scaleX, scaleY), 1.35, 3.2);
    const cw = Math.max(200, Math.round(vw / pixelScale));
    const ch = Math.max(280, Math.round(vh / pixelScale));
    els.canvas.width = cw;
    els.canvas.height = ch;
    state.view.vw = vw;
    state.view.vh = vh;
    state.view.cw = cw;
    state.view.ch = ch;
    state.view.pixelScale = pixelScale;
    state.view.originX = Math.round(cw * 0.5);
    // Slightly lower on short screens so top banner clears the island
    state.view.originY = Math.round(vw < vh ? (vh < 680 ? ch * 0.46 : ch * 0.45) : ch * 0.49);
  }

  function toScreen(wx, wy, wz = 0, bob = 0) {
    return {
      x: Math.round(state.view.originX + wx),
      y: Math.round(state.view.originY + wy * CONFIG.ARENA_Y_SCALE - wz + bob),
    };
  }

  function drawRuneFenceArc(backHalf, bob) {
    const r = CONFIG.FENCE_RADIUS;
    const total = CONFIG.PILLAR_COUNT;
    const pulse = 0.7 + 0.3 * Math.sin(state.worldTime * 6.0);

    // Translucent cyan energy barrier ribbons between pillars
    if (state.fenceIntact) {
      for (let i = 0; i < total; i++) {
        const a0 = (i / total) * Math.PI * 2;
        const a1 = ((i + 1) / total) * Math.PI * 2;
        const midA = (a0 + a1) * 0.5;
        const isBack = Math.sin(midA) < 0;
        if (isBack !== backHalf) continue;

        const p0 = toScreen(Math.cos(a0) * r, Math.sin(a0) * r, 0, bob);
        const p1 = toScreen(Math.cos(a1) * r, Math.sin(a1) * r, 0, bob);

        // Energy wall quad (crisp luminous rune shield!)
        const urgent = state.elapsed > 26.5;
        ctx.save();
        ctx.globalAlpha = 0.34 * pulse + (urgent ? 0.16 * Math.abs(Math.sin(state.worldTime * 18)) : 0);
        ctx.fillStyle = urgent ? "#ff6e8a" : "#28dcf8";
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y - 2);
        ctx.lineTo(p1.x, p1.y - 2);
        ctx.lineTo(p1.x, p1.y - 18);
        ctx.lineTo(p0.x, p0.y - 18);
        ctx.closePath();
        ctx.fill();
        // Glowing double horizontal rune rails
        ctx.globalAlpha = 0.92 * pulse;
        ctx.strokeStyle = urgent ? "#ffe4e8" : "#d8ffff";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y - 16);
        ctx.lineTo(p1.x, p1.y - 16);
        ctx.moveTo(p0.x, p0.y - 9);
        ctx.lineTo(p1.x, p1.y - 9);
        ctx.stroke();
        // Mid-span diamond glyph
        const mx = Math.round((p0.x + p1.x) * 0.5);
        const my = Math.round((p0.y + p1.y) * 0.5) - 12;
        ctx.fillStyle = urgent ? "#fff0f4" : "#ebffff";
        ctx.fillRect(mx - 1, my - 2, 2, 4);
        ctx.fillRect(mx - 2, my - 1, 4, 2);
        ctx.restore();
      }
    }

    // Pillars (frame 0 intact, frame 1 broken stone stub!)
    const img = assets.pillar;
    if (img.complete) {
      const frame = state.fenceIntact ? 0 : 1;
      for (let i = 0; i < total; i++) {
        const a = (i / total) * Math.PI * 2;
        const isBack = Math.sin(a) < 0;
        if (isBack !== backHalf) continue;
        const p = toScreen(Math.cos(a) * r, Math.sin(a) * r, 0, bob);
        ctx.drawImage(img, frame * 14, 0, 14, 26, p.x - 7, p.y - 22, 14, 26);
      }
    }
  }

  function drawEntityKnight(k, bob) {
    const img = assets[`knight_${k.key}`];
    if (!img.complete) return;

    const p = toScreen(k.x, k.y, Math.max(0, k.z), bob);
    // Player subtle locator ring underneath feet
    if (k.status === "active" && k.isPlayer) {
      ctx.save();
      ctx.strokeStyle = "rgba(107, 245, 255, 0.82)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(p.x, toScreen(k.x, k.y, 0, bob).y + 1, 10, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Shadow on deck (only while over island)
    if (k.status !== "falling") {
      const sp = toScreen(k.x, k.y, 0, bob);
      const shrink = k.status === "parachute" ? clamp(1 - k.z / 135, 0.35, 1) : 1;
      ctx.fillStyle = "rgba(18, 22, 42, 0.38)";
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y + 1, 7 * shrink, 4 * shrink, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Select crisp sprite frame (24x24)
    let frame = 0;
    if (k.status === "parachute") frame = 7;
    else if (k.status === "falling" || k.hitStun > 0.04) frame = 6;
    else if (k.dashTimer > 0) frame = 5;
    else if (k.attackTimer > 0) frame = 4;
    else if (Math.hypot(k.vx, k.vy) > 6) frame = (Math.floor(k.animTime * 9) % 2) + 2;
    else frame = Math.floor(k.animTime * 2.5) % 2;

    const grow = 1 + (k.lv - 1) * 0.025;
    const drawScale = k.status === "falling" ? clamp(1 + k.z / 90, 0.35, 1) : grow;
    const dw = Math.round(24 * drawScale);
    const dh = Math.round(24 * drawScale);
    const fy = k.status === "falling" ? p.y - k.z : p.y;

    // Parachute canopy directly overhead!
    if (k.status === "parachute" && assets.parachute.complete) {
      const sway = Math.sin(k.statusTimer * 4.2 + k.swaySeed) * 0.14;
      ctx.save();
      ctx.translate(p.x, p.y - 16);
      ctx.rotate(sway);
      ctx.drawImage(assets.parachute, -16, -24, 32, 26);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, fy - 8);
    if (k.status === "falling") ctx.rotate(k.statusTimer * 9 * (k.facingSign || 1));
    ctx.scale(k.facingSign, 1);
    ctx.drawImage(img, frame * 24, 0, 24, 24, -Math.round(dw / 2), -Math.round(dh / 2), dw, dh);
    if (k.hitFlash > 0) {
      flashCtx.clearRect(0, 0, 24, 24);
      flashCtx.globalCompositeOperation = "source-over";
      flashCtx.drawImage(img, frame * 24, 0, 24, 24, 0, 0, 24, 24);
      flashCtx.globalCompositeOperation = "source-in";
      flashCtx.fillStyle = "#ffffff";
      flashCtx.fillRect(0, 0, 24, 24);
      ctx.globalAlpha = 0.78;
      ctx.drawImage(flashCanvas, 0, 0, 24, 24, -Math.round(dw / 2), -Math.round(dh / 2), dw, dh);
    }
    ctx.restore();

    // Leader crown icon above #1 knight (when >0 KO)
    const leader = getRankedKnights()[0];
    if (leader && leader.ko > 0 && leader.id === k.id && k.status === "active" && assets.crown.complete) {
      const cy = fy - Math.round(dh) - 4 + Math.round(Math.sin(state.worldTime * 5) * 1);
      ctx.drawImage(assets.crown, p.x - 6, cy, 12, 10);
    }

    // Translucent Spherical Invincibility Barrier!
    if ((k.barrierTimer > 0 || k.status === "parachute") && assets.barrier.complete) {
      const blink = k.barrierTimer < 0.7 && k.status === "active" ? Math.sin(state.worldTime * 28) > 0 : true;
      if (blink) {
        const bSize = Math.round(30 * grow + Math.sin(state.worldTime * 9) * 1.5);
        ctx.save();
        ctx.globalAlpha = k.status === "parachute" ? 0.58 : 0.88;
        ctx.drawImage(assets.barrier, p.x - Math.round(bSize / 2), fy - 9 - Math.round(bSize / 2), bSize, bSize);
        ctx.restore();
      }
    }

    // Tiny diegetic HP bar over damaged knights
    if (k.status === "active" && k.hp < k.maxHp) {
      const bw = 16;
      const bx = p.x - bw / 2;
      const by = fy - 24;
      ctx.fillStyle = "#16192c";
      ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
      ctx.fillStyle = k.isPlayer ? "#3de8b8" : "#ef3b53";
      ctx.fillRect(bx, by, Math.round(bw * clamp(k.hp / k.maxHp, 0, 1)), 2);
    }
  }

  function drawMonster(m, bob) {
    const img = assets[m.kind];
    if (!img.complete) return;
    const sp = toScreen(m.x, m.y, 0, bob);
    if (!m.falling) {
      ctx.fillStyle = "rgba(18, 22, 42, 0.34)";
      const sr = m.kind === "slime_king" ? 10 : 6;
      ctx.beginPath();
      ctx.ellipse(sp.x, sp.y + 1, sr, sr * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const p = toScreen(m.x, m.y, m.z, bob);
    const sz = m.kind === "slime_king" ? 24 : m.kind === "goblin" ? 20 : 16;
    let frame = 0;
    if (m.kind === "goblin") {
      if (m.windup > 0) frame = 3;
      else if (m.swingTimer > 0) frame = 4;
      else frame = (Math.floor(m.animTime * 6) % 2) + 1;
    } else {
      frame = m.hitFlash > 0 ? 3 : Math.floor(m.animTime * 4.5) % 3;
    }
    const hopY = !m.falling && m.kind !== "goblin" ? Math.round(Math.abs(Math.sin(m.animTime * 4.5)) * 2.5) : 0;
    ctx.save();
    ctx.translate(p.x, (m.falling ? p.y - m.z : p.y) - sz * 0.4 - hopY);
    if (m.facingSign < 0) ctx.scale(-1, 1);
    const ds = m.falling ? clamp(1 + m.z / 90, 0.35, 1) : 1;
    const dsz = Math.round(sz * ds);
    ctx.drawImage(img, frame * sz, 0, sz, sz, -Math.round(dsz / 2), -Math.round(dsz / 2), dsz, dsz);
    ctx.restore();

    if (m.hp < m.maxHp && !m.falling) {
      const bw = m.kind === "slime_king" ? 20 : 12;
      const bx = p.x - bw / 2;
      const by = p.y - sz - 2;
      ctx.fillStyle = "#16192c";
      ctx.fillRect(bx - 1, by - 1, bw + 2, 3);
      ctx.fillStyle = "#7be33b";
      ctx.fillRect(bx, by, Math.round(bw * clamp(m.hp / m.maxHp, 0, 1)), 1);
    }
  }

  function render() {
    const { cw, ch } = state.view;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, cw, ch);

    const shakeX = state.shake > 0.1 ? Math.round((Math.random() - 0.5) * state.shake * 2) : 0;
    const shakeY = state.shake > 0.1 ? Math.round((Math.random() - 0.5) * state.shake * 2) : 0;
    const bob = Math.round(Math.sin(state.worldTime * 1.55) * 2);

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 1. Parallax distant floating islands & clouds
    for (const cl of state.clouds) {
      const img = assets[cl.kind];
      if (!img.complete) continue;
      const cy = Math.round(state.view.originY + cl.y + (cl.bob ? Math.sin(state.worldTime + cl.bob) * 3 : 0));
      const cx = Math.round(state.view.originX + cl.x);
      ctx.save();
      ctx.globalAlpha = cl.kind === "islandFar" ? 0.72 : 0.85;
      ctx.drawImage(img, cx - Math.round(img.width / 2), cy - Math.round(img.height / 2));
      ctx.restore();
    }

    // 2. Falling knights behind cliff edge (back)
    for (const k of state.knights) {
      if (k.status === "falling" && k.y < 0) drawEntityKnight(k, bob);
    }

    // 3. Floating Arena Island (224x248, oval center at 112,82)
    if (assets.arena.complete) {
      ctx.drawImage(assets.arena, state.view.originX - 112, state.view.originY - 82 + bob);
    }

    // 4. Phase 2 danger rim shimmer once rune fence shatters!
    if (!state.fenceIntact) {
      ctx.save();
      ctx.strokeStyle = `rgba(255, 110, 125, ${0.28 + 0.16 * Math.sin(state.worldTime * 6)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(state.view.originX, state.view.originY + bob, CONFIG.FALL_RADIUS, CONFIG.FALL_RADIUS * CONFIG.ARENA_Y_SCALE, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Rotating Glowing Respawn Magic Circle in Center!
    if (state.magicCircleAlpha > 0.03 && assets.magicCircle.complete) {
      const cp = toScreen(0, 0, 0, bob);
      ctx.save();
      ctx.globalAlpha = state.magicCircleAlpha * (0.78 + 0.22 * Math.sin(state.worldTime * 8));
      ctx.translate(cp.x, cp.y);
      ctx.scale(1, 0.81);
      ctx.rotate(state.worldTime * 1.1);
      ctx.drawImage(assets.magicCircle, -32, -32, 64, 64);
      ctx.restore();

      // Soft vertical summoning light pillar
      ctx.save();
      ctx.globalAlpha = state.magicCircleAlpha * 0.18;
      ctx.fillStyle = "#8cf8ff";
      ctx.fillRect(cp.x - 16, cp.y - 108, 32, 108);
      ctx.restore();
    }

    // 6. Back Half of Rune Fence
    drawRuneFenceArc(true, bob);

    // 7. Afterimages
    for (const ai of state.afterimages) {
      const img = assets[`knight_${ai.key}`];
      if (!img.complete) continue;
      const p = toScreen(ai.x, ai.y, 0, bob);
      ctx.save();
      ctx.globalAlpha = 0.42 * (ai.life / ai.maxLife);
      ctx.drawImage(img, 5 * 24, 0, 24, 24, p.x - 12, p.y - 20, 24, 24);
      ctx.restore();
    }

    // 8. Y-Sorted Pickups, Monsters, and Active Knights
    const drawList = [];
    for (const pk of state.pickups) {
      drawList.push({ y: pk.y, fn: () => {
        const p = toScreen(pk.x, pk.y, pk.z + Math.sin(pk.bob) * 1.8, bob);
        const sp = toScreen(pk.x, pk.y, 0, bob);
        ctx.fillStyle = "rgba(18,22,42,0.28)";
        ctx.fillRect(sp.x - 2, sp.y, 5, 2);
        const img = pk.kind === "xp" ? assets.xpGem : assets.heart;
        if (img.complete) {
          const sz = pk.kind === "xp" ? 10 : 12;
          const f = Math.floor(state.worldTime * 5 + pk.bob) % 2;
          ctx.drawImage(img, f * sz, 0, sz, sz, p.x - sz / 2, p.y - sz + 1, sz, sz);
        }
      }});
    }
    for (const m of state.monsters) {
      if (!m.falling) drawList.push({ y: m.y, fn: () => drawMonster(m, bob) });
    }
    for (const k of state.knights) {
      if (k.status === "active") drawList.push({ y: k.y, fn: () => drawEntityKnight(k, bob) });
    }
    drawList.sort((a, b) => a.y - b.y);
    for (const item of drawList) item.fn();

    // 9. Sword Crescent Slash Arcs
    for (const sl of state.slashes) {
      const img = assets[`slash_${sl.key}`];
      if (!img.complete) continue;
      const p = toScreen(sl.x, sl.y, 8, bob);
      const f = sl.life > sl.maxLife * 0.45 ? 0 : 1;
      const s = 32 * sl.scale;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(sl.ang);
      ctx.drawImage(img, f * 32, 0, 32, 32, -s * 0.38, -s * 0.5, s, s);
      ctx.restore();
    }

    // 10. Front Half of Rune Fence
    drawRuneFenceArc(false, bob);

    // 11. Fence bounce ripples
    for (const rp of state.fenceRipples) {
      const p = toScreen(Math.cos(rp.ang) * CONFIG.FENCE_RADIUS, Math.sin(rp.ang) * CONFIG.FENCE_RADIUS, 10, bob);
      const rad = 5 + (1 - rp.life / rp.maxLife) * 14;
      ctx.save();
      ctx.strokeStyle = `rgba(190, 255, 255, ${rp.life / rp.maxLife})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 12. Falling entities over front rim
    for (const m of state.monsters) {
      if (m.falling) drawMonster(m, bob);
    }
    for (const k of state.knights) {
      if (k.status === "falling" && k.y >= 0) drawEntityKnight(k, bob);
    }

    // 13. Parachuting Knights (always crisp on top!)
    for (const k of state.knights) {
      if (k.status === "parachute") drawEntityKnight(k, bob);
    }

    // 14. Shattering Rune Shards
    if (assets.shard.complete) {
      for (const sh of state.shards) {
        const p = toScreen(sh.x, sh.y, sh.z, bob);
        ctx.save();
        ctx.globalAlpha = clamp(sh.life * 1.4, 0, 1);
        ctx.translate(p.x, p.y);
        ctx.rotate(sh.rot);
        ctx.drawImage(assets.shard, sh.variant * 8, 0, 8, 8, -4, -4, 8, 8);
        ctx.restore();
      }
    }

    // 15. Particles
    for (const pt of state.particles) {
      const p = toScreen(pt.x, pt.y, pt.z, bob);
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillRect(p.x, p.y, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    // 16. Floating Pixel Badges (LV UP! / KO!)
    for (const pp of state.popups) {
      const img = pp.kind === "lvup" ? assets.badge_lvup : assets.badge_ko;
      if (!img.complete) continue;
      const p = toScreen(pp.x, pp.y, pp.z, bob);
      ctx.save();
      ctx.globalAlpha = clamp(pp.life / (pp.maxLife * 0.4), 0, 1);
      ctx.drawImage(img, Math.round(p.x - img.width / 2), Math.round(p.y - img.height / 2));
      ctx.restore();
    }

    ctx.restore();

    // 17. Dramatic Shatter Flash
    if (state.flash > 0.01) {
      ctx.save();
      ctx.globalAlpha = clamp(state.flash, 0, 0.8);
      ctx.fillStyle = state.flashColor;
      ctx.fillRect(0, 0, cw, ch);
      ctx.restore();
    }
  }

  // =========================================================================
  // 4. 入力 (INPUT)
  // =========================================================================
  function releaseStick() {
    state.input.stickPointerId = null;
    state.input.moveX = 0;
    state.input.moveY = 0;
    els.stickLayer.classList.add("hidden");
    els.stickKnob.style.transform = "translate(0px, 0px)";
  }

  function releaseAllInputs() {
    releaseStick();
    state.input.atkPointerId = null;
    state.input.dashPointerId = null;
    state.input.atkPressed = false;
    state.input.dashPressed = false;
    state.input.atkBuffer = 0;
    state.input.dashBuffer = 0;
    els.btnAttack.classList.remove("pressed");
    els.btnDash.classList.remove("pressed");
    els.imgAttack.src = "assets/ui_btn_attack.png";
    els.imgDash.src = "assets/ui_btn_dash.png";
    state.input.keys = Object.create(null);
  }

  function updateStickFromPointer(clientX, clientY) {
    const dx = clientX - state.input.stickOriginX;
    const dy = clientY - state.input.stickOriginY;
    const dist = Math.hypot(dx, dy);
    const maxR = CONFIG.STICK_MAX_PX;
    const cl = Math.min(dist, maxR);
    const nx = dist > 0.001 ? dx / dist : 0;
    const ny = dist > 0.001 ? dy / dist : 0;
    const kx = nx * cl;
    const ky = ny * cl;
    els.stickKnob.style.transform = `translate(${kx}px, ${ky}px)`;
    const norm = cl / maxR;
    if (norm < 0.08) {
      state.input.moveX = 0;
      state.input.moveY = 0;
    } else {
      state.input.moveX = nx * norm;
      state.input.moveY = ny * norm;
    }
  }

  // Dynamic Stick on canvas using strict pointerId + setPointerCapture
  els.canvas.addEventListener("pointerdown", (e) => {
    if (state.mode !== "playing") return;
    if (state.input.stickPointerId !== null) return;
    e.preventDefault();
    audio.ensure();
    state.input.stickPointerId = e.pointerId;
    state.input.stickOriginX = e.clientX;
    state.input.stickOriginY = e.clientY;
    els.stickBase.style.left = `${e.clientX}px`;
    els.stickBase.style.top = `${e.clientY}px`;
    els.stickKnob.style.transform = "translate(0px, 0px)";
    els.stickLayer.classList.remove("hidden");
    try { els.canvas.setPointerCapture(e.pointerId); } catch (_) {}
    updateStickFromPointer(e.clientX, e.clientY);
  });

  els.canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== state.input.stickPointerId) return;
    e.preventDefault();
    updateStickFromPointer(e.clientX, e.clientY);
  });

  const onStickEnd = (e) => {
    if (e.pointerId !== state.input.stickPointerId) return;
    e.preventDefault();
    releaseStick();
  };
  els.canvas.addEventListener("pointerup", onStickEnd);
  els.canvas.addEventListener("pointercancel", onStickEnd);
  els.canvas.addEventListener("lostpointercapture", onStickEnd);

  // Attack Button (strict pointerId + setPointerCapture)
  els.btnAttack.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (state.mode !== "playing" || state.input.atkPointerId !== null) return;
    audio.ensure();
    state.input.atkPointerId = e.pointerId;
    state.input.atkPressed = true;
    state.input.atkBuffer = 0.16;
    els.btnAttack.classList.add("pressed");
    els.imgAttack.src = "assets/ui_btn_attack_down.png";
    try { els.btnAttack.setPointerCapture(e.pointerId); } catch (_) {}
  });
  const onAtkEnd = (e) => {
    if (e.pointerId !== state.input.atkPointerId) return;
    state.input.atkPointerId = null;
    state.input.atkPressed = false;
    els.btnAttack.classList.remove("pressed");
    els.imgAttack.src = "assets/ui_btn_attack.png";
  };
  els.btnAttack.addEventListener("pointerup", onAtkEnd);
  els.btnAttack.addEventListener("pointercancel", onAtkEnd);
  els.btnAttack.addEventListener("lostpointercapture", onAtkEnd);

  // Dash/Tackle Button (strict pointerId + setPointerCapture)
  els.btnDash.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (state.mode !== "playing" || state.input.dashPointerId !== null) return;
    audio.ensure();
    state.input.dashPointerId = e.pointerId;
    state.input.dashPressed = true;
    state.input.dashBuffer = 0.18;
    els.btnDash.classList.add("pressed");
    els.imgDash.src = "assets/ui_btn_dash_down.png";
    try { els.btnDash.setPointerCapture(e.pointerId); } catch (_) {}
  });
  const onDashEnd = (e) => {
    if (e.pointerId !== state.input.dashPointerId) return;
    state.input.dashPointerId = null;
    state.input.dashPressed = false;
    els.btnDash.classList.remove("pressed");
    els.imgDash.src = "assets/ui_btn_dash.png";
  };
  els.btnDash.addEventListener("pointerup", onDashEnd);
  els.btnDash.addEventListener("pointercancel", onDashEnd);
  els.btnDash.addEventListener("lostpointercapture", onDashEnd);

  // Prevent pinch-zoom, double-tap zoom, long-press context menu
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("dblclick", (e) => e.preventDefault());
  document.addEventListener("selectstart", (e) => e.preventDefault());
  document.addEventListener("gesturestart", (e) => e.preventDefault(), { passive: false });
  document.addEventListener("gesturechange", (e) => e.preventDefault(), { passive: false });
  document.addEventListener("gestureend", (e) => e.preventDefault(), { passive: false });
  document.addEventListener("touchmove", (e) => {
    if (e.touches && e.touches.length > 0) e.preventDefault();
  }, { passive: false });

  // Keyboard controls for PC testing/play
  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    state.input.keys[e.code] = true;
    if (e.code === "KeyP" || e.code === "Escape") {
      if (state.mode === "playing") pauseGame();
      else if (state.mode === "paused") resumeGame();
      return;
    }
    if (e.code === "KeyM") {
      toggleMute();
      return;
    }
    if (state.mode === "playing") {
      if (e.code === "Space" || e.code === "KeyZ" || e.code === "KeyJ") {
        audio.ensure();
        state.input.atkBuffer = 0.16;
        state.input.atkPressed = true;
      }
      if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "KeyX" || e.code === "KeyK") {
        audio.ensure();
        state.input.dashBuffer = 0.18;
      }
    }
  });
  window.addEventListener("keyup", (e) => {
    state.input.keys[e.code] = false;
    if (e.code === "Space" || e.code === "KeyZ" || e.code === "KeyJ") {
      state.input.atkPressed = false;
    }
  });

  // Pause on window blur / hidden tab
  window.addEventListener("blur", () => {
    releaseAllInputs();
    if (state.mode === "playing") pauseGame();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      releaseAllInputs();
      if (state.mode === "playing") pauseGame();
    }
  });

  window.addEventListener("resize", resizeCanvas);

  // =========================================================================
  // 5. UI
  // =========================================================================
  function renderDigits(container, text, tone = "w") {
    container.textContent = "";
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const fname = ch === ":" ? "colon" : ch === "/" ? "slash" : ch;
      const img = document.createElement("img");
      img.src = `assets/ui_d_${tone}_${fname}.png`;
      img.alt = "";
      img.draggable = false;
      container.appendChild(img);
    }
  }

  function setMode(mode) {
    state.mode = mode;
    els.screenTitle.classList.toggle("hidden", mode !== "title");
    els.screenPause.classList.toggle("hidden", mode !== "paused");
    els.screenResult.classList.toggle("hidden", mode !== "result");
    const showHud = mode === "playing" || mode === "paused";
    els.hudTop.classList.toggle("hidden", !showHud);
    els.controlsLayer.classList.toggle("hidden", mode !== "playing");
    if (mode !== "playing") {
      els.bannerLayer.classList.add("hidden");
      releaseAllInputs();
    }
  }

  function pauseGame() {
    if (state.mode !== "playing") return;
    releaseAllInputs();
    audio.stopBgm();
    setMode("paused");
  }

  function resumeGame() {
    if (state.mode !== "paused") return;
    setMode("playing");
    audio.startBgm(state.fenceIntact ? 1 : 2);
  }

  function toggleMute() {
    audio.setMuted(!audio.muted);
    els.imgSound.src = audio.muted ? "assets/ui_btn_sound_off.png" : "assets/ui_btn_sound_on.png";
  }

  function buildResultList(ranked) {
    els.resultList.textContent = "";
    ranked.forEach((k, idx) => {
      const row = document.createElement("div");
      row.className = "result-row" + (k.isPlayer ? " is-player" : "") + (idx === 0 ? " is-first" : "");

      const left = document.createElement("div");
      left.className = "result-left";
      const rankDigits = document.createElement("div");
      rankDigits.className = "digit-row";
      renderDigits(rankDigits, String(idx + 1), idx === 0 ? "g" : "w");
      left.appendChild(rankDigits);

      const port = document.createElement("img");
      port.className = "px result-port";
      port.src = `assets/ui_portrait_${k.key}.png`;
      port.alt = "";
      port.draggable = false;
      left.appendChild(port);

      if (idx === 0) {
        const crown = document.createElement("img");
        crown.className = "px result-crown";
        crown.src = "assets/crown_mini.png";
        crown.alt = "";
        crown.draggable = false;
        left.appendChild(crown);
      }

      const right = document.createElement("div");
      right.className = "result-right";
      const lvImg = document.createElement("img");
      lvImg.className = "px hud-lbl";
      lvImg.src = "assets/ui_lbl_lv.png";
      lvImg.alt = "";
      lvImg.draggable = false;
      const lvDigits = document.createElement("div");
      lvDigits.className = "digit-row";
      renderDigits(lvDigits, String(k.lv), "w");

      const koImg = document.createElement("img");
      koImg.className = "px hud-lbl hud-lbl-ko";
      koImg.src = "assets/ui_lbl_ko.png";
      koImg.alt = "";
      koImg.draggable = false;
      const koDigits = document.createElement("div");
      koDigits.className = "digit-row";
      renderDigits(koDigits, String(k.ko), idx === 0 ? "g" : "r");

      right.appendChild(lvImg);
      right.appendChild(lvDigits);
      right.appendChild(koImg);
      right.appendChild(koDigits);

      row.appendChild(left);
      row.appendChild(right);
      els.resultList.appendChild(row);
    });
  }

  function updateHud() {
    const p = state.knights[0];
    if (!p) return;

    const lvStr = String(p.lv);
    if (lvStr !== state.uiCache.lv) {
      state.uiCache.lv = lvStr;
      renderDigits(els.hudLv, lvStr, "g");
    }
    const koStr = String(p.ko);
    if (koStr !== state.uiCache.ko) {
      state.uiCache.ko = koStr;
      renderDigits(els.hudKo, koStr, "r");
    }
    els.hpFill.style.width = `${clamp((p.hp / p.maxHp) * 100, 0, 100)}%`;
    els.xpFill.style.width = `${clamp((p.xp / Math.max(1, p.nextXp)) * 100, 0, 100)}%`;

    // Timer displays countdown to shatter (00:30 -> 00:00), then KO Battle countdown (01:00 -> 00:00)
    const phase = state.fenceIntact ? 1 : 2;
    const rem = phase === 1
      ? Math.max(0, Math.ceil(CONFIG.HUNT_DURATION - state.elapsed))
      : Math.max(0, Math.ceil(CONFIG.TOTAL_DURATION - state.elapsed));
    const mm = String(Math.floor(rem / 60)).padStart(1, "0");
    const ss = String(rem % 60).padStart(2, "0");
    const tone = (phase === 1 && rem <= 5) || (phase === 2 && rem <= 10) ? "r" : phase === 1 ? "w" : "g";
    const tKey = `${tone}:${mm}:${ss}`;
    if (tKey !== state.uiCache.timer) {
      state.uiCache.timer = tKey;
      renderDigits(els.timerDigits, `${mm}:${ss}`, tone);
    }
    if (phase !== state.uiCache.phase) {
      state.uiCache.phase = phase;
      els.phaseIcon.src = phase === 1 ? "assets/ui_icon_lock.png" : "assets/ui_icon_clash.png";
    }

    // Mini 4-knight KO scoreboard
    const leader = getRankedKnights()[0];
    const leaderId = leader && leader.ko > 0 ? leader.id : -1;
    for (let i = 0; i < 4; i++) {
      const k = state.knights[i];
      const s = String(k.ko);
      if (s !== state.uiCache.scoreKOs[i]) {
        state.uiCache.scoreKOs[i] = s;
        renderDigits(els.scoreKOs[i], s, leaderId === i ? "g" : "w");
      }
      els.scoreChips[i].classList.toggle("is-leader", leaderId === i);
    }

    // Button cooldown curtain overlays
    els.dashCd.style.height = `${clamp((p.dashCd / 1.35) * 100, 0, 100)}%`;
    els.atkCd.style.height = `${clamp((p.attackCd / 0.34) * 100, 0, 100)}%`;
  }

  // Bind UI buttons
  els.btnPlay.addEventListener("click", () => {
    audio.ensure();
    resetMatch();
  });
  els.btnSound.addEventListener("click", () => {
    audio.ensure();
    toggleMute();
  });
  els.btnPause.addEventListener("click", () => {
    if (state.mode === "playing") pauseGame();
  });
  els.btnResume.addEventListener("click", resumeGame);
  els.btnPauseRetry.addEventListener("click", resetMatch);
  els.btnPauseTitle.addEventListener("click", () => {
    audio.stopBgm();
    setMode("title");
  });
  els.btnRetry.addEventListener("click", resetMatch);
  els.btnTitle.addEventListener("click", () => {
    audio.stopBgm();
    setMode("title");
  });

  // Expose minimal read-only state hook for automated inspection
  window.__GAME_DEBUG__ = {
    getState: () => ({
      mode: state.mode,
      elapsed: state.elapsed,
      fenceIntact: state.fenceIntact,
      stickActive: state.input.stickPointerId !== null,
      moveX: state.input.moveX,
      moveY: state.input.moveY,
      player: state.knights[0]
        ? {
            x: state.knights[0].x,
            y: state.knights[0].y,
            z: state.knights[0].z,
            vx: state.knights[0].vx,
            vy: state.knights[0].vy,
            lv: state.knights[0].lv,
            ko: state.knights[0].ko,
            hp: state.knights[0].hp,
            status: state.knights[0].status,
            barrierTimer: state.knights[0].barrierTimer,
          }
        : null,
      monsters: state.monsters.length,
    }),
    forceShatter: () => {
      if (state.mode === "playing") {
        state.elapsed = Math.max(state.elapsed, CONFIG.HUNT_DURATION);
        triggerFenceShatter();
      }
    },
    forceRespawnDemo: () => {
      if (state.mode === "playing" && state.knights[0]) {
        startParachuteRespawn(state.knights[0]);
      }
    },
    forceFinish: () => {
      if (state.mode === "playing") finishMatch();
    },
  };

  // Boot loop
  resizeCanvas();
  setMode("title");
  let lastTs = performance.now();
  function frame(ts) {
    const dt = (ts - lastTs) / 1000;
    lastTs = ts;
    stepSimulation(dt);
    render();
    if (state.mode === "playing" || state.mode === "paused") updateHud();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
