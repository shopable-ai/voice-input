from pathlib import Path
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
old_path=root.parent/'voice-input-r1.14.html'
old=old_path.read_text() if old_path.exists() else None
with sync_playwright() as p:
 b=p.chromium.launch();page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def open_list(content):
  page.evaluate("""() => {
    let stored = JSON.stringify({devices: ['Mac A', 'Mac B', 'Windows'].map(name => ({name, online: name !== 'Windows'}))});
    window.__VOICE_LAB_STORAGE__ = {getItem: () => stored, setItem: (key, value) => { stored = value; }};
  }""")
  page.set_content(content,wait_until='load');page.click('#more');page.click('#openDevices')
 old_h=None
 if old is not None:
  open_list(old);old_h=page.locator('#deviceList').bounding_box()['height'];assert page.locator('#deviceList .device-row').count()==3
 open_list(s);rows=page.locator('#deviceList .device-row');new_h=page.locator('#deviceList').bounding_box()['height'];assert rows.count()==3
 if old_h is not None:
  assert new_h<old_h;print(f'Configured list height: {old_h:.0f}px -> {new_h:.0f}px; reduction {(1-new_h/old_h)*100:.1f}%')
 else: print(f'Configured list height: {new_h:.0f}px (R1.14 baseline not supplied)')
 assert rows.locator('.dot').count()==0;assert rows.locator('.device-edit').count()==3
 assert rows.locator('.device-status').all_text_contents()==['可连接','可连接','不可连接']
 assert rows.get_by_role('button', name='选择 Mac A，192.168.1.101:8088，可连接', exact=True).count()==1
 assert rows.get_by_role('button', name='选择 Windows，192.168.1.120:8088，不可连接', exact=True).count()==1
 icons=rows.locator('.device-select > svg[aria-hidden=true]')
 assert icons.count()==3
 marks=[node.locator('path').last.get_attribute('d') for node in icons.all()]
 assert marks[0]==marks[1] and marks[0]!=marks[2]
 assert rows.locator('.device-edit svg').count()==3;assert rows.locator('.device-edit').first.get_attribute('aria-label').startswith('编辑 ');assert page.locator('.network-demo').is_visible()
 def check_rows():
  for row in rows.all():
   icon,name,status,address,edit,select=[row.locator(selector).bounding_box() for selector in ('.device-select > svg','.device-name','.device-status','.device-address','.device-edit','.device-select')]
   assert icon['x']+icon['width']<name['x']
   assert name['y']+name['height']<=status['y']
   assert status['x']+status['width']<=address['x'] or status['y']+status['height']<=address['y']
   assert address['x']+address['width']<=edit['x'] and select['x']+select['width']<=edit['x']
   assert edit['width']>=44 and edit['height']>=44 and select['height']>=44
   assert row.locator('.device-status').evaluate('e=>e.scrollWidth<=e.clientWidth')
 for w,h in [(320,568),(360,640),(390,844),(844,390)]:
  page.set_viewport_size({'width':w,'height':h});assert page.locator('#deviceSettings .sheet').evaluate('e=>e.scrollWidth<=e.clientWidth')
  check_rows()
  assert all(44<=row.bounding_box()['height']<=46 for row in rows.all())
  print(f'{w}x{h}: readable connection status, compact rows and 44px edit target PASS')
 page.set_viewport_size({'width':320,'height':568});page.click('#closeDevices');page.click('#settingsButton');page.click('#settingsComputer')
 page.evaluate("document.documentElement.style.fontSize='200%'")
 assert page.locator('#settingsDevices').evaluate('e=>e.scrollWidth<=e.clientWidth')
 check_rows()
 page.evaluate("document.documentElement.style.removeProperty('font-size')")
 page.click('#closeSettings');page.click('#more');page.click('#openDevices')
 print('320x568 settings sidebar at 200% text: connection status and action targets PASS')
 rows.last.locator('.device-edit').click()
 page.locator('#demoOnline').evaluate('e=>e.checked=true');page.click('#saveDevice')
 assert rows.last.locator('.device-status').inner_text()=='可连接'
 assert icons.last.locator('path').last.get_attribute('d')==marks[0]
 assert rows.last.locator('.device-select').get_attribute('aria-label').endswith('，可连接')
 page.click('#refreshDeviceStates')
 assert rows.last.locator('.device-status').inner_text()=='可连接'
 long_name='用于验证窄屏列表省略显示并在编辑时恢复的超长工作站名称'
 rows.first.locator('.device-edit').click();page.fill('#deviceName',long_name);page.fill('#deviceAddr','very-long-workstation-name.local:8088');page.click('#saveDevice');assert rows.count()==3;assert rows.first.locator('.device-name').evaluate('e=>e.scrollWidth>e.clientWidth');assert rows.first.locator('.device-address').evaluate('e=>e.scrollWidth>e.clientWidth');rows.first.locator('.device-edit').click();assert page.locator('#deviceName').input_value()==long_name;assert page.locator('#deviceAddr').input_value()=='very-long-workstation-name.local:8088';page.click('#cancelDevice');page.click('#closeDevices');page.locator('#tabs .tab').nth(1).click();page.click('#more');page.click('#openDevices');assert rows.first.locator('.device-select').get_attribute('aria-pressed')=='true';page.click('#scanLAN');assert page.locator('#scanResults .scan-result').count()==4;page.click('#closeScan');assert rows.count()==3;assert not errors,errors;print('Long fields, edit full values, current target, scan preserved PASS');b.close()
