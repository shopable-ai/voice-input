from pathlib import Path
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
with sync_playwright() as p:
 b=p.chromium.launch()
 page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.evaluate("""() => {
  const devices = ['Mac A', 'Mac B', 'Windows'].map(name => ({name, online: true}));
  window.__VOICE_LAB_STORAGE__ = {getItem: () => JSON.stringify({devices}), setItem() {}};
 }""")
 page.set_content(s,wait_until='load')
 page.evaluate("document.querySelector('#phoneIP').textContent='stale';document.querySelector('#networkPrefix').textContent='stale'")
 page.click('#more');page.click('#openDevices');assert page.locator('#phoneIP').inner_text()=='192.168.1.36';assert page.locator('#networkPrefix').text_content()=='192.168.1.0/24'
 for w,h in [(320,568),(360,640),(390,844),(844,390)]:
  page.set_viewport_size({'width':w,'height':h})
  box=page.locator('.network-box').bounding_box();head=page.locator('.lan-head').bounding_box();ip=page.locator('#phoneIP').bounding_box();assert box['height']<=88,box;assert ip['y']>=head['y'] and ip['y']+ip['height']<=head['y']+head['height']+1
  assert page.locator('.network-box').evaluate('e=>e.scrollWidth<=e.clientWidth');assert page.locator('.network-box').evaluate('e=>getComputedStyle(e).borderTopWidth')=='0px';assert page.locator('#scanLAN').bounding_box()['height']>=44;assert page.locator('#newDevice').bounding_box()['height']>=44
  print(f'Compact LAN {w}x{h}: {box["height"]:.0f}px, two visual rows, no overflow PASS')
 page.evaluate("document.querySelector('#phoneIP').textContent='stale';document.querySelector('#networkPrefix').textContent='stale'")
 page.click('#scanLAN');assert page.locator('#phoneIP').text_content()=='192.168.1.36';assert page.locator('#networkPrefix').text_content()=='192.168.1.0/24';assert page.locator('#scanResults .scan-result').count()==4;page.click('#closeScan');assert page.locator('#deviceList .device-row').count()==3;assert not errors,errors
 print('Simulated network refreshed on open/scan, internal prefix retained, existing devices unchanged PASS')
 b.close()
