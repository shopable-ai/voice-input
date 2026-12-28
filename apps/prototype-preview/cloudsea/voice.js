'use strict';
// This is a film layer. It doesn't access audio, drafts, or paired devices.
const context = document.getElementById('ui').getContext('2d');
const orb = new Image();
orb.src = 'orb.svg';
const orbReady = Promise.all([orb.decode(), skyReady]);
const tau = 2 * Math.PI;
const {sin, cos, PI} = Math;
function ease(x) {
  x = Math.max(0, Math.min(1,x));
  return x*x*(3-2*x);
}
function ramp(t,a,b) { return ease((t-a)/(b-a)); }
function gradient(g, stops) {
  for (const [p,c] of stops) g.addColorStop(p,c);
  return g;
}
function disk(x,y,r,color) {
  context.beginPath(); context.arc(x,y,r,0,tau);
  context.fillStyle = color; context.fill();
}
function glow(x,y,r,color,strength=1) {
  const c = context;
  c.save(); c.globalAlpha *= strength;
  disk(x,y,r,gradient(c.createRadialGradient(x,y,0,x,y,r),[[0,color],[1,color.slice(0,7)+'00']]));
  c.restore();
}
function stroke(d,color='#fff',width=1.5) {
  context.lineWidth=width; context.strokeStyle=color;
  context.stroke(new Path2D(d));
}
function label(value,x,y,size,weight=500,color='#fff',space=0) {
  const c=context;
  c.save(); c.translate(x,y);
  c.font=weight+' '+size+'px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  c.textAlign='center'; c.textBaseline='middle'; c.letterSpacing=space+'px';
  c.shadowColor='#0813369e'; c.shadowBlur=color==='#402414'?0:size*.8;
  c.fillStyle=color; c.fillText(value,0,0); c.restore();
}
function header() {
  const c=context;
  c.save(); c.translate(32,39);
  stroke('M-7 -7 Q-7 -9 -5 -9 H2 L7 -4 V7 Q7 9 5 9 H-5 Q-7 9 -7 7Z M2 -9 V-4 H7 M-3 0 H3 M-3 4 H1');
  label('本地文稿',50,.5,14,550,'#fff',.7);
  stroke('M91 -2 l4 4 4 -4','#eff4ff',1.6);
  c.translate(340,0);
  stroke('M-2 -10 H2 L3 -7.5 5.4 -6 8.2 -6.2 10 -2.6 8 0 10 2.6 8.2 6.2 5.4 6 3 7.5 2 10 H-2 L-3 7.5 -5.4 6 -8.2 6.2 -10 2.6 -8 0 -10 -2.6 -8.2 -6.2 -5.4 -6 -3 -7.5 Z M3.6 0 A3.6 3.6 0 1 0 -3.6 0 A3.6 3.6 0 1 0 3.6 0');
  c.restore();
}
// Rim light on the two satellites comes from the sun at lower left.
function planet(r,a,size,tilt) {
  const c=context;
  c.save(); c.translate(r*cos(a),r*sin(a)); c.rotate(tilt);
  glow(0,0,size*2.35,'#b3c8ff',.3);
  const g=c.createRadialGradient(-.77*size,-.57*size,0,.4*size,.4*size,1.55*size);
  disk(0,0,size,gradient(g,[[0,'#fffdf4'],[.17,'#ffcdac'],[.28,'#cfadc0'],[.5,'#787eaa'],[.69,'#3a4b79'],[.89,'#26345b'],[1,'#8a98c4']]));
  c.clip();
  for (let n=1;n<26;n++) {
    const y=size*(sin(n*91.7)*.92);
    stroke('M'+(-size)+' '+y+' q'+size+' '+(.6*size)+' '+(size*2)+' 0',n%2 ? '#fef9ff12' : '#3b41821c',.16+n%5/10);
  }
  c.beginPath(); c.arc(0,0,size,0,tau); c.lineWidth=1.2;
  c.strokeStyle=gradient(c.createLinearGradient(-size,-size,size,size),[[0,'white'],[.45,'#c0d4ffb8'],[.62,'#8dbbff65'],[1,'#ffcca9ce']]);c.stroke();c.restore();
}
function orbit(r,color,width,dash=[]) {
  const c=context;
  c.beginPath(); c.arc(0,0,r,0,tau); c.setLineDash(dash);
  c.strokeStyle=color; c.lineWidth=width; c.stroke(); c.setLineDash([]);
}
function track(phase,active) {
  const c=context;
  c.save();
  c.rotate(.08*sin(phase));
  const spectrum=gradient(c.createConicGradient(-PI/2,0,0),[
    [0,'#fbf1ff'],[.072,'#ffb368'],[.13,'#fdc89265'],[.232,'#c2cfff26'],[.32,'#b4beff96'],[.381,'#7eafff'],[.427,'#ffc597'],[.51,'#fff3d9'],[.571,'#ffae7a'],[.69,'#e1d2ff26'],[.76,'#cabeff26'],[.85,'#ccb4ee78'],[.938,'#adcaff'],[1,'#fbf1ff']]);
  c.shadowBlur=14; c.shadowColor='#a8bbff';orbit(174,spectrum,.9);c.shadowBlur=0;
  orbit(171,'#c7ceff25',.35); orbit(182,'#c7ceff26',.3);
  orbit(149,'#ffefe683',.45,[2.4,3.6]);
  orbit(108,'#cfdbff5e',.58);orbit(85,'#ffe8fc99',.38);
  c.save();c.globalAlpha=.58+active*.34;c.rotate(-phase);orbit(100,'#c1ceffd1',.47,[.35,6.2]);c.restore();
  for (const [r,a,col,sz] of [[174,-.98+.095*sin(phase),'#ffad50',3.3],[174,2.00+.05*sin(phase),'#ff9355',1.9],[108,-.41+.11*sin(phase),'#839dff',2.65],[108,2.72-.11*sin(phase),'#ffa77b',1.7]]) {
    c.save(); c.translate(r*cos(a),r*sin(a));
    glow(0,0,sz*9,col,.52+active*.23);glow(0,0,sz*4,col);disk(0,0,sz,'white');
    if(sz>2)orbit(sz*2,'#fffaf0dc',.66);c.restore();
  }
  planet(174,-2.23+.055*sin(phase),11.7,1.86);
  planet(174,.80-.06*sin(phase),14,-1.26);
  c.restore();
}
// The draft is a fixture. The provisional line and the committed line never coexist.
const sample='明早六点，去山顶看日出。';
const spokenAt=[1.29,1.51,1.81,2.06,2.42,2.69,2.98,3.22,3.58,3.93,4.18,4.44];
function scene(t,branch) {
  const held=t>=1 && t<5.8, done=t>=6.2;
  const returning=branch==='return';
  const intent=returning ? (t<2.36||t>=4.76?'plain':t<3.16||t>=3.96?'h2':'h1')
    : t<3.85?'plain':branch;
  const picked=held && intent!=='plain';
  const cancelled=branch==='cancel';
  const action={todo:'写为待办',cancel:'取消本段',h2:'写为二级标题',h1:'写为一级标题'};
  const status=t<1?'按住说话':picked?'松手'+action[intent]:held?'松手写入普通文字':
    !done?(cancelled?'正在取消':'正在定稿'):cancelled?'已取消本段':'已写入本地文稿';
  const hint=t<1?'松手写入本地文稿':picked ? returning ?
    (intent==='h2'?'近档 H2　·　继续左滑至 H1':'远档 H1　·　向右回拖至 H2'):'滑回中心恢复普通文字'
    :held?(returning && t>=4.76?'已回到中心':'滑动选格式　·　上滑取消本段'):
    !done?'':cancelled?'文稿保持不变':'按住继续说话';
  const staged=held||(!cancelled&&t>=5.8&&!done);
  const caption=staged?sample.slice(0,spokenAt.filter(a=>t>=a).length):'';
  return {held,done,intent,picked,cancelled,status,hint,caption,staged,
    added:done&&!cancelled?sample:'',todo:done&&branch==='todo',seconds:Math.max(0,Math.floor(t-1))};
}
function pill(x,y,w,h,fill,edge,width=.7,radius=16) {
  const c=context;
  c.beginPath();c.roundRect(x-w/2,y-h/2,w,h,Math.min(radius,h/2));
  c.fillStyle=fill;c.fill();c.strokeStyle=edge;c.lineWidth=width;c.stroke();
}
function wave(t,live,small=false) {
  const c=context;
  c.save();c.shadowColor='#a0baff';c.shadowBlur=small?3:22;
  const n=small?6:2;
  const level=spokenAt.reduce((v,a)=>Math.max(v,Math.exp(-55*(t-a+.07)**2)),0);
  for(let i=-n;i<=n;i++) {
    const v=1-Math.abs(i)/(n+.75);
    const h=(small?1.2:3)+v*(small?1:10)+live*(.24+level)*(.5+.5*sin(t*18+7*i))*(small?6:10)*Math.sqrt(v);
    stroke('M'+i*(small?4:8)+' '+(-h)+' v'+2*h,small?'#a6d9ff':'white',small?1.8:3.2);
  }
  c.restore();
}
function microphone(alpha) {
  const c=context;
  c.save(); c.globalAlpha=alpha;
  c.shadowBlur=24;c.shadowColor='#8ab8ff';
  stroke('M-7 -11 a7 7 0 0 1 14 0 v12 a7 7 0 0 1 -14 0Z M-13 -2 v3 a13 13 0 0 0 26 0 v-3 M0 14 V21 M-6 21 H6','#fff',2.45);
  c.restore();
}
function draft(t,state) {
  const c=context;
  label('周末计划',0,74,23,600,'white',1.5);
  label('带上相机和三脚架。',0,104,15,400,'#eef3ff');
  if(state.staged){
    c.save();c.globalAlpha=ramp(t,.98,1.13);
    const finish=ramp(t,5.8,6.2);
    c.save(); c.globalAlpha*=1-finish;
    pill(0,154,301,65,'#0d1b39bd','#d6e4ff56');
    if(state.held){
      disk(-65,138,3.1,'#ffae98');
      label('听写中',-39,138,11,500,'#d4e7ff',.5);
      label('00:0'+state.seconds,4,138,11,500,'#fff',.45);
      c.save();c.translate(50,138);wave(t,1,true);c.restore();
    }
    c.restore();
    const line=state.caption||'正在听…';
    const size=18-3*finish;
    label(line,finish*(state.intent==='todo'?11:0),165-31*finish,size,500,'#fffbef',.2*(1-finish));
    if(state.held){
      const x=line.length*(size+.2)/2+(line.endsWith('。')?-3:4);
      stroke('M'+x+' 157 v16','#ffcf8c',1.6);
    }
    c.restore();
  }
  if(state.added){
    if(state.todo) pill(-92,134,13,13,'#18243f65','#ffe1ad',1.35,2.2);
    label(state.added,state.todo?11:0,134,15,500,'#fffaf0');
  }
}
const options=[['h3','H3',122,0],['bold','加粗',91,89],['nl','换行',0,118],['quote','引用',-91,89],
  ['h2','H2',-122,0],['list','列表',-91,-89],['cancel','取消本段',0,-128],['todo','待办',91,-89],
  ['h1','H1',-158,0],['h4','H4',158,0],['nn','双换行',0,153]];
function arrow(state,t,active,accent) {
  const c=context;
  const toLeft=state.intent==='h2'||state.intent==='h1';
  // A fingertip stays on the inside of the orbit. Labels and live text are outside its path.
  const angle=toLeft?PI:state.cancelled?-PI/2:-PI/4;
  const length=62;
  c.save();c.globalAlpha=active;
  if(state.picked){
    c.save();c.rotate(angle);
    const end=toLeft?101:state.cancelled?111:96;
    const beam=gradient(c.createLinearGradient(45,0,125,0),[[0,accent+'b0'],[.68,accent+'40'],[1,accent+'00']]);
    c.fillStyle=beam;
    c.fill(new Path2D('M48 -7 Q84 -24 122 -22 L122 22 Q84 24 48 7Z'));
    glow(73,0,51,accent,.68);
    stroke('M26 0 H'+end,accent,1.3);
    stroke('M'+(end-5)+' -3.5 l5 3.5 -5 3.5','#fffde0',1.4);
    c.restore();
  }
  for(const [key,name,x,y] of options){
    const selected=state.picked && key===state.intent;
    const far=key==='h1'||key==='h4'||key==='nn';
    c.save();c.translate(x,y);
    if(selected){
      const width=key==='cancel'?89:toLeft?34:64;
      glow(0,0,49,accent,.42);
      pill(0,0,width,30,state.cancelled?'#832e41':'#ffdb9c',state.cancelled?'#ffb6ae':'#fff0c7',1.15);
      if(key==='todo'){
        stroke('M-20 -5 h8 q1 0 1 1 v8 q0 1 -1 1 h-8 q-1 0 -1 -1 v-8 q0 -1 1 -1','#4b2b14',1.3);
      }
      label(name,key==='todo'?8:0,0,toLeft?13:14,600,state.cancelled?'#fff9f4':'#402414');
    }else{
      // Show the map for the first two seconds. Keep the other distance
      // visible while the user is moving between adjacent heading levels.
      const sibling=toLeft && (key==='h1'||key==='h2');
      const map=1-ramp(t,2.76,3.1);
      c.globalAlpha*=sibling?.84:map*(state.picked?.54:far?.84:.97);
      if(key==='nn')pill(0,0,54,20,'#19264896','#cbd5ff36');
      label(name,0,0,far?11:13,500,'#f6f7ff');
    }
    c.restore();
  }
  c.restore();
  return {angle,length};
}
function paintVoice(seconds,duration=8,branch='todo') {
  const c=context,t=seconds*8/duration,phase=t*tau/8;
  const state=scene(t,branch);
  paintSky(t);
  c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,c.canvas.width,c.canvas.height);
  c.setTransform(c.canvas.width/405,0,0,c.canvas.height/720,0,0);
  c.lineCap=c.lineJoin='round';
  const active=ramp(t,.96,1.19)*(1-ramp(t,5.8,6.10));
  const accent=state.cancelled?'#ff796e':'#ffbf64';
  c.fillStyle=gradient(c.createLinearGradient(0,0,0,573),[[0,'#06183942'],[.29,'#0d1b3d36'],[.68,'#0b18385e'],[.82,'#14224768'],[1,'#1b1b3800']]);c.fillRect(0,0,405,573);
  c.save();c.globalAlpha=1-active;header();c.restore();
  c.save();c.translate(202.5,0);draft(t,state);c.translate(0,375);
  glow(0,0,185,'#111944',.48);glow(0,0,102,'#a5baff',.4);
  track(phase,active);
  const {angle,length}=arrow(state,t,active,accent);
  const size=168+3*sin(phase*2)-active*26;
  c.drawImage(orb,-size/2,-size/2,size,size);
  const returning=branch==='return';
  const movement=returning?50*ramp(t,2.23,2.49)+31*ramp(t,2.95,3.25)-31*ramp(t,3.81,4.12)-50*ramp(t,4.60,4.91)
    :length*ramp(t,3.62,4.10);
  const contactAngle=returning?PI:angle;
  const press=ramp(t,.97,1.10)*(1-ramp(t,5.80,5.98));
  if(active<1)microphone(1-active);
  if(active>0){
    c.save();c.globalAlpha=active;
    c.translate(-cos(contactAngle)*movement*.094,-sin(contactAngle)*movement*.094);
    wave(t,active);c.restore();
  }
  if(press>0){
    c.save();c.globalAlpha=press;c.rotate(contactAngle);
    c.translate(movement,0);
    if(movement>1){
      const hue=state.picked?accent:'#b2d9ff';glow(0,0,26,hue,.8);disk(0,0,11,'#ffffff38');orbit(11,'#fff8e5',1);disk(0,0,4.3,'white');
    } else {
      orbit(32+2*sin(t*5),'#f7f3ff77',.75);
    }
    c.restore();
  }
  for(const start of [1,5.8])if(t>=start&&t<start+.64){
    const f=(t-start)/.64;c.save();c.globalAlpha=(1-f)*.85;
    orbit(44+52*(1-(1-f)**2),state.cancelled&&start>1?accent:'#fff0ca',1.4-f);c.restore();
  }
  c.fillStyle=gradient(c.createLinearGradient(0,191,0,345),[[0,'#141a3400'],[.38,'#11193473'],[.67,'#0b142bae'],[1,'#0b1227e1']]);
  c.fillRect(-202.5,191,405,154);
  label(state.status,0,252,20,600,state.picked?(state.cancelled?'#ffc1b4':'#ffe1a0'):'#fff',.9);
  label(state.hint,0,285,13,450,'#f1f3ff',.35);
  c.restore();return state;
}
