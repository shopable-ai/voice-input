'use strict';
// No paths, object URLs, metadata, SVGs or caller-supplied HTML reach the renderer.
async function readPicture(file) {
  if (file.size > 3 * 1024 * 1024) throw Error('图片超过 3 MiB，请先缩小再选。');
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); }
  catch { throw Error('已无法读取原图，请重新选择本机文件。'); }
  if (![137,80,78,71,13,10,26,10].every((byte,i) => byte === bytes[i])) {
    throw Error('只支持静态 PNG，请重新选图。');
  }
  const bad = '图片损坏或不完整，请重新导出 PNG。';
  const view = new DataView(bytes.buffer);
  const type = i => String.fromCharCode(...bytes.subarray(i+4, i+8));
  if (bytes.length < 45 || type(8) !== 'IHDR' || view.getUint32(8) !== 13) throw Error(bad);
  const w = view.getUint32(16), h = view.getUint32(20);
  if (!w || !h || Math.max(w,h) > 4096 || w*h > 12000000) throw Error('请选单边不超过 4096、总像素不超过 1200 万的图片。');
  let end = false;
  for (let i = 8; i + 12 <= bytes.length;) {
    const chunk = type(i), size = view.getUint32(i);
    if (chunk === 'acTL') throw Error('请导出一帧静态 PNG 再选。');
    i += 12 + size;
    if (chunk === 'IEND') { end = size === 0 && i === bytes.length; break; }
  }
  if (!end) throw Error(bad);
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const scale = Math.min(1, 1200 / Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width*scale));
    canvas.height = Math.max(1, Math.round(bitmap.height*scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#132e36';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/png');
  } catch { throw Error(bad); }
  finally { bitmap?.close(); }
}
