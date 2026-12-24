// World-space combat effects. The particle pool renders in one instanced pass.
(() => {
  const T = THREE, vec = () => new T.Vector3();
  const {sin, cos, PI, random, max, min} = Math;
  const range = (a, b) => a + (b - a) * random();
  const GLOW = 0, STREAK = 1, SMOKE = 2, FIRE = 3, WAVE = 4, SHARD = 5, TRAIL = 6;

  // Seamless cloud texture shared by the exhaust dust and fireballs.
  function makeNoise() {
    const size = 128, values = new Uint8Array(size * size);
    for (let n = 4, amplitude = 126; n <= 64; n *= 2, amplitude *= .52) {
      const grid = Float32Array.from({length:n*n}, random);
      const at = (x, y) => grid[(x % n) + (y % n) * n];
      for (let i = 0; i < values.length; i++) {
        const u = i % size * n / size, v = (i / size | 0) * n / size;
        const x = u | 0, y = v | 0, fx = u-x, fy = v-y;
        values[i] += amplitude * ((at(x,y)*(1-fx) + at(x+1,y)*fx)*(1-fy)
          + (at(x,y+1)*(1-fx) + at(x+1,y+1)*fx)*fy);
      }
    }
    const tex = new T.DataTexture(values, size, size, T.RedFormat);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.minFilter = tex.magFilter = T.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  window.createEffects = scene => {
    const group = new T.Group();
    scene.add(group);
    const noise = makeNoise();
    function attach(mesh, order) {
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      group.add(mesh);
      return mesh;
    }
    const maxParticles = 512;
    const billboards = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry());
    function instance(name) {
      const buffer = new T.InstancedBufferAttribute(new Float32Array(4*maxParticles), 4);
      billboards.setAttribute(name, buffer.setUsage(T.DynamicDrawUsage));
      return buffer;
    }
    const center = instance('centerSize'), beam = instance('beamType'), tint = instance('tint');
    const sprites = attach(new T.Mesh(billboards, new T.ShaderMaterial({
      uniforms: { clouds: {value:noise} }, transparent:true,
      premultipliedAlpha:true, depthWrite:false, toneMapped:false,
      vertexShader: `
        attribute vec4 centerSize, beamType, tint;
        varying vec4 paint;
        varying vec2 coords;
        varying float kind;
        void main(){
          paint = tint;
          kind = beamType.w;
          coords = uv;
          vec4 p = modelViewMatrix * vec4(centerSize.xyz,1.);
          if (kind == 1.) {
            vec3 beam = mat3(modelViewMatrix) * beamType.xyz;
            vec2 along = normalize(beam.xy + vec2(.000001));
            p.xyz += beam * uv.x;
            p.xy += centerSize.w * (along*position.x + vec2(-along.y,along.x)*position.y);
          } else {
            p.xy += position.xy * centerSize.w;
            if (kind >= 2.) {
              float c = cos(beamType.x), s = sin(beamType.x);
              coords = mat2(c,-s,s,c) * position.xy + .5;
            }
          }
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        uniform sampler2D clouds;
        varying vec4 paint;
        varying vec2 coords;
        varying float kind;
        void main(){
          vec2 st = 2. * coords - 1.;
          float r2 = dot(st,st);
          float falloff = max(0.,1.-r2);
          float alpha, cover = .8;
          vec3 rgb = paint.rgb;
          if (kind < .5) {
            float core = exp(-22.*r2);
            alpha = falloff*falloff*(.49+core);
            rgb += core;
            cover = .52;
          } else if (kind < 1.5) {
            float t = 1.-coords.x;
            float line = max(0.,1.-abs(st.y)/(.28+.72*t));
            alpha = line*t*(.55+line);
            rgb += smoothstep(.67,1.,line)*t;
          } else {
            float n = texture2D(clouds,coords).r;
            alpha = smoothstep(.0,.8,falloff + (n-.68)*.92) * falloff;
            if (kind < 2.5) {
              rgb *= .42+n;
              cover = 1.;
            } else {
              float heat = n*.8 + falloff*.7;
              rgb = mix(rgb*.28, rgb, smoothstep(.3,.8,heat));
              rgb += vec3(.56,1.,.82) * smoothstep(.87,1.27,heat);
            }
          }
          alpha = clamp(alpha*paint.a,0.,1.);
          gl_FragColor = vec4(rgb*alpha,cover*alpha);
        }`
    })), 8);
    // Premultiplied output uses display-space colors, preserving saturation against bright sky.
    const color = new T.Color();
    let count = 0;
    function card(p, width, hex, alpha, kind = GLOW, dx = 0, dy = 0, dz = 0) {
      if (count === maxParticles) return;
      color.setHex(hex, T.LinearSRGBColorSpace);
      center.setXYZW(count, p.x, p.y, p.z, width);
      beam.setXYZW(count, dx, dy, dz, kind);
      tint.setXYZW(count++, color.r, color.g, color.b, alpha);
    }

    // All shock fronts and sword ribbons share one dynamic indexed mesh.
    const bands = new T.BufferGeometry(), capacity = 4096;
    const coords = new T.BufferAttribute(new Float32Array(capacity*3),3);
    const colors = new T.BufferAttribute(new Float32Array(capacity*4),4);
    bands.setAttribute('position',coords.setUsage(T.DynamicDrawUsage));
    bands.setAttribute('color',colors.setUsage(T.DynamicDrawUsage));
    const indices = [];
    for (let i = 0; i < capacity - 2; i += 2) indices.push(i,i+1,i+2, i+2,i+1,i+3);
    bands.setIndex(indices);
    const waves = attach(new T.Mesh(bands,new T.MeshBasicMaterial({
      vertexColors:true, transparent:true, depthWrite:false, side:T.DoubleSide, toneMapped:false, fog:false
    })), 7);
    waves.material.forceSinglePass = true;
    let vertices = 0;
    function ribbon(p, start, end, radius, width, tilt, hex, opacity, crescent) {
      const steps = crescent ? 36 : 64;
      if (vertices + steps*2 + 6 > capacity) return;
      color.setHex(hex);
      // Zero-alpha edges separate consecutive strips in the same draw.
      for (let i = -1; i <= steps+1; i++) {
        const u = min(1,max(0,i/steps)), angle = start+(end-start)*u;
        const dx = sin(angle), dz = -cos(angle);
        const scale = crescent ? Math.pow(sin(PI*u),.6) : 1;
        const y = p.y + tilt * (1 - 2 * (angle-start)/2.9);
        const alpha = i<0 || i>steps ? 0 : opacity*scale;
        for (let edge = 0; edge < 2; edge++) {
          const r = radius - edge*width*scale;
          coords.setXYZ(vertices,p.x+dx*r,y - tilt*edge*width*scale*.37,p.z+dz*r);
          colors.setXYZW(vertices++,color.r,color.g,color.b,edge ? 0 : alpha);
        }
      }
    }
    const bits = attach(new T.InstancedMesh(new T.IcosahedronGeometry(.9),
      new T.MeshStandardMaterial({metalness:.7,roughness:.45}), 48),0);
    const dummy = new T.Object3D();
    const active = [], pool = [], temp = vec(), axis = vec(), pos = vec();
    function add(kind,p,hex,size,life,opacity=1,delay=0) {
      const fx = pool.pop() || {p:vec(),v:vec()};
      fx.kind = kind; fx.p.copy(p); fx.v.set(0,0,0); fx.hex = hex;
      fx.size = size; fx.life = life; fx.opacity = opacity; fx.age = -delay;
      fx.angle = random()*PI*2;
      active.push(fx);
      return fx;
    }
    function sparks(p,hex,n,speed,bias,delay=0) {
      for (let i=0; i<n; i++) {
        const fx = add(STREAK,p,i%4 ? hex : 0xffebbc,range(.05,.14),range(.16,.53),1.75,delay);
        fx.v.randomDirection();
        if (bias) fx.v.addScaledVector(bias,-.65);
        fx.v.multiplyScalar(range(.3,1)*speed);
        fx.v.y += 2.3;
      }
    }
    function burst(kind,p,hex,direction) {
      if (kind === 'fire') {
        add(GLOW,p,hex,2,.12,1.8);
        const plume = add(FIRE,p,hex,.97,.12,1.4);
        if (direction) plume.v.copy(direction).multiplyScalar(5);
        sparks(p,hex,4,5);
      } else if (kind === 'impact' || kind === 'cut') {
        const scale = kind === 'cut' ? 1.6 : 1;
        add(GLOW,p,hex,3.6*scale,.19,1.75);
        add(FIRE,p,0xff8914,1.35*scale,.21,1.4);
        add(SMOKE,p,0x46464e,2*scale,.55,.64,.06).v.y = 2;
        sparks(p,hex,10*scale,12*scale,direction);
        sparks(p,0xff8f1e,8*scale,15*scale,direction);
      } else if (kind === 'dodge') {
        temp.copy(p); temp.y = .085;
        add(WAVE,temp,hex,4,.36,.72);
        add(GLOW,temp,hex,4.5,.19,1.7);
        sparks(temp,hex,14,9,direction);
        for (let i=0; i<9; i++) {
          const a = random()*PI*2;
          const puff = add(SMOKE,temp,0xc6cacf,range(1.3,2.6),range(.3,.6),.52);
          puff.v.set(sin(a)*6,range(.4,2),cos(a)*6);
          if (direction) puff.v.addScaledVector(direction,-4);
        }
      } else if (kind === 'destroy') {
        const origin = p.clone();
        if (origin.y < 1) origin.y += 2;
        temp.copy(origin); temp.y = .12;
        add(WAVE,temp,0xffbf66,11,.63,.96);
        add(WAVE,origin,0xffecd0,8,.36,.92);
        add(GLOW,origin,0xffce71,14,.37,2.5);
        sparks(origin,0xff9619,70,29);
        for (let i=0; i<13; i++) {
          const t = i*.045;
          temp.randomDirection().multiplyScalar(i ? range(.6,2.2) : 0).add(origin);
          add(FIRE,temp,0xff5607,i ? range(3.6,6) : 7,.62,1.6,t).v.y = 1.6;
          add(GLOW,temp,0xff5c0a,6,.38,1.2,t);
          add(SMOKE,temp,0x433e3d,range(4,7),1.56,1.26,t+.13).v.set(range(-2,2),range(2,5),range(-2,2));
          if (i%3 === 1) sparks(temp,0xffb031,11,17,null,t);
        }
        for (let i=0; i<25; i++) {
          const bit = add(SHARD,origin,0x353941,range(.1,.47),2.1,1,random()*.15);
          bit.v.randomDirection().multiplyScalar(range(4,12));
          bit.v.y = Math.abs(bit.v.y)+3;
        }
      }
    }

    const jets = [], swings = [], lastNozzle = new WeakMap();
    let jetCount = 0, swingCount = 0;
    function exhaust(mech,power,hex,dt) {
      if (power <= 0) return;
      for (const nozzle of mech.jets) {
        const j = jets[jetCount++] ||= {p:vec(),v:vec()};
        nozzle.getWorldPosition(j.p);
        j.v.set(0,0,1).transformDirection(nozzle.matrixWorld);
        j.hex = hex;
        j.power = power*range(.92,1.08);
        // Keep a short wake in world space so even sideways dodges read clearly.
        const last = lastNozzle.get(nozzle);
        if (last) {
          const travel = last.distanceTo(j.p);
          if (power>.56 && travel>dt*6 && travel<4) {
            const trail = add(TRAIL,j.p,hex,.15*power,.155,.81);
            trail.v.subVectors(last,j.p).multiplyScalar(1.8);
          }
          last.copy(j.p);
        } else lastNozzle.set(nozzle,j.p.clone());
        if (random()<dt*power*41) {
          const spark = add(STREAK,j.p,hex,range(.044,.084),range(.12,.26),1.4);
          spark.v.randomDirection().multiplyScalar(1.25).addScaledVector(j.v,range(4,12));
          spark.p.addScaledVector(j.v,power*.9);
        }
      }
    }
    function slash(origin,forward,progress,hex) {
      const s = swings[swingCount++] ||= {p:vec()};
      s.p.copy(origin); s.angle = Math.atan2(forward.x,-forward.z);
      s.t = progress; s.hex = hex;
    }
    function drawSwing(s) {
      const t = min(1,s.t*1.16), from = max(0,t-.76);
      const alpha = min(1,t*5,(1-s.t)*5);
      const start = s.angle+(from-.5)*2.9, end = s.angle+(t-.5)*2.9;
      temp.copy(s.p); temp.y -= 2.2*from;
      ribbon(temp,start,end,5,1.9,1.1,s.hex,alpha,true);
      ribbon(temp,start,end,5.03,.38,1.1,0xffffff,alpha,true);
      temp.y += .08;
      ribbon(temp,start,end,5.35,.15,1.1,s.hex,alpha*.92,true);
      temp.copy(s.p); temp.y += 1.1-2.2*t;
      temp.x += sin(end)*4.8; temp.z -= cos(end)*4.8;
      card(temp,2.3,s.hex,1.5*alpha);
      if (t<1) sparks(temp,s.hex,1,4);
    }

    function update(dt) {
      count = vertices = bits.count = 0;
      for (let i=active.length-1; i>=0; i--) {
        const f = active[i], {p,v,size,kind,hex} = f;
        f.age += dt;
        if (f.age<0) continue;
        if (f.age>=f.life) {
          pool.push(f);
          active[i] = active[active.length-1];
          active.pop();
          continue;
        }
        const t = f.age/f.life, fade = (1-t)*f.opacity;
        if (kind===TRAIL) {
          card(p,size*(1-t),hex,fade,STREAK,v.x,v.y,v.z);
          continue;
        }
        p.addScaledVector(v,dt);
        if (kind===SHARD) {
          v.y -= dt*20;
          if (p.y<.1) {p.y = .1; v.y = Math.abs(v.y)*.47; v.multiplyScalar(.77);}
          dummy.position.copy(p);
          dummy.rotation.set(f.angle+t*18,t*24,f.angle);
          dummy.scale.set(1,.52,.37).multiplyScalar(size*min(1,fade*4));
          dummy.updateMatrix();
          if (bits.count<48) {
            bits.setMatrixAt(bits.count,dummy.matrix);
            bits.setColorAt(bits.count++,color.setHex(hex).lerp(colorHot,max(0,1-t*3)));
          }
        } else if (kind===WAVE) {
          ribbon(p,0,2*PI,size*(1-(1-t)**2),.12+1.2*t,0,hex,fade,false);
        } else if (kind===STREAK) {
          v.y -= dt*15;
          if (p.y<.035) {p.y = .035; v.y = Math.abs(v.y)*.46;}
          v.multiplyScalar(Math.exp(-dt*2));
          axis.copy(v).multiplyScalar(-min(.052,f.age));
          card(p,size,hex,fade,kind,axis.x,axis.y,axis.z);
        } else if (kind===SMOKE || kind===FIRE) {
          const alpha = kind===SMOKE ? min(1,t*9)*fade : min(1,fade*1.3);
          card(p,size*(.54+.85*t),hex,alpha,kind,f.angle+.65*t);
        } else {
          card(p,size*(.84+.52*t),hex,fade);
        }
      }
      for (let i=0; i<jetCount; i++) {
        const {p,v,hex,power} = jets[i];
        const len = .14+power*2.25;
        card(p,.5+power*1.9,hex,.87+power);
        card(p,.22+power*.38,hex,1.45,STREAK,v.x*len,v.y*len,v.z*len);
        pos.copy(p).addScaledVector(v,.15*len);
        card(pos,.23+.38*power,0xf2fdff,1.6);
      }
      for (let i=0; i<swingCount; i++) drawSwing(swings[i]);
      jetCount = swingCount = 0;
      bits.visible = bits.count>0;
      if (bits.visible) bits.instanceMatrix.needsUpdate = bits.instanceColor.needsUpdate = true;
      sprites.visible = count>0;
      billboards.instanceCount = count;
      if (count) center.needsUpdate = beam.needsUpdate = tint.needsUpdate = true;
      waves.visible = vertices>0;
      if (vertices) {
        bands.setDrawRange(0,(vertices-2)*3);
        coords.needsUpdate = colors.needsUpdate = true;
      }
    }
    const colorHot = new T.Color(0xff6319);
    function dispose() {
      group.removeFromParent();
      for (const m of group.children) {
        m.geometry.dispose();
        m.material.dispose();
      }
      bits.dispose();
      noise.dispose();
    }
    return {update,burst,exhaust,slash,dispose};
  };
})();
