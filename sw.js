// 离线外壳 + 分享目标。
// 故意写成普通脚本（不是 module）：Safari 与 Firefox 至今不支持 module worker，
// 一写 import，iPhone 上连离线都拿不到。需要的能力都在下面就地实现，不引别的文件。
const CACHE = 'shanju-v3';
const SCOPE = new URL('./', self.location).href;

// 预缓存清单。新增文件要加进来；加漏了也不会白屏（下面按单个文件缓存、失败跳过），
// 只是第一次断网会少那一个。
const SHELL = [
  './', './index.html', './css/app.css',
  './js/main.js',
  './js/kernel/kernel.js', './js/kernel/registry.js', './js/kernel/ui.js',
  './js/kernel/db.js', './js/kernel/blob.js', './js/kernel/backup.js',
  './js/lib/text.js', './js/lib/model.js', './js/lib/search.js',
  './js/lib/zip.js', './js/lib/media.js', './js/lib/legacy.js',
  './js/modules/inbox/index.js', './js/modules/search/index.js',
  './js/modules/capture/index.js', './js/modules/tags/index.js',
  './js/modules/settings/index.js', './js/modules/item/index.js',
  './js/modules/stats/index.js', './js/modules/duplicates/index.js',
  './js/modules/trash/index.js', './js/modules/help/index.js',
  './js/modules/diagnostics/index.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png'
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 逐个加：一个 404 不该让整次安装失败，否则用户永远没有离线能力。
    await Promise.all(SHELL.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('shanju-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data?.type === 'VERSION') e.source?.postMessage({ type: 'VERSION', cache: CACHE });
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);

  if (req.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith(handleShare(req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // 页面导航：先要网络，拿不到再用缓存里的外壳。这样改了 index.html 下次就能看到。
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put('./index.html', fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  // 其余静态资源：先给缓存（快、离线可用），同时后台更新，下次打开就是新的。
  // 旧版是「只读缓存」，装了桌面版的人永远停在第一次的代码上。
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const network = fetch(req).then(res => {
      if (res && res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(network); return hit; }
    const res = await network;
    return res || Response.error();
  })());
});

// ---- 分享目标 ----
// 分享进来时页面可能没开，所以这里直接把条目写进 IndexedDB。
// 条目的规范化（标题、类型、检索文本）留给页面启动时做，这里只保证字段齐全。
async function handleShare(request) {
  try {
    const fd = await request.formData();
    const files = fd.getAll('files').filter(f => f && typeof f === 'object' && f.size > 0);
    const saved = [];
    for (const f of files) saved.push(await saveBlob(f));

    const title = String(fd.get('title') || '').trim();
    const text = String(fd.get('text') || '').trim();
    const url = String(fd.get('url') || '').trim();
    const now = Date.now();

    const item = {
      id: `itm_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      title, note: '', text, url, tags: [], files: saved,
      source: { type: 'share', app: '系统分享', from: '', ref: '' },
      meta: { size: saved.reduce((n, f) => n + f.size, 0) },
      pinned: false, createdAt: now, updatedAt: now, deletedAt: 0
    };
    await idbPut('items', item);
    // 页面开着的话让它主动同步一次，不用手动刷新。
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) c.postMessage({ type: 'SHARED', id: item.id });
    return Response.redirect(`${SCOPE}?shared=1`, 303);
  } catch (err) {
    return new Response(`分享失败：${err.message}`, {
      status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' }
    });
  }
}

async function saveBlob(file) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  const sha = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  const existing = await idbGet('blobs', sha);
  if (!existing) {
    await idbPut('blobs', {
      sha256: sha, blob: new Blob([buf], { type: file.type || 'application/octet-stream' }),
      size: buf.byteLength, at: Date.now()
    });
  }
  return {
    id: sha, sha256: sha,
    name: file.name || `未命名-${sha.slice(0, 6)}`,
    mime: file.type || 'application/octet-stream',
    size: buf.byteLength
  };
}

function openIDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('shanju', 1);
    // 库里还没有这些表时（第一次就是分享进来的），按内核的同一份结构补上。
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('items')) {
        const s = db.createObjectStore('items', { keyPath: 'id' });
        s.createIndex('createdAt', 'createdAt');
        s.createIndex('deletedAt', 'deletedAt');
      }
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'sha256' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('events')) {
        const ev = db.createObjectStore('events', { keyPath: 'id', autoIncrement: true });
        ev.createIndex('ts', 'ts');
      }
      if (!db.objectStoreNames.contains('modules')) db.createObjectStore('modules', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(store, value) {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    t.objectStore(store).put(value);
    t.oncomplete = () => resolve(true);
    t.onerror = () => reject(t.error);
  });
}

async function idbGet(store, key) {
  const db = await openIDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readonly');
    const r = t.objectStore(store).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
