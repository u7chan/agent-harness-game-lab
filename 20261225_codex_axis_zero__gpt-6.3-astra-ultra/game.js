(() => {
  'use strict';
  const {frames,view,Duel}=Axis;
  if (!view) return;
  const $=id=>document.getElementById(id);
  const maps=['アルプス基地','紅蓮峡谷','ネオン湾岸'];
  const {min,max,abs}=Math;
  let frame=0, stage=0, level=1, rival=2;
  let duel, mode='menu', dialog='', ready=0, elapsed=0, lag=0, prev=0;
  let warningTime=0, damage=0, fpsTime=0, samples=0;
  const canvas=$('world'), signal=$('signal');
  const weaponTouches=new Map(), gestures=new Map(), keys=new Set();

  function select(id,selected) {
    [...$(id).children].forEach((button,i)=>button.setAttribute('aria-pressed',i===selected));
  }
  function selectFrame(i) {
    frame=i;
    const selected=frames[i];
    $('model').textContent=selected.name;
    $('type').textContent=selected.type;
    $('armor').textContent=selected.hp;
    select('machines',i);
    view.select(i);
  }
  function selectStage(delta) {
    stage=(stage+delta+maps.length)%maps.length;
    $('stageName').firstElementChild.textContent=maps[stage];
    $('stage').style.backgroundImage='url(stage'+stage+'.webp)';
    document.querySelectorAll('.steps i').forEach((item,i)=>item.classList.toggle('on',i===stage));
  }
  [...$('machines').children].forEach((b,i)=>b.onclick=()=>selectFrame(i));
  [...$('levels').children].forEach((b,i)=>b.onclick=()=>{
    level=i;
    select('levels',level);
  });
  $('prev').onclick=()=>selectStage(-1);
  $('next').onclick=$('stageName').onclick=()=>selectStage(1);
  $('help').onclick=()=>panel('guide');
  $('launch').onclick=()=>start(false);
  $('pause').onclick=()=>{ if (!duel.destroyed) panel('pause'); };
  $('return').onclick=menu;
  $('accept').onclick=accept;
  document.querySelector('.close').onclick=accept;
  const full=$('fullscreen');
  full.hidden=!document.fullscreenEnabled;
  full.onclick=async()=>{
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {full.hidden=true;}
  };
  document.addEventListener('fullscreenchange',()=>full.setAttribute('aria-label',document.fullscreenElement?'全画面を解除':'全画面表示'));
  function setMode(state) {
    document.body.dataset.mode=mode=state;
    $('garage').hidden=mode!=='menu';
    $('hud').hidden=mode==='menu';
    $('garage').inert=$('hud').inert=!!dialog;
    $('panel').hidden=!dialog;
  }
  function menu() {
    clearInput();
    view.dispose();
    duel=null;
    dialog='';
    setMode('menu');
    selectFrame(frame);
    view.resize();
  }
  function panel(name) {
    if (dialog) return;
    dialog=name;
    clearInput();
    setMode(mode);
    const result=name==='result', help=name==='guide';
    $('panelTitle').textContent=help?'操作ガイド':result?'戦闘結果':'一時停止';
    $('accept').textContent=help?'閉じる':result?'再戦する':'戦闘に戻る';
    $('guide').hidden=result;
    $('return').hidden=help;
    $('summary').hidden=!result;
    document.querySelector('.close').hidden=result;
    if (result) {
      const win=duel.destroyed===duel.enemy;
      const summary=$('summary');
      summary.replaceChildren();
      const title=document.createElement('strong');
      title.textContent=win?'VICTORY':'DEFEAT';
      if (!win) title.style.color='var(--red)';
      const note=document.createElement('span');
      note.textContent=maps[stage]+'　/　'+$('levels').children[level].textContent+'　/　'+duel.time.toFixed(1)+' 秒';
      summary.append(title,win?'敵機大破　残り HP '+duel.player.hp:'自機大破　敵機 HP '+duel.enemy.hp,note);
    }
    $('panel').scrollTop=0;
    $('accept').focus({preventScroll:true});
  }
  function accept() {
    if (dialog==='result') return start(true);
    dialog='';
    prev=performance.now();
    setMode(mode);
  }
  function start(rematch) {
    if (mode==='loading') return;
    clearInput();
    dialog='';
    if (!rematch) rival=(frame+(Math.random()<.5?1:2))%3;
    setMode('loading');
    ready=1.3;
    elapsed=lag=warningTime=damage=samples=fpsTime=0;
    $('notice').textContent='';
    $('hitmark').textContent='';
    $('lock').hidden=true;
    $('moveHint').style.opacity=1;
    $('moveHint').innerHTML=matchMedia('(pointer:fine)').matches?'← → 回避<br>↑ ↓ 接近・後退':'左右で回避<br>上下で接近・後退';
    signal.hidden=false;
    signal.firstElementChild.textContent='READY';
    signal.lastElementChild.textContent=maps[stage]+'　 / 　'+$('levels').children[level].textContent;
    $('hud').style.visibility='hidden';
    view.dispose();
    duel=new Duel(frame,rival,level,onEvent);
    for (const unit of duel.units) {
      const block=$(unit.bot?'enemy':'player');
      block.querySelector('b').textContent=unit.frame.name;
      unit.vitals={hp:block.querySelector('output'), bars:block.querySelectorAll('i')};
    }
    view.begin(duel,stage);
    updateHUD(view.battle(0));
    $('hud').style.visibility='';
    setMode('battle');
    prev=performance.now();
  }
  function onEvent(kind,u,data) {
    if (kind==='hit') {
      if (u.bot) {
        const mark=$('hitmark');
        mark.textContent='−'+data.amount;
        mark.style.color=data.blade?'#ffcb80':'white';
        mark.getAnimations().forEach(a=>a.cancel());
        mark.animate([
          {opacity:1,transform:'translate(-50%,0) scale(1.23)'},
          {opacity:.95,transform:'translate(-50%,-12px) scale(1)',offset:.43},
          {opacity:0,transform:'translate(-50%,-27px)'}
        ],{duration:480,fill:'forwards'});
      } else damage=data.blade?.86:.52;
    }
    if (kind==='message') {
      $('notice').textContent=data;
      warningTime=elapsed+.92;
    }
    return view.event(kind,u,data);
  }
  const energy=[...$('energy').children];
  function updateHUD(lock) {
    const p=duel.player,e=duel.enemy;
    for (const u of duel.units) {
      if (u.drawnHP===u.hp) continue;
      u.drawnHP=u.hp;
      u.vitals.hp.textContent=String(u.hp).padStart(4,'0');
      for(const bar of u.vitals.bars) bar.style.transform='scaleX('+u.hp/u.frame.hp+')';
    }
    const reticle=$('lock');
    reticle.hidden=ready>0 || !!duel.destroyed;
    if (!reticle.hidden) {
      const half=lock.ring*.5;
      reticle.style.width=reticle.style.height=lock.ring+'px';
      reticle.style.transform='translate3d('+(lock.x-half)+'px,'+(lock.y-half)+'px,0)';
      const danger=e.signal || (e.dash?.kind==='blade' || (e.slash && e.slash<.43)?'blade':'');
      const close=duel.distance<=p.frame.reach+5.4;
      reticle.classList.toggle('warn',!!danger);
      $('threat').textContent=danger?(danger==='blade'?'斬撃警告':'射撃警告'):'';
      $('distance').textContent=Math.round(duel.distance*10)+' m';
      $('distance').style.color=close?'#ffbd76':'#fff';
    }
    if (warningTime && elapsed>=warningTime) {
      $('notice').textContent='';
      warningTime=0;
    }
    const sword=$('sword');
    sword.classList.toggle('reloading',p.bladeCD>0);
    sword.querySelector('em').textContent=p.bladeCD>0?p.bladeCD.toFixed(1):'';
    sword.style.setProperty('--pct',(100-100*p.bladeCD/p.frame.reload)+'%');
    $('gun').style.setProperty('--pct',max(0,100-100*p.gunCD/p.frame.interval)+'%');
    energy.forEach((i,k)=>i.style.setProperty('--pct',min(100,max(0,100*(p.charge-k)))+'%'));
    $('damage').style.opacity=damage;
    $('motion').style.opacity=p.boost;
    $('moveHint').style.opacity=duel.time<6?1:0;
  }

  // Each finger is tracked separately so a swipe also works during sustained fire.
  const active=()=>mode==='battle' && !dialog && !duel.destroyed;
  function controls() {
    const pressed=[...weaponTouches.values()];
    const trigger=keys.has('KeyK') || pressed.includes('gun');
    $('gun').classList.toggle('down',trigger);
    $('sword').classList.toggle('down',keys.has('KeyJ') || pressed.includes('sword'));
    if (duel) duel.shooting=trigger;
  }
  function clearInput() {
    keys.clear();
    gestures.clear();
    weaponTouches.clear();
    if (duel) duel.bladeBuffer=duel.gunBuffer=0;
    controls();
  }
  function attack(id) {
    if (id==='gun') duel.gunBuffer=.23;
    else duel.bladeBuffer=duel.player.dash ? .36 : .21;
  }
  for(const id of ['gun','sword']) {
    $(id).onpointerdown=e=>{
      if (!active() || e.button!==0) return;
      e.preventDefault();
      $(id).setPointerCapture(e.pointerId);
      weaponTouches.set(e.pointerId,id);
      attack(id);
      controls();
    };
    $(id).onclick=e=>{if (active() && e.detail===0) attack(id);};
  }
  canvas.onpointerdown=e=>{
    if (e.button!==0 || dialog) return;
    canvas.setPointerCapture(e.pointerId);
    gestures.set(e.pointerId,{x:e.clientX,y:e.clientY});
  };
  function move(e) {
    const origin=gestures.get(e.pointerId);
    if (!origin) return;
    const dx=e.clientX-origin.x,dy=e.clientY-origin.y;
    if (mode==='menu') {
      view.drag(dx);
      origin.x=e.clientX;
    } else if (active() && ready<=0 && max(abs(dx),abs(dy))>=min(38,innerWidth*.072)) {
      duel.evade(abs(dx)>abs(dy)?Math.sign(dx):dy<0?2:-2);
      gestures.delete(e.pointerId);
    }
  }
  canvas.onpointermove=move;
  function release(e) {
    if (e.type==='pointerup') move(e);
    gestures.delete(e.pointerId);
    if (weaponTouches.delete(e.pointerId)) controls();
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) window.addEventListener(event,release);
  const dirs={ArrowUp:2,ArrowDown:-2,ArrowLeft:-1,ArrowRight:1,KeyW:2,KeyS:-2,KeyA:-1,KeyD:1};
  addEventListener('keydown',e=>{
    if (e.repeat || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.code==='Escape') {
      if (dialog) { if (dialog!=='result') accept(); }
      else if (active()) panel('pause');
      return;
    }
    if (!active()) return;
    if (dirs[e.code] && ready<=0) {
      e.preventDefault();
      duel.evade(dirs[e.code]);
    }
    if (e.code==='KeyJ' || e.code==='KeyK') {
      keys.add(e.code);
      attack(e.code==='KeyK'?'gun':'sword');
      controls();
    }
  });
  addEventListener('keyup',e=>{if(keys.delete(e.code)) controls();});
  addEventListener('blur',clearInput);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && active()) panel('pause');
    prev=performance.now();
  });
  addEventListener('resize',view.resize);
  document.addEventListener('contextmenu',e=>e.preventDefault());
  function tick(now) {
    requestAnimationFrame(tick);
    if (dialog || document.hidden) return;
    const delta=max(0,(now-prev)/1000), dt=min(.1,delta);
    if (mode==='menu') {
      if (delta<.031) return;
      prev=now;
      view.preview(dt);
      return;
    }
    if (mode!=='battle') return;
    prev=now;
    elapsed+=dt;
    ready-=dt;
    if (ready<=0) {
      if (ready>-.43) {
        signal.firstElementChild.textContent='FIGHT';
        signal.lastElementChild.textContent='';
      } else signal.hidden=true;
      lag+=dt;
      while (lag>=1/90) {
        duel.step(1/90);
        lag-=1/90;
      }
      damage=max(0,damage-dt*2.05);
      samples++;
      fpsTime+=delta;
      if (fpsTime>2) {
        if (samples/fpsTime<37) view.adjust();
        samples=fpsTime=0;
      }
    }
    updateHUD(view.battle(dt));
    if (duel.endTime>1.95) panel('result');
  }
  selectStage(0);
  menu();
  document.fonts.ready.then(view.resize);
  requestAnimationFrame(tick);
})();
