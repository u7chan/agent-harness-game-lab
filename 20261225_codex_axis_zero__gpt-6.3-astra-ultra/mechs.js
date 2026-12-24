// AXIS ZERO / articulated hard-surface frames. Local forward is -Z.
(() => {
  'use strict';
  const T = THREE;
  const PI = Math.PI, TAU = PI * 2;
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const paint = (hex, rough = .43, metal = .28, emission = 0) =>
    ({ color: new T.Color(hex), rough, metal, emission });
  const white = paint(0xeff5fa), bone = paint(0xbccad7), gray = paint(0x8599ac, .41, .53);
  const black = paint(0x111827, .58, .36), rubber = paint(0x07111d, .65, .22);
  const frame = paint(0x303f53, .44, .58), graphite = paint(0x46586c, .38, .61);
  const alloy = paint(0xa0b2c4, .29, .74), chrome = paint(0xced6df, .17, .89);
  const orange = paint(0xff5918), amber = paint(0xffb238), red = paint(0xe73222);
  const blue = paint(0x1456cf), navy = paint(0x142e65), crimson = paint(0xca202b);
  const brick = paint(0x791728);
  const sides = [-1, 1];

  // One shared, tileable scuff map. Red modulates paint coverage, green
  // holds scratches. A fixed seed keeps the surface stable between matches.
  function wearMap() {
    const w = 512, data = new Uint8Array(w*w*4);
    let seed = 923;
    const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
    for (let i=0;i<data.length;i+=4) {
      data[i] = 112 + 132*random();
      data[i+3] = 255;
    }
    for (let i=0;i<660;i++) {
      const x=random()*w, y=random()*w, angle=TAU*random(), length=1+random()**5*54;
      for (let j=0;j<length;j++) {
        const a=(x+j*Math.cos(angle)) & (w-1), b=(y+j*Math.sin(angle)) & (w-1);
        data[4*(a+b*w)+1] = 74+random()*163;
      }
    }
    const map = new T.DataTexture(data,w,w);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.magFilter = T.LinearFilter;
    map.generateMipmaps = map.needsUpdate = true;
    return map;
  }
  const wear = wearMap();

  // One draw per moving part. A vertex attribute lets cabling, bare steel,
  // paint and optics share the same shader while keeping their own finish.
  function plating() {
    const mat = new T.MeshStandardMaterial({ vertexColors: true });
    mat.onBeforeCompile = shader => {
      shader.uniforms.wear = {value:wear};
      shader.vertexShader = 'attribute vec3 finish; varying vec3 coating; varying vec2 surfaceUV;\n' +
        shader.vertexShader.replace('#include <color_vertex>',
          `#include <color_vertex>
          coating = vec3(finish.xy, finish.z*4.0);
          vec3 a = abs(normal);
          surfaceUV = a.x>a.y && a.x>a.z ? position.zy : a.y>a.z ? position.xz : position.xy;`);
      shader.fragmentShader = 'varying vec3 coating; varying vec2 surfaceUV; uniform sampler2D wear;\n' + shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', `
          vec2 grain = texture2D(wear, surfaceUV*0.72).rg;
          float roughnessFactor = coating.x + grain.r*.48 - .333;
          diffuseColor.rgb *= .62 + grain.r*.51;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.101,.128,.155), grain.g*.52);`)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = coating.y;')
        .replace('#include <emissivemap_fragment>',
          'totalEmissiveRadiance += diffuseColor.rgb * coating.z;');
    };
    return mat;
  }

  // Convex profiles in the XZ plane, joined by flat facets. Taper, skew
  // and independent corner cuts keep the silhouettes sharp at every angle.
  class Hull {
    constructor() {
      this.matrix = new T.Matrix4();
      this.size = 0;
      this.allocate(12288);
    }
    allocate(size) {
      // Reuse one staging buffer for the whole frame, growing for large assemblies.
      for (const [key, Type] of [['pos',Float32Array],['normal',Int8Array],['color',Uint16Array],['finish',Uint8Array]]) {
        const prev = this[key];
        this[key] = new Type(size);
        if (prev) this[key].set(prev);
      }
    }
    at(x, y, z, rx, ry, rz, build) {
      const prev = this.matrix;
      const rot = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, rz));
      this.matrix = prev.clone().multiply(rot.setPosition(x, y, z));
      build();
      this.matrix = prev;
    }
    vertex(m, p, nx, ny, nz, shade) {
      const i = this.size;
      this.pos[i] = p.x; this.pos[i+1] = p.y; this.pos[i+2] = p.z;
      this.normal[i] = nx; this.normal[i+1] = ny; this.normal[i+2] = nz;
      this.color[i] = m.color.r * shade * 65535;
      this.color[i+1] = m.color.g * shade * 65535;
      this.color[i+2] = m.color.b * shade * 65535;
      this.finish[i] = m.rough * 255; this.finish[i+1] = m.metal * 255;
      this.finish[i+2] = m.emission * 63.75;
      this.size += 3;
    }
    tri(m, a, b, c, shade, shadeB = shade, shadeC = shade) {
      if (this.size+9>this.pos.length) this.allocate(this.pos.length * 2);
      const u=b.x-a.x, v=b.y-a.y, w=b.z-a.z, x=c.x-a.x, y=c.y-a.y, z=c.z-a.z;
      const nx=v*z-w*y, ny=w*x-u*z, nz=u*y-v*x;
      const k=127/Math.sqrt(nx*nx+ny*ny+nz*nz);
      if (!Number.isFinite(k)) return;
      this.vertex(m,a,nx*k,ny*k,nz*k,shade);
      this.vertex(m,b,nx*k,ny*k,nz*k,shadeB);
      this.vertex(m,c,nx*k,ny*k,nz*k,shadeC);
    }
    loft(m, rings) {
      const n = rings[0].length;
      for (const ring of rings) for (const p of ring) p.applyMatrix4(this.matrix);
      const low = rings[0], high = rings[rings.length - 1];
      for (let i = 1; i < n - 1; i++) {
        this.tri(m, low[0], low[i], low[i + 1], .68);
        this.tri(m, high[0], high[i + 1], high[i], 1);
      }
      for (let k = 1; k < rings.length; k++) {
        const a = rings[k - 1], b = rings[k];
        const shade = rings.length > 2 && k === 1 ? .72 : 1;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          this.tri(m, a[i], b[i], b[j], shade*.73, shade, shade);
          this.tri(m, a[i], b[j], a[j], shade*.73, shade, shade*.73);
        }
      }
    }
    // Each section is [height, width, depth, x, z, corner cut, slopeX, slopeZ].
    shell(m, ...rows) {
      this.loft(m, rows.map(([y, w, d, x = 0, z = 0, cut = .18, sx = 0, sz = 0]) => {
        const a = w * .5, b = d * .5, c = Math.min(a, b) * 2 * cut;
        return [[-a+c,-b],[a-c,-b],[a,-b+c],[a,b-c],[a-c,b],[-a+c,b],[-a,b-c],[-a,-b+c]]
          .map(([u, v]) => V(x + u, y + sx * u + sz * v, z + v));
      }));
    }
    box(m, x, y, z, w, h, d, bevel = 0) {
      const r = Math.min(bevel, h*.45, w*.45, d*.45), a = y-h*.5, b = y+h*.5;
      if (!r) {
        this.loft(m, [a,b].map(yy => [[-1,-1],[1,-1],[1,1],[-1,1]].map(
          ([i,k]) => V(x+i*w*.5, yy, z+k*d*.5))));
      } else {
        const c = r / Math.min(w, d);
        this.shell(m, [a,w-r,d-r,x,z,c*.6], [a+r,w,d,x,z,c],
          [b-r,w,d,x,z,c], [b,w-r,d-r,x,z,c*.6]);
      }
    }
    rod(m, a, b, r, r2 = r, n = 10) {
      const start = V(...a), end = V(...b), axis = end.clone().sub(start).normalize();
      const x = V(0, 0, 1).cross(axis);
      if (x.lengthSq() < .001) x.set(1, 0, 0);
      x.normalize();
      const z = x.clone().cross(axis);
      const circle = (p, radius) => Array.from({length: n}, (_, i) =>
        p.clone().addScaledVector(x, radius * Math.cos(i*TAU/n))
          .addScaledVector(z, radius * Math.sin(i*TAU/n)));
      this.loft(m, [circle(start, r), circle(end, r2)]);
    }
    // Front-facing silhouette plate with an optional beveled lip.
    face(m, x, y, z, outline, depth, edge = 0) {
      const area = outline.reduce((sum, [u,v], i) => {
        const [u2, v2] = outline[(i+1) % outline.length];
        return sum + u*v2 - u2*v;
      }, 0);
      if (area < 0) outline = outline.slice().reverse();
      this.at(x, y, z, -PI/2, 0, 0, () => {
        const ring = (h, s) => outline.map(([u,v]) => V(s*u, h, s*v));
        const rings = [ring(-depth, 1)];
        if (edge) rings.push(ring(-Math.min(edge, depth*.9), 1));
        rings.push(ring(0, 1-edge));
        this.loft(m, rings);
      });
    }
    mesh(mat) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position',new T.BufferAttribute(this.pos.slice(0,this.size),3));
      for(const key of ['normal','color','finish'])
        geo.setAttribute(key,new T.BufferAttribute(this[key].slice(0,this.size),3,true));
      this.size = 0;
      const mesh = new T.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    }
  }

  function createMech(index, enemy = false) {
    const light = index === 1, heavy = index === 2;
    const armor = [white, blue, crimson][index], trim = [bone, navy, brick][index];
    const accent = [orange, white, amber][index], ink = index ? white : black;
    const glow = paint(enemy ? 0xff183b : 0x00ddff, .28, .08, 3);
    const hot = paint(enemy ? 0xff7761 : 0x97ffff, .22, .06, 4);
    const darkGlass = paint(enemy ? 0x8b0422 : 0x006586, .14, .54, .6);
    const mat = plating();
    const root = new T.Group(), jets = [], legs = [], arms = [];
    const joint = (parent, x, y, z) => {
      const g = new T.Group();
      g.position.set(x, y, z);
      parent.add(g);
      return g;
    };
    const h = new Hull();
    const part = (parent, x, y, z, draw) => {
      draw();
      const mesh = h.mesh(mat);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    const hinge = (s, x, y, z, radius, depth) => {
      const disc = (m, from, to, r) => h.rod(m, [x+s*from,y,z], [x+s*to,y,z], radius*r, radius*r, 12);
      disc(black, -depth*.5, depth*.7, 1);
      disc(graphite, depth*.69, depth*.85, .81);
      disc(rubber, depth*.83, depth*.9, .57);
      disc(alloy, depth*.88, depth, .35);
    };
    const vent = (x,y,z,w,count,flip=1) => {
      h.box(rubber,x,y,z,w,count*.042+.026,.022);
      for (let i=0;i<count;i++)
        h.box(graphite,x,y+.042*(i-(count-1)/2),z-.013*flip,w*.87,.013,.012);
    };
    const bolt = (x,y,z) => {
      h.rod(black,[x,y,z+.009],[x,y,z-.003],.018,.018,6);
      h.rod(alloy,[x,y,z-.004],[x,y,z-.006],.009,.009,6);
    };
    const code = (x,y,z,size,m) => {
      h.at(x,y,z,0,0,0, () => {
        const text = [
          ['11111','10001','10001','10001','10001','10001','11111'],
          ['01100','11100','01100','01100','01100','01100','11110'],
          ['11111','00001','00001','11111','10000','10000','11111'],
          ['11111','00001','00001','01111','00001','00001','11111']
        ];
        // Viewed from -Z the X axis runs from right to left.
        for (const n of [0,1]) {
          const glyph = text[n ? index+1 : 0];
          for (let col=0; col<5; col++) {
            for (let row=0; row<7; row++) if (glyph[row][col]==='1') {
              let stop = row+1;
              while (stop < 7 && glyph[stop][col]==='1') stop++;
              h.box(m,(5-col-n*6)*size, (3.5-(row+stop)/2)*size,0,size*1.01,(stop-row)*size,.006);
              row = stop-1;
            }
          }
        }
      });
    };

    const hips = part(root,0,2.23,0, () => {
      h.box(black,0,0,0,.96,.34,.51,.06);
      h.shell(frame,[.03,.75,.48],[.21,.8,.5],[.41,.58,.38]);
      h.rod(black,[0,.22,0],[0,.46,0],.33,.3,12);
      for (let i=0;i<3;i++) h.box(graphite,0,.22+i*.078,-.23,.42-i*.04,.045,.1);
      h.shell(trim,[-.26,.26,.3,0,-.29],[-.06,.48,.35,0,-.26],[.15,.44,.26,0,-.23]);
      h.shell(armor,[-.19,.16,.09,0,-.43],[.02,.34,.13,0,-.4],[.12,.26,.13,0,-.32]);
      h.box(accent,0,-.03,-.471,.14,.042,.024);
      h.box(frame,0,.009,.266,.771,.266,.176,.041);
      h.box(black,0,.009,.354,.288,.191,.042,.013);
      h.box(graphite,0,.014,.38,.217,.105,.034,.016);
      for (const s of sides) {
        h.at(s*.277,-.073,.331,-.333,.176*s,-s*.058,() => {
          h.box(trim,0,0,0,.257,.354,.154,.029);
          h.box(frame,0,.012,.081,.22,.157,.022);
          h.box(accent,0,-.059,.097,.172,.021,.013);
        });
      }
      for (const s of sides) {
        h.at(s*.52,.08,0,0,0,s*.29, () => {
          h.shell(frame,[-.48,.19,.56],[-.13,.25,.65],[.07,.16,.45]);
          h.shell(armor,[-.48,.18,.47,s*.055],[-.31,.27,.64,s*.055],[-.02,.26,.61,s*.04],[.08,.19,.44]);
          h.box(trim,s*.17,-.21,0,.05,.29,.34,.018);
        });
        h.at(s*.35,.03,-.26,.32,-s*.18,s*.12, () => {
          h.shell(trim,[-.38,.24,.17],[-.12,.33,.19],[.08,.26,.14]);
          h.box(armor,0,-.22,-.081,.26,.28,.082,.03);
          h.box(frame,0,-.25,-.126,.16,.02,.01);
          h.box(ink,-s*.078,-.158,-.126,.018,.059,.01);
          h.box(trim,s*.025,-.168,-.126,.12,.055,.01);
          bolt(s*.081,-.298,-.126);
        });
        h.rod(alloy,[s*.24,.16,-.195],[s*.35,.59,-.24],.042);
      }
    });

    for (const s of sides) {
      const thigh = part(hips,s*.35,-.04,0, () => {
        h.rod(frame,[0,0,0],[0,-.97,0],.185,.135);
        h.box(black,0,-.48,0,.38,.52,.45,.055);
        hinge(s,0,-.16,0,.15,.245);
        h.shell(trim,[-.78,.29,.34,0,-.02],[-.48,.47,.49,0,-.04],[-.24,.39,.46]);
        h.shell(armor,[-.68,.22,.17,0,-.17],[-.56,.36,.29,0,-.18],[-.24,.35,.27,0,-.09]);
        h.at(0,-.525,-.318,.17,0,0,() => {
          h.box(frame,0,.014,0,.283,.123,.031,.013);
          h.box(light?white:trim,0,.039,-.021,.318,.098,.036,.011);
          h.box(graphite,s*.062,.047,-.042,.107,.02,.014);
          for(const t of sides) bolt(t*.107,-.025,-.02);
        });
        h.box(graphite,s*.223,-.489,.037,.061,.376,.271,.019);
        h.box(black,s*.257,-.476,.042,.013,.202,.151);
        h.box(accent,s*.266,-.438,.042,.011,.046,.125);
        h.box(frame,s*.19,-.56,.04,.074,.18,.225,.02);
        h.box(accent,s*.224,-.52,.03,.02,.067,.14);
        h.box(rubber,0,-.73,.05,.32,.18,.33,.05);
        for (const t of sides) {
          h.rod(chrome,[t*.113,-.66,.135],[t*.113,-1,.068],.036);
          h.rod(graphite,[t*.113,-.28,.175],[t*.113,-.67,.135],.063);
        }
      });
      const shin = part(thigh,0,-.936,0, () => {
        hinge(s,0,0,0,.201,.23);
        h.box(black,0,-.436,0,.285,.798,.27,.06);
        h.rod(graphite,[0,-.52,0],[0,-.941,0],.164,.12);
        // Separate the patella from the long beveled tibial guard.
        h.shell(frame,[-.26,.34,.34,0,-.12],[-.05,.41,.43,0,-.126],[.18,.34,.31,0,-.13]);
        h.shell(armor,[-.187,.24,.12,0,-.27],[-.04,.374,.23,0,-.29],[.195,.36,.18,0,-.227],[.244,.27,.12,0,-.204]);
        h.box(trim,0,.012,-.395,.245,.07,.033);
        h.box(ink,0,.019,-.414,.114,.021,.008);
        h.at(0,.133,-.367,.343,0,0,() => {
          h.box(heavy?brick:trim,0,0,0,.316,.114,.042,.014);
          h.box(armor,0,.029,-.027,.26,.058,.024);
          h.box(accent,-s*.069,.019,-.042,.098,.034,.012);
          bolt(s*.096,.021,-.043);
        });
        h.shell(trim,[-.85,.355,.43,0,.001],[-.65,.404,.49,0,.014],[-.28,.436,.465,0,.04],[-.16,.33,.34,0,.051]);
        h.shell(armor,[-.89,.265,.21,0,-.118],[-.783,.35,.27,0,-.13],[-.298,.335,.25,0,-.181],[-.19,.226,.19,0,-.157]);
        h.at(0,-.402,-.291,.086,0,0,() => {
          h.box(graphite,0,.003,0,.294,.166,.059,.021);
          h.box(light?white:trim,0,.027,-.034,.308,.147,.041,.016);
          for(const t of sides) bolt(t*.111,.039,-.056);
          h.box(black,0,-.031,-.057,.133,.03,.013);
        });
        for(const t of sides) {
          h.at(t*.137,-.621,-.243,.073,-t*.336,0,() => {
            h.box(graphite,0,0,0,.067,.383,.074,.018);
            h.box(armor,0,-.014,-.042,.064,.287,.033,.012);
            h.box(trim,0,-.069,-.063,.061,.036,.014);
          });
        }
        h.box(frame,0,-.64,-.282,.064,.16,.024);
        h.box(glow,0,-.603,-.298,.032,.071,.011);
        h.shell(frame,[-.695,.225,.22,0,.18],[-.45,.399,.33,0,.215],[-.143,.416,.34,0,.217],[-.059,.26,.16,0,.17]);
        h.shell(armor,[-.604,.172,.192,0,.264],[-.384,.355,.255,0,.302],[-.144,.343,.222,0,.282]);
        h.box(trim,0,-.34,.42,.21,.17,.031);
        vent(0,-.336,.44,.172,3,-1);
        h.shell(heavy ? armor : trim,[-.79,.093,.31,s*.21],[-.451,heavy?.248:.135,.455,s*.235,.07],[-.18,.136,.32,s*.225,.056]);
        h.box(black,s*.295,-.395,.055,.043,.246,.274,.012);
        h.box(accent,s*.321,-.427,.055,.021,.076,.291);
        h.box(graphite,s*.322,-.324,.055,.021,.072,.157,.009);
        h.box(ink,s*.334,-.324,.055,.008,.031,.074);
        if (heavy) {
          h.box(brick,s*.287,-.472,.032,.189,.612,.543,.062);
          h.box(armor,s*.279,-.43,-.189,.231,.468,.231,.048);
          h.box(black,s*.324,-.43,-.297,.089,.244,.062);
          h.box(amber,s*.324,-.354,-.333,.066,.046,.014);
          h.box(armor,s*.365,-.432,.191,.171,.435,.224,.044);
        }
        h.rod(alloy,[s*.126,-.504,.257],[s*.132,-.98,.111],.037);
        hinge(s,0,-.943,0,.117,.175);
        if (light) h.shell(blue,[-.622,.096,.175,s*.25,.18],[-.22,.102,.276,s*.33,.327],[.176,.038,.1,s*.45,.835]);
      });
      const foot = part(shin,0,-.957,0, () => {
        h.shell(rubber,[-.328,.373,.89,0,-.146],[-.29,.44,.977,0,-.166],[-.216,.455,.96,0,-.163]);
        h.shell(frame,[-.229,.455,.962,0,-.165],[-.14,.452,.912,0,-.163],[-.04,.32,.415,0,-.053]);
        h.shell(armor,[-.213,.409,.58,0,-.344],[-.126,.418,.553,0,-.332],[.034,.36,.312,0,-.225],[.087,.29,.209,0,-.186]);
        h.box(trim,0,-.184,-.623,.23,.054,.053,.016);
        h.at(0,-.056,-.478,.599,0,0,() => {
          h.box(graphite,0,-.014,0,.342,.047,.163,.011);
          h.box(armor,0,.009,.015,.321,.037,.15,.012);
          h.box(frame,0,.033,.037,.191,.012,.018);
        });
        h.box(graphite,0,-.091,-.597,.212,.041,.039);
        for(let j=-1;j<=1;j++) h.box(black,0,-.271,-.326+j*.136,.446,.038,.039);
        h.box(black,0,-.209,.283,.35,.19,.176,.026);
        h.box(accent,0,-.177,.376,.17,.055,.018);
        for (const t of sides) h.box(graphite,t*.212,-.184,-.087,.062,.092,.345,.022);
      });
      legs.push({s,thigh,shin,foot});
    }

    const chest = part(hips,0,.36,0, () => {
      h.shell(black,[0,.56,.41],[.24,1.07,.72],[.676,1.43,.87],[.92,1.22,.66]);
      h.shell(frame,[.153,.72,.66],[.623,1.531,.95],[.85,1.484,.855],[1.02,.87,.56]);
      h.shell(trim,[.05,.49,.359,0,-.213],[.248,.662,.48,0,-.249],[.543,.875,.472,0,-.255]);
      h.shell(armor,[.056,.327,.181,0,-.363],[.367,.65,.37,0,-.393],[.52,.618,.247,0,-.348]);
      h.shell(rubber,[.29,.361,.214,0,-.41],[.672,.85,.346,0,-.432],[.817,.686,.36,0,-.347]);
      h.shell(heavy?brick:graphite,[.35,.194,.192,0,-.462],[.629,.51,.265,0,-.5],[.74,.411,.21,0,-.453]);
      h.face(black,0,.592,-.649,[[-.152,.035],[.152,.035],[.097,-.04],[-.097,-.04]],.052);
      h.box(glow,0,.59,-.653,.179,.037,.021);
      h.at(0,.85,-.483,.505,0,0,() => {
        h.box(black,0,0,0,.456,.274,.097,.024);
        h.box(graphite,0,.015,-.054,.363,.234,.044,.017);
        vent(0,.061,-.081,.267,2);
        h.box(trim,0,-.067,-.083,.334,.041,.029);
      });
      h.at(0,.218,-.493,.469,0,0,() => {
        h.box(black,0,0,0,.298,.246,.058,.014);
        h.box(frame,0,.023,-.035,.262,.222,.031,.012);
        h.box(light?white:armor,0,.023,-.061,.231,.181,.024,.011);
        h.box(accent,0,.019,-.078,.123,.042,.013);
        for(const s of sides) bolt(s*.081,.074,-.074);
      });
      for(const s of sides) {
        h.at(s*.284,.441,-.539,.516,-s*.253,s*.346,() => {
          h.box(trim,0,0,0,.103,.278,.117,.024);
          h.box(black,0,.012,-.069,.063,.171,.032,.009);
          h.box(accent,0,.049,-.091,.046,.061,.016);
        });
        h.at(s*.405,.939,-.371,.813,.061*s,.194*s,() => {
          h.box(trim,0,0,0,.256,.267,.106,.028);
          h.box(armor,0,.006,-.051,.211,.244,.047,.012);
          h.box(graphite,0,-.047,-.079,.136,.036,.014);
        });
      }
      h.rod(frame,[0,.865,0],[0,1.182,0],.251,.175);
      h.rod(alloy,[0,1.063,0],[0,1.123,0],.188);
      for (const s of sides) {
        h.shell(armor,[.452,.212,.378,s*.59,-.203,.21,.34*s],
          [.671,.574,.63,s*.43,-.277,.125,.24*s],
          [.813,.628,.57,s*.452,-.244,.13,.21*s],
          [1.031,.335,.364,s*.471,-.07,.142,.064*s]);
        h.at(s*.478,.619,-.514,.194,-s*.125,.246*s, () => {
          h.box(trim,0,0,0,.319,.258,.12,.04);
          vent(0,0,-.062,.231,4);
        });
        h.at(s*.443,.778,-.574,.23,0,.221*s, () => {
          h.box(armor,0,0,0,.449,.132,.067,.019);
          h.box(accent,.133*s,0,-.039,.074,.105,.018);
        });
        h.box(trim,s*.394,.982,.15,.185,.236,.439,.064);
        h.box(black,s*.399,1.09,.127,.085,.029,.213);
        h.rod(black,[s*.495,.834,0],[s*1.02,.834,0],.207);
        h.rod(chrome,[s*.413,.357,.285],[s*.863,.754,.189],.052);
        h.shell(graphite,[.103,.158,.359,s*.32],[.329,.257,.475,s*.5],[.49,.216,.436,s*.529]);
        h.box(graphite,s*.42,.439,.353,.21,.53,.15,.05);
      }

      // Spinal power unit and the two vectoring turbine housings.
      h.box(rubber,0,.636,.531,.861,.919,.474,.081);
      h.box(trim,0,.626,.744,.491,1.001,.234,.069);
      h.box(armor,0,.804,.87,.332,.493,.144,.049);
      h.box(graphite,0,.819,.945,.18,.308,.054,.019);
      for(let j=0;j<3;j++) h.box(glow,0,.742+j*.073,.978,.138,.021,.015);
      h.box(frame,0,.343,.879,.311,.327,.117,.034);
      vent(0,.346,.94,.238,5,-1);
      for (const s of sides) {
        h.at(s*.512,.69,.669,0,s*.08,-s*.145, () => {
          h.shell(frame,[-.62,.31,.321,0,-.094],[-.305,.52,.625],[.342,.533,.665],[.538,.443,.432]);
          h.shell(armor,[.066,.514,.57],[.173,.546,.711],[.463,.53,.711],[.626,.365,.536,0,.04]);
          h.box(trim,0,.313,.353,.403,.175,.075,.025);
          h.box(black,0,.319,.394,.307,.081,.025);
          h.box(glow,0,.32,.411,.244,.026,.012);
          h.box(accent,s*.255,.258,.079,.067,.188,.39,.027);
          h.at(0,-.126,.303,.247,0,0, () => {
            const cone = (m,z,z2,r,r2) => h.rod(m,[0,0,z],[0,0,z2],r,r2,14);
            cone(black,-.181,.117,.21,.269);
            cone(alloy,.115,.16,.258,.248);
            cone(frame,.159,.243,.247,.242);
            cone(rubber,.244,.251,.213,.211);
            cone(glow,.253,.266,.18,.18);
            cone(darkGlass,.267,.273,.147,.146);
            cone(hot,.275,.278,.112,.112);
            for (let j=0;j<8;j++) h.at(0,0,0,0,0,j*PI/4, () => h.box(graphite,0,.24,.177,.081,.044,.119));
          });
          h.rod(graphite,[-.108,-.312,.113],[-.108,-.612,.269],.074,.11);
          h.rod(graphite,[.108,-.312,.113],[.108,-.612,.269],.074,.11);
          if (heavy) {
            h.at(.074*s,.499,.052,-.252,0,0, () => {
              h.box(black,0,.315,0,.411,.754,.487,.042);
              h.box(crimson,0,.413,0,.437,.447,.5,.061);
              h.box(brick,0,.563,.246,.302,.139,.048);
              h.rod(frame,[0,.59,0],[0,1.493,0],.15,.125);
              h.rod(alloy,[0,.872,0],[0,.914,0],.155);
              h.rod(black,[0,1.365,0],[0,1.632,0],.184,.18);
              h.rod(gray,[0,1.632,0],[0,1.665,0],.17);
              h.rod(rubber,[0,1.665,0],[0,1.669,0],.126);
            });
          } else if (light) {
            h.shell(navy,[.051,.249,.404,s*.119,.08],[.417,.358,.776,s*.47,.39],[1.467,.072,.204,s*1.25,1.23]);
            h.shell(blue,[.28,.244,.436,s*.32,.148],[.514,.237,.561,s*.494,.282],[1.57,.051,.132,s*1.23,1.075]);
            h.shell(white,[.184,.086,.348,s*.411,.447],[.674,.128,.299,s*.833,.869],[1.175,.043,.065,s*1.171,1.258]);
            h.shell(trim,[-.741,.064,.17,s*.889,1.079],[-.156,.323,.665,s*.359,.551],[.112,.263,.428,s*.236,.315]);
          } else {
            h.at(s*.12,.361,.056,.328,0,-s*.196, () => {
              h.shell(frame,[0,.391,.47],[.558,.341,.388],[.944,.218,.265,0,.05]);
              h.shell(white,[.287,.297,.27,0,-.141],[.784,.262,.29,0,-.079],[1.067,.124,.158,0,-.047]);
              h.box(accent,0,.611,.206,.298,.09,.047,.018);
              h.box(black,0,.411,.228,.272,.194,.055);
              h.box(glow,0,.424,.261,.181,.026,.016);
            });
          }
        });
      }
    });
    for (const s of sides) {
      const jet = joint(chest,s*.58,.498,1.251);
      jet.rotation.set(.247,s*.08,0);
      jets.push(jet);
    }

    const head = part(chest,0,1.052,-.068, () => {
      if (heavy) {
        // Low armored brow and offset rangefinder on the heavy frame.
        h.shell(black,[.014,.353,.363,0,-.069],[.125,.518,.471,0,-.062],[.384,.515,.461]);
        h.shell(brick,[.136,.538,.384,0,.062],[.38,.532,.42,0,.026],[.511,.491,.41,0,-.018]);
        h.shell(crimson,[.26,.579,.628,0,-.041],[.424,.558,.552,0,-.045],[.478,.403,.437,0,-.061]);
        h.box(rubber,0,.225,-.281,.434,.14,.126,.036);
        h.box(glow,0,.233,-.356,.391,.044,.019);
        h.box(frame,0,.339,-.34,.433,.071,.059,.018);
        h.box(amber,.101,.339,-.375,.155,.023,.021);
        h.box(graphite,0,.107,-.312,.244,.157,.166,.034);
        vent(0,.116,-.398,.171,3);
        h.box(crimson,0,.281,.232,.481,.256,.079,.019);
        h.box(black,0,.282,.279,.292,.122,.051,.019);
        h.box(glow,0,.28,.31,.217,.037,.013);
        for(const s of sides) {
          h.box(crimson,s*.239,.191,-.114,.163,.286,.41,.044);
          h.box(brick,s*.286,.113,-.182,.064,.137,.203,.022);
          h.box(frame,s*.261,.139,-.319,.062,.112,.034);
        }
        h.box(black,-.301,.355,-.013,.168,.234,.368,.036);
        h.rod(alloy,[-.308,.353,-.174],[-.308,.353,-.202],.079);
        h.rod(darkGlass,[-.308,.353,-.204],[-.308,.353,-.212],.058);
        h.rod(hot,[-.308,.353,-.214],[-.308,.353,-.223],.042);
        return;
      }
      h.shell(black,[.027,.254,.294,0,-.085],[.21,.434,.441,0,-.051],[.414,.376,.378]);
      h.shell(trim,[.139,.491,.345,0,.052],[.337,.53,.429,0,.035],[.462,.361,.402,0,.033]);
      h.shell(armor,[.249,.481,.474,0,-.002],[.412,.475,.536,0,-.045],[.513,.282,.379,0,-.014]);
      if(light) {
        h.shell(white,[.29,.109,.18,0,-.28],[.461,.131,.223,0,-.201],[.623,.071,.251,0,.106],[.712,.041,.088,0,.391]);
        for (const s of sides) {
          h.shell(white,[.177,.051,.199,s*.203,-.056],[.279,.097,.373,s*.259,-.063],[.693,.041,.183,s*.362,.459],[.765,.015,.091,s*.383,.561]);
          h.shell(blue,[.245,.045,.136,s*.15,-.266],[.374,.139,.154,s*.204,-.233],[.557,.06,.092,s*.245,-.024]);
        }
      }
      h.shell(bone,[.326,.144,.272,0,-.21],[.495,.161,.333,0,-.131],[.537,.115,.271,0,-.068]);
      h.shell(black,[.151,.287,.087,0,-.249],[.3,.487,.091,0,-.289],[.348,.422,.09,0,-.259]);
      h.face(darkGlass,0,.242,-.335,[[-.227,.056],[.227,.056],[.094,-.063],[-.094,-.063]],.069);
      h.face(glow,0,.25,-.339,[[-.212,.036],[.212,.036],[.103,-.031],[-.103,-.031]],.015);
      h.box(hot,0,.251,-.345,.226,.024,.01);
      h.shell(light?white:frame,[0,.138,.109,0,-.225],[.122,.23,.132,0,-.255],[.195,.155,.111,0,-.285]);
      h.box(black,0,.133,-.332,.129,.094,.037);
      for (let j=-1;j<=1;j++) h.box(alloy,0,.13+j*.027,-.354,.088,.011,.009);
      h.shell(light?white:graphite,[.012,.092,.042,0,-.319],[.045,.139,.089,0,-.308],[.091,.124,.093,0,-.307]);
      h.box(alloy,0,.38,-.316,.098,.123,.054,.014);
      h.box(glow,0,.383,-.345,.057,.071,.015);
      h.box(black,0,.285,.249,.282,.178,.071,.022);
      h.box(glow,0,.291,.289,.175,.036,.017);
      for (const s of sides) {
        h.shell(armor,[.041,.084,.188,s*.163,-.149],[.141,.139,.281,s*.207,-.127],[.25,.122,.222,s*.218,-.047]);
        h.at(s*.172,.333,-.299,0,-s*.274,.167*s, () => {
          h.box(armor,0,0,0,.253,.09,.119,.021);
        });
        hinge(s,s*.236,.275,.014,.118,.075);
        h.shell(trim,[.193,.076,.139,s*.278,.09],[.476,.086,.141,s*.299,.131],[.647,.039,.061,s*.327,.205]);
        if (!light && s===-1) {
          h.rod(graphite,[s*.284,.328,.081],[s*.386,.768,.278],.034,.015);
          h.rod(alloy,[s*.386,.768,.278],[s*.411,.865,.316],.013,.01);
        }
      }
    });

    // Additive visor flare, depth-tested so it disappears from behind.
    const glowSize = 64, pixels = new Uint8Array(glowSize*glowSize*4);
    for (let i=0; i<glowSize*glowSize; i++) {
      const d = Math.hypot((i%glowSize)-31.5,Math.floor(i/glowSize)-31.5)/32;
      pixels.set([255,255,255,208*Math.max(0,1-d)**2.4],4*i);
    }
    const map = new T.DataTexture(pixels,glowSize,glowSize);
    map.needsUpdate = true;
    const flare = new T.Sprite(new T.SpriteMaterial({map,color:glow.color,
      depthWrite:false,blending:T.AdditiveBlending,transparent:true,toneMapped:false}));
    flare.scale.set(.941,.361,1);
    flare.position.set(0,heavy?.233:.253,-.395);
    head.add(flare);

    let gun, muzzle, blade, bladeTip, hilt;
    for (const s of sides) {
      const upper = part(chest,s*(heavy?1.08:.971),.827,0, () => {
        hinge(s,0,0,0,.246,.312);
        h.rod(rubber,[0,0,0],[0,-.69,0],.176,.116);
        h.rod(alloy,[s*.12,-.11,.123],[s*.12,-.687,.09],.048);
        h.box(frame,0,-.382,0,.331,.352,.307,.051);
        h.box(trim,0,-.357,-.083,.344,.271,.25,.048);
        h.box(black,0,-.506,-.16,.22,.082,.075);
        h.box(accent,s*.175,-.361,0,.048,.109,.236,.022);
        h.box(graphite,0,-.41,-.192,.214,.117,.066,.012);
        h.box(black,0,-.409,-.232,.157,.074,.026);
        h.box(ink,0,-.422,-.253,.096,.011,.014);
        const cap = index===0 && s===1 ? orange : armor;
        if (heavy) {
          h.box(frame,s*.104,.098,0,.98,.688,1.054,.116);
          h.box(crimson,s*.129,.176,-.04,.998,.589,1.071,.096);
          h.box(black,s*.164,.154,-.551,.754,.391,.13,.044);
          for (let i=-1;i<=1;i++) for (const t of sides) {
            const x=s*.164+i*.226, y=.157+t*.089;
            h.rod(graphite,[x,y,-.577],[x,y,-.632],.082);
            h.rod(rubber,[x,y,-.633],[x,y,-.643],.061);
            h.rod(red,[x,y,-.643],[x,y,-.654],.032);
          }
          h.box(black,s*.513,.111,.485,.159,.508,.091);
          h.box(amber,s*.515,.174,.532,.108,.096,.018);
          h.box(brick,s*.051,.075,.507,.691,.361,.099,.025);
          vent(s*.071,.074,.564,.476,5,-1);
        } else if (light) {
          h.shell(frame,[-.21,.422,.556],[.041,.753,.762,s*.06],[.387,.418,.398,s*.305,.083]);
          h.shell(blue,[-.113,.539,.636,s*.068],[.147,.843,.852,s*.129],[.535,.344,.434,s*.503,.103],[.695,.125,.205,s*.633,.178]);
          h.shell(white,[.009,.431,.43,s*.114,-.218],[.149,.455,.382,s*.197,-.289],[.427,.181,.215,s*.397,-.113]);
          h.box(frame,s*.117,.116,.39,.312,.116,.092,.021);
          h.box(glow,s*.117,.121,.437,.196,.03,.012);
        } else {
          h.shell(frame,[-.243,.523,.671,s*.087],[-.044,.781,.898,s*.137],[.197,.762,.883,s*.127],[.353,.561,.707,s*.073]);
          h.shell(trim,[-.276,.229,.509,s*.449],[-.154,.31,.726,s*.441],[.112,.369,.811,s*.366],[.23,.214,.552,s*.397]);
          h.shell(cap,[-.101,.702,.831,s*.098],[.029,.897,.998,s*.119],[.266,.892,.987,s*.129],[.45,.572,.733,s*.081]);
          h.box(cap,s*.118,.126,-.476,.679,.312,.148,.041);
          h.box(graphite,s*.102,.061,.491,.653,.254,.061,.023);
          vent(s*.105,.059,.531,.462,4,-1);
          h.box(cap,s*.113,.208,.474,.69,.111,.111,.028);
          h.box(cap,s*.571,-.023,0,.103,.284,.436,.029);
          h.at(s*.147,.337,-.451,.589,0,0,() => {
            h.box(trim,0,0,0,.447,.131,.045,.017);
            h.box(black,0,0,-.022,.381,.082,.037,.013);
            h.box(graphite,0,-.012,-.041,.332,.033,.012);
            for(const t of sides) h.box(alloy,.105*t,0,-.052,.021,.068,.009);
          });
          h.box(graphite,s*.326,.443,-.023,.098,.034,.506,.013);
          h.box(cap,s*.284,.452,.092,.239,.019,.228);
          h.box(black,s*.287,.464,.064,.178,.012,.035);
          h.box(trim,s*.423,.093,.424,.116,.23,.12,.031);
          bolt(s*.392,.21,-.552);
          bolt(s*.392,.063,-.552);
          for(const t of sides) {
            h.box(frame,s*.163,-.063,t*.466,.494,.055,.042,.017);
          }
          h.box(trim,s*.114,-.093,-.484,.421,.013,.026);
          h.box(frame,s*.619,-.093,-.118,.032,.064,.092,.012);
          h.box(black,s*.456,.197,-.457,.071,.157,.07,.016);
          h.box(black,s*.626,.002,0,.027,.079,.325);
          if (s===1) {
            code(s*.175,.131,-.553,.022,white);
            h.box(white,-.041,.125,-.554,.023,.194,.009);
            h.box(white,-.084,.125,-.554,.01,.194,.009);
          } else {
            h.box(frame,-.163,.117,-.553,.343,.033,.008);
            h.box(orange,-.288,.172,-.554,.094,.035,.01);
            for(let i=0;i<4;i++) h.box(graphite,-.027-.036*i,.172,-.554,.018,.034,.01);
          }
        }
      });
      const fore = part(upper,0,-.701,.008, () => {
        hinge(s,0,0,0,.149,.17);
        h.box(frame,0,-.388,0,.277,.62,.312,.039);
        h.shell(black,[-.656,.253,.255],[-.43,.4,.431],[-.159,.391,.398],[-.064,.271,.271]);
        h.shell(trim,[-.608,.303,.387,s*.031],[-.23,.414,.451,s*.054],[-.091,.348,.36,s*.063]);
        h.shell(armor,[-.557,.251,.212,s*.094,-.111],[-.229,.381,.356,s*.123,-.113],[-.034,.291,.182,s*.099,-.094]);
        h.box(frame,s*.271,-.294,-.019,.087,.315,.294,.027);
        h.box(black,s*.121,-.273,-.278,.227,.269,.059,.021);
        h.box(armor,s*.121,-.233,-.312,.251,.229,.055,.021);
        h.box(trim,s*.121,-.238,-.341,.181,.127,.021,.009);
        h.box(accent,s*.121,-.222,-.353,.163,.036,.018);
        for(const t of sides) bolt(s*.121+t*.081,-.386,-.309);
        h.box(accent,s*.322,-.268,-.045,.024,.092,.196);
        h.box(black,0,-.709,-.027,.242,.238,.277,.048);
        for (let j=0;j<3;j++) h.box(graphite,0,-.748,-.143+j*.089,.265,.15,.064,.019);
        h.box(frame,-s*.137,-.69,-.109,.119,.129,.169,.023);
      });
      arms.push({s,upper,fore});
      if (s>0) {
        gun = part(fore,.037,-.753,-.064, () => {
          // Receiver, shoulder stock, offset sight and a vented muzzle brake.
          h.box(rubber,0,.054,0,.134,.342,.154,.026);
          h.box(black,0,.223,-.393,.225,.287,1.121,.043);
          h.box(frame,0,.237,-.551,.267,.334,.738,.038);
          h.box(graphite,0,.321,-.445,.29,.142,.571,.031);
          h.box(rubber,0,.412,-.459,.176,.058,.822);
          for (let j=0;j<9;j++) h.box(frame,0,.446,-.302-j*.062,.162,.021,.037);
          h.box(black,0,.475,-.442,.131,.107,.286,.016);
          h.box(glow,0,.479,-.592,.081,.051,.029);
          h.box(black,0,.166,.263,.181,.178,.383,.029);
          h.box(graphite,0,.158,.423,.236,.286,.157,.043);
          h.box(black,0,-.034,-.572,.167,.322,.279,.021);
          h.box(frame,0,-.08,-.581,.184,.179,.287,.016);
          h.box(black,0,.207,-1.055,.207,.254,.638,.031);
          h.box(heavy ? brick : trim,0,.253,-.992,.262,.189,.444,.026);
          for (const t of sides) {
            h.box(black,t*.14,.202,-.545,.021,.081,.443);
            h.box(glow,t*.155,.204,-.611,.011,.024,.255);
            for(let j=0;j<4;j++) h.box(frame,t*.139,.246,-.892-j*.069,.019,.087,.032);
          }
          h.rod(graphite,[0,.223,-1.152],[0,.223,-1.924],.091,.069);
          h.rod(black,[0,.224,-1.219],[0,.224,-1.374],.122);
          h.rod(accent,[0,.222,-1.337],[0,.222,-1.399],.106);
          h.rod(alloy,[0,.222,-1.54],[0,.222,-1.603],.081);
          h.rod(frame,[0,.129,-1.293],[0,.158,-1.788],.05);
          h.box(frame,0,.22,-1.922,.222,.231,.416,.037);
          for(let j=0;j<3;j++) h.box(rubber,0,.224,-1.828-j*.072,.23,.123,.04);
          h.rod(rubber,[0,.223,-2.104],[0,.223,-2.162],.098);
          h.rod(glow,[0,.223,-2.164],[0,.223,-2.169],.055);
        });
        muzzle = joint(gun,0,.223,-2.17);
      } else {
        hilt = part(fore,-.101,-.743,-.032, () => {
          h.rod(graphite,[0,0,.465],[0,0,-.32],.095);
          h.box(frame,0,0,.136,.236,.246,.377,.047);
          h.box(armor,-.118,0,.121,.11,.214,.394,.033);
          h.box(black,0,0,-.238,.248,.418,.187,.038);
          h.box(accent,0,0,-.311,.202,.369,.097,.017);
          h.box(glow,0,0,-.371,.113,.28,.051,.018);
          for(const t of sides) h.box(graphite,0,t*.173,-.449,.141,.066,.29,.016);
        });
        blade = part(hilt,0,0,-.381, () => {
          h.at(0,0,0,-PI/2,0,0, () => {
            h.shell(glow,[0,.088,.24],[.27,.112,.344],[1.794,.069,.207],[2.079,.011,.018,0,.085]);
            h.shell(hot,[0,.098,.096],[.27,.128,.124],[1.796,.072,.082],[2.065,.014,.014,0,.083]);
          });
        });
        blade.castShadow = false;
        bladeTip = joint(blade,0,0,-2.079);
      }
    }

    const inv = new T.Quaternion(), level = new T.Euler();
    const cadence = [1.84, 2.08, 1.58][index];
    function pose({ time = 0, speed = 0, stride = 0, lean = 0, boost = 0,
      slash = 0, recoil = 0, hit = 0, menu = false, dead = 0, vel, facing } = {}) {
      const idle = Math.sin(time * 1.89);
      const phase = stride*cadence, step = Math.sin(phase) * speed;
      const swing = Math.sin(PI * slash);
      const cut = Math.min(1, slash * 1.15);
      const turn = swing * (.66 - cut * 1.63);
      const walk = speed * (1 - boost) * (1 - dead);
      const velocity = vel && facing ? Math.hypot(vel.x,vel.z) : 0;
      const forward = velocity ? (facing.x*vel.x + facing.z*vel.z)/velocity : 1;
      const lateral = velocity ? (facing.x*vel.z - facing.z*vel.x)/velocity : 0;
      const travel = Math.asin(.97*Math.sin(phase)) / Math.asin(.97) * walk*6.8/(1.2+speed*5.6);
      hips.position.y = (menu ? 2.166 : 2.203) - .097*walk - .11*travel*travel - dead*.78;
      hips.rotation.set(0, -.073*step*forward + .165*turn, -.109*lean);
      chest.position.y = .36 + idle*.012;
      chest.rotation.set(-.039 + idle*.006 - .154*speed - .145*boost +
        .115*hit - .082*swing - .745*dead, -.055*step + turn +
        (menu ? -.118 + .014*idle : 0), -.113*lean + .12*hit);
      head.rotation.set((menu ? -.079 : 0) + .097*speed + idle*.014 - .36*dead,
        -chest.rotation.y*.647 + (menu ? -.132 : 0), .095*lean);
      for (const {s,thigh,shin,foot} of legs) {
        if (menu) {
          thigh.rotation.set(.203+.063*s,-.096*s,.297*s,'XYZ');
          shin.rotation.x = -.36;
          foot.rotation.set(-thigh.rotation.x+.36,-.166*s,-.282*s,'XYZ');
          continue;
        }
        // Place the supporting sole on the deck and lift the advancing foot.
        // Solve the knee angle in the plane through hip, ankle and local forward.
        const raise = Math.max(0,Math.cos(phase)*s)**2*walk;
        const side = s*.349 + s*.522*travel*lateral - lean*.212*boost;
        const ahead = s*.093 + s*.672*travel*forward + (.421*s-.434)*boost;
        const hipRoll = hips.rotation.z;
        const hipY = hips.position.y + s*.35*Math.sin(hipRoll) - .04*Math.cos(hipRoll);
        const drop = hipY - .328 - .24*raise - (.344-.056*s)*boost;
        const depth = Math.hypot(side,drop);
        const roll = Math.atan2(side,drop);
        const cosine = (depth*depth+ahead*ahead-.936**2-.957**2)/(2*.936*.957);
        const knee = Math.acos(T.MathUtils.clamp(cosine,-1,1));
        const pitch = Math.atan2(ahead,depth)+Math.atan2(.957*Math.sin(knee),.936+.957*Math.cos(knee));
        thigh.rotation.set(pitch,0,roll-hipRoll,'ZXY');
        shin.rotation.x = -knee;
        foot.rotation.set(knee-pitch-.378*boost-.193*raise,-.172*s,-roll,'XZY');
      }
      for (const {s,upper,fore} of arms) {
        const left = s<0;
        const reach = left ? swing : 0;
        upper.rotation.set((left ? -.101 : menu ? -.119 : .203) -
          .106*s*step + .661*reach - .103*boost - (left?0:recoil*.114),
          -.037*s - reach*.513, (.139+.11*boost+.792*reach*(1-cut))*s);
        fore.rotation.set((left ? .441+.08*idle : menu ? .608 : 1.072) +
          .51*reach + (left ? 0 : .076*recoil), 0, -s*.107);
      }
      // Weapon bore stays on target as the chassis leans and the arm absorbs recoil.
      function aim(mount, pitch, yaw, roll) {
        inv.identity();
        for(let p=mount.parent;p!==root;p=p.parent) inv.premultiply(p.quaternion);
        mount.quaternion.setFromEuler(level.set(pitch,yaw,roll,'YXZ')).premultiply(inv.invert());
      }
      aim(gun, (menu ? -1.063+.018*idle : .025+recoil*.098) - dead*.59,
        menu ? -.192 : .073, menu ? -.041 : -.093);
      const sweep = Math.min(1, Math.sin(PI * slash) * 3.6);
      aim(hilt, -.935 + sweep*(1.386-1.178*cut), .081 + sweep*(1.298 - cut*3.63), -.61*sweep);
      flare.visible = dead < .2;
      blade.visible = slash > 0 && slash < 1;
      blade.scale.z = Math.max(.001, Math.min(1, Math.sin(PI * slash) * 2.25));
    }
    pose({menu:true});
    return { root, muzzle, bladeTip, jets, pose };
  }
  window.createMech = createMech;
})();
