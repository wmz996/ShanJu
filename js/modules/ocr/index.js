// 可选模块：截图取字。默认不加载，点的时候才去取识别引擎（需要联网一次）。
// 失败不影响其它任何功能。
export const manifest = { id: 'ocr', title: '截图取字', optional: true };

let loading = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('识别引擎下载失败，可能没网或被拦'));
    document.head.append(s);
  });
}

export async function runOCR(item, onProgress = () => {}) {
  const file = (item.files || []).find(f => f.mime?.startsWith('image/'));
  if (!file) throw new Error('这一条没有图片');
  onProgress('准备引擎…');
  if (!window.Tesseract) {
    loading = loading || loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    await loading;
    if (!window.Tesseract) throw new Error('识别引擎没有就绪');
  }
  const { getBlob } = await import('../../kernel/blob.js');
  const blob = await getBlob(file.sha256);
  if (!blob) throw new Error('附件读不到');
  const worker = await window.Tesseract.createWorker('chi_sim+eng', 1, {
    logger: m => { if (m.status === 'recognizing text') onProgress(`识别中 ${Math.round(m.progress * 100)}%`); }
  });
  try {
    const { data } = await worker.recognize(blob);
    return (data.text || '').trim();
  } finally {
    await worker.terminate();
  }
}

export async function render(root) {
  root.innerHTML = `<div class="page-head"><div><p class="eyebrow">可选</p><h1>截图取字</h1>
    <p class="sub">在图片详情里点「截图取字」。引擎约 15MB，只在第一次点的时候下载。</p></div></div>
    <div class="card"><p>识别结果会存进条目，之后可以用图里的字搜到它。</p>
    <p class="muted" style="font-size:13px;margin-top:8px">准确率看字号和对比度。竖排、花背景、小字会掉。识别失败不影响条目本身。</p></div>`;
}
