import { $, $$, emptyState, toast, confirmSheet, icon } from '../../kernel/ui.js';
import { fmtDate, fmtBytes } from '../../lib/text.js';

export const manifest = { id: 'trash', title: '回收站', order: 70 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  root.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">30 天</p><h1>回收站</h1><p class="sub">删掉的东西先在这里。过期不自动删，你自己决定。</p></div>
      <div class="actions"><button class="btn ghost small" id="empty">清空</button></div>
    </div>
    <div id="list"></div>`;
  function draw() {
    const arr = kernel.list({ deleted: true }).sort((a, b) => b.deletedAt - a.deletedAt);
    if (!arr.length) { $('#list', root).innerHTML = emptyState({ title: '回收站是空的' }); return; }
    $('#list', root).innerHTML = arr.map(it => `<div class="item" data-id="${it.id}" style="grid-template-columns:1fr auto">
      <div><div class="t">${esc(it.title)}</div>
      <div class="d">删除于 ${fmtDate(it.deletedAt, true)} · ${it.files.length ? fmtBytes(it.files.reduce((n, f) => n + f.size, 0)) : '无附件'}</div></div>
      <div class="row"><button class="btn ghost small" data-r="${it.id}">恢复</button><button class="btn ghost small" data-p="${it.id}">彻底删</button></div>
    </div>`).join('');
    $$('[data-r]', root).forEach(b => b.onclick = async () => { await kernel.restore(b.dataset.r); toast('已恢复', 'ok'); draw(); });
    $$('[data-p]', root).forEach(b => b.onclick = async () => {
      if (!(await confirmSheet({ title: '彻底删除？', body: '附件也会一起删，无法恢复。', ok: '删除', danger: true }))) return;
      await kernel.purge(b.dataset.p); draw();
    });
  }
  $('#empty', root).onclick = async () => {
    const n = kernel.stat().deleted;
    if (!n) return toast('已经是空的');
    if (!(await confirmSheet({ title: `清空 ${n} 条？`, body: '全部彻底删除，无法恢复。', ok: '清空', danger: true }))) return;
    await kernel.emptyTrash(); toast('已清空'); draw();
  };
  draw();
}
function esc(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
