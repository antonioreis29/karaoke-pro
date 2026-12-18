// Repertório online: pesquisa no YouTube (pelo serviço local, com memória de buscas) e catálogo pessoal de referências.
// Enquanto se digita, as músicas que já estão no catálogo aparecem primeiro: escolher uma delas não gasta cota.
import { useState } from 'react';
import { saveYoutubeResult } from '../actions';
import { api } from '../api';
import { catalogMatches, parseVideoId, searchKaraoke, type YtResult } from '../player/ytsearch';
import { fail, fmtTime, setState, toast, updateSettings, useApp } from '../store';
import { Icon } from './icons';

// Persistem enquanto o app está aberto, mesmo ao trocar de aba
let lastResults: YtResult[] = [];
let lastQuery = '';
let lastNote = '';

export function OnlinePanel() {
  const settings = useApp((s) => s.settings);
  const songs = useApp((s) => s.songs);
  const [query, setQuery] = useState(lastQuery);
  const [results, setResults] = useState(lastResults);
  const [note, setNote] = useState(lastNote); // de onde veio a última busca (memória ou YouTube)
  const [ccOnly, setCcOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const saved = new Set(songs.filter((s) => s.yt_id).map((s) => s.yt_id));
  const blocked = new Set(songs.filter((s) => s.yt_id && s.blocked).map((s) => s.yt_id));
  const inCatalog = catalogMatches(songs, query);

  const search = async (q = query) => {
    if (!q.trim() || busy) return;
    setBusy(true);
    try {
      const { results: r, fromCache, searchesToday } = await searchKaraoke(q, ccOnly);
      lastResults = r;
      lastQuery = q;
      lastNote = fromCache
        ? 'Da memória de buscas: não gastou cota.'
        : `Busca nova no YouTube (cerca de 1% da cota diária). Hoje: ${searchesToday} busca(s) nova(s), somando os celulares.`;
      setResults(r);
      setNote(lastNote);
      setQuery(q);
      if (!r.length) toast('Nenhum vídeo incorporável encontrado para essa busca');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const queue = async (r: YtResult) => {
    try {
      const song = await saveYoutubeResult(r);
      setState({ dialog: { type: 'request', songId: song.id } });
    } catch (e) {
      fail(e);
    }
  };
  const save = async (r: YtResult) => {
    try {
      await saveYoutubeResult(r);
      toast('Referência salva no catálogo', 'ok');
    } catch (e) {
      fail(e);
    }
  };

  const addLink = async () => {
    const id = parseVideoId(link);
    if (!id) return toast('Cole um link ou ID de vídeo do YouTube válido', 'error');
    setBusy(true);
    try {
      const info = await api.oembed(id);
      const song = await saveYoutubeResult({ ytId: id, title: info.title, channel: info.channel, thumb: info.thumb, duration: null, license: 'youtube' });
      setLink('');
      setState({ dialog: { type: 'request', songId: song.id } });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="panel-tools">
        {settings.ytApiKey ? (
          <>
            <form className="search" onSubmit={(e) => { e.preventDefault(); search(); }}>
              <Icon name="search" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Música ou artista — Enter para pesquisar" spellCheck={false} />
              <button className="btn sm primary" disabled={busy || !query.trim()}>{busy ? '…' : 'Buscar'}</button>
            </form>
            <div className="filters">
              <select value={settings.ytLanguage} onChange={(e) => updateSettings({ ytLanguage: e.target.value })} title="Idioma preferido">
                <option value="pt">Português</option>
                <option value="en">Inglês</option>
                <option value="es">Espanhol</option>
                <option value="any">Qualquer idioma</option>
              </select>
              <label className="check" title="Mostra apenas vídeos publicados sob licença Creative Commons (CC BY), conforme informado pelo YouTube">
                <input type="checkbox" checked={ccOnly} onChange={(e) => setCcOnly(e.target.checked)} /> Só Creative Commons
              </label>
            </div>
          </>
        ) : (
          <div className="notice">
            <strong>Pesquisa do YouTube desativada</strong>
            <p>Informe sua chave gratuita da YouTube Data API v3 nas configurações. Sem a chave, você ainda pode adicionar vídeos colando o link abaixo.</p>
            <button className="btn sm primary" onClick={() => setState({ dialog: { type: 'settings' } })}><Icon name="gear" size={14} /> Configurar chave</button>
          </div>
        )}
        <form className="search" onSubmit={(e) => { e.preventDefault(); addLink(); }}>
          <Icon name="link" />
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Colar link do YouTube" spellCheck={false} />
          <button className="btn sm" disabled={busy || !link.trim()}>Adicionar</button>
        </form>
      </div>

      <div className="vlist">
        {inCatalog.length > 0 && (
          <div className="catalog-hits">
            <span className="eyebrow">Já no catálogo · não gasta cota</span>
            {inCatalog.map((s) => (
              <div key={s.id} className="row yt" onDoubleClick={() => setState({ dialog: { type: 'request', songId: s.id } })}>
                <div className="song-main">
                  <div className="t" title={s.title}>{s.title}</div>
                  <div className="a">{[s.artist, s.source === 'youtube' ? 'YouTube' : s.format.toUpperCase(), fmtTime(s.duration)].filter(Boolean).join(' · ')}</div>
                </div>
                <button className="add" onClick={() => setState({ dialog: { type: 'request', songId: s.id } })} title="Adicionar à fila de um cantor"><Icon name="plus" size={15} /></button>
              </div>
            ))}
          </div>
        )}
        {note && results.length > 0 && <p className="hint search-note">{note}</p>}
        {results.length === 0 && inCatalog.length === 0 && (
          <div className="empty">
            <Icon name="globe" size={30} />
            <strong>Repertório online</strong>
            <p>Os vídeos tocam pelo player oficial do YouTube, com os anúncios e as restrições da plataforma. Nada é baixado: o catálogo guarda apenas a referência do vídeo.</p>
          </div>
        )}
        {results.filter((r) => !blocked.has(r.ytId)).map((r) => (
          <div key={r.ytId} className="row yt" onDoubleClick={() => queue(r)}>
            <img src={r.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
            <div className="song-main">
              <div className="t" title={r.title}>{r.title}</div>
              <div className="a">
                {r.channel} · {fmtTime(r.duration)}
                {r.license === 'creativeCommon' && <span className="badge ok">CC BY</span>}
              </div>
            </div>
            <button className={`ghost fav ${saved.has(r.ytId) ? 'on' : ''}`} onClick={() => save(r)} title="Salvar no catálogo pessoal" disabled={saved.has(r.ytId)}>
              <Icon name={saved.has(r.ytId) ? 'check' : 'star'} size={15} />
            </button>
            <button className="add" onClick={() => queue(r)} title="Adicionar à fila de um cantor"><Icon name="plus" size={15} /></button>
          </div>
        ))}
      </div>
      <div className="panel-foot">
        <span>Vídeos salvos aparecem na Biblioteca com o formato YouTube.</span>
      </div>
    </>
  );
}
