'use strict';
// The host retains all gestures, recording state, layout and navigation.
(() => {
  const node = id => document.getElementById(id);
  const picture = document.createElement('img');
  picture.id = 'centerPicture';
  picture.alt = '';
  node('home').before(picture);
  const editor = document.createElement('div');
  editor.id = 'personalStyle';
  editor.innerHTML = [
    '<h3>听写背景</h3><p id="pictureNote" role="status"></p>',
    '<input id="pictureFile" type="file" accept="image/png,.png" hidden>',
    '<img alt="待应用的听写背景" id="picturePreview" hidden>',
    '<div class="row"><button id="pickPicture" class="primary">选一张本机图片</button>',
    '<button id="restorePicture">还原</button><button id="cancelPicture">取消</button>',
    '<button class="primary" id="applyPicture">应用</button></div>'
  ].join('');
  node('skin').closest('label').after(editor);
  const key = 'voice-input.center-preview.v1';
  const input = node('pictureFile'), preview = node('picturePreview');
  let pending = '', current = '', request = 0, warning = '';
  function render(message) {
    editor.hidden = !node('phone').classList.contains('cloud');
    preview.hidden = !pending;
    if (pending) preview.src = pending;
    else preview.removeAttribute('src');
    node('pickPicture').hidden = !!pending;
    node('restorePicture').hidden = !!pending || !current;
    node('cancelPicture').hidden = node('applyPicture').hidden = !pending;
    node('pictureNote').textContent = message || (pending ? '预览中。应用后只改变听写画面中央。'
      : warning || (current ? '已应用本机图片。纯文本下隐藏。' : '选择静态 PNG，最多 3 MiB。应用后副本仅保存在此浏览器。'));
  }
  function showNote(message) {
    render(message);
    node('pictureNote').scrollIntoView({block:'nearest'});
  }
  function cancel() { request++; pending = ''; render(); }
  function set(value) {
    current = value;
    if (value) picture.src = value;
    else picture.removeAttribute('src');
    cancel();
  }
  function invalidCopy() {
    warning = '副本无法显示，已恢复默认背景。请重新选图。';
    try { localStorage.removeItem(key); } catch { /* The default remains visible. */ }
    set('');
  }
  picture.onerror = invalidCopy;
  try {
    const stored = localStorage.getItem(key);
    if (stored && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(stored)) set(stored);
    else if (stored) invalidCopy();
    else render();
  } catch {
    warning = '浏览器存储不可用，仍可选图预览。';
    render();
  }
  node('pickPicture').onclick = () => { input.value = ''; input.click(); };
  input.oncancel = () => showNote('已取消选图，原背景不变。');
  input.onchange = async () => {
    const ticket = ++request, file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      const data = await readPicture(file);
      if (ticket !== request) return;
      pending = data;
      render();
      node('applyPicture').focus({preventScroll:true});
      editor.scrollIntoView({block:'nearest'});
    } catch (error) { if (ticket === request) showNote(error.message); }
  };
  function commit(value) {
    try {
      if (value) localStorage.setItem(key,value);
      else localStorage.removeItem(key);
    } catch { showNote('未保存。请检查空间和存储权限后再试。'); return; }
    warning = '';
    set(value);
    node('exit').click();
  }
  node('applyPicture').onclick = () => { if (pending) commit(pending); };
  node('restorePicture').onclick = () => commit('');
  node('cancelPicture').onclick = () => { cancel(); node('pickPicture').focus(); };
  new MutationObserver(cancel).observe(node('overlay'),{attributes:true,attributeFilter:['hidden']});
  new MutationObserver(cancel).observe(editor.parentElement,{attributes:true,attributeFilter:['hidden']});
  node('skin').addEventListener('change',cancel);
  node('themes').addEventListener('click',cancel);
})();
