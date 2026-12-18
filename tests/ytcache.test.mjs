import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.mjs';

// API do YouTube falsa: conta quantas buscas (as que gastam cota) chegaram
async function fakeYouTube() {
  const counts = { search: 0, videos: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname.endsWith('/search')) {
      counts.search++;
      return res.end(JSON.stringify({ items: [{ id: { videoId: 'abc' }, snippet: { title: 'Evidências Karaokê', channelTitle: 'K', thumbnails: {} } }] }));
    }
    counts.videos++;
    res.end(JSON.stringify({ items: [{ id: 'abc', contentDetails: { duration: 'PT4M' }, status: { embeddable: true }, statistics: { viewCount: '10' } }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.KP_YT_API_BASE = `http://127.0.0.1:${server.address().port}`;
  const mod = await import(`../server/youtube.mjs?fake=${Date.now()}-${Math.random()}`);
  return { counts, mod, close: () => { delete process.env.KP_YT_API_BASE; server.close(); } };
}

test('busca repetida (mesmo com acentos e maiúsculas diferentes) não gasta cota de novo', async () => {
  const yt = await fakeYouTube();
  try {
    const s = yt.mod.createYouTubeSearch({ referer: 'http://localhost/' });
    await s.search({ apiKey: 'k', query: 'Evidências', lang: 'pt' });
    await s.search({ apiKey: 'k', query: '  evidencias ', lang: 'pt' });
    await s.search({ apiKey: 'k', query: 'EVIDÊNCIAS', lang: 'pt' });
    assert.equal(yt.counts.search, 1);
    assert.equal(s.searchesToday, 1, 'só a primeira conta como busca nova');
    assert.ok(s.cached('Evidencias', 'pt'));
    assert.equal(s.cached('Evidencias', 'pt', true), null, '"Só Creative Commons" é outra busca');
  } finally {
    yt.close();
  }
});

test('a memória fica no banco: depois de fechar e abrir o app, a busca continua sem gastar cota', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-ytcache-'));
  const yt = await fakeYouTube();
  try {
    let db = openDb(dir);
    const store = (d) => ({ get: (k) => d.ytCacheGet(k), set: (k, r) => d.ytCacheSet(k, r) });
    await yt.mod.createYouTubeSearch({ referer: 'x', store: store(db) }).search({ apiKey: 'k', query: 'Evidências', lang: 'pt' });
    db.close();
    db = openDb(dir); // "abriu o app de novo"
    const again = await yt.mod.createYouTubeSearch({ referer: 'x', store: store(db) }).search({ apiKey: 'k', query: 'evidencias', lang: 'pt' });
    assert.equal(yt.counts.search, 1);
    assert.equal(again[0].ytId, 'abc');
    assert.equal(db.ytCacheCount(), 1);
    db.close();
  } finally {
    yt.close();
  }
});

test('buscas guardadas vencem em 14 dias', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-ytcache-'));
  const yt = await fakeYouTube();
  try {
    const db = openDb(dir);
    const key = yt.mod.searchKey('Evidências', 'pt');
    db.raw.prepare('INSERT INTO yt_cache (key, at, results) VALUES (?,?,?)').run(key, Date.now() - 15 * 24 * 3600_000, '[]');
    const s = yt.mod.createYouTubeSearch({ referer: 'x', store: { get: (k) => db.ytCacheGet(k), set: (k, r) => db.ytCacheSet(k, r) } });
    assert.equal(s.cached('Evidências', 'pt'), null, 'vencida: não serve mais');
    await s.search({ apiKey: 'k', query: 'Evidências', lang: 'pt' });
    assert.equal(yt.counts.search, 1, 'vencida: busca de novo');
    db.raw.prepare('INSERT INTO yt_cache (key, at, results) VALUES (?,?,?)').run('pt||velha', Date.now() - 20 * 24 * 3600_000, '[]');
    db.ytCachePrune(yt.mod.CACHE_TTL);
    assert.equal(db.ytCacheCount(), 1, 'limpeza apaga as vencidas e mantém a atual');
    db.close();
  } finally {
    yt.close();
  }
});
