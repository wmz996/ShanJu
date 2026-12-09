// 一条记录的结构与规范化。导入、编辑、备份恢复都走这里，避免半截数据进库。
import { normalize, uid, suggestTitle, stripHtml, truncate, kindOfMime } from './text.js';

export const SCHEMA_VERSION = 1;

export function normalizeItem(raw = {}) {
  const at = Number(raw.createdAt) || Date.now();
  const files = Array.isArray(raw.files) ? raw.files.filter(Boolean) : [];
  const kind = raw.kind || inferKind(files, raw);
  const item = {
    id: raw.id || uid('itm'),
    kind,
    title: (raw.title || '').trim() || deriveTitle(raw, kind, at),
    note: raw.note || '',
    text: raw.text || '',
    url: raw.url || '',
    tags: [...new Set((raw.tags || []).map(t => String(t).trim()).filter(Boolean))].slice(0, 32),
    files,
    source: {
      type: raw.source?.type || 'manual',
      app: raw.source?.app || '',
      from: raw.source?.from || '',
      ref: raw.source?.ref || ''
    },
    meta: {
      mime: raw.meta?.mime || '',
      size: Number(raw.meta?.size) || 0,
      width: Number(raw.meta?.width) || 0,
      height: Number(raw.meta?.height) || 0,
      duration: Number(raw.meta?.duration) || 0
    },
    ext: raw.ext && typeof raw.ext === 'object' ? raw.ext : {},
    pinned: !!raw.pinned,
    createdAt: at,
    updatedAt: Number(raw.updatedAt) || at,
    deletedAt: Number(raw.deletedAt) || 0
  };
  item.searchText = buildSearchText(item);
  return item;
}

export function inferKind(files = [], raw = {}) {
  if (!files.length) return raw.url ? 'link' : 'text';
  const kinds = new Set(files.map(f => kindOfMime(f.mime, f.name)));
  if (kinds.size === 1) {
    const only = [...kinds][0];
    return only === 'text' ? 'file' : only;
  }
  return 'mixed';
}

// 标题优先取正文第一行，其次链接域名，最后才是日期+类型。
export function deriveTitle(raw = {}, kind = 'text', at = Date.now()) {
  const fileName = raw.fileName || raw.files?.[0]?.name || '';
  const src = String(raw.text || raw.note || '').split(/\r?\n/).find(l => l.trim()) || '';
  const body = stripHtml(src).trim();
  if (body) return truncate(body, 40);
  return suggestTitle({ fileName, url: raw.url, kind, at });
}

export function buildSearchText(item) {
  const parts = [item.title, item.note, item.text, item.url, item.source?.app, item.source?.from, item.tags.join(' ')];
  for (const f of item.files) parts.push(f.name || '');
  const ocr = item.ext?.ocr?.text;
  if (ocr) parts.push(ocr);
  const ai = item.ext?.ai?.summary;
  if (ai) parts.push(ai);
  return normalize(parts.filter(Boolean).join(' \n '));
}

// 一条记录的「实际构成」。kind 是主类型，用来显示；构成用来筛选。
// 米仓的教训：type 是标签，不是互斥开关。一条里同时有图和视频是正常的。
export function partsOf(item = {}) {
  const p = { image: 0, video: 0, audio: 0, file: 0, link: 0, text: 0 };
  for (const f of item.files || []) {
    const t = kindOfMime(f.mime, f.name);
    if (t === 'image' || t === 'video' || t === 'audio') p[t] += 1;
    else p.file += 1;
  }
  if (item.url) p.link = 1;
  if (!(item.files || []).length && !item.url) p.text = 1;
  return p;
}

// 筛选语义：包含，而不是等于。点图片，凡是有图的都出来。
export function kindMatches(item, key) {
  if (!key) return true;
  const p = partsOf(item);
  if (key === 'mixed') {
    const n = ['image', 'video', 'audio', 'file', 'link', 'text'].filter(k => p[k] > 0).length;
    return n >= 2;
  }
  return (p[key] || 0) > 0;
}

export function describeParts(item = {}) {
  const p = partsOf(item);
  const out = [];
  if (p.image) out.push(`${p.image} 张图`);
  if (p.video) out.push(`${p.video} 个视频`);
  if (p.audio) out.push(`${p.audio} 段音频`);
  if (p.file) out.push(`${p.file} 个文件`);
  if (p.link) out.push('链接');
  if (p.text) out.push('文字');
  return out.join(' · ') || '空';
}

export const KIND_LABEL = { text: '笔记', link: '链接', image: '图片', video: '视频', audio: '音频', file: '文件', mixed: '混合' };
export const SOURCE_LABEL = { share: '分享进来', paste: '粘贴', upload: '上传', clipboard: '剪贴板', manual: '手动记录', import: '导入', ocr: '截图取字' };

export function mergeItems(local, incoming) {
  // 同一条只留一份：更新的一方胜出。导入是恢复，不是收集。
  const newer = (incoming.updatedAt || 0) > (local.updatedAt || 0) ? incoming : local;
  const older = newer === local ? incoming : local;
  return normalizeItem({
    ...older,
    ...newer,
    createdAt: Math.min(local.createdAt, incoming.createdAt),
    tags: [...new Set([...(local.tags || []), ...(incoming.tags || [])])],
    files: dedupeFiles([...(local.files || []), ...(incoming.files || [])])
  });
}

export function dedupeFiles(files) {
  const seen = new Set();
  const out = [];
  for (const f of files) {
    const key = f.sha256 || f.id || f.name;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}
