import { $, $$, icon, emptyState, debounce } from '../../kernel/ui.js';
import { dayKey, dayLabel, fmtRelative, highlight } from '../../lib/text.js';
import { KIND_LABEL } from '../../lib/model.js';

export const manifest = { id: 'search', title: '搜索', icon: 'search', order: 2 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  const initial = ctx.query.q || '';
  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">找回</p><h1>搜索</h1>
      <p class="sub">记得什么就搜什么：一句话、一个词、一个文件名、图里的字。</p></div></div>
    <div class="quick" style="height:44px;margin-bottom:16px">
      ${icon('search')}
      <input id="search-term" type="search" placeholder="例如：上个月 发票、老张 合同、报销" value="${escapeAttr(initial)}" autocomplete="off">
    </div>
    <div id="hintline" class="muted" style="font-size:12px;margin-bottom:12px"></div>
    <div id="results"></div>`;

  const term = $('#search-term', root);
  const results = $('#results', root);
  const hintline = $('#hintline', root);

  function draw(q) {
    if (!q.trim()) {
      hintline.textContent = '';
      results.innerHTML = `<div class="card stack">
        <p class="eyebrow">不知道搜什么的时候</p>
        <p>按时间翻：回<a href="#/inbox">收件箱</a>，从最近的往下看。</p>
        <p>按来源翻：记得是谁发的，就在搜索里输对方的名字或应用名。</p>
        <p>按类型翻：收件箱上方的分栏可以只看图片、链接、笔记。</p>
      </div>`;
      return;
    }
    const found = kernel.search(q);
    hintline.textContent = found.length ? `命中 ${found.length} 条` : '';
    if (!found.length) {
      results.innerHTML = emptyState({
        title: '没有找到',
        body: '先试着少输一点：去掉形容词，只留名词。或者回收件箱按时间翻——记不住词的时候，位置和时间比词可靠。'
      });
      return;
    }
    const terms = q.split(/\s+/);
    const groups = new Map();
    for (const it of found) {
      const k = dayKey(it.createdAt);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    results.innerHTML = [...groups.entries()].map(([k, g]) => `
      <div class="day-head"><h3>${dayLabel(g[0].createdAt)}</h3><span class="count">${g.length}</span></div>
      ${g.map(it => `<article class="item" data-id="${it.id}" tabindex="0" style="grid-template-columns:1fr auto">
        <div><div class="t">${highlight(it.title, terms)}</div>
        <div class="d">${highlight((it.note || it.text || it.url || '').slice(0, 160), terms)}</div></div>
        <div class="m">${KIND_LABEL[it.kind] || ''}<br>${fmtRelative(it.createdAt)}</div>
      </article>`).join('')}`).join('');
  }

  const run = debounce(() => {
    const q = term.value;
    history.replaceState(null, '', `#/search?q=${encodeURIComponent(q)}`);
    draw(q);
  }, 120);
  term.addEventListener('input', run);
  results.addEventListener('click', e => {
    const el = e.target.closest('.item');
    if (el) ctx.navigate(`/item/${el.dataset.id}`);
  });
  draw(initial);
  if (!initial) setTimeout(() => term.focus(), 50);
}

function escapeAttr(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
