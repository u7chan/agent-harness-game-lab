// AXIS ZERO | Launch sites. All scenery and paintwork are generated locally.
(() => {
  'use strict';
  const T = THREE;
  const {sin, cos, PI, floor, max, min, abs} = Math;
  const TAU = PI * 2;
  const clamp = x => max(0, min(1, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const rgb = hex => new T.Color(hex).convertLinearToSRGB();
  const uniform = value => ({value});
  function canvas(w, h = w) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c.getContext('2d');
  }
  function texture(ctx, wrap = false) {
    const t = new T.CanvasTexture(ctx.canvas);
    if (wrap) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }

  // Seeded noise repeats at the edge of the panorama and across floor tiles.
  function noiseTable(random) {
    const table = Float32Array.from({length:65536}, random);
    return (x, y = 0, mask = 255) => {
      const i = floor(x), j = floor(y);
      const a = i & mask, b = (i + 1) & mask;
      const c = (j & mask) << 8, d = ((j + 1) & mask) << 8;
      const u = smooth(x - i), v = smooth(y - j);
      return mix(mix(table[a+c],table[b+c],u),mix(table[a+d],table[b+d],u),v);
    };
  }
  function noiseMap(noise) {
    const c = canvas(256), img = c.createImageData(256,256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = (x + y*256) * 4;
      let clouds = 0;
      for (let a=0.5, s=32; s>=1; s*=0.5, a*=0.55) clouds += noise(x/s, y/s, 256/s - 1) * a;
      img.data[i] = 255 * clouds;
      img.data[i+1] = 255 * noise(x, y);
      img.data[i+2] = 255 * noise(x/8, y/8, 31);
      img.data[i+3] = 255;
    }
    return textureFrom(c, img, true);
  }
  function textureFrom(c, img, repeat) {
    c.putImageData(img, 0, 0);
    return texture(c, repeat);
  }

  function makeSky(stage, noise, clock) {
    const palettes = [
      [0xd9edfe, 0x2675b9, 0x104781, 0x82a6c9, 0xfffef5, 0xfff7d0],
      [0xffde94, 0xd25833, 0x402443, 0x77313a, 0xffb265, 0xffd362],
      [0x6274af, 0x132451, 0x060c24, 0x0e173b, 0x374679, 0x5ac9ff],
    ][stage].map(rgb);
    return new T.Mesh(new T.SphereGeometry(300, 36, 18), new T.ShaderMaterial({
      side:T.BackSide, depthWrite:false,
      uniforms:{palette:uniform(palettes), cloudMap:uniform(noise), time:clock,
        sun:uniform(new T.Vector3(-0.34, stage===1 ? 0.181 : 0.29, -1).normalize()),
        power:uniform(stage===2 ? 0.12 : stage===1 ? 1.41 : 0.68)},
      vertexShader:`
        varying vec3 ray;
        void main() {
          ray = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec3 ray;
        uniform vec3 palette[6], sun;
        uniform float time, power;
        uniform sampler2D cloudMap;
        void main() {
          vec3 d = normalize(ray);
          float h = max(0.,d.y);
          vec3 c = mix(palette[0],palette[1],smoothstep(-.025,.29,h));
          c = mix(c,palette[2],smoothstep(.26,.8,h));
          float dist = distance(sun,d);
          vec2 p = d.xz * (.17/(h+.075)) + vec2(time*.0018,.31);
          float n = texture2D(cloudMap,p).r + .22*texture2D(cloudMap,p*3.73).r;
          float mask = smoothstep(.574,.75,n+.057/(h+.24)-.141);
          float shade = smoothstep(-.05,.08,n-texture2D(cloudMap,p*1.02).r-.09);
          c = mix(c, mix(palette[3],palette[4],shade),mask*smoothstep(.014,.14,h));
          float g = .045/(.075+dist) + .011/(.019+dist*dist) + 1.-smoothstep(.046,.049,dist);
          c += palette[5] * power * g * (1.-mask*.56);
          gl_FragColor = vec4(c,1.);
        }`
    }));
  }

  // Scan-convert many overlapping rock ridges into two distant cylindrical
  // backdrops. Height gradients give the ridges sunlight, snow and sediment.
  function mountains(desert, far, noise) {
    const w = 4096, h = 256;
    const ctx = canvas(w,h), pixels = ctx.createImageData(w,h);
    const data = pixels.data, heights = new Float32Array(w);
    const shade = desert ? [105,51,54] : [25,56,104];
    const light = desert ? [227,108,47] : [192,218,235];
    const haze = desert ? [255,177,103] : [207,234,248];
    const base = far ? 77 : 41;
    const off = far ? 43 : 94;
    const warp = Float32Array.from({length:w}, (_,i) => noise(i/w*32,off)*4.7-2.35);
    const steps = far ? 30 : 38;
    for (let s = 0; s <= steps; s++) {
      const t = s/steps;
      for (let i = 0; i < w; i++) {
        // Once a column has reached the fog bank there is no need to
        // sample any more of the height field for that bearing.
        const prev = heights[i];
        if(s && prev <= 0) continue;
        const x = i / w;
        let y = 0.72 * noise(x*16,off + t*1.5) + 0.42 * noise(x*32,off+t*2);
        const f = x*64 + (t-.2) * (warp[i] * 1.6 + (far?2:-2));
        let crags=0;
        for(let k=1;k<=8;k*=2) crags += abs(noise(f*k, off+t*5*k)-.5)/k;
        if (desert) y = smooth(clamp((y-0.47)*8))*.48 + y*.45;
        y += .25 - crags*(desert?.14:.42);
        y += .05*noise(f*8,off+t*12)+.027*noise(f*16,off+t*18)+.018*noise(f*32,off+t*25);
        const v = base + (y-.398) * (far?148:107) - t * 165;
        heights[i] = v;
        if (v >= prev && s) continue;
        const dx = v - heights[(i - 1) & (w-1)], dy = s ? (prev-v)*steps/69 : 2;
        const l = (dx * .91 + dy * .06) / Math.sqrt(dx*dx+dy*dy*.25+1);
        const brightness = clamp(.29 + l*.7 - crags*.23);
        const fog = clamp((far?.36:.05) + .92 * (1-smooth(clamp((v-16)/69))));
        const snow = !desert && v > base - 3 - 77*noise(x*128,t*4) + 3*dy + 3*abs(dx) + 18*crags;
        const strata = desert ? sin(v*.49+i*.004)*6 + sin(v*2)*4 : 0;
        let j = min(h-1, s ? floor(prev) : floor(v));
        const end = v<17 ? 0 : floor(v);
        if(!end) heights[i]=0;
        const r = mix(mix(shade[0],light[0],brightness)+strata+(snow?103:0),haze[0],fog);
        const g = mix(mix(shade[1],light[1],brightness)+strata+(snow?98:0),haze[1],fog);
        const b = mix(mix(shade[2],light[2],brightness)+strata+(snow?73:0),haze[2],fog);
        const start = ((h-1-j)*w + i)*4;
        const span = j-end+1;
        const dr = data[start+3] ? (data[start]-r)/span : 0;
        const dg = data[start+3] ? (data[start+1]-g)/span : 0;
        const db = data[start+3] ? (data[start+2]-b)/span : 0;
        for (; j >= end; j--) {
          const at = ((h-1-j)*w + i)*4;
          const grain = ((i*17348+j*4717+i*j*617)&255)/16-8;
          data[at] = r+(j-end)*dr+grain;
          data[at+1] = g+(j-end)*dg+grain;
          data[at+2] = b+(j-end)*db+grain;
          data[at+3] = 255;
        }
      }
    }
    // Warp the ridges in texture space; small fractured rock faces stand out
    // against the broad slopes, without adding geometry to the actual arena.
    const raw=data.slice();
    for(let j=0;j<200;j++) for(let i=0;i<w;i++) {
      const id=((h-1-j)*w+i)*4;
      if (!raw[id+3]) continue;
      const drift=(noise(i/64,j/64)-.5)*20 + (noise(i/16,j/9)-.5)*5;
      const src=id+4*(((i+floor(drift))&(w-1))-i);
      if (!raw[src+3]) continue;
      data[id]=raw[src]; data[id+1]=raw[src+1]; data[id+2]=raw[src+2];
    }
    const map = textureFrom(ctx,pixels,false);
    map.colorSpace = T.SRGBColorSpace;
    const radius = far ? 205 : 137;
    const mesh = new T.Mesh(new T.CylinderGeometry(radius,radius,radius*.393,144,1,true), new T.MeshBasicMaterial({
      map,side:T.BackSide,transparent:true,depthWrite:false,toneMapped:false,fog:false
    }));
    mesh.position.y = radius * .153;
    mesh.renderOrder = far?-100:-99;
    return mesh;
  }

  // Repeating non-directional metal plates. Paint is projected separately so
  // the markings cross panels without repetition.
  function metal(random) {
    const c = canvas(1024);
    c.fillStyle = '#292929';
    c.fillRect(0,0,1024,1024);
    for (let i=0; i<16; i++) {
      c.save();
      c.translate((i%4)*256+128, floor(i/4)*256+128);
      c.rotate((i%3)*PI/2);
      const cut = i%3 ? 10:23;
      c.beginPath();
      c.moveTo(-126,-126+cut);
      c.lineTo(-126+cut,-126);
      c.lineTo(126,-126);
      c.lineTo(126,126-cut);
      c.lineTo(126-cut,126);
      c.lineTo(-126,126);
      c.closePath();
      c.fillStyle = `hsl(0,0%,${50+random()*8}%)`;
      c.fill();
      c.clip();
      c.lineWidth = 3;
      c.strokeStyle = '#c8c8c8';
      c.stroke();
      c.strokeStyle = '#2227';
      c.lineWidth = 1.25;
      c.strokeRect(-115,-115,230,230);
      for (const x of [-108,108]) for (const y of [-108,108]) {
        c.fillStyle = '#333';
        c.fillRect(x-3,y-3,6,6);
        c.fillStyle = '#9f9f9f';
        c.fillRect(x-1.5,y-1,3,3);
      }
      if (i%4===2 || i===1) {
        c.fillStyle='#333';
        for(let k=0; k<10; k++) c.fillRect(-37+8*k,88,4,20);
        c.fillStyle='#afafaf';
        for(let k=0; k<10; k++) c.fillRect(-38+8*k,88,1,20);
      }
      if (i%2) {
        c.fillStyle = '#373737';
        c.fillRect(-37,-124,74,7);
        c.fillRect(-23,-122,46,13);
        c.fillStyle = '#777';
        c.fillRect(-18,-121,36,8);
      }
      c.restore();
    }
    for(let n=0;n<2000;n++){
      c.fillStyle=random()>.5?'#ddd3':'#1113';
      c.fillRect(1024*random(),1024*random(),random()**4*36+.6, random()*1.4);
    }
    const map = texture(c,true);
    map.anisotropy = 4;
    return map;
  }
  function paint(stage) {
    const c = canvas(1536), tone = ['#ff990f','#f34418','#05d3ff'][stage];
    c.translate(768,768);
    c.scale(16,16);
    const chalk = '#faf3d9';
    const asphalt = '#131a26';
    function ring(r,width,color,dash=[]) {
      c.lineWidth = width;
      c.strokeStyle = color;
      c.setLineDash(dash);
      c.beginPath();
      c.arc(0,0,r,0,TAU);
      c.stroke();
    }
    function rect(x,y,w,h,color=chalk) {
      c.fillStyle = color;
      c.fillRect(x,y,w,h);
    }
    c.globalAlpha=.55;
    ring(7.2,1.25,asphalt);
    ring(8,.15,asphalt);
    ring(11,.13,chalk,[1,.37]);
    ring(27,.13,chalk,[1,.37]);
    c.globalAlpha=.82;
    ring(7.66,.16,chalk);
    ring(6.68,.08,tone);
    ring(7,.32,tone,[.65,.27]);
    ring(28,.19,tone);
    ring(36.5,2.7,asphalt);
    ring(35,.13,chalk);
    ring(36.8,.68,tone,[1.55,.33]);
    ring(38,.14,chalk);
    ring(45,7,asphalt);
    ring(41.5,.36,tone);
    ring(46,.22,chalk,[1.37,.68]);
    for (let i=0;i<8;i++) {
      c.save();
      c.rotate(TAU*i/8);
      rect(-.08,-10,.16,1.85);
      rect(-.36,-6.2,.72,1.62);
      rect(-2.05,-31,4.1,1.34,asphalt);
      for(let j=-4;j<=4;j++) {
        rect(j*.42-.13,-30.9,.26,1.11,tone);
      }
      for (const k of [-1,1]) {
        rect(4*k-.12,-34,.24,5.8);
        rect(4*k-.12,-26,.24,15.5);
        rect(4.55*k-.08,-34,.16,23.5,tone);
        rect(2.1*k-.12,-22,.24,3.5);
        rect(6.8*k-.12,-34,.24,6);
        rect(6.8*k-.12,-27,.24,6);
        rect(5.3*k-.27,-14,.54,2.1);
        rect(5.3*k-.27,-17,.54,2.1);
      }
      c.font = '900 5px Arial,sans-serif';
      c.textAlign = 'center';
      c.scale(.92,1.22);
      c.fillStyle = chalk;
      c.fillText('0'+(i+1),0,-18);
      rect(-3,-19.58,6,.12,asphalt);
      c.restore();
    }
    c.globalAlpha = .62;
    ring(2.7,.15,chalk);
    for(let i=-1;i<=1;i++) {
      c.save();
      c.transform(1,0,-.5,1,0,0);
      rect(i*.87-.24,-1.35,.48,2.7);
      c.restore();
    }
    const map = texture(c);
    map.anisotropy = 4;
    return map;
  }

  function deck(stage, random, noise, clock) {
    const colors = [
      [0x586679, 0xaecbe8, 0xffeca4, 0xff6419],
      [0x64413d, 0xfb9159, 0xff982c, 0xff5828],
      [0x20223c, 0x3e5791, 0x6979e4, 0x00cfff],
    ][stage].map(rgb);
    const mat = new T.ShaderMaterial({
      defines:{NIGHT:stage===2?1:0},
      uniforms:{plates:uniform(metal(random)), paint:uniform(paint(stage)), time:clock,
        noiseMap:uniform(noise), palette:uniform(colors)},
      vertexShader:`
        varying vec3 p;
        void main() {
          vec4 world = modelMatrix * vec4(position,1.);
          p = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader:`
        varying vec3 p;
        uniform sampler2D plates, paint, noiseMap;
        uniform vec3 palette[4];
        uniform float time;
        void main(){
          float r = length(p.xz);
          vec3 eye = normalize(cameraPosition-p);
          vec3 n = texture2D(noiseMap,p.xz*.055).rgb;
          vec3 dust = texture2D(noiseMap,p.xz*.32).rgb;
          float steel = texture2D(plates,(p.xz+vec2(.92,1.1))*.0625).r;
          vec4 decal = texture2D(paint,p.xz*vec2(1.,-1.)/96.+.5);
          float grit = .77+.26*n.r+.34*(dust.r-.5)+.18*(dust.g-.5);
          vec3 col = mix(palette[0],decal.rgb, decal.a*smoothstep(.05,.56,dust.r+.11*dust.g));
          col *= grit * (steel*1.55+.14);
          float grazing = 1.-eye.y;
          vec2 look = normalize(eye.xz+vec2(.0001));
          float shine = max(0., dot(look,vec2(.322,.947)));
          // Uneven sheen on the metal and cloud shadows spanning several panels.
          vec2 sky = vec2(p.x,-p.z)/120. - time*vec2(.0018,0.);
          float cover = texture2D(noiseMap,sky).r;
          col *= 1.09-.29*smoothstep(.34,.67,cover);
          col = mix(col,palette[1],.42*grazing*grazing);
          col += (.65+.44*n.b+.21*dust.r) * (.18+.15*n.g) * grazing * pow(shine,14.) * palette[2];
          #if NIGHT
            float a = atan(look.x,look.y) + .06*(n.g-.5) + .03*(dust.g-.5);
            float buildings = texture2D(noiseMap,vec2(a*.31831,.21)).b;
            vec3 neon = mix(vec3(.08,.63,.99),vec3(.95,.08,.52),smoothstep(-.2,.2,sin(a*8.)));
            col += (neon * smoothstep(.52,.9,buildings) * .44 + .075*dust.g) * pow(grazing,2.);
            col *= .78+.28*n.b+.16*dust.g;
          #endif
          col *= 1.-smoothstep(37.,48.,r)*.52;
          float edge = abs(r-36.);
          col += palette[3]*(1.-smoothstep(.035,.135,edge)+.35*exp(-edge*2.))*(.94+.06*sin(time*4.));
          gl_FragColor = vec4(col,1.);
        }`
    });
    const mesh = new T.Mesh(new T.CircleGeometry(48,128),mat);
    mesh.rotation.x = -PI/2;
    return mesh;
  }

  function facadeAtlas(stage, random) {
    const c = canvas(1024);
    const night = stage===2;
    c.fillStyle = 'white';
    c.fillRect(0,0,1024,1024);
    // Four variations of windows; draw in batches to give each floor its
    // own color temperature, office size, and pattern of occupancy.
    const lights = ['#ffeea3','#affbff','#d5f7ff','#5078ba','#73bfff','#54bcff'];
    for(let q=0;q<4;q++){
      const x = q%2*256, y = floor(q/2)*512;
      c.fillStyle = night?'#0d122d':'#637383';
      c.fillRect(x,y,256,512);
      for(let i=0;i<32;i++){
        const l = lights[floor(random()*lights.length)];
        const power = random();
        const step = [16,32,8,24][q];
        for(let j=0;j<256-step+1;j+=step){
          c.fillStyle = random()>power ? l : '#162033';
          c.globalAlpha = night?.35+random()*.65:.26;
          c.fillRect(x+j+2,y+i*16,step-3,q===1?4:9);
          c.globalAlpha=1;
        }
      }
    }
    // Service hangar cladding and shutters.
    c.fillStyle='#7c8994';
    c.fillRect(512,0,512,512);
    for(let i=0;i<8;i++) for(let j=0;j<4;j++){
      c.fillStyle = `hsl(206,10%,${48+random()*15}%)`;
      c.fillRect(515+128*j,2+64*i,124,61);
    }
    for(let i=0;i<10;i++){
      c.fillStyle='#25354a';
      c.fillRect(545+i*45,45,39,39);
      c.fillStyle=i%4===2?'#ffc45a':'#a5c5d7';
      c.fillRect(545+i*45,45,39,5);
    }
    c.fillStyle='#1e242f';
    c.fillRect(560,137,416,375);
    c.fillStyle='#39414e';
    for(let i=0;i<22;i++) c.fillRect(580,172+i*16,376,13);
    c.fillStyle='#ffb02d';
    c.fillRect(585,150,366,6);
    c.fillRect(585,323,366,18);
    // Cropped industrial stencil signs.
    c.fillStyle = night?'#15214c':'#222a33';
    c.fillRect(512,512,512,256);
    c.fillRect(512,768,440,256);
    c.fillStyle = night?'#ff4587':'#f8691f';
    c.fillRect(512,512,90,256);
    c.fillStyle = night?'#8ffcff':'#f5f6f1';
    c.textAlign='center';
    c.font='900 italic 192px Arial,sans-serif';
    c.fillText(['01','02','03'][stage],805,710);
    c.font='900 italic 132px Arial,sans-serif';
    c.fillText('AXIS',723,943);
    c.fillStyle=night?'#39d7ff':'#ff7a34';
    c.fillRect(566,963,315,12);
    const map=texture(c);
    map.colorSpace = T.SRGBColorSpace;
    return map;
  }

  // One indexed mesh batches all the static structures and their decals.
  function station(stage, random) {
    const p=[], uvs=[], colors=[], indices=[];
    const colorsByHex = new Map();
    const regions = [
      [980,810,1000,890], [514,1,1023,511], [513,514,1023,766], [513,769,948,1023],
      [1,1,255,511], [257,1,511,511], [1,513,255,1022], [257,513,511,1022]
    ];
    const day = stage===0, desert = stage===1, night = stage===2;
    const steel = day ? 0x657482 : desert ? 0x754434 : 0x253051;
    const base = day ? 0x323e50 : desert ? 0x452c2d : 0x11162f;
    const cold = day ? 0xecf2fa : desert ? 0xb29b89 : 0x446098;
    const orange = day ? 0xfe6117 : desert ? 0xdb662a : 0xff1975;
    const neon = day ? 0xffc755 : desert ? 0xffc031 : 0x43efff;
    function face(a,b,c,d,color,factor=1,region=0) {
      const n = p.length/3;
      p.push(...a,...b,...c,...d);
      indices.push(n,n+1,n+2,n,n+2,n+3);
      if (!colorsByHex.has(color)) colorsByHex.set(color,new T.Color(color));
      const {r,g,b:blue}=colorsByHex.get(color);
      for(let i=0;i<4;i++) colors.push(r*factor,g*factor,blue*factor);
      const [x,y,x1,y1]=regions[region];
      uvs.push(x/1024,1-y1/1024,x1/1024,1-y1/1024,x1/1024,1-y/1024,x/1024,1-y/1024);
    }
    let ca,sa,radius;
    function locate(theta,r) {
      ca=cos(theta);
      sa=sin(theta);
      radius=r;
    }
    const xyz = (x,y,z) => [ca*x+sa*(radius-z), y, sa*x-ca*(radius-z)];
    // y is measured from the foot of each structure. The skyline is always
    // viewed from above the deck and inside the ring, so omit back/bottom.
    function box(x,y,z,w,h,d,color,front=0) {
      const l=x-w/2,r=x+w/2,f=z+d/2,b=z-d/2,t=y+h;
      const A=xyz(l,y,f),B=xyz(r,y,f),C=xyz(r,t,f),D=xyz(l,t,f);
      const E=xyz(l,t,b),F=xyz(r,t,b);
      face(A,B,C,D,front ? 0xffffff : color,front?.97:.76+.31*ca,front);
      face(D,C,F,E,color,1.12);
      face(A,D,E,xyz(l,y,b),color,.48+.21*sa);
      face(B,xyz(r,y,b),F,C,color,.39-.2*sa);
    }
    function bar(x,y,u,v,z,w,color) {
      const k = w / (2*Math.hypot(u-x,v-y));
      const dx = k*(y-v), dy = k*(u-x);
      face(xyz(x-dx,y-dy,z),
        xyz(u-dx,v-dy,z),xyz(u+dx,v+dy,z),xyz(x+dx,y+dy,z),color);
    }
    function pipe(x,z,h,r,color) {
      for(let i=0;i<8;i++) {
        const a = i*TAU/8,b=(i+1)*TAU/8;
        const u=x+r*sin(a),v=z+r*cos(a),s=x+r*sin(b),t=z+r*cos(b);
        face(xyz(u,-4,v),xyz(s,-4,t), xyz(s,h,t),xyz(u,h,v),color,.64+.39*sin(a+1));
      }
    }
    function truss(x,y,u,v,w,n,color,z) {
      bar(x,y,u,v,z,.25,color);
      bar(x,y+w,u,v+w,z,.25,color);
      for(let i=0;i<n;i++) {
        bar(mix(x,u,i/n),mix(y,v,i/n)+w*(i%2), mix(x,u,(i+1)/n),
          mix(y,v,(i+1)/n)+w*((i+1)%2),z,.14,color);
      }
    }
    function crane(h) {
      box(0,-8,0,2.6,h+9,2.6,base);
      box(0,1,1.4,1.6,h-1,.4,orange);
      for(let y=1;y<h-2;y+=3) {
        bar(-.8,y,.8,y+2.8,1.7,.26,base);
        box(0,y,0,3,.36,3.6,cold);
      }
      box(0,h-2,0,5,3,4.8,steel);
      box(2,h-1,1,2.5,1.8,4,orange);
      box(2,h,3.13,2.4,.68,.2,base);
      box(-6,h-.9,0,4,2.1,3,cold);
      truss(-8,h,15,h+1.45,1.5,20,orange,1.8);
      bar(-8,h-.15,15,h+1.3,1.8,.35,base);
      bar(-2,h,.1,h+5,0,.33,orange);
      bar(1,h,.1,h+5,0,.33,orange);
      bar(.1,h+5,-8,h+1.4,0,.075,base);
      bar(.1,h+5,15,h+3,0,.075,base);
      bar(.1,h+5,8,h+2.44,0,.075,base);
      box(.1,h+5,0,.42,.42,.4,neon);
      for (const x of [9.7,10.3]) bar(x,h+1,x,h-5,0,.065,base);
      box(10,h-5.7,0,1.05,.83,.68,orange);
    }
    function antenna(x,y,z,h){
      box(x,y,z,.38,h,.4,steel);
      box(x,y+h,z,.18,3,.2,base);
      box(x,y+h+3,z,.31,.27,.3,0xff3931);
      box(x,y+h*.7,z,.97,.24,1,orange);
    }
    for(let i=0;i<48;i++) {
      locate(i*TAU/48,49.5);
      box(0,-2.1,0,6.49,2.35,2,base);
      if(i%4===2) {
        box(0,-2,0,5,3.1,1.9,steel);
        box(0,1.1,0,4.7,.16,1.9,base);
        box(0,.5,.98,4,.35,.13,base);
        for(let j=-3;j<=3;j++) bar(j*.5-.18,.48,j*.5+.18,.87,1.08,.27,orange);
      }
      box(0,.25,0,6,.16,1.8,steel);
      if(i%4===1) {
        box(0,.4,0,2.5,.55,1.4,base);
        box(0,.64,.77,2,.19,.16,neon);
      }
      if(i%4===0) {
        box(0,.36,0,.37,1.1,.36,cold);
        box(0,1.46,0,.42,.28,.41,orange);
      }
    }
    if (night) {
      for (let i=0;i<114;i++) {
        const near = i<48;
        const a = i * TAU/(near ? 48:66) + (near?0:0.04);
        locate(a, (near?69:115) + random()*22);
        const w=6+random()*7, h=7+random()*(near?24:38);
        const light = random()>.63?orange:neon;
        box(0,-6,0,w,h+6,9,base,4+floor(random()*4));
        box(w*.4,-6,4.75,.25,h+6,.6,steel);
        box(0,h-.3,0,w+1,.78,10,base);
        box(0,h-.35,5,w,.16,.15,light);
        if(i%3===1) {
          box(0,h,0,w*.7,4,7,base,5);
          box(0,h+4,0,w*.65,.16,7,light);
          antenna(w*.2,h+4,1,3+random()*6);
        }
        if(i%4===0) {
          box(0,h*.59,5,w,w*.5,.8,steel,i%8===0?2:3);
        }
        if(i%3===0) box(-w*.41,2,4.7,.32,h-2,.4,light);
      }
      // Raised maglev track cutting in front of the skyline.
      for(let i=0;i<24;i++) {
        locate(i*TAU/24,61);
        const y = 5.6;
        box(-7.5,-6,0,1.3,y+6,1.3,base);
        box(0,y,0,16.4,.9,2.8,base);
        box(0,y+.65,1.45,16,.1,.2,neon);
      }
    } else {
      for(let i=0;i<24;i++) {
        const a = (i+.48)*TAU/24;
        locate(a,64+random()*11);
        const h = random()*3.6+2.7;
        if(i%3===0) {
          box(0,-5,0,15,h+4,8,steel);
          box(-3,h-1,0,9,.73,5,base);
          box(5,h-.5,0,1.88,1.24,3,steel);
          for(let j=0;j<5;j++) {
            box(-6+1.24*j,h-.19,1.4,.82,.24,1.32,cold);
            box(-6+1.24*j,h-.11,0,.68,.43,.65,steel);
          }
          box(-6.63,0,4.2,.61,h,.81,cold);
          box(-6.63,0,4.5,.67,h*.37,.73,orange);
          box(.33,0,4.2,.76,h,.73,cold);
          box(.33,0,4.5,.76,h*.37,.68,orange);
          box(0,h-1,0,16,.5,9,base);
          box(-4,h-.5,0,4,1,3,steel);
          box(4,-1,4.2,6,h-.2,.8,base,1);
          box(-3,0,4.2,5.3,2.7,.65,orange,i%2?2:3);
          antenna(-4,h+.5,0,2.4);
        }
        if(day && i%4===2) {
          locate(a,78);
          crane(15+random()*7);
        }
        if(day && i%4===1) {
          box(0,-5,0,6,13,6,cold);
          box(0,6,0,6.6,.42,6.6,steel);
          box(1,10.2,0,3.5,1,4,steel);
          box(0,9.7,0,8.6,.26,8.6,steel);
          for(const s of [-1,1]) {
            box(s*2.88,0,3.2,.56,8,.65,base);
            box(s*2.88,4.6,3.4,.59,1.33,.61,orange);
            bar(s*2.8,6,s*4,8,3.14,.27,base);
            for(let n=0;n<3;n++) box(s*(n+1)*.97,6.83,3.1,.34,.91,.5,base);
          }
          for(let j=0;j<4;j++) box(0,j*1.7,3,5.4,1,.4,steel);
          box(0,8,0,8,2.2,8,base);
          box(0,8.7,4,7.7,.14,.3,neon);
          box(0,10.2,0,8.5,.48,8.6,cold);
          antenna(-2,10.7,0,4);
          antenna(2,10.7,0,7);
        }
        if(desert && i%3===1) {
          for(let k=-1;k<=1;k++) {
            const top = 10+random()*15;
            pipe(k*4,0,top,k===0?1.44:.95,steel);
            for(let j=0;j<3;j++){
              box(k*4,top-2-j*2,0,2.55,.6,2.55,j%2?cold:orange);
            }
            box(k*4,top,0,2.6,.55,2.6,base);
            box(k*4,top+.55,0,.42,.3,.42,neon);
          }
          box(-1,-4,-2,12,8,7,steel,1);
          box(-1,3.8,-2,14,.42,9,base);
          box(7,-6,0,2,10,3,base);
          antenna(7,4,0,6.5);
          for(const x of [-9,10]) {
            pipe(x,0,5,1.1,steel);
            box(x,5,0,2.2,.5,2.2,base);
          }
          truss(-15,5.6,13,5.6,1.6,19,base,2.5);
          box(0,5.35,0,25,.46,6,base);
          box(0,4.25,0,25,.68,3,orange);
          box(8,-5,0,1.7,10.7,3,steel);
        }
      }
    }
    if (!night) {
      // More distant antenna farm, utility stacks and suspension lines.
      for(let n=0;n<20;n++) {
        locate(n*TAU/20+.087,92);
        const y = (day?10:14) + random()*6;
        const z = n%2 ? y-3 : y;
        antenna(-14,-3,-2,z);
        bar(-14,1,-18,0,-2,.33,steel);
        for(let k=0;k<10;k++){
          const a=k/10, b=(k+1)/10;
          const low = t => mix(z,y,t)-sin(t*PI)*3-3;
          bar(-14+28*a,low(a),-14+28*b,low(b),-2,.065,base);
        }
        antenna(14,-3,-2,y);
        if(n%2===0) {
          for(let k=0;k<6;k++) {
            const h = 1+random()*7;
            box(-12+k*4,-6,-6,4.1,h+6,6,steel);
            box(-12+k*4,h-1,-2,3.8,.43,2,base);
            box(-12+k*4,h,-6,1.98,.73,3,cold);
          }
        }
      }
    }
    const geo=new T.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new T.Float32BufferAttribute(p,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uvs,2));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    return new T.Mesh(geo,new T.MeshBasicMaterial({
      vertexColors:true,toneMapped:false,map:facadeAtlas(stage,random),side:T.DoubleSide
    }));
  }

  function weather(stage, random, clock) {
    const rain = stage===2;
    const geo = new T.BufferGeometry();
    const points = [];
    for(let i=0; i<(rain?2400:780); i++) {
      const x=random()*104-52,y=random()*18,z=random()*104-52;
      points.push(x,y,z);
      if(rain) points.push(x,-y-1,z);
    }
    geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
    const material = new T.ShaderMaterial({
      defines:{RAIN:rain?1:0},
      transparent:true, depthWrite:false, blending:T.AdditiveBlending,
      uniforms:{
        time:clock,color:uniform(rgb([0xe8fbff,0xffba5b,0x92bdff][stage])),
        drift:uniform([0.67,-0.92,17][stage])
      },
      vertexShader:`
        uniform float time, drift;
        varying float alpha;
        void main(){
          vec3 p=position;
          // Negative y marks the trailing endpoint in each rain segment.
          float tail = 1.-step(0.,p.y);
          p.x=mod(p.x+52.+time*1.2,104.)-52.;
          p.y=mod(mix(p.y,-p.y-1.,tail)-drift*time,18.);
          #if RAIN
            p.y-=tail*.74;
            p.x+=tail*.055;
          #else
            p.x+=sin(time+p.z)*.84;
          #endif
          vec4 v=modelViewMatrix*vec4(p,1.);
          alpha=smoothstep(1.,9.,-v.z)*(1.-smoothstep(20.,53.,-v.z));
          #if RAIN
            alpha*=.24;
          #else
            alpha*=.57;
          #endif
          gl_PointSize=clamp(33./-v.z,1.,3.);
          gl_Position=projectionMatrix*v;
        }`,
      fragmentShader:`
        uniform vec3 color;
        varying float alpha;
        void main(){ gl_FragColor=vec4(color,alpha); }`
    });
    const effect = rain ? new T.LineSegments(geo,material) : new T.Points(geo,material);
    effect.frustumCulled=false;
    return effect;
  }

  window.createArena = (index, scene) => {
    let seed = 287318;
    const random = () => {
      seed = Math.imul(seed,1664525)+1013904223>>>0;
      return seed / 4294967296;
    };
    const root = new T.Group();
    const previous = {background:scene.background, fog:scene.fog};
    scene.add(root);
    const fog = [0xd0e9ff,0xf7a571,0x465797][index];
    scene.background = new T.Color(fog);
    scene.fog = new T.Fog(fog, 22, index===2?160:170);
    const hemi = new T.HemisphereLight([0xe4f4ff,0xffdfc6,0xadc4ff][index],
      [0x9495a2,0xa65d51,0x6b5f96][index],1.55);
    const key = new T.DirectionalLight([0xfff6e7,0xffc377,0xaadfff][index], [2.35,3.7,2.2][index]);
    const rim = new T.DirectionalLight([0xb2dcff,0x88a8ff,0xff258c][index], [1.22,1.55,3.4][index]);
    key.position.set(...[[-.5,.95,-.7],[-.4,.46,-1],[.2,.9,.3]][index]);
    rim.position.set(.68,.13,index===2?-.87:.88);
    root.add(hemi,key,rim);

    const clock = uniform(0);
    const table = noiseTable(random), noise = noiseMap(table);
    const sky = makeSky(index,noise,clock);
    sky.renderOrder=1; // Let foreground depth reject the sky under the deck.
    root.add(sky, deck(index,random,noise,clock), station(index,random), weather(index,random,clock));
    if(index!==2) root.add(mountains(index===1,true,table),mountains(index===1,false,table));

    function update(time, camera) {
      clock.value=time;
      sky.position.copy(camera.position);
    }
    function dispose() {
      root.removeFromParent();
      Object.assign(scene,previous);
      const textures = new Set();
      for(const obj of root.children) {
        if(!obj.material) continue;
        obj.geometry.dispose();
        if(obj.material.map) textures.add(obj.material.map);
        for(const {value} of Object.values(obj.material.uniforms || {})) {
          if(value?.isTexture) textures.add(value);
        }
        obj.material.dispose();
      }
      for (const t of textures) t.dispose();
    }
    return {update,dispose};
  };
})();
