// Player oficial incorporado (YouTube IFrame Player API). A pesquisa fica em ytsearch.ts.
// Nada é baixado, e o player não é modificado: anúncios e restrições do YouTube são mantidos.

/* eslint-disable @typescript-eslint/no-explicit-any */
let apiPromise: Promise<any> | null = null;

export function loadYouTubeApi(): Promise<any> {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const w = window as any;
    if (w.YT?.Player) return resolve(w.YT);
    const prev = w.onYouTubeIframeAPIReady;
    const timer = window.setTimeout(() => {
      apiPromise = null;
      s.remove();
      reject(new Error('O YouTube demorou demais para carregar'));
    }, 20000);
    w.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      try { prev?.(); } catch { /* outro consumidor da API */ }
      resolve(w.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      clearTimeout(timer);
      s.remove();
      apiPromise = null;
      reject(new Error('Sem conexão com o YouTube'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

/**
 * Adianta o que as regras do YouTube permitem antes de existir um player: o código da IFrame Player API
 * e as conexões com os servidores do YouTube. Nenhum player é criado aqui.
 */
let preconnected = false;
export function warmYouTube(): Promise<unknown> {
  if (!preconnected) {
    preconnected = true;
    for (const href of ['https://www.youtube.com', 'https://i.ytimg.com', 'https://www.google.com']) {
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = href;
      document.head.appendChild(link);
    }
  }
  return loadYouTubeApi();
}

export const YT_ENDED = 0;
export const YT_PLAYING = 1;
export const YT_PAUSED = 2;
export const YT_BUFFERING = 3;

export function ytErrorText(code: number): string {
  if (code === 101 || code === 150) return `O YouTube recusou a reprodução incorporada deste vídeo (erro ${code}). Tente outra versão.`;
  if (code === 153) return 'O YouTube não recebeu a identificação do player (erro 153). Abra o app pelo endereço localhost e verifique o Referer.';
  if (code === 5) return 'O YouTube não conseguiu reproduzir o vídeo em HTML5 (erro 5)';
  if (code === 100) return 'Vídeo removido ou privado';
  if (code === 2) return 'ID de vídeo inválido';
  if (code === -1) return 'Sem conexão com o YouTube';
  return `O YouTube não conseguiu reproduzir este vídeo (erro ${code})`;
}

export interface YtHandlers {
  onState(state: number): void;
  onError(code: number): void;
  onAutoplayBlocked?(): void;
}

/** Envolve um YT.Player criado dentro de `host`. */
export class YtPlayer {
  private player: any = null;
  private ready = false;
  private destroyed = false;
  private playWhenReady = true;
  private queue: (() => void)[] = [];

  constructor(host: HTMLElement, videoId: string, start: number, controls: boolean, private handlers: YtHandlers) {
    // A política deve estar definida antes da navegação do iframe, inclusive em WebViews.
    const mount = document.createElement('iframe');
    mount.referrerPolicy = 'strict-origin-when-cross-origin';
    mount.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    mount.allowFullscreen = true;
    mount.title = 'Player do YouTube';
    const params = new URLSearchParams({ enablejsapi: '1', autoplay: '0', controls: controls ? '1' : '0', rel: '0', playsinline: '1', start: String(Math.floor(start)), origin: location.origin });
    mount.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params}`;
    host.replaceChildren(mount);
    loadYouTubeApi()
      .then((YT) => {
        if (this.destroyed) return;
        this.player = new YT.Player(mount, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars: { autoplay: 0, controls: controls ? 1 : 0, rel: 0, playsinline: 1, start: Math.floor(start), origin: location.origin },
          events: {
            onReady: () => {
              if (this.destroyed) return;
              this.ready = true;
              this.queue.splice(0).forEach((f) => f());
              if (this.playWhenReady) this.player.playVideo();
            },
            onStateChange: (e: any) => { if (!this.destroyed) this.handlers.onState(e.data); },
            onError: (e: any) => { if (!this.destroyed) this.handlers.onError(e.data); },
            onAutoplayBlocked: () => { if (!this.destroyed) this.handlers.onAutoplayBlocked?.(); },
          },
        });
      })
      .catch(() => { if (!this.destroyed) this.handlers.onError(-1); });
  }

  private run(f: () => void) {
    if (this.destroyed) return;
    if (this.ready) f();
    else this.queue.push(f);
  }

  play = () => { this.playWhenReady = true; this.run(() => this.player.playVideo()); };
  pause = () => { this.playWhenReady = false; this.run(() => this.player.pauseVideo()); };
  seek = (t: number) => this.run(() => this.player.seekTo(t, true));
  setVolume = (v: number) => this.run(() => this.player.setVolume(Math.round(v * 100)));
  setRate = (r: number) => this.run(() => this.player.setPlaybackRate(r));
  time = (): number => (this.ready ? this.player.getCurrentTime() || 0 : 0);
  duration = (): number => (this.ready ? this.player.getDuration() || 0 : 0);
  state = (): number => (this.ready ? this.player.getPlayerState() : -1);

  destroy() {
    this.destroyed = true;
    this.queue = [];
    try {
      this.player?.destroy();
    } catch {
      /* já removido */
    }
  }
}
