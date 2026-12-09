// 离线外壳 + 分享目标。
// 分享走的是一次 POST /share：先把内容写进 IndexedDB，再跳回首页。
import { saveBlob } from './js/kernel/blob.js';
import { normalizeItem } from './js/lib/model.js';
import { put } from './js/kernel/db.js';

const CACHE = 'shanju-v2';
const SHELL = [
  './', './index.html', './css/app.css',
  './js/main.js', './js/kernel/kernel.js', './js/kernel/registry.js', './js/kernel/ui.js',
  './js/kernel/db.js', './js/kernel/blob.js', './js/kernel/backup.js',
  './js/lib/text.js', './js/lib/model.js', './js/lib/search.js', './js/lib/zip.js', './js/lib/media.js', './js/lib/legacy.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith(handleShare(e.request));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
    return res;
  }).catch(() => hit)));
});

async function handleShare(request) {
  try {
    const fd = await request.formData();
    const files = fd.getAll('files').filter(f => f && f.size > 0);
    const saved = [];
    for (const f of files) saved.push(await saveBlob(f, f.name));
    const title = (fd.get('title') || '').toString();
    const text = (fd.get('text') || '').toString();
    const url = (fd.get('url') || '').toString();
    const item = normalizeItem({
      title, text, url, files: saved,
      source: { type: 'share', app: '系统分享', from: '' }
    });
    await put('items', strip(item));
    return Response.redirect('./?shared=1', 303);
  } catch (err) {
    return new Response(`分享失败：${err.message}`, { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

function strip(item) { const { searchText, ...rest } = item; return rest; }
