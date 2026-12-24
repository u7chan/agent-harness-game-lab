(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  const UP = new THREE.Vector3(0, 1, 0);

  class GameEngine {
    constructor() {
      this.canvas = document.getElementById('game-canvas');
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 480);

      this.vfx = new CB.VFXManager(this.scene);
      this.ai = new CB.MechAI(2);

      // Selection state
      this.selectedMechId = 'vanguard';
      this.selectedStageId = 'aerodock';
      this.selectedCpuLvl = 2;

      // Scene objects
      this.stageObj = null;
      this.player = null;
      this.enemy = null;
      this.showcaseRig = null;

      // Game phase: 'title' | 'intro' | 'playing' | 'paused' | 'destroyed' | 'result'
      this.phase = 'title';
      this.elapsed = 0;
      this.matchTime = 0;
      this.timeLeft = CB.ROUND_TIME;
      this.phaseTimer = 0;
      this.hitstopTimer = 0;
      this.outcome = null;
      this.dodgeCount = 0;
      this.destroyedTarget = null;
      this.introStartCamPos = new THREE.Vector3();
      this.introStartCamLook = new THREE.Vector3();

      // Second-order spring-damper camera state
      this.camPos = new THREE.Vector3(0, 6, -15);
      this.camVel = new THREE.Vector3();
      this.camLook = new THREE.Vector3(0, 3, 10);
      this.camLookVel = new THREE.Vector3();
      this.camRoll = 0;
      this.camFov = 60;
      this.shakeMag = 0;
      this.playerHitVig = 0;

      // Input state
      this.rangedHeld = false;
      this.rangedPointerId = null;
      this.swipePointer = null;
      this.swipeConsumed = false;
      this.hasSwipedOnce = false;
      this.keys = new Set();

      // Fixed-step accumulator
      this.lastFrame = performance.now();
      this.accum = 0;

      // Reusable temp vectors
      this._tmpA = new THREE.Vector3();
      this._tmpB = new THREE.Vector3();
      this._tmpC = new THREE.Vector3();

      this.hud = new CB.HUDController({
        onSelectMech: (id) => this.selectMech(id),
        onSelectStage: (id) => this.selectStage(id),
        onSelectCpu: (lvl) => this.selectCpu(lvl),
        onSortie: () => this.startMatch(),
        onRematch: () => this.startMatch(),
        onReturnHangar: () => this.returnToTitle(),
        onTogglePause: () => this.togglePause(),
        onMeleeDown: () => {
          CB.audio.unlock();
          if (this.phase === 'playing') this.tryMelee(this.player);
        },
        onRangedDown: (pid) => {
          CB.audio.unlock();
          this.rangedHeld = true;
          this.rangedPointerId = pid;
          if (this.phase === 'playing') this.tryFireRanged(this.player, false, null);
        },
        onRangedUp: (pid) => {
          if (pid === this.rangedPointerId || pid == null) {
            this.rangedHeld = false;
            this.rangedPointerId = null;
          }
        },
      });

      this._bindInput();
      this._handleResize();
      window.addEventListener('resize', () => this._handleResize());

      this.hud.updateHangarSelection(this.selectedMechId, this.selectedStageId, this.selectedCpuLvl);
      this._loadStage(this.selectedStageId);
      this._spawnShowcaseMech(this.selectedMechId);
      this.hud.showScreen('title');

      this._loop = this._loop.bind(this);
      requestAnimationFrame(this._loop);
    }

    _handleResize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.width = w;
      this.height = h;
      this.aspect = w / Math.max(1, h);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = this.aspect;
      this.baseFov = this.aspect < 0.85 ? Math.min(76, 62 + (0.85 - this.aspect) * 30) : 58;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }

    _bindInput() {
      // Swipe / flick detection on canvas/open screen area
      const onPointerDown = (e) => {
        CB.audio.unlock();
        if (this.phase !== 'playing') return;
        if (e.target.closest('button')) return;
        if (this.swipePointer !== null) return;
        this.swipePointer = {
          id: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          lastX: e.clientX,
          lastY: e.clientY,
          startTime: performance.now(),
        };
        this.swipeConsumed = false;
      };

      const onPointerMove = (e) => {
        if (!this.swipePointer || e.pointerId !== this.swipePointer.id) return;
        if (this.phase !== 'playing' || this.swipeConsumed) return;
        const dx = e.clientX - this.swipePointer.startX;
        const dy = e.clientY - this.swipePointer.startY;
        const dist = Math.hypot(dx, dy);
        if (dist >= 28) {
          this._executeSwipe(dx, dy);
          this.swipeConsumed = true;
        }
      };

      const onPointerUp = (e) => {
        if (!this.swipePointer || e.pointerId !== this.swipePointer.id) return;
        if (this.phase === 'playing' && !this.swipeConsumed) {
          const dx = e.clientX - this.swipePointer.startX;
          const dy = e.clientY - this.swipePointer.startY;
          const dt = Math.max(16, performance.now() - this.swipePointer.startTime);
          if (Math.hypot(dx, dy) >= 18 && dt < 280) {
            this._executeSwipe(dx, dy);
          }
        }
        this.swipePointer = null;
        this.swipeConsumed = false;
      };

      window.addEventListener('pointerdown', onPointerDown, { passive: true });
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp, { passive: true });
      window.addEventListener('pointercancel', onPointerUp, { passive: true });

      // Keyboard fallback for desktop play & quick verification
      window.addEventListener('keydown', (e) => {
        CB.audio.unlock();
        if (e.repeat && (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyZ' || e.code === 'KeyP' || e.code === 'Escape')) {
          return;
        }
        this.keys.add(e.code);
        if (e.code === 'KeyP' || e.code === 'Escape') {
          if (this.phase === 'playing' || this.phase === 'paused') this.togglePause();
          return;
        }
        if (this.phase !== 'playing') return;
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.doDodge(this.player, -1);
        else if (e.code === 'ArrowRight' || e.code === 'KeyD') this.doDodge(this.player, 1);
        else if (e.code === 'ArrowUp' || e.code === 'KeyW') this.doApproach(this.player);
        else if (e.code === 'ArrowDown' || e.code === 'KeyS') this.doRetreat(this.player);
        else if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyZ') {
          e.preventDefault();
          this.tryMelee(this.player);
        } else if (e.code === 'KeyK' || e.code === 'KeyX' || e.code === 'KeyF') {
          this.rangedHeld = true;
          this.tryFireRanged(this.player, false, null);
        }
      });

      window.addEventListener('keyup', (e) => {
        this.keys.delete(e.code);
        if (e.code === 'KeyK' || e.code === 'KeyX' || e.code === 'KeyF') {
          this.rangedHeld = false;
        }
      });
    }

    _executeSwipe(dx, dy) {
      if (!this.hasSwipedOnce) {
        this.hasSwipedOnce = true;
        this.hud.hideSwipeHint();
      }
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx > 0) this.doDodge(this.player, 1);
        else this.doDodge(this.player, -1);
      } else {
        if (dy < 0) this.doApproach(this.player);
        else this.doRetreat(this.player);
      }
    }

    _loadStage(stageId) {
      if (this.stageObj) {
        this.stageObj.dispose();
        this.stageObj = null;
      }
      this.stageObj = CB.buildStage(this.scene, this.renderer, stageId);
    }

    _spawnShowcaseMech(mechId) {
      if (this.showcaseRig) {
        this.scene.remove(this.showcaseRig.root);
        this.showcaseRig.dispose();
        this.showcaseRig = null;
      }
      const spec = CB.getMech(mechId);
      const rig = CB.buildMech(spec, false);
      rig.root.position.set(0, spec.hoverHeight, 0);
      rig.baseRing.visible = true;
      this.scene.add(rig.root);
      this.showcaseRig = rig;
    }

    _clearBattleMechs() {
      if (this.player) {
        this.scene.remove(this.player.rig.root);
        this.player.rig.dispose();
        this.player = null;
      }
      if (this.enemy) {
        this.scene.remove(this.enemy.rig.root);
        this.enemy.rig.dispose();
        this.enemy = null;
      }
      this.vfx.clear();
    }

    _createActor(spec, isEnemy, spawnZ) {
      const rig = CB.buildMech(spec, isEnemy);
      rig.root.position.set(0, spec.hoverHeight, spawnZ);
      this.scene.add(rig.root);
      return {
        isEnemy,
        id: isEnemy ? 'enemy' : 'player',
        spec,
        rig,
        alive: true,
        hp: spec.maxHp,
        en: spec.maxEn,
        enDelayTimer: 0,
        pos: new THREE.Vector3(0, 0, spawnZ),
        vel: new THREE.Vector3(),
        yaw: isEnemy ? Math.PI : 0,
        autoStrafeDir: isEnemy ? -1 : 1,
        autoStrafeTimer: 2.8,
        rangeOffset: 0,

        qbTimer: 0,
        qbCooldown: 0,
        qbIframeTimer: 0,
        qbDirX: 0,
        qbDirZ: 0,
        ghostTimer: 0,

        ammo: spec.ranged.ammo,
        rangedCooldown: 0,
        reloadTimer: 0,
        burstRemaining: 0,
        burstTimer: 0,
        chargeTimer: 0,
        pendingShotOpts: null,

        meleePhase: 'idle', // 'idle' | 'windup' | 'active' | 'recovery'
        meleePhaseTimer: 0,
        meleeCooldown: 0,
        meleeDidHit: false,
        meleeCombo: 0,
        meleeTargetDir: new THREE.Vector3(0, 0, 1),

        staggerGauge: 0,
        staggerTimer: 0,
      };
    }

    selectMech(id) {
      CB.audio.playUiClick(false);
      this.selectedMechId = id;
      this.hud.updateHangarSelection(this.selectedMechId, this.selectedStageId, this.selectedCpuLvl);
      if (this.phase === 'title') {
        this._spawnShowcaseMech(id);
        this.vfx.spawnRing(new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(0, 1, 0), CB.getMech(id).colors.thruster, 0.8, 5.2, 0.35);
      }
    }

    selectStage(id) {
      CB.audio.playUiClick(false);
      this.selectedStageId = id;
      this.hud.updateHangarSelection(this.selectedMechId, this.selectedStageId, this.selectedCpuLvl);
      if (this.phase === 'title') {
        this._loadStage(id);
      }
    }

    selectCpu(lvl) {
      CB.audio.playUiClick(false);
      this.selectedCpuLvl = lvl;
      this.ai.setLevel(lvl);
      this.hud.updateHangarSelection(this.selectedMechId, this.selectedStageId, this.selectedCpuLvl);
    }

    _pickRivalMechId(playerId) {
      const others = CB.MECHS.filter((m) => m.id !== playerId);
      const idx = (this.selectedCpuLvl + Math.floor(Math.random() * others.length)) % others.length;
      return others[idx].id;
    }

    startMatch() {
      CB.audio.unlock();
      CB.audio.playSortie();
      this.hud.triggerWhiteFlash(0.32);

      // Capture current showcase camera for seamless fly-behind intro
      this.introStartCamPos.copy(this.camera.position);
      this.introStartCamLook.set(0, 3.0, 0);

      if (this.showcaseRig) {
        this.scene.remove(this.showcaseRig.root);
        this.showcaseRig.dispose();
        this.showcaseRig = null;
      }
      this._clearBattleMechs();

      const pSpec = CB.getMech(this.selectedMechId);
      const eSpec = CB.getMech(this._pickRivalMechId(this.selectedMechId));
      this.player = this._createActor(pSpec, false, -18);
      this.enemy = this._createActor(eSpec, true, 18);

      this.ai.setLevel(this.selectedCpuLvl);
      this.ai.reset();

      this.phase = 'intro';
      this.phaseTimer = 1.05;
      this.matchTime = 0;
      this.timeLeft = CB.ROUND_TIME;
      this.outcome = null;
      this.dodgeCount = 0;
      this.destroyedTarget = null;
      this.hitstopTimer = 0;
      this.shakeMag = 0;
      this.playerHitVig = 0;
      this.rangedHeld = false;
      this.keys.clear();

      this.hud.setupBattle(pSpec, eSpec, this.selectedCpuLvl);
      this.hud.showScreen('battle');
      this.hud.announce('ENGAGE', `VS ${eSpec.name} · ${CB.getCpuLevel(this.selectedCpuLvl).label}`, 1.15, 'cyan');
    }

    returnToTitle() {
      CB.audio.playUiClick(false);
      CB.audio.setThrusterLevel(0);
      this._clearBattleMechs();
      this.rangedHeld = false;
      this.keys.clear();
      this.phase = 'title';
      this._spawnShowcaseMech(this.selectedMechId);
      this.hud.showScreen('title');
    }

    togglePause() {
      CB.audio.playUiClick(false);
      if (this.phase === 'playing') {
        this.phase = 'paused';
        CB.audio.setThrusterLevel(0);
        this.hud.showScreen('pause');
      } else if (this.phase === 'paused') {
        this.phase = 'playing';
        this.lastFrame = performance.now();
        this.hud.showScreen('battle');
      }
    }

    // ---- Combat Actions ----
    _getBasis(actor, target) {
      const fwd = this._tmpA.subVectors(target.pos, actor.pos);
      fwd.y = 0;
      if (fwd.lengthSq() < 0.0001) fwd.set(0, 0, 1);
      fwd.normalize();
      // Right-handed screen RIGHT when looking along fwd from behind
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      return { fwd: fwd.clone(), right };
    }

    doDodge(actor, sideSign) {
      // sideSign: +1 = screen RIGHT, -1 = screen LEFT
      if (!actor || !actor.alive || actor.qbCooldown > 0 || actor.staggerTimer > 0) return;
      if (actor.en < actor.spec.qbEnCost) return;
      const target = actor.isEnemy ? this.player : this.enemy;
      const { right } = this._getBasis(actor, target);

      actor.en -= actor.spec.qbEnCost;
      actor.enDelayTimer = actor.spec.enRegenDelay;
      actor.qbCooldown = actor.spec.qbCooldown;
      actor.qbTimer = 0.25;
      actor.qbIframeTimer = actor.spec.qbIframe;
      // Interrupt melee recovery slightly for responsive AC cancel feel
      if (actor.meleePhase === 'recovery') {
        actor.meleePhase = 'idle';
      }

      actor.vel.addScaledVector(right, sideSign * actor.spec.qbImpulse);
      // Remember mech local X+: LEFT (+1), RIGHT (-1)
      actor.qbDirX = -sideSign;
      actor.qbDirZ = 0;

      // Thruster burst ring & sound
      const burstPos = actor.pos.clone().add(new THREE.Vector3(0, 2.8 + actor.spec.hoverHeight, 0));
      this.vfx.spawnRing(burstPos, right.clone().multiplyScalar(-sideSign), actor.spec.colors.thruster, 0.7, 3.8, 0.24);
      this.vfx.spawnSmoke(actor.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), '#cccccc', 0.9, 2.6, 0.42, 1.0);
      this.vfx.spawnAfterimage(actor.rig, actor.spec.colors.thruster);

      if (!actor.isEnemy) {
        this.dodgeCount++;
        CB.audio.playQuickBoost(actor.spec.id === 'bastion');
        this.shakeMag = Math.max(this.shakeMag, 0.28);
      } else {
        CB.audio.playQuickBoost(actor.spec.id === 'bastion');
      }
    }

    doApproach(actor) {
      if (!actor || !actor.alive || actor.qbCooldown > 0 || actor.staggerTimer > 0) return;
      if (actor.en < actor.spec.qbEnCost * 0.85) return;
      const target = actor.isEnemy ? this.player : this.enemy;
      const { fwd } = this._getBasis(actor, target);

      actor.en -= actor.spec.qbEnCost * 0.85;
      actor.enDelayTimer = actor.spec.enRegenDelay;
      actor.qbCooldown = actor.spec.qbCooldown * 0.92;
      actor.qbTimer = 0.26;
      actor.qbIframeTimer = actor.spec.qbIframe * 0.6;
      actor.qbDirX = 0;
      actor.qbDirZ = 1;
      actor.rangeOffset = Math.max(-14, actor.rangeOffset - 7);

      actor.vel.addScaledVector(fwd, actor.spec.approachImpulse);
      this.vfx.spawnRing(actor.pos.clone().add(new THREE.Vector3(0, 2.8, 0)), fwd.clone().negate(), actor.spec.colors.thruster, 0.8, 4.2, 0.26);
      this.vfx.spawnAfterimage(actor.rig, actor.spec.colors.thruster);
      if (!actor.isEnemy) {
        this.dodgeCount++;
        this.shakeMag = Math.max(this.shakeMag, 0.22);
        CB.audio.playQuickBoost(actor.spec.id === 'bastion');
      }
    }

    doRetreat(actor) {
      if (!actor || !actor.alive || actor.qbCooldown > 0 || actor.staggerTimer > 0) return;
      if (actor.en < actor.spec.qbEnCost * 0.85) return;
      const target = actor.isEnemy ? this.player : this.enemy;
      const { fwd } = this._getBasis(actor, target);

      actor.en -= actor.spec.qbEnCost * 0.85;
      actor.enDelayTimer = actor.spec.enRegenDelay;
      actor.qbCooldown = actor.spec.qbCooldown * 0.92;
      actor.qbTimer = 0.26;
      actor.qbIframeTimer = actor.spec.qbIframe * 0.7;
      actor.qbDirX = 0;
      actor.qbDirZ = -1;
      actor.rangeOffset = Math.min(16, actor.rangeOffset + 8);

      actor.vel.addScaledVector(fwd, -actor.spec.retreatImpulse);
      this.vfx.spawnRing(actor.pos.clone().add(new THREE.Vector3(0, 2.8, 0)), fwd, actor.spec.colors.thruster, 0.8, 4.0, 0.26);
      this.vfx.spawnAfterimage(actor.rig, actor.spec.colors.thruster);
      if (!actor.isEnemy) {
        this.dodgeCount++;
        this.shakeMag = Math.max(this.shakeMag, 0.22);
        CB.audio.playQuickBoost(actor.spec.id === 'bastion');
      }
    }

    tryFireRanged(actor, isCpu, cpuLvl) {
      if (!actor || !actor.alive || actor.staggerTimer > 0) return;
      if (actor.rangedCooldown > 0 || actor.reloadTimer > 0 || actor.chargeTimer > 0) return;
      if (actor.meleePhase !== 'idle' || actor.burstRemaining > 0) return;
      if (actor.ammo <= 0) {
        actor.reloadTimer = actor.spec.ranged.reloadTime;
        return;
      }

      const w = actor.spec.ranged;
      const telegraph = isCpu ? w.telegraph : Math.min(0.08, w.telegraph * 0.35);
      actor.rangedCooldown = w.cooldown;
      if (telegraph > 0.09) {
        actor.chargeTimer = telegraph;
        actor.pendingShotOpts = { isCpu, cpuLvl };
        if (isCpu) CB.audio.playWarning();
      } else {
        this._commitRangedBurst(actor, isCpu, cpuLvl);
      }
    }

    _commitRangedBurst(actor, isCpu, cpuLvl) {
      const w = actor.spec.ranged;
      actor.burstRemaining = w.burstCount;
      actor.burstTimer = 0;
      actor.pendingShotOpts = { isCpu, cpuLvl };
      this._spawnSingleShot(actor, isCpu, cpuLvl);
    }

    _spawnSingleShot(actor, isCpu, cpuLvl) {
      const w = actor.spec.ranged;
      const target = actor.isEnemy ? this.player : this.enemy;
      if (!target || !target.alive || actor.ammo <= 0) {
        actor.burstRemaining = 0;
        return;
      }
      actor.ammo--;
      actor.burstRemaining--;
      actor.burstTimer = w.burstGap;
      actor.rig.recoilKick = Math.min(1.5, actor.rig.recoilKick + w.recoil);

      const muzzlePos = actor.rig.getMuzzleWorldPos(new THREE.Vector3());
      const targetCenter = target.rig.getCenterWorldPos(new THREE.Vector3());

      // Predictive lead aiming (scaled for CPU difficulty!)
      const dist = muzzlePos.distanceTo(targetCenter);
      const flightTime = dist / Math.max(20, w.speed);
      const lead = isCpu ? (cpuLvl ? cpuLvl.leadFactor : 0.5) : 0.65;
      const aimPos = targetCenter.clone().addScaledVector(target.vel, flightTime * lead * 0.65);

      const dir = aimPos.sub(muzzlePos).normalize();
      const spread = w.spread + (isCpu && cpuLvl ? cpuLvl.spreadExtra : 0);
      dir.x += (Math.random() - 0.5) * spread * 2;
      dir.y += (Math.random() - 0.5) * spread * 1.1;
      dir.z += (Math.random() - 0.5) * spread * 2;

      // Missile salvo fans outward before homing in!
      if (w.type === 'missile') {
        const fan = (actor.burstRemaining - 1.5) * 0.35;
        const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
        dir.addScaledVector(side, fan);
        dir.y += 0.28 + Math.random() * 0.16;
      }
      dir.normalize();

      this.vfx.spawnProjectile({
        owner: actor.id,
        type: w.type,
        pos: muzzlePos,
        dir,
        speed: w.speed,
        damage: w.damage,
        color: w.color,
        radius: w.radius,
        life: w.life,
        turnRate: w.turnRate || 0,
        target,
        stagger: w.stagger,
      });

      CB.audio.playRanged(w.type, isCpu);

      if (!isCpu && w.type === 'rail') {
        this.shakeMag = Math.max(this.shakeMag, 0.65);
        this.camFov = Math.max(this.camFov, this.baseFov + 4.5);
        // Kickback slightly on heavy rail cannon
        actor.vel.addScaledVector(dir, -7.5);
      } else if (!isCpu) {
        this.shakeMag = Math.max(this.shakeMag, 0.08);
      }

      if (actor.ammo <= 0) {
        actor.burstRemaining = 0;
        actor.reloadTimer = w.reloadTime;
      }
    }

    tryMelee(actor) {
      if (!actor || !actor.alive || actor.staggerTimer > 0) return;
      if (actor.meleeCooldown > 0 || actor.meleePhase !== 'idle') return;
      if (actor.en < actor.spec.melee.enCost) return;

      const target = actor.isEnemy ? this.player : this.enemy;
      const dir = target.pos.clone().sub(actor.pos);
      dir.y = 0;
      if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
      dir.normalize();

      actor.en -= actor.spec.melee.enCost;
      actor.enDelayTimer = actor.spec.enRegenDelay;
      actor.chargeTimer = 0;
      actor.burstRemaining = 0;
      actor.meleePhase = 'windup';
      actor.meleePhaseTimer = actor.spec.melee.windup;
      actor.meleeDidHit = false;
      actor.meleeTargetDir.copy(dir);
      actor.meleeCooldown = actor.spec.melee.cooldown;

      if (actor.isEnemy) {
        CB.audio.playWarning();
      } else {
        CB.audio.playQuickBoost(false);
        this.camFov = Math.max(this.camFov, this.baseFov + 5.5);
      }
    }

    _applyDamage(victim, amount, hitPos, knockDir, knockMag, staggerGain, isMelee = false, isHeavy = false) {
      if (!victim.alive || this.phase !== 'playing') return;

      // Evasion i-frame window for crisp quick-boost dodging!
      if (!isMelee && victim.qbIframeTimer > 0) {
        this.vfx.spawnSparks(hitPos, 6, victim.spec.colors.thruster, 14, 0.7);
        return;
      }

      victim.hp = Math.max(0, victim.hp - amount);
      victim.rig.setHitFlash(1.0);
      victim.staggerGauge += staggerGain;
      if (victim.staggerGauge >= 100 && victim.staggerTimer <= 0) {
        victim.staggerGauge = 0;
        victim.staggerTimer = 0.72;
        victim.meleePhase = 'idle';
        CB.audio.playStagger();
        this.vfx.spawnRing(hitPos, null, '#ffbe33', 0.8, 6.2, 0.34);
      }

      if (knockDir && knockMag > 0) {
        victim.vel.addScaledVector(knockDir, knockMag);
      }

      this.vfx.spawnSparks(hitPos, isMelee ? 22 : isHeavy ? 18 : 9, isMelee ? '#fff099' : '#ffaa44', isMelee ? 28 : 18, isMelee ? 1.25 : 0.9);
      if (isMelee || isHeavy) {
        this.vfx.spawnFlash(hitPos, '#ffbe66', isMelee ? 4.8 : 3.5, 0.16);
      }

      // Projected floating digital damage number
      const screen = this._projectToScreen(hitPos);
      if (screen.visible) {
        this.hud.spawnDamagePopup(screen.x, screen.y, amount, isMelee || isHeavy, !victim.isEnemy);
      }

      this.hud.flashDamage(!victim.isEnemy, isMelee ? 0.8 : isHeavy ? 0.65 : 0.35);

      if (isMelee) {
        CB.audio.playMeleeHit(isHeavy);
        this.hitstopTimer = isHeavy ? 0.085 : 0.055;
        this.shakeMag = Math.max(this.shakeMag, isHeavy ? 1.05 : 0.78);
      } else {
        CB.audio.playHit(!victim.isEnemy, isHeavy);
        if (!victim.isEnemy) {
          this.playerHitVig = Math.max(this.playerHitVig, isHeavy ? 0.65 : 0.32);
          this.shakeMag = Math.max(this.shakeMag, isHeavy ? 0.62 : 0.24);
        } else if (isHeavy) {
          this.shakeMag = Math.max(this.shakeMag, 0.42);
        }
      }

      if (victim.hp <= 0) {
        this._triggerDestructionSequence(victim);
      }
    }

    _triggerDestructionSequence(loser) {
      loser.alive = false;
      this.destroyedTarget = loser;
      this.outcome = loser.isEnemy ? 'win' : 'lose';
      this.phase = 'destroyed';
      this.phaseTimer = 0;
      this.hitstopTimer = 0.09;
      this.shakeMag = 1.65;
      CB.audio.setThrusterLevel(0);
      CB.audio.playBigExplosion(0);
      this.hud.triggerWhiteFlash(0.88);
      this.hud.announce(
        loser.isEnemy ? 'TARGET DESTROYED' : 'CORE CRITICAL',
        loser.isEnemy ? '大破確認' : '機体大破',
        1.9,
        loser.isEnemy ? 'amber' : 'red'
      );

      this.vfx.triggerDestruction(loser.rig, (stageIdx) => {
        CB.audio.playBigExplosion(stageIdx);
        this.shakeMag = Math.max(this.shakeMag, stageIdx === 2 ? 2.1 : 1.1);
        if (stageIdx === 2) {
          this.hud.triggerWhiteFlash(0.92);
        }
      });
    }

    _projectToScreen(worldPos) {
      const p = worldPos.clone().project(this.camera);
      const visible = p.z > 0 && p.z < 1 && Math.abs(p.x) < 1.15 && Math.abs(p.y) < 1.15;
      return {
        x: (p.x * 0.5 + 0.5) * this.width,
        y: (-p.y * 0.5 + 0.5) * this.height,
        visible,
      };
    }

    _resolveObstacles(actor) {
      // Keep inside arena cylinder
      const maxR = CB.ARENA_RADIUS - actor.spec.hitRadius - 0.8;
      const distSq = actor.pos.x * actor.pos.x + actor.pos.z * actor.pos.z;
      if (distSq > maxR * maxR) {
        const d = Math.sqrt(distSq);
        const nx = actor.pos.x / d;
        const nz = actor.pos.z / d;
        actor.pos.x = nx * maxR;
        actor.pos.z = nz * maxR;
        // Slide along wall tangent
        const dot = actor.vel.x * nx + actor.vel.z * nz;
        if (dot > 0) {
          actor.vel.x -= nx * dot * 1.1;
          actor.vel.z -= nz * dot * 1.1;
        }
      }

      // Cover pillar AABB vs circle resolution
      const r = actor.spec.hitRadius + 0.35;
      for (const pl of this.stageObj.pillars) {
        const hw = pl.w * 0.5 + 0.45;
        const hd = pl.d * 0.5 + 0.45;
        const cx = Math.max(pl.x - hw, Math.min(actor.pos.x, pl.x + hw));
        const cz = Math.max(pl.z - hd, Math.min(actor.pos.z, pl.z + hd));
        const dx = actor.pos.x - cx;
        const dz = actor.pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          const d = Math.sqrt(d2) || 0.001;
          const nx = dx / d;
          const nz = dz / d;
          const push = r - d;
          actor.pos.x += nx * push;
          actor.pos.z += nz * push;
        }
      }
    }

    _updateActor(dt, actor, other) {
      if (!actor.alive) return;

      // Cooldowns
      if (actor.qbCooldown > 0) actor.qbCooldown = Math.max(0, actor.qbCooldown - dt);
      if (actor.qbTimer > 0) {
        actor.qbTimer = Math.max(0, actor.qbTimer - dt);
        actor.ghostTimer -= dt;
        if (actor.ghostTimer <= 0) {
          actor.ghostTimer = 0.055;
          this.vfx.spawnAfterimage(actor.rig, actor.spec.colors.thruster);
        }
      }
      if (actor.qbIframeTimer > 0) actor.qbIframeTimer = Math.max(0, actor.qbIframeTimer - dt);
      if (actor.rangedCooldown > 0) actor.rangedCooldown = Math.max(0, actor.rangedCooldown - dt);
      if (actor.meleeCooldown > 0) actor.meleeCooldown = Math.max(0, actor.meleeCooldown - dt);
      if (actor.staggerTimer > 0) actor.staggerTimer = Math.max(0, actor.staggerTimer - dt);
      else actor.staggerGauge = Math.max(0, actor.staggerGauge - dt * 18);

      // EN recharge
      if (actor.enDelayTimer > 0) actor.enDelayTimer -= dt;
      else actor.en = Math.min(actor.spec.maxEn, actor.en + actor.spec.enRegen * dt);

      // Reload & bursts
      if (actor.reloadTimer > 0) {
        actor.reloadTimer -= dt;
        if (actor.reloadTimer <= 0) {
          actor.reloadTimer = 0;
          actor.ammo = actor.spec.ranged.ammo;
        }
      }
      if (actor.chargeTimer > 0) {
        actor.chargeTimer -= dt;
        if (actor.chargeTimer <= 0) {
          actor.chargeTimer = 0;
          const opts = actor.pendingShotOpts || { isCpu: actor.isEnemy, cpuLvl: null };
          this._commitRangedBurst(actor, opts.isCpu, opts.cpuLvl);
        }
      }
      if (actor.burstRemaining > 0) {
        actor.burstTimer -= dt;
        if (actor.burstTimer <= 0) {
          const opts = actor.pendingShotOpts || { isCpu: actor.isEnemy, cpuLvl: null };
          this._spawnSingleShot(actor, opts.isCpu, opts.cpuLvl);
        }
      }

      // Range bias slowly decays back toward chassis default so auto-spacing feels smart
      actor.rangeOffset *= Math.max(0, 1 - dt * 0.28);

      const toOther = this._tmpB.subVectors(other.pos, actor.pos);
      toOther.y = 0;
      const dist = toOther.length();
      const fwd = dist > 0.001 ? toOther.clone().divideScalar(dist) : new THREE.Vector3(0, 0, 1);
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const left = right.clone().negate();

      // Player gentle automatic strafe switch so duels stay lively even hands-off
      if (!actor.isEnemy) {
        actor.autoStrafeTimer -= dt;
        if (actor.autoStrafeTimer <= 0) {
          actor.autoStrafeDir = -actor.autoStrafeDir;
          actor.autoStrafeTimer = 3.2 + Math.random() * 2.2;
        }
      }

      // Melee state machine
      let meleeT = 0;
      if (actor.meleePhase !== 'idle') {
        actor.meleePhaseTimer -= dt;
        const m = actor.spec.melee;
        if (actor.meleePhase === 'windup') {
          meleeT = 1 - Math.max(0, actor.meleePhaseTimer / m.windup);
          // Re-align homing direction toward enemy during windup!
          actor.meleeTargetDir.copy(fwd);
          actor.vel.multiplyScalar(Math.max(0, 1 - dt * 6));
          if (actor.meleePhaseTimer <= 0) {
            actor.meleePhase = 'active';
            actor.meleePhaseTimer = m.active;
            // Homing lunge velocity surge!
            actor.vel.copy(actor.meleeTargetDir).multiplyScalar(m.lungeSpeed);
            CB.audio.playMeleeSwing(m.type);
            const slashPos = actor.pos.clone().add(new THREE.Vector3(0, 3.2 + actor.spec.hoverHeight, 0));
            const isThrust = m.type === 'pile' || m.type === 'lance';
            this.vfx.spawnSlashArc(
              slashPos,
              Math.atan2(actor.meleeTargetDir.x, actor.meleeTargetDir.z),
              isThrust ? 0 : 0.28,
              m.color,
              m.colorAlt,
              isThrust ? 5.6 : 6.4,
              Math.PI * 1.15,
              isThrust
            );
            this.vfx.spawnAfterimage(actor.rig, m.color);
          }
        } else if (actor.meleePhase === 'active') {
          meleeT = 1 - Math.max(0, actor.meleePhaseTimer / m.active);
          if (!actor.meleeDidHit && dist <= m.hitRange + other.spec.hitRadius * 0.4) {
            actor.meleeDidHit = true;
            const hitPos = other.pos.clone().add(new THREE.Vector3(0, 3.1, 0)).lerp(actor.pos.clone().add(new THREE.Vector3(0, 3.1, 0)), 0.35);
            this._applyDamage(
              other,
              m.damage,
              hitPos,
              fwd,
              m.knockback,
              m.stagger,
              true,
              m.type === 'pile' || m.type === 'lance'
            );
          }
          if (actor.meleePhaseTimer <= 0) {
            actor.meleePhase = 'recovery';
            actor.meleePhaseTimer = m.recovery;
          }
        } else if (actor.meleePhase === 'recovery') {
          meleeT = 1 - Math.max(0, actor.meleePhaseTimer / m.recovery);
          if (actor.meleePhaseTimer <= 0) {
            actor.meleePhase = 'idle';
          }
        }
      } else if (actor.staggerTimer <= 0 && other.alive) {
        // Automatic base movement & Armored Core spacing orbit!
        const targetDist = Math.max(actor.spec.minRange, Math.min(actor.spec.maxRange, actor.spec.preferredRange + actor.rangeOffset));
        const distErr = dist - targetDist;
        const radialVel = Math.max(-1, Math.min(1, distErr / 8.0)) * actor.spec.moveSpeed;
        const strafeVel = actor.autoStrafeDir * actor.spec.strafeSpeed * 0.72;

        // Soft tangent push away from nearby cover pillars so auto-movement flows cleanly around them
        let avoidX = 0;
        let avoidZ = 0;
        for (const pl of this.stageObj.pillars) {
          const dx = actor.pos.x - pl.x;
          const dz = actor.pos.z - pl.z;
          const d = Math.hypot(dx, dz);
          const safe = Math.max(pl.w, pl.d) * 0.5 + 5.8;
          if (d < safe && d > 0.01) {
            const w = (1 - d / safe) * 14;
            avoidX += (dx / d) * w;
            avoidZ += (dz / d) * w;
          }
        }

        const desiredVx = fwd.x * radialVel + right.x * strafeVel + avoidX;
        const desiredVz = fwd.z * radialVel + right.z * strafeVel + avoidZ;
        const blend = actor.qbTimer > 0 ? 1.8 : 4.8;
        actor.vel.x += (desiredVx - actor.vel.x) * Math.min(1, dt * blend);
        actor.vel.z += (desiredVz - actor.vel.z) * Math.min(1, dt * blend);
      }

      // Drag & position integration
      const drag = actor.qbTimer > 0 ? actor.spec.qbDrag : actor.meleePhase === 'active' ? 2.2 : 1.6;
      if (actor.staggerTimer > 0) {
        actor.vel.multiplyScalar(Math.max(0, 1 - dt * 5.0));
      } else if (actor.qbTimer > 0) {
        actor.vel.multiplyScalar(Math.max(0, 1 - dt * drag));
      }
      actor.pos.addScaledVector(actor.vel, dt);
      this._resolveObstacles(actor);

      // Gentle mech-vs-mech separation so they don't clip through each other
      const minSep = actor.spec.hitRadius + other.spec.hitRadius + 0.6;
      const sepX = actor.pos.x - other.pos.x;
      const sepZ = actor.pos.z - other.pos.z;
      const sepD = Math.hypot(sepX, sepZ);
      if (sepD < minSep && sepD > 0.001) {
        const push = (minSep - sepD) * 0.5;
        actor.pos.x += (sepX / sepD) * push;
        actor.pos.z += (sepZ / sepD) * push;
      }

      // Face locked-on opponent smoothly
      actor.yaw = Math.atan2(fwd.x, fwd.z);
      actor.rig.root.position.set(actor.pos.x, actor.spec.hoverHeight, actor.pos.z);
      actor.rig.root.rotation.y = actor.yaw;

      // Update animation pose using local velocity components
      const localVz = actor.vel.dot(fwd);
      const localVx = actor.vel.dot(left);
      const rangedCharge = actor.chargeTimer > 0 ? 1 - actor.chargeTimer / Math.max(0.05, actor.spec.ranged.telegraph) : 0;
      actor.rig.updateAnimation(dt, this.elapsed, {
        localVx,
        localVz,
        qbTimer: actor.qbTimer,
        qbDirX: actor.qbDirX,
        qbDirZ: actor.qbDirZ,
        meleePhase: actor.meleePhase,
        meleeT,
        rangedCharge,
        staggerTimer: actor.staggerTimer,
      });

      // Occasional ground skate dust when boosting on non-hover frames
      if (actor.spec.hoverHeight === 0 && actor.vel.lengthSq() > 260 && Math.random() < dt * 12) {
        this.vfx.spawnSmoke(actor.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.35, (Math.random() - 0.5) * 1.4)), '#d8d2cb', 0.45, 1.5, 0.36, 0.8);
      }
    }

    _updateSpringCamera(dt) {
      if (!this.player || !this.enemy) return;

      if (this.phase === 'destroyed' || this.phase === 'result') {
        // Dramatic heroic low orbit around the exploding wreck!
        const target = this.destroyedTarget || this.enemy;
        const angle = this.elapsed * 0.48;
        const dist = 22 + Math.sin(this.phaseTimer * 0.6) * 3;
        const desiredPos = new THREE.Vector3(
          target.pos.x + Math.cos(angle) * dist,
          6.8 + Math.sin(this.phaseTimer * 0.5) * 1.6,
          target.pos.z + Math.sin(angle) * dist
        );
        const desiredLook = new THREE.Vector3(target.pos.x, 3.2, target.pos.z);
        this.camPos.lerp(desiredPos, Math.min(1, dt * 3.8));
        this.camLook.lerp(desiredLook, Math.min(1, dt * 5.0));
        this.camRoll *= Math.max(0, 1 - dt * 5);
        this.camFov += (this.baseFov - this.camFov) * Math.min(1, dt * 3);
      } else if (this.phase === 'intro') {
        const k = 1 - Math.max(0, this.phaseTimer / 1.05);
        const ease = 1 - Math.pow(1 - k, 3);
        const { fwd, right } = this._getBasis(this.player, this.enemy);
        const off = this.player.spec.cameraOffset;
        const aspectZoom = this.aspect < 0.85 ? 1.0 + (0.85 - this.aspect) * 0.65 : 1.0;
        const targetPos = this.player.pos
          .clone()
          .addScaledVector(fwd, -off.z * aspectZoom)
          .addScaledVector(right, off.x * (this.aspect < 0.7 ? 0.25 : 0.85))
          .add(new THREE.Vector3(0, off.y + (this.aspect < 0.7 ? 1.65 : 0.6), 0));
        const targetLook = this.enemy.pos.clone().add(new THREE.Vector3(0, 3.4, 0)).lerp(this.player.pos.clone().add(new THREE.Vector3(0, 3.4, 0)), 0.34);

        this.camPos.lerpVectors(this.introStartCamPos, targetPos, ease);
        this.camLook.lerpVectors(this.introStartCamLook, targetLook, ease);
        this.camVel.set(0, 0, 0);
        this.camLookVel.set(0, 0, 0);
      } else {
        // TRUE second-order spring-damper trailing camera!
        // Lags visibly behind on quick-boost dodges, surges forward & backsteps, then snaps smoothly back like a spring.
        const { fwd, right } = this._getBasis(this.player, this.enemy);
        const off = this.player.spec.cameraOffset;
        const aspectZoom = this.aspect < 0.85 ? 1.0 + (0.85 - this.aspect) * 0.65 : 1.0;
        const latScale = this.aspect < 0.7 ? 0.24 : 0.85;

        // Add subtle velocity lag anchor so quick-boost visibly pulls the mech away from center before camera catches up
        const boostFactor = this.player.qbTimer > 0 ? 1.0 : 0.0;
        const desiredPos = this.player.pos
          .clone()
          .addScaledVector(fwd, -off.z * aspectZoom)
          .addScaledVector(right, off.x * latScale)
          .add(new THREE.Vector3(0, off.y + (this.aspect < 0.7 ? 1.65 : 0.5), 0));

        // Keep look point centered between player shoulder & enemy so both mechs frame heroically
        const enemyAim = this.enemy.pos.clone().add(new THREE.Vector3(0, this.player.spec.cameraLookHeight, 0));
        const playerAim = this.player.pos.clone().add(new THREE.Vector3(0, this.player.spec.cameraLookHeight, 0));
        const desiredLook = playerAim.lerp(enemyAim, 0.72);

        // Underdamped spring constants (zeta ~ 0.66 gives delicious Armored Core whip & settle!)
        const stiffness = this.player.qbTimer > 0 ? 22 : 34;
        const damping = this.player.qbTimer > 0 ? 6.8 : 8.6;
        const springStep = Math.min(dt, 0.04);

        const acc = desiredPos.clone().sub(this.camPos).multiplyScalar(stiffness).addScaledVector(this.camVel, -damping);
        this.camVel.addScaledVector(acc, springStep);
        this.camPos.addScaledVector(this.camVel, springStep);

        // Prevent camera clipping below deck
        if (this.camPos.y < 1.6) {
          this.camPos.y = 1.6;
          this.camVel.y = Math.max(0, this.camVel.y);
        }

        const lookAcc = desiredLook.clone().sub(this.camLook).multiplyScalar(48).addScaledVector(this.camLookVel, -10.5);
        this.camLookVel.addScaledVector(lookAcc, springStep);
        this.camLook.addScaledVector(this.camLookVel, springStep);

        // Subtle dynamic bank roll when strafing/dodging sideways
        const latVel = this.player.vel.dot(right);
        const targetRoll = Math.max(-0.085, Math.min(0.085, latVel * 0.0018));
        this.camRoll += (targetRoll - this.camRoll) * Math.min(1, dt * 8.5);

        // Dynamic FOV surge on forward/backward thrust!
        const fwdVel = this.player.vel.dot(fwd);
        const targetFov = this.baseFov + Math.max(-2.5, Math.min(9.5, fwdVel * 0.14 + boostFactor * 3.0));
        this.camFov += (targetFov - this.camFov) * Math.min(1, dt * 6.5);
      }

      // Apply directional impact shake
      this.camera.position.copy(this.camPos);
      if (this.shakeMag > 0.005) {
        this.camera.position.x += (Math.random() - 0.5) * this.shakeMag;
        this.camera.position.y += (Math.random() - 0.5) * this.shakeMag * 0.85;
        this.camera.position.z += (Math.random() - 0.5) * this.shakeMag * 0.65;
        this.shakeMag *= Math.max(0, 1 - dt * 11.5);
      } else {
        this.shakeMag = 0;
      }

      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
      this.camera.up.set(Math.sin(this.camRoll), Math.cos(this.camRoll), 0);
      this.camera.lookAt(this.camLook);
    }

    _stepFixed(dt) {
      if (this.phase === 'playing') {
        // Hold-to-fire ranged weapon convenience
        if (this.rangedHeld && this.player.alive) {
          this.tryFireRanged(this.player, false, null);
        }

        // Update AI
        this.ai.update(dt, this.enemy, this.player, this.vfx.projectiles, {
          dodge: (a, dir) => this.doDodge(a, dir),
          approach: (a) => this.doApproach(a),
          retreat: (a) => this.doRetreat(a),
          fireRanged: (a, isCpu, lvl) => this.tryFireRanged(a, isCpu, lvl),
          startMelee: (a) => this.tryMelee(a),
        });

        this._updateActor(dt, this.player, this.enemy);
        this._updateActor(dt, this.enemy, this.player);

        // Ambient thruster audio scales smoothly with player velocity/QB
        const speedFrac = Math.min(1, this.player.vel.length() / 42 + (this.player.qbTimer > 0 ? 0.5 : 0));
        CB.audio.setThrusterLevel(speedFrac);

        // Match clock
        this.matchTime += dt;
        this.timeLeft = Math.max(0, this.timeLeft - dt);
        if (this.timeLeft <= 0 && this.phase === 'playing') {
          if (this.player.hp > this.enemy.hp) this.outcome = 'win';
          else if (this.enemy.hp > this.player.hp) this.outcome = 'lose';
          else this.outcome = 'draw';
          this._showFinalResult();
        }
      } else if (this.phase === 'intro') {
        this.phaseTimer -= dt;
        this._updateActor(dt, this.player, this.enemy);
        this._updateActor(dt, this.enemy, this.player);
        if (this.phaseTimer <= 0) {
          this.phase = 'playing';
        }
      } else if (this.phase === 'destroyed') {
        // Slow-motion dramatic destruction!
        this.phaseTimer += dt;
        const slowScale = this.phaseTimer < 0.72 ? 0.28 : Math.min(1.0, 0.28 + (this.phaseTimer - 0.72) * 0.9);
        const simDt = dt * slowScale;
        this.vfx.update(simDt, this.stageObj.pillars, () => {});
        const survivor = this.destroyedTarget === this.player ? this.enemy : this.player;
        if (survivor && survivor.alive) {
          survivor.vel.multiplyScalar(Math.max(0, 1 - simDt * 3.5));
          survivor.rig.updateAnimation(simDt, this.elapsed, {
            localVx: 0, localVz: 0, qbTimer: 0, qbDirX: 0, qbDirZ: 0,
            meleePhase: 'idle', meleeT: 0, rangedCharge: 0, staggerTimer: 0,
          });
        }
        if (this.phaseTimer >= 2.75) {
          this._showFinalResult();
        }
        return;
      }

      // VFX & projectile hit detection
      this.vfx.update(dt, this.stageObj.pillars, (proj, hitPos) => {
        if (this.phase !== 'playing') return;
        const victim = proj.target;
        const kDir = proj.vel.clone();
        kDir.y = 0;
        if (kDir.lengthSq() > 0.01) kDir.normalize();
        const isHeavy = proj.type === 'rail';
        this._applyDamage(victim, proj.damage, hitPos, kDir, isHeavy ? 18 : 3.5, proj.stagger, false, isHeavy);
      });
    }

    _showFinalResult() {
      this.phase = 'result';
      CB.audio.setThrusterLevel(0);
      const mm = Math.floor(this.matchTime / 60);
      const ss = Math.floor(this.matchTime % 60);
      this.hud.showResult(this.outcome || 'draw', {
        elapsedStr: `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`,
        playerHp: this.player ? this.player.hp : 0,
        dodges: this.dodgeCount,
      });
    }

    _loop(now) {
      requestAnimationFrame(this._loop);
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;

      if (this.phase !== 'paused') {
        this.elapsed += rawDt;
      }

      if (this.phase === 'title') {
        // Heroic hangar turntable showcase (shows full silhouette above bottom panel!)
        if (this.showcaseRig) {
          this.showcaseRig.root.rotation.y = Math.sin(this.elapsed * 0.42) * 0.75 + 0.35;
          this.showcaseRig.updateAnimation(rawDt, this.elapsed, {
            localVx: 0, localVz: 0.4, qbTimer: 0, qbDirX: 0, qbDirZ: 0,
            meleePhase: 'idle', meleeT: 0, rangedCharge: 0, staggerTimer: 0,
            isTitle: true,
          });
        }
        const radius = this.aspect < 0.78 ? 16.5 : 12.2;
        const camY = this.aspect < 0.78 ? 4.4 : 4.2;
        const targetY = this.aspect < 0.78 ? 0.25 : 2.3;
        this.camera.position.set(Math.sin(this.elapsed * 0.16) * 2.4, camY, Math.cos(this.elapsed * 0.16) * 1.2 + radius);
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(0, targetY, 0);
        this.vfx.update(rawDt, this.stageObj.pillars, () => {});
        this.stageObj.update(rawDt, this.elapsed, 0);
      } else if (this.phase === 'paused') {
        // Hold crisp frozen frame
      } else {
        // Hitstop freeze frame for visceral melee punch
        if (this.hitstopTimer > 0) {
          this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
        } else {
          this.accum += rawDt;
          while (this.accum >= CB.FIXED_DT) {
            this._stepFixed(CB.FIXED_DT);
            this.accum -= CB.FIXED_DT;
          }
        }

        // Decay hit vignette
        this.playerHitVig = Math.max(0, this.playerHitVig - rawDt * 1.8);

        // Stage ambient updates & boundary proximity glow
        const nearEdge = this.player ? Math.max(0, (Math.hypot(this.player.pos.x, this.player.pos.z) - (CB.ARENA_RADIUS - 14)) / 14) : 0;
        this.stageObj.update(rawDt, this.elapsed, nearEdge);

        this._updateSpringCamera(rawDt);

        // Project FCS lock-on reticle onto enemy chest
        if (this.enemy && this.player) {
          const eCenter = this._tmpC.set(this.enemy.pos.x, 3.2 + this.enemy.spec.hoverHeight, this.enemy.pos.z);
          const sc = this._projectToScreen(eCenter);
          const dist = this.player.pos.distanceTo(this.enemy.pos);
          const enemyThreat =
            this.enemy.alive &&
            (this.enemy.meleePhase === 'windup' || this.enemy.chargeTimer > 0 || this.vfx.projectiles.some((p) => p.owner === 'enemy' && p.type === 'missile'));
          this.hud.updateBattle(rawDt, {
            player: this.player,
            enemy: this.enemy,
            timeLeft: this.timeLeft,
            dist,
            retX: sc.x,
            retY: sc.y,
            retVisible: sc.visible && this.phase === 'playing',
            enemyThreat,
            playerHitVig: this.playerHitVig,
          });
        }
      }

      this.renderer.render(this.scene, this.camera);
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    CB.game = new GameEngine();
  });
})(window);
