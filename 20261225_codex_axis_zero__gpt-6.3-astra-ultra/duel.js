// Simulation uses metres and seconds. The view runs independently of the fixed physics step.
(() => {
  'use strict';
  const V = () => new THREE.Vector3();
  const { max, min, abs, sin, PI, exp, random } = Math;
  const clamp = THREE.MathUtils.clamp;
  const frames = [
    {name:'VANGUARD', type:'標準型', hp:9600, speed:5.6, dash:8.6, charge:1.52,
      gun:222, interval:.31, blade:1490, reload:1.94, reach:10.5},
    {name:'KESTREL', type:'軽量型', hp:7800, speed:7.2, dash:10.6, charge:1.15,
      gun:154, interval:.25, blade:1370, reload:1.52, reach:12.7},
    {name:'BASTION', type:'重装型', hp:12000, speed:4.4, dash:7, charge:1.89,
      gun:403, interval:.51, blade:1710, reload:2.47, reach:8.6}
  ];
  const cpus = [
    {delay:1.22, rounds:2, lead:.22, attack:.72, evade:.09, charge:.82, speed:.77, power:.72},
    {delay:.75, rounds:3, lead:.78, attack:1, evade:.32, charge:.56, speed:.96, power:1},
    {delay:.29, rounds:4, lead:1, attack:1.28, evade:.65, charge:.38, speed:1.12, power:1.35}
  ];
  function unit(index, bot) {
    const frame=frames[index];
    return {
      index, bot, frame, hp:frame.hp, color:bot ? 0xff4933 : 0x28e0ff,
      pos:V().set(0,0,bot?-10:10), vel:V(), facing:V().set(0,0,bot?1:-1), push:V(),
      stride:0, lean:0, speed:0, hit:0, recoil:0, boost:0, charge:3,
      invulnerable:0, dash:null, slash:0, bladeCD:0, gunCD:0, lockout:0,
      range:17, manual:0, signal:'', warning:0, orbit:1
    };
  }

  class Duel {
    constructor(player, enemy, level, event) {
      this.player = unit(player,false);
      this.enemy = unit(enemy,true);
      this.units = [this.player,this.enemy];
      this.cpu = cpus[level];
      this.level = level;
      this.event = event;
      this.time = this.endTime = this.distance = 0;
      this.nextAction = 1.3;
      this.nextTurn = 1.65;
      this.dodgeTime = Infinity;
      this.rounds = 0;
      this.shooting = false;
      this.gunBuffer = this.bladeBuffer = 0;
      this.shots = [];
      this.destroyed = null;
      this.distance = 20;
    }
    evade(dir) {
      const u=this.player;
      if (this.destroyed || u.dash || u.slash || u.lockout>0) return;
      if (u.charge<1) return this.event('message',u,'ブースト回復中');
      const side=abs(dir)===1;
      // Left/right is relative to the current lock. Up/down also adjusts the
      // autopilot's preferred distance so it won't immediately undo a swipe.
      if (!side) {
        u.range=dir>0 ? 6 : 24;
        u.manual=3.6;
      }
      this.dash(u, side?'evade':'move', Math.sign(dir));
    }
    dash(u,kind,sign=1) {
      const v=u.facing.clone();
      const blade=kind==='blade', side=kind==='evade';
      if (side) v.set(-v.z,0,v.x);
      v.multiplyScalar(sign);
      const length=blade ? min(u.frame.reach,max(0,this.distance-4.5)) : u.frame.dash;
      const duration=blade ? .12 + length*.015 : .32;
      if (!blade) u.charge-=1;
      if (side) u.invulnerable=.345;
      u.dash={v,kind,length,elapsed:0,duration};
      u.boost=1;
      u.vel.setScalar(0);
      this.event('dash',u,v);
    }
    melee(u) {
      u.bladeCD=u.frame.reload;
      u.gunCD=max(u.gunCD,.48);
      this.dash(u,'blade');
      if (!u.bot) {
        u.range=6;
        u.manual=1.85;
      }
    }
    fire(u,target) {
      u.gunCD=u.frame.interval;
      u.recoil=1;
      // Spawn at the articulated muzzle, projecting the opponent's walking velocity.
      const muzzle=this.event('muzzle',u);
      const speed=u.bot ? 26+this.level*5 : 46;
      const travel=muzzle.distanceTo(target.pos)/speed;
      const aim=target.pos.clone().addScaledVector(target.vel,travel*(u.bot?this.cpu.lead:.93));
      aim.y+=2.4;
      const velocity=aim.sub(muzzle).normalize().multiplyScalar(speed);
      const shot={u,target,pos:muzzle,velocity,life:1.65};
      this.shots.push(shot);
      this.event('fire',u,shot);
      if (!u.bot && this.dodgeTime===Infinity && this.distance>11 && random()<this.cpu.evade*.46) {
        this.dodgeTime=this.time+.23-this.level*.052;
      }
    }
    hit(u,target,blade,point) {
      if (target.invulnerable>0 || this.destroyed) return false;
      const amount=Math.round(.68*(blade?u.frame.blade:u.frame.gun)*(u.bot?this.cpu.power:1));
      target.hp=max(0,target.hp-amount);
      target.hit=blade ? 1 : .56;
      if (blade) {
        target.push.addScaledVector(u.facing,18);
        target.lockout=.19;
      }
      this.event('hit',target,{amount,blade,point});
      if (target.hp===0) {
        this.destroyed=target;
        this.event('destroy',target);
      }
      return true;
    }
    think() {
      const u=this.enemy, ai=this.cpu, t=this.time;
      if (t>this.nextTurn) {
        u.orbit=random()<.8?-u.orbit:u.orbit;
        u.range=random()<.34*ai.attack ? 6 : 12+random()*10;
        this.nextTurn=t+1.3+2.2*random();
      }
      if (u.dash || u.slash || u.lockout>0) return;
      if (u.signal) {
        if (u.warning>0) return;
        if (u.signal==='blade') {
          this.melee(u);
          this.nextAction=t+ai.delay+.9;
          this.dodgeTime=Infinity;
          u.signal='';
          return;
        } else {
          this.rounds=ai.rounds;
        }
        u.signal='';
      }
      if (t>=this.dodgeTime) {
        this.dodgeTime=Infinity;
        if (u.charge>=1 && (!this.rounds || this.level===2) && u.pos.length()<32) {
          this.dash(u,'evade',u.orbit);
          return;
        }
      }
      if (this.rounds) {
        if (u.gunCD<=0) {
          this.fire(u,this.player);
          if (--this.rounds===0) this.nextAction=t+ai.delay+random()*.34;
        }
      } else if (t>=this.nextAction) {
        const close=this.distance<u.frame.reach+5 && u.bladeCD<=0;
        const blade=close && (this.distance<8 || random()<.52*ai.attack);
        u.signal=blade?'blade':'fire';
        u.warning=ai.charge*(blade?1.2:1);
      }
    }
    walk(u,dt) {
      const {pos,facing:f}=u;
      u.charge=min(3,u.charge+dt/u.frame.charge);
      for (const timer of ['invulnerable','bladeCD','gunCD','lockout','warning','manual']) {
        u[timer]=max(0,u[timer]-dt);
      }
      u.recoil=max(0,u.recoil-dt*5.4);
      u.hit=max(0,u.hit-dt*5);
      u.boost=max(0,u.boost-dt*4);
      const dash=u.dash;
      if (dash) {
        const x=dash.elapsed/dash.duration;
        dash.elapsed=min(dash.duration,dash.elapsed+dt);
        const advance=dash.length*(sin(PI*.5*dash.elapsed/dash.duration)-sin(PI*.5*x));
        pos.addScaledVector(dash.v,advance);
        u.boost=1;
        const lateral=f.x*dash.v.z-f.z*dash.v.x;
        u.lean+=(lateral-u.lean)*min(1,18*dt);
        if (dash.elapsed>=dash.duration || (dash.kind==='blade' && this.distance<4.6)) {
          if (dash.kind==='blade') u.slash=.001;
          u.dash=null;
        }
      } else {
        if (!u.bot && !u.manual) u.range=17;
        const forward=clamp((this.distance-u.range)*.24,-1,1);
        const side=u.bot?.71*u.orbit:.45*sin(this.time*1.19);
        const speed=u.frame.speed*(u.bot?this.cpu.speed:1)*(u.slash?.15:u.signal?.32:1);
        const pull=clamp((pos.length()-24)*.056,0,.95);
        const dx=(f.x*forward-f.z*side-pos.x*pull/36)*speed;
        const dz=(f.z*forward+f.x*side-pos.z*pull/36)*speed;
        const blend=1-exp(-dt*5.3);
        u.vel.x+=(dx-u.vel.x)*blend;
        u.vel.z+=(dz-u.vel.z)*blend;
        pos.addScaledVector(u.vel,dt);
        u.lean+=(side*.46-u.lean)*blend;
      }
      pos.addScaledVector(u.push,dt);
      pos.y=0;
      pos.clampLength(0,36);
      u.push.multiplyScalar(exp(-dt*5));
      u.speed=clamp(u.vel.length()/u.frame.speed,0,1);
      u.stride+=dt*(u.speed*5.6+1.2);
    }
    step(dt) {
      if (this.destroyed) { this.endTime+=dt; return; }
      this.time+=dt;
      const p=this.player, e=this.enemy;
      this.think();
      if (!p.dash && !p.slash && !p.lockout) {
        if (this.bladeBuffer>0 && !p.bladeCD) {
          this.melee(p);
          this.bladeBuffer=0;
          if (e.charge>=1 && random()<this.cpu.evade) this.dodgeTime=this.time+.21;
        } else if ((this.shooting || this.gunBuffer>0) && !p.gunCD) {
          this.fire(p,e);
          this.gunBuffer=0;
        }
      }
      this.bladeBuffer-=dt;
      this.gunBuffer-=dt;
      for (const u of this.units) this.walk(u,dt);
      this.distance=p.pos.distanceTo(e.pos);
      if (this.distance<4.2) {
        const overlap=(4.2-this.distance)*.5;
        p.pos.addScaledVector(p.facing,-overlap).clampLength(0,36);
        e.pos.addScaledVector(e.facing,-overlap).clampLength(0,36);
        this.distance=p.pos.distanceTo(e.pos);
      }
      p.facing.subVectors(e.pos,p.pos).normalize();
      e.facing.copy(p.facing).negate();
      for (const u of this.units) {
        if (!u.slash) continue;
        const last=u.slash;
        u.slash+=dt/.36;
        if (last<.43 && u.slash>=.43) {
          const other=u.bot?p:e;
          if (this.distance<6.9) this.hit(u,other,true,other.pos.clone().setY(2.4));
          else if (!u.bot) this.event('message',u,'射程外　↑ で接近');
        }
        if (u.slash>=1) u.slash=0;
      }
      for (let i=this.shots.length-1;i>=0;i--) {
        const shot=this.shots[i];
        shot.pos.addScaledVector(shot.velocity,dt);
        shot.life-=dt;
        const {target,pos}=shot;
        const r=shot.u.bot?1.18:1.36;
        const near=(pos.x-target.pos.x)**2+(pos.z-target.pos.z)**2<r*r;
        if (near && pos.y>.2 && pos.y<4.5 && this.hit(shot.u,target,false,pos) || shot.life<=0) {
          this.event('remove',shot.u,shot);
          this.shots.splice(i,1);
        }
      }
    }
  }
  window.Axis={frames,Duel};
})();
