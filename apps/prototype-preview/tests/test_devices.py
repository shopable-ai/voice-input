from pathlib import Path
from playwright.sync_api import sync_playwright
root = Path(__file__).resolve().parents[1]
s=(root/'voice-input.html').read_text()
with sync_playwright() as p:
 b=p.chromium.launch();page=b.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.evaluate('''() => {
  const devices = ['Mac A', 'Mac B', 'Windows'].map((name, index) => ({id: 'd' + index, name, online: name !== 'Windows'}));
  let seed = JSON.stringify({devices, target: 0, md: '原文稿', microphoneAuthorized: true, sound: false, haptic: false});
  window.__VOICE_LAB_STORAGE__ = {getItem: () => seed, setItem: (key, value) => {
    if (window.failDeviceSave) throw new Error('Storage unavailable');
    seed = value;
  }};
 }''');page.set_content(s,wait_until='load');state=lambda:page.evaluate('__voiceDemo.state')
 page.click('#more');assert page.locator('#menu button:visible').all_text_contents()==['发送到电脑','电脑连接','设置'];page.click('#openDevices');assert page.locator('#more').get_attribute('aria-expanded')=='false';assert page.locator('#deviceSettings').is_visible() and page.locator('#deviceListPanel').is_visible() and page.locator('#scanLAN').is_visible() and page.locator('#deviceForm').is_hidden();assert page.locator('#backDevice').count()==0;assert page.locator('#deviceList .device-row').count()==3;assert page.locator('#phoneIP').inner_text()=='192.168.1.36';assert page.locator('#phoneIP').evaluate('e=>e.tagName==="SPAN" && !e.isContentEditable');assert page.locator('#networkPrefix').text_content()=='192.168.1.0/24';assert page.locator('#networkPrefix').evaluate('e=>e.classList.contains("sr-only")');assert page.locator('#detectIP').count()==0;assert page.locator('.network-box input').count()==0;initial=state();page.click('#scanLAN');assert page.locator('#scanDrawer').is_visible() and page.locator('#scanResults .scan-result').count()==4 and page.locator('#scanResults button:disabled').count()==3;assert page.locator('#deviceSettings').evaluate('e=>e.inert');page.click('#closeScan');assert page.locator('#deviceForm').is_hidden() and page.locator('#deviceListPanel').is_visible();page.click('#scanLAN');page.locator('#scanResults button:enabled').first.click();assert page.locator('#deviceForm').is_visible() and page.locator('#deviceListPanel').is_visible() and page.locator('#scanDrawer').is_hidden();assert page.locator('#deviceName').input_value()=='Mac 研发机';assert page.locator('#deviceAddr').input_value()=='192.168.1.135:8088';assert state()['target']==initial['target'] and len(state()['devices'])==3;page.click('#cancelDevice');assert page.locator('#deviceForm').is_hidden() and page.locator('#deviceListPanel').is_visible();print('Menu direct entry, list + discovery coexist, scan from list, explicit draft selection, inline cancel PASS')
 page.click('#newDevice');assert page.locator('#deviceForm').is_visible() and page.locator('#deviceListPanel').is_visible();assert page.locator('#deviceForm .prefix-field label').all_text_contents()==['地址','配对码','名称'];assert page.locator('#demoOnline').is_hidden();assert page.get_by_text('演示选项',exact=True).count()==0;page.fill('#deviceName','保留草稿');page.fill('#deviceAddr','192.168.1.200:8088');page.fill('#deviceCode','123456');page.click('#scanLAN');page.click('#rescan');assert page.locator('#scanResults .scan-result').count()==4;page.click('#closeScan');assert page.locator('#deviceForm').is_visible() and page.locator('#deviceName').input_value()=='保留草稿' and page.locator('#deviceAddr').input_value()=='192.168.1.200:8088' and page.locator('#deviceCode').input_value()=='123456';page.click('#scanLAN');page.keyboard.press('Escape');assert page.locator('#scanDrawer').is_hidden() and page.locator('#deviceSettings').is_visible();page.click('#scanLAN');page.locator('#scanDrawer').click(position={'x':10,'y':10});assert page.locator('#scanDrawer').is_hidden();page.click('#scanLAN');page.click('#manualConnect');assert page.locator('#deviceAddr').evaluate('e=>document.activeElement===e');assert state()['target']==initial['target'];assert not page.locator('#deviceSettings').evaluate('e=>e.inert');page.fill('#deviceAddr','192.168.1.101:8088');page.click('#saveDevice');assert '已有设备' in page.locator('#deviceError').inner_text();page.click('#cancelDevice');print('Manual entry, prefix order, duplicate guard, readonly IP, draft retention, X/Esc/backdrop/manual close PASS')
 page.locator('#deviceList .device-edit').first.click();assert page.locator('#formTitle').inner_text()=='编辑电脑' and page.locator('#deviceTitle').inner_text()=='电脑连接';page.fill('#deviceName','Mac 主控机');page.click('#saveDevice');assert state()['devices'][0]['name']=='Mac 主控机' and len(state()['devices'])==3 and state()['target']==initial['target'];assert page.locator('#deviceForm').is_hidden();page.click('#closeDevices');page.click('#tabs .add');assert page.locator('#deviceListPanel').is_visible() and page.locator('#deviceForm').is_hidden();page.click('#closeDevices');page.click('#more');page.click('#openSettings');assert page.locator('.demo-details').is_hidden();assert page.locator('#settings #openDevices').count()==0;page.click('#openPipeline');page.select_option('#processProfile','ai');assert page.locator('#simulateFailure').is_hidden();page.click('#closeSettings');print('Edit/save in place, plus shortcut, developer controls excluded from ordinary UI PASS')
 pencil = page.get_by_role('button', name='编辑 Mac 主控机', exact=True)
 page.click('#more');page.click('#openDevices')
 refresh = page.get_by_role('button', name='刷新状态', exact=True)
 before_refresh = state()
 assert refresh.evaluate('e=>e.closest(".device-list-head")?.querySelector("#listTitle")?.textContent==="已配置电脑"')
 refresh.press('Enter')
 assert state()==before_refresh and page.locator('#deviceForm').is_hidden()
 assert refresh.evaluate('e=>document.activeElement===e')
 pencil.press('Enter')
 assert pencil.get_attribute('aria-expanded')=='true'
 assert page.locator('#deviceAddr').input_value()==before_refresh['devices'][0]['addr']
 assert page.locator('#deviceName').input_value()==before_refresh['devices'][0]['name']
 assert page.locator('#deviceAddr').evaluate('e=>document.activeElement===e')
 page.fill('#deviceName','未保存的名称')
 page.click('#cancelDevice')
 assert state()==before_refresh and pencil.get_attribute('aria-expanded')=='false'
 assert pencil.evaluate('e=>document.activeElement===e')
 page.click('#closeDevices')

 page.click('#more');page.click('#openDevices')
 overlay=page.locator('#deviceSettings')
 title=page.locator('#deviceTitle')
 title.click()
 assert overlay.is_visible()
 pencil.click()
 page.fill('#deviceName','未保存的名称')
 heading=title.bounding_box()
 shadow=(heading['x']+heading['width']/2, 8)
 assert page.evaluate('([x,y])=>document.elementFromPoint(x,y).id',shadow)=='deviceSettings'
 page.mouse.move(heading['x']+heading['width']/2,heading['y']+heading['height']/2)
 page.mouse.down();page.mouse.move(*shadow,steps=5);page.mouse.up()
 assert overlay.is_visible()
 page.mouse.click(*shadow)
 assert overlay.is_hidden() and page.locator('#deviceForm').is_hidden()
 assert page.locator('#more').evaluate('e=>document.activeElement===e')
 assert state()==before_refresh
 print('Outside click closes the device sheet and restores focus; inside click and drag stay open PASS')

 def check_edit_actions():
  actions = page.locator('#deviceForm .device-actions')
  delete = actions.get_by_role('button', name='删除电脑', exact=True)
  assert delete.evaluate('e=>e.previousElementSibling.id==="saveDevice"')
  check, save, trash = [actions.locator(selector).bounding_box() for selector in ('#testDevice', '#saveDevice', '#deleteDevice')]
  assert trash['width']==trash['height']==44
  assert check['x']+check['width'] < save['x'] and save['x']+save['width'] < trash['x']
  assert check['y']==save['y']==trash['y']
  assert actions.evaluate('e=>e.scrollWidth<=e.clientWidth')

 # The square delete action stays on the same row, including within the settings sidebar.
 for w,h in [(320,568),(360,640),(390,844),(844,390)]:
  page.set_viewport_size({'width':w,'height':h})
  page.click('#more');page.click('#openDevices')
  assert page.locator('#deviceSettings .sheet').evaluate('e=>e.scrollWidth<=e.clientWidth')
  assert page.locator('#closeDevices').is_visible()
  page.click('#newDevice')
  assert page.locator('#deleteDevice').is_hidden()
  assert page.locator('#deviceSettings .sheet').evaluate('e=>e.scrollWidth<=e.clientWidth')
  page.click('#scanLAN')
  assert page.locator('#scanDrawer .sheet').evaluate('e=>e.scrollWidth<=e.clientWidth')
  assert page.locator('#closeScan').is_visible()
  page.click('#closeScan')
  assert page.locator('#deviceForm').is_visible() and page.locator('#deviceListPanel').is_visible()
  page.locator('#deviceList .device-edit').first.click()
  check_edit_actions()
  page.click('#closeDevices')
  assert page.locator('#deviceSettings').is_hidden()
  print(f'Responsive management, discovery, and square delete action {w}x{h} PASS')
 page.set_viewport_size({'width':320,'height':568})
 page.click('#settingsButton');page.click('#settingsComputer')
 page.locator('#deviceList .device-edit').first.click()
 check_edit_actions()
 page.click('#closeSettings')
 page.set_viewport_size({'width':390,'height':844})
 page.evaluate("""() => {
  const storage = window.__VOICE_LAB_STORAGE__;
  const saved = JSON.parse(storage.getItem());
  saved.deliveries = [{id: 'older', deviceId: 'd0', name: 'Mac 主控机', status: 'pending', kind: 'segment', text: '保留在原电脑的旧段'}];
  storage.setItem('', JSON.stringify(saved));
 }""")
 page.set_content(s,wait_until='load')
 page.click('#more');page.click('#openDevices')
 rows=page.locator('#deviceList .device-row')
 choices=rows.locator('.device-select')
 before=state()
 rows.nth(1).locator('.device-name').click()
 assert choices.nth(1).get_attribute('aria-pressed')=='true' and choices.first.get_attribute('aria-pressed')=='false'
 assert state()['target']==1 and page.locator('#tabs [data-device-id=d1]').get_attribute('aria-selected')=='true'
 assert state()['md']==before['md'] and state()['deliveries']==before['deliveries'] and state()['devices']==before['devices']
 assert page.locator('#deviceSettings').is_visible() and page.locator('#deviceForm').is_hidden()
 rows.nth(2).locator('.device-edit').click()
 assert state()['target']==1 and page.locator('#deviceName').input_value()=='Windows'
 page.fill('#deviceName','未保存的名称')
 choices.nth(2).focus();page.keyboard.press('Space')
 assert choices.nth(2).evaluate('e=>document.activeElement===e') and choices.nth(2).get_attribute('aria-pressed')=='true'
 assert state()['target']==2 and state()['targetProblem']=='offline' and page.locator('#deviceName').input_value()=='未保存的名称'
 page.click('#cancelDevice');page.click('#closeDevices')
 page.set_content(s,wait_until='load')
 assert page.locator('#tabs [data-device-id=d2]').get_attribute('aria-selected')=='true'
 page.click('#settingsButton');page.click('#settingsComputer')
 choices.first.press('Enter')
 assert choices.first.get_attribute('aria-pressed')=='true' and state()['target']==0
 page.click('#closeSettings')
 page.click('#more');page.click('#openDevices')
 assert choices.first.get_attribute('aria-pressed')=='true'
 rows.nth(1).locator('.device-address').click()
 page.click('#closeDevices')
 knob=page.locator('#thumbDisc').bounding_box()
 page.mouse.move(knob['x']+knob['width']/2,knob['y']+knob['height']/2)
 page.mouse.down();assert state()['active'];page.mouse.up()
 page.wait_for_function("__voiceDemo.state.deliveries.some(r=>r.deviceId==='d1' && r.status==='sent')")
 assert state()['deliveries'][0]==before['deliveries'][0]
 print('Click address/name or press Space to select, persistent selection, next segment goes to the selected computer PASS')

 page.click('#more');page.click('#openDevices')
 before=state()
 rows.first.locator('.device-edit').click()
 delete=page.get_by_role('button',name='删除电脑',exact=True)
 messages=[]
 def dismiss(dialog):
  messages.append(dialog.message)
  dialog.dismiss()
 page.once('dialog',dismiss);delete.press('Enter')
 assert 'Mac 主控机' in messages[0] and '重新添加' in messages[0] and '待发送记录会保留' in messages[0]
 assert state()==before and page.locator('#deviceForm').is_visible()
 page.evaluate('window.failDeviceSave=true')
 page.once('dialog',lambda dialog:dialog.accept());delete.click()
 assert state()==before and page.locator('#deviceError').inner_text()=='删除未保存，请重试。'
 page.evaluate('window.failDeviceSave=false')
 page.once('dialog',lambda dialog:dialog.accept());delete.click()
 assert [d['id'] for d in state()['devices']]==['d1','d2'] and state()['target']==0
 assert choices.first.get_attribute('aria-pressed')=='true' and page.locator('#tabs [data-device-id=d1]').get_attribute('aria-selected')=='true'
 rows.first.locator('.device-edit').click()
 page.once('dialog',lambda dialog:dialog.accept());delete.click()
 assert [d['id'] for d in state()['devices']]==['d2'] and state()['target']==-1 and state()['targetProblem']=='unselected'
 assert page.locator('#deviceList .device-select[aria-pressed=true]').count()==0
 assert state()['md']==before['md'] and state()['deliveries']==before['deliveries']
 page.click('#closeDevices');page.click('#more');page.click('#send')
 page.locator('.delivery-row.pending button').click()
 assert state()['deliveries']==before['deliveries']
 page.set_content(s,wait_until='load')
 assert [d['id'] for d in state()['devices']]==['d2'] and state()['target']==-1 and state()['deliveries']==before['deliveries']
 print('Cancel and failed save keep the row, deleting another computer keeps the current target, deleting the current computer clears selection PASS')
 assert not errors,errors;print('ALL DEVICE TESTS PASS; JS errors:',errors);b.close()
