// Pesquisa de karaokês no YouTube para a aba Online. A busca é feita pelo serviço local, que guarda as buscas
// por 14 dias (repetidas não gastam cota) e aplica a mesma curadoria da busca dos celulares (server/curation.mjs).
import { api, type YtSearchResponse } from '../api';

export { splitVideoTitle } from '../../server/curation.mjs';

export interface YtResult {
  ytId: string;
  title: string;
  channel: string;
  thumb: string;
  duration: number | null;
  license: string;
}

export function searchKaraoke(query: string, ccOnly: boolean): Promise<YtSearchResponse> {
  return api.ytSearch(query.trim(), ccOnly);
}

/** Músicas do catálogo que combinam com a busca: aparecem antes de ir ao YouTube e não gastam cota. */
export function catalogMatches<T extends { title: string; artist: string; genre: string; missing: number; blocked: number }>(songs: T[], query: string, max = 6): T[] {
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const tokens = norm(query).split(/[^a-z0-9]+/).filter((t) => t.length > 1);
  if (!tokens.length) return [];
  return songs
    .filter((s) => !s.missing && !s.blocked)
    .filter((s) => {
      const k = norm(`${s.artist} ${s.title} ${s.genre}`);
      return tokens.every((t) => k.includes(t));
    })
    .slice(0, max);
}

export function parseVideoId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/.exec(s);
  return m ? m[1] : null;
}
