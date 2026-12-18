import test from 'node:test';
import assert from 'node:assert/strict';
import { curate, durationOk, karaokeScore } from '../server/curation.mjs';

// títulos no formato típico dos resultados do YouTube (exemplos fictícios)
const v = (ytId, title, channel = 'Canal Qualquer', duration = 240, views = 0) => ({ ytId, title, channel, duration, views });

test('karaokê de verdade fica acima da gravação original "com letra" e da versão ao vivo', () => {
  const list = curate([
    v('letra', 'Chitãozinho & Xororó - Evidências (Letra)', 'Letras Brasil', 270, 5_000_000),
    v('aovivo', 'Evidências - Chitãozinho & Xororó Ao Vivo', 'Shows', 300, 2_000_000),
    v('kara', 'Evidências - Chitãozinho & Xororó (Karaokê Version)', 'Karaokê Brasil', 268, 40_000),
    v('play', 'Evidências | Playback com letra', 'Playbacks', 268, 8_000),
  ]);
  assert.deepEqual(list.slice(0, 2).map((x) => x.ytId).sort(), ['kara', 'play']);
  assert.equal(list.at(-1).ytId, 'aovivo');
  assert.ok(karaokeScore({ title: 'Evidências (Letra)' }) < 0, '"com letra" sozinho perde pontos');
  assert.ok(karaokeScore({ title: 'Evidências Karaokê com letra' }) > 6, 'karaokê com letra é bom');
});

test('Shorts, aulas e coletâneas longas saem pela duração', () => {
  assert.equal(durationOk(45), false);
  assert.equal(durationOk(25 * 60), false);
  assert.equal(durationOk(210), true);
  assert.equal(durationOk(null), true, 'sem duração conhecida, não exclui');
  const list = curate([v('short', 'Evidências karaokê', 'K', 40), v('medley', 'Karaokê sertanejo 2 horas', 'K', 7200), v('ok', 'Evidências karaokê', 'K', 260)]);
  assert.deepEqual(list.map((x) => x.ytId), ['ok']);
});

test('uma versão por música primeiro; as outras versões vêm depois como alternativas', () => {
  const list = curate([
    v('a1', 'Queen - Bohemian Rhapsody (Karaoke Version)', 'Sing King', 360, 9_000_000),
    v('a2', 'Queen - Bohemian Rhapsody | Karaoke', 'Outro Karaoke', 360, 100_000),
    v('b1', 'Queen - Somebody To Love (Karaoke Version)', 'Sing King', 300, 2_000_000),
  ]);
  assert.deepEqual(list.map((x) => x.ytId), ['a1', 'b1', 'a2']);
});

test('canais de karaokê e canais que já tocaram bem no app sobem; canais bloqueados descem', () => {
  const base = [v('x', 'Música Tal karaoke', 'Canal X'), v('y', 'Música Tal 2 karaoke', 'Canal Y')];
  assert.deepEqual(curate(base, { good: ['Canal Y'] }).map((x) => x.ytId), ['y', 'x']);
  assert.deepEqual(curate(base, { bad: ['Canal X'] })[0].ytId, 'y');
  assert.ok(karaokeScore({ title: 'Música', channel: 'Karaokê Brasil' }) > karaokeScore({ title: 'Música', channel: 'Fulano' }));
});

test('visualizações só desempatam', () => {
  const list = curate([v('pouco', 'Canção A karaoke', 'K', 200, 1_000), v('muito', 'Canção B karaoke', 'K', 200, 3_000_000)]);
  assert.equal(list[0].ytId, 'muito');
  // muitas visualizações não salvam um vídeo que não serve para cantar
  assert.ok(karaokeScore({ title: 'Canção (Official Music Video)', views: 500_000_000 }) < karaokeScore({ title: 'Canção karaoke', views: 100 }));
});

test('busca do serviço local: pede visualizações na mesma consulta e devolve a lista curada', async () => {
  const http = await import('node:http');
  const calls = [];
  const items = [
    ['v1', 'Evidências (Letra)', 'Letras', 'PT4M30S', '5000000'],
    ['v2', 'Evidências karaokê #shorts', 'K', 'PT40S', '900'],
    ['v3', 'Evidências - Karaokê Version', 'Karaokê Brasil', 'PT4M28S', '40000'],
  ];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    calls.push({ path: url.pathname, part: url.searchParams.get('part'), q: url.searchParams.get('q') });
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname.endsWith('/search')) {
      return res.end(JSON.stringify({ items: items.map(([id, title, channel]) => ({ id: { videoId: id }, snippet: { title, channelTitle: channel, thumbnails: {} } })) }));
    }
    res.end(JSON.stringify({ items: items.map(([id, , , dur, views]) => ({ id, contentDetails: { duration: dur }, status: { embeddable: true }, statistics: { viewCount: views } })) }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.KP_YT_API_BASE = `http://127.0.0.1:${server.address().port}`;
  try {
    const { createYouTubeSearch } = await import(`../server/youtube.mjs?fake=${Date.now()}`);
    const yt = createYouTubeSearch({ referer: 'http://localhost/', channelHints: () => ({ good: [], bad: [] }) });
    const list = await yt.search({ apiKey: 'teste', query: 'Evidências', lang: 'pt' });
    assert.deepEqual(list.map((x) => x.ytId), ['v3', 'v1'], 'karaokê primeiro, Short fora, "com letra" por último');
    assert.equal(list[0].views, 40000);
    assert.equal(calls.find((c) => c.path.endsWith('/videos')).part, 'contentDetails,status,statistics');
    assert.equal(calls.find((c) => c.path.endsWith('/search')).q, 'Evidências karaokê', 'a busca não acrescenta "com letra"');
  } finally {
    delete process.env.KP_YT_API_BASE;
    server.close();
  }
});
