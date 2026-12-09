import { $, $$, icon, emptyState, toast, promptSheet, confirmSheet } from '../../kernel/ui.js';
import { dayKey, dayLabel, fmtRelative, fmtBytes, highlight, normalize } from '../../lib/text.js';
import { KIND_LABEL, partsOf } from '../../lib/model.js';
import { pickCover } from '../../lib/media.js';

export const manifest = { id: 'inbox', title: '收件箱', icon: 'inbox', order: 1 };

// 顺序按「有没有图」排：找图是最常发生的事。
const KINDS = [
  ['image', '图片'], ['video', '视频'], ['link', '链接'],
  ['text', '笔记'], ['file', '文件'], ['audio', '音频'], ['mixed', '混合']
];
const DENSITY_LABEL = ['紧凑', '标准', '大图'];
const SOURCE_LABEL = { share: '分享', paste: '粘贴', upload: '上传', clipboard: '剪贴板', manual: '手记', import: '导入', ocr: '取字' };

export async function render(root, ctx) {
  const { kernel } = ctx;
  let kinds = (ctx.query.kind || '').split(',').filter(Boolean);
  const tag = ctx.query.tag || '';
  let sourceType = ctx.query.source || '';
  let since = Number(ctx.query.since) || 0;
  let hasFile = ctx.query.has === '1';
  let q = ctx.query.q || '';
  let density = Number(kernel.getMeta('view.density', 1)) || 0;
  let picked = new Set();
  let selectMode = false;
  const freshAt = Date.now() - 30 * 60000;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">收件箱</p>
        <h1>${tag ? `标签 · ${escape(tag)}` : '所有东西'}</h1>
        <p class="sub" id="inbox-sub"></p>
      </div>
      <div class="actions">
        <button class="icon-btn" id="density" title="每屏显示多少"></button>
        <button class="btn ghost small" id="select-toggle">选择</button>
      </div>
    </div>
    <div class="seg" id="kind-seg"></div>
    <div class="row narrow" id="facets"></div>
    ${tag ? `<div class="row" style="margin-top:8px"><span class="tag-dot">${escape(tag)}</span><a class="btn ghost small" href="#/inbox">清除标签</a></div>` : ''}
    <div id="list" class="list"></div>
    <div id="bulk"></div>`;

  const list = $('#list', root);
  const sub = $('#inbox-sub', root);
  const bulk = $('#bulk', root);

  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const SINCE = [
    ['今天', dayStart.getTime()],
    ['7 天', Date.now() - 7 * 864e5],
    ['30 天', Date.now() - 30 * 864e5]
  ];

  // 先套上除类型以外的条件，用来算每个类型有多少条
  function base() {
    return kernel.list({ tag, q, since, hasFile, sourceType });
  }
  function items() {
    return kernel.list({ kinds, tag, q, since, hasFile, sourceType });
  }

  function drawChips() {
    const all = base();
    const counts = {};
    for (const k of KINDS) counts[k[0]] = all.filter(it => kindOf(it, k[0])).length;
    const total = all.length;
    const seg = $('#kind-seg', root);
    seg.innerHTML = [
      `<button class="chip ${kinds.length ? '' : 'on'}" data-kind="">全部 ${total}</button>`,
      ...KINDS.filter(([k]) => counts[k] > 0).map(([k, label]) =>
        `<button class="chip ${kinds.includes(k) ? 'on' : ''}" data-kind="${k}">${label} ${counts[k]}</button>`)
    ].join('');
    seg.classList.toggle('multi', kinds.length > 1);
  }

  function drawFacets() {
    const all = base();
    const srcs = new Map();
    for (const it of all) srcs.set(it.source.type, (srcs.get(it.source.type) || 0) + 1);
    const bits = [];
    for (const [label, ts] of SINCE) {
      bits.push(`<button class="chip ${since === ts ? 'on' : ''}" data-since="${ts}">${label}</button>`);
    }
    if (since) bits.push(`<button class="chip" data-since="0">不限时间</button>`);
    bits.push(`<button class="chip ${hasFile ? 'on' : ''}" data-has="${hasFile ? '0' : '1'}">只要有附件</button>`);
    if (srcs.size > 1) {
      for (const [type, n] of [...srcs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)) {
        bits.push(`<button class="chip ${sourceType === type ? 'on' : ''}" data-source="${type}">${SOURCE_LABEL[type] || type} ${n}</button>`);
      }
    }
    $('#facets', root).innerHTML = bits.join('');
  }

  function draw() {
    const arr = items();
    list.className = `list d${density}`;
    sub.textContent = summary(arr) || `${arr.length} 条 · 按时间 · 未整理也能找到`;
    if (!arr.length) {
      list.innerHTML = emptyState({
        title: q ? '没有匹配的东西' : (kinds.length || tag || since || hasFile ? '这几个条件叠起来是空的' : '还没有东西进来'),
        body: q ? '换一个记得的词，或者点上面的条件收窄。' : (kinds.length > 1 ? '同时满足的条件太多，去掉一个试试。' : '点底部的「添加」，或者在任何应用里分享进来。'),
        action: q || kinds.length ? '' : '<a class="btn primary" href="#/capture">添加第一条</a>'
      });
      return;
    }
    // 只给「最新那一条」挂文字标记，其余近期条目只留一圈淡边，免得满屏都是新
    const newest = arr.reduce((m, it) => (it.createdAt > (m?.createdAt || 0) ? it : m), null);
    const groups = new Map();
    for (const it of arr) {
      const k = it.pinned ? 'pin' : dayKey(it.createdAt);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    list.classList.toggle('selecting', selectMode);
    list.innerHTML = [...groups.entries()].map(([k, group]) => `
      <div class="day-head"><h3>${k === 'pin' ? '置顶' : dayLabel(group[0].createdAt)}</h3><span class="count">${group.length}</span></div>
      ${group.map(it => card(it, k, newest?.id)).join('')}
    `).join('');
    fillThumbs(list);
  }

  function card(it, groupKey, newestId) {
    const p = partsOf(it);
    const cover = pickCover(it);
    const media = cover ? 'media' : '';
    const thumb = cover
      ? `<div class="thumb ${cover.mime.startsWith('video/') ? 'is-video' : ''}" data-sha="${cover.sha256}" data-mime="${cover.mime}" data-time="${cover.time || 0}">${icon('image')}${cover.mime.startsWith('video/') ? '<span class="play" aria-hidden="true">▶</span>' : ''}</div>`
      : `<div class="thumb no-media">${icon(it.kind === 'link' ? 'link' : it.kind === 'text' ? 'text' : p.image > 0 ? 'image' : 'file')}</div>`;
    let desc = it.note || it.text || it.url || (it.files.length ? it.files.map(f => f.name).join(' · ') : '');
    desc = dropTitle(desc, it.title);
    if (desc.length < 2 || /^\.[a-z0-9]{1,6}$/i.test(desc.trim())) desc = '';
    const bits = [];
    if (p.image > 1 || (p.image && p.video)) bits.push(`${p.image + p.video} 项`);
    else if (p.video) bits.push(fmtDur(it));
    if (p.link) bits.push('链接');
    if (it.tags.length) bits.push(it.tags.slice(0, 2).map(t => `#${escape(t)}`).join(' '));
    const isFresh = it.createdAt >= freshAt;
    const isNewest = isFresh && it.id === newestId;
    return `<article class="item ${media} ${isFresh ? 'fresh' : ''}" data-id="${it.id}" tabindex="0">
      <div class="check" aria-hidden="true"></div>
      ${thumb}
      <div class="body">
        <div class="t">${it.pinned ? '<span class="pin">§ </span>' : ''}${highlight(it.title, [q, ...q.split(/\s+/)])}</div>
        ${desc ? `<div class="d">${highlight(desc.slice(0, 140), [q])}</div>` : ''}
        <div class="m">${isNewest ? '<span class="fresh-dot">刚存入</span> ' : ''}${bits.join(' · ')}${bits.length && it.files.length ? ' · ' : ''}${it.files.length ? fmtBytes(it.files.reduce((n, f) => n + (f.size || 0), 0)) : ''}</div>
      </div>
      <div class="when">${fmtRelative(it.createdAt)}</div>
    </article>`;
  }

  async function fillThumbs(scope) {
    for (const el of $$('[data-sha]', scope)) {
      const file = { sha256: el.dataset.sha, mime: el.dataset.mime };
      const url = await kernel.thumbUrl(file, Number(el.dataset.time) || 0);
      if (!url) { el.classList.add('failed'); continue; }
      if (file.mime.startsWith('video/') && !el.dataset.time) continue; // 视频先要一帧才算数
      const img = new Image();
      img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
      img.onerror = () => { img.remove(); el.classList.remove('loaded'); el.classList.add('failed'); };
      img.src = url;
      el.prepend(img);
      el.classList.add('loaded');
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

  list.addEventListener('click', e => {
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
    const k = b.dataset.kind;
    if (!k) kinds = [];
    else kinds = kinds.includes(k) ? kinds.filter(x => x !== k) : [...kinds, k];
    drawChips(); draw();
  });

  $('#facets').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.since !== undefined) since = Number(b.dataset.since);
    else if (b.dataset.has !== undefined) hasFile = b.dataset.has === '1';
    else if (b.dataset.source !== undefined) sourceType = sourceType === b.dataset.source ? '' : b.dataset.source;
    else return;
    drawFacets(); drawChips(); draw();
  });

  $('#select-toggle').onclick = () => {
    selectMode = !selectMode;
    $('#select-toggle').textContent = selectMode ? '完成' : '选择';
    draw(); drawBulk();
  };

  const densityBtn = $('#density', root);
  function drawDensity() {
    densityBtn.innerHTML = density === 0 ? icon('list') : density === 1 ? icon('grid') : icon('image');
    densityBtn.title = `现在：${DENSITY_LABEL[density]}，点一下换`;
  }
  densityBtn.onclick = () => {
    density = (density + 1) % 3;
    kernel.setMeta('view.density', density);
    drawDensity(); draw();
  };

  // 双指缩放：放大＝图更大，缩小＝一屏更多
  let pinch = 0;
  list.addEventListener('touchstart', e => {
    if (e.touches.length === 2) pinch = dist(e.touches);
  }, { passive: true });
  list.addEventListener('touchend', e => {
    if (!pinch) return;
    const now = e.touches.length === 2 ? dist(e.touches) : 0;
    if (now && Math.abs(now / pinch - 1) > 0.25) {
      density = now > pinch ? Math.min(2, density + 1) : Math.max(0, density - 1);
      kernel.setMeta('view.density', density);
      drawDensity(); draw();
    }
    pinch = 0;
  }, { passive: true });

  drawDensity(); drawChips(); drawFacets(); draw();
  const off = kernel.on('items:changed', () => { drawChips(); drawFacets(); draw(); });
  return () => off();
}

// 标题取自正文首行时，列表里再显示一遍就是重复。标题被截断成「…」也要能对上。
function dropTitle(text, title) {
  const s = String(text || '');
  const raw = String(title || '');
  // 标题被截断（结尾是 …）说明它本来就是这一整句的开头，剩下的半句放在下面没有意义，整条不要。
  if (raw.endsWith('…')) return s.startsWith(raw.slice(0, -1)) ? '' : s;
  if (!raw || !s.startsWith(raw)) return s;
  return s.slice(raw.length).replace(/^[\s。，、：:]+/, '');
}

function dist(touches) {
  const [a, b] = touches;
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

function fmtDur(it) {
  const d = Number(it.meta?.duration) || 0;
  if (!d) return '视频';
  const m = Math.floor(d / 60), s = Math.round(d % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function summary(arr) {
  const p = arr.reduce((n, it) => { const x = partsOf(it); n.image += x.image; n.video += x.video; return n; }, { image: 0, video: 0 });
  if (!arr.length) return '';
  const bits = [`${arr.length} 条`];
  if (p.image) bits.push(`${p.image} 张图`);
  if (p.video) bits.push(`${p.video} 个视频`);
  return bits.join(' · ');
}

function kindOf(it, k) {
  if (k === 'mixed') {
    const p = partsOf(it);
    return ['image', 'video', 'audio', 'file', 'link', 'text'].filter(x => p[x] > 0).length >= 2;
  }
  return partsOf(it)[k] > 0;
}

function escape(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

export function buildSearchText(item) {
  const parts = [item.title, item.note, item.text, item.url, item.source?.app, item.source?.from, item.tags.join(' ')];
  for (const f of item.files) parts.push(f.name || '');
  const ocr = item.ext?.ocr?.text;
  if (ocr) parts.push(ocr);
  const ai = item.ext?.ai?.summary;
  if (ai) parts.push(ai);
  return normalize(parts.filter(Boolean).join(' \n '));
}
