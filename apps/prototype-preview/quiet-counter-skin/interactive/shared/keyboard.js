'use strict';
// Imported from fan-breeze-v1/fan.js via checks/import.cjs. Local simulation only.
(() => {
  const studio = document.querySelector('.studio');
  const shortcuts = new Set();
  const codeMap={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1],
    KeyD:[1,0],KeyA:[-1,0],KeyW:[0,-1],KeyS:[0,1],KeyQ:[-1,-1],KeyE:[1,-1],KeyZ:[-1,1],KeyC:[1,1]};
  const keyboardId=-1;
  let direction=[0,0];
  function keyMove(far){
    if(capture?.pointer!==keyboardId)return;
    const extent=far?129:49;
    move({pointerId:keyboardId,clientX:direction[0]*extent,clientY:direction[1]*extent});
  }
  function clearKeys(){shortcuts.clear();direction=[0,0]}
  function canStart(e){
    const t=e.target;
    return !launcher && !drag && !capture && !$('voice').hidden && !blocked() && !$('draftEdit').open &&
      $('morePanel').hidden && picker.hidden && !e.metaKey&&!e.altKey&&!e.ctrlKey &&
      (t===$('hold') || t.closest('#previewRail') || directPage(t));
  }
  function directPage(t){
    return t===document.body || t===document.documentElement || t===phone || t===$('home');
  }
  document.addEventListener('keydown',e=>{
    if (e.code==='Space' && canStart(e)){
      e.preventDefault();e.stopImmediatePropagation();
      if(e.repeat)return;
      clearKeys(); begin({pointerId:keyboardId,clientX:0,clientY:0});
      return;
    }
    if (capture?.pointer===keyboardId){
      if(e.key==='Escape'){clearKeys();return}
      if(e.key==='Enter'){e.preventDefault();return}
      if(e.code==='Space'){e.preventDefault();e.stopImmediatePropagation();return}
      if(e.code in codeMap){
        e.preventDefault();
        shortcuts.add(e.code);
        direction=[0,1].map(axis=>Math.sign([...shortcuts].reduce((acc,c)=>acc+codeMap[c][axis],0)));
        keyMove(e.shiftKey);
      }else if(['Digit0','Numpad0','Home'].includes(e.code)){e.preventDefault();clearKeys();keyMove(false)}
      else if(e.key==='Shift')keyMove(true);
    } else if(e.key==='Enter' && directPage(e.target) && !launcher && !drag && !e.repeat && !$('voice').hidden && $('morePanel').hidden && picker.hidden && !e.metaKey&&!e.altKey&&!e.ctrlKey){
      e.preventDefault();
      if(!capture||capture.pointer===null)$('tap').click();
    }
  },true);
  document.addEventListener('keyup',e=>{
    shortcuts.delete(e.code);
    if(capture?.pointer!==keyboardId)return;
    if(e.key==='Shift' && shortcuts.size)keyMove(false);
    if(e.code==='Space'){e.preventDefault();clearKeys();finish(false)}
  },true);
  window.addEventListener('blur',clearKeys);
  // Give Space back to the tray after operating desktop controls with the mouse.
  studio.addEventListener('click',e=>{if(e.detail&&e.target.closest('button'))e.target.closest('button').blur()});
})();
