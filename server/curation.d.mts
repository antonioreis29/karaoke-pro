// Tipos para a interface (TypeScript) usar as regras de curadoria do serviço local.
export declare function norm(s: unknown): string;
export declare function durationOk(d: number | null | undefined): boolean;
export declare function karaokeScore(v: { title: string; channel?: string; views?: number }, channels?: { good?: Set<string>; bad?: Set<string> }): number;
export declare function splitVideoTitle(title: string): { artist: string; title: string };
export declare function curate<T extends { ytId: string; title: string; channel?: string; duration?: number | null; views?: number }>(
  items: T[],
  hints?: { good?: Iterable<string>; bad?: Iterable<string> }
): (T & { score: number })[];
