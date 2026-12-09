// 内核：唯一的数据入口。模块只能通过这里说话，不直接碰 IndexedDB。
// 十二个方法的名字与签名是对外契约，改之前先看 docs/06-模块规范.md。
import * as db from './db.js';
import * as blob from './blob.js';
import { SearchIndex } from '../lib/search.js';
import { normalizeItem, buildSearchText, KIND_LABEL } from '../lib/model.js';
import { uid } from '../lib/text.js';

const listeners = new Map();
const logRing = [];
let readyPromise = null;

export const kernel = {
  items: new Map(),
  index: new SearchIndex(),
  version: '0.1.0',
  schema: 1,

  get ready() { return readyPromise || (readyPromise = this.boot()); },

  // 重新从库里读一遍。分享进来的写入发生在 Service Worker 里，
  // 页面里的内存副本可能是旧的，得主动同步一次。
  async reload() {
    const items = await db.all('items');
    this.items.clear();
    this.index = new SearchIndex();
    for (const raw of items) {
      const it = normalizeItem(raw);
      this.items.set(it.id, it);
      if (!it.deletedAt) this.index.add(it.id, it.searchText);
    }
    this.log('info', `同步完成，${this.items.size} 条`);
    this.emit('items:changed', { type: 'reload' });
    return this.items.size;
  },

  async boot() {
    const [items, metas] = await Promise.all([db.all('items'), db.all('meta')]);
    for (const raw of items) {
      const it = normalizeItem(raw);
      this.items.set(it.id, it);
      if (!it.deletedAt) this.index.add(it.id, it.searchText);
    }
    this.metaCache = this.metaCache || new Map();
    for (const m of metas) this.metaCache.set(m.k, m.v);
    this.log('info', `内核启动，载入 ${this.items.size} 条`);
    return this;
  },

  // ---- 事件 ----
  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt)?.delete(fn);
  },
  emit(evt, payload) {
    for (const fn of listeners.get(evt) || []) {
      try { fn(payload); } catch (e) { console.error(`[listener:${evt}]`, e); }
    }
  },

  // ---- 日志 ----
  log(level, msg, extra = {}) {
    const rec = { ts: Date.now(), level, msg, ...extra };
    logRing.push(rec);
    if (logRing.length > 300) logRing.shift();
    if (level === 'error') console.warn('[ShanJu]', msg, extra);
    db.put('events', rec).catch(() => {});
  },
  logs() { return [...logRing]; },

  async task(name, fn, timeoutMs = 20000) {
    const started = Date.now();
    try {
      const result = await Promise.race([
        Promise.resolve().then(fn),
        new Promise((_, rej) => setTimeout(() => rej(new Error(`任务超时：${name}`)), timeoutMs))
      ]);
      this.log('ok', `${name} 完成`, { ms: Date.now() - started });
      return result;
    } catch (e) {
      this.log('error', `${name} 失败：${e.message}`, { stack: String(e.stack || '').slice(0, 600) });
      throw e;
    }
  },

  // ---- 读 ----
  get(id) { return this.items.get(id) || null; },

  list({ kind = '', tag = '', sourceType = '', deleted = false, q = '', sort = 'time' } = {}) {
    let arr = [...this.items.values()].filter(it => (deleted ? !!it.deletedAt : !it.deletedAt));
    if (kind) arr = arr.filter(it => it.kind === kind);
    if (tag) arr = arr.filter(it => it.tags.includes(tag));
    if (sourceType) arr = arr.filter(it => it.source.type === sourceType);
    if (q) {
      const ids = this.index.search(q) || [];
      const set = new Set(ids);
      arr = arr.filter(it => set.has(it.id));
    }
    if (sort === 'time') arr.sort((a, b) => (b.pinned - a.pinned) || (b.createdAt - a.createdAt));
    else arr.sort((a, b) => a.title.localeCompare(b.title, 'zh'));
    return arr;
  },

  search(q, opts = {}) {
    const ids = this.index.search(q, opts.limit || 300);
    if (ids === null) return [];
    const set = new Set(ids);
    let arr = [...this.items.values()].filter(it => !it.deletedAt && set.has(it.id));
    if (opts.kind) arr = arr.filter(it => it.kind === opts.kind);
    if (opts.tag) arr = arr.filter(it => it.tags.includes(opts.tag));
    arr.sort((a, b) => b.pinned - a.pinned || b.createdAt - a.createdAt);
    return arr;
  },

  tags() {
    const map = new Map();
    for (const it of this.items.values()) {
      if (it.deletedAt) continue;
      for (const t of it.tags) map.set(t, (map.get(t) || 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  },

  stat() {
    const live = [...this.items.values()].filter(i => !i.deletedAt);
    const byKind = {};
    let bytes = 0;
    for (const it of live) {
      byKind[it.kind] = (byKind[it.kind] || 0) + 1;
      for (const f of it.files) bytes += f.size || 0;
    }
    return {
      total: live.length,
      deleted: this.items.size - live.length,
      byKind,
      bytes,
      tags: this.tags().length,
      indexSize: this.index.size,
      version: this.version
    };
  },

  // ---- 写 ----
  async ingest(input = {}) {
    const at = Date.now();
    const source = input.source || { type: 'manual' };
    const files = [];
    for (const file of input.files || []) {
      if (!file) continue;
      files.push(await blob.saveFile(file));
    }
    const kind = input.kind || decideKind(files, input);
    const item = normalizeItem({
      ...input,
      kind,
      files,
      source,
      createdAt: input.createdAt || at,
      meta: { ...(input.meta || {}), size: files.reduce((n, f) => n + (f.size || 0), 0) }
    });
    this.items.set(item.id, item);
    this.index.add(item.id, item.searchText);
    await db.put('items', serialize(item));
    this.log('ok', `收进：${item.title}`, { id: item.id, files: files.length });
    this.emit('items:changed', { type: 'add', id: item.id });
    return item;
  },

  async update(id, patch = {}) {
    const old = this.items.get(id);
    if (!old) throw new Error('条目不存在');
    const next = normalizeItem({ ...old, ...patch, id, updatedAt: Date.now() });
    next.searchText = buildSearchText(next);
    this.items.set(id, next);
    if (next.deletedAt) this.index.remove(id);
    else this.index.add(id, next.searchText);
    await db.put('items', serialize(next));
    this.emit('items:changed', { type: 'update', id });
    return next;
  },

  async remove(id) { return this.update(id, { deletedAt: Date.now() }); },
  async restore(id) { return this.update(id, { deletedAt: 0 }); },

  async purge(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.items.delete(id);
    this.index.remove(id);
    await db.del('items', id);
    for (const f of it.files) {
      const stillUsed = [...this.items.values()].some(x => x.files.some(g => g.sha256 === f.sha256));
      if (!stillUsed) await blob.removeBlob(f.sha256);
    }
    this.log('warn', `彻底删除：${it.title}`, { id });
    this.emit('items:changed', { type: 'purge', id });
  },

  async setTags(id, tags) { return this.update(id, { tags }); },
  async addTag(id, tag) {
    const it = this.items.get(id);
    if (!it) return;
    return this.update(id, { tags: [...new Set([...it.tags, tag])] });
  },

  async setExt(id, key, value) {
    const it = this.items.get(id);
    if (!it) return;
    const ext = { ...it.ext, [key]: value };
    return this.update(id, { ext });
  },

  setMeta(k, v) {
    this.metaCache = this.metaCache || new Map();
    this.metaCache.set(k, v);
    return db.put('meta', { k, v });
  },
  getMeta(k, dflt) {
    return this.metaCache?.get(k) ?? dflt;
  },

  async exportAll(opts) {
    const { exportZip, exportJson } = await import('./backup.js');
    return opts?.format === 'json' ? exportJson(opts) : exportZip(opts);
  },

  async importAll(file, opts) {
    const { importFile } = await import('./backup.js');
    return importFile(file, opts);
  },

  async emptyTrash() {
    const dead = [...this.items.values()].filter(i => i.deletedAt);
    for (const it of dead) await this.purge(it.id);
    return dead.length;
  },

  async wipe() {
    await db.clear('items'); await db.clear('blobs'); await db.clear('assets'); await db.clear('meta');
    this.items.clear(); this.index = new SearchIndex();
    this.emit('items:changed', { type: 'wipe' });
  }
};

function decideKind(files, input) {
  if (input.kind) return input.kind;
  if (!files.length) return input.url ? 'link' : 'text';
  const kinds = new Set(files.map(f => {
    const m = (f.mime || '').toLowerCase();
    if (m.startsWith('image/')) return 'image';
    if (m.startsWith('video/')) return 'video';
    if (m.startsWith('audio/')) return 'audio';
    return 'file';
  }));
  if (kinds.size === 1) return [...kinds][0];
  return 'mixed';
}

function serialize(item) {
  const { searchText, ...rest } = item;
  return rest;
}

export const KIND_NAMES = KIND_LABEL;
export { normalizeItem, uid };
