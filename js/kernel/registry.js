// 模块注册表：每个模块独立加载、独立报错。一个模块坏掉，只丢它自己的位置。
export const MODULE_ENTRIES = [
  { id: 'inbox', path: '../modules/inbox/index.js' },
  { id: 'search', path: '../modules/search/index.js' },
  { id: 'capture', path: '../modules/capture/index.js' },
  { id: 'tags', path: '../modules/tags/index.js' },
  { id: 'settings', path: '../modules/settings/index.js' },
  { id: 'item', path: '../modules/item/index.js' },
  { id: 'stats', path: '../modules/stats/index.js' },
  { id: 'duplicates', path: '../modules/duplicates/index.js' },
  { id: 'trash', path: '../modules/trash/index.js' },
  { id: 'help', path: '../modules/help/index.js' },
  { id: 'diagnostics', path: '../modules/diagnostics/index.js' },
  { id: 'ocr', path: '../modules/ocr/index.js', optional: true }
];

const TITLES = { inbox: '收件箱', search: '搜索', capture: '添加', tags: '标签', settings: '更多',
  item: '条目详情', stats: '统计', duplicates: '查重', trash: '回收站', help: '用法与边界',
  diagnostics: '诊断', ocr: '截图取字' };

const cache = new Map();
export const health = new Map();

async function load(entry) {
  if (cache.has(entry.id)) return cache.get(entry.id);
  const started = performance.now();
  try {
    const mod = await Promise.race([
      import(entry.path),
      new Promise((_, rej) => setTimeout(() => rej(new Error('模块加载超时')), 8000))
    ]);
    if (typeof mod.render !== 'function') throw new Error('模块缺少 render()');
    const record = { mod, manifest: mod.manifest || { id: entry.id, title: entry.id } };
    cache.set(entry.id, record);
    health.set(entry.id, { status: 'ok', ms: Math.round(performance.now() - started) });
    return record;
  } catch (e) {
    health.set(entry.id, { status: 'error', error: e.message, ms: Math.round(performance.now() - started) });
    throw e;
  }
}

export async function preloadHealth() {
  await Promise.all(MODULE_ENTRIES.map(async e => {
    try { await load(e); } catch {}
  }));
  return health;
}

export async function renderRoute(root, route, ctx) {
  const entry = MODULE_ENTRIES.find(e => e.id === route.name) || MODULE_ENTRIES[0];
  root.innerHTML = `<div class="loading"><span class="spin"></span> 正在打开 ${entry.id}</div>`;
  try {
    const { mod } = await load(entry);
    root.innerHTML = '';
    const cleanup = await mod.render(root, { ...ctx, params: route.params, query: route.query });
    if (typeof cleanup === 'function') ctx.onCleanup?.(cleanup);
  } catch (e) {
    health.set(entry.id, { status: 'error', error: e.message });
    root.innerHTML = `<div class="module-error">
      <p class="eyebrow">模块异常</p>
      <h2>${TITLES[entry.id] || entry.id} 没有打开</h2>
      <p class="muted">其余页面不受影响，数据没有改动。</p>
      <pre>${String(e.message).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre>
      <div class="row">
        <button class="btn primary" id="retry-module">重试</button>
        <a class="btn ghost" href="#/diagnostics">打开诊断</a>
      </div>
    </div>`;
    root.querySelector('#retry-module')?.addEventListener('click', () => {
      cache.delete(entry.id);
      renderRoute(root, route, ctx);
    });
  }
}
