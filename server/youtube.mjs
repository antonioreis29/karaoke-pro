// Pesquisa na YouTube Data API v3 feita pelo serviço local, para a aba Online e para os celulares
// (a chave nunca vai para os celulares). Só vídeos incorporáveis; curadoria em curation.mjs.
import { curate, norm } from './curation.mjs';

export { splitVideoTitle } from './curation.mjs';

const LANG = {
  // só "karaokê": somar "com letra" à busca puxava vídeos com a voz original e a letra na tela
  pt: { words: 'karaokê', code: 'pt' },
  en: { words: 'karaoke', code: 'en' },
  es: { words: 'karaoke', code: 'es' },
  any: { words: 'karaoke', code: '' },
};

const ENTITIES = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' };
const decode = (s) => String(s || '').replace(/&(amp|quot|#39|lt|gt);/g, (m) => ENTITIES[m]);

function isoDuration(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m) return null;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

export class QuotaError extends Error {}

// KP_YT_API_BASE só é usado nos testes automatizados (API falsa local, sem gastar a cota real)
const API_BASE = process.env.KP_YT_API_BASE || 'https://www.googleapis.com/youtube/v3';

/** Memória de buscas: 14 dias. Uma busca repetida nesse prazo não gasta cota. */
export const CACHE_TTL = 14 * 24 * 3600_000;

/** Chave da busca: sem acentos, maiúsculas nem espaços extras ("Evidências" e "evidencias " são a mesma). */
export const searchKey = (query, lang, ccOnly = false) => `${lang}|${ccOnly ? 'cc' : ''}|${norm(query).replace(/\s+/g, ' ').trim()}`;

/**
 * @param {{
 *   referer: string,
 *   channelHints?: () => { good: string[], bad: string[] },
 *   store?: { get(key: string): { at: number, results: object[] } | null, set(key: string, results: object[]): void },
 * }} opts
 *   referer: enviado à API (lido a cada chamada): o endereço do app, para chaves restritas por site.
 *   channelHints: canais cujos vídeos já tocaram bem (ou foram bloqueados) no app, para a curadoria.
 *   store: onde a memória de buscas fica guardada (o banco do app; sem ele, só na memória até fechar).
 */
export function createYouTubeSearch(opts) {
  const memory = new Map();
  const store = opts.store ?? { get: (k) => memory.get(k) ?? null, set: (k, results) => memory.set(k, { at: Date.now(), results }) };
  let searchesToday = 0;
  let day = new Date().toDateString();

  async function call(path, params) {
    const res = await fetch(`${API_BASE}/${path}?${new URLSearchParams(params)}`, { headers: { Referer: opts.referer }, signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason;
      if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') throw new QuotaError('Cota diária gratuita da API do YouTube esgotada. Tente novamente amanhã.');
      if (res.status === 400 || res.status === 403) throw new Error(`Chave de API recusada pelo YouTube: ${data?.error?.message || reason || res.status}`);
      throw new Error(data?.error?.message || `Erro ${res.status} na API do YouTube`);
    }
    return data;
  }

  /** Lista guardada (o que veio do YouTube) com a curadoria de agora: os canais que tocaram bem mudam com o uso. */
  const fromMemory = (key) => {
    const hit = store.get(key);
    return hit && Date.now() - hit.at < CACHE_TTL ? curate(hit.results, opts.channelHints?.() ?? {}) : null;
  };

  return {
    get searchesToday() {
      if (new Date().toDateString() !== day) {
        day = new Date().toDateString();
        searchesToday = 0;
      }
      return searchesToday;
    },

    /** Resultado guardado (sem gastar cota), ou null. */
    cached(query, lang, ccOnly = false) {
      return fromMemory(searchKey(query, lang, ccOnly));
    },

    // 25 resultados custam o mesmo que 20; sobra margem para a curadoria descartar os que não servem
    async search({ apiKey, query, lang = 'pt', max = 25, ccOnly = false }) {
      const key = searchKey(query, lang, ccOnly);
      const hit = fromMemory(key);
      if (hit) return hit;
      const l = LANG[lang] ?? LANG.any;
      const params = {
        key: apiKey, part: 'snippet', type: 'video', maxResults: String(max), videoEmbeddable: 'true', videoSyndicated: 'true',
        q: `${query.trim()} ${l.words}`,
      };
      if (l.code) params.relevanceLanguage = l.code;
      if (ccOnly) params.videoLicense = 'creativeCommon';
      const found = await call('search', params);
      this.searchesToday; // vira o dia, se for o caso
      searchesToday++;
      const ids = (found.items || []).map((i) => i.id?.videoId).filter(Boolean);
      let list = [];
      if (ids.length) {
        // statistics (visualizações) vem na mesma consulta, sem custo extra de cota
        const details = await call('videos', { key: apiKey, part: 'contentDetails,status,statistics', id: ids.join(',') });
        const info = new Map((details.items || []).map((v) => [v.id, v]));
        list = (found.items || [])
          .filter((i) => i.id?.videoId && info.get(i.id.videoId)?.status?.embeddable !== false)
          .map((i) => {
            const v = info.get(i.id.videoId);
            return {
              ytId: i.id.videoId,
              title: decode(i.snippet.title),
              channel: decode(i.snippet.channelTitle),
              thumb: i.snippet.thumbnails?.medium?.url || `https://i.ytimg.com/vi/${i.id.videoId}/mqdefault.jpg`,
              duration: v ? isoDuration(v.contentDetails?.duration) : null,
              license: v?.status?.license || 'youtube',
              views: Number(v?.statistics?.viewCount) || 0,
            };
          });
      }
      store.set(key, list);
      return curate(list, opts.channelHints?.() ?? {});
    },
  };
}
