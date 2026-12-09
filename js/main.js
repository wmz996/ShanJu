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

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js', { type: 'module' }).catch(() => {});
  }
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
