import { h, $, $$, icon, emptyState, toast, promptSheet, confirmSheet } from '../../kernel/ui.js';
import { dayKey, dayLabel, fmtRelative, fmtBytes, highlight } from '../../lib/text.js';
import { KIND_LABEL } from '../../lib/model.js';

export const manifest = { id: 'inbox', title: '收件箱', icon: 'inbox', order: 1 };

const KINDS = [['', '全部'], ['image', '图片'], ['text', '笔记'], ['link', '链接'], ['file', '文件'], ['audio', '音频'], ['video', '视频']];

export async function render(root, ctx) {
  const { kernel } = ctx;
  let kind = ctx.query.kind || '';
  let tag = ctx.query.tag || '';
  let picked = new Set();
  let selectMode = false;
  let q = ctx.query.q || '';

  root.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">收件箱</p>
        <h1>${tag ? `标签 · ${escape(tag)}` : '所有东西'}</h1>
        <p class="sub" id="inbox-sub"></p>
      </div>
      <div class="actions">
        <button class="btn ghost small" id="select-toggle">选择</button>
      </div>
    </div>
    <div class="seg" id="kind-seg">
      ${KINDS.map(([k, label]) => `<button class="chip ${k === kind ? 'on' : ''}" data-kind="${k}">${label}</button>`).join('')}
    </div>
    ${tag ? `<div class="row" style="margin-top:8px"><span class="tag-dot">${escape(tag)}</span><a class="btn ghost small" href="#/inbox">清除标签</a></div>` : ''}
    <div id="list" class="list"></div>
    <div id="bulk"></div>`;

  const list = $('#list', root);
  const sub = $('#inbox-sub', root);
  const bulk = $('#bulk', root);

  function items() {
    return kernel.list({ kind, tag, q });
  }

  function draw() {
    const arr = items();
    sub.textContent = `${arr.length} 条 · 按时间 · 未整理也能找到`;
    if (!arr.length) {
      list.innerHTML = emptyState({
        title: q ? '没有匹配的东西' : (kind || tag ? '这一类还是空的' : '还没有东西进来'),
        body: q ? '换一个记得的词，或者回搜索页按来源、时间找。' : '点底部的「添加」，或者在任何应用里分享进来。',
        action: q ? '' : '<a class="btn primary" href="#/capture">添加第一条</a>'
      });
      return;
    }
    const groups = new Map();
    for (const it of arr) {
      const k = it.pinned ? 'pin' : dayKey(it.createdAt);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    list.classList.toggle('selecting', selectMode);
    list.innerHTML = [...groups.entries()].map(([k, group]) => `
      <div class="day-head"><h3>${k === 'pin' ? '置顶' : dayLabel(group[0].createdAt)}</h3><span class="count">${group.length}</span></div>
      ${group.map(it => row(it)).join('')}
    `).join('');
    fillThumbs(list);
    if (selectMode) $$('.item', list).forEach(el => el.classList.toggle('picked', false));
  }

  function row(it) {
    const first = it.files.find(f => f.mime?.startsWith('image/') || f.mime?.startsWith('video/'));
    const thumb = first
      ? `<div class="thumb" data-sha="${first.sha256}" data-kind="${first.mime?.split('/')[0]}">${icon(first.mime?.startsWith('video/') ? 'file' : 'image')}</div>`
      : `<div class="thumb">${icon(it.kind === 'link' ? 'link' : it.kind === 'text' ? 'text' : 'file')}</div>`;
    let desc = it.note || it.text || it.url || (it.files.length ? it.files.map(f => f.name).join(' · ') : '');
    // 标题本来就是正文第一行，别再重复一遍
    if (desc.startsWith(it.title)) desc = desc.slice(it.title.length).replace(/^[\s。，、：:]+/, '');
    if (desc.length < 2 || /^\.[a-z0-9]{1,6}$/i.test(desc.trim())) desc = '';
    return `<article class="item" data-id="${it.id}" tabindex="0">
      <div class="check" aria-hidden="true"></div>
      ${thumb}
      <div>
        <div class="t">${it.pinned ? '<span class="pin">§ </span>' : ''}${highlight(it.title, [q, ...q.split(/\s+/)])}</div>
        ${desc ? `<div class="d">${highlight(desc.slice(0, 140), [q])}</div>` : ''}
        <div class="m" style="text-align:left;margin-top:4px">
          ${it.tags.map(t => `<span class="tag-dot">${escape(t)}</span>`).join('')}
          ${it.files.length ? fmtBytes(it.files.reduce((n, f) => n + (f.size || 0), 0)) : ''}
        </div>
      </div>
      <div class="m">${fmtRelative(it.createdAt)}<br>${KIND_LABEL[it.kind] || it.kind}</div>
    </article>`;
  }

  async function fillThumbs(scope) {
    for (const el of $$('[data-sha]', scope)) {
      const sha = el.dataset.sha;
      const { blobUrl } = await import('../../kernel/blob.js');
      const url = await blobUrl(sha);
      if (!url) continue;
      if (el.dataset.kind === 'video') {
        const v = document.createElement('video');
        v.src = url; v.muted = true; v.playsInline = true; v.preload = 'metadata';
        v.style.width = '100%'; v.style.height = '100%'; v.style.objectFit = 'cover';
        v.addEventListener('loadeddata', () => { try { v.currentTime = 0.1; } catch {} });
        el.textContent = ''; el.append(v);
      } else {
        const img = new Image();
        img.alt = '';
        img.style.width = '100%'; img.style.height = '100%'; img.style.objectFit = 'cover';
        img.addEventListener('error', () => { el.textContent = ''; el.innerHTML = icon('image'); });
        img.src = url;
        el.textContent = ''; el.append(img);
      }
    }
  }

  function drawBulk() {
    if (!selectMode || !picked.size) { bulk.innerHTML = ''; return; }
    bulk.innerHTML = `<div class="bulkbar">
      <span>已选 ${picked.size} 条</span>
      <div class="row">
        <button class="btn small" id="bulk-tag">打标签</button>
        <button class="btn small" id="bulk-del">删除</button>
        <button class="btn small" id="bulk-cancel">取消</button>
      </div></div>`;
    $('#bulk-tag', bulk).onclick = async () => {
      const t = await promptSheet({ title: '给选中的条目打标签', placeholder: '例如：报销、房子、2026' });
      if (!t) return;
      for (const id of picked) await kernel.addTag(id, t);
      toast(`已加到「${t}」`, 'ok'); reset();
    };
    $('#bulk-del', bulk).onclick = async () => {
      if (!(await confirmSheet({ title: `删除 ${picked.size} 条？`, body: '会先放进回收站，30 天内都能恢复。', ok: '删除', danger: true }))) return;
      for (const id of picked) await kernel.remove(id);
      toast('已放进回收站'); reset();
    };
    $('#bulk-cancel', bulk).onclick = reset;
  }

  function reset() { picked.clear(); selectMode = false; $('#select-toggle').textContent = '选择'; draw(); drawBulk(); }

  list.addEventListener('click', async e => {
    const el = e.target.closest('.item');
    if (!el) return;
    const id = el.dataset.id;
    if (selectMode) {
      if (picked.has(id)) picked.delete(id); else picked.add(id);
      el.classList.toggle('picked');
      drawBulk();
      return;
    }
    ctx.navigate(`/item/${id}`);
  });
  list.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.classList.contains('item')) ctx.navigate(`/item/${e.target.dataset.id}`);
  });

  $('#kind-seg').addEventListener('click', e => {
    const b = e.target.closest('[data-kind]');
    if (!b) return;
    kind = b.dataset.kind;
    $$('#kind-seg .chip').forEach(c => c.classList.toggle('on', c === b));
    draw();
  });

  $('#select-toggle').onclick = () => {
    selectMode = !selectMode;
    $('#select-toggle').textContent = selectMode ? '完成' : '选择';
    draw(); drawBulk();
  };

  draw();
  const off = kernel.on('items:changed', () => { draw(); });
  return () => off();
}

function escape(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
