(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  class MechAI {
    constructor(levelId) {
      this.level = CB.getCpuLevel(levelId);
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      this.strafeTimer = 1.4;
      this.fireThinkTimer = 0.7;
      this.dodgeReactTimer = 0;
      this.pendingDodge = 0;
      this.meleeThinkTimer = 0.9;
      this.rangeBias = 0;
    }

    setLevel(levelId) {
      this.level = CB.getCpuLevel(levelId);
    }

    reset() {
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      this.strafeTimer = 1.2 + Math.random() * 0.8;
      this.fireThinkTimer = 0.6 + this.level.reactionDelay;
      this.dodgeReactTimer = 0;
      this.pendingDodge = 0;
      this.meleeThinkTimer = 1.0 + Math.random() * 0.6;
      this.rangeBias = 0;
    }

    update(dt, cpu, player, projectiles, actions) {
      if (!cpu.alive || !player.alive) return;
      const lvl = this.level;
      const dist = cpu.pos.distanceTo(player.pos);

      // Strafe direction switching
      this.strafeTimer -= dt;
      if (this.strafeTimer <= 0) {
        this.strafeDir = Math.random() < 0.68 ? -this.strafeDir : this.strafeDir;
        this.strafeTimer = lvl.strafeSwitchMin + Math.random() * (lvl.strafeSwitchMax - lvl.strafeSwitchMin);
      }
      cpu.autoStrafeDir = this.strafeDir;

      // Range preference management based on chassis & difficulty
      const pref = cpu.spec.preferredRange;
      if (lvl.id === 3) {
        // ACE tries to keep ideal range or dive in when melee is ready
        if (cpu.meleeCooldown <= 0.1 && dist < cpu.spec.melee.range * 1.25 && cpu.en > 35) {
          this.rangeBias = -10;
        } else if (player.meleePhase === 'windup' || player.meleePhase === 'active') {
          this.rangeBias = 9;
        } else {
          this.rangeBias = 0;
        }
      } else {
        this.rangeBias *= Math.max(0, 1 - dt * 1.5);
      }
      cpu.rangeOffset = this.rangeBias * lvl.rangeDiscipline;

      // Threat detection for Quick-Boost evasion!
      if (this.dodgeReactTimer > 0) {
        this.dodgeReactTimer -= dt;
        if (this.dodgeReactTimer <= 0 && this.pendingDodge !== 0) {
          actions.dodge(cpu, this.pendingDodge);
          this.pendingDodge = 0;
        }
      } else if (cpu.qbCooldown <= 0 && cpu.en >= cpu.spec.qbEnCost + 8) {
        let threatFound = false;
        let threatDir = 0;

        // 1. Incoming player melee windup when close
        if ((player.meleePhase === 'windup' || player.meleePhase === 'active') && dist < player.spec.melee.range * 1.15) {
          if (Math.random() < lvl.dodgeChance * (dt * 4.5)) {
            threatFound = true;
            threatDir = dist < 11 ? 0 : Math.random() < 0.5 ? 1 : -1;
            if (threatDir === 0) {
              actions.retreat(cpu);
              return;
            }
          }
        }

        // 2. Incoming player projectile heading near CPU
        if (!threatFound) {
          for (const p of projectiles) {
            if (p.owner !== 'player') continue;
            const toCpu = cpu.pos.clone().sub(p.pos);
            toCpu.y = 0;
            const d = toCpu.length();
            if (d > lvl.projectileDetectRange || d < 2.2) continue;
            const pv = p.vel.clone();
            pv.y = 0;
            if (pv.lengthSq() < 1) continue;
            pv.normalize();
            const dot = pv.dot(toCpu.clone().normalize());
            if (dot > 0.86) {
              if (Math.random() < lvl.dodgeChance * (dt * 3.8)) {
                threatFound = true;
                // Dodge perpendicular to projectile direction
                const cross = pv.x * toCpu.z - pv.z * toCpu.x;
                threatDir = cross >= 0 ? 1 : -1;
                break;
              }
            }
          }
        }

        if (threatFound) {
          this.pendingDodge = threatDir;
          this.dodgeReactTimer = lvl.reactionDelay * (0.4 + Math.random() * 0.6);
        }
      }

      // Proactive spacing boost for higher difficulties
      if (cpu.qbCooldown <= 0 && cpu.en >= cpu.spec.qbEnCost + 24 && Math.random() < dt * (0.25 + lvl.aggression * 0.55)) {
        if (dist > pref + 11) {
          actions.approach(cpu);
        } else if (dist < cpu.spec.minRange - 1.5 && cpu.meleeCooldown > 0.4) {
          actions.retreat(cpu);
        } else if (lvl.id >= 2 && Math.random() < 0.35) {
          actions.dodge(cpu, Math.random() < 0.5 ? 1 : -1);
        }
      }

      // Ranged combat
      this.fireThinkTimer -= dt;
      if (this.fireThinkTimer <= 0 && cpu.ammo > 0 && cpu.reloadTimer <= 0 && cpu.meleePhase === 'idle') {
        if (dist <= cpu.spec.maxRange + 10) {
          actions.fireRanged(cpu, true, lvl);
        }
        const baseCd = cpu.spec.ranged.cooldown * lvl.fireIntervalScale;
        this.fireThinkTimer = Math.max(0.14, baseCd * (0.85 + Math.random() * 0.42));
      }

      // Melee rush decision
      this.meleeThinkTimer -= dt;
      if (this.meleeThinkTimer <= 0 && cpu.meleeCooldown <= 0 && cpu.meleePhase === 'idle' && cpu.en >= cpu.spec.melee.enCost + 10) {
        if (dist <= cpu.spec.melee.range * 1.12) {
          const chance = lvl.meleeChance * (player.staggerTimer > 0 ? 1.5 : 1.0);
          if (Math.random() < chance) {
            actions.startMelee(cpu);
            this.meleeThinkTimer = 1.6 + Math.random() * 1.2;
            return;
          }
        }
        this.meleeThinkTimer = 0.55 + Math.random() * 0.7;
      }
    }
  }

  CB.MechAI = MechAI;
})(window);
