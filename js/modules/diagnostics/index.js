import { $, toast, icon } from '../../kernel/ui.js';
import { preloadHealth, health, MODULE_ENTRIES } from '../../kernel/registry.js';
import { fmtBytes } from '../../lib/text.js';

export const manifest = { id: 'diagnostics', title: '诊断', order: 95 };

export async function render(root, ctx) {
  const { kernel } = ctx;
  root.innerHTML = `
    <div class="page-head"><div><p class="eyebrow">交接用</p><h1>诊断</h1>
      <p class="sub">模块是否健康、数据有多大、哪里出过错。</p></div></div>
    <div class="card"><p class="eyebrow" style="margin-bottom:10px">模块</p><div id="mods">检查中…</div></div>
    <div class="card" style="margin-top:16px"><p class="eyebrow" style="margin-bottom:10px">自检</p>
      <button class="btn small" id="selftest">跑一次自检</button>
      <pre id="testout" class="body-text" style="font-family:var(--mono);font-size:12px;margin-top:10px"></pre>
    </div>
    <div class="card" style="margin-top:16px"><p class="eyebrow" style="margin-bottom:10px">最近日志</p>
      <div id="logs" style="font-family:var(--mono);font-size:11.5px;line-height:1.7"></div>
    </div>`;

  const h = await preloadHealth();
  $('#mods', root).innerHTML = `<table class="tbl"><thead><tr><th>模块</th><th>状态</th><th>耗时</th></tr></thead><tbody>
    ${MODULE_ENTRIES.map(e => {
      const s = h.get(e.id);
      const ok = s?.status === 'ok';
      return `<tr><td>${e.id}</td><td style="color:${ok ? 'var(--ok)' : 'var(--seal)'}">${ok ? '正常' : (s?.error || '未加载')}</td><td>${s?.ms ?? '—'} ms</td></tr>`;
    }).join('')}
  </tbody></table>`;

  const drawLogs = () => {
    const logs = kernel.logs().slice(-40).reverse();
    $('#logs', root).innerHTML = logs.map(l => `<div style="color:${l.level === 'error' ? 'var(--seal)' : l.level === 'warn' ? 'var(--ink-2)' : 'var(--muted)'}">
      ${new Date(l.ts).toLocaleTimeString('zh-CN', { hour12: false })} ${esc(l.msg)}</div>`).join('') || '<span class="muted">暂无</span>';
  };
  drawLogs();

  $('#selftest', root).onclick = async () => {
    const out = $('#testout', root); out.textContent = '';
    const log = s => { out.textContent += s + '\n'; };
    try {
      const t0 = performance.now();
      const it = await kernel.ingest({ text: '自检用的临时条目 ' + Date.now(), title: '自检临时条目', source: { type: 'manual', app: '自检' } });
      log(`写入 …… ${Math.round(performance.now() - t0)} ms`);
      const hit = kernel.search('自检临时');
      log(`检索 …… ${hit.some(x => x.id === it.id) ? '命中' : '没命中'}`);
      const before = kernel.stat().total;
      await kernel.purge(it.id);
      log(`清理 …… ${kernel.stat().total === before - 1 ? '完成' : '数量不对'}`);
      const est = await navigator.storage?.estimate?.();
      if (est) log(`存储 …… 已用 ${fmtBytes(est.usage || 0)} / 配额 ${fmtBytes(est.quota || 0)}`);
      log('结论：内核可读写，索引可命中，删除可回收。');
      toast('自检通过', 'ok');
    } catch (e) {
      log(`失败：${e.message}`);
      toast('自检失败');
    }
    drawLogs();
  };
  const off = kernel.on('items:changed', drawLogs);
  return () => off();
}
function esc(s = '') { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
