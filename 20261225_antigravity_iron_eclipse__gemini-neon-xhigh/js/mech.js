// IRON ECLIPSE — Sculpted Beveled-Armor Hierarchical 3D Mecha Builder, Animator & Debris Physics
import * as THREE from 'three';
import { getArmorMaps } from './textures.js';

// ---------------------------------------------------------------------------
// Custom Sculpted Hard-Surface Mecha Geometries (Chamfered Armor, Wedges, Bells)
// ---------------------------------------------------------------------------

function createChamferHexGeo(w = 1, h = 1, d = 1, chamfer = 0.22) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const c = Math.min(hw, hh) * chamfer;
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hh);
  s.lineTo(hw - c, -hh);
  s.lineTo(hw, -hh + c);
  s.lineTo(hw, hh - c);
  s.lineTo(hw - c, hh);
  s.lineTo(-hw + c, hh);
  s.lineTo(-hw, hh - c);
  s.lineTo(-hw, -hh + c);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.08, d - 0.14),
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createCoreProwGeo() {
  // Iconic Armored Core faceted wedge sternum hull
  const s = new THREE.Shape();
  s.moveTo(-0.48, -0.50);
  s.lineTo(0.48, -0.50);
  s.lineTo(0.62, -0.05);
  s.lineTo(0.52, 0.48);
  s.lineTo(0.18, 0.58);
  s.lineTo(-0.18, 0.58);
  s.lineTo(-0.52, 0.48);
  s.lineTo(-0.62, -0.05);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.84,
    bevelEnabled: true,
    bevelThickness: 0.10,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createWingBladeGeo() {
  // Swept angular interceptor / shoulder wing plate
  const s = new THREE.Shape();
  s.moveTo(0, -0.25);
  s.lineTo(1.0, -0.08);
  s.lineTo(0.86, 0.25);
  s.lineTo(0.14, 0.30);
  s.lineTo(0, 0.14);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.10,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.05);
  return geo;
}

function createTaperedGreaveGeo() {
  // Tapered armored shin/thigh hexagonal cylinder
  const geo = new THREE.CylinderGeometry(0.44, 0.56, 1.0, 6);
  geo.rotateY(Math.PI / 6);
  return geo;
}

function createPauldronGeo() {
  // Sloped angular military shoulder armor profile
  const s = new THREE.Shape();
  s.moveTo(-0.46, -0.45);
  s.lineTo(0.46, -0.45);
  s.lineTo(0.54, 0.12);
  s.lineTo(0.28, 0.50);
  s.lineTo(-0.34, 0.50);
  s.lineTo(-0.52, 0.14);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.78,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createEnergyBladeGeo() {
  // Tapered diamond-section laser sword blade
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(0.18, -0.08);
  s.lineTo(0.14, -0.82);
  s.lineTo(0, -1.0);
  s.lineTo(-0.14, -0.82);
  s.lineTo(-0.18, -0.08);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.025);
  return geo;
}

// Shared sculpted geometries reused across all mechs
const SHARED = {
  armor: createChamferHexGeo(1, 1, 1, 0.24),
  coreProw: createCoreProwGeo(),
  pauldron: createPauldronGeo(),
  wing: createWingBladeGeo(),
  greave: createTaperedGreaveGeo(),
  blade: createEnergyBladeGeo(),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  cyl6: new THREE.CylinderGeometry(0.42, 0.58, 1, 8),
  joint: new THREE.SphereGeometry(0.5, 10, 8),
  cone: new THREE.ConeGeometry(0.5, 1, 8),
  octa: new THREE.OctahedronGeometry(0.5, 0),
  slashArc: new THREE.RingGeometry(1.1, 4.6, 28, 1, -Math.PI * 0.65, Math.PI * 1.18),
};

function makePart(geo, mat, sx, sy, sz, px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0, castShadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(px, py, pz);
  m.rotation.set(rx, ry, rz);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  return m;
}

export class MechRig {
  constructor(spec, isPlayer = true) {
    this.spec = spec;
    this.isPlayer = isPlayer;
    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.root.add(this.bodyPivot);

    const maps = getArmorMaps();
    const pal = spec.palette;

    this.mats = {
      primary: new THREE.MeshStandardMaterial({
        color: pal.primary,
        metalness: pal.metalness,
        roughness: pal.roughness,
        bumpMap: maps.bumpMap,
        bumpScale: 0.05,
        roughnessMap: maps.roughnessMap,
      }),
      secondary: new THREE.MeshStandardMaterial({
        color: pal.secondary,
        metalness: Math.min(0.92, pal.metalness + 0.08),
        roughness: pal.roughness + 0.05,
        bumpMap: maps.bumpMap,
        bumpScale: 0.06,
        roughnessMap: maps.roughnessMap,
      }),
      frame: new THREE.MeshStandardMaterial({
        color: pal.frame,
        metalness: 0.88,
        roughness: 0.38,
      }),
      accent: new THREE.MeshStandardMaterial({
        color: pal.accent,
        metalness: 0.58,
        roughness: 0.25,
        emissive: pal.accent,
        emissiveIntensity: 0.35,
      }),
      emissive: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: pal.emissive,
        emissiveIntensity: 2.25,
        roughness: 0.15,
        metalness: 0.1,
        toneMapped: false,
      }),
      flame: new THREE.MeshBasicMaterial({
        color: pal.emissive,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      flameCore: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.94,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      blade: new THREE.MeshBasicMaterial({
        color: spec.melee.color,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
      muzzle: new THREE.MeshBasicMaterial({
        color: spec.ranged.color,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    };

    this.detachables = [];
    this.thrusterFlames = [];
    this.vernierFlaps = [];
    this.bladeMeshes = [];
    this.pileSpike = null;
    this.slashArcMesh = null;
    this.muzzleFlashMesh = null;
    this.muzzleAnchor = new THREE.Object3D();
    this.meleeTipAnchor = new THREE.Object3D();
    this.coreCenter = new THREE.Object3D();

    this._buildHierarchy();

    this.boostLight = new THREE.PointLight(pal.emissive, 1.8, 15, 1.8);
    this.boostLight.position.set(0, 3.6, -1.7);
    this.bodyPivot.add(this.boostLight);

    this.bodyPivot.scale.setScalar(spec.scale);

    this.animTime = Math.random() * 10;
    this.curPitch = 0;
    this.curRoll = 0;
    this.hitFlashTimer = 0;
    this.recoilAmount = 0;
    this.muzzleTimer = 0;
    this.shattered = false;
    this.debris = [];
  }

  _buildHierarchy() {
    const legType = this.spec.legType;
    const isHeavy = legType === 'heavy';
    const isLight = legType === 'light';
    const isRev = legType === 'reverse_joint';

    const hipY = isRev ? 2.62 : isHeavy ? 2.18 : 2.34;
    const torsoW = isHeavy ? 1.82 : isLight ? 1.16 : 1.44;
    const torsoH = isHeavy ? 1.46 : isLight ? 1.24 : 1.32;
    const torsoD = isHeavy ? 1.44 : isLight ? 1.0 : 1.16;

    // 1. PELVIS (Sculpted beveled groin armor + dual hip ball actuators + angled skirt plates)
    this.pelvis = new THREE.Group();
    this.pelvis.position.set(0, hipY, 0);
    this.bodyPivot.add(this.pelvis);

    this.pelvis.add(makePart(SHARED.cyl, this.mats.frame, 0.42, torsoW * 0.92, 0.42, 0, -0.04, 0, 0, 0, Math.PI / 2));
    this.pelvis.add(makePart(SHARED.armor, this.mats.primary, 0.58, 0.64, 0.82, 0, -0.06, 0.28, 0.18));
    this.pelvis.add(makePart(SHARED.armor, this.mats.secondary, torsoW * 0.62, 0.48, 0.56, 0, -0.02, -0.36, -0.22));
    for (const s of [-1, 1]) {
      this.pelvis.add(makePart(SHARED.joint, this.mats.frame, 0.46, 0.46, 0.46, s * torsoW * 0.42, -0.08, 0));
      this.pelvis.add(makePart(SHARED.pauldron, this.mats.secondary, 0.30, 0.64, 0.78, s * (torsoW * 0.48), -0.06, 0.04, 0, 0, -s * 0.22));
      this.pelvis.add(makePart(SHARED.box, this.mats.accent, 0.08, 0.20, 0.54, s * (torsoW * 0.58), -0.08, 0.08, 0, 0, -s * 0.22));
    }

    // 2. LEGS (Sculpted tapered greaves, knee guards, hydraulic rods, or Reverse-Joint legs!)
    this.legs = [];
    for (const side of [-1, 1]) {
      const hipX = side * (isHeavy ? 0.78 : isLight ? 0.52 : 0.62);
      const legGroup = new THREE.Group();
      legGroup.position.set(hipX, -0.1, 0);
      this.pelvis.add(legGroup);

      if (isRev) {
        // REVERSE-JOINT (Digitigrade Mantis Mech Legs!)
        const thigh = new THREE.Group();
        thigh.rotation.x = -0.48;
        legGroup.add(thigh);
        thigh.add(makePart(SHARED.greave, this.mats.primary, 0.54, 1.18, 0.66, 0, -0.52, 0.06));
        thigh.add(makePart(SHARED.armor, this.mats.secondary, 0.56, 0.54, 0.70, side * 0.05, -0.26, 0.14, 0.18));
        thigh.add(makePart(SHARED.cyl, this.mats.frame, 0.40, 0.52, 0.40, 0, -1.08, 0.06, 0, 0, Math.PI / 2));

        // Backward-kicking reverse knee strut
        const lower = new THREE.Group();
        lower.position.set(0, -1.08, 0.06);
        lower.rotation.x = 0.96;
        thigh.add(lower);
        lower.add(makePart(SHARED.cyl, this.mats.frame, 0.24, 1.06, 0.28, 0, -0.48, -0.04));
        lower.add(makePart(SHARED.armor, this.mats.primary, 0.38, 0.88, 0.44, 0, -0.46, -0.14, -0.14));
        // Swept reverse-knee stabilizer blade!
        lower.add(makePart(SHARED.wing, this.mats.accent, 0.58, 0.65, 0.6, side * 0.04, -0.12, -0.26, 0, Math.PI / 2, -0.35));

        const ankle = new THREE.Group();
        ankle.position.set(0, -1.04, -0.04);
        ankle.rotation.x = -0.48;
        lower.add(ankle);
        ankle.add(makePart(SHARED.joint, this.mats.frame, 0.34, 0.34, 0.34, 0, 0, 0));
        ankle.add(makePart(SHARED.greave, this.mats.secondary, 0.32, 0.72, 0.38, 0, -0.36, 0.04));
        // Razor split talons + rear heel spur
        ankle.add(makePart(SHARED.armor, this.mats.primary, 0.18, 0.20, 0.76, -0.15, -0.72, 0.36, 0.12));
        ankle.add(makePart(SHARED.armor, this.mats.primary, 0.18, 0.20, 0.76, 0.15, -0.72, 0.36, 0.12));
        ankle.add(makePart(SHARED.armor, this.mats.frame, 0.22, 0.20, 0.58, 0, -0.72, -0.28, -0.12));
        this._addThruster(ankle, 0, -0.24, -0.28, 0.24, 0.72, Math.PI * 0.44);

        this.legs.push({ root: legGroup, thigh, shin: lower, foot: ankle, side });
      } else {
        const wS = isHeavy ? 1.36 : isLight ? 0.82 : 1.0;
        const thigh = new THREE.Group();
        legGroup.add(thigh);
        thigh.add(makePart(SHARED.greave, this.mats.primary, 0.56 * wS, 1.08, 0.64 * wS, 0, -0.50, 0.04));
        thigh.add(makePart(SHARED.armor, this.mats.secondary, 0.58 * wS, 0.52, 0.48 * wS, side * 0.08, -0.28, 0.12, 0.1));
        thigh.add(makePart(SHARED.cyl, this.mats.frame, 0.18, 0.96, 0.18, -side * 0.16, -0.52, -0.20));

        const shin = new THREE.Group();
        shin.position.set(0, -1.04, 0.02);
        thigh.add(shin);
        // Sculpted knee joint & angled armored knee shield
        shin.add(makePart(SHARED.cyl, this.mats.frame, 0.42 * wS, 0.48 * wS, 0.42 * wS, 0, 0.02, 0, 0, 0, Math.PI / 2));
        shin.add(makePart(SHARED.pauldron, this.mats.secondary, 0.48 * wS, 0.58, 0.44 * wS, 0, 0.14, 0.30 * wS, 0.24));
        shin.add(makePart(SHARED.box, this.mats.accent, 0.14 * wS, 0.32, 0.14, 0, 0.20, 0.46 * wS, 0.24));

        // Tapered armored shin greave
        shin.add(makePart(SHARED.greave, this.mats.primary, 0.64 * wS, 1.14, 0.76 * wS, 0, -0.54, -0.02));
        if (isHeavy) {
          shin.add(makePart(SHARED.pauldron, this.mats.secondary, 0.92, 0.94, 0.98, side * 0.12, -0.66, 0.08));
        } else if (isLight) {
          // Swept interceptor ankle fins
          shin.add(makePart(SHARED.wing, this.mats.secondary, 0.75, 0.7, 0.6, side * 0.24, -0.34, -0.20, 0, Math.PI * 0.52, -0.35));
        }
        // Bell calf vernier nozzle
        shin.add(makePart(SHARED.cyl6, this.mats.frame, 0.34 * wS, 0.36, 0.34 * wS, 0, -0.44, -0.44 * wS, Math.PI * 0.38));
        this._addThruster(shin, 0, -0.54, -0.54 * wS, 0.24 * wS, 0.78, Math.PI * 0.42);

        const foot = new THREE.Group();
        foot.position.set(0, -1.10, 0.04);
        shin.add(foot);
        foot.add(makePart(SHARED.armor, this.mats.frame, 0.54 * wS, 0.24, 1.02 * wS, 0, -0.05, 0.14));
        foot.add(makePart(SHARED.pauldron, this.mats.secondary, 0.62 * wS, 0.28, 0.62 * wS, 0, -0.03, 0.44 * wS, 0.14));
        foot.add(makePart(SHARED.armor, this.mats.secondary, 0.44 * wS, 0.24, 0.46 * wS, 0, -0.04, -0.34 * wS));

        this.legs.push({ root: legGroup, thigh, shin, foot, side });
      }
      this.detachables.push(legGroup);
    }

    // 3. TORSO / CORE (Faceted armored prow hull + collarbone cowls + waist pistons)
    this.torso = new THREE.Group();
    this.torso.position.set(0, 0.34, 0);
    this.pelvis.add(this.torso);

    // Articulated waist spine + twin side hydraulic pistons
    this.torso.add(makePart(SHARED.cyl, this.mats.frame, 0.56, 0.56, 0.56, 0, 0.22, 0));
    for (const s of [-1, 1]) {
      this.torso.add(makePart(SHARED.cyl, this.mats.secondary, 0.18, 0.56, 0.18, s * 0.36, 0.26, 0.16, 0.12, 0, -s * 0.18));
    }

    // Sculpted faceted chest core prow!
    this.torso.add(makePart(SHARED.coreProw, this.mats.primary, torsoW * 0.92, torsoH * 0.92, torsoD * 0.92, 0, 0.94, 0.04, 0.10));
    this.torso.add(makePart(SHARED.armor, this.mats.secondary, torsoW * 0.48, torsoH * 0.64, torsoD * 0.54, 0, 0.96, torsoD * 0.36, 0.24));
    // Recessed cockpit optic core vent (crisp thin slit)
    this.torso.add(makePart(SHARED.box, this.mats.frame, torsoW * 0.34, 0.20, 0.14, 0, 1.02, torsoD * 0.62, 0.22));
    this.torso.add(makePart(SHARED.box, this.mats.emissive, torsoW * 0.24, 0.09, 0.10, 0, 1.02, torsoD * 0.67, 0.22, 0, 0, false));

    // Angled armored collarbone guards & intake vents
    for (const s of [-1, 1]) {
      this.torso.add(makePart(SHARED.pauldron, this.mats.secondary, torsoW * 0.38, 0.40, torsoD * 0.80, s * torsoW * 0.38, 1.40, 0.04, 0.10, 0, -s * 0.26));
      this.torso.add(makePart(SHARED.box, this.mats.accent, torsoW * 0.20, 0.08, 0.34, s * torsoW * 0.36, 0.88, torsoD * 0.52, 0.18));
    }
    if (isHeavy) {
      // Fortress reactive frontal collar bumper
      this.torso.add(makePart(SHARED.armor, this.mats.secondary, torsoW * 1.02, 0.44, 0.56, 0, 1.48, 0.44, 0.22));
    }

    this.coreCenter.position.set(0, 0.95, 0);
    this.torso.add(this.coreCenter);
    this.detachables.push(this.torso);

    // 4. HEAD (Sculpted Faceted Helmet Silhouettes per Archetype)
    this.head = new THREE.Group();
    this.head.position.set(0, torsoH + 0.34, 0.14);
    this.torso.add(this.head);

    this.head.add(makePart(SHARED.cyl, this.mats.frame, 0.32, 0.26, 0.32, 0, 0.02, 0));
    if (this.spec.id === 'falcon') {
      // Razor aerodynamic fighter-jet visor head + swept twin V-blades
      this.head.add(makePart(SHARED.coreProw, this.mats.primary, 0.54, 0.42, 0.86, 0, 0.20, 0.04, 0.12));
      this.head.add(makePart(SHARED.armor, this.mats.secondary, 0.58, 0.16, 0.72, 0, 0.38, -0.04, -0.16));
      this.head.add(makePart(SHARED.box, this.mats.frame, 0.46, 0.14, 0.18, 0, 0.18, 0.38));
      this.head.add(makePart(SHARED.box, this.mats.emissive, 0.38, 0.07, 0.10, 0, 0.18, 0.46, 0, 0, 0, false));
      for (const s of [-1, 1]) {
        this.head.add(makePart(SHARED.wing, this.mats.accent, 0.68, 0.42, 0.45, s * 0.22, 0.36, -0.10, 0, s * -1.15, s * 0.68));
      }
    } else if (this.spec.id === 'vanguard') {
      // Iconic Armored Core faceted dome + glowing narrow visor + sensor crest
      this.head.add(makePart(SHARED.armor, this.mats.primary, 0.64, 0.48, 0.76, 0, 0.22, 0));
      this.head.add(makePart(SHARED.pauldron, this.mats.secondary, 0.74, 0.24, 0.56, 0, 0.30, -0.05));
      this.head.add(makePart(SHARED.box, this.mats.frame, 0.52, 0.14, 0.16, 0, 0.20, 0.34));
      this.head.add(makePart(SHARED.box, this.mats.emissive, 0.40, 0.07, 0.08, 0, 0.20, 0.41, 0, 0, 0, false));
      this.head.add(makePart(SHARED.armor, this.mats.accent, 0.14, 0.34, 0.80, 0, 0.50, -0.04, -0.12));
      this.head.add(makePart(SHARED.cyl, this.mats.frame, 0.045, 0.88, 0.045, -0.34, 0.60, -0.14, -0.25));
    } else if (this.spec.id === 'bastion') {
      // Recessed bunker-turret heavy head with triple crimson lenses
      this.head.position.y -= 0.14;
      this.head.add(makePart(SHARED.armor, this.mats.secondary, 0.94, 0.44, 0.88, 0, 0.20, 0.04));
      this.head.add(makePart(SHARED.pauldron, this.mats.primary, 0.78, 0.24, 0.94, 0, 0.40, 0.0, 0.08));
      this.head.add(makePart(SHARED.box, this.mats.frame, 0.78, 0.16, 0.18, 0, 0.20, 0.44));
      for (const ox of [-0.24, 0, 0.24]) {
        this.head.add(makePart(SHARED.box, this.mats.emissive, 0.12, 0.07, 0.08, ox, 0.20, 0.52, 0, 0, 0, false));
      }
    } else {
      // Wraith: Swept predatory insectoid sensor helm + tri-optic emitters
      this.head.add(makePart(SHARED.coreProw, this.mats.primary, 0.50, 0.36, 0.98, 0, 0.20, 0.08, 0.18));
      this.head.add(makePart(SHARED.armor, this.mats.secondary, 0.32, 0.28, 1.08, 0, 0.40, -0.16, -0.28));
      this.head.add(makePart(SHARED.box, this.mats.emissive, 0.32, 0.06, 0.22, 0, 0.18, 0.52, 0.2, 0, 0, false));
      for (const s of [-1, 1]) {
        this.head.add(makePart(SHARED.box, this.mats.emissive, 0.08, 0.06, 0.32, s * 0.25, 0.22, 0.28, 0, s * 0.28, 0, false));
      }
    }
    this.detachables.push(this.head);

    // 5. BACKPACK & ARTICULATED BOOSTERS / VERNIER FLAPS
    this.backpack = new THREE.Group();
    this.backpack.position.set(0, 1.06, -torsoD * 0.56);
    this.torso.add(this.backpack);

    this.backpack.add(makePart(SHARED.armor, this.mats.secondary, torsoW * 0.76, 0.94, 0.70, 0, 0.0, -0.18));
    this.backpack.add(makePart(SHARED.box, this.mats.emissive, torsoW * 0.26, 0.34, 0.12, 0, 0.06, -0.54, 0, 0, 0, false));

    const nozzleCount = isHeavy ? 4 : 2;
    for (let i = 0; i < nozzleCount; i++) {
      const s = i % 2 === 0 ? -1 : 1;
      const nx = s * (isHeavy ? (i < 2 ? 0.56 : 0.34) : 0.44);
      const ny = isHeavy ? (i < 2 ? 0.22 : -0.26) : -0.05;
      const nz = -0.48;
      const nSize = isHeavy ? 0.42 : isLight ? 0.36 : 0.38;
      this.backpack.add(makePart(SHARED.cyl6, this.mats.frame, nSize, 0.46, nSize, nx, ny, nz, Math.PI * 0.56));
      this._addThruster(this.backpack, nx, ny - 0.08, nz - 0.18, nSize * 0.85, isLight ? 1.85 : 1.48, Math.PI * 0.58);
    }

    for (const s of [-1, 1]) {
      const flapPivot = new THREE.Group();
      flapPivot.position.set(s * (torsoW * 0.42), 0.28, -0.26);
      this.backpack.add(flapPivot);
      if (this.spec.id === 'falcon') {
        // Swept interceptor twin wings
        flapPivot.add(makePart(SHARED.wing, this.mats.primary, 1.75 * s, 0.95, 1.0, 0, 0.12, -0.12, -0.18, -s * 0.35, s * 0.26));
        flapPivot.add(makePart(SHARED.box, this.mats.emissive, 1.25, 0.05, 0.09, s * 0.76, 0.28, -0.34, -0.18, -s * 0.35, s * 0.26, false));
      } else if (this.spec.id === 'wraith') {
        // Slept plasma energy wings
        flapPivot.add(makePart(SHARED.wing, this.mats.secondary, 1.55 * s, 0.85, 1.0, 0, 0.24, -0.18, -0.32, -s * 0.42, s * 0.95));
        flapPivot.add(makePart(SHARED.box, this.mats.emissive, 0.07, 1.25, 0.14, s * 0.42, 0.72, -0.44, -0.42, 0, -s * 0.38, false));
      } else if (this.spec.id === 'bastion') {
        flapPivot.add(makePart(SHARED.pauldron, this.mats.primary, 0.62, 0.88, 0.68, s * 0.26, 0.32, -0.16, -0.2, 0, -s * 0.16));
        flapPivot.add(makePart(SHARED.box, this.mats.accent, 0.44, 0.14, 0.68, s * 0.26, 0.58, -0.16));
      } else {
        flapPivot.add(makePart(SHARED.wing, this.mats.primary, 1.18 * s, 0.78, 1.2, 0, 0.18, -0.18, -0.28, -s * 0.25, s * 0.82));
        flapPivot.add(makePart(SHARED.box, this.mats.accent, 0.09, 0.62, 0.14, s * 0.34, 0.56, -0.40, -0.34, -s * 0.15, -s * 0.24));
      }
      this.vernierFlaps.push({ pivot: flapPivot, side: s });
    }
    this.detachables.push(this.backpack);

    // 6. SHOULDERS & ARTICULATED ARMS + WEAPONS
    const shX = torsoW * 0.66;
    const shY = 1.24;

    // LEFT ARM (MELEE)
    this.leftShoulder = new THREE.Group();
    this.leftShoulder.position.set(-shX, shY, 0);
    this.torso.add(this.leftShoulder);
    this._buildShoulderArmor(this.leftShoulder, -1);

    this.leftUpperArm = new THREE.Group();
    this.leftUpperArm.position.set(-0.22, -0.2, 0);
    this.leftShoulder.add(this.leftUpperArm);
    this.leftUpperArm.add(makePart(SHARED.joint, this.mats.frame, 0.38, 0.38, 0.38, 0, -0.02, 0));
    this.leftUpperArm.add(makePart(SHARED.cyl, this.mats.frame, 0.28, 0.84, 0.28, 0, -0.40, 0));
    this.leftUpperArm.add(makePart(SHARED.greave, this.mats.primary, 0.44, 0.64, 0.46, -0.04, -0.36, 0));

    this.leftForearm = new THREE.Group();
    this.leftForearm.position.set(0, -0.82, 0.04);
    this.leftForearm.rotation.x = -0.68;
    this.leftUpperArm.add(this.leftForearm);
    this.leftForearm.add(makePart(SHARED.cyl, this.mats.frame, 0.30, 0.36, 0.30, 0, 0, 0, 0, 0, Math.PI / 2));
    this.leftForearm.add(makePart(SHARED.armor, this.mats.primary, 0.46, 0.94, 0.50, 0, -0.44, 0.04));
    this.leftForearm.add(makePart(SHARED.pauldron, this.mats.secondary, 0.26, 0.72, 0.58, -0.24, -0.46, 0.08));
    this._buildMeleeWeapon(this.leftForearm);
    this.detachables.push(this.leftShoulder);

    // RIGHT ARM (RANGED)
    this.rightShoulder = new THREE.Group();
    this.rightShoulder.position.set(shX, shY, 0);
    this.torso.add(this.rightShoulder);
    this._buildShoulderArmor(this.rightShoulder, 1);

    this.rightUpperArm = new THREE.Group();
    this.rightUpperArm.position.set(0.22, -0.2, 0);
    this.rightShoulder.add(this.rightUpperArm);
    this.rightUpperArm.add(makePart(SHARED.joint, this.mats.frame, 0.38, 0.38, 0.38, 0, -0.02, 0));
    this.rightUpperArm.add(makePart(SHARED.cyl, this.mats.frame, 0.28, 0.84, 0.28, 0, -0.40, 0));
    this.rightUpperArm.add(makePart(SHARED.greave, this.mats.primary, 0.44, 0.64, 0.46, 0.04, -0.36, 0));

    this.rightForearm = new THREE.Group();
    this.rightForearm.position.set(0, -0.82, 0.04);
    this.rightForearm.rotation.x = -1.28;
    this.rightUpperArm.add(this.rightForearm);
    this.rightForearm.add(makePart(SHARED.cyl, this.mats.frame, 0.30, 0.36, 0.30, 0, 0, 0, 0, 0, Math.PI / 2));
    this.rightForearm.add(makePart(SHARED.armor, this.mats.primary, 0.46, 0.92, 0.50, 0, -0.42, 0.04));
    this._buildRangedWeapon(this.rightForearm);
    this.detachables.push(this.rightShoulder);

    // 7. 3D LUMINOUS MELEE SLASH ARC
    this.slashArcMesh = new THREE.Mesh(
      SHARED.slashArc,
      new THREE.MeshBasicMaterial({
        color: this.spec.melee.color,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.slashArcMesh.rotation.x = -Math.PI * 0.46;
    this.slashArcMesh.rotation.y = 0.24;
    this.slashArcMesh.position.set(0, 0.95, 0.95);
    this.slashArcMesh.visible = false;
    this.torso.add(this.slashArcMesh);
  }

  _buildShoulderArmor(parent, side) {
    const id = this.spec.id;
    if (id === 'bastion') {
      parent.add(makePart(SHARED.pauldron, this.mats.secondary, 0.90, 1.38, 1.24, side * 0.36, 0.24, 0.02, 0, 0, -side * 0.14));
      parent.add(makePart(SHARED.armor, this.mats.primary, 0.34, 1.56, 1.30, side * 0.72, 0.20, 0.05, 0, 0, -side * 0.06));
      parent.add(makePart(SHARED.box, this.mats.accent, 0.12, 0.26, 1.12, side * 0.88, 0.56, 0.06));
    } else if (id === 'falcon') {
      parent.add(makePart(SHARED.pauldron, this.mats.primary, 0.82, 0.50, 0.92, side * 0.28, 0.12, 0, 0.1, 0, side * 0.32));
      parent.add(makePart(SHARED.wing, this.mats.secondary, 0.92 * side, 0.55, 0.8, side * 0.32, 0.26, -0.05, 0.12, 0, side * 0.38));
    } else if (id === 'wraith') {
      parent.add(makePart(SHARED.pauldron, this.mats.primary, 0.66, 0.62, 0.98, side * 0.24, 0.16, -0.04, -0.18, 0, side * 0.24));
      parent.add(makePart(SHARED.wing, this.mats.secondary, 0.85 * side, 0.6, 0.8, side * 0.28, 0.24, 0.06, -0.1, 0, side * 0.45));
      parent.add(makePart(SHARED.box, this.mats.emissive, 0.10, 0.48, 0.14, side * 0.52, 0.34, 0.18, 0, 0, side * 0.24, false));
    } else {
      parent.add(makePart(SHARED.pauldron, this.mats.primary, 0.84, 0.78, 1.02, side * 0.30, 0.16, 0, 0, 0, -side * 0.12));
      parent.add(makePart(SHARED.armor, this.mats.secondary, 0.84, 0.24, 0.86, side * 0.32, 0.48, -0.04, 0, 0, -side * 0.12));
      parent.add(makePart(SHARED.box, this.mats.accent, 0.16, 0.14, 0.72, side * 0.68, 0.24, 0.06));
    }
  }

  _buildMeleeWeapon(forearm) {
    const type = this.spec.melee.type;
    const mount = new THREE.Group();
    mount.position.set(-0.26, -0.68, 0.18);
    forearm.add(mount);

    if (type === 'pile_bunker') {
      mount.add(makePart(SHARED.armor, this.mats.secondary, 0.60, 1.40, 0.68, -0.08, 0.18, 0.06));
      mount.add(makePart(SHARED.box, this.mats.accent, 0.64, 0.24, 0.70, -0.08, -0.35, 0.06));
      mount.add(makePart(SHARED.cyl, this.mats.frame, 0.46, 1.0, 0.46, -0.08, 0.38, -0.20));
      this.pileSpike = new THREE.Group();
      this.pileSpike.position.set(-0.08, -0.45, 0.06);
      mount.add(this.pileSpike);
      this.pileSpike.add(makePart(SHARED.cyl6, this.mats.primary, 0.28, 1.70, 0.28, 0, -0.80, 0));
      this.pileSpike.add(makePart(SHARED.cone, this.mats.emissive, 0.30, 0.58, 0.30, 0, -1.86, 0, Math.PI, 0, 0, false));
      this.meleeTipAnchor.position.set(0, -1.95, 0);
      this.pileSpike.add(this.meleeTipAnchor);
    } else if (type === 'energy_dagger') {
      mount.add(makePart(SHARED.armor, this.mats.frame, 0.36, 0.68, 0.40, -0.06, 0.12, 0));
      for (const ox of [-0.14, 0.08]) {
        const b = makePart(SHARED.blade, this.mats.blade, 0.62, 2.3, 0.8, ox, -0.20, 0.05, 0, Math.PI / 2, 0, false);
        mount.add(b);
        this.bladeMeshes.push(b);
      }
      this.meleeTipAnchor.position.set(-0.04, -2.3, 0.05);
      mount.add(this.meleeTipAnchor);
    } else {
      const len = type === 'pulse_blade' ? 3.2 : 3.6;
      const wid = type === 'pulse_blade' ? 1.55 : 1.05;
      mount.add(makePart(SHARED.armor, this.mats.frame, 0.34, 0.74, 0.44, -0.06, 0.16, 0));
      mount.add(makePart(SHARED.box, this.mats.emissive, 0.26, 0.16, 0.46, -0.06, -0.22, 0, 0, 0, 0, false));
      const outerBlade = makePart(SHARED.blade, this.mats.blade, wid, len, 0.85, -0.06, -0.24, 0.04, 0, Math.PI / 2, 0, false);
      const innerCore = makePart(SHARED.blade, this.mats.flameCore, wid * 0.5, len * 0.92, 0.5, -0.06, -0.24, 0.04, 0, Math.PI / 2, 0, false);
      mount.add(outerBlade);
      mount.add(innerCore);
      this.bladeMeshes.push(outerBlade, innerCore);
      this.meleeTipAnchor.position.set(-0.06, -0.24 - len, 0.04);
      mount.add(this.meleeTipAnchor);
    }

    this._setBladeExtension(0.18);
  }

  _buildRangedWeapon(forearm) {
    const type = this.spec.ranged.type;
    this.rangedWeaponGroup = new THREE.Group();
    this.rangedWeaponGroup.position.set(0.08, -0.92, 0.18);
    forearm.add(this.rangedWeaponGroup);

    let muzzleY = -1.7;
    if (type === 'bazooka') {
      this.rangedWeaponGroup.add(makePart(SHARED.cyl, this.mats.secondary, 0.52, 3.2, 0.52, 0.08, -0.35, 0.18));
      this.rangedWeaponGroup.add(makePart(SHARED.armor, this.mats.primary, 0.62, 1.38, 0.72, 0.08, -0.15, 0.06));
      this.rangedWeaponGroup.add(makePart(SHARED.cyl6, this.mats.frame, 0.68, 0.50, 0.68, 0.08, -1.96, 0.18, Math.PI));
      this.rangedWeaponGroup.add(makePart(SHARED.cyl, this.mats.frame, 0.52, 0.58, 0.52, 0.08, 1.25, 0.18));
      this.rangedWeaponGroup.add(makePart(SHARED.box, this.mats.accent, 0.16, 0.74, 0.24, 0.38, -0.45, 0.18));
      muzzleY = -2.24;
    } else if (type === 'laser_rifle') {
      this.rangedWeaponGroup.add(makePart(SHARED.armor, this.mats.primary, 0.36, 1.48, 0.50, 0, -0.35, 0.1));
      this.rangedWeaponGroup.add(makePart(SHARED.armor, this.mats.secondary, 0.12, 1.90, 0.18, -0.15, -1.06, 0.14));
      this.rangedWeaponGroup.add(makePart(SHARED.armor, this.mats.secondary, 0.12, 1.90, 0.18, 0.15, -1.06, 0.14));
      this.rangedWeaponGroup.add(makePart(SHARED.box, this.mats.emissive, 0.10, 1.65, 0.12, 0, -1.02, 0.14, 0, 0, 0, false));
      muzzleY = -2.06;
    } else if (type === 'burst_rifle') {
      this.rangedWeaponGroup.add(makePart(SHARED.armor, this.mats.secondary, 0.34, 1.78, 0.52, 0, -0.55, 0.12));
      this.rangedWeaponGroup.add(makePart(SHARED.cyl, this.mats.frame, 0.17, 1.40, 0.17, 0, -1.58, 0.16));
      this.rangedWeaponGroup.add(makePart(SHARED.armor, this.mats.primary, 0.26, 0.56, 0.36, 0, -0.2, 0.46));
      this.rangedWeaponGroup.add(makePart(SHARED.box, this.mats.accent, 0.38, 0.14, 0.24, 0, -0.96, 0.16));
      muzzleY = -2.30;
    } else {
      this.rangedWeaponGroup.add(makePart(SHARED.armor, this.mats.secondary, 0.30, 1.58, 0.48, 0, -0.45, 0.12));
      this.rangedWeaponGroup.add(makePart(SHARED.cyl, this.mats.frame, 0.15, 1.08, 0.15, 0, -1.34, 0.16));
      this.rangedWeaponGroup.add(makePart(SHARED.box, this.mats.accent, 0.14, 0.58, 0.14, 0, -0.82, 0.34));
      muzzleY = -1.90;
    }

    this.muzzleAnchor.position.set(type === 'bazooka' ? 0.08 : 0, muzzleY, 0.16);
    this.rangedWeaponGroup.add(this.muzzleAnchor);

    this.muzzleFlashMesh = makePart(SHARED.octa, this.mats.muzzle, 0.8, 1.6, 0.8, 0, -0.25, 0, 0, 0, 0, false);
    this.muzzleAnchor.add(this.muzzleFlashMesh);
  }

  _addThruster(parent, x, y, z, radius, length, rx = Math.PI * 0.5) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.x = rx;
    parent.add(g);

    const outer = new THREE.Mesh(SHARED.cone, this.mats.flame);
    outer.scale.set(radius, length, radius);
    outer.position.set(0, -length * 0.5, 0);
    outer.rotation.x = Math.PI;
    g.add(outer);

    const core = new THREE.Mesh(SHARED.cone, this.mats.flameCore);
    core.scale.set(radius * 0.48, length * 0.65, radius * 0.48);
    core.position.set(0, -length * 0.32, 0);
    core.rotation.x = Math.PI;
    g.add(core);

    this.thrusterFlames.push({ group: g, baseLen: length });
  }

  _setBladeExtension(amount) {
    const baseLen = this.spec.melee.type === 'energy_dagger' ? 2.3 : this.spec.melee.type === 'pulse_blade' ? 3.2 : 3.6;
    for (let i = 0; i < this.bladeMeshes.length; i++) {
      const m = this.bladeMeshes[i];
      const visible = amount > 0.04;
      m.visible = visible;
      if (visible) {
        m.scale.y = baseLen * (i === 1 && this.spec.melee.type !== 'energy_dagger' ? 0.92 : 1.0) * amount;
      }
    }
  }

  getMuzzleWorldPos(target = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return this.muzzleAnchor.getWorldPosition(target);
  }

  getCoreWorldPos(target = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return this.coreCenter.getWorldPosition(target);
  }

  triggerMuzzleFlash(recoil = 0.4) {
    this.muzzleTimer = 0.075;
    this.recoilAmount = Math.min(1.0, this.recoilAmount + recoil);
  }

  triggerHitFlash() {
    this.hitFlashTimer = 0.12;
  }

  updateAnimation(dt, state = {}) {
    if (this.shattered) {
      this._updateDebris(dt);
      return;
    }

    this.animTime += dt;
    const {
      localVelX = 0,
      localVelZ = 0,
      boostType = null,
      meleePhase = null,
      meleeProgress = 0,
      stagger = 0,
      idleMode = false,
    } = state;

    const maxSpeed = 48;
    const targetPitch = idleMode
      ? Math.sin(this.animTime * 1.4) * 0.025
      : THREE.MathUtils.clamp((localVelZ / maxSpeed) * 0.42, -0.34, 0.46) +
        (boostType === 'ab' ? 0.24 : boostType === 'bb' ? -0.26 : 0);
    const targetRoll = idleMode
      ? Math.cos(this.animTime * 0.9) * 0.02
      : THREE.MathUtils.clamp((-localVelX / maxSpeed) * 0.52, -0.48, 0.48) +
        (boostType === 'qb' ? -Math.sign(localVelX || 1) * 0.24 : 0);

    const bankLerp = 1 - Math.exp(-11 * dt);
    this.curPitch += (targetPitch - this.curPitch) * bankLerp;
    this.curRoll += (targetRoll - this.curRoll) * bankLerp;

    const speedMag = Math.hypot(localVelX, localVelZ);
    const hoverY = idleMode
      ? Math.sin(this.animTime * 2.2) * 0.08
      : 0.22 + Math.min(0.55, speedMag * 0.012) + Math.sin(this.animTime * 5.2) * 0.09;

    this.bodyPivot.position.y = hoverY;
    this.bodyPivot.rotation.x = this.curPitch - stagger * 0.45;
    this.bodyPivot.rotation.z = this.curRoll + Math.sin(this.animTime * 35) * stagger * 0.14;

    for (const leg of this.legs) {
      if (idleMode) {
        leg.root.rotation.x = Math.sin(this.animTime * 1.6 + leg.side) * 0.03;
        leg.root.rotation.z = leg.side * 0.05;
      } else {
        const trailX = THREE.MathUtils.clamp(localVelZ * 0.012, -0.42, 0.55);
        const trailZ = THREE.MathUtils.clamp(localVelX * 0.01, -0.32, 0.32);
        const stride = Math.sin(this.animTime * 7.5 + (leg.side > 0 ? 0 : Math.PI)) * 0.08 * Math.min(1, speedMag / 14);
        leg.root.rotation.x = THREE.MathUtils.lerp(leg.root.rotation.x, trailX + stride, 1 - Math.exp(-10 * dt));
        leg.root.rotation.z = THREE.MathUtils.lerp(leg.root.rotation.z, trailZ + leg.side * 0.08, 1 - Math.exp(-10 * dt));
      }
    }

    this.head.rotation.y = idleMode ? Math.sin(this.animTime * 0.85) * 0.22 : -this.curRoll * 0.4;

    const boostIntensity = idleMode
      ? 0.28 + Math.sin(this.animTime * 9) * 0.04
      : boostType === 'qb'
      ? 2.35
      : boostType === 'ab'
      ? 2.55
      : boostType === 'bb'
      ? 1.9
      : 0.62 + Math.min(0.85, speedMag / 24);

    const flicker = 0.88 + Math.sin(this.animTime * 48 + (this.isPlayer ? 0 : 2)) * 0.16;
    for (const f of this.thrusterFlames) {
      const lenScale = boostIntensity * flicker;
      const widScale = 0.72 + Math.min(0.85, boostIntensity * 0.35);
      f.group.scale.set(widScale, lenScale, widScale);
    }
    this.boostLight.intensity = idleMode ? 1.2 : 1.6 + boostIntensity * 2.0;

    const targetFlap = idleMode ? 0.06 : boostType ? 0.58 : Math.min(0.32, speedMag * 0.012);
    for (const vf of this.vernierFlaps) {
      vf.pivot.rotation.y = THREE.MathUtils.lerp(vf.pivot.rotation.y, -vf.side * targetFlap, 1 - Math.exp(-14 * dt));
      vf.pivot.rotation.x = THREE.MathUtils.lerp(vf.pivot.rotation.x, -targetFlap * 0.45, 1 - Math.exp(-14 * dt));
    }

    if (meleePhase) {
      if (this.spec.melee.type === 'pile_bunker') {
        if (meleePhase === 'windup') {
          this.torso.rotation.y = THREE.MathUtils.lerp(0, 0.55, meleeProgress);
          this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(0, 0.45, meleeProgress);
          this.leftForearm.rotation.x = -1.45;
          if (this.pileSpike) this.pileSpike.position.y = -0.35;
        } else if (meleePhase === 'active') {
          const punch = Math.sin(Math.min(1, meleeProgress * 2.2) * Math.PI * 0.5);
          this.torso.rotation.y = THREE.MathUtils.lerp(0.55, -0.45, punch);
          this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(0.45, -1.35, punch);
          this.leftForearm.rotation.x = -0.22;
          if (this.pileSpike) this.pileSpike.position.y = -0.35 - punch * 1.55;
        } else {
          this.torso.rotation.y = THREE.MathUtils.lerp(-0.45, 0, meleeProgress);
          this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(-1.35, 0, meleeProgress);
          this.leftForearm.rotation.x = THREE.MathUtils.lerp(-0.22, -0.68, meleeProgress);
          if (this.pileSpike) this.pileSpike.position.y = THREE.MathUtils.lerp(-1.9, -0.45, meleeProgress);
        }
        this.slashArcMesh.visible = false;
      } else {
        if (meleePhase === 'windup') {
          this._setBladeExtension(0.35 + meleeProgress * 0.75);
          this.torso.rotation.y = THREE.MathUtils.lerp(0, 0.78, meleeProgress);
          this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(0, -1.15, meleeProgress);
          this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(0, 0.75, meleeProgress);
          this.leftForearm.rotation.x = -0.35;
          this.slashArcMesh.visible = false;
        } else if (meleePhase === 'active') {
          const sw = 1 - Math.pow(1 - meleeProgress, 3);
          this._setBladeExtension(1.18);
          this.torso.rotation.y = THREE.MathUtils.lerp(0.78, -0.95, sw);
          this.leftUpperArm.rotation.x = -1.25;
          this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(0.75, -1.05, sw);
          this.leftForearm.rotation.x = -0.18;

          this.slashArcMesh.visible = true;
          this.slashArcMesh.rotation.z = THREE.MathUtils.lerp(-1.3, 1.55, sw);
          const arcScale = 0.85 + Math.sin(sw * Math.PI) * 0.45;
          this.slashArcMesh.scale.setScalar(arcScale);
          this.slashArcMesh.material.opacity = Math.sin(sw * Math.PI) * 0.92;
        } else {
          this._setBladeExtension(Math.max(0.18, 1.15 * (1 - meleeProgress)));
          this.torso.rotation.y = THREE.MathUtils.lerp(-0.95, 0, meleeProgress);
          this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(-1.25, 0, meleeProgress);
          this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(-1.05, 0, meleeProgress);
          this.leftForearm.rotation.x = THREE.MathUtils.lerp(-0.18, -0.68, meleeProgress);
          this.slashArcMesh.visible = false;
        }
      }
    } else {
      const rLerp = 1 - Math.exp(-10 * dt);
      this.torso.rotation.y = THREE.MathUtils.lerp(this.torso.rotation.y, 0, rLerp);
      this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(this.leftUpperArm.rotation.x, idleMode ? 0.08 : -0.18, rLerp);
      this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(this.leftUpperArm.rotation.z, 0.06, rLerp);
      this.leftForearm.rotation.x = THREE.MathUtils.lerp(this.leftForearm.rotation.x, -0.68, rLerp);
      this._setBladeExtension(idleMode ? 0.14 : 0.22);
      if (this.pileSpike) this.pileSpike.position.y = THREE.MathUtils.lerp(this.pileSpike.position.y, -0.45, rLerp);
      this.slashArcMesh.visible = false;
    }

    this.recoilAmount = Math.max(0, this.recoilAmount - dt * 5.2);
    this.rightUpperArm.rotation.x = (idleMode ? 0.18 : -0.15) - this.recoilAmount * 0.36;
    this.rightForearm.rotation.x = (idleMode ? -0.82 : -1.32) - this.recoilAmount * 0.25;

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      this.mats.muzzle.opacity = Math.max(0, this.muzzleTimer / 0.075);
      const ms = 0.7 + Math.random() * 0.85;
      this.muzzleFlashMesh.scale.set(ms, ms * 2.1, ms);
      this.muzzleFlashMesh.rotation.y += dt * 40;
    } else {
      this.mats.muzzle.opacity = 0;
    }

    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      const f = Math.max(0, this.hitFlashTimer / 0.12);
      this.mats.primary.emissive.setHex(0xff3a1f);
      this.mats.primary.emissiveIntensity = f * 1.45;
      this.mats.secondary.emissive.setHex(0xff3a1f);
      this.mats.secondary.emissiveIntensity = f * 1.1;
    } else {
      this.mats.primary.emissiveIntensity = 0;
      this.mats.secondary.emissiveIntensity = 0;
    }
  }

  shatterIntoDebris(scene) {
    if (this.shattered) return;
    this.shattered = true;
    this.boostLight.intensity = 0;
    this.slashArcMesh.visible = false;
    this.mats.muzzle.opacity = 0;
    for (const f of this.thrusterFlames) f.group.visible = false;

    this.mats.primary.color.multiplyScalar(0.52);
    this.mats.secondary.color.multiplyScalar(0.52);
    this.mats.emissive.emissiveIntensity = 0.15;

    this.root.updateMatrixWorld(true);
    const center = this.getCoreWorldPos(new THREE.Vector3());

    const parts = [this.head, this.backpack, this.leftShoulder, this.rightShoulder, ...this.legs.map((l) => l.root), this.torso];
    for (const part of parts) {
      const worldPos = new THREE.Vector3();
      const worldQuat = new THREE.Quaternion();
      const worldScale = new THREE.Vector3();
      part.matrixWorld.decompose(worldPos, worldQuat, worldScale);

      scene.attach(part);
      part.position.copy(worldPos);
      part.quaternion.copy(worldQuat);
      part.scale.copy(worldScale);

      const dir = worldPos.clone().sub(center);
      if (dir.lengthSq() < 0.01) dir.set(Math.random() - 0.5, 1, Math.random() - 0.5);
      dir.normalize();
      const spd = 12 + Math.random() * 19;
      this.debris.push({
        obj: part,
        vel: new THREE.Vector3(
          dir.x * spd + (Math.random() - 0.5) * 10,
          7 + Math.random() * 14,
          dir.z * spd + (Math.random() - 0.5) * 10
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9,
          (Math.random() - 0.5) * 9
        ),
      });
    }
  }

  _updateDebris(dt) {
    for (const d of this.debris) {
      d.vel.y -= 28.0 * dt;
      d.obj.position.addScaledVector(d.vel, dt);
      d.obj.rotation.x += d.rotVel.x * dt;
      d.obj.rotation.y += d.rotVel.y * dt;
      d.obj.rotation.z += d.rotVel.z * dt;
      if (d.obj.position.y < 0.55) {
        d.obj.position.y = 0.55;
        d.vel.y = Math.abs(d.vel.y) * 0.36;
        d.vel.x *= 0.72;
        d.vel.z *= 0.72;
        d.rotVel.multiplyScalar(0.75);
      }
    }
  }

  dispose(scene) {
    for (const d of this.debris) {
      if (d.obj.parent) d.obj.parent.remove(d.obj);
    }
    if (this.root.parent) this.root.parent.remove(this.root);
    for (const m of Object.values(this.mats)) m.dispose();
    if (this.slashArcMesh) this.slashArcMesh.material.dispose();
  }
}
