// Rasterize only the isolated artwork from the archived, locally authored cloudsea study.
// No preview script, network, sample audio, text, control or simulated state is loaded.
const { chromium } = require('playwright');
const { mkdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const src = path.resolve(__dirname, '../../../docs/voice-input-visual-design');
const dest = path.resolve(__dirname, '../assets/cloudsea');
const read = name => readFileSync(path.join(src, name), 'utf8');
const html = read('preview.html');
const mic = html.match(/<symbol id="mic".*?<\/symbol>/)[0];
const css = read('cloud.css');
(async () => {
  mkdirSync(dest, {recursive:true});
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:960,height:960}});
    await page.route('**/*', r => r.abort());
    async function sprite(name, width, height, markup, extra='') {
      await page.setViewportSize({width,height});
      await page.setContent(`<!doctype html><style>${css}
        *{margin:0;box-sizing:border-box;animation:none!important}
        #root{position:relative;width:100%;height:100%;overflow:hidden}
        body,html{height:100%;background:transparent!important}
        ${extra}</style><div id="root" class="cloud">${markup}</div>`);
      await page.screenshot({path:path.join(dest,name+'.png'), omitBackground:true});
    }
    // Same authored symbols and dimensions as the archived header, rendered at 3x.
    for (const id of ['mobile','screen','gear','paper','split','voiceView']) {
      const symbol=html.match(new RegExp('<symbol id="'+id+'".*?</symbol>'))[0];
      const px=(id==='gear'?22:21)*3;
      await sprite('top-'+id.toLowerCase(),px,px,
        `<svg width="${px}" height="${px}" fill="none" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${symbol}<use href="#${id}"/></svg>`);
    }
    await sprite('top-selection',120,120,'<div/>',
      '#root{border-radius:50%;background:linear-gradient(155deg,#fff4da,#ffce97);box-shadow:inset 0 3px 3px #ffffffe0}');
    if (process.argv.includes('--header-only')) return;
    await sprite('mic',128,128,`<svg width="128" height="128" fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${mic}<use href="#mic"/></svg>`);
    await sprite('rays',640,640,'<div class="rays"></div>','.cloud .rays{width:100%;top:50%;left:50%}');
    await sprite('orbit',780,780,'<div class="orbit"></div>',
      '.orbit{height:702px;position:absolute;top:5%;left:5%;border-radius:50%}.orbit::before{position:absolute;content:"";border-radius:50%}.cloud .orbit::after{display:none}');
    for (const [i,name] of ['gold','ember','ice','peach','indigo'].entries()) {
      await sprite(name,128,128,'<div id="stage"><div class="orbit"><i></i><i></i><i></i><b></b><b></b></div></div>',
        `#root #stage{position:static;translate:none}.cloud .orbit{width:128px;height:128px;box-shadow:none}.cloud #stage .orbit>*{display:none;position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border-radius:50%}
        .cloud #stage .orbit>:nth-child(${i+1}){display:block;${i<3?'zoom:2':'width:48px'}}`);
    }
    await sprite('fan',320,160,`<svg viewBox="0 0 320 160" width="320" height="160">
      <defs><linearGradient id="lit"><stop stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity=".11"/></linearGradient></defs>
      <path d="M8 80L260 5Q310 0 310 80Q310 160 260 155Z" fill="url(#lit)" stroke="#fff" stroke-width="1.5"/></svg>`);
    await sprite('shade',8,512,'<div></div>', '#root{background:'+css.match(/background:(linear-gradient\(180deg,[^)]*\))/)[1]+'}');
  } finally { await browser.close(); }
})();
