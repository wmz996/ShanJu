// 三元组倒排索引。中文靠 1/2/3-gram，拉丁词整词。
// 索引只存 id 集合，命中后再用原文本校验，避免 gram 误配。
import { tokenize, normalize } from './text.js';

export class SearchIndex {
  constructor() { this.postings = new Map(); this.docs = new Map(); }

  add(id, text) {
    this.remove(id);
    const norm = normalize(text);
    const grams = tokenize(norm);
    this.docs.set(id, { text: norm, grams: new Set(grams) });
    for (const g of grams) {
      let set = this.postings.get(g);
      if (!set) this.postings.set(g, (set = new Set()));
      set.add(id);
    }
  }

  remove(id) {
    const doc = this.docs.get(id);
    if (!doc) return;
    for (const g of doc.grams) {
      const set = this.postings.get(g);
      if (!set) continue;
      set.delete(id);
      if (!set.size) this.postings.delete(g);
    }
    this.docs.delete(id);
  }

  queryKeys(term) {
    const t = normalize(term);
    if (!t) return [];
    const isCJK = /[\u3400-\u9fff]/.test(t);
    if (!isCJK) return [t];
    if (t.length === 1) return [t];
    if (t.length === 2) return [t];
    const keys = [];
    for (let i = 0; i + 3 <= t.length; i++) keys.push(t.slice(i, i + 3));
    return keys.length ? keys : [t];
  }

  search(q, limit = 200) {
    const terms = String(q || '').trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return null;
    let candidates = null;
    const needs = [];
    for (const term of terms) {
      const keys = this.queryKeys(term);
      needs.push({ term: normalize(term), keys });
      if (!keys.length) continue;
      let hit = null;
      for (const k of keys) {
        let set = this.postings.get(k);
        // 英文/数字整词索引，打一半（inv → invoice）会一个都命中不了。
        // 这里补一次前缀合并；最后还有原文 includes 校验，不会带出不相干的。
        if (!set && keys.length === 1 && /^[a-z0-9]/.test(k) && k.length >= 2) {
          set = new Set();
          for (const [key, ids] of this.postings) {
            if (!key.startsWith(k)) continue;
            for (const id of ids) set.add(id);
          }
          if (!set.size) set = undefined;
        }
        if (!set) { hit = new Set(); break; }
        if (!hit) hit = new Set(set);
        else for (const id of [...hit]) if (!set.has(id)) hit.delete(id);
      }
      if (!hit) continue;
      candidates = candidates ? new Set([...candidates].filter(id => hit.has(id))) : hit;
      if (!candidates.size) break;
    }
    const pool = candidates ?? new Set(this.docs.keys());
    const out = [];
    for (const id of pool) {
      const doc = this.docs.get(id);
      if (!doc) continue;
      if (!needs.every(n => doc.text.includes(n.term))) continue;
      out.push(id);
      if (out.length >= limit) break;
    }
    return out;
  }

  get size() { return this.docs.size; }
}
