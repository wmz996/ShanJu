// 界面小工具：不引入框架，只做最常用的几件事。
import { escapeHtml } from '../lib/text.js';

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

export function toast(msg, kind = '') {
  let box = document.getElementById('toasts');
  if (!box) { box = h('<div id="toasts" class="toasts"></div>'); document.body.append(box); }
  // 连续两次存东西会弹两条一模一样的提示，叠在一起反而看不清。同文只留一条。
  for (const old of box.querySelectorAll('.toast')) {
    if (old.textContent === msg && !old.classList.contains('out')) return old;
  }
  const el = h(`<div class="toast ${kind}">${escapeHtml(msg)}</div>`);
  box.append(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3200);
  return el;
}

export function confirmSheet({ title = '确认', body = '', ok = '确定', cancel = '取消', danger = false }) {
  return new Promise(resolve => {
    const wrap = h(`<div class="modal-backdrop" role="dialog" aria-modal="true">
      <div class="modal">
        <h2>${escapeHtml(title)}</h2>
        <div class="modal-body">${escapeHtml(body)}</div>
        <div class="modal-actions">
          <button class="btn ghost" data-x>${escapeHtml(cancel)}</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${escapeHtml(ok)}</button>
        </div>
      </div></div>`);
    const close = v => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-x]')) close(false); });
    wrap.querySelector('[data-ok]').addEventListener('click', () => close(true));
    document.body.append(wrap);
    wrap.querySelector('[data-ok]').focus();
    wrap.addEventListener('keydown', e => { if (e.key === 'Escape') close(false); });
  });
}

export function promptSheet({ title = '输入', value = '', placeholder = '', ok = '保存' }) {
  return new Promise(resolve => {
    const wrap = h(`<div class="modal-backdrop" role="dialog" aria-modal="true">
      <form class="modal">
        <h2>${escapeHtml(title)}</h2>
        <input class="input" name="v" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off">
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-x>取消</button>
          <button class="btn primary">${escapeHtml(ok)}</button>
        </div>
      </form></div>`);
    const input = wrap.querySelector('input');
    const close = v => { wrap.remove(); resolve(v); };
    wrap.addEventListener('click', e => { if (e.target === wrap || e.target.closest('[data-x]')) close(null); });
    wrap.querySelector('form').addEventListener('submit', e => { e.preventDefault(); close(input.value.trim() || null); });
    document.body.append(wrap); input.focus(); input.select();
  });
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h(`<a href="${url}" download="${escapeHtml(name)}"></a>`);
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function debounce(fn, ms = 160) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export const ICONS = {
  inbox: '<path d="M3 7v10h18V7M3 7l3-4h12l3 4M3 7h6l1 3h4l1-3h6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  tag: '<path d="M3 12V4h8l9 9-8 8-9-9Z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  export: '<path d="M12 4v11M8 11l4 4 4-4M4 19h16"/>',
  import: '<path d="M12 20V9M8 13l4-4 4 4M4 5h16"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 18 5-6 4 4 3-3 4 5"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
  text: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h4"/>',
  list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'
};

export function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

export function emptyState({ title, body = '', action = '' }) {
  return `<div class="empty"><p class="empty-title">${escapeHtml(title)}</p>${body ? `<p class="empty-body">${escapeHtml(body)}</p>` : ''}${action}</div>`;
}
