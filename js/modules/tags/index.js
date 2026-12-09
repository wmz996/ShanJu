import { $, $$, emptyState, promptSheet, confirmSheet, toast } from '../../kernel/ui.js';
import { icon } from '../../kernel/ui.js';

export const manifest = { id: 'tags', title: '标签', icon: 'tag', order: 4 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">可选</p><h1>标签</h1>
      <p class="sub">标签是加速器，不是前提。不打标签也能找到东西。</p></div></div>
    <div id="taglist"></div>
    <p class="muted" style="font-size:12px;margin-top:20px">收件箱里选几条，可以批量打标签。</p>`;

  function draw() {
    const tags = kernel.tags();
    const box = $('#taglist', root);
    if (!tags.length) {
      box.innerHTML = emptyState({ title: '还没有标签', body: '标签用来把一类东西临时拢在一起，比如「报销」「装修」。不用它也不影响找回。' });
      return;
    }
    box.innerHTML = tags.map(([t, n]) => `<div class="item" data-tag="${escapeAttr(t)}" style="grid-template-columns:1fr auto">
      <div><div class="t">${escapeHtml(t)}</div><div class="d">${n} 条</div></div>
      <div class="row"><a class="btn ghost small" href="#/inbox?tag=${encodeURIComponent(t)}">查看</a>
      <button class="icon-btn" data-del="${escapeAttr(t)}" aria-label="删除标签">×</button></div>
    </div>`).join('');
    $$('[data-del]', box).forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const t = b.dataset.del;
      if (!(await confirmSheet({ title: `删除标签「${t}」？`, body: '只是去掉这个标签，条目本身不会删。', ok: '删除', danger: true }))) return;
      for (const it of kernel.list({ tag: t })) await kernel.update(it.id, { tags: it.tags.filter(x => x !== t) });
      toast('标签已删除'); draw();
    });
  }
  draw();
  const off = kernel.on('items:changed', draw);
  return () => off();
}
function escapeHtml(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function escapeAttr(s = '') { return escapeHtml(s).replace(/'/g, '&#39;'); }
