import type { Engines } from './engine/paths'
import type { MediaPart, MediaTracks, Result } from '@shared/types'

export const MEDIA_SCHEME = 'vf-media'

export interface MediaSource { filePath?: string; missing?: boolean; status: string }
export interface MediaDeps {
  engines: Engines
  temp: string
  item: (id: string) => MediaSource | undefined
  log: (message: string) => void
}

const unavailable = { ok: false, error: { code: 'unavailable', detail: '' } } as const

/** Biten indirmenin zaman çizgisi verileri ve uygulama içinde oynatılması. */
export class Media {
  constructor(protected readonly deps: MediaDeps) {}

  async track<P extends MediaPart>(_id: unknown, _part: P, _gap?: unknown): Promise<Result<MediaTracks[P]>> {
    return unavailable
  }

  cancel(): void {}

  async url(_id: unknown): Promise<Result<string | null>> {
    return { ok: true, value: null }
  }

  /** vf-media isteklerini karşılar; yalnız listedeki biten dosyalar. */
  serve(): void {}
}
