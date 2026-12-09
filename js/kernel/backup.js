// 备份与迁移。导出是唯一的保险，所以它是一等功能，不在设置里当附属项。
import * as db from './db.js';
import { makeZip, readZip } from '../lib/zip.js';
import { normalizeItem, mergeItems } from '../lib/model.js';
import { kernel } from './kernel.js';
import { sha256Hex } from '../lib/text.js';
import { convertLegacyRecord, buildCatPath, guessMime } from '../lib/legacy.js';

const APP = 'ShanJu';
const dec = new TextDecoder();

export async function exportZip({ includeDeleted = false } = {}) {
  const items = [...kernel.items.values()].filter(i => includeDeleted || !i.deletedAt);
  const blobs = await db.all('blobs');
  const used = new Set();
  for (const it of items) for (const f of it.files) used.add(f.sha256);

  const entries = [];
  const manifest = {
    app: APP, schema: 1, appVersion: kernel.version,
    exportedAt: Date.now(), itemCount: items.length,
    blobCount: [...used].length, format: 'shanju-v1'
  };
  entries.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
  entries.push({ name: 'items.json', data: JSON.stringify(items, null, 2) });

  for (const b of blobs) {
    if (!used.has(b.sha256)) continue;
    const buf = new Uint8Array(await b.blob.arrayBuffer());
    entries.push({ name: `blobs/${b.sha256}`, data: buf });
  }
  const blob = makeZip(entries);
  kernel.log('ok', `导出备份：${items.length} 条，${used.size} 个附件`);
  return { blob, name: `shanju-${stamp()}.zip`, count: items.length };
}

export async function exportJson() {
  const items = [...kernel.items.values()].filter(i => !i.deletedAt);
  const payload = { app: APP, schema: 1, appVersion: kernel.version, exportedAt: Date.now(), format: 'shanju-json', items };
  kernel.log('ok', `导出 JSON：${items.length} 条（不含附件二进制）`);
  return { blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), name: `shanju-${stamp()}.json`, count: items.length };
}

// 单文件保持旧签名；多文件（旧备份会分卷）走 importFiles。
export async function importFile(file, opts = {}) {
  return importFiles([file], opts);
}

export async function importFiles(files, { mode = 'merge' } = {}) {
  const list = [...files].filter(Boolean);
  if (!list.length) throw new Error('没有选中文件');

  const jsonFile = list.find(f => (f.name || '').toLowerCase().endsWith('.json'));
  if (jsonFile && list.length === 1) {
    const data = JSON.parse(await jsonFile.text());
    const incoming = data.items || (Array.isArray(data) ? data : []);
    return commit(incoming, [], { mode, label: 'JSON' });
  }

  const packs = [];
  for (const f of list) {
    if (!(f.name || '').toLowerCase().endsWith('.zip')) continue;
    const entries = await readZip(await f.arrayBuffer());
    const map = new Map(entries.map(e => [e.name, e]));
    const mEntry = map.get('manifest.json');
    if (!mEntry) throw new Error(`${f.name} 里没有 manifest.json，无法判断格式`);
    packs.push({ entries, map, m: JSON.parse(dec.decode(mEntry.data)), name: f.name });
  }
  if (!packs.length) throw new Error('只支持 .zip 或 .json 备份');

  const native = packs[0].m.format === 'shanju-v1';
  if (native) {
    const incoming = JSON.parse(dec.decode(packs[0].map.get('items.json').data));
    const blobEntries = packs[0].entries.filter(e => e.name.startsWith('blobs/'));
    return commit(incoming, blobEntries, { mode, label: '山居备份' });
  }

  const { items, blobs } = await adaptLegacy(packs);
  return commit(items, blobs, { mode, label: `米仓备份（${packs.length} 卷）` });
}

async function commit(incoming, blobEntries, { mode, label }) {
  // 附件先落库，再按哈希引用
  const bySha = new Map();
  for (const e of blobEntries) {
    const sha = e.name ? e.name.replace('blobs/', '') : e.sha256;
    const buf = e.data;
    const have = await db.get('blobs', sha);
    if (!have) await db.put('blobs', { sha256: sha, blob: new Blob([buf]), size: buf.byteLength, at: Date.now() });
    bySha.set(sha, true);
  }

  let added = 0, updated = 0, skipped = 0, droppedFiles = 0;
  for (const raw of incoming) {
    const inc = normalizeItem(raw);
    // 只保留「包里带了」或「本机已经有」的附件。JSON 备份不带二进制，
    // 以前一律按包内清单过滤，结果在同一台机器上恢复 JSON 也会把附件引用删掉。
    const kept = [];
    for (const f of inc.files || []) {
      if (!f.sha256) { kept.push(f); continue; }
      if (bySha.has(f.sha256)) { kept.push(f); continue; }
      if (await db.get('blobs', f.sha256)) { kept.push(f); continue; }
      droppedFiles += 1;
    }
    inc.files = kept;
    const local = kernel.items.get(inc.id);
    if (!local) {
      kernel.items.set(inc.id, inc);
      if (!inc.deletedAt) kernel.index.add(inc.id, inc.searchText);
      await db.put('items', strip(inc));
      added++;
    } else {
      const merged = mergeItems(local, inc);
      kernel.items.set(merged.id, merged);
      if (!merged.deletedAt) kernel.index.add(merged.id, merged.searchText);
      await db.put('items', strip(merged));
      updated++;
    }
  }
  const missing = droppedFiles ? `，${droppedFiles} 个附件本机没有（只恢复了条目信息）` : '';
  kernel.log(droppedFiles ? 'warn' : 'ok', `${label}导入完成：新增 ${added}，更新 ${updated}，跳过 ${skipped}${missing}`);
  kernel.emit('items:changed', { type: 'import' });
  return { added, updated, skipped, droppedFiles, total: incoming.length };
}

// ---- 旧版（米仓/拾藏）----
// 备份结构见旧仓库 docs/BACKUP_FORMAT.md：manifest + records/categories/tags/assets.json
// 附件在 assets/<id>.<ext>，缩略图在 thumbs/<id>.jpg，大库会按 part 分卷。
async function adaptLegacy(packs) {
  const readJson = name => {
    for (const p of packs) {
      const e = p.map.get(name);
      if (e) { try { return JSON.parse(dec.decode(e.data)); } catch { return null; } }
    }
    return null;
  };

  const records = [];
  for (const p of packs) if (p.map.get('records.json')) records.push(...JSON.parse(dec.decode(p.map.get('records.json').data)));
  if (!records.length) throw new Error('旧格式备份里没有 records.json，无法迁移');

  const tags = readJson('tags.json') || [];
  const cats = readJson('categories.json') || [];
  const assets = readJson('assets.json') || [];

  const tagName = new Map((Array.isArray(tags) ? tags : []).map(t => [t.id, t.name || t.title || '']));
  const catPath = buildCatPath(Array.isArray(cats) ? cats : []);
  const assetMeta = new Map((Array.isArray(assets) ? assets : []).map(a => [a.id, a]));

  const fileById = new Map();
  const blobs = [];

  // 第一遍：附件本体，顺便算哈希（旧包里有 checksums.json，但自己算一遍更稳）
  for (const p of packs) {
    for (const e of p.entries) {
      const m = /^assets\/(.+)$/.exec(e.name);
      if (!m) continue;
      const id = m[1].replace(/\.[^.]+$/, '');
      const buf = e.data;
      const sha = await sha256Hex(buf);
      const meta = assetMeta.get(id) || {};
      const name = meta.name || m[1];
      const mime = meta.mime || meta.type || guessMime(name);
      const f = { id: sha, sha256: sha, name, mime, size: buf.byteLength };
      if (meta.duration) f.duration = Number(meta.duration) || 0;
      if (meta.width) f.width = Number(meta.width) || 0;
      fileById.set(id, f);
      blobs.push({ sha256: sha, data: buf });
    }
  }

  // 第二遍：旧缩略图，直接接管，不用重算（视频要挂两个键：默认帧和指定帧）
  for (const p of packs) {
    for (const e of p.entries) {
      const m = /^thumbs\/(.+)$/.exec(e.name);
      if (!m) continue;
      const id = m[1].replace(/\.[^.]+$/, '');
      const f = fileById.get(id);
      if (!f) continue;
      blobs.push({ sha256: `t:${f.sha256}`, data: e.data });
      if ((f.mime || '').startsWith('video/')) blobs.push({ sha256: `t:${f.sha256}@0.30`, data: e.data });
    }
  }

  const items = records.map(r => convertLegacyRecord(r, { tagName, catPath, fileById }));
  kernel.log('warn', `按旧格式迁移 ${items.length} 条，附件已按内容哈希重新落库`);
  return { items, blobs };
}

function strip(item) { const { searchText, ...rest } = item; return rest; }
function stamp() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
export { sha256Hex };
