(function (global) {
  'use strict';
  const CB = (global.CB = global.CB || {});

  // Sharp angular extruded polygon helper (tiny crisp bevel for real mecha edges!)
  function poly(points, depth, bevel = 0.03) {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      shape.lineTo(points[i][0], points[i][1]);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.02, depth - bevel * 2),
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel * 0.7,
      bevelSegments: 1,
    });
    geo.center();
    return geo;
  }

  // Sharp tapered box prism (creates heroic trapezoidal armor instead of flat cubes)
  function plate(wTop, wBot, h, d, bevel = 0.035) {
    const ht = h * 0.5;
    return poly([
      [-wBot * 0.5, -ht],
      [wBot * 0.5, -ht],
      [wTop * 0.5, ht],
      [-wTop * 0.5, ht],
    ], d, bevel);
  }

  // Swept blade / wing airfoil polygon
  function wingBlade(len, rootChord, tipChord, sweepZ, thickness = 0.09) {
    const geo = poly([
      [0, -rootChord * 0.5],
      [len, -tipChord * 0.5 - sweepZ],
      [len, tipChord * 0.5 - sweepZ],
      [0, rootChord * 0.5],
    ], thickness, 0.02);
    // Align so length goes along +X, chord along Z, thickness along Y? Wait: Extrude is in XY with depth Z.
    // Let's rotate so wing extends along +X, chord is along Y, thin in Z: already oriented nicely!
    geo.translate(len * 0.5, 0, 0);
    return geo;
  }

  function createThrusterCone(colorHex, len = 2.6, rad = 0.24) {
    const group = new THREE.Group();
    // Sleek narrow jet exhaust cone pointing -Z
    const geo = new THREE.ConeGeometry(rad, len, 10, 1, true);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -len * 0.5);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outer = new THREE.Mesh(geo, mat);
    group.add(outer);

    const innerGeo = new THREE.ConeGeometry(rad * 0.48, len * 0.74, 8, 1, true);
    innerGeo.rotateX(-Math.PI / 2);
    innerGeo.translate(0, 0, -len * 0.36);
    const innerMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const inner = new THREE.Mesh(innerGeo, innerMat);
    group.add(inner);

    // Subtle soft glow halo sprite at nozzle base (tighter so it never looks like cartoon eyes!)
    const flare = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: CB.textures.getGlowTexture(),
        color: colorHex,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    flare.scale.set(rad * 3.6, rad * 3.6, 1);
    flare.position.z = -0.06;
    group.add(flare);

    group._outerMat = mat;
    group._flareMat = flare.material;
    return group;
  }

  function tagShadow(obj) {
    obj.traverse((c) => {
      if (c.isMesh && !c.material.transparent) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });
  }

  CB.buildMech = function (spec, isEnemy = false) {
    const maps = CB.textures.getArmorMaps();
    const c = spec.colors;

    const primaryCol = new THREE.Color(c.primary);
    const secCol = new THREE.Color(c.secondary);
    const accentCol = new THREE.Color(c.accent);
    if (isEnemy) {
      primaryCol.lerp(new THREE.Color('#1e1824'), 0.16);
      secCol.lerp(new THREE.Color('#2c161e'), 0.12);
    }

    const armorMat = new THREE.MeshStandardMaterial({
      color: primaryCol,
      metalness: Math.min(0.84, c.metalness + 0.08),
      roughness: Math.max(0.18, c.roughness - 0.04),
      bumpMap: maps.bumpMap,
      bumpScale: 0.04,
      roughnessMap: maps.roughnessMap,
    });
    const secMat = new THREE.MeshStandardMaterial({
      color: secCol,
      metalness: Math.min(0.88, c.metalness + 0.14),
      roughness: Math.max(0.2, c.roughness + 0.02),
      bumpMap: maps.bumpMap,
      bumpScale: 0.035,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentCol,
      metalness: 0.52,
      roughness: 0.24,
      emissive: accentCol,
      emissiveIntensity: 0.16,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: c.frame,
      metalness: 0.88,
      roughness: 0.3,
    });
    const gunMat = new THREE.MeshStandardMaterial({
      color: '#2c323b',
      metalness: 0.9,
      roughness: 0.28,
    });
    const visorMat = new THREE.MeshBasicMaterial({ color: c.visor });
    const glowMat = new THREE.MeshBasicMaterial({
      color: c.thruster,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
    });

    const isHeavy = spec.legType === 'heavy';
    const isRev = spec.legType === 'reverse';
    const isHover = spec.legType === 'hover';

    const root = new THREE.Group();
    const bodyTilt = new THREE.Group();
    root.add(bodyTilt);

    // Tall heroic Armored Core leg stance
    const hipY = isHeavy ? 3.05 : isRev ? 3.35 : isHover ? 2.95 : 3.25;
    const pelvis = new THREE.Group();
    pelvis.position.y = hipY;
    bodyTilt.add(pelvis);

    // Compact angular pelvis core + armored front codpiece & side tassets
    const pelvisCore = new THREE.Mesh(plate(isHeavy ? 1.55 : 1.18, isHeavy ? 1.2 : 0.85, 0.58, 1.05, 0.03), frameMat);
    pelvis.add(pelvisCore);
    const frontCrotch = new THREE.Mesh(plate(0.46, 0.22, 0.92, 0.52, 0.03), armorMat);
    frontCrotch.position.set(0, -0.18, 0.42);
    frontCrotch.rotation.x = -0.18;
    pelvis.add(frontCrotch);
    const rearSkirt = new THREE.Mesh(plate(1.38, 1.08, 0.56, 0.28, 0.03), secMat);
    rearSkirt.position.set(0, -0.05, -0.58);
    rearSkirt.rotation.x = 0.28;
    pelvis.add(rearSkirt);
    for (const s of [-1, 1]) {
      const sideSkirt = new THREE.Mesh(plate(0.16, 0.22, 0.72, 1.15, 0.025), armorMat);
      sideSkirt.position.set(s * (isHeavy ? 0.96 : 0.72), -0.16, -0.02);
      sideSkirt.rotation.z = s * 0.22;
      pelvis.add(sideSkirt);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 0.75), accentMat);
      trim.position.set(s * (isHeavy ? 1.06 : 0.8), -0.14, 0.0);
      trim.rotation.z = s * 0.22;
      pelvis.add(trim);
    }

    // ---- ARTICULATED HEROIC LEGS ----
    const legL = new THREE.Group();
    const legR = new THREE.Group();
    const legX = isHeavy ? 1.02 : isRev ? 0.84 : 0.74;
    legL.position.set(legX, -0.12, 0);
    legR.position.set(-legX, -0.12, 0);
    pelvis.add(legL, legR);

    let hoverRing = null;
    if (isHover) {
      // Sculpted aerial floating skirt legs (like Armored Core / Zone of the Enders)
      for (const [leg, side] of [[legL, 1], [legR, -1]]) {
        const upperFin = new THREE.Mesh(
          poly([[-0.42, 0.2], [0.42, 0.15], [0.68, -1.35], [0.05, -2.0], [-0.36, -1.1]], 0.78, 0.03),
          armorMat
        );
        upperFin.position.set(side * 0.12, -0.82, -0.06);
        upperFin.rotation.z = side * -0.16;
        upperFin.rotation.x = 0.22;
        leg.add(upperFin);

        const outerBlade = new THREE.Mesh(
          poly([[0, 0.5], [0.22, 0.3], [0.32, -1.65], [-0.08, -1.95], [-0.14, -0.3]], 0.92, 0.02),
          secMat
        );
        outerBlade.position.set(side * 0.54, -0.92, -0.18);
        outerBlade.rotation.z = side * -0.24;
        outerBlade.rotation.x = 0.28;
        leg.add(outerBlade);

        const edgeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.55, 0.28), glowMat);
        edgeGlow.position.set(side * 0.68, -0.95, -0.62);
        edgeGlow.rotation.z = side * -0.24;
        edgeGlow.rotation.x = 0.28;
        leg.add(edgeGlow);

        const talon = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.35, 6), frameMat);
        talon.rotation.x = Math.PI;
        talon.position.set(side * 0.14, -2.28, -0.18);
        leg.add(talon);

        const gravDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.52, 0.14, 14), glowMat);
        gravDisc.position.set(side * 0.14, -2.35, -0.05);
        leg.add(gravDisc);
      }

      hoverRing = new THREE.Mesh(
        new THREE.RingGeometry(1.3, 1.95, 32),
        new THREE.MeshBasicMaterial({
          color: c.thruster,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      hoverRing.rotation.x = -Math.PI / 2;
      hoverRing.position.y = -spec.hoverHeight + 0.08;
      root.add(hoverRing);
    } else {
      for (const [leg, side] of [[legL, 1], [legR, -1]]) {
        // Hip ball drum
        const hip = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 10), frameMat);
        hip.rotation.z = Math.PI / 2;
        leg.add(hip);

        // Long sleek thigh with outer armor shield
        const thighH = isRev ? 1.55 : isHeavy ? 1.5 : 1.55;
        const thigh = new THREE.Mesh(
          plate(isHeavy ? 0.78 : isRev ? 0.48 : 0.62, isHeavy ? 0.68 : isRev ? 0.34 : 0.48, thighH, isHeavy ? 0.88 : 0.66, 0.03),
          armorMat
        );
        thigh.position.set(0, -0.74, isRev ? 0.32 : 0.1);
        thigh.rotation.x = isRev ? -0.52 : -0.14;
        leg.add(thigh);

        // Dark mechanical inner knee drum
        const kneePosY = isRev ? -1.32 : -1.48;
        const kneePosZ = isRev ? 0.64 : 0.28;
        const kneeJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, isHeavy ? 0.74 : 0.5, 8), frameMat);
        kneeJoint.rotation.z = Math.PI / 2;
        kneeJoint.position.set(0, kneePosY, kneePosZ);
        leg.add(kneeJoint);

        // Sharp protruding AC knee guard blade
        const kneeGuard = new THREE.Mesh(
          poly([[-0.22, -0.25], [0.22, -0.25], [0.16, 0.42], [0, 0.62], [-0.16, 0.42]], 0.24, 0.025),
          accentMat
        );
        kneeGuard.position.set(0, kneePosY + 0.08, kneePosZ + (isRev ? 0.24 : 0.34));
        kneeGuard.rotation.x = -0.15;
        leg.add(kneeGuard);

        // Reverse-joint extra bent digitigrade ankle strut OR athletic tapered shin greave
        const shinH = isRev ? 1.72 : 1.58;
        const shin = new THREE.Mesh(
          plate(isHeavy ? 0.92 : isRev ? 0.38 : 0.64, isHeavy ? 1.08 : isRev ? 0.26 : 0.46, shinH, isHeavy ? 1.06 : 0.72, 0.035),
          secMat
        );
        shin.position.set(0, isRev ? -2.02 : -2.18, isRev ? -0.12 : -0.04);
        shin.rotation.x = isRev ? 0.48 : 0.12;
        leg.add(shin);

        // Front armor shin blade plate
        const shinBlade = new THREE.Mesh(
          plate(isHeavy ? 0.64 : 0.38, isHeavy ? 0.76 : 0.28, shinH * 0.82, 0.22, 0.025),
          armorMat
        );
        shinBlade.position.set(0, isRev ? -2.02 : -2.16, isRev ? 0.16 : 0.32);
        shinBlade.rotation.x = isRev ? 0.48 : 0.12;
        leg.add(shinBlade);

        // Rear calf vertical vernier nozzle slit (sleek, NOT round blue block!)
        const calfPod = new THREE.Mesh(plate(0.42, 0.28, 0.85, 0.38, 0.02), frameMat);
        calfPod.position.set(0, isRev ? -1.8 : -1.92, isRev ? -0.52 : -0.42);
        calfPod.rotation.x = isRev ? 0.42 : 0.12;
        leg.add(calfPod);

        const calfGlow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.06), glowMat);
        calfGlow.position.set(0, isRev ? -1.92 : -2.04, isRev ? -0.72 : -0.62);
        calfGlow.rotation.x = isRev ? 0.42 : 0.12;
        leg.add(calfGlow);

        // Grounded wide AC foot with split armored front toe & heel spur!
        const footY = -hipY + 0.18;
        const toeW = isHeavy ? 0.96 : isRev ? 0.56 : 0.66;
        const toe = new THREE.Mesh(plate(toeW * 0.75, toeW, 0.26, isHeavy ? 1.48 : 1.18, 0.025), armorMat);
        toe.position.set(0, footY, 0.36);
        leg.add(toe);
        const toeCap = new THREE.Mesh(new THREE.BoxGeometry(toeW * 0.55, 0.16, 0.34), frameMat);
        toeCap.position.set(0, footY + 0.04, 0.9);
        leg.add(toeCap);
        const heel = new THREE.Mesh(plate(toeW * 0.6, toeW * 0.72, 0.24, 0.72, 0.02), frameMat);
        heel.position.set(0, footY, -0.58);
        heel.rotation.x = 0.06;
        leg.add(heel);
      }
    }

    // ---- TORSO PIVOT (Athletic narrow waist -> broad fierce AC carapace!) ----
    const torsoPivot = new THREE.Group();
    torsoPivot.position.y = 0.34;
    pelvis.add(torsoPivot);

    // Narrow armored waist core + dual hydraulic piston rods
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.85, 8), frameMat);
    waist.position.y = 0.35;
    torsoPivot.add(waist);
    for (const s of [-1, 1]) {
      const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.82, 6), secMat);
      piston.position.set(s * 0.44, 0.34, 0.08);
      piston.rotation.z = s * -0.18;
      torsoPivot.add(piston);
    }

    // Forward-swept predatory chest carapace (V-tapered polygon, NOT a box!)
    const chestW = isHeavy ? 2.55 : spec.id === 'strider' ? 1.72 : 2.05;
    const chestH = isHeavy ? 1.52 : 1.32;
    const chestD = isHeavy ? 1.75 : 1.48;
    const chest = new THREE.Mesh(
      plate(chestW, chestW * 0.62, chestH, chestD, 0.045),
      armorMat
    );
    chest.position.set(0, 1.24, 0.08);
    torsoPivot.add(chest);

    // Upper chest sloped mantle plates flanking cockpit
    for (const s of [-1, 1]) {
      const vent = new THREE.Mesh(
        plate(chestW * 0.34, chestW * 0.24, 0.68, 0.72, 0.03),
        secMat
      );
      vent.position.set(s * chestW * 0.3, 1.48, chestD * 0.24 + 0.14);
      vent.rotation.x = 0.26;
      vent.rotation.y = s * -0.22;
      torsoPivot.add(vent);

      const intakeSlit = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.1), accentMat);
      intakeSlit.position.set(s * chestW * 0.3, 1.46, chestD * 0.56 + 0.02);
      intakeSlit.rotation.y = s * -0.22;
      torsoPivot.add(intakeSlit);
    }

    // Sharp projecting cockpit prow block in center
    const prow = new THREE.Mesh(
      plate(chestW * 0.42, chestW * 0.26, 0.96, 0.92, 0.04),
      secMat
    );
    prow.position.set(0, 1.22, chestD * 0.46 + 0.1);
    prow.rotation.x = 0.22;
    torsoPivot.add(prow);

    // Thin razor-sharp glowing core sensor slit
    const coreGlow = new THREE.Mesh(new THREE.BoxGeometry(chestW * 0.24, 0.09, 0.1), visorMat);
    coreGlow.position.set(0, 1.32, chestD * 0.92);
    torsoPivot.add(coreGlow);

    // Armored high collar cowl surrounding neck (gives iconic sunken AC head look!)
    const collar = new THREE.Mesh(
      plate(chestW * 0.58, chestW * 0.72, 0.38, 1.05, 0.03),
      secMat
    );
    collar.position.set(0, 1.98, -0.08);
    torsoPivot.add(collar);

    // ---- MENACING SMALL-SCALE HEAD (makes mech look 12 meters tall!) ----
    const head = new THREE.Group();
    head.position.set(0, 2.26, 0.2);
    torsoPivot.add(head);

    const helmW = spec.id === 'bastion' ? 0.62 : 0.48;
    const helmL = spec.id === 'strider' ? 0.98 : 0.8;
    const skull = new THREE.Mesh(
      plate(helmW * 0.84, helmW, 0.44, helmL, 0.03),
      armorMat
    );
    head.add(skull);

    // Slanted armored brow cowl over thin razor optic visor
    const brow = new THREE.Mesh(plate(helmW * 1.04, helmW * 0.72, 0.14, 0.44, 0.02), secMat);
    brow.position.set(0, 0.16, helmL * 0.38);
    brow.rotation.x = 0.28;
    head.add(brow);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(helmW * 0.82, 0.08, 0.22), visorMat);
    visor.position.set(0, 0.04, helmL * 0.42);
    head.add(visor);

    if (spec.id === 'vanguard') {
      // Swept-back crest blade + twin side radio aerials
      const crest = new THREE.Mesh(poly([[-0.18, -0.1], [0.42, 0.28], [0.05, 0.36], [-0.26, 0.05]], 0.06, 0.015), accentMat);
      crest.rotation.y = Math.PI / 2;
      crest.position.set(0, 0.34, 0.06);
      head.add(crest);
      for (const s of [-1, 1]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.68, 0.08), armorMat);
        fin.position.set(s * 0.28, 0.38, -0.18);
        fin.rotation.x = -0.52;
        fin.rotation.z = s * -0.2;
        head.add(fin);
      }
    } else if (spec.id === 'strider') {
      // Raptor swept twin sensor fins
      for (const s of [-1, 1]) {
        const ear = new THREE.Mesh(poly([[0, -0.1], [0.95, 0.22], [0.75, 0.34], [0, 0.08]], 0.05, 0.01), accentMat);
        ear.rotation.y = Math.PI / 2 + s * 0.22;
        ear.position.set(s * 0.28, 0.14, -0.35);
        head.add(ear);
      }
    } else if (spec.id === 'bastion') {
      // Heavy sloped sensor dome + recessed glowing mono-eye slit + short comms antenna
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.28, 8), secMat);
      dome.position.set(0, 0.3, -0.04);
      head.add(dome);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), visorMat);
      eye.position.set(0, 0.04, helmL * 0.48);
      head.add(eye);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.95, 5), gunMat);
      ant.position.set(-0.34, 0.56, -0.2);
      head.add(ant);
    } else if (spec.id === 'valkyrie') {
      // Angelic swept knight horns
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(poly([[0, 0], [1.15, 0.48], [0.92, 0.62], [-0.08, 0.12]], 0.05, 0.01), accentMat);
        horn.rotation.y = Math.PI / 2 + s * -0.45;
        horn.rotation.z = s * -0.28;
        horn.position.set(s * 0.2, 0.22, -0.12);
        head.add(horn);
      }
    }

    // ---- BACKPACK, NOZZLES & ICONIC WING / WEAPON SILHOUETTES ----
    const backpack = new THREE.Group();
    backpack.position.set(0, 1.38, -chestD * 0.52 - 0.16);
    torsoPivot.add(backpack);

    const packCore = new THREE.Mesh(plate(1.42, 1.12, 1.15, 0.78, 0.04), secMat);
    backpack.add(packCore);

    // Armored top cowling shroud over nozzles so rear view looks sleek & engineered
    const cowl = new THREE.Mesh(plate(1.62, 1.34, 0.36, 0.88, 0.03), armorMat);
    cowl.position.set(0, 0.52, -0.12);
    cowl.rotation.x = 0.2;
    backpack.add(cowl);

    const mainThrusters = [];
    const nozzleOffsets = isHeavy ? [-0.52, 0, 0.52] : [-0.42, 0.42];
    for (const ox of nozzleOffsets) {
      // Rectangular/octagonal jet exhaust housing (Armored Core aesthetic!)
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.46, 6), gunMat);
      noz.rotation.x = Math.PI / 2;
      noz.position.set(ox, -0.04, -0.42);
      backpack.add(noz);

      const plume = createThrusterCone(c.thruster, spec.id === 'strider' ? 3.2 : 2.5, spec.id === 'bastion' ? 0.22 : 0.21);
      plume.position.set(ox, -0.04, -0.64);
      backpack.add(plume);
      mainThrusters.push(plume);
    }

    // Iconic rear-facing wing binders / dorsal cannons!
    const wingRefs = [];
    if (spec.id === 'vanguard') {
      // Swept dual jet stabilizer wings with red trim
      for (const s of [-1, 1]) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.76, 0.45, -0.18);
        const w1 = new THREE.Mesh(wingBlade(2.2, 0.78, 0.2, 0.65, 0.1), armorMat);
        w1.rotation.y = s * 0.48;
        w1.rotation.z = s === 1 ? 0.42 : Math.PI - 0.42;
        wing.add(w1);
        const trim = new THREE.Mesh(wingBlade(2.0, 0.18, 0.08, 0.55, 0.12), accentMat);
        trim.position.y = 0.2;
        trim.rotation.y = s * 0.48;
        trim.rotation.z = s === 1 ? 0.42 : Math.PI - 0.42;
        wing.add(trim);
        backpack.add(wing);
        wingRefs.push(wing);
      }
    } else if (spec.id === 'strider') {
      // Dramatic X-wing vector aero binders with lime plasma veins
      for (const s of [-1, 1]) {
        const binder = new THREE.Group();
        binder.position.set(s * 0.65, 0.45, -0.18);
        const mainW = new THREE.Mesh(wingBlade(3.15, 0.92, 0.14, 1.05, 0.08), armorMat);
        mainW.rotation.y = s * 0.52;
        mainW.rotation.z = s === 1 ? 0.56 : Math.PI - 0.56;
        binder.add(mainW);
        const vein = new THREE.Mesh(wingBlade(2.7, 0.14, 0.05, 0.88, 0.11), glowMat);
        vein.position.y = 0.08;
        vein.rotation.y = s * 0.52;
        vein.rotation.z = s === 1 ? 0.56 : Math.PI - 0.56;
        binder.add(vein);
        const subW = new THREE.Mesh(wingBlade(1.9, 0.55, 0.12, 0.5, 0.07), secMat);
        subW.position.y = -0.35;
        subW.rotation.y = s * 0.46;
        subW.rotation.z = s === 1 ? -0.32 : Math.PI + 0.32;
        binder.add(subW);
        backpack.add(binder);
        wingRefs.push(binder);
      }
    } else if (spec.id === 'bastion') {
      // Twin massive dorsal siege artillery pods & hydraulic autocannon barrels
      for (const s of [-1, 1]) {
        const pod = new THREE.Mesh(plate(0.76, 0.92, 0.92, 1.55, 0.04), armorMat);
        pod.position.set(s * 1.15, 0.92, 0.12);
        backpack.add(pod);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.16, 0.65), accentMat);
        stripe.position.set(s * 1.15, 1.24, 0.12);
        backpack.add(stripe);
        for (const bx of [-0.14, 0.14]) {
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 2.25, 8), gunMat);
          b.rotation.x = Math.PI / 2;
          b.position.set(s * 1.15 + bx, 1.0, 1.15);
          backpack.add(b);
        }
      }
    } else if (spec.id === 'valkyrie') {
      // 4 majestic fanned angelic beam-binder wings!
      for (const s of [-1, 1]) {
        const wing = new THREE.Group();
        wing.position.set(s * 0.68, 0.42, -0.14);
        const topW = new THREE.Mesh(wingBlade(3.25, 0.84, 0.14, 0.72, 0.07), armorMat);
        topW.rotation.y = s * 0.44;
        topW.rotation.z = s === 1 ? 0.5 : Math.PI - 0.5;
        wing.add(topW);
        const topGlow = new THREE.Mesh(wingBlade(3.05, 0.16, 0.06, 0.66, 0.09), glowMat);
        topGlow.position.y = -0.12;
        topGlow.rotation.y = s * 0.44;
        topGlow.rotation.z = s === 1 ? 0.5 : Math.PI - 0.5;
        wing.add(topGlow);

        const lowW = new THREE.Mesh(wingBlade(2.45, 0.62, 0.12, 0.48, 0.06), secMat);
        lowW.position.y = -0.25;
        lowW.rotation.y = s * 0.38;
        lowW.rotation.z = s === 1 ? 0.08 : Math.PI - 0.08;
        wing.add(lowW);
        const lowGlow = new THREE.Mesh(wingBlade(2.25, 0.14, 0.04, 0.42, 0.08), accentMat);
        lowGlow.position.y = -0.35;
        lowGlow.rotation.y = s * 0.38;
        lowGlow.rotation.z = s === 1 ? 0.08 : Math.PI - 0.08;
        wing.add(lowGlow);
        backpack.add(wing);
        wingRefs.push(wing);
      }
    }

    // Side Quick-Boost thrusters on shoulders/backpack flanks
    const sideBoostL = createThrusterCone(c.thruster, 2.25, 0.22);
    sideBoostL.position.set(chestW * 0.5 + 0.5, 1.38, -0.25);
    sideBoostL.rotation.y = -Math.PI / 2;
    sideBoostL.visible = false;
    torsoPivot.add(sideBoostL);

    const sideBoostR = createThrusterCone(c.thruster, 2.25, 0.22);
    sideBoostR.position.set(-chestW * 0.5 - 0.5, 1.38, -0.25);
    sideBoostR.rotation.y = Math.PI / 2;
    sideBoostR.visible = false;
    torsoPivot.add(sideBoostR);

    // ---- ARMS & DETAILED WEAPONS (Right = Ranged at -X, Left = Melee at +X) ----
    const armOffsetX = chestW * 0.5 + 0.46;

    // Right arm (Ranged)
    const rightArm = new THREE.Group();
    rightArm.position.set(-armOffsetX, 1.56, 0);
    torsoPivot.add(rightArm);

    const rPauldron = new THREE.Mesh(
      plate(isHeavy ? 1.15 : 0.88, isHeavy ? 1.25 : 0.65, 0.84, 1.28, 0.035),
      armorMat
    );
    rPauldron.position.set(-0.22, 0.28, -0.02);
    rPauldron.rotation.z = -0.26;
    rightArm.add(rPauldron);

    const rSub = new THREE.Mesh(plate(0.45, 0.58, 0.24, 1.02, 0.02), accentMat);
    rSub.position.set(-0.48, 0.54, -0.02);
    rSub.rotation.z = -0.35;
    rightArm.add(rSub);

    const rUpper = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.72, 0.42), frameMat);
    rUpper.position.set(-0.14, -0.24, 0.02);
    rightArm.add(rUpper);

    const rForearm = new THREE.Mesh(plate(0.46, 0.52, 0.48, 1.28, 0.03), secMat);
    rForearm.position.set(-0.16, -0.62, 0.56);
    rightArm.add(rForearm);

    const rangedWeapon = new THREE.Group();
    rangedWeapon.position.set(-0.22, -0.62, 1.28);
    rightArm.add(rangedWeapon);

    let muzzleLocalZ = 1.9;
    if (spec.ranged.type === 'burst') {
      const rec = new THREE.Mesh(plate(0.28, 0.34, 0.42, 1.95, 0.025), gunMat);
      rec.position.set(0, 0.04, 0.42);
      const shroud = new THREE.Mesh(plate(0.26, 0.22, 0.28, 1.48, 0.02), secMat);
      shroud.position.set(0, 0.14, 1.15);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.85, 8), gunMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.06, 1.95);
      const scope = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.62), armorMat);
      scope.position.set(0, 0.32, 0.58);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.06), visorMat);
      lens.position.set(0, 0.32, 0.9);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.56, 0.26), accentMat);
      mag.position.set(0, -0.32, 0.32);
      rangedWeapon.add(rec, shroud, barrel, scope, lens, mag);
      muzzleLocalZ = 2.88;
    } else if (spec.ranged.type === 'rapid') {
      const body = new THREE.Mesh(plate(0.38, 0.42, 0.38, 1.45, 0.025), gunMat);
      body.position.set(0, 0.02, 0.3);
      for (const bx of [-0.1, 0.1]) {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.35, 8), gunMat);
        b.rotation.x = Math.PI / 2;
        b.position.set(bx, 0.06, 1.25);
        rangedWeapon.add(b);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.85), glowMat);
      rail.position.set(0, 0.24, 0.72);
      rangedWeapon.add(body, rail);
      muzzleLocalZ = 1.96;
    } else if (spec.ranged.type === 'rail') {
      const housing = new THREE.Mesh(plate(0.46, 0.54, 0.58, 2.3, 0.03), armorMat);
      housing.position.set(0, 0.06, 0.45);
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 3.25), gunMat);
      topRail.position.set(0, 0.26, 1.85);
      const botRail = topRail.clone();
      botRail.position.set(0, -0.08, 1.85);
      const coil = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.16, 2.9),
        new THREE.MeshBasicMaterial({ color: spec.ranged.color })
      );
      coil.position.set(0, 0.09, 1.75);
      rangedWeapon.add(housing, topRail, botRail, coil);
      muzzleLocalZ = 3.5;
    } else if (spec.ranged.type === 'missile') {
      const pod = new THREE.Mesh(plate(0.68, 0.78, 0.72, 1.55, 0.03), armorMat);
      pod.position.set(0, 0.06, 0.3);
      const cellMat = new THREE.MeshBasicMaterial({ color: spec.ranged.color });
      for (const [cx, cy] of [[-0.18, 0.2], [0.18, 0.2], [-0.18, -0.08], [0.18, -0.08]]) {
        const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 8), cellMat);
        cell.rotation.x = Math.PI / 2;
        cell.position.set(cx, cy, 1.08);
        pod.add(cell);
      }
      rangedWeapon.add(pod);
      muzzleLocalZ = 1.25;
    }
    const muzzlePoint = new THREE.Object3D();
    muzzlePoint.position.set(0, 0.06, muzzleLocalZ);
    rangedWeapon.add(muzzlePoint);

    // Left arm (Melee)
    const leftArm = new THREE.Group();
    leftArm.position.set(armOffsetX, 1.56, 0);
    torsoPivot.add(leftArm);

    const lPauldron = new THREE.Mesh(
      plate(isHeavy ? 1.15 : 0.88, isHeavy ? 1.25 : 0.65, 0.84, 1.28, 0.035),
      armorMat
    );
    lPauldron.position.set(0.22, 0.28, -0.02);
    lPauldron.rotation.z = 0.26;
    leftArm.add(lPauldron);

    const lSub = new THREE.Mesh(plate(0.45, 0.58, 0.24, 1.02, 0.02), accentMat);
    lSub.position.set(0.48, 0.54, -0.02);
    lSub.rotation.z = 0.35;
    leftArm.add(lSub);

    const lUpper = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.72, 0.42), frameMat);
    lUpper.position.set(0.14, -0.24, 0.02);
    leftArm.add(lUpper);

    const lForearm = new THREE.Mesh(plate(0.46, 0.52, 0.48, 1.28, 0.03), secMat);
    lForearm.position.set(0.16, -0.62, 0.56);
    leftArm.add(lForearm);

    const meleeWeapon = new THREE.Group();
    meleeWeapon.position.set(0.24, -0.62, 1.15);
    leftArm.add(meleeWeapon);

    const emitterMat = new THREE.MeshBasicMaterial({
      color: spec.melee.color,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
    });
    const bladeMesh = new THREE.Group();

    if (spec.melee.type === 'blade' || spec.melee.type === 'twin') {
      const hilt = new THREE.Mesh(plate(0.22, 0.28, 0.32, 0.95, 0.02), gunMat);
      meleeWeapon.add(hilt);
      const bladeLen = spec.melee.type === 'twin' ? 2.95 : 4.25;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, bladeLen), emitterMat);
      blade.position.z = 0.42 + bladeLen * 0.5;
      bladeMesh.add(blade);
      const core = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.12, bladeLen * 0.92),
        new THREE.MeshBasicMaterial({ color: '#ffffff' })
      );
      core.position.z = 0.38 + bladeLen * 0.46;
      bladeMesh.add(core);
      meleeWeapon.add(bladeMesh);
      bladeMesh.visible = false;
    } else if (spec.melee.type === 'pile') {
      const casing = new THREE.Mesh(plate(0.48, 0.58, 0.58, 1.95, 0.03), armorMat);
      casing.position.set(0, 0, 0.35);
      meleeWeapon.add(casing);
      const spike = new THREE.Mesh(
        new THREE.ConeGeometry(0.18, 3.6, 6),
        new THREE.MeshStandardMaterial({ color: '#ffb65c', metalness: 0.92, roughness: 0.18 })
      );
      spike.rotation.x = Math.PI / 2;
      spike.position.set(0, 0, 2.05);
      bladeMesh.add(spike);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 6, 16), emitterMat);
      ring.position.set(0, 0, 1.38);
      bladeMesh.add(ring);
      meleeWeapon.add(bladeMesh);
      bladeMesh.visible = true;
      bladeMesh.scale.set(1, 1, 0.42);
    } else if (spec.melee.type === 'lance') {
      const hilt = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.65, 8), secMat);
      hilt.rotation.x = Math.PI / 2;
      hilt.position.z = 0.4;
      meleeWeapon.add(hilt);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(0.24, 6.2, 8), emitterMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.z = 3.7;
      bladeMesh.add(beam);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.1, 5.8, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      inner.rotation.x = Math.PI / 2;
      inner.position.z = 3.5;
      bladeMesh.add(inner);
      meleeWeapon.add(bladeMesh);
      bladeMesh.visible = false;
    }

    // Charge telegraph orb
    const telegraphSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: CB.textures.getGlowTexture(),
        color: isEnemy ? '#ff3344' : spec.melee.color,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    telegraphSprite.scale.set(3.4, 3.4, 1);
    telegraphSprite.position.set(0, 1.25, 1.8);
    torsoPivot.add(telegraphSprite);

    tagShadow(root);

    // Subtle grounded tactical lock ring
    const baseRing = new THREE.Mesh(
      new THREE.RingGeometry(1.95, 2.2, 36),
      new THREE.MeshBasicMaterial({
        color: isEnemy ? '#ff4655' : '#32d8ff',
        transparent: true,
        opacity: isEnemy ? 0.34 : 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = -spec.hoverHeight + 0.06;
    root.add(baseRing);

    const rig = {
      spec,
      root,
      bodyTilt,
      pelvis,
      torsoPivot,
      head,
      legL,
      legR,
      rightArm,
      leftArm,
      rangedWeapon,
      meleeWeapon,
      bladeMesh,
      muzzlePoint,
      mainThrusters,
      sideBoostL,
      sideBoostR,
      wingRefs,
      hoverRing,
      telegraphSprite,
      baseRing,
      materialsToFlash: [armorMat, secMat, accentMat],
      debrisSources: [chest, prow, rPauldron, lPauldron, rangedWeapon, meleeWeapon, skull, packCore, legL, legR],
      flashTimer: 0,
      recoilKick: 0,
      animPhase: 0,

      setHitFlash(amount) {
        this.flashTimer = Math.max(this.flashTimer, amount);
      },

      updateAnimation(dt, t, state) {
        const speedNorm = Math.min(1.5, Math.hypot(state.localVx, state.localVz) / spec.moveSpeed);
        this.animPhase += dt * (2.6 + speedNorm * 4.6);

        // Aggressive skating lean
        const targetPitch = Math.max(-0.34, Math.min(0.4, state.localVz * 0.015));
        const targetRoll = Math.max(-0.42, Math.min(0.42, -state.localVx * 0.018));
        bodyTilt.rotation.x += (targetPitch - bodyTilt.rotation.x) * Math.min(1, dt * 11);
        bodyTilt.rotation.z += (targetRoll - bodyTilt.rotation.z) * Math.min(1, dt * 11);

        // Subtle bob
        const bobBase = isHover ? Math.sin(t * 3.4) * 0.24 : Math.sin(this.animPhase) * (0.04 + speedNorm * 0.07);
        pelvis.position.y = hipY + bobBase + (state.staggerTimer > 0 ? Math.sin(t * 48) * 0.08 : 0);

        if (hoverRing) {
          hoverRing.material.opacity = 0.28 + speedNorm * 0.25 + (state.qbTimer > 0 ? 0.35 : 0);
          hoverRing.scale.setScalar(0.95 + Math.sin(t * 9) * 0.06 + (state.qbTimer > 0 ? 0.28 : 0));
        }

        // Dynamic leg trail angle
        const legSweep = Math.max(-0.48, Math.min(0.48, -state.localVz * 0.014));
        const stride = isHover ? 0 : Math.sin(this.animPhase * 0.85) * speedNorm * 0.14;
        legL.rotation.x = legSweep + stride;
        legR.rotation.x = legSweep - stride;
        legL.rotation.z = Math.max(-0.18, Math.min(0.18, -state.localVx * 0.008));
        legR.rotation.z = legL.rotation.z;

        // Thruster plumes scale cleanly with boost state!
        const boostLen = state.qbTimer > 0 ? 2.55 : state.isTitle ? 0.28 : 0.65 + speedNorm * 0.82;
        const flicker = 0.86 + Math.random() * 0.28;
        for (const plume of mainThrusters) {
          plume.scale.set(
            state.qbTimer > 0 ? 1.35 : 0.82 + speedNorm * 0.18,
            state.qbTimer > 0 ? 1.35 : 0.82 + speedNorm * 0.18,
            boostLen * flicker
          );
          if (plume._outerMat) {
            plume._outerMat.opacity = state.isTitle ? 0.42 : Math.min(0.92, 0.32 + speedNorm * 0.34 + (state.qbTimer > 0 ? 0.42 : 0));
          }
          if (plume._flareMat) {
            plume._flareMat.opacity = state.isTitle ? 0.26 : Math.min(0.75, 0.25 + speedNorm * 0.22 + (state.qbTimer > 0 ? 0.38 : 0));
          }
        }

        // Side quick-boost thrusters fire opposite dodge direction
        const qbLeft = state.qbTimer > 0 && state.qbDirX > 0.35;
        const qbRight = state.qbTimer > 0 && state.qbDirX < -0.35;
        sideBoostR.visible = qbLeft;
        sideBoostL.visible = qbRight;
        if (qbLeft) sideBoostR.scale.set(1.25, 1.25, (1.45 + state.qbTimer * 5.5) * flicker);
        if (qbRight) sideBoostL.scale.set(1.25, 1.25, (1.45 + state.qbTimer * 5.5) * flicker);

        // Slight wing sweep flare on boost
        for (let i = 0; i < wingRefs.length; i++) {
          const w = wingRefs[i];
          const s = i === 0 ? -1 : 1;
          w.rotation.y = s * (speedNorm * 0.1 + (state.qbTimer > 0 ? 0.18 : 0));
        }

        // Ranged weapon recoil
        this.recoilKick = Math.max(0, this.recoilKick - dt * 6.5);
        rightArm.position.z = -this.recoilKick * 0.55;
        rightArm.rotation.x = -this.recoilKick * 0.24;

        // Melee weapon pose
        if (state.meleePhase === 'windup') {
          const p = state.meleeT;
          leftArm.rotation.x = -0.7 - p * 0.6;
          leftArm.rotation.y = 0.7 + p * 0.85;
          leftArm.rotation.z = 0.45;
          torsoPivot.rotation.y = -0.35 * p;
          if (spec.melee.type === 'pile') bladeMesh.scale.set(1, 1, 0.42);
          else bladeMesh.visible = true;
          telegraphSprite.material.opacity = 0.45 + p * 0.55;
          telegraphSprite.material.color.set(isEnemy ? '#ff2945' : spec.melee.color);
          telegraphSprite.scale.setScalar(2.4 + p * 2.2);
        } else if (state.meleePhase === 'active') {
          const p = state.meleeT;
          if (spec.melee.type === 'pile' || spec.melee.type === 'lance') {
            leftArm.rotation.x = -0.15;
            leftArm.rotation.y = -0.1;
            leftArm.position.z = 0.35 + Math.sin(p * Math.PI) * 1.15;
            torsoPivot.rotation.y = 0.15;
            bladeMesh.visible = true;
            if (spec.melee.type === 'pile') bladeMesh.scale.set(1.2, 1.2, 0.6 + Math.sin(p * Math.PI) * 1.5);
          } else {
            leftArm.rotation.x = -0.25;
            leftArm.rotation.y = 1.45 - p * 2.85;
            leftArm.rotation.z = 0.35 - p * 0.5;
            torsoPivot.rotation.y = -0.45 + p * 1.0;
            bladeMesh.visible = true;
          }
          telegraphSprite.material.opacity = 0.38 * (1 - p);
        } else if (state.meleePhase === 'recovery') {
          const p = 1 - state.meleeT;
          leftArm.rotation.x = -0.2 * p;
          leftArm.rotation.y = -0.9 * p;
          leftArm.position.z = 0;
          torsoPivot.rotation.y = 0.35 * p;
          if (spec.melee.type === 'pile') bladeMesh.scale.set(1, 1, 0.42);
          else bladeMesh.visible = false;
          telegraphSprite.material.opacity = 0;
        } else {
          leftArm.rotation.x += (0 - leftArm.rotation.x) * Math.min(1, dt * 10);
          leftArm.rotation.y += (0 - leftArm.rotation.y) * Math.min(1, dt * 10);
          leftArm.rotation.z += (0 - leftArm.rotation.z) * Math.min(1, dt * 10);
          leftArm.position.z *= Math.max(0, 1 - dt * 10);
          torsoPivot.rotation.y += (0 - torsoPivot.rotation.y) * Math.min(1, dt * 10);
          if (spec.melee.type === 'pile') bladeMesh.scale.set(1, 1, 0.42);
          else bladeMesh.visible = false;

          if (state.rangedCharge > 0) {
            telegraphSprite.material.color.set(isEnemy ? '#ffaa22' : spec.ranged.color);
            telegraphSprite.material.opacity = 0.28 + state.rangedCharge * 0.62;
            telegraphSprite.scale.setScalar(1.8 + state.rangedCharge * 2.0);
            telegraphSprite.position.set(-armOffsetX * 0.6, 1.05, 2.2);
          } else {
            telegraphSprite.material.opacity = 0;
            telegraphSprite.position.set(0, 1.25, 1.8);
          }
        }

        if (state.staggerTimer > 0) {
          bodyTilt.rotation.x -= 0.22;
        }

        if (this.flashTimer > 0) {
          this.flashTimer = Math.max(0, this.flashTimer - dt * 5.2);
          const f = this.flashTimer;
          armorMat.emissive.set('#ffffff');
          armorMat.emissiveIntensity = f * 0.85;
          secMat.emissive.set('#ff9b42');
          secMat.emissiveIntensity = f * 0.55;
        } else {
          armorMat.emissiveIntensity = 0;
          secMat.emissiveIntensity = 0;
        }
      },

      getMuzzleWorldPos(out) {
        this.root.updateMatrixWorld(true);
        return muzzlePoint.getWorldPosition(out);
      },

      getCenterWorldPos(out) {
        out.copy(this.root.position);
        out.y += spec.hitHeight * 0.6;
        return out;
      },

      dispose() {
        root.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
      },
    };

    return rig;
  };
})(window);
