'use strict';
// Prototype classify/formatText and PRD 4.2, 11.1; RN logical points.
const FORMATS=Object.freeze(['plain','h1','h2','h3','h4','nl','nn','list','todo','quote','bold','cancel']);
const SECTOR={h3:0,h4:0,bold:1,nl:2,nn:2,quote:3,h2:4,h1:4,list:5,cancel:6,todo:7};
const FAR=new Set(['h4','h1','nn']);
const LABELS=Object.freeze({plain:'普通文字',h1:'H1',h2:'H2',h3:'H3',h4:'H4',nl:'换行',nn:'双换行',list:'列表',todo:'待办',quote:'引用',bold:'加粗',cancel:'取消'});
// Freeze this once at touch-down. Captions and the keyboard can move the board mid-gesture.
function downThreshold(available){
 return Number.isFinite(available)?Math.max(56,Math.min(100,Math.floor(available-8))):100;
}
function classify(dx,dy,previous='plain',downFar=100){
 if(!Number.isFinite(dx)||!Number.isFinite(dy))return 'cancel';
 const r=Math.hypot(dx,dy);
 if(r<(previous==='plain'?28:23))return 'plain';
 const angle=Math.atan2(dy,dx)/(Math.PI/4);
 let sector=(Math.round(angle)+8)%8;
 const prev=SECTOR[previous];
 if(prev!==undefined&&Math.abs(((angle-prev+12)%8)-4)<=.5+4/45)sector=prev;
 const far=(sector===2?downFar:75)-(FAR.has(previous)&&prev===sector?8:0);
 return [r>=far?'h4':'h3','bold',r>=far?'nn':'nl','quote',r>=far?'h1':'h2','list','cancel','todo'][sector];
}
function clampKnob(dx,dy,radius){
 const d=Math.hypot(dx,dy),scale=d>radius?radius/d:1;
 return {x:dx*scale,y:dy*scale};
}
function literal(text){
 return text.trim().replace(/\r\n?|\n/g,' ').replace(/[\\*_\[\]#><\x60!|~]/g,'\\$&').replace(/^[-+]([ \t])/, '\\$&').replace(/^(\d+)([.)])(?=\s)/,'$1\\$2');
}
function renderAppend(base,intent,raw){
 if(typeof base!=='string'||typeof raw!=='string'||!raw.trim()||!FORMATS.includes(intent)||intent==='cancel')throw Error('invalid-markdown-intent');
 const t=literal(raw),sep=base&&!base.endsWith('\n')?'\n':'';
 const lead=base.endsWith('\n\n')||!base?'':base.endsWith('\n')?'\n':'\n\n';
 const h={h1:'# ',h2:'## ',h3:'### ',h4:'#### '};
 if(h[intent])return lead+h[intent]+t+'\n';
 if(intent==='list'||intent==='todo')return sep+(intent==='todo'?'- [ ] ':'- ')+t+'\n';
 if(intent==='quote')return sep+'> '+t+'\n';
 const space=/^\s*$/.test(base)||base.endsWith('\n')?'':' ';
 if(intent==='bold')return space+'**'+t+'**';
 if(intent==='nl'||intent==='nn')return t+(intent==='nn'?'\n\n':'\n');
 return space+t;
}
module.exports={FORMATS,LABELS,downThreshold,classify,clampKnob,renderAppend};
