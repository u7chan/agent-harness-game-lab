// IRON ECLIPSE — Object-Pooled Projectiles, Particles, Shockwave Rings & Boost Afterimages
import * as THREE from 'three';
import { getGlowParticleTexture, getSmokeTexture } from './textures.js';

const MAX_PROJECTILES = 72;
const MAX_GLOW_PARTICLES = 240;
const MAX_SMOKE_PARTICLES = 96;
const MAX_RINGS = 28;
const MAX_AFTERIMAGES = 16;

export class VFXManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.glowTex = getGlowParticleTexture();
    this.smokeTex = getSmokeTexture();

    this._initProjectilePool();
    this._initParticlePools();
    this._initRingPool();
    this._initAfterimagePool();

    this._tmpV = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  _initProjectilePool() {
    this.projGeo = new THREE.CylinderGeometry(0.11, 0.14, 2.2, 6);
    this.projGeo.rotateX(Math.PI / 2);
    this.rocketGeo = new THREE.ConeGeometry(0.32, 1.9, 6);
    this.rocketGeo.rotateX(Math.PI / 2);

    this.projectiles = [];
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffaa33,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.projGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);

      this.projectiles.push({
        active: false,
        mesh,
        ownerId: null, // 'player' | 'enemy'
        type: 'assault_rifle',
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        damage: 0,
        splash: 0,
        color: 0xffaa33,
        life: 0,
        maxLife: 2.2,
        smokeTick: 0,
      });
    }
  }

  _initParticlePools() {
    // Additive glow sprites (sparks, blast flashes, boost trails)
    this.glowParticles = [];
    for (let i = 0; i < MAX_GLOW_PARTICLES; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.glowTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.glowParticles.push({
        active: false,
        sprite,
        vel: new THREE.Vector3(),
        gravity: 0,
        drag: 0.96,
        sizeStart: 1,
        sizeEnd: 0.1,
        life: 0,
        maxLife: 0.5,
      });
    }
    this._glowCursor = 0;

    // Alpha-blended dark smoke plumes
    this.smokeParticles = [];
    for (let i = 0; i < MAX_SMOKE_PARTICLES; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: 0x222226,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.smokeParticles.push({
        active: false,
        sprite,
        vel: new THREE.Vector3(),
        sizeStart: 1.5,
        sizeEnd: 6.5,
        life: 0,
        maxLife: 1.6,
        baseOpacity: 0.65,
      });
    }
    this._smokeCursor = 0;
  }

  _initRingPool() {
    this.ringGeo = new THREE.RingGeometry(0.68, 1.0, 24);
    this.rings = [];
    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x33eeff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({
        active: false,
        mesh,
        sizeStart: 1,
        sizeEnd: 9,
        life: 0,
        maxLife: 0.35,
      });
    }
    this._ringCursor = 0;
  }

  _initAfterimagePool() {
    // Sleek holographic phantom silhouettes left behind during Quick Boosts!
    this.afterimages = [];
    const torsoG = new THREE.BoxGeometry(1.5, 2.2, 1.2);
    const wingG = new THREE.BoxGeometry(3.0, 0.7, 0.4);
    const legG = new THREE.BoxGeometry(0.55, 2.1, 0.65);

    for (let i = 0; i < MAX_AFTERIMAGES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x2ee6ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        wireframe: false,
        depthWrite: false,
        toneMapped: false,
      });
      const g = new THREE.Group();
      const body = new THREE.Mesh(torsoG, mat);
      body.position.y = 3.3;
      g.add(body);
      const wing = new THREE.Mesh(wingG, mat);
      wing.position.set(0, 3.8, -0.4);
      g.add(wing);
      const legL = new THREE.Mesh(legG, mat);
      legL.position.set(-0.6, 1.2, 0);
      g.add(legL);
      const legR = new THREE.Mesh(legG, mat);
      legR.position.set(0.6, 1.2, 0);
      g.add(legR);
      g.visible = false;
      this.group.add(g);

      this.afterimages.push({
        active: false,
        group: g,
        mat,
        life: 0,
        maxLife: 0.28,
      });
    }
    this._afterCursor = 0;
  }

  reset() {
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const p of this.glowParticles) {
      p.active = false;
      p.sprite.visible = false;
    }
    for (const p of this.smokeParticles) {
      p.active = false;
      p.sprite.visible = false;
    }
    for (const r of this.rings) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const a of this.afterimages) {
      a.active = false;
      a.group.visible = false;
    }
  }

  spawnProjectile({ ownerId, type, origin, velocity, damage, splash, color }) {
    const slot = this.projectiles.find((p) => !p.active);
    if (!slot) return null;

    slot.active = true;
    slot.ownerId = ownerId;
    slot.type = type;
    slot.pos.copy(origin);
    slot.prevPos.copy(origin);
    slot.vel.copy(velocity);
    slot.damage = damage;
    slot.splash = splash || 0;
    slot.color = color;
    slot.life = 0;
    slot.maxLife = type === 'bazooka' ? 2.4 : 1.7;
    slot.smokeTick = 0;

    slot.mesh.geometry = type === 'bazooka' ? this.rocketGeo : this.projGeo;
    slot.mesh.material.color.setHex(color);
    if (type === 'laser_rifle') {
      slot.mesh.scale.set(1.3, 1.3, 2.7);
    } else if (type === 'bazooka') {
      slot.mesh.scale.set(1.25, 1.25, 1.35);
    } else {
      slot.mesh.scale.set(0.95, 0.95, 1.6);
    }
    slot.mesh.position.copy(origin);
    this._tmpV.copy(origin).add(velocity);
    slot.mesh.lookAt(this._tmpV);
    slot.mesh.visible = true;
    return slot;
  }

  spawnGlow(pos, vel, color, sizeStart, sizeEnd, maxLife, gravity = 0, drag = 0.96) {
    const p = this.glowParticles[this._glowCursor];
    this._glowCursor = (this._glowCursor + 1) % MAX_GLOW_PARTICLES;

    p.active = true;
    p.sprite.visible = true;
    p.sprite.position.copy(pos);
    p.sprite.material.color.setHex(color);
    p.sprite.material.opacity = 1.0;
    p.sprite.scale.setScalar(sizeStart);
    p.vel.copy(vel);
    p.gravity = gravity;
    p.drag = drag;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.life = 0;
    p.maxLife = maxLife;
  }

  spawnSmoke(pos, vel, sizeStart, sizeEnd, maxLife, color = 0x1e1f24, opacity = 0.65) {
    const p = this.smokeParticles[this._smokeCursor];
    this._smokeCursor = (this._smokeCursor + 1) % MAX_SMOKE_PARTICLES;

    p.active = true;
    p.sprite.visible = true;
    p.sprite.position.copy(pos);
    p.sprite.material.color.setHex(color);
    p.sprite.material.opacity = opacity;
    p.sprite.scale.setScalar(sizeStart);
    p.vel.copy(vel);
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.life = 0;
    p.maxLife = maxLife;
    p.baseOpacity = opacity;
  }

  spawnRing(pos, normalDir, color, sizeStart, sizeEnd, maxLife = 0.32) {
    const r = this.rings[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % MAX_RINGS;

    r.active = true;
    r.mesh.visible = true;
    r.mesh.position.copy(pos);
    if (normalDir) {
      this._tmpV.copy(pos).add(normalDir);
      r.mesh.lookAt(this._tmpV);
    } else {
      r.mesh.rotation.set(-Math.PI / 2, 0, 0);
    }
    r.mesh.material.color.setHex(color);
    r.mesh.material.opacity = 0.92;
    r.mesh.scale.setScalar(sizeStart);
    r.sizeStart = sizeStart;
    r.sizeEnd = sizeEnd;
    r.life = 0;
    r.maxLife = maxLife;
  }

  spawnAfterimage(pos, rotY, rollZ, scale, color) {
    const a = this.afterimages[this._afterCursor];
    this._afterCursor = (this._afterCursor + 1) % MAX_AFTERIMAGES;

    a.active = true;
    a.group.visible = true;
    a.group.position.copy(pos);
    a.group.rotation.set(0, rotY, rollZ * 0.7);
    a.group.scale.setScalar(scale);
    a.mat.color.setHex(color);
    a.mat.opacity = 0.44;
    a.life = 0;
    a.maxLife = 0.28;
  }

  // Preset composite bursts
  burstSparks(pos, color = 0xffa838, count = 14, speed = 22) {
    this.spawnGlow(pos, this._tmpV.set(0, 0, 0), 0xffffff, 2.8, 0.2, 0.14);
    for (let i = 0; i < count; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = (Math.random() - 0.35) * Math.PI;
      const sp = speed * (0.4 + Math.random() * 0.9);
      this._tmpV.set(Math.cos(th) * Math.cos(ph) * sp, Math.sin(ph) * sp + 4, Math.sin(th) * Math.cos(ph) * sp);
      this.spawnGlow(pos, this._tmpV, i % 3 === 0 ? 0xffffff : color, 0.65 + Math.random() * 0.55, 0.08, 0.28 + Math.random() * 0.25, 32, 0.94);
    }
  }

  burstExplosion(pos, radius = 6.0, heavy = false) {
    const count = heavy ? 30 : 18;
    // Blinding core flash
    this.spawnGlow(pos, this._tmpV.set(0, 0, 0), 0xffffff, radius * 1.4, radius * 2.2, heavy ? 0.28 : 0.18);
    this.spawnGlow(pos, this._tmpV.set(0, 0.5, 0), 0xff7722, radius * 1.2, radius * 2.8, heavy ? 0.52 : 0.36);
    this.spawnRing(pos, null, 0xff8833, 1.2, radius * 2.6, heavy ? 0.48 : 0.34);

    for (let i = 0; i < count; i++) {
      const th = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.2) * Math.PI * 0.7;
      const sp = (heavy ? 32 : 20) * (0.35 + Math.random() * 0.85);
      this._tmpV.set(Math.cos(th) * Math.cos(el) * sp, Math.sin(el) * sp + 5, Math.sin(th) * Math.cos(el) * sp);
      const col = i % 3 === 0 ? 0xffe680 : i % 3 === 1 ? 0xff6b1a : 0xff2f14;
      this.spawnGlow(pos, this._tmpV, col, 1.4 + Math.random() * 1.8, 0.15, 0.4 + Math.random() * 0.45, 22, 0.93);
    }
    // Rising dark smoke plumes
    const smokeCount = heavy ? 12 : 6;
    for (let i = 0; i < smokeCount; i++) {
      this._tmpV.set((Math.random() - 0.5) * 9, 4 + Math.random() * 9, (Math.random() - 0.5) * 9);
      this.spawnSmoke(pos, this._tmpV, 2.2 + Math.random() * 1.5, 8.5 + Math.random() * 4.5, 1.1 + Math.random() * 0.9, 0x16171c, 0.72);
    }
  }

  burstBoost(pos, moveDir, color) {
    this.spawnRing(pos, moveDir, color, 1.0, 6.2, 0.28);
    for (let i = 0; i < 10; i++) {
      this._tmpV
        .copy(moveDir)
        .multiplyScalar(-(14 + Math.random() * 18))
        .addScaledVector(this._tmpDir.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5), 10);
      this.spawnGlow(pos, this._tmpV, i % 2 === 0 ? color : 0xffffff, 0.9 + Math.random() * 0.8, 0.1, 0.24 + Math.random() * 0.16, 0, 0.9);
    }
  }

  update(dt, stage, fighters, onHitFighter) {
    // 1. Update Projectiles + Collision Detection
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      p.prevPos.copy(p.pos);
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);

      // Bazooka rocket smoke & flame trail
      if (p.type === 'bazooka') {
        p.smokeTick += dt;
        if (p.smokeTick >= 0.022) {
          p.smokeTick = 0;
          this.spawnGlow(p.pos, this._tmpV.set(0, 0.5, 0), 0xff8c2a, 1.15, 0.15, 0.22);
          this.spawnSmoke(p.pos, this._tmpV.set((Math.random() - 0.5) * 1.5, 1.8, (Math.random() - 0.5) * 1.5), 0.9, 3.0, 0.65, 0x302b28, 0.42);
        }
      } else if (p.type === 'laser_rifle' && Math.random() < 0.6) {
        this.spawnGlow(p.pos, this._tmpV.set(0, 0, 0), p.color, 0.72, 0.08, 0.14);
      }

      // Check fighter collision (capsule distance along projectile segment!)
      let hit = false;
      for (const f of fighters) {
        if (f.id === p.ownerId || f.dead) continue;
        const center = f.getCenterPos(this._tmpV);
        const hitR = f.spec.hitRadius + (p.type === 'bazooka' ? 0.65 : 0.35);
        // Closest point on segment prevPos -> pos
        this._tmpDir.subVectors(p.pos, p.prevPos);
        const segLenSq = this._tmpDir.lengthSq();
        let t = 0;
        if (segLenSq > 1e-6) {
          t = THREE.MathUtils.clamp(
            ((center.x - p.prevPos.x) * this._tmpDir.x +
              (center.y - p.prevPos.y) * this._tmpDir.y +
              (center.z - p.prevPos.z) * this._tmpDir.z) /
              segLenSq,
            0,
            1
          );
        }
        const cx = p.prevPos.x + this._tmpDir.x * t;
        const cy = p.prevPos.y + this._tmpDir.y * t;
        const cz = p.prevPos.z + this._tmpDir.z * t;
        const dx = center.x - cx;
        const dy = (center.y - cy) * 0.68; // Slightly taller vertical hitbox for humanoid mech
        const dz = center.z - cz;
        if (dx * dx + dy * dy + dz * dz <= hitR * hitR) {
          hit = true;
          p.active = false;
          p.mesh.visible = false;
          if (p.splash > 0) {
            this.burstExplosion(p.pos, p.splash * 0.85, false);
          } else {
            this.burstSparks(p.pos, p.color, 13, 24);
          }
          onHitFighter(f, p.damage, p.type === 'bazooka' ? 0.38 : 0.12, p.pos, p.ownerId, p.type);
          break;
        }
      }
      if (hit) continue;

      // Check stage cover obstacle & ground collision
      if (stage.testPointHit(p.pos, 0.25)) {
        p.active = false;
        p.mesh.visible = false;
        if (p.splash > 0) {
          this.burstExplosion(p.pos, p.splash * 0.85, false);
          // Splash damage check on opponent!
          for (const f of fighters) {
            if (f.id === p.ownerId || f.dead) continue;
            const d = f.getCenterPos(this._tmpV).distanceTo(p.pos);
            if (d < p.splash) {
              const falloff = 1 - (d / p.splash) * 0.55;
              onHitFighter(f, Math.round(p.damage * falloff), 0.28, p.pos, p.ownerId, 'bazooka_splash');
            }
          }
        } else {
          this.burstSparks(p.pos, p.color, 7, 16);
        }
      }
    }

    // 2. Update Additive Glow Particles
    const dragPow = Math.pow(0.95, dt * 60);
    for (const p of this.glowParticles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const k = p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(dragPow);
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(THREE.MathUtils.lerp(p.sizeStart, p.sizeEnd, k));
      p.sprite.material.opacity = (1 - k) * (1 - k);
    }

    // 3. Update Smoke Particles
    for (const p of this.smokeParticles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const k = p.life / p.maxLife;
      p.vel.multiplyScalar(Math.pow(0.97, dt * 60));
      p.vel.y += 2.2 * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(THREE.MathUtils.lerp(p.sizeStart, p.sizeEnd, k));
      p.sprite.material.opacity = p.baseOpacity * (1 - k);
    }

    // 4. Update Shockwave Rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const k = r.life / r.maxLife;
      const ease = 1 - Math.pow(1 - k, 3);
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.sizeStart, r.sizeEnd, ease));
      r.mesh.material.opacity = (1 - k) * 0.88;
    }

    // 5. Update Quick Boost Afterimages
    for (const a of this.afterimages) {
      if (!a.active) continue;
      a.life += dt;
      if (a.life >= a.maxLife) {
        a.active = false;
        a.group.visible = false;
        continue;
      }
      const k = a.life / a.maxLife;
      a.mat.opacity = 0.44 * (1 - k);
    }
  }
}
