'use strict';
const canvas=document.querySelector('canvas'), main=document.querySelector('main')
let ctx=canvas.getContext('2d'), W,H,X,Y,topY,bottomY,scale,world
const pi=Math.PI, tau=2*pi, sin=Math.sin,cos=Math.cos, hypot=Math.hypot, round=Math.round
const navy='#152044',gold='#ffbc32',cream='#fff5b6',white='#ffffff',cyan='#59ffff'
const colors=['#2084ff','#ff425b','#aa59ff']
let mode='menu',elapsed=0,clock=0,heroes,mobs,player,fx,stick=null,keys=new Set(),sound=true,audio
const level=h=>Math.min(10,1+Math.floor(h.xp/3))
const radius=h=>hypot(h.x/112,h.y/91)
const distance=(a,b)=>hypot(a.x-b.x,a.y-b.y)
function enemy(i,x,y){
 return {x,y,i,kind:i%2?'goblin':'slime',hp:2,face:x>0?-1:1,hit:0,dead:0}
}
function reset(){
 elapsed=0;fx=[]
 heroes=[[0,9],[-61,-26],[60,32]].map(([x,y],i)=>({x,y,i,face:i===1?-1:1,xp:0,score:0,vx:0,vy:0,cd:0,atk:0,fall:0,shield:0,drop:0,run:0,hit:0}))
 player=heroes[0]
 mobs=[[-38,31],[43,-36],[75,-7],[-72,14],[-8,-55],[7,59]].map(([x,y],i)=>enemy(i,x,y))
}
reset()
function burst(x,y,c,n,p=38){
 for(let i=0;i<n;i++){
  let a=Math.random()*tau,r=Math.random()*p
  fx.push({x,y,c,vx:cos(a)*r,vy:sin(a)*r-16,t:.25+Math.random()*.45})
 }
}
function nearest(h,list){
 return list.reduce((a,b)=>!a||distance(h,b)<distance(h,a)?b:a,null)
}
function aim(a,b){
 let x=b.x-a.x,y=b.y-a.y,d=hypot(x,y)||1
 return [x/d,y/d]
}
function dash(h,x,y){
 if(h.cd>0||h.fall||h.drop)return
 if(!x&&!y){
  let t=nearest(h,elapsed>=30?heroes.filter(a=>a!==h&&!a.fall&&!a.shield):mobs.filter(m=>!m.dead))
  if(t)[x,y]=aim(h,t)
  else x=h.face
 }
 h.cd=1.35;h.run=.16;h.dx=x;h.dy=y;h.touched=new Set()
 if(h===player)tone(340,80,.18)
}
function moveInput(){
 let x=stick?.x||0,y=stick?.y||0
 for(let k of keys){
  x+=+(k==='ArrowRight'||k==='d')-+(k==='ArrowLeft'||k==='a')
  y+=+(k==='ArrowDown'||k==='s')-+(k==='ArrowUp'||k==='w')
 }
 let d=hypot(x,y)||1
 return [x/d,y/d]
}
function update(dt){
 clock+=dt
 if(mode!=='play')return
 let old=elapsed
 elapsed+=dt
 if(old<30&&elapsed>=30){
  for(let a=0;a<tau;a+=.09)burst(112*cos(a),91*sin(a),cyan,6,78)
  tone(900,60,.65)
 }
 if(elapsed>=90){mode='end';clearControls();return}
 for(let m of mobs){
  if(m.dead){
   if((m.dead-=dt)<=0){
    let a=Math.random()*tau
    Object.assign(m,enemy(m.i,92*cos(a),74*sin(a)))
   }
   continue
  }
  m.hit-=dt
  let t=nearest(m,heroes.filter(h=>!h.fall&&!h.drop))
  if(t&&distance(m,t)>12){
   let [x,y]=aim(m,t),v=m.kind==='slime'?8:13
   m.x+=x*v*dt;m.y+=y*v*dt;m.face=Math.sign(x)||1
  }else if(t&&m.hit<-.75&&!t.shield&&!t.run){
   let [x,y]=aim(m,t)
   t.vx+=x*68;t.vy+=y*68;m.hit=.08
  }
 }
 for(let h of heroes){
  if(h.fall){
   if((h.fall-=dt)<=0){
    Object.assign(h,{x:0,y:0,vx:0,vy:0,fall:0,shield:3,drop:1,run:0,last:null})
    burst(0,0,cyan,22)
   }
   continue
  }
  h.shield=Math.max(0,h.shield-dt);h.hit-=dt;h.cd-=dt;h.atk-=dt
  if(h.drop){h.drop=Math.max(0,h.drop-dt);continue}
  let rivals=heroes.filter(o=>o!==h&&!o.fall&&!o.shield)
  let targets=mobs.filter(m=>!m.dead)
  let [x,y]=moveInput()
  if(h!==player){
   let t=nearest(h,elapsed>=30&&rivals.length?rivals:targets)
   if(!t)t={x:0,y:0}
   ;[x,y]=aim(h,t)
   if(distance(h,t)<14)x=y=0
   if(elapsed>=30&&rivals.includes(t)&&distance(h,t)<43&&radius(h)<.82&&Math.random()<dt*.85)dash(h,x,y)
  }
  h.run=Math.max(0,h.run-dt)
  if(h.run){x=h.dx;y=h.dy;burst(h.x,h.y,colors[h.i],2)}
  if(x)h.face=Math.sign(x)
  let v=h.run?195:(h===player?62:27)+level(h)*2
  h.x+=(x*v+h.vx)*dt;h.y+=(y*v+h.vy)*dt
  h.vx*=Math.exp(-5*dt);h.vy*=Math.exp(-5*dt)
  let r=radius(h)
  if(r>1){
   if(elapsed<30||h.shield){h.x/=r;h.y/=r}
   else{
    if(h.last&&elapsed-h.lastTime<3)h.last.score++
    h.fall=.75;burst(h.x,h.y,gold,20);tone(440,70,.35);continue
   }
  }
  let strike=nearest(h,targets)
  if(strike&&distance(h,strike)<24&&(h.atk<=0||h.run&&!h.touched.has(strike))){
   if(h.run)h.touched.add(strike)
   h.atk=.42;strike.hit=.12;h.face=Math.sign(strike.x-h.x)||h.face
   burst(strike.x,strike.y-7,cream,6)
   if(h===player)tone(650,210,.08)
   strike.hp-=h.run?2:1
   if(strike.hp<=0){
    strike.dead=1.25;h.xp++;burst(strike.x,strike.y, gold,10)
    if(h.xp%3===0&&h.xp<=27){burst(h.x,h.y,cyan,30);if(h===player)tone(520,1040,.28)}
   }
  }
  if(elapsed>=30)for(let o of rivals){
   if(distance(h,o)>19)continue
   let charge=h.run&&!h.touched.has(o)
   if(!charge&&(h.atk>0||o.run))continue
   if(charge)h.touched.add(o)
   h.atk=.48
   let [dx,dy]=charge?[h.dx,h.dy]:aim(h,o)
   let force=(charge?(h===player?350:260):80)*(1+.085*(level(h)-1))
   Object.assign(o,{vx:dx*force,vy:dy*force,last:h,lastTime:elapsed,hit:.15,run:0})
   burst(o.x,o.y-7,charge?gold:white,15);tone(180,45,.12)
  }
 }
 fx=fx.filter(f=>(f.t-=dt)>0)
 for(let f of fx){f.x+=f.vx*dt;f.y+=f.vy*dt;f.vy+=85*dt}
}
// Pixel drawing primitives
function box(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(round(x),round(y),round(w),round(h))}
function oval(x,y,w,h,c){
 for(let j=-h;j<=h;j++){
  let r=round(w*Math.sqrt(1-(j/h)**2))
  box(x-r,y+j,2*r+1,1,c)
 }
}
function line(x,y,u,v,c,s=1){
 let d=Math.ceil(Math.max(Math.abs(u-x),Math.abs(v-y)))||1
 for(let i=0;i<=d;i++)box(x+(u-x)*i/d,y+(v-y)*i/d,s,s,c)
}
function ring(x,y,w,h,c,s=1,a=0,b=tau){
 let n=Math.ceil((b-a)*w*1.5)
 for(let i=0;i<=n;i++){
  let t=a+(b-a)*i/n
  box(x+w*cos(t),y+h*sin(t),s,s,c)
 }
}
function sprite(x,y,rows,p,s=1,face=1){
 rows.forEach((row,j)=>[...row].forEach((key,i)=>{
  if(p[key])box(x+(face>0?i:row.length-i-1)*s,y+j*s,s,s,p[key])
 }))
}
let seed
function rand(n){seed=(seed*16807)%2147483647;return Math.floor(seed/2147483647*n)}
function cloud(x,y,r){
 let p=Array.from({length:12},(_,i)=>[x+(i-6)*r*.44,y+rand(9),r*(.25+sin(i*pi/12)*.5)+rand(9)])
 for(let [dy,c] of [[12,'#83b6ef'],[7,'#b0d9ff'],[2,'#d6f2ff'],[0,'#fffefa']]){
  for(let [a,b,d] of p)oval(a,b+dy,round(d*1.35),round(d),c)
 }
}
function island(x,y,k,castle=true){
 ctx.save();ctx.translate(x,y);ctx.scale(k,k)
 for(let i=-24;i<24;i+=3){
  let h=round((25-Math.abs(i))*.85)+rand(9)
  box(i,0,4,h,i<0?'#6378b7':'#465792');box(i,0,2,h-3,'#879bd3')
 }
 oval(0,0,26,6,'#408982');oval(0,-3,26,5,'#8ed667');oval(-3,-5,20,3,'#c8ed7e')
 for(let i of [-16,-12,12,17]){
  box(i,-11,2,7,'#826692');oval(i,-12,4,6,'#2f9383');oval(i-1,-14,3,4,'#7ac962')
 }
 if(castle){
 for(let [i,h] of [[-9,17],[5,21],[-2,30]]){
  box(i,-h,8,h-5,'#858ace');box(i,-h,5,h-5,'#fff0cd')
  for(let j=0;j<10;j++)box(i-2+j/2,-h-j,12-j,1,j<3?'#9c426d':'#fa5a63')
  box(i+2,-h+3,2,5,'#535c9e')
 }
 box(2,-49,1,12,'#4a5580');box(3,-49,9,4,'#ef405f');box(10,-47,5,4,'#ff6870')
 }else{
  for(let i of [-7,3,10]){
   let h=rand(9)+10
   box(i,-h,3,h-4,'#775783')
   oval(i,-h,7,10,'#247e83');oval(i-2,-h-3,6,8,'#50bc6b')
   oval(i-3,-h-6,4,4,'#a2df60')
  }
 }
 for(let j=0;j<46;j++)box(-10+rand(2),j,5,1,'rgba(131,241,255,'+(1-j/46)+')')
 box(-9,0,2,24,white)
 ctx.restore()
}
function scenery(){
 world=document.createElement('canvas');world.width=W;world.height=H
 ctx=world.getContext('2d');seed=408
 let sky=ctx.createLinearGradient(0,0,0,H)
 sky.addColorStop(0,'#267cea');sky.addColorStop(.46,'#72deff');sky.addColorStop(1,'#448deb')
 box(0,0,W,H,sky)
 for(let i=0;i<W/3;i++)box(rand(W),rand(H),rand(19)+2,1,'#ffffff36')
 for(let i=-1;i<=W/90;i++){
  cloud(i*90,Y-120+rand(54),17)
  cloud(i*90,Y+58+rand(74),30)
  cloud(i*90,H-7+rand(30),22)
 }
 for(let i=0;i<W/2;i++){
  let x=rand(W),y=rand(H)
  box(x,y,1,1,white)
  if(i%9===0){box(x-1,y,3,1,white);box(x,y-2,1,5,white)}
 }
 for(let i=0;i<W/380+1;i++){
  island(X-109-200*i,Y-116+sin(i*7)*55,.78,i===0)
  island(X+112+200*i,Y-99-i*26,.64,false)
  island(X+147+200*i,Y+84+sin(i)*25,.85,i===0)
  island(X-158-200*i,Y+77,1.15,false)
 }
 ctx.translate(X,Y)
 // Floating rock and turf
 for(let x=-115;x<=115;x+=4){
  let y=round(92*Math.sqrt(1-(x/116)**2)),h=rand(13)+12+round(y*.15)
  box(x-2,y-10,7,h+13,navy)
  box(x-1,y-10,5,h+10,['#54446f','#735483','#423860'][rand(3)])
  box(x-1,y-7,2,h+6,'#936b8a')
  if(rand(4)===0)box(x,y+h+6,2,4,'#6d5396')
 }
 for(let [dy,w,h,c] of [[12,119,95,'#263252'],[9,120,95,'#735064'],[6,121,96,'#20475a'],[4,121,96,'#25815c'],[0,120,96,'#89ce42'],[-2,119,94,'#d6ef66'],[-1,116,92,'#7fc842']])oval(0,dy,w,h,c)
 for(let i=0;i<950;i++){
  let a=rand(628)/100,r=.83+rand(17)/100,x=round(119*r*cos(a)),y=round(95*r*sin(a))
  box(x,y,2+rand(3),1+rand(3),['#459d49','#b7e94b','#5eb437','#d5f96c'][rand(4)])
  if(i%19===0){box(x,y-2,2,2,i%2?white:'#ff7992');box(x+1,y-1,1,1,gold)}
 }
 oval(0,0,106,84,'#488362');oval(0,0,104,82,'#78819b')
 for(let j=-7;j<=7;j++)for(let i=-7;i<=7;i++){
  let x=i*17+(j%2)*8,y=j*12
  let c=['#c1c6d6','#cacedb','#bdc5d6','#d3d4db','#b6c2d1'][rand(5)]
  for(let v=0;v<11;v++){
   let w=round(103*Math.sqrt(1-((y+v)/81)**2)),l=Math.max(x,-w),r=Math.min(x+16,w)
   if(l<r)box(l,y+v,r-l,1,v===0?'#eef1e9':v===10?'#98a0b6':c)
  }
  if(hypot(x/99,y/75)<.91){
   box(x+rand(11),y+rand(7)+2,3,1,'#a8b2c8')
   if(rand(5)===0)line(x+4,y,x+8,y+4,'#98a4bb')
  }
 }
 for(let w of [99,94,63,60,38,33])ring(0,0,w,w*.78,'#838fad',2)
 for(let w of [98,94,62,34])ring(0,0,w,w*.78,'#ffe49a')
 for(let i=0;i<16;i++){
  let a=i*pi/8
  for(let [r,d] of [[96,4],[57,3]]){
   let x=round(r*cos(a)),y=round(.78*r*sin(a))
   for(let j=-d;j<=d;j++)box(x-d+Math.abs(j),y+j,2*(d-Math.abs(j))+1,1,Math.abs(j)===d?'#916c62':'#d79949')
   box(x-1,y-1,3,3,cream)
  }
  let r=i%2?16:49,b=a+pi/8,t=i%2?49:16
  line(r*cos(a),r*.78*sin(a),t*cos(b),t*.78*sin(b),'#9996a0',3)
  line(r*cos(a),r*.78*sin(a),t*cos(b),t*.78*sin(b),'#ffe8a4',2)
 }
 ctx=canvas.getContext('2d')
}
function fence(front){
 if(elapsed>=30)return
 let start=front?0:pi,c=elapsed>27?'#ff5673':cyan
 for(let i=0;i<=8;i++){
  let a=start+i*pi/8,x=round(114*cos(a)),y=round(92*sin(a))
  if(i<8){
   let b=a+pi/8
   ctx.globalAlpha=.25
   for(let j=-16;j<0;j++)ring(0,j,114,92,'#088fff',1,a,b)
   ctx.globalAlpha=1
   for(let j of [-14,-5]){
    ring(0,j,114,92,'#197ddd',3,a,b)
    ring(0,j,114,92,c,2,a,b)
    ring(0,j,114,92,white,1,a,b)
   }
  }
  if(!front&&(i===0||i===8))continue
  sprite(x-6,y-22,[
   '......w......','.....wcw.....','....wccbc....','.....bcb.....','...nnnnnnn...',
   '..ngyyyyygn..','..ngggggggn..','...ndddddn...','...nbllddn...','...nbccbdn...','...ncbccdn...','...nbccbdn...','...nbcbbdn...','...nbcbbdn...','...nbllddn...','..ngyyyyygn..','..ngggggggn..','.nlllllllddn.','.nlllldddddn.','nnnnnnnnnnnnn'
  ],{n:navy,g:'#c08037',y:cream,l:'#7883ac',d:'#464477',b:'#0955ba',w:white,c})
 }
}
const knight=[
'.....nnnnnnn.....','...nncccccwwn....','..ncccnnnnccnn...','..ncnn...nccn....','..nn..nnngggnn...','.....nwwwwwwwsn..','....nwsssswwsssn.','....nwssssssllln.','....nssnnnnnnnnn.','....nlsnnbbnnbnn.','....nllnnwwnnwnn.','...nnllsnnnnnnnn.','..nccnlslslslsn..','.nccccnggggggn...','.nccnssnccnslsn..','ncccnllnggnllln..','nccnnnnllllnnn...','nnn.nlssnnnssln..','....nnnn...nnnn..']
const sword=['.......nn','......nwn','.....nwsn','....nwsn.','...nwsn..','ngnwsn...','.ngsn....','..nggn...','.ln.ngn..','gn...n...']
function hero(h,x,y,s=1,face=h.face){
 let p={n:navy,w:white,l:'#65729a',s:'#c6e4f5',g:gold,b:cyan,c:colors[h.i]}
 sprite(x-8*s,y-19*s,knight,p,s,face)
 sprite(x+(face===1?6:-14)*s,y-14*s,sword,p,s,face)
}
function actor(h){
 if(h.dead>0)return
 let x=round(h.x),y=round(h.y),f=h.face
 if(h.fall){
  ctx.save();ctx.translate(x,y+round((.75-h.fall)*46));ctx.scale(h.fall,h.fall);hero(h,0,0);ctx.restore();return
 }
 oval(x,y,9,3,'#28304d60')
 if(h.hit>0&&round(clock*24)%2)return
 if(h.kind){
  y-=round(1+sin(clock*5+h.i))
  let slime=h.kind==='slime'
  sprite(x-7,y-(slime?10:15),slime?[
   '.....nnnnn.....','...nnwwqqqnn...','..nqwwqqqqqqn..','.nwqqgggggggqn.','.nqggngggngggn.','nqgggngggnggggn','nggppggnggppggn','nbgggggggggggbn','.nbbbbbbbbbbbn.','..nnnnnnnnnnn..'
  ]:[
   '......nnnn.....','....nnggggnn...','...ngqqgggggn..','nn.nggggggggnnn','ngnngnngggnnngn','nggngwfnngfwngn','.nbngggggggnbn.','..nnbbwbbwbn...','...nnrnnnnrn...','..ngnrrrrrrngn.','..nbnlfllflnbn.','...nnllllllnn..','....nbbnnnbbn..','....nnn..nnnn..'
  ],{n:navy,q:slime?'#98ffff':'#ccf457',g:slime?'#25d5ef':'#80c832',b:slime?'#3578de':'#408c3e',w:white,p:'#ff87ac',f:'#ffba26',r:'#db493e',l:'#874650'},1,f)
  return
 }
 if(h.drop){
  ring(0,0,25,16,cyan,2);ring(0,0,20,12,white)
  for(let i=0;i<5;i++)line(21*cos(i*tau/5),13*sin(i*tau/5),21*cos((i+2)*tau/5),13*sin((i+2)*tau/5),cyan)
  y-=round(55*h.drop)
  for(let i of [-17,-6,6,17])line(x+i,y-29,x,y-9,navy)
  oval(x,y-29,18,12,navy);oval(x,y-29,17,11,'#ff5055');oval(x,y-29,8,11,cream)
  for(let i of [-12,0,12])oval(x+i,y-26,6,4,navy)
 }
 if(h.shield){
  oval(x,y-10,16,16,'#6affff55');ring(x,y-10,16,16,cyan,2);ring(x,y-10,15,15,white,1,3.5,4.8)
 }
 if(h===player)ring(x,y,12,5,'#1872fc',2)
 hero(h,x,y-round(sin(clock*4+h.i)*.65))
 if(h.atk>.23||h===player&&mode==='menu'){
  let a=f>0?0:pi
  ring(x,y-9,21,15,'#209aff',3,a-1.26,a+1.25)
  ring(x,y-10,21,15,cyan,2,a-1.2,a+1.45)
  ring(x,y-10,20,14,white,2,a-1.1,a+1)
  box(x+f*22-3,y-14,8,1,white);box(x+f*22,y-17,1,8,white)
 }
 if(!h.drop){
  let c=h===player?gold:colors[h.i]
  for(let j=0;j<6;j++)box(x-5+j,y-29+j,11-j*2,1,navy)
  for(let j=0;j<4;j++)box(x-3+j,y-28+j,7-j*2,1,c)
 }
}
// Five-column pixel lettering
const glyphs={
 A:'0e11111f111111',B:'1e11111e11111e',C:'0f10101010100f',D:'1e11111111111e',E:'1f10101e10101f',F:'1f10101e101010',G:'0f10101711110f',H:'1111111f111111',I:'0e04040404040e',J:'0702020212120c',K:'11121418141211',L:'1010101010101f',M:'111b1515111111',N:'11191915131311',O:'0e11111111110e',P:'1e11111e101010',Q:'0e11111115120d',R:'1e11111e141211',S:'0f10100e01011e',T:'1f040404040404',U:'1111111111110e',V:'11111111110a04',W:'11111115151b11',X:'11110a040a1111',Y:'11110a04040404',Z:'1f01020408101f',
 0:'0e11131519110e',1:'040c040404040e',2:'0e11010204081f',3:'1e01010e01011e',4:'02060a121f0202',5:'1f10101e01011e',6:'0e10101e11110e',7:'1f010204080808',8:'0e11110e11110e',9:'0e11110f01010e',':':'00040400040400','-':'0000001f000000'}
function label(str,x,y,s=1,c=white,b=1){
 str=String(str)
 let left=round(x-(str.length*6-1)*s/2)
 for(let pad of b?[b,0]:[0]){
  for(let i=0;i<str.length;i++){
   let glyph=glyphs[str[i]]
   if(!glyph)continue
   for(let j=0;j<7;j++){
    let bits=parseInt(glyph.slice(j*2,j*2+2),16)
    for(let k=0;k<5;k++)if(bits&(16>>k))box(left+(6*i+k)*s-pad,y+j*s-pad,s+pad*2,s+pad*2,pad?navy:Array.isArray(c)?c[j]:c)
   }
  }
 }
}
function frame(x,y,w,h,c,r=3){
 box(x+r,y,w-2*r,h,c);box(x,y+r,w,h-2*r,c);box(x+1,y+1,w-2,h-2,c)
}
function panel(x,y,w,h){
 frame(x,y+2,w,h,navy);frame(x,y,w,h,navy);frame(x+1,y+1,w-2,h-2,gold)
 frame(x+2,y+2,w-4,h-4,'#413665');frame(x+3,y+3,w-6,h-6,'#212956')
}
function trophy(x,y){
 sprite(x-7,y-6,['..nnyyyyyyynn..','nnngyyyyyyygnnn','ngggwyggggggggn','ngngwyggggggngn','ngngwyggggggngn','.ngngygggggngn.','..nngygggggnn..','....nngggnn....','......ngn......','.....ngggn.....','....nyyyyyn....','...nnnnnnnnn...'],{n:navy,g:gold,y:cream,w:white})
}
function logo(y){
 for(let f of [-1,1]){
  for(let j=0;j<3;j++){
   let x=X+f*(117-j*6),v=y-3+j*7
   for(let k=0;k<12-j*2;k++){
    let a=x-f*k,b=X+f*64
    box(Math.min(a,b),v+k,Math.abs(a-b),1,k===0?navy:k<4?white:k<7?'#d6f8ff':'#709dd1')
    box(a,v+k,2,2,navy)
   }
  }
 }
 let letters='SKY ARENA'
 for(let i=0;i<letters.length;i++){
  let x=X+(i-4)*19,l=letters[i]
  if(l===' ')continue
  x+=i<3?9:-3
  label(l,x,y+2,3,'#84422d',2)
  label(l,x,y,3,i<3?[white,white,white,'#e6ffff','#c4f6ff','#93e0ff','#5eb7fb']:[white,cream,'#ffed85','#ffd349',gold,'#ff9b21','#ff8419'],1)
 }
 frame(X-40,y+27,80,14,navy);frame(X-39,y+28,78,12,'#aa2449');box(X-37,y+29,74,8,'#ec4247')
 label('KNOCKOUT',X,y+30)
}
function render(){
 ctx.drawImage(world,0,0)
 ctx.save();ctx.translate(X,Y)
 fence(false)
 for(let h of [...heroes,...mobs].sort((a,b)=>a.y-b.y))actor(h)
 fence(true)
 for(let f of fx)box(f.x,f.y,2,2,f.c)
 ctx.restore()
 hud()
}
// Pointer and keyboard input
function clearControls(){stick=null;keys.clear();player.run=0}
function pause(){
 clearControls()
 if(mode==='play')mode='pause'
}
function position(e){
 return [e.clientX*W/innerWidth,e.clientY*H/innerHeight]
}
canvas.onpointerdown=e=>{
 if(mode!=='play'||stick||e.button!==0)return
 canvas.setPointerCapture(e.pointerId)
 let [a,b]=position(e)
 stick={id:e.pointerId,a,b,x:0,y:0}
}
canvas.onpointermove=e=>{
 if(stick?.id!==e.pointerId)return
 let [x,y]=position(e)
 x-=stick.a;y-=stick.b
 let d=hypot(x,y)
 stick.x=d<2?0:x/d;stick.y=d<2?0:y/d
}
function release(e){
 if(stick?.id===e.pointerId){stick=null;player.run=0}
}
for(let event of ['pointercancel','pointerup','lostpointercapture'])canvas.addEventListener(event,release)
window.addEventListener('blur',pause)
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
for(let event of ['contextmenu','gesturestart','gesturechange','dblclick','dragstart'])window.addEventListener(event,e=>e.preventDefault(),{passive:false})
window.onkeydown=e=>{
 if(e.repeat)return
 if(e.key==='Escape')pause()
 if(e.code==='Space'||e.key==='Enter'){
  e.preventDefault()
  if(mode==='play')dash(player,...moveInput())
  else start()
 }else keys.add(e.key)
}
window.onkeyup=e=>keys.delete(e.key)
function tone(a,b,t){
 if(!audio||!sound)return
 let o=audio.createOscillator(),g=audio.createGain(),now=audio.currentTime
 o.type='square';o.frequency.value=a;o.frequency.exponentialRampToValueAtTime(b,now+t)
 g.gain.value=.035;g.gain.exponentialRampToValueAtTime(.001,now+t)
 o.connect(g);g.connect(audio.destination);o.start();o.stop(now+t)
}
// UI
const action=document.querySelector('#action'),option=document.querySelector('#option'),dashBtn=document.querySelector('#dash')
function start(){
 if(mode==='end')reset()
 clearControls();mode='play';tone(440,880,.15)
}
function bind(btn,fn){
 btn.onpointerdown=e=>{
  if(e.button!==0)return
  btn.setPointerCapture(e.pointerId)
  if(!audio&&window.AudioContext)audio=new AudioContext()
  fn()
 }
 btn.onclick=e=>{if(e.detail===0&&!(e instanceof PointerEvent&&e.pointerType))fn()}
}
bind(action,start)
bind(option,()=>{if(mode==='play')pause();else{sound=!sound;tone(440,660,.12)}})
bind(dashBtn,()=>{if(mode==='play')dash(player,...moveInput())})
function place(btn,x,y,w,h,visible,name){
 btn.hidden=!visible
 if(!visible)return
 btn.ariaLabel=name
 let width=Math.max(44,w*innerWidth/W),height=Math.max(44,h*innerHeight/H)
 btn.style.cssText='left:'+(x*innerWidth/W-width/2)+'px;top:'+(y*innerHeight/H-height/2)+'px;width:'+width+'px;height:'+height+'px'
}
let span,buttonY,logoY
function resize(){
 let p=getComputedStyle(main),[t,r,b,l]=['Top','Right','Bottom','Left'].map(k=>parseFloat(p['padding'+k])||0)
 let w=innerWidth-r-l,h=innerHeight-t-b
 scale=Math.min(w/256,h/382)
 W=canvas.width=round(innerWidth/scale);H=canvas.height=round(innerHeight/scale)
 X=round((l+w/2)/scale);Y=round((t+h*.5)/scale)
 topY=round(t/scale)+8;bottomY=round((t+h)/scale)-8
 span=Math.min(172,round(w/scale/2)-8)
 logoY=round((topY+34+Y-151)/2)
 buttonY=round((Y+127+bottomY-20)/2)
 scenery()
}
function hud(){
 let play=mode==='play',left=X-span,right=X+span,y=topY
 panel(left,y,79,27)
 hero(player,left+14,y+23)
 label('LV '+level(player),left+47,y+5,1,cream)
 box(left+28,y+16,45,6,navy)
 box(left+29,y+17,43,4,'#45507d')
 let xp=level(player)===10?43:1+player.xp%3*14
 box(left+29,y+17,xp,4,'#169ffb');box(left+29,y+17,xp,2,cyan)
 panel(X-31,y,62,27)
 let seconds=Math.ceil((elapsed<30?30:90)-elapsed)
 label(seconds===60?'1:00':'0:'+String(seconds).padStart(2,'0'),X,y+6,2,elapsed>=27&&elapsed<30?'#ff8075':white)
 panel(right-79,y,45,27);trophy(right-67,y+14);label(player.score,right-48,y+6,2,cream)
 panel(right-27,y,27,27)
 if(play){
  for(let j of [9,17])box(right-j-2,y+7,4,13,cream)
 }else{
  box(right-21,y+11,5,6,cream)
  for(let j=0;j<5;j++)box(right-17+j,y+11-j,1,6+j*2,cream)
  if(sound)ring(right-14,y+14,7,7,cream,2,-.9,.9)
  else label('X',right-8,y+10,1,'#ff6565',0)
 }
 if(mode==='menu')logo(logoY)
 else{
  for(let j of [1,2]){
   let x=X+(j===1?-1:1)*39
   frame(x-20,y+32,40,15,navy);box(x-16,y+36,7,7,colors[j]);label(heroes[j].score,x+6,y+36)
  }
  label(elapsed<30?'HUNT':'KO',X,y+36,1,cream)
  if(elapsed>=30&&elapsed<32)label('BREAK!',X,y+54,2,gold,1)
 }
 if(play){
  let a=stick?.a??X-span+38,b=stick?.b??bottomY-37
  ctx.globalAlpha=stick ? .85 : .48
  oval(a,b,25,25,navy);ring(a,b,24,24,white,2)
  let x=a+(stick?.x||0)*15,v=b+(stick?.y||0)*15
  oval(x,v,12,12,white);oval(x,v,10,10,'#63bdff')
  ctx.globalAlpha=1
  let d=right-33,e=bottomY-37
  oval(d,e+2,29,29,navy);oval(d,e,28,28,cream);oval(d,e,26,26,gold);oval(d,e,24,24,navy)
  oval(d,e,22,22,player.cd>0?'#494d79':'#d94732')
  if(player.cd>0)ring(d,e,22,22,cyan,2,-pi/2,-pi/2+tau*(1-player.cd/1.35))
  for(let j of [-9,1])for(let k=-8;k<=8;k++)box(d+j+8-Math.abs(k),e-13+k+5,6,1,cream)
  label('DASH',d,e+6)
  if(elapsed<5&&!stick)label('DRAG TO MOVE',X,bottomY-12)
 }else{
  if(mode!=='menu'){
   panel(X-68,Y-35,136,70)
   label(mode==='pause'?'PAUSED':player.score>Math.max(heroes[1].score,heroes[2].score)?'VICTORY':'DEFEAT',X,Y-21,2,cream)
   label('KO '+player.score+'   LV '+level(player),X,Y+8)
  }
  let v=buttonY
  frame(X-62,v-18,124,39,navy,6);frame(X-60,v-16,120,35,'#933c2d',5)
  frame(X-60,v-16,120,31,cream,5);frame(X-58,v-14,116,29,'#f77a16',4)
  frame(X-57,v-13,114,23,gold);box(X-54,v-12,108,4,'#ffe371')
  for(let f of [-1,1]){
   let x=X+f*50
   for(let j=-3;j<=3;j++)box(x-3+Math.abs(j),v+j,7-2*Math.abs(j),1,'#a04929')
   box(x-1,v-1,3,3,cream)
  }
  label(mode==='menu'?'PLAY':mode==='pause'?'RESUME':'RETRY',X,v-7,2,white,1)
  if(bottomY-v>=35)label('30S HUNT  -  60S KO',X,v+28,1,white)
 }
 place(option,right-13,y+14,28,28,true,play?'一時停止':'効果音')
 place(action,X,buttonY,124,39,!play,mode==='pause'?'再開':mode==='menu'?'プレイ':'もう一度')
 place(dashBtn,right-33,bottomY-37,60,60,play,'体当たり')
}
window.addEventListener('resize',resize)
resize()
let last=performance.now()
function loop(now){
 let dt=Math.min(.25,(now-last)/1000);last=now
 while(dt>0){let step=Math.min(dt,1/60);update(step);dt-=step}
 render();requestAnimationFrame(loop)
}
requestAnimationFrame(loop)
