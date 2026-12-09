// 米仓 / 拾藏 旧数据的纯转换：不碰数据库，方便直接测。
export function convertLegacyRecord(r, { tagName = new Map(), catPath = new Map(), fileById = new Map() } = {}) {
  const files = (r.assetIds || []).map(id => fileById.get(id)).filter(Boolean);
  const tags = [...new Set((r.tagIds || []).map(id => tagName.get(id)).filter(Boolean))];
  const cat = r.categoryId ? catPath.get(r.categoryId) || '' : '';
  if (cat) tags.push(cat.split('/').filter(Boolean).pop());
  const cover = r.coverAssetId ? fileById.get(r.coverAssetId) : null;
  const video = files.find(f => (f.mime || '').startsWith('video/'));
  return {
    id: `legacy_${r.id || crypto.randomUUID()}`,
    title: r.title || '',
    note: r.note || '',
    text: r.content?.textContent || '',
    url: (r.links && r.links[0]) || (/^https?:\/\//i.test(r.source || '') ? r.source : ''),
    tags,
    files,
    meta: { duration: Number(video?.duration) || 0 },
    source: { type: 'import', ref: 'legacy' },
    createdAt: Date.parse(r.createdAt) || Date.now(),
    updatedAt: Date.parse(r.updatedAt) || Date.now(),
    deletedAt: r.deletedAt ? (Date.parse(r.deletedAt) || Date.now()) : 0,
    ext: {
      legacy: {
        origId: r.id || '', categoryId: r.categoryId || '', category: cat,
        series: r.content?.series || '', author: r.author || '', sourceText: r.source || '',
        fields: Array.isArray(r.fields) ? r.fields : [],
        chapters: r.content?.chapters || [],
        imageCount: r.content?.imageCount || 0, videoCount: r.content?.videoCount || 0,
        status: r.content?.status || '', rating: r.content?.rating || 0
      },
      ...(cover ? { cover: { sha256: cover.sha256, time: Number(r.content?.coverTime) || 0 } } : {})
    }
  };
}

export function buildCatPath(cats) {
  const byId = new Map(cats.map(c => [c.id, c]));
  const out = new Map();
  const walk = (id, guard = 0) => {
    if (out.has(id)) return out.get(id);
    const c = byId.get(id);
    if (!c || guard > 12) return '';
    const parent = c.parentId ? walk(c.parentId, guard + 1) : '';
    const p = [parent, c.name || c.title || ''].filter(Boolean).join('/');
    out.set(id, p);
    return p;
  };
  for (const c of cats) walk(c.id);
  return out;
}

export function guessMime(name = '') {
  const ext = (name.split('.').pop() || '').toLowerCase();
  const map = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    heic: 'image/heic', avif: 'image/avif', bmp: 'image/bmp',
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', m4v: 'video/mp4',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', zip: 'application/zip'
  };
  return map[ext] || 'application/octet-stream';
}

