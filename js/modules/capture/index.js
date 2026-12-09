import { $, $$, icon, toast } from '../../kernel/ui.js';
import { fmtBytes } from '../../lib/text.js';

export const manifest = { id: 'capture', title: '添加', icon: 'add', order: 3 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  let mode = 'text';
  let files = [];

  root.innerHTML = `
    <div class="page-head">
      <div><p class="eyebrow">收进来</p><h1>添加</h1><p class="sub">保存时不问你放哪，只记来源和时间。</p></div>
    </div>
    <div class="seg" id="mode" style="margin-bottom:16px">
      <button class="chip on" data-m="text">文字 / 笔记</button>
      <button class="chip" data-m="link">链接</button>
      <button class="chip" data-m="file">文件 / 图片</button>
      <button class="chip" data-m="clip">从剪贴板</button>
    </div>
    <form id="form" class="stack">
      <div id="pane"></div>
      <label class="field"><span>备注（可选）</span><input class="input" id="note" placeholder="一句话说明，以后能靠它想起来"></label>
      <label class="field"><span>标签（可选，逗号分隔）</span><input class="input" id="tags" placeholder="报销, 房子"></label>
      <div class="row">
        <button class="btn primary" type="submit">${icon('check')} 存进来</button>
        <button class="btn ghost" type="button" id="reset">清空</button>
        <span class="muted" id="hint" style="font-size:12px"></span>
      </div>
    </form>`;

  const pane = $('#pane', root);

  function drawPane() {
    if (mode === 'text') {
      pane.innerHTML = `<label class="field"><span>正文</span><textarea class="input" id="text" rows="8" placeholder="粘贴或写点什么。可以是会议记录、一段话、一份清单。"></textarea></label>`;
    } else if (mode === 'link') {
      pane.innerHTML = `<label class="field"><span>网址</span><input class="input" id="url" type="url" inputmode="url" placeholder="https://…"></label>
        <label class="field"><span>为什么要留（可选）</span><textarea class="input" id="text" rows="3" placeholder="当时在找什么，为什么觉得有用"></textarea></label>`;
    } else if (mode === 'file') {
      pane.innerHTML = `<div class="capture-drop" id="drop">
          ${icon('import')}<p style="margin-top:8px">点这里选文件，或者把文件拖进来</p>
          <p class="muted" style="font-size:12px">图片、视频、音频、PDF、任何文件。同一份文件只存一次。</p>
          <input type="file" id="file" multiple hidden>
        </div>
        <ul class="filelist" id="files"></ul>`;
      const drop = $('#drop', pane), input = $('#file', pane);
      drop.onclick = () => input.click();
      input.onchange = () => addFiles([...input.files]);
      drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
      drawFiles();
    } else {
      pane.innerHTML = `<div class="card"><p class="muted" style="font-size:14px">读一次系统剪贴板。手机上可能被权限拦住，那就用「文字」页长按粘贴。</p>
        <button class="btn small" id="readclip" type="button" style="margin-top:12px">读取剪贴板</button>
        <pre id="clippreview" class="body-text" style="margin-top:12px;font-size:13px;white-space:pre-wrap"></pre></div>
        <label class="field" style="margin-top:16px"><span>正文（可直接改）</span><textarea class="input" id="text" rows="6"></textarea></label>`;
      $('#readclip', pane).onclick = async () => {
        try {
          const text = await navigator.clipboard.readText();
          $('#text', pane).value = text;
          toast('已读取', 'ok');
        } catch { toast('读不到剪贴板，请手动粘贴'); }
      };
    }
  }

  function addFiles(list) {
    for (const f of list) {
      if (!files.some(x => x.name === f.name && x.size === f.size)) files.push(f);
    }
    drawFiles();
  }
  function drawFiles() {
    const ul = $('#files', pane);
    if (!ul) return;
    ul.innerHTML = files.map((f, i) => `<li><span>${f.name}</span><span class="muted">${fmtBytes(f.size)} <button type="button" data-i="${i}" style="border:0;background:none;cursor:pointer;color:var(--seal)">移除</button></span></li>`).join('');
    $$('[data-i]', ul).forEach(b => b.onclick = () => { files.splice(+b.dataset.i, 1); drawFiles(); });
  }

  $('#mode', root).addEventListener('click', e => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    mode = b.dataset.m;
    $$('#mode .chip', root).forEach(c => c.classList.toggle('on', c === b));
    drawPane();
  });

  $('#reset', root).onclick = () => { files = []; drawPane(); $('#note', root).value = ''; $('#tags', root).value = ''; };

  $('#form', root).addEventListener('submit', async e => {
    e.preventDefault();
    const note = $('#note', root).value.trim();
    const tags = $('#tags', root).value.split(/[,，\s]+/).filter(Boolean);
    const text = $('#text', pane)?.value.trim() || '';
    const url = $('#url', pane)?.value.trim() || '';
    if (mode === 'file' && !files.length) return toast('先选文件');
    if (mode !== 'file' && !text && !url) return toast('还没有内容');
    const hint = $('#hint', root);
    hint.textContent = '正在存…';
    try {
      const item = await kernel.ingest({
        text, url, note, tags, files,
        kind: mode === 'link' ? 'link' : undefined,
        source: { type: mode === 'link' ? 'manual' : 'manual', app: mode === 'clip' ? '剪贴板' : '表单' }
      });
      toast('已存进来', 'ok');
      hint.textContent = '';
      files = [];
      ctx.navigate(`/item/${item.id}`);
    } catch (err) {
      hint.textContent = '';
      toast(`存失败：${err.message}`);
    }
  });

  drawPane();
}
