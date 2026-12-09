import { $, $$, emptyState, confirmSheet, toast } from '../../kernel/ui.js';
import { fmtDate, fmtBytes } from '../../lib/text.js';

export const manifest = { id: 'duplicates', title: '查重', order: 90 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">整理的一半</p><h1>查重</h1>
      <p class="sub">同一份文件只该有一条。合并时保留较新的那次修改。</p></div></div>
    <div id="out"></div>`;

  function groups() {
    const live = kernel.list({});
    const byHash = new Map();
    for (const it of live) {
      for (const f of it.files) {
        if (!f.sha256) continue;
        if (!byHash.has(f.sha256)) byHash.set(f.sha256, []);
        byHash.get(f.sha256).push(it);
      }
    }
    const out = [];
    for (const [sha, arr] of byHash) {
      const uniq = [...new Map(arr.map(i => [i.id, i])).values()];
      if (uniq.length > 1) out.push({ key: sha, items: uniq, why: '同一个文件' });
    }
    const byTitle = new Map();
    for (const it of live) {
      const k = `${it.title}|${it.files.reduce((n, f) => n + f.size, 0)}`;
      if (!byTitle.has(k)) byTitle.set(k, []);
      byTitle.get(k).push(it);
    }
    for (const [k, arr] of byTitle) {
      if (arr.length > 1 && !out.some(g => g.items.some(i => arr.some(j => i.id === j.id)))) {
        out.push({ key: k, items: arr, why: '标题与大小相同' });
      }
    }
    return out;
  }

  function draw() {
    const gs = groups();
    const out = $('#out', root);
    if (!gs.length) { out.innerHTML = emptyState({ title: '没有发现重复', body: '附件按内容哈希比对，改过名的同一份文件也能认出来。' }); return; }
    out.innerHTML = gs.map((g, i) => `<div class="card" style="margin-bottom:14px">
      <p class="eyebrow">${g.why} · ${g.items.length} 条</p>
      <div style="margin-top:8px">${g.items.map(it => `<div class="spread" style="padding:8px 0;border-bottom:1px solid var(--line)">
        <div><div>${esc(it.title)}</div><div class="muted" style="font-size:12px">${fmtDate(it.createdAt, true)} · ${it.files.length} 个附件</div></div>
        <div class="row"><a class="btn ghost small" href="#/item/${it.id}">看</a>
        <button class="btn small" data-keep="${i}:${it.id}">留这条</button></div>
      </div>`).join('')}</div>
    </div>`).join('');
    $$('[data-keep]', out).forEach(b => b.onclick = async () => {
      const [gi, keepId] = b.dataset.keep.split(':');
      const g = gs[+gi];
      const drop = g.items.filter(x => x.id !== keepId);
      if (!(await confirmSheet({ title: `保留这一条，删除另外 ${drop.length} 条？`, body: '被删的会先进回收站，附件如果仍被引用不会消失。', ok: '合并' }))) return;
      for (const it of drop) await kernel.remove(it.id);
      toast(`已合并 ${drop.length} 条`); draw();
    });
  }
  draw();
}
function esc(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
