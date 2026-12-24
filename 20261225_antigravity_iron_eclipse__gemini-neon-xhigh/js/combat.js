// IRON ECLIPSE — Combat Entities, Autopilot, Boosts, Spring Camera, Swipe Controls & 3-Tier CPU AI
import * as THREE from 'three';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

// ---------------------------------------------------------------------------
// 1. FIGHTER (Player & CPU Mech Controller)
// ---------------------------------------------------------------------------

export class Fighter {
  constructor(id, spec, rig, startPos, startYaw) {
    this.id = id;
    this.spec = spec;
    this.rig = rig;
    this.pos = startPos.clone();
    this.vel = new THREE.Vector3();
    this.yaw = startYaw;

    this.ap = spec.maxAP;
    this.maxAP = spec.maxAP;
    this.en = spec.maxEN;
    this.maxEN = spec.maxEN;
    this.enRegenDelay = 0;
    this.enDepleted = false;
    this.dead = false;

    // Autopilot strafing state
    this.strafeDir = id === 'player' ? 1 : -1;
    this.strafeFlipTimer = 2.4 + Math.random() * 2.2;

    // Boost state
    this.boostType = null; // 'qb' | 'ab' | 'bb' | null
    this.boostTimer = 0;
    this.boostDir = new THREE.Vector3();
    this.qbCooldown = 0;
    this.lockBreakTimer = 0;
    this.afterimageTimer = 0;
    this.boostTrailTimer = 0;

    // Melee state
    this.meleePhase = null; // 'windup' | 'active' | 'recovery' | null
    this.meleePhaseTimer = 0;
    this.meleeCooldown = 0;
    this.meleeDidHit = false;

    // Ranged state
    this.rangedCooldown = 0;
    this.burstRemaining = 0;
    this.burstTimer = 0;
    this.rangedLeadAcc = 0.72;

    // Hit / stagger / stats
    this.staggerTimer = 0;
    this.damageDealt = 0;
    this.qbCount = 0;
    this.meleeHits = 0;
    this.rangedHits = 0;

    // Input buffer for snappy swipes
    this.bufferedBoost = null;
    this.bufferedBoostTimer = 0;

    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;
  }

  getCenterPos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + 3.25 * this.spec.scale, this.pos.z);
  }

  getForwardVec(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  getRightVec(out = new THREE.Vector3()) {
    return out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  queueBoost(dirCode) {
    // dirCode: 'left' | 'right' | 'up' | 'down'
    this.bufferedBoost = dirCode;
    this.bufferedBoostTimer = 0.17;
  }

  canBoost(cost) {
    if (this.dead) return false;
    if (this.qbCooldown > 0) return false;
    if (this.meleePhase === 'windup' || this.meleePhase === 'active') return false;
    if (this.enDepleted) return false;
    return this.en >= Math.min(cost, this.maxEN * 0.16) && this.en > 4;
  }

  tryExecuteBoost(dirCode, target, vfx, audio, onCameraKick) {
    const isQB = dirCode === 'left' || dirCode === 'right';
    const isAB = dirCode === 'up';
    const cost = isQB ? this.spec.qbCost : isAB ? this.spec.abCost : this.spec.bbCost;

    if (!this.canBoost(cost)) {
      return false;
    }

    // Consume EN (allowing a last-ditch dodge if EN > 4, entering brief depleted cooldown)
    this.en = Math.max(0, this.en - cost);
    if (this.en <= 0.5) {
      this.en = 0;
      this.enDepleted = true;
      this.enRegenDelay = this.spec.enDepletedDelay;
    } else {
      this.enRegenDelay = this.spec.enDelay;
    }

    // Compute world direction relative to enemy lock-on vector!
    _fwd.subVectors(target.pos, this.pos);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-4) _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    else _fwd.normalize();
    // Screen-right in Three.js camera behind player looking along _fwd: _fwd x Up = (-_fwd.z, 0, _fwd.x)
    _right.set(-_fwd.z, 0, _fwd.x);

    if (dirCode === 'left') {
      this.boostType = 'qb';
      this.boostDir.copy(_right).negate();
      this.boostTimer = this.spec.qbDuration;
      this.vel.copy(this.boostDir).multiplyScalar(this.spec.qbSpeed);
      this.strafeDir = -1;
      this.lockBreakTimer = 0.29;
      this.qbCount++;
    } else if (dirCode === 'right') {
      this.boostType = 'qb';
      this.boostDir.copy(_right);
      this.boostTimer = this.spec.qbDuration;
      this.vel.copy(this.boostDir).multiplyScalar(this.spec.qbSpeed);
      this.strafeDir = 1;
      this.lockBreakTimer = 0.29;
      this.qbCount++;
    } else if (dirCode === 'up') {
      this.boostType = 'ab';
      this.boostDir.copy(_fwd);
      this.boostTimer = this.spec.abDuration;
      this.vel.copy(this.boostDir).multiplyScalar(this.spec.abSpeed);
      this.lockBreakTimer = 0.14;
    } else {
      this.boostType = 'bb';
      this.boostDir.copy(_fwd).negate();
      this.boostTimer = this.spec.bbDuration;
      this.vel.copy(this.boostDir).multiplyScalar(this.spec.bbSpeed);
      this.lockBreakTimer = 0.20;
    }

    this.qbCooldown = this.spec.qbCooldown;
    this.meleePhase = null; // Allow boost-canceling melee recovery!
    this.afterimageTimer = 0;

    // VFX & Audio
    const corePos = this.getCenterPos(_v1);
    vfx.burstBoost(corePos, this.boostDir, this.spec.palette.emissive);
    if (this.boostType === 'qb') {
      vfx.spawnAfterimage(this.pos, this.yaw, dirCode === 'left' ? 0.45 : -0.45, this.spec.scale, this.spec.palette.emissive);
    }

    if (audio) {
      const vol = this.id === 'player' ? 0.85 : 0.48;
      if (isAB) audio.playSE('se_assault_boost', { volume: vol });
      else audio.playSE('se_quick_boost', { volume: vol, pitch: dirCode === 'down' ? 0.88 : 1.04 });
    }

    if (onCameraKick && this.id === 'player') {
      onCameraKick(this.boostType, this.boostDir);
    }
    return true;
  }

  tryMelee(target, audio) {
    if (this.dead || this.meleeCooldown > 0 || this.meleePhase !== null) return false;
    this.meleePhase = 'windup';
    this.meleePhaseTimer = 0;
    this.meleeDidHit = false;
    this.meleeCooldown = this.spec.melee.cooldown;
    this.boostType = null;
    this.boostTimer = 0;
    this.burstRemaining = 0;

    if (audio && this.spec.melee.type !== 'pile_bunker') {
      audio.playSE(this.spec.melee.seSwing, { volume: this.id === 'player' ? 0.82 : 0.55 });
    }
    return true;
  }

  tryRanged(target, vfx, audio, leadAccuracy = 0.72, spreadBonus = 0) {
    if (this.dead || this.rangedCooldown > 0 || this.meleePhase === 'windup' || this.meleePhase === 'active') return false;
    this.rangedLeadAcc = leadAccuracy;
    this.rangedSpreadBonus = spreadBonus;
    this.rangedCooldown = this.spec.ranged.fireInterval;
    this.burstRemaining = this.spec.ranged.burstCount;
    this.burstTimer = 0;
    this._fireSingleProjectile(target, vfx, audio);
    this.burstRemaining--;
    if (this.burstRemaining > 0) {
      this.burstTimer = this.spec.ranged.burstGap;
    }
    return true;
  }

  _fireSingleProjectile(target, vfx, audio) {
    const w = this.spec.ranged;
    const muzzlePos = this.rig.getMuzzleWorldPos(_v1);
    const targetCenter = target.getCenterPos(_v2);

    // Predictive lead targeting — BROKEN cleanly if target just Quick-Boosted!
    const dist = muzzlePos.distanceTo(targetCenter);
    const flightTime = dist / w.projSpeed;
    const effectiveLead = target.lockBreakTimer > 0 ? 0.0 : this.rangedLeadAcc;
    _v3.copy(targetCenter).addScaledVector(target.vel, flightTime * effectiveLead);
    // Keep aim slightly above ground
    _v3.y = Math.max(1.8, _v3.y);

    const dir = _v3.sub(muzzlePos).normalize();
    // Apply subtle ballistic spread (slightly wider when target breaks lock!)
    const spread = w.spread + (this.rangedSpreadBonus || 0) + (target.lockBreakTimer > 0 ? 0.065 : 0);
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread * 1.4;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();

    const projVel = dir.multiplyScalar(w.projSpeed);
    vfx.spawnProjectile({
      ownerId: this.id,
      type: w.type,
      origin: muzzlePos,
      velocity: projVel,
      damage: w.damage,
      splash: w.splash,
      color: w.color,
    });

    this.rig.triggerMuzzleFlash(w.recoil);
    if (audio) {
      audio.playSE(w.se, { volume: this.id === 'player' ? 0.72 : 0.44, minInterval: 0.05 });
    }
  }

  takeDamage(amount, staggerSec = 0.14) {
    if (this.dead) return false;
    this.ap = Math.max(0, Math.round(this.ap - amount));
    this.rig.triggerHitFlash();
    if (staggerSec > this.staggerTimer) {
      this.staggerTimer = staggerSec;
    }
    if (this.ap <= 0) {
      this.dead = true;
      this.ap = 0;
      return true; // Killed!
    }
    return false;
  }

  update(dt, target, stage, vfx, audio, onMeleeHit, onCameraKick, canAct = true) {
    if (this.dead) {
      this.rig.updateAnimation(dt, { idleMode: false });
      return;
    }

    // Cooldowns & timers
    if (this.qbCooldown > 0) this.qbCooldown = Math.max(0, this.qbCooldown - dt);
    if (this.meleeCooldown > 0) this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    if (this.rangedCooldown > 0) this.rangedCooldown = Math.max(0, this.rangedCooldown - dt);
    if (this.lockBreakTimer > 0) this.lockBreakTimer = Math.max(0, this.lockBreakTimer - dt);
    if (this.staggerTimer > 0) this.staggerTimer = Math.max(0, this.staggerTimer - dt);

    // EN automatic regeneration
    if (this.enRegenDelay > 0) {
      this.enRegenDelay -= dt;
      if (this.enRegenDelay <= 0) {
        this.enDepleted = false;
      }
    } else if (this.en < this.maxEN) {
      this.en = Math.min(this.maxEN, this.en + this.spec.enRegen * dt);
    }

    // Execute buffered swipe boost as soon as legal!
    if (this.bufferedBoostTimer > 0) {
      this.bufferedBoostTimer -= dt;
      if (canAct && this.bufferedBoost && this.tryExecuteBoost(this.bufferedBoost, target, vfx, audio, onCameraKick)) {
        this.bufferedBoost = null;
        this.bufferedBoostTimer = 0;
      } else if (this.bufferedBoostTimer <= 0) {
        this.bufferedBoost = null;
      }
    }

    // Multi-round burst fire progression
    if (canAct && this.burstRemaining > 0) {
      this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        this._fireSingleProjectile(target, vfx, audio);
        this.burstRemaining--;
        this.burstTimer = this.spec.ranged.burstGap;
      }
    }

    // Always face opponent (permanent lock-on)
    _fwd.subVectors(target.pos, this.pos);
    _fwd.y = 0;
    const distToTarget = _fwd.length();
    if (distToTarget > 0.01) {
      _fwd.divideScalar(distToTarget);
      const desiredYaw = Math.atan2(_fwd.x, _fwd.z);
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * (1 - Math.exp(-14 * dt));
    }
    _right.set(-_fwd.z, 0, _fwd.x);

    // Movement state machine: Melee Lunge > Active Boost > Autopilot Strafe & Spacing
    let meleeProgress = 0;
    if (this.meleePhase !== null) {
      const m = this.spec.melee;
      this.meleePhaseTimer += dt;

      if (this.meleePhase === 'windup') {
        meleeProgress = Math.min(1, this.meleePhaseTimer / m.windup);
        // High-speed homing lunge if target is within lunge range!
        if (distToTarget <= m.lungeRange && distToTarget > 4.2) {
          this.vel.copy(_fwd).multiplyScalar(m.lungeSpeed);
        } else {
          this.vel.multiplyScalar(Math.pow(0.86, dt * 60));
        }
        if (this.meleePhaseTimer >= m.windup) {
          this.meleePhase = 'active';
          this.meleePhaseTimer = 0;
          if (m.type === 'pile_bunker' && audio) {
            audio.playSE('se_pile_bunker', { volume: this.id === 'player' ? 0.92 : 0.6 });
          }
        }
      } else if (this.meleePhase === 'active') {
        meleeProgress = Math.min(1, this.meleePhaseTimer / m.activeTime);
        if (distToTarget > 4.2 && distToTarget <= m.lungeRange * 1.1) {
          this.vel.copy(_fwd).multiplyScalar(m.lungeSpeed * (1 - meleeProgress * 0.55));
        } else {
          this.vel.multiplyScalar(Math.pow(0.82, dt * 60));
        }

        // Check melee strike hit!
        if (!this.meleeDidHit && !target.dead && distToTarget <= 7.8) {
          this.meleeDidHit = true;
          this.meleeHits++;
          const hitPos = target.getCenterPos(_v1);
          if (m.type === 'pile_bunker') {
            vfx.burstExplosion(hitPos, 6.2, true);
            vfx.spawnRing(hitPos, _fwd, 0xff6224, 1.0, 12.5, 0.36);
          } else {
            vfx.burstSparks(hitPos, m.color, 24, 32);
            vfx.spawnRing(hitPos, _fwd, m.color, 0.8, 8.5, 0.28);
          }
          onMeleeHit(this, target, m, hitPos);
        }

        if (this.meleePhaseTimer >= m.activeTime) {
          this.meleePhase = 'recovery';
          this.meleePhaseTimer = 0;
        }
      } else {
        meleeProgress = Math.min(1, this.meleePhaseTimer / m.recovery);
        this.vel.multiplyScalar(Math.pow(0.85, dt * 60));
        if (this.meleePhaseTimer >= m.recovery) {
          this.meleePhase = null;
          this.meleePhaseTimer = 0;
        }
      }
    } else if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      // Gently steer Assault Boost toward moving opponent for exhilarating tracking!
      if (this.boostType === 'ab' && distToTarget > 6.5) {
        this.boostDir.lerp(_fwd, 1 - Math.exp(-6 * dt)).normalize();
        this.vel.copy(this.boostDir).multiplyScalar(this.spec.abSpeed);
      } else {
        this.vel.multiplyScalar(Math.pow(0.97, dt * 60));
      }

      // Spawn Quick Boost afterimages & glowing exhaust trail!
      if (this.boostType === 'qb') {
        this.afterimageTimer += dt;
        if (this.afterimageTimer >= 0.068) {
          this.afterimageTimer = 0;
          vfx.spawnAfterimage(this.pos, this.yaw, this.rig.curRoll, this.spec.scale, this.spec.palette.emissive);
        }
      }
      this.boostTrailTimer += dt;
      if (this.boostTrailTimer >= 0.025) {
        this.boostTrailTimer = 0;
        const backPos = this.getCenterPos(_v1).addScaledVector(_fwd, -1.6);
        vfx.spawnGlow(backPos, _v2.copy(this.vel).multiplyScalar(-0.2), this.spec.palette.emissive, 1.25, 0.12, 0.22);
      }

      if (this.boostTimer <= 0) {
        this.boostType = null;
        this.boostTimer = 0;
      }
    } else if (canAct) {
      // AUTOPILOT MOVEMENT & OPTIMAL SPACING!
      this.strafeFlipTimer -= dt;
      if (this.strafeFlipTimer <= 0) {
        this.strafeDir *= -1;
        this.strafeFlipTimer = 2.6 + Math.random() * 2.6;
      }

      // Desired lateral strafe + smooth spacing toward preferredRange
      const rangeErr = distToTarget - this.spec.preferredRange;
      const forwardFactor = THREE.MathUtils.clamp(rangeErr / 14.0, -1.0, 1.0);
      _v1
        .copy(_right)
        .multiplyScalar(this.strafeDir * this.spec.strafeSpeed)
        .addScaledVector(_fwd, forwardFactor * this.spec.rangeAdjustSpeed);

      // Gentle arena-edge & obstacle whisker avoidance so autopilot never grinds walls!
      const nextCheck = _v2.copy(this.pos).addScaledVector(_v1, 0.32);
      nextCheck.y = 3.0;
      const rSq = nextCheck.x * nextCheck.x + nextCheck.z * nextCheck.z;
      const softLim = stage.arenaRadius - 7.5;
      if (rSq > softLim * softLim) {
        // Nudge cleanly inward + flip strafe
        _v3.set(-this.pos.x, 0, -this.pos.z).normalize();
        _v1.addScaledVector(_v3, this.spec.strafeSpeed * 0.95);
        this.strafeDir *= -1;
        this.strafeFlipTimer = 2.2;
      } else if (stage.testPointHit(nextCheck, this.spec.hitRadius + 1.2)) {
        this.strafeDir *= -1;
        this.strafeFlipTimer = 2.0;
        _v1.negate();
      }

      const accel = 1 - Math.exp(-5.8 * dt);
      this.vel.lerp(_v1, accel);
    } else {
      // Countdown freeze: hold ready hover stance
      this.vel.multiplyScalar(Math.pow(0.85, dt * 60));
    }

    // Integrate horizontal position & resolve arena/cover + mech-vs-mech separation
    this.pos.addScaledVector(this.vel, dt);
    this.pos.y = 0;
    stage.resolveMechCollision(this.pos, this.spec.hitRadius);

    // Prevent two mechs overlapping inside each other
    const sepX = this.pos.x - target.pos.x;
    const sepZ = this.pos.z - target.pos.z;
    const minSep = this.spec.hitRadius + target.spec.hitRadius + 0.6;
    const sepSq = sepX * sepX + sepZ * sepZ;
    if (sepSq < minSep * minSep && sepSq > 1e-6) {
      const sepD = Math.sqrt(sepSq);
      const push = (minSep - sepD) * 0.55;
      this.pos.x += (sepX / sepD) * push;
      this.pos.z += (sepZ / sepD) * push;
      stage.resolveMechCollision(this.pos, this.spec.hitRadius);
    }

    // Apply transform & update hierarchical mech animation
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.yaw;

    // Project velocity into mech local right/forward for accurate banking & skating animation
    const localVelZ = this.vel.x * _fwd.x + this.vel.z * _fwd.z;
    const localVelX = this.vel.x * _right.x + this.vel.z * _right.z;

    this.rig.updateAnimation(dt, {
      localVelX,
      localVelZ,
      boostType: this.boostType,
      meleePhase: this.meleePhase,
      meleeProgress,
      stagger: Math.min(1, this.staggerTimer * 3.0),
      idleMode: !canAct,
    });
  }
}

// ---------------------------------------------------------------------------
// 2. SECOND-ORDER SPRING-DAMPER THIRD-PERSON LOCK-ON CAMERA
// ---------------------------------------------------------------------------

export class SpringCamera {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3(0, 10, -24);
    this.vel = new THREE.Vector3();
    this.lookPos = new THREE.Vector3(0, 4, 0);
    this.lookVel = new THREE.Vector3();

    this.baseFov = 55;
    this.curFov = 55;
    this.fovVel = 0;
    this.targetFovBoost = 0;

    this.shakeTrauma = 0;
    this.orbitAngle = 0;
    this.killCamTarget = null;
  }

  snapTo(pos, lookAt, fov = 55) {
    this.pos.copy(pos);
    this.vel.set(0, 0, 0);
    this.lookPos.copy(lookAt);
    this.lookVel.set(0, 0, 0);
    this.curFov = fov;
    this.fovVel = 0;
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.lookPos);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  addShake(amount) {
    this.shakeTrauma = Math.min(1.0, this.shakeTrauma + amount);
  }

  /**
   * Injects visceral G-force lag/push velocity when player boosts!
   * Camera lags briefly behind rapid acceleration and springs elastically back into lock-on!
   */
  applyBoostKick(boostType, boostDir) {
    if (boostType === 'qb') {
      // Pull camera opposite to QB direction -> intense lateral elastic whip!
      this.vel.addScaledVector(boostDir, -34);
      this.targetFovBoost = Math.max(this.targetFovBoost, 8.5);
    } else if (boostType === 'ab') {
      // Drag camera slightly behind + widen FOV for high-speed surge!
      this.vel.addScaledVector(boostDir, -28);
      this.targetFovBoost = Math.max(this.targetFovBoost, 12.5);
    } else if (boostType === 'bb') {
      // Push camera slightly closer momentarily as mech rockets backward!
      this.vel.addScaledVector(boostDir, -24);
      this.targetFovBoost = Math.max(this.targetFovBoost, 7.0);
    }
  }

  updateBattle(dt, player, enemy, stage, mode = 'combat', introProgress = 1) {
    const safeDt = Math.min(dt, 0.05);

    if (mode === 'killcam' && this.killCamTarget) {
      // Dramatic slow-mo orbiting camera around the exploding mech!
      this.orbitAngle += safeDt * 0.95;
      const center = this.killCamTarget.pos;
      const targetPos = _v1.set(
        center.x + Math.cos(this.orbitAngle) * 16.5,
        7.8,
        center.z + Math.sin(this.orbitAngle) * 16.5
      );
      const targetLook = _v2.set(center.x, 3.6, center.z);
      this._stepSpring(safeDt, targetPos, targetLook, 28, 8.5, 42, 10.5, 48);
      return;
    }

    // Lock-on axis from player to enemy
    _fwd.subVectors(enemy.pos, player.pos);
    _fwd.y = 0;
    const dist = _fwd.length();
    if (dist > 0.01) _fwd.divideScalar(dist);
    else _fwd.set(0, 0, 1);
    _right.set(-_fwd.z, 0, _fwd.x);

    // Portrait mobile framing needs slightly taller & wider-angle shoulder clearance so BOTH mechs stay crisp in frame!
    const isPortrait = this.camera.aspect < 0.85;
    const backDist = isPortrait ? 15.8 : 13.8;
    const camHeight = isPortrait ? 7.6 : 6.4;
    const shoulderOffset = isPortrait ? 2.6 : 3.2;

    if (mode === 'intro') {
      // Sweeps smoothly from heroic front-quarter view around player into lock-on combat camera!
      const ease = 1 - Math.pow(1 - introProgress, 3);
      const ang = THREE.MathUtils.lerp(Math.PI * 0.72, 0, ease);
      const radius = THREE.MathUtils.lerp(11.0, backDist, ease);
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang);
      const targetPos = _v1
        .copy(player.pos)
        .addScaledVector(_fwd, -cosA * radius)
        .addScaledVector(_right, sinA * radius + shoulderOffset * ease);
      targetPos.y = THREE.MathUtils.lerp(4.6, camHeight, ease);

      const targetLook = _v2
        .copy(player.pos)
        .lerp(enemy.pos, 0.45 * ease);
      targetLook.y = 3.8;
      this._stepSpring(safeDt, targetPos, targetLook, 44, 11, 64, 13, isPortrait ? 60 : 54);
      return;
    }

    // Standard Combat Lock-On Spring Target
    const desiredPos = _v1
      .copy(player.pos)
      .addScaledVector(_fwd, -backDist)
      .addScaledVector(_right, shoulderOffset);
    desiredPos.y = camHeight + THREE.MathUtils.clamp((dist - 28) * 0.04, -0.6, 1.8);

    // Keep camera inside arena radius cleanly
    const maxCamR = stage.arenaRadius - 2.2;
    const crSq = desiredPos.x * desiredPos.x + desiredPos.z * desiredPos.z;
    if (crSq > maxCamR * maxCamR) {
      const cr = Math.sqrt(crSq);
      desiredPos.x = (desiredPos.x / cr) * maxCamR;
      desiredPos.z = (desiredPos.z / cr) * maxCamR;
    }

    // Obstacle clearance: never allow a cover pillar/wall to block the view between player and camera!
    const anchor = _v3.set(player.pos.x, 4.0, player.pos.z);
    for (let s = 1; s <= 6; s++) {
      const t = s / 6;
      const sx = anchor.x + (desiredPos.x - anchor.x) * t;
      const sy = anchor.y + (desiredPos.y - anchor.y) * t;
      const sz = anchor.z + (desiredPos.z - anchor.z) * t;
      if (stage.testPointHit({ x: sx, y: sy, z: sz }, 1.15)) {
        // Pull camera slightly closer & lift smoothly over cover!
        const safeT = Math.max(0.45, (s - 1) / 6);
        desiredPos.x = anchor.x + (desiredPos.x - anchor.x) * safeT;
        desiredPos.z = anchor.z + (desiredPos.z - anchor.z) * safeT;
        desiredPos.y = Math.max(desiredPos.y + 3.2, 10.5);
        break;
      }
    }

    // Look point weighted dynamically between player & enemy so both remain clearly framed!
    const lookWeight = THREE.MathUtils.clamp(0.42 + (dist / 95) * 0.28, 0.36, 0.66);
    const desiredLook = _v2.copy(player.pos).lerp(enemy.pos, lookWeight);
    desiredLook.y = 3.5;

    // Dynamic speed-driven FOV stretch!
    const speedMag = player.vel.length();
    const speedFov = THREE.MathUtils.clamp((speedMag - 18) * 0.28, 0, 9.5);
    this.targetFovBoost = Math.max(0, this.targetFovBoost - safeDt * 18);
    const baseF = isPortrait ? 60 : 53;
    const desiredFov = baseF + Math.max(speedFov, this.targetFovBoost);

    // Second-order spring-damper integration (elastic bounce with crisp settle!)
    this._stepSpring(safeDt, desiredPos, desiredLook, 54, 10.8, 86, 14.2, desiredFov);
  }

  _stepSpring(dt, targetPos, targetLook, kPos, dPos, kLook, dLook, targetFov) {
    // Position spring: a = k*(target - pos) - d*vel
    const ax = (targetPos.x - this.pos.x) * kPos - this.vel.x * dPos;
    const ay = (targetPos.y - this.pos.y) * kPos - this.vel.y * dPos;
    const az = (targetPos.z - this.pos.z) * kPos - this.vel.z * dPos;
    this.vel.x += ax * dt;
    this.vel.y += ay * dt;
    this.vel.z += az * dt;
    this.pos.addScaledVector(this.vel, dt);
    if (this.pos.y < 1.8) this.pos.y = 1.8;

    // LookAt spring
    const lax = (targetLook.x - this.lookPos.x) * kLook - this.lookVel.x * dLook;
    const lay = (targetLook.y - this.lookPos.y) * kLook - this.lookVel.y * dLook;
    const laz = (targetLook.z - this.lookPos.z) * kLook - this.lookVel.z * dLook;
    this.lookVel.x += lax * dt;
    this.lookVel.y += lay * dt;
    this.lookVel.z += laz * dt;
    this.lookPos.addScaledVector(this.lookVel, dt);

    // FOV spring
    const aFov = (targetFov - this.curFov) * 48 - this.fovVel * 11;
    this.fovVel += aFov * dt;
    this.curFov = THREE.MathUtils.clamp(this.curFov + this.fovVel * dt, 42, 76);

    // Trauma Camera Shake
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);
    const shake = this.shakeTrauma * this.shakeTrauma;
    const sx = (Math.random() * 2 - 1) * shake * 1.15;
    const sy = (Math.random() * 2 - 1) * shake * 0.95;
    const sz = (Math.random() * 2 - 1) * shake * 0.85;

    this.camera.position.set(this.pos.x + sx, this.pos.y + sy, this.pos.z + sz);
    this.camera.lookAt(this.lookPos.x + sx * 0.4, this.lookPos.y + sy * 0.4, this.lookPos.z);
    if (Math.abs(this.camera.fov - this.curFov) > 0.05) {
      this.camera.fov = this.curFov;
      this.camera.updateProjectionMatrix();
    }
  }
}

// ---------------------------------------------------------------------------
// 3. SWIPE / FLICK GESTURE + KEYBOARD INPUT CONTROLLER
// ---------------------------------------------------------------------------

export class SwipeController {
  constructor(element, callbacks) {
    this.el = element;
    this.cb = callbacks; // { onSwipe(dir), onMelee(), onRangedDown(), onRangedUp() }
    this.enabled = false;
    this.activePointerId = null;
    this.startX = 0;
    this.startY = 0;
    this.startTime = 0;
    this.consumed = false;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);

    this.el.addEventListener('pointerdown', this._onPointerDown, { passive: false });
    window.addEventListener('pointermove', this._onPointerMove, { passive: false });
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  _isHudInteractive(target) {
    return !!(target && target.closest && target.closest('[data-hud-btn="1"]'));
  }

  _onPointerDown(e) {
    if (!this.enabled) return;
    if (this._isHudInteractive(e.target)) return;
    if (this.activePointerId !== null) return;
    this.activePointerId = e.pointerId;
    this.startX = e.clientX;
    this.startY = e.clientY;
    this.startTime = performance.now();
    this.consumed = false;
  }

  _onPointerMove(e) {
    if (!this.enabled || e.pointerId !== this.activePointerId || this.consumed) return;
    const dx = e.clientX - this.startX;
    const dy = e.clientY - this.startY;
    const dist = Math.hypot(dx, dy);
    const dtMs = Math.max(1, performance.now() - this.startTime);
    const vel = dist / dtMs;

    // Snappy immediate trigger once deadzone (28px) OR rapid flick (18px @ >=0.35 px/ms) crossed!
    if (dist >= 28 || (dist >= 18 && vel >= 0.35)) {
      this.consumed = true;
      // Slight horizontal preference (1.12x) makes comfortable thumb side-flicks feel natural
      let dir;
      if (Math.abs(dx) * 1.12 >= Math.abs(dy)) {
        dir = dx < 0 ? 'left' : 'right';
      } else {
        dir = dy < 0 ? 'up' : 'down';
      }
      this.cb.onSwipe(dir);
    }
  }

  _onPointerUp(e) {
    if (e.pointerId === this.activePointerId) {
      this.activePointerId = null;
      this.consumed = false;
    }
  }

  _onKeyDown(e) {
    if (!this.enabled || e.repeat) return;
    switch (e.code) {
      case 'KeyA':
      case 'ArrowLeft':
        this.cb.onSwipe('left');
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.cb.onSwipe('right');
        break;
      case 'KeyW':
      case 'ArrowUp':
        this.cb.onSwipe('up');
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.cb.onSwipe('down');
        break;
      case 'KeyJ':
      case 'Space':
        e.preventDefault();
        this.cb.onMelee();
        break;
      case 'KeyK':
      case 'ShiftLeft':
      case 'ShiftRight':
        this.cb.onRangedDown();
        break;
    }
  }

  _onKeyUp(e) {
    if (e.code === 'KeyK' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.cb.onRangedUp();
    }
  }
}

// ---------------------------------------------------------------------------
// 4. 3-TIER TACTICAL CPU AI (ROOKIE / VETERAN / ACE)
// ---------------------------------------------------------------------------

export class CpuAI {
  constructor(levelSpec) {
    this.level = levelSpec;
    this.thinkTimer = 0.25;
    this.firePauseTimer = 0.4;
    this.dodgeCooldown = 0;
  }

  update(dt, self, player, stage, vfx, audio) {
    if (self.dead || player.dead) return;
    this.thinkTimer -= dt;
    this.firePauseTimer -= dt;
    if (this.dodgeCooldown > 0) this.dodgeCooldown -= dt;

    if (this.thinkTimer > 0) return;
    this.thinkTimer = this.level.thinkInterval * (0.8 + Math.random() * 0.4);

    const dist = self.pos.distanceTo(player.pos);
    const hasLOS = stage.hasLineOfSight(self.pos, player.pos);
    const enRatio = self.en / self.maxEN;

    // 1. Incoming Threat Detection -> Quick Boost Evasion!
    if (this.dodgeCooldown <= 0 && enRatio > this.level.enReserveRatio) {
      let threatDetected = false;
      for (const p of vfx.projectiles) {
        if (!p.active || p.ownerId !== 'player') continue;
        const dToProj = p.pos.distanceTo(self.pos);
        if (dToProj < (p.type === 'bazooka' ? 28 : 22)) {
          // Verify projectile is actually flying toward AI
          _v1.subVectors(self.pos, p.pos).normalize();
          _v2.copy(p.vel).normalize();
          if (_v1.dot(_v2) > 0.78) {
            threatDetected = true;
            break;
          }
        }
      }
      // Also evade player's melee homing lunge!
      const playerLunging = player.meleePhase === 'windup' || player.meleePhase === 'active';
      if (playerLunging && dist < 24 && Math.random() < this.level.reactionChance) {
        const evadeDir = Math.random() < 0.65 ? 'down' : Math.random() < 0.5 ? 'left' : 'right';
        if (self.tryExecuteBoost(evadeDir, player, vfx, audio)) {
          this.dodgeCooldown = this.level.id === 'ace' ? 0.55 : 1.05;
          return;
        }
      } else if (threatDetected && Math.random() < this.level.reactionChance) {
        const side = Math.random() < 0.5 ? 'left' : 'right';
        if (self.tryExecuteBoost(side, player, vfx, audio)) {
          this.dodgeCooldown = this.level.id === 'ace' ? 0.48 : 0.95;
          return;
        }
      }
    }

    // 2. ACE / VETERAN Counter-Punish: Rush player during recovery or low-EN!
    const playerVulnerable =
      player.meleePhase === 'recovery' || player.enDepleted || player.staggerTimer > 0.1;
    if (playerVulnerable && Math.random() < this.level.punishWindow) {
      if (dist <= self.spec.melee.lungeRange && self.meleeCooldown <= 0) {
        self.tryMelee(player, audio);
        return;
      } else if (dist < 46 && enRatio > 0.32 && self.meleeCooldown <= 0.3) {
        self.tryExecuteBoost('up', player, vfx, audio);
        return;
      }
    }

    // 3. Melee Engagement Decision
    if (dist <= self.spec.melee.lungeRange * 0.92 && self.meleeCooldown <= 0) {
      if (Math.random() < this.level.meleeAggression) {
        self.tryMelee(player, audio);
        return;
      }
    }

    // 4. Tactical Positioning Boosts (Feints / Closing / Retreating to preferred range)
    if (enRatio > this.level.enReserveRatio + 0.22 && self.qbCooldown <= 0) {
      if (!hasLOS && Math.random() < 0.55) {
        // Quick boost sideways out from behind cover to regain clean firing line!
        self.tryExecuteBoost(Math.random() < 0.5 ? 'left' : 'right', player, vfx, audio);
        return;
      }
      if (dist > self.spec.preferredRange + 15 && Math.random() < 0.35 + this.level.meleeAggression * 0.25) {
        self.tryExecuteBoost('up', player, vfx, audio);
        return;
      }
      if (dist < self.spec.preferredRange - 12 && self.meleeCooldown > 0.4 && Math.random() < 0.45) {
        self.tryExecuteBoost('down', player, vfx, audio);
        return;
      }
      if (Math.random() < this.level.feintRate * 0.35) {
        self.tryExecuteBoost(Math.random() < 0.5 ? 'left' : 'right', player, vfx, audio);
        return;
      }
    }

    // 5. Ranged Pressure (when line-of-sight is clear!)
    if (hasLOS && this.firePauseTimer <= 0 && self.rangedCooldown <= 0) {
      self.tryRanged(player, vfx, audio, this.level.leadAccuracy, this.level.spreadBonus || 0);
      // Pace fire rate cleanly by CPU difficulty level
      this.firePauseTimer = self.spec.ranged.fireInterval * this.level.fireRateMult * (0.75 + Math.random() * 0.5);
    }
  }
}
