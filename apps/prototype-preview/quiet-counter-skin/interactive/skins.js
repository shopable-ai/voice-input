'use strict';
// Art coordinates in 390 × 844 points. All bands are fixed for the whole session.
// The single touch target and all format thresholds live in shared/, never in a skin.
const skins = Object.freeze({
  front: {
    short:'正面', title:'同席静坐 · 正面', version:'R9', floor:'#d3ac81', accent:'#623315',
    layers:[['front',0,844]], note:'按住小木鱼，拖动选择文字格式。'
  },
  overhead: {
    short:'俯视', title:'同席静坐 · 俯视', version:'R11 右图', floor:'#dfb894', accent:'#623315',
    // R11 right panel, original 624 x 1350. Use one plate for every layout.
    layers:[['../../motion-lab/assets/above',0,844]],
    note:'已保留完整席垫和木纹。原图控件处有局部柔化。'
  },
  light: {
    short:'光体', title:'AI 心愿台 · 光体', version:'B', night:true, floor:'#0b1919', accent:'#a3f3dc',
    layers:[['light',0,750]], note:'底部声纹区暂用素底。AI 标识仅为画面装饰。'
  },
  sculpture: {
    short:'雕塑', title:'AI 心愿台 · 雕塑', version:'B', night:true, floor:'#170c08', accent:'#ffce86',
    layers:[['sculpture',0,844]], note:'AI 标识仅为画面装饰。'
  }
});
