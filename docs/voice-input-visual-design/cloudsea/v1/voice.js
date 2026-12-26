'use strict';
// This is a film layer. It doesn't access audio, drafts, or paired devices.
const context = document.querySelector('canvas').getContext('2d');
const orb = new Image();
orb.src = '../orb.svg';
const orbReady = orb.decode();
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
  c.shadowColor='#0813369e'; c.shadowBlur=size*.8;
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
  for (const [r,a,col,sz] of [[174,-.98+.095*sin(phase),'#ffad50',3.3],[174,1.8+.14*sin(phase),'#ff9355',1.9],[108,-.76+.34*sin(phase),'#839dff',2.65],[108,2.44-.31*sin(phase),'#ffa77b',1.7]]) {
    c.save(); c.translate(r*cos(a),r*sin(a));
    glow(0,0,sz*9,col,.52+active*.23);glow(0,0,sz*4,col);disk(0,0,sz,'white');
    if(sz>2)orbit(sz*2,'#fffaf0dc',.66);c.restore();
  }
  planet(174,-2.28+.09*sin(phase),11.7,1.86);
  planet(174,.814-.09*sin(phase),14,-1.26);
  c.restore();
}
// Same utterance, two alternative gesture endings. Time in seconds for an 8 s study.
const sample='明早六点，去山顶看日出。';
function paintVoice(seconds,duration=8,branch='todo') {
  const c=context,t=seconds*8/duration, phase=t*tau/8;
  c.setTransform(1,0,0,1,0,0); c.clearRect(0,0,c.canvas.width,c.canvas.height);
  c.setTransform(c.canvas.width/405,0,0,c.canvas.height/720,0,0);
  c.lineCap=c.lineJoin='round';
  const active=ramp(t,.86,1.17)*(1-ramp(t,5.72,6.08));
  const chosen=ramp(t,3.65,3.98)*(1-ramp(t,5.72,6.08));
  const cancel=branch==='cancel', result=ramp(t,6.04,6.35);
  const elapsed=Math.max(0,Math.floor(seconds-duration*.13));
  const caption=sample.slice(0,Math.floor(ramp(t,1.18,4.5)*sample.length));
  c.fillStyle=gradient(c.createLinearGradient(0,0,0,580),[[0,'#0618394d'],[.25,'#0d1b3d36'],[.67,'#0b183878'],[.81,'#14224777'],[1,'#1b1b3800']]);c.fillRect(0,0,405,580);
  header();
  c.save(); c.translate(202.5,0);
  label('周末计划',0,88,23,600,'#ffffff',1.4);
  label('带上相机和三脚架。',0,121,15,400,'#eef2ff');
  if(result>0 && !cancel){
    c.save();c.globalAlpha=result;c.translate(0,5*(1-result));
    stroke('M-99 145 h10 q2 0 2 2 v10 q0 2 -2 2 h-10 q-2 0 -2 -2 v-10 q0 -2 2 -2','#ffffff',1.3);
    label(sample,12,152,15,450);c.restore();
  }
  if(active>0) {
    c.save(); c.globalAlpha=active;
    const text=caption||'正在听…';
    label(text,0,164,19,550,'#fff8ea',.35);
    const x=text.length*9.7+4;
    stroke('M'+x+' 155 v18','#ffd599',1.7);
    c.restore();
  }
  c.translate(0,372);
  const hue=cancel?'#ff8577':'#ffc372';
  glow(0,0,185,'#111944',.49); glow(0,0,104,'#a5baff',.5);
  track(phase,active);
  const labels=['H3','加粗','换行','引用','H2','列表','取消本段','待办'];
  c.save();c.globalAlpha=active;
  for(let i=0;i<8;i++) {
    const angle=i*PI/4, selected=i===(cancel?6:7) && chosen>.1;
    c.save();c.translate(127*cos(angle),127*sin(angle));
    if(selected) {
      c.globalAlpha*=chosen;
      const ww=cancel?88:58;
      glow(0,0,55,hue,.43);
      c.beginPath(); c.roundRect(-ww/2,-15,ww,30,15);
      c.fillStyle=cancel?'#76343b':'#644331';c.fill();c.strokeStyle=cancel?'#ffb9aa':'#ffdc9e';c.lineWidth=1;c.stroke();
      c.globalAlpha=active;
    }
    label(labels[i],0,0,selected?15:13,selected?600:500,selected?'#fff6e5':'#f6f7ff'); c.restore();
  }
  for(const [str,x,y] of [['H1',-161,0],['H4',161,0],['双换行',0,161]]) label(str,x,y,11,500,'#f5f1ff');
  c.restore();
  const size=175+4*sin(phase*2)+active*(7+2*sin(t*9));
  c.save();
  if(chosen>0) {
    c.rotate(cancel?-PI/2:-PI/4);c.globalAlpha=chosen;
    glow(83,0,39,hue,.72);stroke('M72 0 H102','#fff4d9',1.1); disk(95,0,2.7,'#fff4da');
  }
  c.restore();
  c.drawImage(orb,-size/2,-size/2,size,size);
  c.save();c.shadowColor='#c7baff';c.shadowBlur=30;
  for(let i=-2;i<=2;i++) {
    const v=1-Math.abs(i)*.39;
    const h=2+v*(12+active*(10*sin(t*10+i*7)+4*sin(t*16+i)+5));
    stroke('M'+i*9+' '+(-h)+' v'+2*h,'#fff',3.45);
  }
  c.restore();
  const status=t<1?'按住说话':t<5.8?(chosen>.5?(cancel?'松手取消本段':'松手写为待办'):'正在听写'):t<6.2?(cancel?'正在取消':'正在定稿'):(cancel?'已取消本段':'已写入本地文稿');
  const sub=t<1?'松手写入本地文稿':t<5.8?(chosen>.5?'滑回中心恢复普通文字':'普通文字　·　上滑取消本段'):t<6.2?'':(cancel?'文稿保持不变':'按住继续说话');
  const footer=gradient(c.createLinearGradient(0,186,0,348),[[0,'#0f163100'],[.42,'#1119336b'],[1,'#0c142ae6']]);
  c.fillStyle=footer;c.fillRect(-202.5,186,405,162);
  if(t>=1 && t<5.8) {
    disk(-28,229,3.2,cancel&&chosen>.5?'#ffa18d':'#ffe2ad');
    label('00:0'+elapsed,5,229,14,550,'#fff',1);
  }
  label(status,0,259,20,600,chosen>.5?(cancel?'#ffe0d8':'#fff0c8'):'#fff',1);
  label(sub,0,291,13,450,'#f1f3ff',.35);
  c.restore();
}
