import { kernel } from './kernel/kernel.js';
import { renderRoute } from './kernel/registry.js';
import { toast, icon } from './kernel/ui.js';

const NAV = [
  { name: 'inbox', label: '收件箱', icon: 'inbox' },
  { name: 'search', label: '搜索', icon: 'search' },
  { name: 'capture', label: '添加', icon: 'add' },
  { name: 'tags', label: '标签', icon: 'tag' },
  { name: 'settings', label: '更多', icon: 'more' }
];

const app = {
  kernel,
  icon,
  toast,
  navigate(path) {
    if (path.startsWith('#')) { location.hash = path; return; }
    location.hash = `#${path.startsWith('/') ? path : `/${path}`}`;
  },
  onCleanup(fn) { app._cleanup = fn; }
};

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const seg = path.split('/').filter(Boolean);
  const name = seg[0] || 'inbox';
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  if (name === 'item') return { name: 'item', params: { id: seg[1] || '' }, query };
  return { name, params: {}, query };
}

function renderNav(route) {
  const nav = document.getElementById('tabbar');
  nav.innerHTML = NAV.map(n => `
    <a href="#/${n.name}" class="tab ${route.name === n.name || (n.name === 'inbox' && route.name === 'item') ? 'on' : ''}">
      ${icon(n.icon)}<span>${n.label}</span>
    </a>`).join('');
}

async function route() {
  const r = parseHash();
  if (typeof app._cleanup === 'function') { try { app._cleanup(); } catch {} app._cleanup = null; }
  renderNav(r);
  document.body.dataset.route = r.name;
  const view = document.getElementById('view');
  view.scrollTop = 0;
  await renderRoute(view, r, app);
  if (r.name === 'search' && r.query.q) {
    const box = document.getElementById('search-term');
    if (box) { box.value = r.query.q; box.dispatchEvent(new Event('input')); }
  }
}

function applyTheme() {
  const saved = kernel.getMeta('theme', 'auto');
  document.documentElement.dataset.theme = saved;
  const btn = document.getElementById('theme-btn');
  if (btn) btn.title = `主题：${{ auto: '跟随系统', light: '浅色', dark: '深色' }[saved]}`;
}

// Service Worker 负责离线与分享入口。这里只管两件事：
// 一、换新版本时自动接管并重载一次（否则装了桌面版的人会一直停在旧代码上）；
// 二、回到前台时问一次有没有新版。
let swReloading = false;

function canReloadNow() {
  if (document.querySelector('.modal-backdrop')) return false;
  const tag = document.activeElement?.tagName || '';
  if (/^(INPUT|TEXTAREA)$/.test(tag)) return false;
  return document.visibilityState === 'visible';
}

function setupServiceWorker() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // 第一次安装也会触发。那种情况页面已经是新的，不用重载。
    if (!hadController || swReloading) return;
    swReloading = true;
    if (canReloadNow()) location.reload();
    else toast('新版本已就绪，下次打开生效');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    navigator.serviceWorker.getRegistration?.().then(r => r?.update?.()).catch(() => {});
  });
}

async function boot() {
  try {
    await kernel.ready;
  } catch (e) {
    document.getElementById('view').innerHTML = `<div class="module-error"><h2>存储打不开</h2><p>${e.message}</p><p class="muted">如果用的是隐私模式，请换普通窗口再试。</p></div>`;
    return;
  }
  applyTheme();
  const form = document.getElementById('quick-search');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const q = form.querySelector('input').value.trim();
    if (q) location.hash = `#/search?q=${encodeURIComponent(q)}`;
  });
  document.getElementById('theme-btn')?.addEventListener('click', () => {
    const order = ['auto', 'light', 'dark'];
    const cur = kernel.getMeta('theme', 'auto');
    const next = order[(order.indexOf(cur) + 1) % 3];
    kernel.setMeta('theme', next);
    applyTheme();
    toast(`主题：${{ auto: '跟随系统', light: '浅色', dark: '深色' }[next]}`);
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('keydown', e => {
    if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) {
      e.preventDefault(); document.querySelector('#quick-search input').focus();
    }
  });
  await route();
  setupServiceWorker();

  // 分享进来的写入发生在 Service Worker 里，页面里的副本是旧的。收到消息就同步一次。
  navigator.serviceWorker?.addEventListener('message', async e => {
    if (e.data?.type !== 'SHARED') return;
    try { await kernel.reload(); await route(); toast('已收进收件箱', 'ok'); } catch {}
  });

  if (new URLSearchParams(location.search).get('shared')) {
    history.replaceState(null, '', location.pathname + location.hash);
    try {
      await kernel.reload();
      await route();
      toast('已收进收件箱', 'ok');
    } catch (e) { toast('分享的内容没读出来，去收件箱看看'); }
  }
}

boot();
