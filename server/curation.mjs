// Curadoria dos resultados do YouTube: as mesmas regras na busca do operador (navegador) e na dos celulares
// (serviço local). O YouTube devolve vídeos parecidos; aqui eles são filtrados e reordenados para que as
// versões de karaokê de verdade (sem a voz original) apareçam primeiro, uma por música.

/** Minúsculas e sem acentos: "Karaokê" e "KARAOKE" viram "karaoke". */
export const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const KARAOKE = /karaoke|videoke/;
const BACKING = /instrumental|playback|backing track|sem voz|no vocals?|without vocals?|minus one|pista/;
const LYRICS = /com letra|with lyrics|con letra|lyric video|\blyrics?\b|\bletra\b/;
// formatos que quase nunca servem para cantar: versão ao vivo, aula, reação, versões aceleradas…
const NOT_FOR_SINGING = /\bcover\b|ao vivo|\blive\b|react|reacao|tutorial|\baula\b|como cantar|making of|nightcore|slowed|sped up|\b8d\b|reverb|#shorts|\bshorts\b|ensaio|bastidores|entrevista|official (music )?video|clipe oficial|videoclipe|video oficial/;
const KARAOKE_CHANNEL = /karaok|videok|playback|instrumental|backing|sing king|karafun/;

/** Duração aceitável para uma música: sem Shorts (menos de 1:30) nem aulas, shows e coletâneas (mais de 9 min). */
export const durationOk = (d) => d == null || (d >= 90 && d <= 540);

/**
 * Pontuação de um vídeo para karaokê.
 * @param {{ title: string, channel?: string, views?: number }} v
 * @param {{ good?: Set<string>, bad?: Set<string> }} [channels] canais (normalizados) que já tocaram bem ou foram bloqueados no app
 */
export function karaokeScore(v, channels = {}) {
  const t = norm(v.title);
  const c = norm(v.channel);
  const karaoke = KARAOKE.test(t);
  const backing = BACKING.test(t);
  let s = 0;
  if (karaoke) s += 6;
  if (backing) s += 4;
  // "com letra" sozinho costuma ser a gravação original, com a voz do cantor, e só a letra na tela
  if (LYRICS.test(t)) s += karaoke || backing ? 1 : -3;
  if (NOT_FOR_SINGING.test(t)) s -= karaoke || backing ? 2 : 5;
  if (KARAOKE_CHANNEL.test(c)) s += 3;
  if (channels.good?.has(c)) s += 2;
  if (channels.bad?.has(c)) s -= 2;
  // popularidade só desempata: 10 mil visualizações valem +1,6; 1 milhão, +2,4
  if (v.views > 0) s += Math.min(3, Math.log10(v.views + 1) * 0.4);
  return s;
}

/** "Queen - Bohemian Rhapsody (Karaoke Version)" -> artista e música sugeridos. */
export function splitVideoTitle(title) {
  const clean = String(title)
    .replace(/[([][^)\]]*(karaok[eê]|instrumental|playback|lyrics|letra|vers[aã]o|version|hd|4k)[^)\]]*[)\]]/gi, ' ')
    // limites de palavra que entendem acentos (o \b do JavaScript só conhece a-z: "Karaokê" escapava)
    .replace(/(?<![\p{L}\d])(karaok[eê]( version)?|com letra|with lyrics|instrumental|playback)(?![\p{L}\d])/giu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–|]+|[\s\-–|]+$/g, '');
  const parts = clean.split(/\s+[-–|]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return { artist: parts[0], title: parts.slice(1).join(' - ') };
  return { artist: '', title: clean || String(title) };
}

/** Chave da música (artista + título, sem acentos nem pontuação) para juntar versões iguais. */
function songKey(title) {
  const { artist, title: name } = splitVideoTitle(title);
  return norm(`${artist} ${name}`).replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Filtra e reordena os resultados (na ordem de relevância do YouTube).
 * A melhor versão de cada música vem primeiro; as outras versões vêm depois, como alternativas.
 * @template {{ ytId: string, title: string, channel?: string, duration?: number | null, views?: number }} T
 * @param {T[]} items
 * @param {{ good?: Iterable<string>, bad?: Iterable<string> }} [hints] nomes de canais, como o YouTube os escreve
 * @returns {(T & { score: number })[]}
 */
export function curate(items, hints = {}) {
  const channels = { good: new Set([...(hints.good || [])].map(norm)), bad: new Set([...(hints.bad || [])].map(norm)) };
  const ranked = items
    .map((v, idx) => ({ ...v, score: karaokeScore(v, channels) - idx * 0.05 }))
    .filter((v) => durationOk(v.duration))
    .sort((a, b) => b.score - a.score);
  const seen = new Set();
  const first = [];
  const rest = [];
  for (const v of ranked) {
    const key = songKey(v.title) || v.ytId;
    (seen.has(key) ? rest : first).push(v);
    seen.add(key);
  }
  return [...first, ...rest];
}
