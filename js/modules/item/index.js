import { $, $$, h, icon, toast, confirmSheet, promptSheet, downloadBlob } from '../../kernel/ui.js';
import { fmtDate, fmtBytes, escapeHtml } from '../../lib/text.js';
import { KIND_LABEL, SOURCE_LABEL, describeParts } from '../../lib/model.js';
import { blobUrl, getBlob } from '../../kernel/blob.js';

export const manifest = { id: 'item', title: '条目', order: 60 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  const id = ctx.params.id;
  const item = kernel.get(id);
  if (!item) {
    root.innerHTML = `<div class="empty"><p class="empty-title">这一条不在了</p><p class="empty-body">可能已经被彻底删除。</p><a class="btn" href="#/inbox">回收件箱</a></div>`;
    return;
  }
  const files = item.files || [];
  const bodyText = bodyOf(item.text, item.title);
  const media = files.filter(f => f.mime?.startsWith('image/') || f.mime?.startsWith('video/'));
  root.innerHTML = `
    <div class="detail-head">
      <button class="icon-btn" id="back" aria-label="返回">${icon('back')}</button>
      <span class="head-text">
        <span class="eyebrow">${headLabel(item)}</span>
        <span class="head-date">${fmtDate(item.createdAt, true)}</span>
      </span>
      <span style="flex:1"></span>
      <button class="icon-btn" id="pin" aria-label="置顶">${item.pinned ? '★' : '☆'}</button>
    </div>
    <textarea class="detail-title" id="title" rows="1" aria-label="标题">${escapeHtml(item.title)}</textarea>
    <div class="stack" style="margin-top:16px">
      <div id="preview"></div>
      <label class="field"><span>备注（只给自己看，第一行会显示在列表里）</span>
        <textarea class="input" id="note" rows="3" placeholder="为什么留着它，以后会在什么场合用到">${escapeHtml(item.note)}</textarea>
      </label>
      ${bodyText ? `<div class="card"><p class="body-text" id="body-text">${escapeHtml(bodyText)}</p></div>` : ''}
      ${item.url ? `<div class="card"><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener" style="word-break:break-all">${escapeHtml(item.url)}</a></div>` : ''}
      <div class="row">
        <button class="btn small" id="add-tag">${icon('tag')} 打标签</button>
        ${item.text ? '<button class="btn small" id="copy">复制正文</button>' : ''}
        ${files.length ? '<button class="btn small" id="dl">下载附件</button>' : ''}
        ${files.some(f => f.mime?.startsWith('image/')) ? '<button class="btn small" id="ocr">截图取字</button>' : ''}
      </div>
      <div id="tags" class="row"></div>
      <div class="card">
        <dl class="kv">
          <dt>来源</dt><dd>${SOURCE_LABEL[item.source.type] || item.source.type}${item.source.app ? ' · ' + escapeHtml(item.source.app) : ''}${item.source.from ? ' · ' + escapeHtml(item.source.from) : ''}</dd>
          <dt>构成</dt><dd>${describeParts(item)}</dd>
          <dt>收进时间</dt><dd>${fmtDate(item.createdAt, true)}</dd>
          <dt>改动时间</dt><dd>${fmtDate(item.updatedAt, true)}</dd>
          ${files.length ? `<dt>附件</dt><dd>${files.map(f => `${escapeHtml(f.name)}（${fmtBytes(f.size)}）`).join('<br>')}</dd>` : ''}
          <dt>编号</dt><dd style="font-family:var(--mono);font-size:11px">${item.id}</dd>
        </dl>
      </div>
      <div class="row">
        <button class="btn danger small" id="del">${item.deletedAt ? '彻底删除' : '删除'}</button>
        ${item.deletedAt ? '<button class="btn small" id="restore">恢复</button>' : ''}
      </div>
    </div>`;

  $('#back', root).onclick = () => history.length > 1 ? history.back() : ctx.navigate('/inbox');

  const preview = $('#preview', root);
  if (media.length) {
    const grid = h('<div class="attach-grid"></div>');
    preview.append(grid);
    for (const f of media) grid.append(await mediaFigure(f));
  }
  for (const f of files.filter(f => !media.includes(f))) {
    const url = await blobUrl(f.sha256);
    if (f.mime?.startsWith('audio/')) {
      const a = document.createElement('audio');
      a.src = url; a.controls = true;
      a.style.cssText = 'width:100%;margin:8px 0';
      preview.append(a);
      continue;
    }
    const row = document.createElement('div');
    row.className = 'card';
    row.style.marginBottom = '8px';
    row.innerHTML = `<div class="spread"><span>${icon('file')} ${escapeHtml(f.name)}</span><span class="muted">${fmtBytes(f.size)}</span></div>`;
    row.onclick = () => url && window.open(url, '_blank');
    preview.append(row);
  }

  async function mediaFigure(f) {
    const isVideo = f.mime?.startsWith('video/');
    const cover = item.ext?.cover?.sha256 === f.sha256 ? item.ext.cover.time || 0 : (isVideo ? 0.3 : 0);
    const fig = h(`<figure class="attach ${isVideo ? 'is-video' : ''}" tabindex="0">
      <div class="attach-thumb">${icon('image')}${isVideo ? '<span class="play" aria-hidden="true">▶</span>' : ''}</div>
      <figcaption>${escapeHtml(f.name)}${isVideo ? ' <button class="btn ghost small" data-cover>封面</button>' : ''}</figcaption>
    </figure>`);
    const box = $('.attach-thumb', fig);
    const thumb = await kernel.thumbUrl(f, cover);
    if (thumb) {
      const img = new Image(); img.alt = ''; img.src = thumb;
      box.prepend(img);
      box.classList.add('loaded');
    }
    fig.onclick = async e => {
      if (e.target.closest('[data-cover]')) return;
      const full = await blobUrl(f.sha256);
      if (!full) return;
      if (fig.classList.contains('expanded')) { fig.classList.remove('expanded'); return; }
      fig.classList.add('expanded');
      box.innerHTML = '';
      if (isVideo) {
        const v = document.createElement('video');
        v.src = full; v.controls = true; v.playsInline = true;
        box.append(v);
        v.play?.().catch(() => {});
      } else {
        const img = new Image();
        img.src = full; img.alt = f.name;
        box.append(img);
      }
    };
    const coverBtn = $('[data-cover]', fig);
    if (coverBtn) coverBtn.onclick = async e => {
      e.stopPropagation();
      const full = await blobUrl(f.sha256);
      if (!full) return;
      openCoverPanel(fig, f, full);
    };
    return fig;
  }

  function openCoverPanel(fig, f, url) {
    $$('.cover-panel', root).forEach(el => el.remove());
    const panel = h(`<div class="cover-panel">
      <div class="row" style="justify-content:space-between">
        <span class="muted">拖到想要的一刻，再点右边</span>
        <span class="muted" data-t>0.0s</span>
      </div>
      <input type="range" min="0" max="100" value="10" data-range aria-label="封面时间">
      <div class="row" style="justify-content:flex-end">
        <button class="btn small" data-look>在视频里看</button>
        <button class="btn small primary" data-use>用这一刻做封面</button>
      </div>
    </div>`);
    fig.after(panel);
    const probe = document.createElement('video');
    probe.src = url; probe.muted = true; probe.preload = 'metadata';
    let dur = Number(item.meta?.duration) || 0;
    probe.onloadedmetadata = () => { dur = probe.duration || dur; };
    const range = $('[data-range]', panel);
    const label = $('[data-t]', panel);
    const at = () => (dur ? (Number(range.value) / 100) * dur : 0.3);
    range.oninput = () => { label.textContent = `${at().toFixed(1)}s`; };
    $('[data-look]', panel).onclick = async () => {
      fig.classList.add('expanded');
      const box = $('.attach-thumb', fig);
      box.innerHTML = '';
      const v = document.createElement('video');
      v.src = url; v.controls = true; v.playsInline = true;
      box.append(v);
      v.currentTime = at();
      v.play?.().catch(() => {});
    };
    $('[data-use]', panel).onclick = async e => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = '生成中…';
      const time = at();
      const got = await kernel.thumbUrl(f, time);
      if (!got) { toast('这一帧取不出来，换一个时间点'); btn.disabled = false; btn.textContent = '用这一刻做封面'; return; }
      await kernel.setExt(id, 'cover', { sha256: f.sha256, time });
      toast('封面已换', 'ok');
      render(root, ctx);
    };
    probe.onerror = () => { label.textContent = '读不到时长，按默认'; };
  }

  const save = async patch => {
    await kernel.update(id, patch);
    toast('已保存', 'ok');
  };
  $('#title', root).addEventListener('change', e => save({ title: e.target.value }));
  $('#note', root).addEventListener('change', e => save({ note: e.target.value }));
  $('#pin', root).onclick = async () => { await kernel.update(id, { pinned: !kernel.get(id).pinned }); render(root, ctx); };

  function drawTags() {
    const cur = kernel.get(id);
    $('#tags', root).innerHTML = cur.tags.map(t => `<button class="chip" data-tag="${escapeHtml(t)}">${escapeHtml(t)} ×</button>`).join('');
    $$('#tags .chip', root).forEach(b => b.onclick = async () => {
      await kernel.update(id, { tags: kernel.get(id).tags.filter(x => x !== b.dataset.tag) });
      drawTags();
    });
  }
  drawTags();
  $('#add-tag', root).onclick = async () => {
    const t = await promptSheet({ title: '打一个标签', placeholder: '例如：报销、房子、待读' });
    if (!t) return;
    await kernel.addTag(id, t); drawTags(); toast('已加标签', 'ok');
  };
  $('#copy', root)?.addEventListener('click', async () => {
    await navigator.clipboard.writeText(kernel.get(id).text);
    toast('正文已复制', 'ok');
  });
  $('#dl', root)?.addEventListener('click', async () => {
    for (const f of kernel.get(id).files) {
      const b = await getBlob(f.sha256);
      if (b) downloadBlob(b, f.name);
    }
    toast('开始下载附件');
  });
  $('#ocr', root)?.addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = '识别中…';
    try {
      const { runOCR } = await import('../ocr/index.js');
      const text = await runOCR(kernel.get(id), msg => { btn.textContent = msg; });
      if (text) { await kernel.setExt(id, 'ocr', { text, at: Date.now() }); toast('已提取文字，可被搜到', 'ok'); }
      else toast('没有识别到文字');
    } catch (err) {
      toast(`识别失败：${err.message}`);
    } finally { btn.disabled = false; btn.textContent = '截图取字'; }
  });
  $('#del', root).onclick = async () => {
    const cur = kernel.get(id);
    if (cur.deletedAt) {
      if (!(await confirmSheet({ title: '彻底删除？', body: '附件也会一起删掉，无法恢复。', ok: '彻底删除', danger: true }))) return;
      await kernel.purge(id); ctx.navigate('/inbox'); return;
    }
    if (!(await confirmSheet({ title: '删除这一条？', body: '会放进回收站，30 天内都能恢复。', ok: '删除', danger: true }))) return;
    await kernel.remove(id); ctx.navigate('/inbox');
  };
  $('#restore', root)?.addEventListener('click', async () => { await kernel.restore(id); toast('已恢复', 'ok'); render(root, ctx); });
}

// 笔记的标题就是正文第一行，详情页再把这一行原样铺一遍等于重复。
// 只去掉与标题相同的那一行，正文其余部分不动。
function bodyOf(text, title) {
  const raw = String(text || '');
  const lines = raw.split(/\r?\n/);
  // 只有第一行与标题完全相同才去掉；标题被截断时正文里是全文，不能删。
  const t = String(title || '').trim();
  const sameAsTitle = line => t && String(line || '').trim() === t;
  if (lines.length < 2) return sameAsTitle(lines[0]) ? '' : raw.trim();
  return (sameAsTitle(lines[0]) ? lines.slice(1) : lines).join('\n').trim();
}

// 「链接 · 链接」这种重复的眉标只留一个。
function headLabel(item) {
  const kind = KIND_LABEL[item.kind] || item.kind;
  const parts = describeParts(item);
  return parts && parts !== kind ? `${kind} · ${parts}` : kind;
}
