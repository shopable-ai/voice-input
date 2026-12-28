/* Voice preview only. Adapted from wooden-fish/mobile/render/{art,motion,wish}.js
 * and motion-kit/lab/src/instruments.js. No pointer, timer, audio, storage or input ownership.
 * Units are the shared 390 × 844 drawing space. The main canvas owns scheduling and masking.
 */
((w)=>{
'use strict';
const {min,max,abs,sin,cos,PI}=Math;
const unit=x=>max(0,min(1,x)),mix=(a,b,t)=>a+(b-a)*t;
const ink='#86401b',gold='#ffe9af';
const noteDay=new Path2D('M20 3C22 9 33 8 29 19Q27 13 21 13L21 26C21 32 10 35 9 30C7 25 15 22 19 23Z M8 7Q8 12 12 13Q8 13 7 18Q7 14 3 13Q7 12 8 7Z');
const noteNight=new Path2D('M20 6C24 13 35 12 30 25Q30 19 22.8 18L22.8 34C22.8 43 5 46 6 37Q7 30 20 31Z');
const shine=new Path2D('M9 8Q9 14 14 15Q9 15 8.5 21Q8 15 3 15Q8 14 9 8Z');
const styles={
  cloud:['glint','#fff1b4','#ffcc88'],rose:['petal','#d84470','#b33758'],
  aurora:['prism','#9affee','#cddeff'],fan:['foil','#ffd6cd','#ff9cb4'],
  front:['day',ink,'#722800'],overhead:['day',ink,'#722800'],
  light:['night',gold,'#9cf8d8'],sculpture:['night',gold,'#ffd581']
};
// Search only on the accepted target's side. Prefer the closest open pocket
// with clearance for the first 50 px of lift. Do not sample pointer movement.
function origin([tx,ty],masks,clip,guide){
  const [left,top,width,height]=clip||[0,0,390,844];
  const free=(x,y)=>{
    let d=min(x-left,left+width-x,y-top,top+height-y);
    for(const [l,t,w,h] of masks)d=min(d,max(l-x,x-l-w,t-y,y-t-h));
    return d;
  };
  const cx=min(left+width-14,max(left+14,tx)),cy=min(top+height-14,max(top+14,ty));
  let best=Infinity,point=null;
  for(let r=0;r<=200&&r<best;r+=8){
    for(let i=0;i<(r?24:1);i++){
      const a=i*PI/12,x=cx+r*cos(a),y=cy+r*sin(a);
      if(guide&&abs(tx-195)>35&&(x-195)*(tx-195)<0)continue;
      const start=free(x,y);if(start<10)continue;
      for(const side of [x>330?-1:1,x>330?1:-1]){
        const space=min(free(x+side*12,y-15),free(x+side*19,y-30),free(x+side*23,y-46));
        const cost=r+max(0,16-start)*2+max(0,13-space)*1.8+(y>cy+1?7:0);
        if(cost<best){best=cost;point=[x,y,side]}
      }
    }
  }
  return point;
}
function create({theme,key,target,masks,clip,sequence,presses,low,lite,far}){
  const style=styles[theme];if(!style)return [];
  const point=origin(target,masks,clip,key!=='press');if(!point)return [];
  const [x,y,side]=point,[type,color,highlight]=style;
  const press=key==='press',wood=type==='day'||type==='night';
  const bias=type==='day'?.25:theme==='light'?.48:.12;
  const note=wood&&press&&(presses===1||(presses*.618033989+bias)%1<.66);
  const phase=(sequence*.414213562+(type==='day'?.63:theme==='light'?.35:0))%1;
  const n=(note?2:3)+Math.floor(phase*3);
  const size=(low?.82:1)*(far?1.11:1);
  const lift=(press?1:far?.83:.66)*(lite?.74:1);
  const burst=[];
  // Mobile wood tap: non-repeating warm motes, fast initial expansion, then a soft fade.
  for(let i=0;i<min(n,lite?2:low?3:5);i++){
    const angle=(phase*100+i*38.1966)%100;
    burst.push({kind:'mote',x,y:y-4,color,life:(590+angle*3.5)*(lite?.63:press?1:.79),
      d:(1.9+((i+sequence)*7%4)*.62)*size,dx:side*(angle*.76-18)*lift,dy:(-25-angle*7%60)*lift});
  }
  // Never repeat the fan's existing heart stamps. Only add light on a confirmed tier.
  const kind=note?type:wood?'glint':type;
  const drift=(34+110*((sequence*.754877666)%1))*.304;
  const d=note?(type==='day'?34:30):kind==='petal'?29:kind==='foil'?15:kind==='prism'?25:24;
  burst.push({kind,x,y,side,color:note?color:highlight,life:(note?(type==='day'?800:940):press?835:590)*(lite?.68:1),
    d:d*size,dx:side*(note?type==='day'?38+((sequence*.754877666)%1-.5)*16:drift:19+[0,13,-6,7,1][sequence%5])*lift,
    dy:-(note?type==='day'?83:110:press?76:59)*lift});
  // The motion-kit contact glints are finite, staggered and separate. No connecting stroke.
  if(!lite)for(let i=0;i<(low||theme==='fan'?1:3);i++){
    burst.push({kind:'spark',x,y,delay:i*18,life:330+i*55,d:(9+i*2)*size,
      color:theme==='rose'?'#cd426b':type==='day'?'#ac5c18':color,
      dx:side*[-14,29,8][i]*lift,dy:[-32,-25,-49][i]*lift});
  }
  return burst;
}
function draw(p,u,ctx,stamp,margin,opacity){
  let scale=1,angle=0,alpha=1,x=p.x,y=p.y;
  if(p.kind==='mote'){
    const v=1-(1-u)**1.62,q=unit(v/.22),r=unit((v-.22)/.78);
    x+=p.dx*(.55*q+.45*r);y+=p.dy*(.24*q+.76*r);
    scale=.4+.68*q-.6*r;alpha=.94*(1-r);
  }else if(p.kind==='day'){
    const v=1-(1-u)**1.65;
    x+=p.dx*v+13*p.side*sin(v*PI*1.26);y+=p.dy*v;
    alpha=min(1,.5+8*u,(1-u)*2.3);angle=-21+37*v;
    scale=u<.2?.45+u*2.75:1-.25*(u-.2);
  }else if(p.kind==='night'){
    const v=1-(1-u)**1.62,q=unit(v/.18),r=unit((v-.18)/.36),s=unit((v-.54)/.46);
    x+=14*p.side*q+(p.dx-6*p.side)*r-8*p.side*s;
    y+=p.dy*(.23*q+.42*r+.35*s);
    angle=-22+28*q+9*r-24*s;scale=.5+.53*q-.03*r-.24*s;alpha=(.9+.1*q-.08*r)*(1-s);
  }else{
    const spark=p.kind==='spark',q=unit(u/(spark?.22:.14)),r=unit((u-(spark?.22:.14))/(spark?.78:.30)),s=unit((u-.44)/.56);
    x+=p.dx*(spark?.45*q+.55*r:.33*q+.78*r-.29*s);
    y+=p.dy*(spark?.44*q+.56*r:.31*q+.41*r+.28*s);
    angle=spark?13*q+44*r:-18+12*q+16*r+12*s;
    scale=spark?.37+.63*q-.85*r:.36+.64*q-.08*r-.30*s;
    alpha=spark?(.3+.7*q)*(1-r):(.5+.5*q-.08*r)*(1-s);
  }
  const d=p.d*scale;
  alpha*=opacity*margin(x,y,d*.73);
  if(alpha<.035)return false;
  if(p.kind==='mote'||p.kind==='day'||p.kind==='night'){
    ctx.save();ctx.translate(x,y);ctx.globalAlpha=alpha;ctx.rotate(angle*PI/180);
    ctx.shadowBlur=5;ctx.shadowColor='#ffca77bd';
    if(p.kind==='mote'){
      ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(0,0,d/2,0,PI*2);ctx.fill();
    }else{
      const day=p.kind==='day';
      ctx.scale(d/36,d/36);ctx.translate(-18,day?-19:-24);
      if(day){
        ctx.lineWidth=2.1;ctx.strokeStyle='#fff4c4';ctx.stroke(noteDay);ctx.fillStyle='#722800';ctx.fill(noteDay);
      }else{
        ctx.fillStyle='#ffedbb';ctx.fill(noteNight);ctx.fillStyle='#fff9da';ctx.fill(shine);
      }
    }
    ctx.restore();
  }else{
    const kind=p.kind==='spark'?'glint':p.kind;
    if(kind!=='petal')stamp('fog',x,y,d*1.65,d*1.65,0,p.color,alpha*.38);
    stamp(kind,x,y,d,d,angle*PI/180,p.color,alpha);
  }
  return true;
}
w.YulianContact=Object.freeze({create,draw});
})(window);
