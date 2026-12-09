// 备份与迁移。导出是唯一的保险，所以它是一等功能，不在设置里当附属项。
import * as db from './db.js';
import { makeZip, readZip } from '../lib/zip.js';
import { normalizeItem, mergeItems } from '../lib/model.js';
import { kernel } from './kernel.js';
import { sha256Hex } from '../lib/text.js';

const APP = 'ShanJu';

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

export async function importFile(file, { mode = 'merge' } = {}) {
  const name = (file.name || '').toLowerCase();
  let incoming = [];
  let blobEntries = [];
  if (name.endsWith('.json')) {
    const data = JSON.parse(await file.text());
    incoming = data.items || (Array.isArray(data) ? data : []);
  } else if (name.endsWith('.zip')) {
    const entries = await readZip(await file.arrayBuffer());
    const map = new Map(entries.map(e => [e.name, e]));
    const manifest = map.get('manifest.json');
    if (manifest) {
      const m = JSON.parse(new TextDecoder().decode(manifest.data));
      if (m.format === 'shanju-v1') {
        incoming = JSON.parse(new TextDecoder().decode(map.get('items.json').data));
        blobEntries = entries.filter(e => e.name.startsWith('blobs/'));
      } else {
        incoming = adaptLegacy(entries, map, m);
        blobEntries = entries.filter(e => e.name.startsWith('blobs/'));
      }
    } else {
      throw new Error('压缩包里没有 manifest.json，无法判断格式');
    }
  } else {
    throw new Error('只支持 .zip 或 .json 备份');
  }

  // 附件先落库，再按哈希引用
  const bySha = new Map();
  for (const e of blobEntries) {
    const sha = e.name.replace('blobs/', '');
    const buf = e.data;
    if (!(await db.get('blobs', sha))) {
      await db.put('blobs', { sha256: sha, blob: new Blob([buf]), size: buf.byteLength, at: Date.now() });
    }
    bySha.set(sha, true);
  }

  let added = 0, updated = 0, skipped = 0;
  for (const raw of incoming) {
    const inc = normalizeItem(raw);
    inc.files = (inc.files || []).filter(f => !f.sha256 || bySha.has(f.sha256));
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
  kernel.log('ok', `导入完成：新增 ${added}，更新 ${updated}，跳过 ${skipped}`);
  kernel.emit('items:changed', { type: 'import' });
  return { added, updated, skipped, total: incoming.length };
}

// 旧版（米仓/拾藏）备份：尽力映射，字段对不上就丢弃，不假装完整。
function adaptLegacy(entries, map, manifest) {
  const recEntry = map.get('records.json');
  if (!recEntry) throw new Error('旧格式备份里没有 records.json，无法迁移');
  const records = JSON.parse(new TextDecoder().decode(recEntry.data));
  const assetEntries = entries.filter(e => e.name.startsWith('assets/'));
  const out = [];
  for (const r of records) {
    const files = [];
    for (const aid of r.assetIds || []) {
      const hit = assetEntries.find(e => e.name.includes(aid));
      if (!hit) continue;
      files.push({ id: aid, sha256: '', name: hit.name.split('/').pop(), mime: '', size: hit.data.byteLength });
    }
    out.push(normalizeItem({
      id: `legacy_${r.id || crypto.randomUUID()}`,
      title: r.title || '',
      note: r.note || '',
      text: r.textContent || r.text || '',
      url: (r.links && r.links[0]) || r.source || '',
      tags: (r.tagNames || (r.tags || []).map(t => t.name || t)).filter(Boolean),
      kind: ({ image: 'image', video: 'video', audio: 'audio', url: 'link', text: 'text' })[r.type] || 'file',
      files,
      source: { type: 'import', ref: 'legacy' },
      createdAt: Date.parse(r.createdAt) || Date.now(),
      updatedAt: Date.parse(r.updatedAt) || Date.now(),
      ext: { legacy: { categoryId: r.categoryId || '', series: r.content?.series || '' } }
    }));
  }
  kernel.log('warn', `按旧格式迁移 ${out.length} 条，附件按文件名匹配，可能不全`);
  return out;
}

function strip(item) { const { searchText, ...rest } = item; return rest; }
function stamp() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
export { sha256Hex };
