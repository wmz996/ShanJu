// 纯函数：不依赖 window / document，Node 与浏览器都能跑。

export function uid(prefix = 'itm') {
  const t = Date.now().toString(36);
  const r = crypto.getRandomValues(new Uint8Array(6));
  return `${prefix}_${t}_${[...r].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 8)}`;
}

export async function sha256Hex(data) {
  let buf;
  if (typeof data === 'string') buf = new TextEncoder().encode(data);
  else if (data instanceof ArrayBuffer) buf = new Uint8Array(data);
  else if (ArrayBuffer.isView(data)) buf = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  else buf = await data.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// 归一化：全角转半角、大小写、去多余空白。保留标点，检索时需要。
export function normalize(s = '') {
  return String(s).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

// 把一段文本切成检索单位：
// 拉丁词按非字母数字切；汉字按 2-gram + 单字；数字按连续串。
export function tokenize(s = '') {
  const text = normalize(s);
  if (!text) return [];
  const out = new Set();
  const latin = text.match(/[a-z0-9][a-z0-9._-]*/g) || [];
  for (const w of latin) {
    if (w.length > 1) out.add(w);
  }
  const cjkRuns = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g) || [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length; i++) {
      out.add(run[i]);
      if (i + 1 < run.length) out.add(run.slice(i, i + 2));
      if (i + 2 < run.length) out.add(run.slice(i, i + 3));
    }
  }
  return [...out];
}

export function hasCJK(s = '') { return CJK.test(s); }

// 自动标题：文件名像人话就用它，否则用来源域名，再否则用日期+类型。
export function suggestTitle({ fileName, url, kind, at = Date.now() } = {}) {
  if (fileName) {
    const base = String(fileName).replace(/\.[a-z0-9]{1,8}$/i, '').trim();
    if (base && !/^(img|dsc|pxl|screenshot|image|photo|video|audio|scan)[-_ ]?\d/i.test(base) && base.length <= 60) {
      return base;
    }
  }
  if (url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch {}
  }
  const d = new Date(at);
  const label = { image: '图片', video: '视频', audio: '音频', file: '文件', link: '链接', text: '笔记', mixed: '条目' }[kind] || '条目';
  return `${d.getMonth() + 1}月${d.getDate()}日的${label}`;
}

export function fmtBytes(n = 0) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), u.length - 1);
  const v = n / Math.pow(1024, i);
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

const pad = n => String(n).padStart(2, '0');
export function fmtDate(ts, withTime = false) {
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const base = sameYear ? `${d.getMonth() + 1}月${d.getDate()}日` : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  return withTime ? `${base} ${pad(d.getHours())}:${pad(d.getMinutes())}` : base;
}
export function fmtRelative(ts) {
  const diff = Date.now() - ts;
  if (diff < 60e3) return '刚刚';
  if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`;
  if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小时前`;
  if (diff < 7 * 86400e3) return `${Math.floor(diff / 86400e3)} 天前`;
  return fmtDate(ts);
}
export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const y = new Date(Date.now() - 86400e3);
  if (dayKey(ts) === dayKey(today)) return '今天';
  if (dayKey(ts) === dayKey(y)) return '昨天';
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 星期${'日一二三四五六'[d.getDay()]}`;
}

export function escapeHtml(s = '') {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function kindOfMime(mime = '', name = '') {
  const m = String(mime).toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('text/')) return 'text';
  const n = String(name).toLowerCase();
  if (/\.(png|jpe?g|gif|webp|avif|bmp|heic|svg)$/.test(n)) return 'image';
  if (/\.(mp4|mov|webm|mkv|avi|m4v)$/.test(n)) return 'video';
  if (/\.(mp3|m4a|wav|ogg|flac|aac|amr)$/.test(n)) return 'audio';
  if (/\.(txt|md|markdown|json|csv|log)$/.test(n)) return 'text';
  return 'file';
}

export function highlight(text, terms) {
  const esc = escapeHtml(text);
  if (!terms || !terms.length) return esc;
  let out = esc;
  for (const t of terms.slice(0, 8)) {
    if (!t) continue;
    const safe = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(${safe})`, 'gi'), '<mark>$1</mark>');
  }
  return out;
}

// 把 HTML 片段压成纯文字。分享进来的网页标题常带标签。
export function stripHtml(s = '') {
  return String(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

// 按字符截断，不切半个字，末尾加省略号。
export function truncate(s = '', n = 80) {
  const str = String(s);
  return str.length > n ? str.slice(0, n) + '…' : str;
}
