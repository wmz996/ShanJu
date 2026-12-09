// 内容寻址的二进制存储：键是 sha256，同一文件只存一份。
import { put, get, del } from './db.js';
import { sha256Hex } from '../lib/text.js';

const urls = new Map();

export async function saveFile(file) {
  const buf = await file.arrayBuffer();
  const sha = await sha256Hex(buf);
  const existing = await get('blobs', sha);
  if (!existing) {
    await put('blobs', { sha256: sha, blob: new Blob([buf], { type: file.type || 'application/octet-stream' }), size: buf.byteLength, at: Date.now() });
  }
  return {
    id: sha,
    sha256: sha,
    name: file.name || `未命名-${sha.slice(0, 6)}`,
    mime: file.type || 'application/octet-stream',
    size: buf.byteLength
  };
}

export async function saveBlob(blob, name = '') {
  const buf = await blob.arrayBuffer();
  const sha = await sha256Hex(buf);
  if (!(await get('blobs', sha))) {
    await put('blobs', { sha256: sha, blob: new Blob([buf], { type: blob.type || 'application/octet-stream' }), size: buf.byteLength, at: Date.now() });
  }
  return { id: sha, sha256: sha, name: name || `未命名-${sha.slice(0, 6)}`, mime: blob.type || 'application/octet-stream', size: buf.byteLength };
}

export async function getBlob(sha) {
  const rec = await get('blobs', sha);
  return rec?.blob || null;
}

export async function blobUrl(sha) {
  if (urls.has(sha)) return urls.get(sha);
  const blob = await getBlob(sha);
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  urls.set(sha, url);
  return url;
}

export async function removeBlob(sha) {
  const u = urls.get(sha);
  if (u) { URL.revokeObjectURL(u); urls.delete(sha); }
  await del('blobs', sha);
}

export async function blobCount() {
  const { all } = await import('./db.js');
  return (await all('blobs')).length;
}
