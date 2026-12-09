// 缩略图与视频封面。只在页面里跑，不进 Service Worker。
// 任何一步失败都返回 null —— 缩略图是锦上添花，不能挡住收存。
const MAX = 400;

function drawScaled(src, w, h, max) {
  const scale = Math.min(1, max / Math.max(w || 1, h || 1));
  const cw = Math.max(1, Math.round((w || max) * scale));
  const ch = Math.max(1, Math.round((h || max) * scale));
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(src, 0, 0, cw, ch);
  return new Promise(r => {
    try { cv.toBlob(b => r(b), 'image/webp', 0.82); }
    catch { cv.toBlob(b => r(b), 'image/jpeg', 0.8); }
  });
}

async function imgThumb(blob, max) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('图片读不出来'));
      i.src = url;
    });
    return await drawScaled(img, img.naturalWidth, img.naturalHeight, max);
  } finally { URL.revokeObjectURL(url); }
}

export async function imageThumb(blob, max = MAX) {
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      const out = await drawScaled(bmp, bmp.width, bmp.height, max);
      bmp.close?.();
      if (out) return out;
    }
    return await imgThumb(blob, max);
  } catch { return null; }
}

export async function videoFrame(blob, time = 0.2, max = MAX) {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.src = url; v.muted = true; v.playsInline = true; v.preload = 'auto';
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('视频加载超时')), 9000);
      v.onloadeddata = () => { clearTimeout(t); res(); };
      v.onerror = () => { clearTimeout(t); rej(new Error('视频读不出来')); };
    });
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    const at = Math.min(Math.max(0.05, Number(time) || 0.2), dur ? Math.max(0.1, dur - 0.1) : 0.2);
    await new Promise(res => {
      let done = false;
      const fin = () => { if (!done) { done = true; res(); } };
      v.onseeked = fin;
      setTimeout(fin, 4000);
      try { v.currentTime = at; } catch { fin(); }
    });
    if (!v.videoWidth) return null;
    return await drawScaled(v, v.videoWidth, v.videoHeight, max);
  } catch { return null; }
  finally { URL.revokeObjectURL(url); v.removeAttribute('src'); v.load?.(); }
}

// 时长与画面尺寸，用于列表上标 03:41 这种信息
export async function videoMeta(blob) {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.src = url; v.muted = true; v.playsInline = true; v.preload = 'metadata';
  try {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('超时')), 8000);
      v.onloadedmetadata = () => { clearTimeout(t); res(); };
      v.onerror = () => { clearTimeout(t); rej(new Error('读不出来')); };
    });
    return { duration: Number(v.duration) || 0, width: v.videoWidth || 0, height: v.videoHeight || 0 };
  } catch { return null; }
  finally { URL.revokeObjectURL(url); v.removeAttribute('src'); v.load?.(); }
}

// 列表用哪张图：优先用户指定的封面，其次第一张图，再其次视频的第一帧。
export function pickCover(item = {}) {
  const files = (item.files || []).filter(f => f.mime?.startsWith('image/') || f.mime?.startsWith('video/'));
  if (!files.length) return null;
  const want = item.ext?.cover?.sha256;
  const hit = want && files.find(f => f.sha256 === want);
  if (hit) return { ...hit, time: Number(item.ext.cover.time) || 0 };
  const image = files.find(f => f.mime.startsWith('image/'));
  const video = files.find(f => f.mime.startsWith('video/'));
  return image || { ...video, time: video.mime.startsWith('video/') ? 0.3 : 0 };
}
