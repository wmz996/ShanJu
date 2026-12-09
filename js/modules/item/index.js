import { $, $$, icon, toast, confirmSheet, promptSheet, downloadBlob } from '../../kernel/ui.js';
import { fmtDate, fmtBytes, escapeHtml } from '../../lib/text.js';
import { KIND_LABEL, SOURCE_LABEL, normalizeItem } from '../../lib/model.js';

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
  root.innerHTML = `
    <div class="detail-head">
      <button class="icon-btn" id="back" aria-label="返回">${icon('back')}</button>
      <span class="eyebrow">${KIND_LABEL[item.kind] || item.kind} · ${fmtDate(item.createdAt, true)}</span>
      <span style="flex:1"></span>
      <button class="icon-btn" id="pin" aria-label="置顶">${item.pinned ? '★' : '☆'}</button>
    </div>
    <textarea class="detail-title" id="title" rows="1" aria-label="标题">${escapeHtml(item.title)}</textarea>
    <div class="stack" style="margin-top:16px">
      <div id="preview"></div>
      <label class="field"><span>备注（只给自己看）</span>
        <textarea class="input" id="note" rows="3" placeholder="为什么留着它，以后会在什么场合用到">${escapeHtml(item.note)}</textarea>
      </label>
      ${item.text ? `<div class="card"><p class="body-text" id="body-text">${escapeHtml(item.text)}</p></div>` : ''}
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
  for (const f of files) {
    const { blobUrl } = await import('../../kernel/blob.js');
    const url = await blobUrl(f.sha256);
    if (!url) continue;
    if (f.mime?.startsWith('image/')) {
      preview.append(Object.assign(new Image(), { src: url, alt: f.name, style: 'width:100%;border-radius:8px;border:1px solid var(--line)' }));
    } else if (f.mime?.startsWith('video/')) {
      const v = document.createElement('video');
      v.src = url; v.controls = true; v.playsInline = true;
      v.style.cssText = 'width:100%;border-radius:8px;border:1px solid var(--line)';
      preview.append(v);
    } else if (f.mime?.startsWith('audio/')) {
      const a = document.createElement('audio'); a.src = url; a.controls = true;
      a.style.cssText = 'width:100%;margin:8px 0';
      preview.append(a);
    } else {
      const row = document.createElement('div');
      row.className = 'card';
      row.innerHTML = `<div class="spread"><span>${icon('file')} ${escapeHtml(f.name)}</span><span class="muted">${fmtBytes(f.size)}</span></div>`;
      row.style.marginBottom = '8px';
      preview.append(row);
    }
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
    const { getBlob } = await import('../../kernel/blob.js');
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
