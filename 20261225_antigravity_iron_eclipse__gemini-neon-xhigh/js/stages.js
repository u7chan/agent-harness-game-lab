// IRON ECLIPSE — 3 Distinct 3D Combat Arenas + Obstacle Collision & Line-of-Sight Physics
import * as THREE from 'three';
import { getStageFloorMaps, getCoverTexture, getSkyTexture } from './textures.js';

export class StageManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.colliders = [];
    this.arenaRadius = 66;
    this.currentStage = null;
    this.ambientAnimated = [];
  }

  clear() {
    while (this.group.children.length > 0) {
      const child = this.group.children[0];
      this.group.remove(child);
      child.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else o.material.dispose();
          }
        }
      });
    }
    this.colliders = [];
    this.ambientAnimated = [];
  }

  /**
   * Builds a dramatic industrial turntable hangar stage for Title & Garage previews.
   */
  buildGarageStage() {
    this.clear();
    this.currentStage = null;
    this.arenaRadius = 40;

    this.scene.background = new THREE.Color(0x070a10);
    this.scene.fog = new THREE.FogExp2(0x070a10, 0.018);

    // Studio 3-point rim lighting for dramatic metallic PBR reflections
    const hemi = new THREE.HemisphereLight(0x527399, 0x10141c, 0.95);
    this.group.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xdceeff, 2.8);
    keyLight.position.set(10, 18, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 45;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    this.group.add(keyLight);

    const rimAmber = new THREE.PointLight(0xff8c2a, 5.5, 28, 1.5);
    rimAmber.position.set(-7.5, 7.0, -7.5);
    this.group.add(rimAmber);

    const rimCyan = new THREE.PointLight(0x2ce6ff, 4.5, 28, 1.5);
    rimCyan.position.set(8.0, 4.5, -5.0);
    this.group.add(rimCyan);

    // Floor & elevated turntable platform
    const floorMaps = getStageFloorMaps('hangar');
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorMaps.map,
      bumpMap: floorMaps.bumpMap,
      bumpScale: 0.05,
      metalness: 0.65,
      roughness: 0.42,
    });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 0.6, 32), floorMat);
    floor.position.y = -0.35;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Armored turntable dais
    const daisMat = new THREE.MeshStandardMaterial({ color: 0x1e2630, metalness: 0.85, roughness: 0.32 });
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 5.1, 0.38, 12), daisMat);
    dais.position.y = -0.18;
    dais.receiveShadow = true;
    this.group.add(dais);

    // Glowing ring around turntable
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff8c1a, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.45, 4.62, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.group.add(ring);

    const outerRingMat = new THREE.MeshBasicMaterial({ color: 0x26d8ff, transparent: true, opacity: 0.55, toneMapped: false });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(6.2, 6.32, 48), outerRingMat);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.02;
    this.group.add(outerRing);
    this.ambientAnimated.push({ mesh: outerRing, speed: 0.16 });

    // Background structural hangar ribs & gantry trusses
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x18202a, metalness: 0.8, roughness: 0.46 });
    const stripMat = new THREE.MeshBasicMaterial({ color: 0xff9426, toneMapped: false });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.3;
      const dist = 14.5;
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.4, 18, 1.8), steelMat);
      col.position.set(Math.cos(ang) * dist, 9, Math.sin(ang) * dist);
      col.lookAt(0, 9, 0);
      this.group.add(col);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 8.5, 0.12), stripMat);
      strip.position.set(Math.cos(ang) * (dist - 0.95), 7.5, Math.sin(ang) * (dist - 0.95));
      strip.lookAt(0, 7.5, 0);
      this.group.add(strip);
    }
  }

  /**
   * Builds one of the 3 full 1vs1 Combat Arenas with lighting, backdrop, cover, and collision.
   */
  buildBattleStage(stageSpec) {
    this.clear();
    this.currentStage = stageSpec;
    this.arenaRadius = stageSpec.arenaRadius;

    this.scene.background = new THREE.Color(stageSpec.bgColor);
    this.scene.fog = new THREE.FogExp2(stageSpec.fogColor, stageSpec.fogDensity);

    // 1. Sky Dome
    const skyMat = new THREE.MeshBasicMaterial({
      map: getSkyTexture(stageSpec),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(260, 24, 16), skyMat);
    this.group.add(sky);

    // 2. Dynamic Lights & Crisp Shadows
    const hemi = new THREE.HemisphereLight(stageSpec.hemiSky, stageSpec.hemiGround, stageSpec.hemiIntensity);
    this.group.add(hemi);

    const sun = new THREE.DirectionalLight(stageSpec.sunColor, stageSpec.sunIntensity);
    sun.position.set(...stageSpec.sunPos);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 210;
    const sc = 78;
    sun.shadow.camera.left = -sc;
    sun.shadow.camera.right = sc;
    sun.shadow.camera.top = sc;
    sun.shadow.camera.bottom = -sc;
    sun.shadow.bias = -0.0007;
    this.group.add(sun);

    // Dual arena rim accent lights
    const acc1 = new THREE.PointLight(stageSpec.accentLight, 3.2, 115, 1.3);
    acc1.position.set(-45, 22, -45);
    this.group.add(acc1);

    const acc2 = new THREE.PointLight(stageSpec.accentLight2, 3.2, 115, 1.3);
    acc2.position.set(45, 22, 45);
    this.group.add(acc2);

    // 3. Main Combat Deck Floor
    const floorMaps = getStageFloorMaps(stageSpec.id);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorMaps.map,
      bumpMap: floorMaps.bumpMap,
      bumpScale: 0.08,
      metalness: stageSpec.id === 'foundry' ? 0.25 : 0.62,
      roughness: stageSpec.id === 'foundry' ? 0.78 : 0.44,
    });
    const R = stageSpec.arenaRadius;
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(R + 3, R + 6, 3.0, 24), floorMat);
    deck.position.y = -1.5;
    deck.receiveShadow = true;
    this.group.add(deck);

    // Arena boundary luminous ring + center combat circle
    const rimGlow = new THREE.MeshBasicMaterial({
      color: stageSpec.accentLight,
      transparent: true,
      opacity: 0.72,
      toneMapped: false,
    });
    const boundRing = new THREE.Mesh(new THREE.RingGeometry(R - 0.55, R, 64), rimGlow);
    boundRing.rotation.x = -Math.PI / 2;
    boundRing.position.y = 0.04;
    this.group.add(boundRing);

    const centerRing = new THREE.Mesh(
      new THREE.RingGeometry(15.5, 16.0, 48),
      new THREE.MeshBasicMaterial({
        color: stageSpec.accentLight2,
        transparent: true,
        opacity: 0.35,
        toneMapped: false,
      })
    );
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.y = 0.04;
    this.group.add(centerRing);

    // 4. Perimeter Pylons & Stage-Specific Environmental Landmarks
    const pylonCount = 12;
    const steelMat = new THREE.MeshStandardMaterial({
      color: stageSpec.id === 'foundry' ? 0x3b261e : stageSpec.id === 'hangar' ? 0x2c3744 : 0x1b2432,
      metalness: 0.75,
      roughness: 0.45,
    });
    const beaconMat = new THREE.MeshBasicMaterial({ color: stageSpec.accentLight, toneMapped: false });
    const beaconMat2 = new THREE.MeshBasicMaterial({ color: stageSpec.accentLight2, toneMapped: false });

    for (let i = 0; i < pylonCount; i++) {
      const ang = (i / pylonCount) * Math.PI * 2;
      const px = Math.cos(ang) * (R + 1.5);
      const pz = Math.sin(ang) * (R + 1.5);
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(2.8, 18, 2.8), steelMat);
      pylon.position.set(px, 9, pz);
      pylon.lookAt(0, 9, 0);
      this.group.add(pylon);

      const lightStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 11.5, 0.32),
        i % 2 === 0 ? beaconMat : beaconMat2
      );
      lightStrip.position.set(Math.cos(ang) * (R + 0.05), 8.5, Math.sin(ang) * (R + 0.05));
      lightStrip.lookAt(0, 8.5, 0);
      this.group.add(lightStrip);
    }

    if (stageSpec.id === 'orbital') {
      // Distant orbital steel truss ring & floating beacon towers
      const trussRing = new THREE.Mesh(
        new THREE.TorusGeometry(R + 18, 1.4, 6, 36),
        new THREE.MeshStandardMaterial({ color: 0x1a2638, metalness: 0.85, roughness: 0.4 })
      );
      trussRing.rotation.x = Math.PI / 2;
      trussRing.position.y = 26;
      this.group.add(trussRing);
      this.ambientAnimated.push({ mesh: trussRing, speed: 0.03 });
    } else if (stageSpec.id === 'foundry') {
      // Colossal overhead rusted industrial pipelines & smokestack silhouettes
      const pipeMat = new THREE.MeshStandardMaterial({ color: 0x5c2f20, metalness: 0.6, roughness: 0.75 });
      for (const zOff of [-46, 46]) {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, R * 2.2, 12), pipeMat);
        pipe.rotation.z = Math.PI / 2;
        pipe.position.set(0, 22, zOff);
        this.group.add(pipe);
      }
      // Smokestack towers outside perimeter
      for (let i = 0; i < 5; i++) {
        const ang = -2.4 + i * 0.62;
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.5, 65, 10), pipeMat);
        stack.position.set(Math.cos(ang) * (R + 34), 26, Math.sin(ang) * (R + 34));
        this.group.add(stack);
      }
    } else {
      // Underground Hangar: Massive enclosed brutalist chamber walls, overhead ribs & fluorescent light banks!
      const ceilMat = new THREE.MeshStandardMaterial({ color: 0x1a232e, metalness: 0.72, roughness: 0.46 });
      const wallMat = new THREE.MeshStandardMaterial({ color: 0x202b38, metalness: 0.58, roughness: 0.56, side: THREE.BackSide });
      const fluoMat = new THREE.MeshBasicMaterial({ color: 0xdff5ff, toneMapped: false });

      const chamber = new THREE.Mesh(new THREE.CylinderGeometry(R + 12, R + 12, 46, 16, 1, true), wallMat);
      chamber.position.y = 22;
      this.group.add(chamber);

      const ceiling = new THREE.Mesh(new THREE.CylinderGeometry(R + 14, R + 14, 2, 16), ceilMat);
      ceiling.position.y = 43;
      this.group.add(ceiling);

      // Horizontal illuminated wall light band
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(R + 11.4, R + 11.4, 0.9, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x70d6ff, side: THREE.BackSide, toneMapped: false })
      );
      band.position.y = 18;
      this.group.add(band);

      for (let x = -48; x <= 48; x += 24) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, R * 2.1), ceilMat);
        beam.position.set(x, 38, 0);
        this.group.add(beam);

        const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.4, R * 1.6), fluoMat);
        lamp.position.set(x, 36.1, 0);
        this.group.add(lamp);
      }
    }

    // 5. Tactical Cover Obstacles (with exact collision metadata!)
    const coverTex = getCoverTexture(stageSpec.id);
    const coverMat = new THREE.MeshStandardMaterial({
      map: coverTex,
      metalness: stageSpec.id === 'foundry' ? 0.42 : 0.74,
      roughness: stageSpec.id === 'foundry' ? 0.76 : 0.36,
    });
    const trimMat = new THREE.MeshBasicMaterial({ color: stageSpec.accentLight, toneMapped: false });

    for (const ob of stageSpec.obstacles) {
      if (ob.kind === 'pillar') {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(ob.r, ob.r * 1.06, ob.h, 12), coverMat);
        mesh.position.set(ob.x, ob.h * 0.5, ob.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);

        // Glowing top collar ring
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(ob.r * 1.03, ob.r * 1.03, 0.38, 12), trimMat);
        collar.position.set(ob.x, ob.h - 1.2, ob.z);
        this.group.add(collar);

        this.colliders.push({
          type: 'cylinder',
          x: ob.x,
          z: ob.z,
          r: ob.r,
          h: ob.h,
        });
      } else {
        const g = new THREE.Group();
        g.position.set(ob.x, 0, ob.z);
        g.rotation.y = ob.ry || 0;
        this.group.add(g);

        const mesh = new THREE.Mesh(new THREE.BoxGeometry(ob.w, ob.h, ob.d), coverMat);
        mesh.position.y = ob.h * 0.5;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);

        // Industrial pipe detailing on foundry cover walls
        if (ob.kind === 'pipe_wall') {
          const pipeM = new THREE.MeshStandardMaterial({ color: 0x6b3522, metalness: 0.65, roughness: 0.65 });
          const pTop = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, ob.w * 1.06, 10), pipeM);
          pTop.rotation.z = Math.PI / 2;
          pTop.position.set(0, ob.h + 0.6, 0);
          pTop.castShadow = true;
          g.add(pTop);
        } else {
          const cap = new THREE.Mesh(new THREE.BoxGeometry(ob.w + 0.16, 0.28, ob.d + 0.16), trimMat);
          cap.position.y = ob.h - 0.6;
          g.add(cap);
        }

        const c = Math.cos(-(ob.ry || 0));
        const s = Math.sin(-(ob.ry || 0));
        this.colliders.push({
          type: 'obb',
          x: ob.x,
          z: ob.z,
          hw: ob.w * 0.5,
          hd: ob.d * 0.5,
          h: ob.h,
          cos: c,
          sin: s,
          ry: ob.ry || 0,
        });
      }
    }
  }

  update(dt) {
    for (const a of this.ambientAnimated) {
      a.mesh.rotation.z += a.speed * dt;
    }
  }

  /**
   * Resolves horizontal circle vs arena boundary & obstacles cleanly (smooth wall sliding).
   */
  resolveMechCollision(pos, radius = 2.4) {
    // 1. Arena perimeter clamp
    const maxR = this.arenaRadius - radius - 0.6;
    const distSq = pos.x * pos.x + pos.z * pos.z;
    if (distSq > maxR * maxR) {
      const dist = Math.sqrt(distSq);
      pos.x = (pos.x / dist) * maxR;
      pos.z = (pos.z / dist) * maxR;
    }

    // 2. Obstacles push-out
    for (const col of this.colliders) {
      if (col.type === 'cylinder') {
        const dx = pos.x - col.x;
        const dz = pos.z - col.z;
        const minD = col.r + radius;
        const dSq = dx * dx + dz * dz;
        if (dSq < minD * minD) {
          const d = Math.sqrt(dSq) || 0.001;
          const push = minD - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        }
      } else {
        // Transform into OBB local frame
        const dx = pos.x - col.x;
        const dz = pos.z - col.z;
        const lx = dx * col.cos - dz * col.sin;
        const lz = dx * col.sin + dz * col.cos;

        const cx = Math.max(-col.hw, Math.min(col.hw, lx));
        const cz = Math.max(-col.hd, Math.min(col.hd, lz));
        const ox = lx - cx;
        const oz = lz - cz;
        const dSq = ox * ox + oz * oz;

        if (dSq < radius * radius) {
          let pushLx = 0;
          let pushLz = 0;
          if (dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const pen = radius - d;
            pushLx = (ox / d) * pen;
            pushLz = (oz / d) * pen;
          } else {
            // Inside box: push along shallowest axis
            const px = col.hw - Math.abs(lx) + radius;
            const pz = col.hd - Math.abs(lz) + radius;
            if (px < pz) pushLx = lx >= 0 ? px : -px;
            else pushLz = lz >= 0 ? pz : -pz;
          }
          // Transform push back to world space
          const invC = col.cos;
          const invS = -col.sin;
          pos.x += pushLx * invC - pushLz * invS;
          pos.z += pushLx * invS + pushLz * invC;
        }
      }
    }
  }

  /**
   * Tests whether a 3D point (e.g., projectile) hits any arena obstacle or floor.
   */
  testPointHit(p, pad = 0.25) {
    if (p.y <= 0.15) return true;
    const maxR = this.arenaRadius + 1.5;
    if (p.x * p.x + p.z * p.z > maxR * maxR) return true;

    for (const col of this.colliders) {
      if (p.y > col.h + pad) continue;
      if (col.type === 'cylinder') {
        const dx = p.x - col.x;
        const dz = p.z - col.z;
        if (dx * dx + dz * dz <= (col.r + pad) * (col.r + pad)) return true;
      } else {
        const dx = p.x - col.x;
        const dz = p.z - col.z;
        const lx = dx * col.cos - dz * col.sin;
        const lz = dx * col.sin + dz * col.cos;
        if (Math.abs(lx) <= col.hw + pad && Math.abs(lz) <= col.hd + pad) return true;
      }
    }
    return false;
  }

  /**
   * Line-of-sight check between two horizontal positions (used by AI & smart steering).
   */
  hasLineOfSight(a, b, height = 3.2) {
    const steps = 10;
    const pt = { x: 0, y: height, z: 0 };
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      pt.x = a.x + (b.x - a.x) * t;
      pt.z = a.z + (b.z - a.z) * t;
      if (this.testPointHit(pt, 0.3)) return false;
    }
    return true;
  }
}
