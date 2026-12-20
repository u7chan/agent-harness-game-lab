'use strict';
const $=s=>document.querySelector(s),canvas=$('canvas'),c=canvas.getContext('2d');
const {hypot,cos,sin,PI,abs,round,max,min}=Math;
const distance=(a,b)=>hypot(b.x-a.x,b.y-a.y);
function actor(id,x,y){
 return {id,x,y,vx:0,vy:0,level:1,xp:0,score:0,side:id?-1:1,cd:0,dash:0,flash:0,swing:0,shield:0,air:0,fall:0,hp:id%2?3:2}
}
function initial(){
 return {time:0,players:[actor(0,-28,43),actor(1,28,-43)],mobs:Array.from({length:6},(_,i)=>actor(i+2,66*cos(i*PI/3),73*sin(i*PI/3))),fx:[],winner:null}
}
let game=initial(),mode='title';
function ai(s,a,b){
 const prey=s.mobs.filter(m=>!m.wait).sort((m,n)=>distance(a,m)-distance(a,n))[0];
 const target=s.time>=30?b:prey||{x:0,y:0};
 const d=distance(a,target);
 return {x:d>14?(target.x-a.x)*.73/d:0,y:d>14?(target.y-a.y)*.73/d:0,hit:d<23,dash:s.time>31&&d<26&&sin(s.time*3)>.6}
}
function edge(a){return max(abs(a.x)/87,abs(a.y)/99,(abs(a.x)+abs(a.y))/148)}
function contain(a){
 const k=edge(a);
 if(k>1){a.x/=k;a.y/=k;a.vx=a.vy=0}
}
function advance(state,input,dt){
 const s=structuredClone(state),p=s.players;
 s.time+=dt;
 s.fx=s.fx.filter(f=>(f.life-=dt)>0);
 function burst(a,color,n){
 for(let j=0;j<n;j++)s.fx.push({x:a.x,y:a.y,angle:j*2*PI/n,life:.45,color})
 }
 if(state.time<30&&s.time>=30)for(let j=0;j<20;j++)burst({x:88*cos(j*PI/10),y:100*sin(j*PI/10)},'#88ffff',7);
 for(const a of p){
 const b=p[1-a.id];
 for(const key of ['cd','dash','flash','swing','shield'])a[key]=max(0,a[key]-dt);
 if(a.fall>0){
 a.fall-=dt;
 if(a.fall<=0)Object.assign(a,{air:1.25,x:0,y:0,vx:0,vy:0,shield:3.25});
 continue
 }
 if(a.air>0){a.air-=dt;continue}
 const u=a.id?ai(s,a,b):input;
 const speed=a.id?47:59;
 if(abs(u.x)>.05)a.side=Math.sign(u.x);
 const stunned=hypot(a.vx,a.vy)>80;
 const dash=u.dash&&!a.dash&&!stunned;
 if(dash){
 a.dash=a.id?3:1.65;
 const l=hypot(u.x,u.y);
 a.vx=l?u.x*124/l:a.side*124;a.vy=l?u.y*124/l:0;
 burst(a,'#fff5bd',8)
 }
 if(dash||(u.hit&&!a.cd&&!stunned)){
 a.cd=a.id?.57:.33;a.swing=.18;
 for(const m of [...s.mobs,b]){
 if(m.wait||m.air>0||m.fall>0||m.shield>0||m===b&&s.time<30)continue;
 const d=distance(a,m);
 if(d>(dash?36:26))continue;
 const dx=d?(m.x-a.x)/d:a.side,dy=d?(m.y-a.y)/d:0;
 a.side=dx<0?-1:1;m.flash=.15;burst(m,'#fff197',8);
 if(m===b){
 const force=(dash?480:205)*(1+.13*(a.level-1))*(a.id?.84:1);
 m.vx=dx*force;m.vy=dy*force;
 }else{
 m.hp-=dash?3:1+Math.floor(a.level/3);
 m.x+=dx*4;m.y+=dy*4;contain(m);
 if(m.hp<=0){m.wait=2.6;if(++a.xp%2===0&&a.level<8)a.level++}
 }
 }
 }
 a.x+=(a.vx+(stunned?0:u.x*speed))*dt;a.y+=(a.vy+(stunned?0:u.y*speed))*dt;
 a.vx*=Math.exp(-6*dt);a.vy*=Math.exp(-6*dt);
 if(s.time<30)contain(a);
 else if(edge(a)>1.06){
 a.fall=.55;burst(a,'white',12);
 if(++b.score>=3)s.winner=b.id;
 }
 }
 for(const m of s.mobs){
 if(m.wait>0){
 m.wait-=dt;
 if(m.wait<=0)Object.assign(m,actor(m.id,67*cos(s.time+m.id),78*sin(s.time+m.id)),{wait:0});
 continue
 }
 m.flash=max(0,m.flash-dt);m.cd=max(0,m.cd-dt);
 const a=distance(m,p[0])<distance(m,p[1])?p[0]:p[1],d=distance(a,m);
 if(a.air>0||a.fall>0)continue;
 if(d>11){
 const v=(m.id%2?15:10)*dt/d;
 m.x+=(a.x-m.x)*v;m.y+=(a.y-m.y)*v;contain(m)
 }else if(!a.shield&&!m.cd){
 m.cd=1.6;a.flash=.1;
 a.vx+=(a.x-m.x)*7;a.vy+=(a.y-m.y)*7;
 }
 }
 return s
}
let scale,W,H;
function resize(){
 const r=devicePixelRatio;
 scale=max(1,Math.floor(min(innerWidth*r/206,innerHeight*r/350)));
 W=canvas.width=Math.ceil(innerWidth*r/scale);H=canvas.height=Math.ceil(innerHeight*r/scale);
 canvas.style.width=W*scale/r+'px';canvas.style.height=H*scale/r+'px';
 draw()
}
function box(x,y,w,h,color){c.fillStyle=color;c.fillRect(round(x),round(y),round(w),round(h))}
function line(x,y,X,Y,color){
 const n=max(1,abs(X-x),abs(Y-y));
 for(let i=0;i<=n;i++)box(x+(X-x)*i/n,y+(Y-y)*i/n,1,1,color)
}
function oval(x,y,w,h,color){
 for(let j=-h;j<=h;j++){let l=round(w*Math.sqrt(1-j*j/h/h));box(x-l,y+j,l*2+1,1,color)}
}
function ring(x,y,w,h,color){
 for(let i=0;i<300;i++)box(x+w*cos(i*.021),y+h*sin(i*.021),1,1,color)
}
const ink='#191942',white='#fffde7',gold='#ffd65a',blue='#2461ff',red='#ed364e';
const knight=[
'     kkccck    ','    kchhckck   ','    kckkkk     ','   kwwwwssk    ','  kwsswssssk   ','  kwsswsssskk  ','  ksswwwwwwwk  ','  ksskkwkwkwk  ','  ksskkwkwkwk  ','   ksswwwwwk   ',' kcckccccck  kw','kchkswwsssk kwk','kcksskg gksskgk ','kckskggggkkskk ','kkcksskkssk    ','  kkkk kkkk    '];
const slime=['   kkkkk   ','  khhhggk  ',' khwgggggk ','khggkgkg gk','kgggkgkgggk','kgggggggggk',' kdddddddk ','  kkkkkkk  '];
const goblin=['    kkkkk    ','k  khhhggk  k','kgkgggggggkgk',' kggkkgkkggk ','  kgwkgkwgk  ','   kggdggk   ','  kkbwwwbkk  ',' kgkbbgbbkgk ','  kkbbbbbkk  ','   kgkkkgk   ','  kkk   kkk  '];
function sprite(a,m){
 const x=round(a.x),y=round(a.y),t=game.time;
 if(a.wait>0)return;
 c.save();c.translate(x,y);
 if(a.fall>0){c.translate(0,round(30*(.55-a.fall)));c.scale(a.fall/.55,a.fall/.55)}
 oval(0,1,8,2,'#58224c55');
 if(a.air>0){
 ring(0,0,21,10,gold);ring(0,0,18,8,white);
 for(let i=0;i<6;i++)line(18*cos(i*PI/3),8*sin(i*PI/3),18*cos((i+2)*PI/3),8*sin((i+2)*PI/3),gold)
 c.translate(0,-round(45*a.air));
 for(let i=-1;i<=1;i++){line(i*16,-26,0,-8,ink);oval(i*10,-27,6,6,i?red:white)}
 }
 if(a.shield>0){oval(0,-8,14,14,'#62faff66');ring(0,-8,14,14,white)}
 if(a.side<0)c.scale(-1,1);
 if(a.swing>0)for(let i=-1.6;i<1.6;i+=.04)box(20*cos(i),-8+17*sin(i),3,2,i>0?gold:white);
 const rows=m?(a.id%2?goblin:slime):knight;
 const colors={k:ink,w:white,s:'#95abd1',h:m?'#e1ff85':'#72cef8',g:m?'#80da37':gold,d:'#298853',b:'#a04a27',c:a.id?red:blue};
 rows.forEach((row,j)=>[...row].forEach((v,i)=>{if(colors[v])box(i-Math.floor(row.length/2),j-rows.length-round(sin(t*8+a.id)*.6),1,1,a.flash>0?white:colors[v])}));
 if(!m){box(-3,-22,7,1,ink);box(-2,-21,5,1,colors.c);box(-1,-20,3,1,colors.c);box(0,-19,1,1,colors.c)}
 c.restore()
}
function draw(){
 c.setTransform(1,0,0,1,Math.floor(W/2),Math.floor(H*.47));
 const sky=c.createLinearGradient(0,-H/2,0,H/2);sky.addColorStop(0,'#2385dc');sky.addColorStop(.6,'#47d7ff');sky.addColorStop(1,'#b4f5ff');
 box(-W,-H,W*2,H*2,sky);
 for(let i=0;i<W*H/3200;i++){
 let x=(i*137+game.time*2)%(W+80)-W/2-40,y=(i*83)%H-H*.47;
 oval(x,y,34,8,'#b6eaff');oval(x,y-4,31,7,white);oval(x-7,y-10,14,11,white);oval(x+9,y-7,11,9,white)
 }
 for(let y=-101;y<=101;y++){
 let w=min(90,151-abs(y));
 box(-w,y,w*2,24,'#373064');box(-w,y,w*2,15,'#774876');box(-w,y,w*2,8,'#bc735d')
 }
 for(let y=-101;y<=101;y++){
 let w=min(90,151-abs(y));
 box(-w,y,w*2,1,'#ffdf91');
 w-=4;
 box(-w,y,w*2,1,y%14===0?'#c58662':y%14===1?'#ffe2a6':'#efb77c');
 for(let x=-w;x<w;x++)if((x+Math.floor(y/14)*11)%22===0||((x*17+y*53)%113===0))box(x,y,1,1,'#d79869')
 }
 for(let i=0;i<80;i++){
 let x=86*cos(i*2.4),y=98*sin(i*2.4),k=edge({x,y});
 x/=k;y/=k;
 oval(x,y,3,2,'#599635');box(x,y-2,3,2,'#a1d743');if(i%3===0)box(x,y-2,2,2,white)
 }
 ring(0,0,30,25,'#d89664');ring(0,0,27,22,'#ffdb95');
 const corners=[[-50,-101],[50,-101],[90,-61],[90,61],[50,101],[-50,101],[-90,61],[-90,-61]];
 if(game.time<30)corners.forEach(([x,y],i)=>{
 const [X,Y]=corners[(i+1)%8];
 for(let h=0;h<12;h++)line(x,y-h,X,Y-h,h%5?'#3feaff80':white);
 for(let j=1;j<4;j++){let u=x+(X-x)*j/4,v=y+(Y-y)*j/4-6;ring(u,v,3,5,white)}
 box(x-4,y-15,9,18,ink);box(x-3,y-14,7,16,'#b17354');box(x-3,y-14,5,14,'#ffe49f');oval(x,y-10,2,4,'#109ce6');box(x,y-12,1,4,white)
 });
 [...game.mobs,...game.players].sort((a,b)=>a.y-b.y).forEach(a=>sprite(a,a.id>=2));
 for(const f of game.fx){let r=(.45-f.life)*55;box(f.x+cos(f.angle)*r,f.y+sin(f.angle)*r-9,2,2,f.color)}
 if(stick){const u=devicePixelRatio/scale,x=stick.x*u-W/2,y=stick.y*u-H*.47;oval(x,y,23,23,'#11224f66');ring(x,y,23,23,white);oval(x+stick.dx*16,y+stick.dy*16,10,10,'#ffffffbb')}
 const [a,b]=game.players;
 $('#stats').textContent='Lv.'+a.level+'    '+(game.time<30?'柵解除まで '+Math.ceil(30-game.time)+'秒':game.time<32?'柵崩壊！':'場外戦')+'    青 '+a.score+' − '+b.score+' 赤';
 $('#dash').style.opacity=a.dash?.55:1
}
let stick=null,audio,last=0;
const keys=new Set(),touches=new Map(),queued=new Set();
function reset(){stick=null;keys.clear();touches.clear();queued.clear()}
function controls(){
 let x=stick?.dx||0,y=stick?.dy||0;
 x+=Number(keys.has('ArrowRight')||keys.has('KeyD'))-Number(keys.has('ArrowLeft')||keys.has('KeyA'));
 y+=Number(keys.has('ArrowDown')||keys.has('KeyS'))-Number(keys.has('ArrowUp')||keys.has('KeyW'));
 const n=max(1,hypot(x,y)),held=[...touches.values()];
 const result={x:x/n,y:y/n,hit:held.includes('hit')||keys.has('Space')||queued.has('hit'),dash:queued.has('dash')};
 queued.clear();return result
}
for(const type of ['gesturestart','gesturechange','gestureend','contextmenu'])document.addEventListener(type,e=>e.preventDefault(),{passive:false});
for(const el of [canvas,$('#hit'),$('#dash')]){
 for(const type of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture'])el.addEventListener(type,e=>{
 e.preventDefault();
 if(mode!=='play')return;
 const id=e.pointerId;
 if(type==='pointerdown'){
 el.setPointerCapture(id);
 if(el===canvas){if(!stick)stick={id,x:e.clientX,y:e.clientY,dx:0,dy:0}}
 else{touches.set(id,el.id);queued.add(el.id)}
 }else if(type==='pointermove'){
 if(stick?.id===id){const x=e.clientX-stick.x,y=e.clientY-stick.y,n=max(34,hypot(x,y));stick.dx=x/n;stick.dy=y/n}
 }else{if(stick?.id===id)stick=null;touches.delete(id)}
 })
}
window.addEventListener('keydown',e=>{
 if(mode!=='play')return;
 e.preventDefault();keys.add(e.code);
 if(!e.repeat&&['ShiftLeft','ShiftRight','KeyX'].includes(e.code))queued.add('dash');
 if(e.code==='Escape')pause()
});
window.addEventListener('keyup',e=>keys.delete(e.code));
function tone(freq){
 if(!audio)return;
 const o=audio.createOscillator(),g=audio.createGain();o.type='square';o.frequency.value=freq;
 g.gain.value=.035;g.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+.15);
 o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+.16)
}
function menu(result){
 reset();mode=result?'end':'pause';
 $('#screen').hidden=false;$('#actions').hidden=true;$('#hud').hidden=true;
 $('h2').textContent=result?(game.winner===0?'勝利！':'敗北…'):'一時停止';
 $('p').textContent='青 '+game.players[0].score+'  −  '+game.players[1].score+' 赤';
 $('#start').textContent=result?'もう一度':'▶　つづける'
}
function pause(){if(mode==='play')menu(false)}
$('#pause').onclick=pause;
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
$('#start').onclick=()=>{
 if(window.AudioContext){audio??=new AudioContext();audio.resume();tone(550)}
 if(mode!=='pause')game=initial();
 mode='play';last=performance.now();
 $('#screen').className='';$('header').hidden=true;$('#screen').hidden=true;$('#hud').hidden=$('#actions').hidden=false;
};
function frame(now){
 if(mode==='play'){
 const before=game;
 let remaining=min(.1,max(0,(now-last)/1000));
 while(remaining>0&&game.winner===null){
 const dt=min(remaining,1/60);game=advance(game,controls(),dt);remaining-=dt
 }
 if(before.time<30&&game.time>=30)tone(95);
 else if(game.players[0].swing>before.players[0].swing)tone(330);
 draw();if(game.winner!==null)menu(true)
 }
 last=now;requestAnimationFrame(frame)
}
window.addEventListener('resize',resize);resize();requestAnimationFrame(frame)
