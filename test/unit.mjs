// 纯函数测试：不碰浏览器，直接跑 node test/unit.mjs
import assert from 'node:assert/strict';
import { tokenize, uid, fmtBytes, fmtDate, stripHtml, truncate } from '../js/lib/text.js';
import { SearchIndex } from '../js/lib/search.js';
import { normalizeItem, mergeItems, buildSearchText, partsOf, kindMatches, describeParts } from '../js/lib/model.js';
import { convertLegacyRecord, buildCatPath, guessMime } from '../js/lib/legacy.js';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok', name); };

t('中文切成 1/2/3 元', () => {
  const tok = tokenize('山居笔记');
  assert.ok(tok.includes('山'));
  assert.ok(tok.includes('山居'));
  assert.ok(tok.includes('山居笔'));
});

t('英文按词切，忽略大小写', () => {
  const tok = tokenize('Hello World, PDF');
  assert.ok(tok.includes('hello'));
  assert.ok(tok.includes('world'));
  assert.ok(tok.includes('pdf'));
});

t('uid 不重复', () => {
  const s = new Set(Array.from({ length: 500 }, () => uid()));
  assert.equal(s.size, 500);
});

t('字节格式化', () => {
  assert.equal(fmtBytes(0), '0 B');
  assert.equal(fmtBytes(1024), '1.0 KB');
  assert.ok(fmtBytes(1536 * 1024).startsWith('1.5 MB'));
});

t('去标签', () => {
  assert.equal(stripHtml('<p>a <b>山</b></p>'), 'a 山');
});

t('截断不切半个字', () => {
  assert.equal(truncate('一二三四五', 3), '一二三…');
  assert.equal(truncate('abc', 5), 'abc');
});

t('索引：两字中文能命中', () => {
  const ix = new SearchIndex();
  ix.add('a', '明天的会议记录 预算表');
  ix.add('b', '菜谱 番茄炒蛋');
  assert.deepEqual(ix.search('会议'), ['a']);
  assert.deepEqual(ix.search('番茄'), ['b']);
  assert.equal(ix.search('预算表').length, 1);
});

t('索引：多词是并且关系', () => {
  const ix = new SearchIndex();
  ix.add('a', '番茄 炒蛋 菜谱');
  ix.add('b', '番茄 汤');
  assert.deepEqual(ix.search('番茄 菜谱'), ['a']);
});

t('索引：英文大小写与跨词', () => {
  const ix = new SearchIndex();
  ix.add('a', 'Invoice 2026 March');
  assert.equal(ix.search('invoice').length, 1);
  assert.equal(ix.search('INVOICE 2026').length, 1);
});

t('索引：删掉就搜不到', () => {
  const ix = new SearchIndex();
  ix.add('a', '唯一的词');
  ix.remove('a');
  assert.equal(ix.search('唯一').length, 0);
});

t('索引：空查询返回 null，由调用方决定语义', () => {
  const ix = new SearchIndex();
  ix.add('a', 'x'); ix.add('b', 'y');
  assert.equal(ix.search(''), null);
});

t('规范化：缺字段不炸', () => {
  const it = normalizeItem({});
  assert.ok(it.id);
  assert.ok(it.title.length > 0);
  assert.deepEqual(it.files, []);
  assert.deepEqual(it.tags, []);
  assert.ok(it.createdAt > 0);
});

t('规范化：标题从正文推', () => {
  const it = normalizeItem({ text: '第一行\n第二行' });
  assert.equal(it.title, '第一行');
});

t('规范化：链接推标题', () => {
  const it = normalizeItem({ url: 'https://example.com/a/b' });
  assert.equal(it.kind, 'link');
  assert.ok(it.title.length > 0);
});

t('搜索文本包含标签与文件名', () => {
  const it = normalizeItem({ text: '正文', tags: ['发票'], files: [{ name: '三月.pdf', size: 1, mime: 'application/pdf', sha256: 'x' }] });
  const s = buildSearchText(it);
  assert.ok(s.includes('发票'));
  assert.ok(s.includes('三月'));
});

t('合并：较新的胜出，标签取并集', () => {
  const a = normalizeItem({ id: 'k', text: 'old', updatedAt: 1, tags: ['x'] });
  const b = normalizeItem({ id: 'k', text: 'new', updatedAt: 2, tags: ['y'] });
  const m = mergeItems(a, b);
  assert.equal(m.text, 'new');
  assert.deepEqual(m.tags.sort(), ['x', 'y']);
});

t('合并：附件去重按哈希', () => {
  const f = { name: 'a.png', size: 1, mime: 'image/png', sha256: 'h' };
  const a = normalizeItem({ id: 'k', files: [f] });
  const b = normalizeItem({ id: 'k', files: [{ ...f }, { ...f, sha256: 'h2' }] });
  assert.equal(mergeItems(a, b).files.length, 2);
});


t('构成：图片和视频同时存在时，两个分类都算包含', () => {
  const it = normalizeItem({ files: [
    { name: 'a.jpg', mime: 'image/jpeg', size: 1, sha256: 'h1' },
    { name: 'b.mp4', mime: 'video/mp4', size: 2, sha256: 'h2' }
  ] });
  const p = partsOf(it);
  assert.equal(p.image, 1);
  assert.equal(p.video, 1);
  assert.equal(kindMatches(it, 'image'), true);
  assert.equal(kindMatches(it, 'video'), true);
  assert.equal(kindMatches(it, 'audio'), false);
  assert.equal(kindMatches(it, 'mixed'), true);
  assert.equal(describeParts(it), '1 张图 · 1 个视频');
});

t('构成：纯文字笔记不算有链接', () => {
  const it = normalizeItem({ note: '一句话' });
  assert.equal(kindMatches(it, 'text'), true);
  assert.equal(kindMatches(it, 'link'), false);
  assert.equal(kindMatches(it, 'mixed'), false);
});

t('构成：只有链接、没有任何附件', () => {
  const it = normalizeItem({ url: 'https://example.com' });
  assert.equal(kindMatches(it, 'link'), true);
  assert.equal(kindMatches(it, 'text'), false);
});

t('旧数据：附件 id 映射成哈希，标签 id 映射成名字，封面保留', () => {
  const tagName = new Map([['t1', '报销'], ['t2', '房子']]);
  const catPath = buildCatPath([
    { id: 'c1', name: '素材', parentId: null },
    { id: 'c2', name: '参考', parentId: 'c1' }
  ]);
  const fileById = new Map([
    ['a1', { sha256: 'h1', name: 'p.jpg', mime: 'image/jpeg', size: 10 }],
    ['a2', { sha256: 'h2', name: 'v.mp4', mime: 'video/mp4', size: 20, duration: 12 }]
  ]);
  const it = convertLegacyRecord({
    id: 'r1', type: 'web', title: '', note: '备注一句',
    links: ['https://x.test'], tagIds: ['t1', 't2'], assetIds: ['a1', 'a2'],
    categoryId: 'c2', coverAssetId: 'a2', content: { textContent: '正文', duration: 12 },
    createdAt: '2026-01-02T03:04:05.000Z', updatedAt: '2026-01-03T03:04:05.000Z'
  }, { tagName, catPath, fileById });
  const norm = normalizeItem(it);
  assert.equal(it.id, 'legacy_r1');
  assert.equal(it.url, 'https://x.test');
  assert.equal(it.files.length, 2);
  assert.deepEqual(it.tags.sort(), ['参考', '房子', '报销'].sort());
  assert.equal(it.ext.cover.sha256, 'h2');
  assert.equal(norm.kind, 'mixed');
  assert.equal(norm.meta.duration, 12);
  assert.equal(norm.title, '正文');
});

t('旧数据：分类路径逐级拼出来', () => {
  const p = buildCatPath([
    { id: 'a', name: '一级', parentId: null },
    { id: 'b', name: '二级', parentId: 'a' }
  ]);
  assert.equal(p.get('b'), '一级/二级');
});

t('旧数据：扩展名推断类型', () => {
  assert.equal(guessMime('a.MP4'), 'video/mp4');
  assert.equal(guessMime('b.unknown'), 'application/octet-stream');
});

t('索引：英文打一半也能命中', () => {
  const ix = new SearchIndex();
  ix.add('a', 'Invoice 2026 March');
  assert.deepEqual(ix.search('invo'), ['a']);
  assert.deepEqual(ix.search('INV'), ['a']);
});

t('索引：前缀不会带出别的词', () => {
  const ix = new SearchIndex();
  ix.add('a', 'invoice');
  ix.add('b', 'invitation');
  assert.deepEqual(ix.search('invo'), ['a']);
  assert.deepEqual(ix.search('invi'), ['b']);
});

console.log(`\n单元测试 ${n} 项通过`);
