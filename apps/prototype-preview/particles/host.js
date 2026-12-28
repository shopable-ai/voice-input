/* Production-preview glue only. Never called from a skin package or from the silent comparison page. */
(()=>{
  'use strict';
  const phone=document.getElementById('phone');
  if(!phone||!window.YulianParticles?.connect||window.particlePreview)return;
  const query=new URLSearchParams(location.search);
  let strength=query.get('particles');
  if(!['off','low','medium'].includes(strength))strength='medium';
  const preset=document.getElementById('still')||document.getElementById('motionPref');
  const host=window.particlePreview=window.YulianParticles.connect({
    // Read the point already accepted by the voice controller. No new input handlers.
    pressPoint(){
      const c=typeof capture==='object'?capture:null;
      if(c?.pointer===-1)return null;
      if(c&&Number.isFinite(c.x)&&Number.isFinite(c.y))return [c.x,c.y];
      return null;
    },
    phone,strength,lite:query.get('lite')==='1',
    petal:!phone.classList.contains('breeze')&&!phone.dataset.scene?'art/petal.png':undefined
  });
  const label=document.createElement('label');
  label.textContent='环境粒子';
  const choice=document.createElement('select');
  choice.id='particleStrength';choice.autocomplete='off';
  for(const [id,title] of [['off','关闭'],['low','轻'],['medium','中']])choice.add(new Option(title,id));
  choice.value=strength;
  choice.addEventListener('change',()=>host.configure({strength:choice.value}));
  label.append(choice);
  preset?.closest('label')?.before(label);
})();
