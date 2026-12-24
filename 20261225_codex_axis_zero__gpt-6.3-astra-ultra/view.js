(() => {
  'use strict';
  const T=THREE, V=(x,y,z)=>new T.Vector3(x,y,z);
  const {min,max,exp,sin,cos,random,PI}=Math;
  const {clamp,lerp}=T.MathUtils;
  const canvas=document.querySelector('#world');
  let renderer;
  try {
    renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  } catch {
    document.querySelector('#fallback').hidden=false;
    return;
  }
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const camera=new T.PerspectiveCamera(32,1,.16,460);
  let w=1,h=1,scale=1;
  const hangar=new T.Scene();
  const heroes=[], rivals=[];
  let hero, index, angle=0, goal=0, elapsed=0, fade=1;
  const tmp=V(), axis=V(), up=V(0,1,0);
  const getMech=(i,bot=false)=>{
    const list=bot?rivals:heroes;
    return list[i] ||= createMech(i,bot);
  };

  // A small, local studio reflection map for exposed steel and glossy edge highlights.
  function environment() {
    const c=document.createElement('canvas');
    c.width=512; c.height=256;
    const g=c.getContext('2d');
    const sky=g.createLinearGradient(0,0,0,256);
    for (const [p,color] of [[0,'#344866'],[.31,'#a8bed8'],[.48,'#66849a'],[.51,'#1e2b39'],[1,'#0e1220']])
      sky.addColorStop(p,color);
    g.fillStyle=sky;
    g.fillRect(0,0,512,256);
    g.fillStyle='#fff';
    for (let i=0;i<4;i++) g.fillRect(i*128+30,42,64,9);
    g.fillRect(330,57,130,66);
    g.fillStyle='#253349';
    for(let i=0;i<16;i++) g.fillRect(32*i,81,7,80);
    const t=new T.CanvasTexture(c);
    t.colorSpace=T.SRGBColorSpace;
    t.mapping=T.EquirectangularReflectionMapping;
    return t;
  }
  const env=environment();
  hangar.environment=env;
  function light(x,y,z,col,power) {
    const l=new T.DirectionalLight(col,power);
    l.position.set(x,y,z);
    hangar.add(l);
    return l;
  }
  hangar.add(new T.HemisphereLight(0xeef6ff,0x77869f,.74));
  const key=light(3,7,-4,0xfff5eb,2.45);
  key.castShadow=true;
  Object.assign(key.shadow.camera,{left:-4,right:4,top:6,bottom:-2,near:.4,far:19});
  key.shadow.mapSize.set(1024,1024);
  key.shadow.normalBias=.014;
  key.shadow.bias=-.0003;
  light(-5,3,4,0xafdfff,4.6);
  light(-4,1,-5,0xadcefb,.67);
  const floor=new T.Mesh(new T.PlaneGeometry(18,18),
    new T.ShadowMaterial({color:0x000916,opacity:.49,depthWrite:false}));
  floor.rotation.x=-PI/2;
  floor.receiveShadow=true;
  hangar.add(floor);

  function radialTexture() {
    const c=document.createElement('canvas');
    c.width=c.height=128;
    const g=c.getContext('2d');
    const fill=g.createRadialGradient(64,64,0,64,64,64);
    fill.addColorStop(0,'#ffffffff');
    fill.addColorStop(.46,'#ffffffab');
    fill.addColorStop(.8,'#ffffff35');
    fill.addColorStop(1,'#ffffff00');
    g.fillStyle=fill;
    g.fillRect(0,0,128,128);
    return new T.CanvasTexture(c);
  }
  const soft=radialTexture();
  function shadow(scene) {
    const m=new T.Mesh(new T.PlaneGeometry(5.5,3.35), new T.MeshBasicMaterial({
      map:soft,color:0x000514,transparent:true,opacity:.82,depthWrite:false
    }));
    m.rotation.x=-PI/2;
    m.position.y=.026;
    scene.add(m);
    return m;
  }
  const contact=shadow(hangar);
  const motes=new T.BufferGeometry();
  const points=Float32Array.from({length:210*3},()=>random()*11-5.5);
  motes.setAttribute('position',new T.BufferAttribute(points,3));
  const dust=new T.Points(motes,new T.PointsMaterial({
    map:soft,color:0xf9fafa,size:.058,transparent:true,opacity:.66,
    blending:T.AdditiveBlending,depthWrite:false
  }));
  hangar.add(dust);
  function select(i) {
    if (hero) hero.root.removeFromParent();
    index=i;
    hero=getMech(i);
    hero.root.visible=true;
    hero.root.position.set(0,0,0);
    hangar.add(hero.root);
    goal=0;
    angle=-.25;
    fade=0;
    resize();
  }
  let centerX,centerY,room;
  function resize(battle=false,quality=1) {
    w=canvas.clientWidth;
    h=canvas.clientHeight;
    const cap=battle?1550000:2500000;
    scale=min(devicePixelRatio,2,Math.sqrt(cap/(w*h)))*quality;
    renderer.setSize(Math.round(w*scale),Math.round(h*scale),false);
    camera.clearViewOffset();
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    if (!battle) {
      const portrait=matchMedia('(max-aspect-ratio:11/10)').matches;
      const limit=document.querySelector('.machine').getBoundingClientRect().top;
      const start=document.querySelector('header').getBoundingClientRect().bottom;
      const sideCenter=index===1 ? .67 : lerp(.728,.685,clamp((w/h-1.27)*2,0,1));
      centerX=w*(portrait ? (index===1 ? .47 : .53) : sideCenter);
      centerY=portrait ? (start+limit)*.5 : h*.515;
      room=portrait ? min(w*(index===1 ? .86 : 1.02),(limit-start)*.95) : min(h*.805,w*(index===1 ? .49 : .548));
    }
  }
  function preview(dt) {
    elapsed+=dt;
    fade=min(1,fade+dt*3.4);
    angle+=(goal-angle)*(1-exp(-dt*12));
    hero.pose({menu:true,time:elapsed});
    hero.root.rotation.y=angle+.05*sin(elapsed*.6);
    hero.root.position.y=.1*(1-fade);
    contact.rotation.z=hero.root.rotation.y;
    const height=[4.64,4.73,5.42][index];
    const d=(height*.5/Math.tan(16*PI/180))*h/max(1,room);
    const focus=height*.49;
    camera.position.set(-d*.4,focus-.91,d*-.916);
    camera.lookAt(0,focus,0);
    camera.fov=32+(1-fade)*1.5;
    camera.setViewOffset(w,h,w*.5-centerX,h*.5-centerY,w,h);
    dust.position.y=sin(elapsed*.27)+1;
    dust.rotation.y=elapsed*.075;
    renderer.render(hangar,camera);
  }

  let duel, arena, scene, fx, shotPool, shake=0, kick=0, quality=1, lastBoost=0;
  function begin(match,stage) {
    duel=match;
    scene=new T.Scene();
    scene.environment=env;
    arena=createArena(stage,scene);
    fx=createEffects(scene);
    shotPool=[];
    renderer.shadowMap.enabled=false;
    for(const u of duel.units) {
      const mech=getMech(u.index,u.bot);
      u.mech=mech;
      mech.root.visible=true;
      scene.add(mech.root);
      u.shadow=shadow(scene);
      u.shadow.material.opacity=.66;
      pose(u);
    }
    quality=1;
    resize(true);
    shake=kick=lastBoost=0;
    chase(0,true);
  }
  function dispose() {
    if (!scene) return;
    for(const u of duel.units) {
      u.shadow.geometry.dispose();
      u.shadow.material.dispose();
      u.mech.root.removeFromParent();
    }
    for (const shot of shotPool) {
      shot.traverse(m=>{
        if (m.isMesh) m.geometry.dispose();
        if(m.material) m.material.dispose();
      });
    }
    arena.dispose();
    fx.dispose();
    arena=fx=scene=duel=shotPool=null;
    renderer.shadowMap.enabled=true;
  }
  function pose(u) {
    const mech=u.mech, dead=duel.destroyed===u;
    mech.root.position.copy(u.pos);
    if (!dead) mech.root.position.y=u.boost*.32;
    mech.root.rotation.y=Math.atan2(-u.facing.x,-u.facing.z);
    mech.pose({time:duel.time,facing:u.facing,vel:u.vel,speed:u.speed,stride:u.stride,lean:u.lean,
      boost:u.boost,slash:u.slash,recoil:u.recoil,hit:u.hit,dead:dead?min(1,duel.endTime*4):0});
    u.shadow.position.x=u.pos.x;
    u.shadow.position.z=u.pos.z;
    u.shadow.rotation.z=mech.root.rotation.y;
    u.shadow.visible=mech.root.visible=!dead || duel.endTime<.23;
  }
  function projectile(shot) {
    const {u}=shot;
    let group=shotPool.find(g=>!g.visible && g.userData.bot===u.bot);
    if (!group) {
      group=new T.Group();
      group.userData.bot=u.bot;
      const bolt=new T.Mesh(new T.CylinderGeometry(.075,.021,3.25,6),new T.MeshBasicMaterial({color:0xffffeb}));
      bolt.position.y=-1.49;
      group.add(bolt);
      const shell=new T.Mesh(new T.CylinderGeometry(.164,.04,3.54,6),new T.MeshBasicMaterial({
        color:u.color,transparent:true,opacity:.89,depthWrite:false,blending:T.AdditiveBlending
      }));
      shell.position.y=-1.57;
      group.add(shell);
      const spark=new T.Sprite(new T.SpriteMaterial({map:soft,color:u.color,transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
      spark.scale.setScalar(1.48);
      group.add(spark);
      scene.add(group);
      shotPool.push(group);
    }
    group.visible=true;
    group.quaternion.setFromUnitVectors(up,tmp.copy(shot.velocity).normalize());
    shot.object=group;
  }
  function event(kind,u,data) {
    switch(kind) {
      case 'muzzle': return u.mech.muzzle.getWorldPosition(V());
      case 'fire':
        if (!u.bot) kick=.053;
        projectile(data);
        fx.burst('fire',data.pos,u.color,u.facing);
        break;
      case 'remove': data.object.visible=false; break;
      case 'hit':
        fx.burst(data.blade?'cut':'impact',data.point,u.bot?0xff9856:0xff732c,axis.copy(u.facing).negate());
        shake=max(shake,data.blade?.175:u.bot?.015:.094);
        break;
      case 'destroy':
        fx.burst('destroy',tmp.copy(u.pos).setY(2),0xff8c1a,u.facing);
        shake=.31;
        break;
      case 'dash': fx.burst('dodge',u.pos,u.color,data); break;
    }
  }

  // A damped second-order chase camera. Keep its target leash shorter on
  // narrow screens. Move to the side for melee so the rival stays visible.
  const anchor=V(), velocity=V(), forward=V(), right=V(), look=V(), accel=V();
  const projected=V();
  function chase(dt,snap=false) {
    const p=duel.player, e=duel.enemy, ratio=w/h, d=duel.distance;
    const close=1-clamp((d-4)/12,0,1);
    const portrait=clamp((1.04-ratio)*1.9,0,1);
    if (snap) {
      anchor.copy(p.pos);
      velocity.setScalar(0);
      forward.copy(p.facing);
    }
    const parts=max(1,Math.ceil(dt*100)), step=dt/parts;
    for (let i=0;i<parts;i++) {
      accel.subVectors(p.pos,anchor).multiplyScalar(245).addScaledVector(velocity,-24);
      velocity.addScaledVector(accel,step);
      anchor.addScaledVector(velocity,step);
    }
    tmp.subVectors(anchor,p.pos).clampLength(0,lerp(2.8,1.35,portrait));
    anchor.copy(p.pos).add(tmp);
    forward.lerp(p.facing,1-exp(-dt*12)).normalize();
    right.set(-forward.z,0,forward.x);
    const shoulder=lerp(3.6,1.25,portrait)+close*lerp(3.2,2.5,portrait);
    const back=8.45+2.18*portrait-close*1.75;
    const height=6.34+.61*portrait+close*1.66;
    camera.position.copy(anchor).addScaledVector(forward,-back).addScaledVector(right,shoulder);
    camera.position.y=height;
    lastBoost+=(p.boost-lastBoost)*(1-exp(-dt*9));
    camera.fov=51+lastBoost*5+close*1.5;
    look.copy(p.pos).lerp(e.pos,.68-close*.13);
    look.y=2.32;
    camera.lookAt(look);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // Aim both subjects inside the HUD by centering their projected midpoint.
    const y1=projected.copy(p.pos).setY(2.3).project(camera).y;
    const y2=projected.copy(e.pos).setY(2.3).project(camera).y;
    const tilt=(.5*(y1+y2)+.005)*Math.tan(PI*camera.fov/360);
    camera.rotateX(tilt*.92+kick*.055);
    camera.rotateZ(-p.lean*.026*lastBoost);
    if (shake>.001) {
      camera.position.addScaledVector(right,shake*(random()-.5));
      camera.position.y+=shake*(random()-.5);
      shake*=exp(-dt*7);
    }
    kick*=exp(-dt*17);
    camera.updateMatrixWorld();
  }
  function battle(dt) {
    chase(dt);
    const end=duel.destroyed;
    for(const u of duel.units) {
      pose(u);
      if (end) continue;
      const power=.065+u.speed*.17+.81*u.boost;
      fx.exhaust(u.mech,power,u.color,dt);
      if (u.slash) fx.slash(tmp.copy(u.pos).setY(2.44),u.facing,u.slash,u.color);
    }
    for(const shot of duel.shots) {
      shot.object.position.copy(shot.pos);
      shot.object.visible=!end;
    }
    fx.update(dt);
    arena.update(duel.time+duel.endTime,camera);
    renderer.render(scene,camera);
    const e=duel.enemy;
    projected.copy(e.pos).setY(2.35).project(camera);
    const range=e.pos.distanceTo(camera.position);
    const ring=clamp(h*5.15/range,60,h*.35);
    return {x:(projected.x+1)*w*.5,y:(1-projected.y)*h*.5,ring};
  }
  function adjust() {
    if (quality>.68 && scale>.85) {
      quality-=.12;
      resize(true,quality);
    }
  }
  window.Axis.view={
    select,preview,begin,battle,dispose,event,adjust,
    drag:dx=>goal+=dx*.012,resize:()=>resize(!!scene,scene?quality:1)
  };
})();
