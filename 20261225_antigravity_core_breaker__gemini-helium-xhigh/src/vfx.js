(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  class VFXManager {
    constructor(scene) {
      this.scene = scene;
      this.projectiles = [];
      this.particles = [];
      this.slashes = [];
      this.rings = [];
      this.ghosts = [];
      this.debris = [];
      this.flashes = [];
      this.destructions = [];

      // Shared geometries
      this.sphereGeo = new THREE.SphereGeometry(1, 10, 8);
      this.boltGeo = new THREE.CylinderGeometry(0.14, 0.2, 2.8, 6);
      this.boltGeo.rotateX(Math.PI / 2);
      this.missileGeo = new THREE.ConeGeometry(0.24, 1.45, 7);
      this.missileGeo.rotateX(Math.PI / 2);
      this.ringGeo = new THREE.TorusGeometry(1, 0.085, 8, 28);
      this.scorchGeo = new THREE.CircleGeometry(1, 24);
      this.scorchGeo.rotateX(-Math.PI / 2);
      this.sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.95);
    }

    spawnProjectile(opts) {
      // opts: { owner, pos, dir, speed, damage, color, radius, life, type, turnRate, target, stagger }
      const isMissile = opts.type === 'missile';
      const isRail = opts.type === 'rail';
      const geo = isMissile ? this.missileGeo : isRail ? new THREE.CylinderGeometry(0.24, 0.34, 7.2, 8).rotateX(Math.PI / 2) : this.boltGeo;
      const mat = new THREE.MeshBasicMaterial({
        color: opts.color,
        transparent: true,
        opacity: 0.98,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(opts.pos);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), opts.dir.clone().normalize());
      mesh.quaternion.copy(q);

      // Additive halo glow sprite
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: CB.textures.getGlowTexture(),
          color: opts.color,
          transparent: true,
          opacity: isRail ? 0.95 : 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const glowSize = isRail ? 4.4 : isMissile ? 2.4 : 1.75;
      sprite.scale.set(glowSize, glowSize, 1);
      mesh.add(sprite);

      this.scene.add(mesh);

      if (isRail) {
        // Muzzle shockwave rings for rail cannon punch!
        this.spawnRing(opts.pos, opts.dir, opts.color, 0.9, 5.2, 0.28);
        this.spawnFlash(opts.pos, opts.color, 4.5, 0.16);
      } else {
        this.spawnFlash(opts.pos, opts.color, 2.0, 0.08);
      }

      this.projectiles.push({
        owner: opts.owner,
        type: opts.type,
        mesh,
        pos: opts.pos.clone(),
        vel: opts.dir.clone().normalize().multiplyScalar(opts.speed),
        speed: opts.speed,
        damage: opts.damage,
        radius: opts.radius,
        life: opts.life,
        maxLife: opts.life,
        turnRate: opts.turnRate || 0,
        target: opts.target || null,
        stagger: opts.stagger || 8,
        color: opts.color,
        trailTimer: 0,
        customGeo: isRail ? geo : null,
      });
    }

    spawnSlashArc(pos, yaw, pitch, color, colorAlt, radius, arcSpan, isThrust = false) {
      const group = new THREE.Group();
      group.position.copy(pos);
      group.rotation.y = yaw;
      group.rotation.x = pitch;

      if (isThrust) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(1.15, radius * 1.45, 10, 1, true),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        cone.rotation.x = Math.PI / 2;
        cone.position.z = radius * 0.7;
        group.add(cone);

        const core = new THREE.Mesh(
          new THREE.ConeGeometry(0.45, radius * 1.35, 8, 1, true),
          new THREE.MeshBasicMaterial({
            color: '#ffffff',
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        core.rotation.x = Math.PI / 2;
        core.position.z = radius * 0.65;
        group.add(core);
      } else {
        // Tapered horizontal/diagonal plasma ribbon arc
        const outer = new THREE.Mesh(
          new THREE.RingGeometry(radius * 0.56, radius, 22, 1, -arcSpan * 0.5, arcSpan),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.92,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        outer.rotation.x = -Math.PI / 2;
        outer.rotation.z = -Math.PI / 2;
        group.add(outer);

        const inner = new THREE.Mesh(
          new THREE.RingGeometry(radius * 0.76, radius * 0.96, 20, 1, -arcSpan * 0.45, arcSpan * 0.9),
          new THREE.MeshBasicMaterial({
            color: colorAlt || '#ffffff',
            transparent: true,
            opacity: 0.96,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        inner.rotation.x = -Math.PI / 2;
        inner.rotation.z = -Math.PI / 2;
        inner.position.y = 0.06;
        group.add(inner);
      }

      this.scene.add(group);
      this.slashes.push({
        group,
        life: 0.28,
        maxLife: 0.28,
        isThrust,
      });
    }

    spawnRing(pos, normalDir, color, startScale, endScale, duration) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.position.copy(pos);
      if (normalDir) {
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normalDir.clone().normalize());
        mesh.quaternion.copy(q);
      } else {
        mesh.rotation.x = Math.PI / 2;
      }
      mesh.scale.setScalar(startScale);
      this.scene.add(mesh);
      this.rings.push({ mesh, startScale, endScale, life: duration, maxLife: duration });
    }

    spawnFlash(pos, color, intensity = 3.0, duration = 0.12) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: CB.textures.getGlowTexture(),
          color,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sprite.position.copy(pos);
      sprite.scale.setScalar(intensity * 1.4);
      this.scene.add(sprite);

      let light = null;
      if (this.flashes.length < 4 && intensity >= 2.8) {
        light = new THREE.PointLight(color, intensity * 2.2, 26);
        light.position.copy(pos);
        this.scene.add(light);
      }
      this.flashes.push({ sprite, light, baseScale: intensity * 1.4, life: duration, maxLife: duration });
    }

    spawnSparks(pos, count, color, speed = 18, size = 1.0) {
      for (let i = 0; i < count; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? '#ffffff' : color,
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.sparkGeo, mat);
        mesh.position.copy(pos);
        const dir = new THREE.Vector3(
          Math.random() * 2 - 1,
          Math.random() * 1.4 + 0.15,
          Math.random() * 2 - 1
        ).normalize();
        const spd = speed * (0.45 + Math.random() * 0.9);
        const vel = dir.multiplyScalar(spd);
        mesh.scale.set(size, size, size * (0.8 + Math.random() * 1.1));
        mesh.lookAt(pos.clone().add(vel));
        this.scene.add(mesh);
        this.particles.push({
          type: 'spark',
          mesh,
          vel,
          life: 0.22 + Math.random() * 0.28,
          maxLife: 0.5,
          gravity: 22,
          grow: -0.5,
        });
      }
    }

    spawnSmoke(pos, color, startScale = 1.1, endScale = 3.6, duration = 0.75, upward = 3.5) {
      const mat = new THREE.SpriteMaterial({
        map: CB.textures.getSmokeTexture(),
        color,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(pos);
      sprite.scale.setScalar(startScale);
      this.scene.add(sprite);
      this.particles.push({
        type: 'smoke',
        mesh: sprite,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3.5, upward + Math.random() * 2.5, (Math.random() - 0.5) * 3.5),
        life: duration,
        maxLife: duration,
        gravity: -0.6,
        startScale,
        endScale,
      });
    }

    spawnFireball(pos, startScale = 1.5, endScale = 6.5, duration = 0.55) {
      const mat = new THREE.SpriteMaterial({
        map: CB.textures.getGlowTexture(),
        color: '#ff962e',
        transparent: true,
        opacity: 0.98,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(pos);
      sprite.scale.setScalar(startScale);
      this.scene.add(sprite);
      this.particles.push({
        type: 'fire',
        mesh: sprite,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 3),
        life: duration,
        maxLife: duration,
        gravity: -1.5,
        startScale,
        endScale,
      });
    }

    spawnAfterimage(mechRig, colorHex) {
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      // Lightweight silhouette ghost tapered to match AC proportions
      const c = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.55, 1.8, 6), mat);
      c.position.y = 4.4;
      const w = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.25, 0.55), mat);
      w.position.set(0, 5.1, -0.5);
      const l1 = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 2.9, 6), mat);
      l1.position.set(0.75, 1.65, 0);
      const l2 = l1.clone();
      l2.position.x = -0.75;
      group.add(c, w, l1, l2);

      group.position.copy(mechRig.root.position);
      group.rotation.copy(mechRig.root.rotation);
      this.scene.add(group);
      this.ghosts.push({ group, mat, life: 0.28, maxLife: 0.28 });
    }

    triggerDestruction(mechRig, onStageBlast) {
      const center = mechRig.getCenterWorldPos(new THREE.Vector3());
      const color = mechRig.spec.colors.accent;
      const primary = mechRig.spec.colors.primary;

      // Stage 0: initial rupture sparks + armor tear
      this.spawnFlash(center, '#fff1c9', 9.0, 0.36);
      this.spawnFireball(center, 2.6, 11.5, 0.72);
      this.spawnFireball(center.clone().add(new THREE.Vector3(-1.2, 1.4, 0.8)), 1.8, 8.8, 0.65);
      this.spawnSparks(center, 40, '#ffbb44', 34, 1.35);
      this.spawnRing(center, null, '#ff8e33', 1.2, 16.0, 0.58);

      // Hide original mech cleanly while spawning flying rigid-body debris pieces!
      mechRig.root.updateMatrixWorld(true);
      const debrisPieces = [];
      mechRig.debrisSources.forEach((src, i) => {
        const wp = new THREE.Vector3();
        const wq = new THREE.Quaternion();
        src.getWorldPosition(wp);
        src.getWorldQuaternion(wq);
        const geo = new THREE.BoxGeometry(
          i === 0 ? 1.9 : 0.75 + (i % 3) * 0.45,
          i === 0 ? 1.4 : 0.55 + ((i + 1) % 3) * 0.4,
          i === 0 ? 1.5 : 0.8 + (i % 2) * 0.55
        );
        const mat = new THREE.MeshStandardMaterial({
          color: i % 3 === 0 ? '#2b2422' : i % 2 === 0 ? '#3a3432' : color,
          metalness: 0.78,
          roughness: 0.42,
          emissive: '#ff521a',
          emissiveIntensity: i < 5 ? 0.55 : 0.18,
        });
        const chunk = new THREE.Mesh(geo, mat);
        chunk.castShadow = true;
        chunk.position.copy(wp);
        chunk.quaternion.copy(wq);
        const outDir = wp.clone().sub(center);
        if (outDir.lengthSq() < 0.01) outDir.set(Math.random() - 0.5, 0.5, Math.random() - 0.5);
        outDir.normalize();
        const vel = outDir.multiplyScalar(14 + Math.random() * 20);
        vel.y += 10 + Math.random() * 14;
        const angVel = new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14
        );
        this.scene.add(chunk);
        this.debris.push({
          mesh: chunk,
          vel,
          angVel,
          life: 4.5 + Math.random() * 1.5,
          bounces: 0,
          smokeTimer: Math.random() * 0.08,
        });
        debrisPieces.push(chunk);
      });

      // Add extra smaller flying armor shards
      for (let i = 0; i < 8; i++) {
        const chunk = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.25, 0.85),
          new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? '#1b1f25' : color, metalness: 0.8, roughness: 0.35 })
        );
        chunk.position.copy(center);
        const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
        const vel = new THREE.Vector3(Math.cos(ang) * (18 + Math.random() * 14), 14 + Math.random() * 16, Math.sin(ang) * (18 + Math.random() * 14));
        this.scene.add(chunk);
        this.debris.push({
          mesh: chunk,
          vel,
          angVel: new THREE.Vector3(Math.random() * 18, Math.random() * 18, Math.random() * 18),
          life: 4.2,
          bounces: 0,
          smokeTimer: 0.05,
        });
      }

      // Ground scorch blast decal
      const scorch = new THREE.Mesh(
        this.scorchGeo,
        new THREE.MeshBasicMaterial({
          color: '#110d0c',
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        })
      );
      scorch.position.set(center.x, 0.09, center.z);
      scorch.scale.setScalar(8.5);
      this.scene.add(scorch);
      this.rings.push({ mesh: scorch, startScale: 2.5, endScale: 10.5, life: 5.5, maxLife: 5.5, isScorch: true });

      mechRig.root.visible = false;

      // Schedule sequential secondary & final massive core blasts!
      this.destructions.push({
        center,
        elapsed: 0,
        stage1Done: false,
        stage2Done: false,
        smokeTimer: 0,
        onStageBlast,
      });
    }

    update(dt, pillars, onHit) {
      // Projectiles
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this._removeProjectile(i);
          continue;
        }

        // Homing missile curve steering
        if (p.type === 'missile' && p.target && p.target.alive) {
          const targetCenter = p.target.rig.getCenterWorldPos(new THREE.Vector3());
          const desired = targetCenter.sub(p.pos).normalize();
          const curDir = p.vel.clone().normalize();
          curDir.lerp(desired, Math.min(1, dt * p.turnRate)).normalize();
          p.vel.copy(curDir).multiplyScalar(p.speed);
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), curDir);
          p.mesh.quaternion.copy(q);

          p.trailTimer -= dt;
          if (p.trailTimer <= 0) {
            p.trailTimer = 0.032;
            this.spawnSmoke(p.pos, '#e6d8ff', 0.45, 1.45, 0.42, 0.6);
          }
        }

        const prevPos = p.pos.clone();
        p.pos.addScaledVector(p.vel, dt);
        p.mesh.position.copy(p.pos);

        // Floor hit check
        if (p.pos.y <= 0.1) {
          this.spawnSparks(p.pos, 6, p.color, 12, 0.7);
          this._removeProjectile(i);
          continue;
        }

        // Pillar collision check (segment approx)
        let hitPillar = false;
        for (const pl of pillars) {
          if (p.pos.y < pl.h) {
            const hw = pl.w * 0.5 + 0.5;
            const hd = pl.d * 0.5 + 0.5;
            if (Math.abs(p.pos.x - pl.x) < hw && Math.abs(p.pos.z - pl.z) < hd) {
              hitPillar = true;
              break;
            }
          }
        }
        if (hitPillar) {
          this.spawnSparks(p.pos, p.type === 'rail' ? 18 : 7, p.color, 16, p.type === 'rail' ? 1.1 : 0.75);
          this.spawnSmoke(p.pos, '#999999', 0.5, 1.8, 0.38, 1.2);
          CB.audio.playRicochet();
          this._removeProjectile(i);
          continue;
        }

        // Hit actor check (using swept distance from prevPos to pos so fast railguns never tunnel!)
        if (p.target && p.target.alive) {
          const hitCenter = p.target.rig.getCenterWorldPos(new THREE.Vector3());
          const hitR = p.target.spec.hitRadius + p.radius;
          const seg = p.pos.clone().sub(prevPos);
          const segLenSq = seg.lengthSq();
          let t = 0;
          if (segLenSq > 0.0001) {
            t = Math.max(0, Math.min(1, hitCenter.clone().sub(prevPos).dot(seg) / segLenSq));
          }
          const closest = prevPos.clone().addScaledVector(seg, t);
          // Ellipsoidal vertical forgiveness so shots near chest/legs register cleanly
          const dx = closest.x - hitCenter.x;
          const dz = closest.z - hitCenter.z;
          const dy = (closest.y - hitCenter.y) * 0.72;
          if (dx * dx + dz * dz + dy * dy <= hitR * hitR) {
            onHit(p, closest);
            this._removeProjectile(i);
            continue;
          }
        }
      }

      // Slash ribbons
      for (let i = this.slashes.length - 1; i >= 0; i--) {
        const s = this.slashes[i];
        s.life -= dt;
        if (s.life <= 0) {
          this.scene.remove(s.group);
          s.group.traverse((c) => {
            if (c.geometry) c.geometry.dispose();
            if (c.material) c.material.dispose();
          });
          this.slashes.splice(i, 1);
          continue;
        }
        const k = 1 - s.life / s.maxLife;
        s.group.scale.setScalar(s.isThrust ? 0.9 + k * 0.45 : 0.92 + k * 0.36);
        s.group.traverse((c) => {
          if (c.material) c.material.opacity = Math.max(0, (1 - k) * 0.95);
        });
      }

      // Rings & Scorch decals
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life -= dt;
        if (r.life <= 0) {
          this.scene.remove(r.mesh);
          r.mesh.material.dispose();
          this.rings.splice(i, 1);
          continue;
        }
        const k = 1 - r.life / r.maxLife;
        const ease = 1 - Math.pow(1 - k, 3);
        const sc = r.startScale + (r.endScale - r.startScale) * (r.isScorch ? Math.min(1, ease * 6) : ease);
        r.mesh.scale.setScalar(sc);
        r.mesh.material.opacity = r.isScorch ? Math.max(0, 0.72 * (1 - k * 0.55)) : Math.max(0, 0.92 * (1 - k));
      }

      // Flashes
      for (let i = this.flashes.length - 1; i >= 0; i--) {
        const f = this.flashes[i];
        f.life -= dt;
        if (f.life <= 0) {
          this.scene.remove(f.sprite);
          f.sprite.material.dispose();
          if (f.light) this.scene.remove(f.light);
          this.flashes.splice(i, 1);
          continue;
        }
        const p = f.life / f.maxLife;
        f.sprite.material.opacity = p;
        f.sprite.scale.setScalar(f.baseScale * (1.2 - p * 0.25));
        if (f.light) f.light.intensity = p * 9.0;
      }

      // Particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          this.scene.remove(pt.mesh);
          pt.mesh.material.dispose();
          this.particles.splice(i, 1);
          continue;
        }
        const k = 1 - pt.life / pt.maxLife;
        pt.vel.y -= (pt.gravity || 0) * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
        if (pt.type === 'spark') {
          pt.mesh.lookAt(pt.mesh.position.clone().add(pt.vel));
          pt.mesh.material.opacity = Math.max(0, 1 - k * k);
        } else {
          const sc = pt.startScale + (pt.endScale - pt.startScale) * k;
          pt.mesh.scale.setScalar(sc);
          pt.mesh.material.opacity = (pt.type === 'fire' ? 0.95 : 0.55) * (1 - k);
          if (pt.type === 'fire') {
            // Cool fireball from white-yellow → orange → deep crimson
            if (k < 0.35) pt.mesh.material.color.set('#ffe499');
            else if (k < 0.7) pt.mesh.material.color.set('#ff6b1a');
            else pt.mesh.material.color.set('#44140a');
          }
        }
      }

      // Afterimages
      for (let i = this.ghosts.length - 1; i >= 0; i--) {
        const gh = this.ghosts[i];
        gh.life -= dt;
        if (gh.life <= 0) {
          this.scene.remove(gh.group);
          gh.group.traverse((c) => {
            if (c.geometry) c.geometry.dispose();
          });
          gh.mat.dispose();
          this.ghosts.splice(i, 1);
          continue;
        }
        gh.mat.opacity = 0.42 * (gh.life / gh.maxLife);
      }

      // Rigid-body debris chunks from 大破
      for (let i = this.debris.length - 1; i >= 0; i--) {
        const d = this.debris[i];
        d.life -= dt;
        if (d.life <= 0) {
          this.scene.remove(d.mesh);
          d.mesh.geometry.dispose();
          d.mesh.material.dispose();
          this.debris.splice(i, 1);
          continue;
        }
        d.vel.y -= 28 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.angVel.x * dt;
        d.mesh.rotation.y += d.angVel.y * dt;
        d.mesh.rotation.z += d.angVel.z * dt;
        if (d.mesh.position.y < 0.45) {
          d.mesh.position.y = 0.45;
          d.vel.y = Math.abs(d.vel.y) * 0.42;
          d.vel.x *= 0.74;
          d.vel.z *= 0.74;
          d.angVel.multiplyScalar(0.65);
          if (d.bounces < 2) {
            d.bounces++;
            this.spawnSparks(d.mesh.position, 5, '#ff9d3a', 10, 0.75);
          }
        }
        d.smokeTimer -= dt;
        if (d.smokeTimer <= 0 && d.life > 1.0) {
          d.smokeTimer = 0.08 + Math.random() * 0.06;
          this.spawnSmoke(d.mesh.position, '#282222', 0.65, 2.2, 0.8, 2.4);
        }
      }

      // Multi-stage catastrophic destruction sequencer
      for (let i = this.destructions.length - 1; i >= 0; i--) {
        const ds = this.destructions[i];
        ds.elapsed += dt;
        ds.smokeTimer -= dt;
        if (ds.smokeTimer <= 0 && ds.elapsed < 2.8) {
          ds.smokeTimer = 0.09;
          const off = new THREE.Vector3((Math.random() - 0.5) * 4.8, Math.random() * 2.5, (Math.random() - 0.5) * 4.8);
          this.spawnSmoke(ds.center.clone().add(off), '#1d1a1c', 1.6, 5.2, 1.35, 5.5);
        }
        if (!ds.stage1Done && ds.elapsed >= 0.24) {
          ds.stage1Done = true;
          const p2 = ds.center.clone().add(new THREE.Vector3(1.8, 1.2, -1.4));
          this.spawnFireball(p2, 2.2, 10.5, 0.75);
          this.spawnSparks(p2, 26, '#ff6d1f', 28, 1.25);
          this.spawnRing(ds.center, null, '#ffca66', 1.8, 22.0, 0.7);
          if (ds.onStageBlast) ds.onStageBlast(1);
        }
        if (!ds.stage2Done && ds.elapsed >= 0.56) {
          ds.stage2Done = true;
          // Massive final core detonation!
          this.spawnFlash(ds.center, '#ffffff', 12.0, 0.45);
          this.spawnFireball(ds.center, 3.8, 16.5, 0.98);
          this.spawnFireball(ds.center.clone().add(new THREE.Vector3(0, 3.5, 0)), 2.8, 13.5, 1.15);
          this.spawnSparks(ds.center, 46, '#ffbb55', 38, 1.45);
          this.spawnRing(ds.center, null, '#ff7722', 2.2, 34.0, 0.9);
          this.spawnRing(ds.center, new THREE.Vector3(0, 1, 0), '#ffe8a8', 1.2, 28.0, 0.65);
          if (ds.onStageBlast) ds.onStageBlast(2);
        }
        if (ds.elapsed > 3.2) {
          this.destructions.splice(i, 1);
        }
      }
    }

    _removeProjectile(idx) {
      const p = this.projectiles[idx];
      this.scene.remove(p.mesh);
      if (p.customGeo) p.customGeo.dispose();
      p.mesh.material.dispose();
      p.mesh.traverse((c) => {
        if (c.isSprite && c.material) c.material.dispose();
      });
      this.projectiles.splice(idx, 1);
    }

    clear() {
      while (this.projectiles.length) this._removeProjectile(0);
      for (const s of this.slashes) {
        this.scene.remove(s.group);
        s.group.traverse((c) => {
          if (c.geometry) c.geometry.dispose();
          if (c.material) c.material.dispose();
        });
      }
      this.slashes.length = 0;
      for (const r of this.rings) {
        this.scene.remove(r.mesh);
        r.mesh.material.dispose();
      }
      this.rings.length = 0;
      for (const p of this.particles) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
      }
      this.particles.length = 0;
      for (const f of this.flashes) {
        this.scene.remove(f.sprite);
        f.sprite.material.dispose();
        if (f.light) this.scene.remove(f.light);
      }
      this.flashes.length = 0;
      for (const g of this.ghosts) {
        this.scene.remove(g.group);
        g.group.traverse((c) => {
          if (c.geometry) c.geometry.dispose();
        });
        g.mat.dispose();
      }
      this.ghosts.length = 0;
      for (const d of this.debris) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        d.mesh.material.dispose();
      }
      this.debris.length = 0;
      this.destructions.length = 0;
    }
  }

  CB.VFXManager = VFXManager;
})(window);
