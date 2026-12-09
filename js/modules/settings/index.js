import { $, $$, icon, toast, confirmSheet, downloadBlob } from '../../kernel/ui.js';
import { fmtBytes } from '../../lib/text.js';

export const manifest = { id: 'settings', title: '更多', icon: 'more', order: 5 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  const st = kernel.stat();
  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">设置</p><h1>更多</h1><p class="sub">导出是唯一的保险。换手机前先导一次。</p></div></div>
    <div class="stack">
      <div class="card">
        <p class="eyebrow">备份</p>
        <p class="muted" style="font-size:13px;margin:6px 0 12px">ZIP 含全部附件，用来换设备或整库恢复。JSON 只有文字信息，体积小。</p>
        <div class="row">
          <button class="btn primary" id="exp-zip">${icon('export')} 导出 ZIP</button>
          <button class="btn" id="exp-json">导出 JSON</button>
        </div>
        <div class="row" style="margin-top:10px">
          <button class="btn" id="imp">${icon('import')} 导入备份</button>
          <input type="file" id="imp-file" accept=".zip,.json" multiple hidden>
        </div>
        <p class="muted" id="io-status" style="font-size:12px;margin-top:10px">现有 ${st.total} 条，附件占用 ${fmtBytes(st.bytes)}。</p>
      </div>

      <div class="card">
        <p class="eyebrow">存储</p>
        <p class="muted" id="quota" style="font-size:13px;margin:6px 0 10px">正在读取浏览器配额…</p>
        <div class="row">
          <button class="btn small" id="persist">申请长期保存</button>
          <a class="btn ghost small" href="#/stats">统计</a>
          <a class="btn ghost small" href="#/duplicates">查重</a>
        </div>
        <p class="muted" style="font-size:12px;margin-top:10px">浏览器的存储可能被系统回收。装到桌面、申请长期保存、定期导出，三件事一起做才稳。</p>
      </div>

      <div class="card">
        <p class="eyebrow">维护</p>
        <div class="row" style="margin-top:10px">
          <a class="btn ghost small" href="#/trash">回收站${st.deleted ? `（${st.deleted}）` : ''}</a>
          <a class="btn ghost small" href="#/diagnostics">诊断</a>
          <a class="btn ghost small" href="#/help">用法与边界</a>
        </div>
      </div>

      <div class="card">
        <p class="eyebrow">危险操作</p>
        <p class="muted" style="font-size:13px;margin:6px 0 10px">清空会删掉本机全部条目和附件，不可恢复。先导出。</p>
        <button class="btn danger small" id="wipe">清空全部数据</button>
      </div>

      <p class="muted" style="font-size:12px;text-align:center;padding:12px 0">
        山居 v${st.version} · 数据格式 v${kernel.schema} · 没有账号，没有服务器
      </p>
    </div>`;

  $('#exp-zip', root).onclick = async () => {
    const btn = $('#exp-zip', root); btn.disabled = true; btn.textContent = '正在打包…';
    try {
      const { blob, name, count } = await kernel.exportAll({ format: 'zip' });
      downloadBlob(blob, name);
      $('#io-status', root).textContent = `已导出 ${count} 条到 ${name}`;
      toast('备份已生成', 'ok');
    } catch (e) { toast(`导出失败：${e.message}`); }
    finally { btn.disabled = false; btn.innerHTML = `${icon('export')} 导出 ZIP`; }
  };
  $('#exp-json', root).onclick = async () => {
    try {
      const { blob, name } = await kernel.exportAll({ format: 'json' });
      downloadBlob(blob, name);
      toast('JSON 已生成', 'ok');
    } catch (e) { toast(`导出失败：${e.message}`); }
  };
  $('#imp', root).onclick = () => $('#imp-file', root).click();
  $('#imp-file', root).onchange = async e => {
    const files = [...e.target.files];
    if (!files.length) return;
    const names = files.map(f => f.name).join('\n');
    if (!(await confirmSheet({ title: files.length > 1 ? `导入这 ${files.length} 个文件？` : '导入这个备份？', body: `${names}\n同一条只留一份，较新的那次修改胜出。旧版分卷备份请把各卷一起选中。`, ok: '导入' }))) return;
    const status = $('#io-status', root);
    status.textContent = '正在读取…';
    try {
      const r = await kernel.importAll(files);
      const miss = r.droppedFiles ? `，${r.droppedFiles} 个附件本机没有（只恢复了信息）` : '';
      status.textContent = `导入完成：新增 ${r.added}，更新 ${r.updated}${miss}`;
      toast(r.droppedFiles ? '导入完成，有附件缺失' : '导入完成', 'ok');
      setTimeout(() => ctx.navigate('/inbox'), 600);
    } catch (err) {
      status.textContent = `导入失败：${err.message}`;
      toast(`导入失败：${err.message}`);
    }
    e.target.value = '';
  };
  $('#persist', root).onclick = async () => {
    if (!navigator.storage?.persist) return toast('这个浏览器不支持申请');
    const ok = await navigator.storage.persist();
    toast(ok ? '已获得长期保存' : '浏览器拒绝了，建议定期导出');
  };
  $('#wipe', root).onclick = async () => {
    if (!(await confirmSheet({ title: '清空全部？', body: '所有条目和附件都会消失，无法恢复。建议先导出 ZIP。', ok: '清空', danger: true }))) return;
    if (!(await confirmSheet({ title: '真的确定？', body: '这是第二次确认。', ok: '我确定', danger: true }))) return;
    await kernel.wipe(); toast('已清空'); ctx.navigate('/inbox');
  };

  try {
    const est = await navigator.storage?.estimate?.();
    if (est) $('#quota', root).textContent = `已用 ${fmtBytes(est.usage || 0)} / 可用约 ${fmtBytes(est.quota || 0)}`;
  } catch {}
}
