(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  function createSkyDome(stage) {
    const isOrbital = stage.id === 'orbital';
    const sunDir = new THREE.Vector3(stage.sunDir[0], stage.sunDir[1], stage.sunDir[2]).normalize();

    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(stage.skyTop) },
        uMid: { value: new THREE.Color(stage.skyMid) },
        uHorizon: { value: new THREE.Color(stage.skyHorizon) },
        uSunColor: { value: new THREE.Color(stage.sunColor) },
        uSunDir: { value: sunDir },
        uOrbital: { value: isOrbital ? 1.0 : 0.0 },
        uTime: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uOrbital;
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          float up = max(d.y, 0.0);

          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, up));
          col = mix(col, uTop, smoothstep(0.24, 0.88, up));

          // Below horizon bounce
          if (d.y < 0.0) {
            col = mix(uHorizon, uTop * 0.35, smoothstep(0.0, 0.45, -d.y));
          }

          // Subtle atmospheric cloud striations for daylight/sunset
          if (uOrbital < 0.5 && d.y > 0.02) {
            float band = sin(d.x * 9.0 + uTime * 0.04) * cos(d.z * 7.0 - uTime * 0.03);
            float streak = smoothstep(0.35, 0.9, band) * exp(-d.y * 5.0);
            col += uHorizon * streak * 0.16;
          }

          // Sun disc + corona glow
          float sd = max(dot(d, uSunDir), 0.0);
          col += uSunColor * pow(sd, 10.0) * 0.42;
          col += uSunColor * pow(sd, 140.0) * 1.45;
          col += vec3(1.0) * smoothstep(0.9965, 0.999, sd) * 2.2;

          // Orbital pinpoint starfield & glowing blue planet limb
          if (uOrbital > 0.5) {
            vec3 sp = d * 240.0;
            vec3 cell = floor(sp);
            vec3 f = fract(sp) - 0.5;
            float rnd = hash(cell);
            float dist = length(f);
            float star = step(0.986, rnd) * (1.0 - smoothstep(0.05, 0.24, dist)) * smoothstep(0.02, 0.22, h);
            vec3 starCol = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.94, 0.85), fract(rnd * 17.3));
            col += starCol * star * (0.72 + 0.28 * sin(uTime * 1.8 + rnd * 90.0));

            vec3 planetCenter = normalize(vec3(-0.32, -0.56, -0.76));
            float pd = dot(d, planetCenter);
            float rim = smoothstep(0.72, 0.815, pd) * (1.0 - smoothstep(0.815, 0.885, pd));
            col += vec3(0.22, 0.72, 1.0) * rim * 1.55;
            if (pd > 0.825) {
              float sw = sin(d.x * 16.0 + d.y * 12.0) * cos(d.z * 14.0);
              col = mix(vec3(0.04, 0.22, 0.52), vec3(0.45, 0.74, 0.96), smoothstep(0.35, 0.95, sw) * 0.42);
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(340, 32, 20), mat);
    return { mesh, material: mat };
  }

  function buildCoverPillar(p, stage) {
    const g = new THREE.Group();
    const hazTex = CB.textures.getHazardTexture(stage.deckAccent);
    const hazMat = new THREE.MeshStandardMaterial({
      map: hazTex,
      roughness: 0.55,
      metalness: 0.35,
    });
    const bodyColor =
      stage.id === 'polar' ? '#a5bcd0' : stage.id === 'basalt' ? '#3a3231' : stage.id === 'orbital' ? '#253144' : '#57606b';
    const bodyMat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      roughness: 0.52,
      metalness: 0.45,
      bumpMap: CB.textures.getArmorMaps().bumpMap,
      bumpScale: 0.04,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: stage.id === 'polar' ? '#d8e8f5' : '#262b32',
      roughness: 0.4,
      metalness: 0.6,
    });
    const stripMat = new THREE.MeshBasicMaterial({
      color: stage.deckAccent,
    });

    // Concrete/steel reinforced base plinth
    const base = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.9, 0.9, p.d + 0.9), hazMat);
    base.position.y = 0.45;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    // Main monolith block
    const core = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h - 1.5, p.d), bodyMat);
    core.position.y = 0.9 + (p.h - 1.5) * 0.5;
    core.castShadow = true;
    core.receiveShadow = true;
    g.add(core);

    // Angled cap / tech roof
    const cap = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.84, 0.7, p.d * 0.84), capMat);
    cap.position.y = p.h - 0.25;
    cap.castShadow = true;
    g.add(cap);

    // Emissive beacon strip near top
    const strip = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.14, 0.2, p.d + 0.14), stripMat);
    strip.position.y = p.h - 1.15;
    g.add(strip);

    g.position.set(p.x, 0, p.z);
    return g;
  }

  function buildStageExtras(group, stage, animRefs) {
    const R = CB.ARENA_RADIUS;

    // Perimeter low retaining walls + beacon pylons (12 around edge)
    const wallMat = new THREE.MeshStandardMaterial({
      color: stage.id === 'polar' ? '#7b93a8' : stage.id === 'orbital' ? '#1c2636' : '#353a42',
      metalness: 0.65,
      roughness: 0.4,
    });
    const beaconMat = new THREE.MeshBasicMaterial({ color: stage.deckAccent });

    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const pylon = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(2.2, 5.2, 2.2), wallMat);
      post.position.y = 2.2;
      post.castShadow = true;
      pylon.add(post);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 1.8), wallMat);
      arm.position.set(0, 5.1, -0.7);
      arm.rotation.x = 0.25;
      pylon.add(arm);

      const light = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.42, 0.42), beaconMat);
      light.position.set(0, 4.9, -1.55);
      pylon.add(light);

      // Angled outer fence bar segment between pylons
      const rail = new THREE.Mesh(new THREE.BoxGeometry(26, 1.1, 0.9), wallMat);
      rail.position.set(14.5, 0.9, 0.2);
      rail.rotation.y = Math.PI / 12;
      pylon.add(rail);

      pylon.position.set(Math.cos(ang) * (R + 2.6), 0, Math.sin(ang) * (R + 2.6));
      pylon.rotation.y = -ang + Math.PI / 2;
      group.add(pylon);
    }

    // Distant environmental landmarks for rich parallax and scale
    if (stage.id === 'aerodock') {
      // Lower cloud deck plane
      const cloudMat = new THREE.MeshBasicMaterial({
        color: '#f2c9a6',
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const cloudSea = new THREE.Mesh(new THREE.CircleGeometry(310, 32), cloudMat);
      cloudSea.rotation.x = -Math.PI / 2;
      cloudSea.position.y = -28;
      group.add(cloudSea);

      // Detailed steel gantry truss towers framed outside rim
      const steel = new THREE.MeshStandardMaterial({ color: '#313a47', metalness: 0.72, roughness: 0.42 });
      const towerAngles = [-0.55, -1.55, -2.55, 0.85, 2.25];
      for (const ang of towerAngles) {
        const g = new THREE.Group();
        const leg1 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 72, 3.2), steel);
        leg1.position.set(-8, 12, 0);
        const leg2 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 72, 3.2), steel);
        leg2.position.set(8, 12, 0);
        g.add(leg1, leg2);
        // Horizontal & cross truss braces
        for (let y = -4; y <= 38; y += 10) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(18, 1.5, 1.8), steel);
          bar.position.set(0, y, 0);
          g.add(bar);
          const brace = new THREE.Mesh(new THREE.BoxGeometry(19, 1.0, 1.0), steel);
          brace.position.set(0, y + 5, 0);
          brace.rotation.z = (y / 10) % 2 === 0 ? 0.52 : -0.52;
          g.add(brace);
        }
        const jib = new THREE.Mesh(new THREE.BoxGeometry(48, 3.2, 4.2), steel);
        jib.position.set(14, 46, 0);
        const warn = new THREE.Mesh(new THREE.SphereGeometry(1.4, 8, 8), beaconMat);
        warn.position.set(36, 48.5, 0);
        g.add(jib, warn);
        g.position.set(Math.cos(ang) * 98, -12, Math.sin(ang) * 98);
        g.rotation.y = -ang + Math.PI / 2;
        group.add(g);
      }

      // Rotating radar dish tower
      const radar = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(3, 5, 22, 8), steel);
      base.position.y = -2;
      radar.add(base);
      const dish = new THREE.Mesh(new THREE.BoxGeometry(22, 3.2, 2.2), new THREE.MeshStandardMaterial({ color: '#dce4ed', metalness: 0.4, roughness: 0.5 }));
      dish.position.y = 11;
      radar.add(dish);
      radar.position.set(-82, 4, -76);
      group.add(radar);
      animRefs.push((t) => { dish.rotation.y = t * 0.55; });
    } else if (stage.id === 'basalt') {
      // Glowing magma floor far below platform
      const lavaMat = new THREE.MeshBasicMaterial({ color: '#ff4212' });
      const lava = new THREE.Mesh(new THREE.CircleGeometry(300, 32), lavaMat);
      lava.rotation.x = -Math.PI / 2;
      lava.position.y = -32;
      group.add(lava);

      const glowRing = new THREE.Mesh(
        new THREE.RingGeometry(R + 3, R + 22, 40),
        new THREE.MeshBasicMaterial({ color: '#ff6e26', transparent: true, opacity: 0.25, side: THREE.DoubleSide })
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = -12;
      group.add(glowRing);

      // Multi-layered jagged basalt canyon walls circling the caldera
      const rockMat = new THREE.MeshStandardMaterial({ color: '#291f21', roughness: 0.88, metalness: 0.14 });
      const rockDark = new THREE.MeshStandardMaterial({ color: '#1b1416', roughness: 0.92, metalness: 0.1 });
      for (let i = 0; i < 20; i++) {
        const ang = (i / 20) * Math.PI * 2 + 0.08;
        const dist = 94 + (i % 3) * 22;
        const cluster = new THREE.Group();
        for (let k = 0; k < 3; k++) {
          const h = 30 + (((i * 37) + k * 23) % 52);
          const rad = 12 + k * 4 + (i % 3) * 4;
          const spire = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 0), k % 2 === 0 ? rockMat : rockDark);
          spire.scale.set(0.85 + (k % 2) * 0.25, h / rad * 0.62, 0.72);
          spire.position.set((k - 1) * 9, h * 0.2 - 14, (k % 2) * 6);
          spire.rotation.set(k * 0.2, i * 0.9 + k, (k - 1) * 0.16);
          cluster.add(spire);
        }
        cluster.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
        cluster.rotation.y = -ang;
        group.add(cluster);
      }
    } else if (stage.id === 'polar') {
      // Frozen ice expanse below & surrounding glacier peaks
      const iceFloor = new THREE.Mesh(
        new THREE.CircleGeometry(320, 32),
        new THREE.MeshStandardMaterial({ color: '#cbe2f2', roughness: 0.32, metalness: 0.18 })
      );
      iceFloor.rotation.x = -Math.PI / 2;
      iceFloor.position.y = -6.5;
      group.add(iceFloor);

      // Sculpted layered glacier ridges & snow-swept crags
      const peakMat = new THREE.MeshStandardMaterial({ color: '#dcecf8', roughness: 0.58, metalness: 0.08 });
      const rockIce = new THREE.MeshStandardMaterial({ color: '#6b8aa6', roughness: 0.7, metalness: 0.15 });
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        const dist = 108 + (i % 3) * 24;
        const ridge = new THREE.Group();
        for (let k = 0; k < 3; k++) {
          const r = 18 + (k === 1 ? 8 : 0) + (i % 3) * 5;
          const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), k === 0 ? rockIce : peakMat);
          m.scale.set(1.25, 1.05 + (k % 2) * 0.55 + (i % 3) * 0.25, 0.75);
          m.position.set((k - 1) * 14, -4 + (k === 1 ? 9 : 0), k * 4);
          m.rotation.set(0.25 * k, i * 0.65, (k - 1) * 0.22);
          ridge.add(m);
        }
        ridge.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
        ridge.rotation.y = -ang + Math.PI / 2;
        group.add(ridge);
      }

      // Communication array towers
      const mastMat = new THREE.MeshStandardMaterial({ color: '#2b4761', metalness: 0.55, roughness: 0.4 });
      for (let i = 0; i < 3; i++) {
        const ang = i * 2.09 + 0.5;
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.8, 56, 6), mastMat);
        mast.position.set(Math.cos(ang) * 86, 18, Math.sin(ang) * 86);
        group.add(mast);
      }
    } else if (stage.id === 'orbital') {
      // Giant floating orbital ring arcs encircling the arena
      const ringMat = new THREE.MeshStandardMaterial({
        color: '#203047',
        metalness: 0.85,
        roughness: 0.25,
      });
      const glowMat = new THREE.MeshBasicMaterial({ color: '#00e5ff' });

      const outerRing = new THREE.Mesh(new THREE.TorusGeometry(98, 2.2, 8, 64), ringMat);
      outerRing.rotation.x = Math.PI / 2;
      outerRing.position.y = -3;
      group.add(outerRing);

      const arch1 = new THREE.Mesh(new THREE.TorusGeometry(132, 3.6, 8, 64, Math.PI * 1.15), ringMat);
      arch1.position.y = 6;
      arch1.rotation.z = -0.075 * Math.PI;
      arch1.rotation.y = 0.5;
      group.add(arch1);

      const archGlow = new THREE.Mesh(new THREE.TorusGeometry(128, 0.55, 6, 64, Math.PI * 1.1), glowMat);
      archGlow.position.y = 6;
      archGlow.rotation.z = -0.05 * Math.PI;
      archGlow.rotation.y = 0.5;
      group.add(archGlow);

      const spinner = new THREE.Mesh(new THREE.TorusGeometry(R + 14, 0.4, 6, 48), glowMat);
      spinner.rotation.x = Math.PI / 2;
      spinner.position.y = 18;
      group.add(spinner);
      animRefs.push((t) => {
        spinner.position.y = 16 + Math.sin(t * 0.7) * 2.5;
        arch1.rotation.y = 0.5 + t * 0.015;
        archGlow.rotation.y = 0.5 + t * 0.015;
      });
    }
  }

  function buildAmbientParticles(stage) {
    const count = stage.ambientType === 'snow' ? 220 : stage.ambientType === 'embers' ? 140 : 120;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 140;
      positions[i * 3 + 1] = Math.random() * 46;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 140;
      speeds[i] = 0.6 + Math.random() * 1.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const color =
      stage.ambientType === 'embers'
        ? '#ff7a2e'
        : stage.ambientType === 'snow'
          ? '#f0f8ff'
          : stage.ambientType === 'stars'
            ? '#74f1ff'
            : '#ffe6c7';
    const mat = new THREE.PointsMaterial({
      color,
      size: stage.ambientType === 'snow' ? 0.55 : stage.ambientType === 'embers' ? 0.48 : 0.42,
      map: CB.textures.getGlowTexture(),
      transparent: true,
      opacity: stage.ambientType === 'clouds' ? 0.35 : 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);

    const update = (dt, t) => {
      const attr = geo.attributes.position;
      for (let i = 0; i < count; i++) {
        let x = attr.getX(i);
        let y = attr.getY(i);
        let z = attr.getZ(i);
        if (stage.ambientType === 'embers') {
          y += speeds[i] * dt * 4.5;
          x += Math.sin(t + i) * dt * 1.6;
          if (y > 46) y = 0;
        } else if (stage.ambientType === 'snow') {
          y -= speeds[i] * dt * 3.8;
          x += Math.sin(t * 0.8 + i) * dt * 2.2;
          if (y < 0) y = 46;
        } else {
          x += speeds[i] * dt * 1.8;
          if (x > 70) x = -70;
          y += Math.sin(t * 0.5 + i) * dt * 0.35;
        }
        attr.setXYZ(i, x, y, z);
      }
      attr.needsUpdate = true;
    };

    return { mesh: pts, update };
  }

  CB.buildStage = function (scene, renderer, stageId) {
    const stage = CB.getStage(stageId);
    const group = new THREE.Group();
    const animRefs = [];

    // Sky & fog
    const sky = createSkyDome(stage);
    group.add(sky.mesh);
    scene.fog = new THREE.FogExp2(stage.fogColor, stage.fogDensity);

    // Stage reflection env
    const envRT = CB.textures.createStageEnv(renderer, stage);
    scene.environment = envRT.texture;

    // Lights
    const hemi = new THREE.HemisphereLight(stage.hemiSky, stage.hemiGround, stage.hemiIntensity);
    group.add(hemi);

    const key = new THREE.DirectionalLight(stage.keyColor, stage.keyIntensity);
    key.position.set(stage.sunDir[0] * 95, Math.max(45, stage.sunDir[1] * 95), stage.sunDir[2] * 95);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 15;
    key.shadow.camera.far = 230;
    const sc = 62;
    key.shadow.camera.left = -sc;
    key.shadow.camera.right = sc;
    key.shadow.camera.top = sc;
    key.shadow.camera.bottom = -sc;
    key.shadow.bias = -0.0008;
    group.add(key);

    // Crisp rim light opposite key for heroic AC silhouettes
    const rim = new THREE.DirectionalLight(stage.rimColor, stage.rimIntensity);
    rim.position.set(-stage.sunDir[0] * 70, 32, -stage.sunDir[2] * 70);
    group.add(rim);

    // Arena deck platform
    const deckTex = CB.textures.getDeckTextures(stage);
    const deckGeo = new THREE.CylinderGeometry(CB.ARENA_RADIUS + 2.5, CB.ARENA_RADIUS - 1.5, 4.4, 48);
    const deckMat = new THREE.MeshStandardMaterial({
      map: deckTex.map,
      roughnessMap: deckTex.roughnessMap,
      bumpMap: deckTex.bumpMap,
      bumpScale: 0.08,
      metalness: stage.id === 'orbital' ? 0.62 : stage.id === 'polar' ? 0.25 : 0.35,
      roughness: stage.id === 'polar' ? 0.42 : 0.72,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      color: '#20262e',
      metalness: 0.7,
      roughness: 0.45,
    });
    const deck = new THREE.Mesh(deckGeo, [sideMat, deckMat, sideMat]);
    deck.position.y = -2.2;
    deck.receiveShadow = true;
    group.add(deck);

    // Glowing arena boundary energy ring (pulses subtly near edge)
    const boundaryMat = new THREE.MeshBasicMaterial({
      color: stage.deckAccent,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const boundary = new THREE.Mesh(
      new THREE.CylinderGeometry(CB.ARENA_RADIUS, CB.ARENA_RADIUS, 1.35, 64, 1, true),
      boundaryMat
    );
    boundary.position.y = 0.68;
    group.add(boundary);

    // Cover pillars
    for (const p of stage.pillars) {
      group.add(buildCoverPillar(p, stage));
    }

    // Distant landmarks & rim pylons
    buildStageExtras(group, stage, animRefs);

    // Ambient particles
    const ambient = buildAmbientParticles(stage);
    group.add(ambient.mesh);

    scene.add(group);

    return {
      stage,
      group,
      envRT,
      boundaryMat,
      pillars: stage.pillars,
      update(dt, t, nearBoundaryIntensity) {
        sky.material.uniforms.uTime.value = t;
        ambient.update(dt, t);
        boundaryMat.opacity = 0.16 + nearBoundaryIntensity * 0.48 + Math.sin(t * 2.5) * 0.04;
        for (const fn of animRefs) fn(t);
      },
      dispose() {
        scene.remove(group);
        if (envRT) envRT.dispose();
        group.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
      },
    };
  };
})(window);
