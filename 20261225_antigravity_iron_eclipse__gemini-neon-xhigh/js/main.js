// IRON ECLIPSE — Main Engine, Screen Flow, Tactical HUD, Preloader & Combat Orchestrator
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { MECHS, STAGES, CPU_LEVELS, getMechById, getStageById, getCpuById } from './config.js';
import { AudioEngine } from './audio.js';
import { MechRig } from './mech.js';
import { StageManager } from './stages.js';
import { VFXManager } from './vfx.js';
import { Fighter, SpringCamera, SwipeController, CpuAI } from './combat.js';

const UI_IMAGES = [
  'assets/ui/title_logo.png',
  'assets/ui/icon_melee.png',
  'assets/ui/icon_ranged.png',
  'assets/ui/reticle_lock.png',
  'assets/ui/damage_overlay.png',
  'assets/ui/emblem_falcon.png',
  'assets/ui/emblem_vanguard.png',
  'assets/ui/emblem_bastion.png',
  'assets/ui/emblem_wraith.png',
  'assets/ui/mech_falcon.png',
  'assets/ui/mech_vanguard.png',
  'assets/ui/mech_bastion.png',
  'assets/ui/mech_wraith.png',
  'assets/ui/stage_orbital.png',
  'assets/ui/stage_foundry.png',
  'assets/ui/stage_hangar.png',
];

class IronEclipseApp {
  constructor() {
    this.screen = 'boot'; // 'boot' | 'title' | 'garage' | 'battle' | 'result'
    this.selectedMechId = 'vanguard';
    this.selectedStageId = 'orbital';
    this.selectedCpuId = 'veteran';
    this.selectedEnemyId = 'random'; // 'random' or mech id
    this.garageTab = 'unit';

    this.audio = new AudioEngine();
    this.clock = new THREE.Clock();

    // Battle runtime state
    this.player = null;
    this.enemy = null;
    this.cpuAI = null;
    this.rangedHeld = false;
    this.battlePhase = 'idle'; // 'intro' | 'combat' | 'destruction' | 'done'
    this.battleTimer = 0;
    this.introTimer = 0;
    this.countdownStep = 4;
    this.hitstopTimer = 0;
    this.destructionTimer = 0;
    this.destructionStage = 0;
    this.winnerId = null;
    this.playerDisplayAP = 10000;
    this.enemyDisplayAP = 10000;
    this.damageFlash = 0;
    this.hitMarkerTimer = 0;
    this.apLowBeepTimer = 0;
    this.swipeHintTimer = 0;
    this.swipeFeedbackTimer = 0;
    this.firstMatchDone = false;

    // Preview / Garage 3D state
    this.previewRig = null;
    this.previewRotY = 0.45;
    this.previewDragActive = false;
    this.previewDragX = 0;
    this.titleOrbitAngle = 0;

    // Reusable vector
    this._projV = new THREE.Vector3();

    this._cacheDom();
    this._initRenderer();
    this._bindUIEvents();

    // Check optional headless studio capture mode for generating 3D card portraits
    const params = new URLSearchParams(window.location.search);
    const studioTarget = params.get('studio');
    if (studioTarget) {
      this._runStudioCaptureMode(studioTarget);
      return;
    }

    this._startBootPreload();
  }

  _cacheDom() {
    this.dom = {
      canvasWrap: document.getElementById('canvas-wrap'),
      screenBoot: document.getElementById('screen-boot'),
      bootBarFill: document.getElementById('boot-bar-fill'),
      bootPercent: document.getElementById('boot-percent'),
      bootStatus: document.getElementById('boot-status'),

      screenTitle: document.getElementById('screen-title'),
      btnTitleStart: document.getElementById('btn-title-start'),

      screenGarage: document.getElementById('screen-garage'),
      garagePreviewZone: document.getElementById('garage-preview-zone'),
      garageEmblem: document.getElementById('garage-emblem'),
      garageCode: document.getElementById('garage-code'),
      garageName: document.getElementById('garage-name'),
      garageRole: document.getElementById('garage-role'),
      garageDesc: document.getElementById('garage-desc'),
      garageMeleeName: document.getElementById('garage-melee-name'),
      garageRangedName: document.getElementById('garage-ranged-name'),
      statApVal: document.getElementById('stat-ap-val'),
      statApBar: document.getElementById('stat-ap-bar'),
      statMobBar: document.getElementById('stat-mob-bar'),
      statFireBar: document.getElementById('stat-fire-bar'),
      statEnBar: document.getElementById('stat-en-bar'),
      tabButtons: document.querySelectorAll('.garage-tab-btn'),
      tabUnit: document.getElementById('tab-unit'),
      tabStage: document.getElementById('tab-stage'),
      tabOpponent: document.getElementById('tab-opponent'),
      unitGrid: document.getElementById('unit-grid'),
      stageGrid: document.getElementById('stage-grid'),
      cpuGrid: document.getElementById('cpu-grid'),
      enemyGrid: document.getElementById('enemy-grid'),
      summaryPill: document.getElementById('sortie-summary'),
      btnSortie: document.getElementById('btn-launch-sortie'),
      btnGarageBack: document.getElementById('btn-garage-back'),

      screenBattle: document.getElementById('screen-battle'),
      damageOverlay: document.getElementById('damage-overlay'),
      reticleWrap: document.getElementById('reticle-wrap'),
      reticleImg: document.getElementById('reticle-img'),
      reticleDist: document.getElementById('reticle-dist'),
      reticleTag: document.getElementById('reticle-tag'),
      countdownEl: document.getElementById('battle-countdown'),
      swipeFeedback: document.getElementById('swipe-feedback'),
      swipeHint: document.getElementById('swipe-hint'),

      pEmblem: document.getElementById('hud-p-emblem'),
      pName: document.getElementById('hud-p-name'),
      pApNum: document.getElementById('hud-p-ap'),
      pApBox: document.getElementById('hud-p-ap-box'),
      pHpFill: document.getElementById('hud-p-hp-fill'),
      pHpTrail: document.getElementById('hud-p-hp-trail'),
      pLowWarn: document.getElementById('hud-p-low-warn'),

      eEmblem: document.getElementById('hud-e-emblem'),
      eName: document.getElementById('hud-e-name'),
      eCpuTag: document.getElementById('hud-e-cpu'),
      eApNum: document.getElementById('hud-e-ap'),
      eApBox: document.getElementById('hud-e-ap-box'),
      eHpFill: document.getElementById('hud-e-hp-fill'),
      eHpTrail: document.getElementById('hud-e-hp-trail'),

      hudTimer: document.getElementById('hud-timer'),
      hudDist: document.getElementById('hud-dist'),
      enFill: document.getElementById('hud-en-fill'),
      enWrap: document.getElementById('hud-en-wrap'),
      btnMelee: document.getElementById('btn-melee'),
      meleeCdFill: document.getElementById('melee-cd-fill'),
      meleeLabel: document.getElementById('melee-weapon-label'),
      btnRanged: document.getElementById('btn-ranged'),
      rangedLabel: document.getElementById('ranged-weapon-label'),
      btnAbort: document.getElementById('btn-battle-abort'),

      screenResult: document.getElementById('screen-result'),
      resBanner: document.getElementById('res-banner'),
      resSub: document.getElementById('res-sub'),
      resAp: document.getElementById('res-ap'),
      resTime: document.getElementById('res-time'),
      resDmg: document.getElementById('res-dmg'),
      resQb: document.getElementById('res-qb'),
      resMatchup: document.getElementById('res-matchup'),
      btnRematch: document.getElementById('btn-rematch'),
      btnResGarage: document.getElementById('btn-res-garage'),

      muteButtons: document.querySelectorAll('.btn-mute-toggle'),
    };
  }

  _initRenderer() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.4, 420);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.dom.canvasWrap.appendChild(this.renderer.domElement);

    // Metallic PBR Image-Based Lighting via RoomEnvironment!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.72;
    pmrem.dispose();

    // Lightweight Selective HDR Bloom Pipeline
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // Half-resolution bloom for silky mobile 60fps!
    const bloomRes = new THREE.Vector2(
      Math.max(256, Math.floor(window.innerWidth * 0.5)),
      Math.max(256, Math.floor(window.innerHeight * 0.5))
    );
    this.bloomPass = new UnrealBloomPass(bloomRes, 0.36, 0.34, 0.92);
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.stageManager = new StageManager(this.scene);
    this.vfx = new VFXManager(this.scene);
    this.springCam = new SpringCamera(this.camera);

    this.swipeCtrl = new SwipeController(this.dom.screenBattle, {
      onSwipe: (dir) => this._handlePlayerSwipe(dir),
      onMelee: () => this._handlePlayerMelee(),
      onRangedDown: () => this._handlePlayerRanged(true),
      onRangedUp: () => this._handlePlayerRanged(false),
    });

    window.addEventListener('resize', () => this._onResize());
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.max(256, Math.floor(w * 0.5)), Math.max(256, Math.floor(h * 0.5)));
  }

  _bindUIEvents() {
    // Global first-gesture audio unlock for mobile Safari/Chrome
    const unlockOnce = () => {
      this.audio.unlock();
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    // Mute toggles across screens
    this._syncMuteButtons();
    this.dom.muteButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.toggleMute();
        this._syncMuteButtons();
        this.audio.playSE('se_ui_cursor', { volume: 0.65 });
      });
    });

    // Title -> Garage
    this.dom.btnTitleStart.addEventListener('click', async () => {
      await this.audio.unlock();
      this.audio.playSE('se_ui_confirm', { volume: 0.8 });
      this.audio.playBGM('bgm_garage', 0.7);
      this.enterGarage();
    });

    // Garage back to title
    this.dom.btnGarageBack.addEventListener('click', () => {
      this.audio.playSE('se_ui_cursor', { volume: 0.7 });
      this.enterTitle();
    });

    // Garage tabs
    this.dom.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playSE('se_ui_cursor', { volume: 0.7 });
        this._setGarageTab(btn.dataset.tab);
      });
    });

    // Drag to rotate 3D mech in Garage preview!
    const pz = this.dom.garagePreviewZone;
    pz.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      this.previewDragActive = true;
      this.previewDragX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.previewDragActive) return;
      const dx = e.clientX - this.previewDragX;
      this.previewDragX = e.clientX;
      this.previewRotY += dx * 0.012;
    });
    window.addEventListener('pointerup', () => {
      this.previewDragActive = false;
    });

    // Launch Battle
    this.dom.btnSortie.addEventListener('click', async () => {
      await this.audio.unlock();
      this.audio.playSE('se_ui_confirm', { volume: 0.9 });
      this.startBattle();
    });

    // Battle Action Buttons (ONLY TWO!)
    this.dom.btnMelee.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._handlePlayerMelee();
    });

    this.dom.btnRanged.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._handlePlayerRanged(true);
    });
    const releaseRanged = () => this._handlePlayerRanged(false);
    this.dom.btnRanged.addEventListener('pointerup', releaseRanged);
    this.dom.btnRanged.addEventListener('pointercancel', releaseRanged);
    this.dom.btnRanged.addEventListener('pointerleave', releaseRanged);
    window.addEventListener('pointerup', releaseRanged);

    // Abort battle back to garage
    this.dom.btnAbort.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.playSE('se_ui_cursor', { volume: 0.75 });
      this._cleanupBattleEntities();
      this.audio.playBGM('bgm_garage', 0.6);
      this.enterGarage();
    });

    // Result Screen actions
    this.dom.btnRematch.addEventListener('click', () => {
      this.audio.playSE('se_ui_confirm', { volume: 0.85 });
      this.startBattle();
    });
    this.dom.btnResGarage.addEventListener('click', () => {
      this.audio.playSE('se_ui_cursor', { volume: 0.8 });
      this._cleanupBattleEntities();
      this.audio.playBGM('bgm_garage', 0.6);
      this.enterGarage();
    });
  }

  _syncMuteButtons() {
    const muted = this.audio.muted;
    this.dom.muteButtons.forEach((btn) => {
      btn.classList.toggle('is-muted', muted);
      btn.setAttribute('aria-label', muted ? 'サウンドON' : 'ミュート');
      btn.textContent = muted ? 'AUDIO OFF' : 'AUDIO ON';
    });
  }

  // -------------------------------------------------------------------------
  // Asset Preloader & Boot
  // -------------------------------------------------------------------------

  async _startBootPreload() {
    this._showScreen('boot');
    const audioEntries = this.audio.getAssetList();
    const total = UI_IMAGES.length + audioEntries.length;
    let loaded = 0;

    const updateProgress = (label) => {
      loaded++;
      const pct = Math.min(100, Math.round((loaded / total) * 100));
      this.dom.bootBarFill.style.width = `${pct}%`;
      this.dom.bootPercent.textContent = `${pct}%`;
      if (label) this.dom.bootStatus.textContent = `LOADING // ${label}`;
    };

    const imgPromise = Promise.all(
      UI_IMAGES.map(
        (src) =>
          new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              updateProgress(src.split('/').pop().toUpperCase());
              resolve();
            };
            img.onerror = () => {
              updateProgress(src.split('/').pop().toUpperCase());
              resolve();
            };
            img.src = src;
          })
      )
    );

    const audioPromise = this.audio.preloadRaw((key) => {
      updateProgress(key.toUpperCase());
    });

    await Promise.all([imgPromise, audioPromise]);
    this.dom.bootStatus.textContent = 'SYSTEMS NOMINAL // READY';
    this._buildGarageCards();

    setTimeout(() => {
      this.enterTitle();
      this._startMainLoop();
    }, 220);
  }

  _showScreen(name) {
    this.screen = name;
    this.dom.screenBoot.classList.toggle('active', name === 'boot');
    this.dom.screenTitle.classList.toggle('active', name === 'title');
    this.dom.screenGarage.classList.toggle('active', name === 'garage');
    this.dom.screenBattle.classList.toggle('active', name === 'battle');
    this.dom.screenResult.classList.toggle('active', name === 'result');
    this.swipeCtrl.enabled = name === 'battle';
  }

  // -------------------------------------------------------------------------
  // Title & Garage Modes
  // -------------------------------------------------------------------------

  enterTitle() {
    this._cleanupBattleEntities();
    this.audio.stopBoostLoop();
    this.stageManager.buildGarageStage();
    this._spawnPreviewMech(this.selectedMechId);
    this._showScreen('title');
  }

  enterGarage() {
    this._cleanupBattleEntities();
    this.audio.stopBoostLoop();
    if (!this.previewRig || this.stageManager.currentStage !== null) {
      this.stageManager.buildGarageStage();
      this._spawnPreviewMech(this.selectedMechId);
    }
    this._updateGarageStats();
    this._updateGarageSummary();
    this._setGarageTab('unit');
    this._showScreen('garage');
  }

  _spawnPreviewMech(mechId) {
    if (this.previewRig) {
      this.previewRig.dispose(this.scene);
      this.previewRig = null;
    }
    const spec = getMechById(mechId);
    this.previewRig = new MechRig(spec, true);
    this.previewRig.root.position.set(0, 0, 0);
    this.previewRig.root.rotation.y = this.previewRotY;
    this.scene.add(this.previewRig.root);
    // Subtle burst flash when swapping unit
    this.vfx.spawnRing(new THREE.Vector3(0, 0.25, 0), null, spec.palette.emissive, 1.8, 6.2, 0.35);
  }

  _buildGarageCards() {
    // 1. Unit selector cards
    this.dom.unitGrid.innerHTML = '';
    for (const m of MECHS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'select-card unit-card';
      card.dataset.id = m.id;
      card.style.setProperty('--accent', m.accentHex);
      card.innerHTML = `
        <div class="card-thumb-wrap">
          <img class="card-thumb" src="${m.portrait}" alt="${m.name}">
          <img class="card-emblem-mini" src="${m.emblem}" alt="">
          <span class="card-code">${m.code}</span>
        </div>
        <div class="card-meta">
          <div class="card-title">${m.name}</div>
          <div class="card-sub">${m.role}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        if (this.selectedMechId === m.id) return;
        this.selectedMechId = m.id;
        this.audio.playSE('se_ui_cursor', { volume: 0.78 });
        this._spawnPreviewMech(m.id);
        this._updateGarageStats();
        this._updateGarageSummary();
        this._syncCardSelections();
      });
      this.dom.unitGrid.appendChild(card);
    }

    // 2. Stage selector cards
    this.dom.stageGrid.innerHTML = '';
    for (const s of STAGES) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'select-card stage-card';
      card.dataset.id = s.id;
      card.innerHTML = `
        <div class="stage-thumb-wrap">
          <img class="stage-thumb" src="${s.preview}" alt="${s.name}">
          <span class="stage-env-tag">${s.envTag}</span>
        </div>
        <div class="stage-meta">
          <div class="card-title">${s.name}</div>
          <div class="card-sub">${s.nameJa}</div>
          <div class="stage-desc">${s.desc}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        this.selectedStageId = s.id;
        this.audio.playSE('se_ui_cursor', { volume: 0.75 });
        this._updateGarageSummary();
        this._syncCardSelections();
      });
      this.dom.stageGrid.appendChild(card);
    }

    // 3. CPU Difficulty cards
    this.dom.cpuGrid.innerHTML = '';
    for (const c of CPU_LEVELS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'select-card cpu-card';
      card.dataset.id = c.id;
      card.innerHTML = `
        <div class="cpu-head"><span class="cpu-lv">${c.label}</span> <strong>${c.name}</strong> <span class="cpu-ja">${c.nameJa}</span></div>
        <div class="cpu-desc">${c.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.selectedCpuId = c.id;
        this.audio.playSE('se_ui_cursor', { volume: 0.75 });
        this._updateGarageSummary();
        this._syncCardSelections();
      });
      this.dom.cpuGrid.appendChild(card);
    }

    // 4. Opponent Mech selector (RANDOM + 4 units)
    this.dom.enemyGrid.innerHTML = '';
    const enemyOptions = [{ id: 'random', code: 'AUTO', name: 'RANDOM', emblem: 'assets/ui/reticle_lock.png' }, ...MECHS];
    for (const e of enemyOptions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'enemy-chip';
      btn.dataset.id = e.id;
      btn.innerHTML = `<img src="${e.emblem}" alt=""><span>${e.name}</span>`;
      btn.addEventListener('click', () => {
        this.selectedEnemyId = e.id;
        this.audio.playSE('se_ui_cursor', { volume: 0.75 });
        this._updateGarageSummary();
        this._syncCardSelections();
      });
      this.dom.enemyGrid.appendChild(btn);
    }

    this._syncCardSelections();
  }

  _setGarageTab(tab) {
    this.garageTab = tab;
    this.dom.tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    this.dom.tabUnit.classList.toggle('active', tab === 'unit');
    this.dom.tabStage.classList.toggle('active', tab === 'stage');
    this.dom.tabOpponent.classList.toggle('active', tab === 'opponent');
  }

  _syncCardSelections() {
    this.dom.unitGrid.querySelectorAll('.unit-card').forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === this.selectedMechId);
    });
    this.dom.stageGrid.querySelectorAll('.stage-card').forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === this.selectedStageId);
    });
    this.dom.cpuGrid.querySelectorAll('.cpu-card').forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === this.selectedCpuId);
    });
    this.dom.enemyGrid.querySelectorAll('.enemy-chip').forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === this.selectedEnemyId);
    });
  }

  _updateGarageStats() {
    const m = getMechById(this.selectedMechId);
    this.dom.garageEmblem.src = m.emblem;
    this.dom.garageCode.textContent = m.code;
    this.dom.garageName.textContent = m.name;
    this.dom.garageRole.textContent = `${m.role} // ${m.roleEn}`;
    this.dom.garageDesc.textContent = m.desc;
    this.dom.garageMeleeName.textContent = m.melee.name;
    this.dom.garageRangedName.textContent = m.ranged.name;
    this.dom.statApVal.textContent = m.maxAP.toString();
    this.dom.statApBar.style.width = `${Math.round((m.maxAP / 16000) * 100)}%`;
    this.dom.statMobBar.style.width = `${m.stats.mobility}%`;
    this.dom.statFireBar.style.width = `${m.stats.firepower}%`;
    this.dom.statEnBar.style.width = `${m.stats.enScore}%`;
    this.dom.screenGarage.style.setProperty('--unit-accent', m.accentHex);
  }

  _updateGarageSummary() {
    const m = getMechById(this.selectedMechId);
    const s = getStageById(this.selectedStageId);
    const c = getCpuById(this.selectedCpuId);
    const enemyLabel = this.selectedEnemyId === 'random' ? 'RANDOM' : getMechById(this.selectedEnemyId).name;
    this.dom.summaryPill.textContent = `${m.name}  //  ${s.name}  //  VS ${enemyLabel} (${c.label} ${c.name})`;
  }

  // -------------------------------------------------------------------------
  // 1vs1 Battle Lifecycle
  // -------------------------------------------------------------------------

  _cleanupBattleEntities() {
    if (this.player) {
      this.player.rig.dispose(this.scene);
      this.player = null;
    }
    if (this.enemy) {
      this.enemy.rig.dispose(this.scene);
      this.enemy = null;
    }
    this.cpuAI = null;
    this.vfx.reset();
    this.rangedHeld = false;
  }

  startBattle() {
    if (this.previewRig) {
      this.previewRig.dispose(this.scene);
      this.previewRig = null;
    }
    this._cleanupBattleEntities();

    const pSpec = getMechById(this.selectedMechId);
    let eSpec;
    if (this.selectedEnemyId === 'random') {
      const pool = MECHS.filter((m) => m.id !== pSpec.id);
      eSpec = pool[Math.floor(Math.random() * pool.length)];
    } else {
      eSpec = getMechById(this.selectedEnemyId);
    }
    const stageSpec = getStageById(this.selectedStageId);
    const cpuSpec = getCpuById(this.selectedCpuId);

    this.stageManager.buildBattleStage(stageSpec);

    const pRig = new MechRig(pSpec, true);
    const eRig = new MechRig(eSpec, false);
    this.scene.add(pRig.root);
    this.scene.add(eRig.root);

    this.player = new Fighter('player', pSpec, pRig, new THREE.Vector3(0, 0, -34), 0);
    this.enemy = new Fighter('enemy', eSpec, eRig, new THREE.Vector3(0, 0, 34), Math.PI);
    this.cpuAI = new CpuAI(cpuSpec);

    // Initialize Battle HUD
    this.dom.pEmblem.src = pSpec.emblem;
    this.dom.pName.textContent = pSpec.name;
    this.dom.eEmblem.src = eSpec.emblem;
    this.dom.eName.textContent = eSpec.name;
    this.dom.eCpuTag.textContent = cpuSpec.label;
    this.dom.meleeLabel.textContent = pSpec.melee.name;
    this.dom.rangedLabel.textContent = pSpec.ranged.name;

    this.playerDisplayAP = pSpec.maxAP;
    this.enemyDisplayAP = eSpec.maxAP;
    this.dom.pApNum.textContent = `AP ${pSpec.maxAP}`;
    this.dom.eApNum.textContent = `AP ${eSpec.maxAP}`;
    this.dom.pHpFill.style.width = '100%';
    this.dom.pHpTrail.style.width = '100%';
    this.dom.eHpFill.style.width = '100%';
    this.dom.eHpTrail.style.width = '100%';
    this.dom.pApBox.classList.remove('ap-critical', 'ap-hit');
    this.dom.eApBox.classList.remove('ap-critical', 'ap-hit');
    this.dom.pLowWarn.classList.remove('visible');
    this.dom.damageOverlay.style.opacity = '0';

    // Reset battle state & intro camera
    this.battlePhase = 'intro';
    this.battleTimer = 0;
    this.introTimer = 0;
    this.countdownStep = 4;
    this.hitstopTimer = 0;
    this.destructionTimer = 0;
    this.destructionStage = 0;
    this.winnerId = null;
    this.damageFlash = 0;
    this.hitMarkerTimer = 0;
    this.apLowBeepTimer = 0;
    this.swipeHintTimer = this.firstMatchDone ? 0 : 4.8;
    this.dom.swipeHint.classList.toggle('visible', !this.firstMatchDone);

    // Snap camera to hero intro angle
    this.springCam.snapTo(new THREE.Vector3(9, 4.8, -24), new THREE.Vector3(0, 3.6, -34), 56);
    this._showScreen('battle');
    this.audio.playBGM('bgm_battle', 0.45);
    this.audio.playSE('se_lockon', { volume: 0.75 });
  }

  _handlePlayerSwipe(dir) {
    if (this.screen !== 'battle' || this.battlePhase !== 'combat' || !this.player || this.player.dead) return;
    this.swipeHintTimer = 0;
    this.dom.swipeHint.classList.remove('visible');

    const executed = this.player.tryExecuteBoost(
      dir,
      this.enemy,
      this.vfx,
      this.audio,
      (bType, bDir) => this.springCam.applyBoostKick(bType, bDir)
    );
    if (!executed) {
      // Queue into 170ms input buffer so rapid thumb flicks never feel dropped!
      this.player.queueBoost(dir);
    }

    const labelMap = {
      left: '<< QUICK BOOST',
      right: 'QUICK BOOST >>',
      up: '▲ ASSAULT BOOST',
      down: '▼ BACK BOOST',
    };
    this.dom.swipeFeedback.textContent = labelMap[dir];
    this.dom.swipeFeedback.className = `swipe-feedback visible dir-${dir}`;
    this.swipeFeedbackTimer = 0.42;
  }

  _handlePlayerMelee() {
    if (this.screen !== 'battle' || this.battlePhase !== 'combat' || !this.player || this.player.dead) return;
    if (this.player.tryMelee(this.enemy, this.audio)) {
      this.dom.btnMelee.classList.add('is-pressed');
      setTimeout(() => this.dom.btnMelee.classList.remove('is-pressed'), 160);
    }
  }

  _handlePlayerRanged(pressed) {
    this.rangedHeld = pressed;
    this.dom.btnRanged.classList.toggle('is-pressed', pressed);
    if (pressed && this.screen === 'battle' && this.battlePhase === 'combat' && this.player && !this.player.dead) {
      this.player.tryRanged(this.enemy, this.vfx, this.audio, 0.72);
    }
  }

  _onDamageDealt(victim, damage, staggerSec, hitPos, attackerId, weaponKind) {
    if (this.battlePhase !== 'combat') return;

    const attacker = attackerId === 'player' ? this.player : this.enemy;
    if (attacker) {
      attacker.damageDealt += damage;
      if (weaponKind !== 'melee') attacker.rangedHits++;
    }

    const killed = victim.takeDamage(damage, staggerSec);

    // Hit flash & HUD glitch trigger
    if (victim.id === 'player') {
      this.dom.pApBox.classList.remove('ap-hit');
      void this.dom.pApBox.offsetWidth;
      this.dom.pApBox.classList.add('ap-hit');
      this.damageFlash = Math.min(1.0, this.damageFlash + (damage > 900 ? 0.95 : 0.55));
      this.springCam.addShake(damage > 1000 ? 0.72 : 0.34);
    } else {
      this.dom.eApBox.classList.remove('ap-hit');
      void this.dom.eApBox.offsetWidth;
      this.dom.eApBox.classList.add('ap-hit');
      this.hitMarkerTimer = 0.18;
      this.springCam.addShake(damage > 1000 ? 0.55 : 0.18);
    }

    if (weaponKind === 'bazooka' || weaponKind === 'bazooka_splash') {
      this.audio.playSE('se_explosion', { volume: 0.42, pitch: 1.45, minInterval: 0.12 });
    } else if (weaponKind !== 'melee') {
      this.audio.playSE('se_hit_metal', { volume: victim.id === 'player' ? 0.78 : 0.62 });
    }

    if (killed) {
      this._triggerDestructionSequence(victim);
    }
  }

  _onMeleeHit(attacker, victim, meleeSpec, hitPos) {
    this.hitstopTimer = meleeSpec.hitstop;
    this.audio.playSE(meleeSpec.seHit, { volume: 0.95 });
    this._onDamageDealt(victim, meleeSpec.damage, meleeSpec.stagger, hitPos, attacker.id, 'melee');
  }

  _triggerDestructionSequence(doomedFighter) {
    this.battlePhase = 'destruction';
    this.destructionTimer = 0;
    this.destructionStage = 0;
    this.winnerId = doomedFighter.id === 'enemy' ? 'player' : 'enemy';
    this.hitstopTimer = 0.14; // Dramatic freeze-frame on lethal blow!
    this.rangedHeld = false;
    this.dom.btnRanged.classList.remove('is-pressed');
    this.audio.stopBoostLoop();

    // Lock dramatic slow-mo kill-cam orbit onto doomed mech!
    this.springCam.killCamTarget = doomedFighter;
    this.springCam.orbitAngle = Math.atan2(
      this.camera.position.z - doomedFighter.pos.z,
      this.camera.position.x - doomedFighter.pos.x
    );
    this.springCam.addShake(0.95);
    this.audio.playSE('se_explosion', { volume: 0.95, minInterval: 0 });
    this.vfx.burstExplosion(doomedFighter.getCenterPos(), 9.0, true);
  }

  _showResultScreen() {
    this.battlePhase = 'done';
    this.firstMatchDone = true;
    const isWin = this.winnerId === 'player';

    this.dom.resBanner.textContent = isWin ? 'VICTORY' : 'DEFEAT';
    this.dom.resBanner.className = `res-banner ${isWin ? 'win' : 'lose'}`;
    this.dom.resSub.textContent = isWin ? 'TARGET DESTROYED // MISSION ACCOMPLISHED' : 'SYSTEM FAILURE // UNIT DISABLED';
    this.dom.resAp.textContent = `${this.player.ap} / ${this.player.maxAP}`;
    this.dom.resTime.textContent = this._formatTime(this.battleTimer);
    this.dom.resDmg.textContent = `${this.player.damageDealt}`;
    this.dom.resQb.textContent = `${this.player.qbCount}`;
    this.dom.resMatchup.textContent = `${this.player.spec.code} ${this.player.spec.name}  VS  ${this.enemy.spec.code} ${this.enemy.spec.name} (${this.cpuAI.level.label})`;

    this.audio.playJingle(isWin ? 'victory' : 'defeat');
    this._showScreen('result');
  }

  _formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const ms = Math.floor((sec % 1) * 100);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
  }

  // -------------------------------------------------------------------------
  // Main Frame Loop
  // -------------------------------------------------------------------------

  _startMainLoop() {
    this.clock.start();
    const tick = () => {
      requestAnimationFrame(tick);
      const rawDt = Math.min(this.clock.getDelta(), 0.05);
      this._update(rawDt);
      this.composer.render();
    };
    tick();
  }

  _update(rawDt) {
    this.stageManager.update(rawDt);

    // 1. TITLE & GARAGE LIVE 3D PREVIEW
    if (this.screen === 'title' || this.screen === 'garage') {
      if (this.previewRig) {
        if (this.screen === 'title') {
          this.titleOrbitAngle += rawDt * 0.24;
          const isPortrait = this.camera.aspect < 0.85;
          const r = isPortrait ? 12.0 : 9.4;
          this.camera.position.set(Math.sin(this.titleOrbitAngle) * r, 4.7 + Math.sin(this.titleOrbitAngle * 0.7) * 0.45, Math.cos(this.titleOrbitAngle) * r);
          this.camera.lookAt(0, isPortrait ? 3.9 : 3.2, 0);
          this.previewRig.root.rotation.y = 0.2;
        } else {
          if (!this.previewDragActive) {
            this.previewRotY += rawDt * 0.42;
          }
          this.previewRig.root.rotation.y = this.previewRotY;
          const isPortrait = this.camera.aspect < 0.85;
          // Shift look target down slightly on portrait so mech stands proudly in upper half above the drawer!
          this.camera.position.set(0, 4.3, isPortrait ? 11.2 : 9.2);
          this.camera.lookAt(0, isPortrait ? 1.55 : 2.35, 0);
        }
        this.previewRig.updateAnimation(rawDt, { idleMode: true });
      }
      this.vfx.update(rawDt, this.stageManager, [], () => {});
      return;
    }

    // 2. BATTLE & RESULT BACKGROUND LOOP
    if (this.screen !== 'battle' && this.screen !== 'result') return;
    if (!this.player || !this.enemy) return;

    // Hitstop freeze frame (visceral melee/kill impact pause!)
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      this.springCam.addShake(0.0);
      return;
    }

    if (this.battlePhase === 'intro') {
      this.introTimer += rawDt;
      const introDur = 2.4;
      const step = Math.ceil((introDur - this.introTimer) / 0.75);
      if (step !== this.countdownStep) {
        this.countdownStep = step;
        if (step >= 1 && step <= 3) {
          this.dom.countdownEl.textContent = `${step}`;
          this.dom.countdownEl.className = 'battle-countdown show-num';
          this.audio.playSE('se_countdown_tick', { volume: 0.8 });
        }
      }

      this.player.update(rawDt, this.enemy, this.stageManager, this.vfx, this.audio, () => {}, null, false);
      this.enemy.update(rawDt, this.player, this.stageManager, this.vfx, this.audio, () => {}, null, false);
      this.springCam.updateBattle(rawDt, this.player, this.enemy, this.stageManager, 'intro', Math.min(1, this.introTimer / introDur));

      if (this.introTimer >= introDur) {
        this.battlePhase = 'combat';
        this.dom.countdownEl.textContent = 'ENGAGE';
        this.dom.countdownEl.className = 'battle-countdown show-go';
        this.audio.playSE('se_countdown_go', { volume: 0.88 });
        setTimeout(() => {
          this.dom.countdownEl.className = 'battle-countdown';
        }, 720);
      }
      this._updateBattleHUD(rawDt);
      return;
    }

    if (this.battlePhase === 'combat') {
      this.battleTimer += rawDt;

      // Sustained ranged fire while button or key held
      if (this.rangedHeld && !this.player.dead) {
        this.player.tryRanged(this.enemy, this.vfx, this.audio, 0.72);
      }

      // AI Decision Tick
      this.cpuAI.update(rawDt, this.enemy, this.player, this.stageManager, this.vfx, this.audio);

      // Update Both Fighters
      this.player.update(
        rawDt,
        this.enemy,
        this.stageManager,
        this.vfx,
        this.audio,
        (atk, vic, mSpec, pos) => this._onMeleeHit(atk, vic, mSpec, pos),
        (bType, bDir) => this.springCam.applyBoostKick(bType, bDir),
        true
      );
      this.enemy.update(
        rawDt,
        this.player,
        this.stageManager,
        this.vfx,
        this.audio,
        (atk, vic, mSpec, pos) => this._onMeleeHit(atk, vic, mSpec, pos),
        null,
        true
      );

      // Update Projectiles & Particles
      this.vfx.update(rawDt, this.stageManager, [this.player, this.enemy], (vic, dmg, stag, pos, atkId, kind) => {
        this._onDamageDealt(vic, dmg, stag, pos, atkId, kind);
      });

      // Continuous subtle booster turbine loop modulated by player speed!
      const pSpeed = this.player.vel.length();
      const boostInt = this.player.boostType ? 1.0 : Math.min(0.6, pSpeed / 32);
      this.audio.updateBoostLoop(boostInt, pSpeed / 48);

      // Update Second-Order Spring-Damper Lock-On Camera
      this.springCam.updateBattle(rawDt, this.player, this.enemy, this.stageManager, 'combat', 1);

      this._updateBattleHUD(rawDt);
      return;
    }

    if (this.battlePhase === 'destruction' || this.battlePhase === 'done') {
      // Dramatic Slow-Motion Destruction Sequence (0.24x time dilation!)
      const slowDt = rawDt * (this.battlePhase === 'destruction' ? 0.28 : 0.45);
      this.destructionTimer += rawDt;

      const doomed = this.winnerId === 'player' ? this.enemy : this.player;
      const corePos = doomed.getCenterPos();

      // Sequential chain explosions -> shatter armor parts -> black smoke pillars!
      if (this.battlePhase === 'destruction') {
        if (this.destructionStage === 0 && this.destructionTimer > 0.25) {
          this.destructionStage = 1;
          this.vfx.burstExplosion(corePos.clone().add(new THREE.Vector3(1.5, 0.8, -1.2)), 6.5, true);
          this.springCam.addShake(0.65);
          this.audio.playSE('se_hit_metal', { volume: 0.85, pitch: 0.65 });
        } else if (this.destructionStage === 1 && this.destructionTimer > 0.62) {
          this.destructionStage = 2;
          // Detach & launch all armor parts physically!
          doomed.rig.shatterIntoDebris(this.scene);
          this.vfx.burstExplosion(corePos, 11.5, true);
          this.vfx.spawnRing(corePos, null, 0xffaa33, 1.5, 22, 0.65);
          this.springCam.addShake(1.0);
        } else if (this.destructionStage === 2 && this.destructionTimer > 1.25) {
          this.destructionStage = 3;
          this.vfx.burstExplosion(corePos.clone().add(new THREE.Vector3(-1.8, 0.2, 1.4)), 7.5, false);
        }

        // Continuous rising black smoke & burning embers from wreckage
        if (Math.random() < 0.42) {
          this.vfx.spawnSmoke(
            corePos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, -1, (Math.random() - 0.5) * 3)),
            new THREE.Vector3((Math.random() - 0.5) * 2.5, 6 + Math.random() * 5, (Math.random() - 0.5) * 2.5),
            2.4,
            9.5,
            1.6,
            0x121318,
            0.78
          );
        }

        if (this.destructionTimer >= 2.65) {
          this._showResultScreen();
        }
      }

      // Advance debris physics & VFX in slow-mo!
      this.player.rig.updateAnimation(slowDt, { idleMode: !this.player.dead });
      this.enemy.rig.updateAnimation(slowDt, { idleMode: !this.enemy.dead });
      this.vfx.update(slowDt, this.stageManager, [], () => {});
      this.springCam.updateBattle(rawDt, this.player, this.enemy, this.stageManager, 'killcam', 1);
      this._updateBattleHUD(rawDt);
    }
  }

  _updateBattleHUD(dt) {
    if (!this.player || !this.enemy) return;

    // 1. Rapid digital roll-down AP counters (Armored Core iconic feel!)
    const rollSpeed = 9500 * dt;
    if (this.playerDisplayAP > this.player.ap) {
      this.playerDisplayAP = Math.max(this.player.ap, this.playerDisplayAP - Math.max(rollSpeed, (this.playerDisplayAP - this.player.ap) * 12 * dt));
    } else {
      this.playerDisplayAP = this.player.ap;
    }
    if (this.enemyDisplayAP > this.enemy.ap) {
      this.enemyDisplayAP = Math.max(this.enemy.ap, this.enemyDisplayAP - Math.max(rollSpeed, (this.enemyDisplayAP - this.enemy.ap) * 12 * dt));
    } else {
      this.enemyDisplayAP = this.enemy.ap;
    }

    this.dom.pApNum.textContent = `AP ${String(Math.round(this.playerDisplayAP)).padStart(5, '0')}`;
    this.dom.eApNum.textContent = `AP ${String(Math.round(this.enemyDisplayAP)).padStart(5, '0')}`;

    const pPct = (this.player.ap / this.player.maxAP) * 100;
    const pTrailPct = (this.playerDisplayAP / this.player.maxAP) * 100;
    this.dom.pHpFill.style.width = `${pPct}%`;
    this.dom.pHpTrail.style.width = `${pTrailPct}%`;

    const ePct = (this.enemy.ap / this.enemy.maxAP) * 100;
    const eTrailPct = (this.enemyDisplayAP / this.enemy.maxAP) * 100;
    this.dom.eHpFill.style.width = `${ePct}%`;
    this.dom.eHpTrail.style.width = `${eTrailPct}%`;

    // Low AP Warning (<= 30%)!
    const pLow = pPct <= 30 && this.player.ap > 0;
    const eLow = ePct <= 30 && this.enemy.ap > 0;
    this.dom.pApBox.classList.toggle('ap-critical', pLow || this.player.ap === 0);
    this.dom.eApBox.classList.toggle('ap-critical', eLow || this.enemy.ap === 0);
    this.dom.pLowWarn.classList.toggle('visible', pLow);

    if (pLow && this.battlePhase === 'combat') {
      this.apLowBeepTimer -= dt;
      if (this.apLowBeepTimer <= 0) {
        this.apLowBeepTimer = 2.6;
        this.audio.playSE('se_ap_low', { volume: 0.45 });
      }
    }

    // Damage / Low-AP Frame Overlay opacity
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
    const lowPulse = pLow ? 0.24 + 0.22 * (0.5 + 0.5 * Math.sin(performance.now() * 0.008)) : 0;
    this.dom.damageOverlay.style.opacity = String(Math.min(0.95, Math.max(this.damageFlash, lowPulse)));

    // 2. Timer & Distance Telemetry + Melee Range Highlight!
    const dist = Math.round(this.player.pos.distanceTo(this.enemy.pos));
    const inMeleeRange = dist <= this.player.spec.melee.lungeRange;
    this.dom.hudTimer.textContent = this._formatTime(this.battleTimer);
    this.dom.hudDist.textContent = `${dist}m`;
    this.dom.hudDist.classList.toggle('in-melee', inMeleeRange);

    // 3. EN Gauge
    const enPct = (this.player.en / this.player.maxEN) * 100;
    this.dom.enFill.style.width = `${enPct}%`;
    this.dom.enWrap.classList.toggle('en-depleted', this.player.enDepleted || enPct < 20);

    // 4. Melee Button Cooldown & Lunge-Ready Indicator
    const mCdRatio = this.player.meleeCooldown / this.player.spec.melee.cooldown;
    this.dom.meleeCdFill.style.transform = `scaleY(${Math.max(0, Math.min(1, mCdRatio))})`;
    this.dom.btnMelee.classList.toggle('is-cooling', mCdRatio > 0.02);
    this.dom.btnMelee.classList.toggle('in-range', inMeleeRange && mCdRatio <= 0.02);

    // 5. 3D-Projected Dynamic Lock-On Reticle!
    if (!this.enemy.dead && this.battlePhase !== 'done') {
      this._projV.copy(this.enemy.getCenterPos());
      this._projV.project(this.camera);
      const inFront = this._projV.z < 1.0;
      if (inFront) {
        const sx = (this._projV.x * 0.5 + 0.5) * window.innerWidth;
        const sy = (-this._projV.y * 0.5 + 0.5) * window.innerHeight;
        const clampX = Math.max(46, Math.min(window.innerWidth - 46, sx));
        const clampY = Math.max(84, Math.min(window.innerHeight - 150, sy));
        this.dom.reticleWrap.style.transform = `translate3d(${clampX}px, ${clampY}px, 0)`;
        this.dom.reticleWrap.style.opacity = '1';
        this.dom.reticleDist.textContent = `${dist}m`;
        this.dom.reticleTag.textContent = inMeleeRange ? 'BLADE LOCK' : 'FCS LOCK';
        this.dom.reticleWrap.classList.toggle('melee-lock', inMeleeRange);
      } else {
        this.dom.reticleWrap.style.opacity = '0';
      }
    } else {
      this.dom.reticleWrap.style.opacity = '0';
    }

    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      this.dom.reticleWrap.classList.add('hit-flash');
    } else {
      this.dom.reticleWrap.classList.remove('hit-flash');
    }

    // 6. Swipe feedback & first-match hint timers
    if (this.swipeFeedbackTimer > 0) {
      this.swipeFeedbackTimer -= dt;
      if (this.swipeFeedbackTimer <= 0) {
        this.dom.swipeFeedback.className = 'swipe-feedback';
      }
    }
    if (this.swipeHintTimer > 0) {
      this.swipeHintTimer -= dt;
      if (this.swipeHintTimer <= 0) {
        this.dom.swipeHint.classList.remove('visible');
      }
    }
  }

  // -------------------------------------------------------------------------
  // Studio 3D Asset Render Mode (?studio=mech_<id> | ?studio=stage_<id>)
  // Renders clean, dramatic studio-lit 3D card portraits & stage thumbnails!
  // -------------------------------------------------------------------------

  _runStudioCaptureMode(target) {
    document.querySelectorAll('.screen').forEach((el) => {
      el.classList.remove('active');
      el.style.display = 'none';
    });

    if (target.startsWith('mech_')) {
      const id = target.replace('mech_', '');
      const spec = getMechById(id);
      this.stageManager.buildGarageStage();
      const rig = new MechRig(spec, true);
      rig.root.position.set(0, 0, 0);
      rig.root.rotation.y = 0.46;
      rig.updateAnimation(0.016, { localVelZ: 10, boostType: null, idleMode: false });
      rig._setBladeExtension(0.88);
      this.scene.add(rig.root);

      const camScale = spec.scale;
      this.camera.fov = 38;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(3.2 * camScale, 4.3 * camScale, 9.4 * camScale);
      this.camera.lookAt(0, 3.25 * camScale, 0);

      const rim = new THREE.PointLight(spec.palette.emissive, 8.5, 22, 1.4);
      rim.position.set(-4.5, 5.5, -3.5);
      this.scene.add(rim);
    } else if (target.startsWith('stage_')) {
      const id = target.replace('stage_', '');
      const stageSpec = getStageById(id);
      this.stageManager.buildBattleStage(stageSpec);
      const pRig = new MechRig(getMechById('vanguard'), true);
      pRig.root.position.set(-14, 0, -10);
      pRig.root.rotation.y = 0.78;
      pRig.updateAnimation(0.016, { localVelZ: 20, boostType: 'ab' });
      this.scene.add(pRig.root);

      const eRig = new MechRig(getMechById('falcon'), false);
      eRig.root.position.set(16, 0, 14);
      eRig.root.rotation.y = -2.35;
      eRig.updateAnimation(0.016, { localVelX: 25, boostType: 'qb' });
      this.scene.add(eRig.root);

      this.camera.fov = 54;
      this.camera.updateProjectionMatrix();
      if (id === 'foundry') {
        this.camera.position.set(-12, 19, -46);
        this.camera.lookAt(2, 6, 8);
      } else {
        this.camera.position.set(-34, 18, -36);
        this.camera.lookAt(2, 5, 2);
      }
    }

    for (let i = 0; i < 4; i++) this.composer.render();
    window.__STUDIO_READY__ = true;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__IRON_ECLIPSE__ = new IronEclipseApp();
});
