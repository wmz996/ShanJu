// 备份包往返：造一个包，读回来，逐个字节比对。
import assert from 'node:assert/strict';
import { makeZip, readZip, crc32 } from '../js/lib/zip.js';
import { sha256Hex } from '../js/lib/text.js';
import { normalizeItem, mergeItems, dedupeFiles, inferKind } from '../js/lib/model.js';

const enc = new TextEncoder();
let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('  ok', name); };

await t('crc32 已知值', () => {
  assert.equal(crc32(enc.encode('123456789')), 0xCBF43926);
});

await t('ZIP 往返：文本、二进制、中文名、空文件', async () => {
  const bin = new Uint8Array([0, 1, 2, 250, 255, 128]);
  const zip = makeZip([
    { name: 'manifest.json', data: JSON.stringify({ format: 'shanju-v1' }) },
    { name: '中文 文件名.txt', data: '山居' },
    { name: 'blobs/abc123', data: bin },
    { name: 'empty', data: new Uint8Array(0) }
  ]);
  const back = await readZip(await zip.arrayBuffer());
  assert.equal(back.length, 4);
  const map = new Map(back.map(e => [e.name, e.data]));
  assert.deepEqual(JSON.parse(new TextDecoder().decode(map.get('manifest.json'))), { format: 'shanju-v1' });
  assert.equal(new TextDecoder().decode(map.get('中文 文件名.txt')), '山居');
  assert.deepEqual([...map.get('blobs/abc123')], [...bin]);
  assert.equal(map.get('empty').length, 0);
});

await t('ZIP 往返：1000 条小文件不串位', async () => {
  const entries = Array.from({ length: 1000 }, (_, i) => ({ name: `f/${i}.txt`, data: `内容 ${i}` }));
  const back = await readZip(await makeZip(entries).arrayBuffer());
  assert.equal(back.length, 1000);
  for (const i of [0, 1, 499, 999]) {
    assert.equal(new TextDecoder().decode(back.find(e => e.name === `f/${i}.txt`).data), `内容 ${i}`);
  }
});

await t('哈希：同一内容同一哈希，不同内容不同哈希', async () => {
  const a = await sha256Hex('山居');
  const b = await sha256Hex('山居');
  const c = await sha256Hex('山居 ');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(a.length, 64);
});

await t('导入语义：同 id 合并，时间早的不覆盖晚的', () => {
  const local = normalizeItem({ id: 'x', text: '旧', updatedAt: 100, tags: ['a'] });
  const incoming = normalizeItem({ id: 'x', text: '新', updatedAt: 200, tags: ['b'] });
  const m = mergeItems(local, incoming);
  assert.equal(m.text, '新');
  assert.deepEqual(m.tags.sort(), ['a', 'b']);
  const m2 = mergeItems(normalizeItem({ id: 'x', text: '旧', updatedAt: 100 }), normalizeItem({ id: 'x', text: '更旧', updatedAt: 50 }));
  assert.equal(m2.text, '旧');
});

await t('附件去重：同名同哈希只留一个', () => {
  const f = { name: 'a.png', size: 3, mime: 'image/png', sha256: 'h1' };
  assert.equal(dedupeFiles([f, { ...f }, { ...f, sha256: 'h2' }]).length, 2);
});

await t('类型推断', () => {
  assert.equal(inferKind([]), 'text');
  assert.equal(inferKind([], { url: 'https://a.b' }), 'link');
  assert.equal(inferKind([{ mime: 'image/png', name: 'a.png' }]), 'image');
  assert.equal(inferKind([{ mime: 'image/png', name: 'a.png' }, { mime: 'application/pdf', name: 'b.pdf' }]), 'mixed');
});

console.log(`\n往返测试 ${n} 项通过`);
