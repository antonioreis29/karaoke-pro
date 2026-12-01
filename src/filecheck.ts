// Confere, antes da vez de cada cantor, se os arquivos das próximas músicas ainda estão no disco.
// Pendrive ou HD externo desconectado no meio da noite aparece na fila como "ausente" com antecedência,
// e não só quando o cantor já está no palco.
import { useEffect } from 'react';
import { api } from './api';
import { getState, orderedWaiting, subscribe, toast, upsertSong } from './store';

const AHEAD = 6; // quem está cantando e os próximos 5
const EVERY_MS = 60_000;

/** Ids das músicas locais de quem está cantando e dos próximos da fila. */
function upcomingLocalSongs(): number[] {
  const s = getState();
  const singing = s.requests.filter((r) => r.status === 'singing');
  const next = orderedWaiting(s.requests, s.settings.fairRotation).map((x) => x.req);
  const ids = [...singing, ...next].map((r) => r.song_id).filter((id) => s.songMap.get(id)?.source === 'local');
  return [...new Set(ids)].slice(0, AHEAD);
}

const warned = new Set<number>(); // músicas já avisadas como ausentes (avisa uma vez só)
let running = false;

export async function checkUpcomingFiles() {
  const ids = upcomingLocalSongs();
  if (!ids.length || running) return;
  running = true;
  try {
    const before = new Map(ids.map((id) => [id, getState().songMap.get(id)?.missing ?? 0]));
    const songs = await api.checkSongs(ids);
    for (const song of songs) {
      upsertSong(song);
      const was = before.get(song.id);
      if (song.missing && !warned.has(song.id)) {
        warned.add(song.id);
        const req = getState().requests.find((r) => r.song_id === song.id && (r.status === 'waiting' || r.status === 'singing'));
        toast(`Arquivo não encontrado: "${song.title}"${req ? ` (pedido de ${req.singer})` : ''}. O pendrive ou HD externo pode ter sido desconectado.`, 'error');
      } else if (!song.missing && was) {
        warned.delete(song.id);
        toast(`"${song.title}" foi encontrada de novo.`, 'ok');
      }
    }
  } catch {
    // serviço local ocupado: tenta de novo no próximo minuto
  } finally {
    running = false;
  }
}

export function useFileWatcher() {
  useEffect(() => {
    let lastKey = '';
    let debounce: number | undefined;
    // a fila mudou (pedido novo, reordenação, cantor começou): confere os próximos logo
    const unsub = subscribe(() => {
      const key = upcomingLocalSongs().join(',');
      if (key === lastKey) return;
      lastKey = key;
      clearTimeout(debounce);
      debounce = window.setTimeout(checkUpcomingFiles, 1500);
    });
    const timer = window.setInterval(checkUpcomingFiles, EVERY_MS);
    return () => {
      unsub();
      clearTimeout(debounce);
      clearInterval(timer);
    };
  }, []);
}
