import { $ } from '../../kernel/ui.js';
import { fmtBytes } from '../../lib/text.js';
import { KIND_LABEL } from '../../lib/model.js';

export const manifest = { id: 'stats', title: '统计', order: 80 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  const st = kernel.stat();
  const kinds = Object.entries(st.byKind).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...kinds.map(k => k[1]));
  const tags = kernel.tags().slice(0, 12);
  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">本机</p><h1>统计</h1><p class="sub">只有数字，没有上传。</p></div></div>
    <div class="stat-grid">
      <div class="stat"><b>${st.total}</b><span>条目</span></div>
      <div class="stat"><b>${fmtBytes(st.bytes)}</b><span>附件占用</span></div>
      <div class="stat"><b>${st.tags}</b><span>标签</span></div>
      <div class="stat"><b>${st.deleted}</b><span>回收站</span></div>
    </div>
    <div class="card" style="margin-top:20px">
      <p class="eyebrow" style="margin-bottom:12px">按类型</p>
      ${kinds.length ? kinds.map(([k, n]) => `<div style="margin-bottom:10px">
        <div class="spread" style="font-size:13px"><span>${KIND_LABEL[k] || k}</span><span class="muted">${n}</span></div>
        <div style="height:6px;background:var(--paper-3);border-radius:99px;overflow:hidden;margin-top:4px">
          <div style="width:${Math.round(n / max * 100)}%;height:100%;background:var(--seal)"></div>
        </div></div>`).join('') : '<p class="muted">还没有条目。</p>'}
    </div>
    <div class="card" style="margin-top:16px">
      <p class="eyebrow" style="margin-bottom:10px">常用标签</p>
      <div class="row">${tags.length ? tags.map(([t, n]) => `<a class="chip" href="#/inbox?tag=${encodeURIComponent(t)}">${esc(t)} · ${n}</a>`).join('') : '<span class="muted">没有标签</span>'}</div>
    </div>
    <div class="card" style="margin-top:16px">
      <dl class="kv">
        <dt>索引</dt><dd>${st.indexSize} 条已建索引</dd>
        <dt>版本</dt><dd>v${st.version}</dd>
        <dt>数据格式</dt><dd>v${kernel.schema}</dd>
      </dl>
    </div>`;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) root.querySelector('.stat-grid').insertAdjacentHTML('beforeend',
      `<div class="stat"><b>${fmtBytes(est.quota || 0)}</b><span>浏览器配额</span></div>`);
  } catch {}
}
function esc(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
