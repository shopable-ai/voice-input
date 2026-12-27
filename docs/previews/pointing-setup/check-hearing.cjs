const assert = require('node:assert/strict')
const {pathToFileURL} = require('node:url')
const path = require('node:path')
const {cases, decide, modes} = require('./hearing.js')
// correct, false reject, false start, B against script/marker, false A, wrong destination, false enable, extra clean utterances
const expected = [[2,11,0,2,0,1,0,12],[4,9,1,2,2,1,0,10],[8,5,2,2,2,1,0,6],[4,10,1,0,2,0,0,10],[4,9,1,2,2,1,3,10],[2,12,2,0,0,0,0,7]]
for (const [i,m] of modes.entries()) {
  const count = Array(8).fill(0)
  for (const c of cases) {
    const want=c[3], got=decide(c,m)
    if (want && want===got) count[0]++
    if (want && !got) count[1]++
    if (got && got!==want) count[{进入:2,B:3,A:4,A直写:5,启用:6}[got]]++
    if (want && want!==got) {
      if(m==='七版' && want==='A') continue
      const clean=m==='七版'?cases[28]:cases[want==='进入'?0:11]
      assert.equal(decide(clean,m),want)
      count[7]++
    }
  }
  console.log(m,count.join(' / '))
  assert.deepEqual(count,expected[i])
}
async function run(){
  const browser=await require('playwright').chromium.launch()
  try {
    const page=await browser.newPage()
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(pathToFileURL(path.join(__dirname,'hearing.html')).href)
    for(const width of [1200,375,320]){
      await page.setViewportSize({width,height:800})
      for (const [i,c] of cases.entries()) {
        await page.selectOption('#pick',{index:i})
        assert.ok((await page.textContent('#heard')).includes(c[2]))
        const action=decide(c,'七版')
        assert.equal(Boolean(await page.textContent('#risk')),!!action&&!c[3])
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        if (!action && c[3]==='进入') {
          await page.click('#retry')
          assert.match(await page.textContent('#result'),/暂定 A|只打开向导/)
        }
        await page.click('#next')
        assert.equal(await page.locator('#pick').evaluate(e=>e.selectedIndex),(i+1)%cases.length)
      }
      console.log(width,cases.length,'OK')
    }
    assert.deepEqual(errors,[])
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
