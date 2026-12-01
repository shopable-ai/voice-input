from pathlib import Path
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
old_path=root.parent/'voice-input-r1.14.html'
old=old_path.read_text() if old_path.exists() else None
with sync_playwright() as p:
 b=p.chromium.launch();page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def open_list(content):
  page.set_content(content,wait_until='load');page.click('#more');page.click('#openDevices')
 old_h=None
 if old is not None:
  open_list(old);old_h=page.locator('#deviceList').bounding_box()['height'];assert page.locator('#deviceList .device-row').count()==3
 open_list(s);rows=page.locator('#deviceList .device-row');new_h=page.locator('#deviceList').bounding_box()['height'];assert rows.count()==3
 if old_h is not None:
  assert new_h<old_h;print(f'Configured list height: {old_h:.0f}px -> {new_h:.0f}px; reduction {(1-new_h/old_h)*100:.1f}%')
 else: print(f'Configured list height: {new_h:.0f}px (R1.14 baseline not supplied)')
 assert page.locator('#deviceList .device-connection-state').count()==0;assert rows.locator('.dot').count()==3;assert rows.locator('.dot.off').count()==1;assert rows.locator('.device-edit').count()==3
 assert rows.locator('.device-edit svg').count()==3;assert rows.locator('.device-edit').first.get_attribute('aria-label').startswith('编辑 ');assert page.locator('.network-demo').is_visible()
 for w,h in [(320,568),(360,640),(390,844),(844,390)]:
  page.set_viewport_size({'width':w,'height':h});assert page.locator('#deviceSettings .sheet').evaluate('e=>e.scrollWidth<=e.clientWidth')
  for row in rows.all():
   r=row.bounding_box();a=row.locator('.device-name').bounding_box();d=row.locator('.device-address').bounding_box();edit=row.locator('button').bounding_box();assert 44<=r['height']<=46 and abs((a['y']+a['height']/2)-(d['y']+d['height']/2))<2;assert a['x']+a['width']<=d['x']+1 and d['x']+d['width']<=edit['x']+1;assert edit['width']>=44 and edit['height']>=44
  print(f'{w}x{h}: single-line and 44px edit target PASS')
 page.set_viewport_size({'width':320,'height':568});rows.first.locator('button').click();page.fill('#deviceName','Mac 超长工作站名称用于验证省略');page.fill('#deviceAddr','very-long-workstation-name.local:8088');page.click('#saveDevice');assert rows.count()==3;assert rows.first.locator('.device-name').evaluate('e=>e.scrollWidth>e.clientWidth');assert rows.first.locator('.device-address').evaluate('e=>e.scrollWidth>e.clientWidth');rows.first.locator('button').click();assert page.locator('#deviceName').input_value()=='Mac 超长工作站名称用于验证省略';assert page.locator('#deviceAddr').input_value()=='very-long-workstation-name.local:8088';page.click('#cancelDevice');page.click('#closeDevices');page.locator('#tabs .tab').nth(1).click();page.click('#more');page.click('#openDevices');assert rows.first.get_attribute('aria-current')=='true';page.click('#scanLAN');assert page.locator('#scanResults .scan-result').count()==4;page.click('#closeScan');assert rows.count()==3;assert not errors,errors;print('Long fields, edit full values, current target, scan preserved PASS');b.close()
