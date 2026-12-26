import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Download, ErrorCode, Status } from '@shared/types'
import { dictionaries } from '../../src/renderer/src/i18n'
import { canRetry } from '../../src/renderer/src/lib/list'
import { makeDownload } from '../../src/renderer/src/mock/data'
import { offerDuplicates } from '../../src/renderer/src/store/actions'
import { useStore } from '../../src/renderer/src/store/store'

const item = (id: string, status: Status, patch: Partial<Download> = {}) => ({ ...makeDownload(0), id, status, ...patch })
const dupes = (...ids: string[]) => ids.map((id) => ({ url: `https://youtu.be/${id}`, existingId: id }))

describe('zaten listede bildirimi', () => {
  beforeEach(() => {
    const items = [item('a', 'done'), item('b', 'done'), item('r', 'downloading'), item('q', 'queued')]
    useStore.setState({ downloads: Object.fromEntries(items.map((d) => [d.id, d])), toasts: [] })
    vi.useRealTimers()
  })
  const shown = () => useStore.getState().toasts.map((t) => [t.text, t.actions?.map((a) => a.label) ?? []])

  it('biten tek kayıt: aç ve yeniden indir', () => {
    offerDuplicates(dupes('a'))
    expect(shown()).toEqual([['Bu video zaten indirildi', ['Aç', 'Yeniden indir']]])
  })
  it('inen tek kayıt: yeniden indirme önerilmez', () => {
    offerDuplicates(dupes('r'))
    expect(shown()).toEqual([['Bu video zaten listede', []]])
  })
  it('çok sayıda tekrar tek bildirim olur', () => {
    offerDuplicates(dupes('a', 'b'))
    expect(shown()).toEqual([['2 bağlantı zaten indirildi', ['Hepsini yeniden indir']]])
  })
  it('karışıkta yalnız bitenler yeniden indirilir', () => {
    offerDuplicates(dupes('a', 'r', 'q'))
    expect(shown()).toEqual([['3 bağlantı zaten listede', ['Bitenleri yeniden indir (1)']]])
  })
})

describe('1.0 hata kodları', () => {
  const error = (code: ErrorCode) => item('e', 'error', { error: { code, detail: '' } })
  it('profil, tek video ve DRM yeniden denenmez', () => {
    expect((['drm', 'profile', 'not_a_list'] as const).map((c) => canRetry(error(c)))).toEqual([false, false, false])
    expect((['network', 'file_missing'] as const).map((c) => canRetry(error(c)))).toEqual([true, true])
  })
  it('iki dilde metni vardır', () => {
    for (const t of Object.values(dictionaries)) {
      for (const code of ['profile', 'not_a_list', 'file_missing'] as const) expect(t.errors[code].what).toBeTruthy()
    }
  })
})

describe('profil satırı', () => {
  it('video değil profil diye adlandırılır', async () => {
    const { rowTitle } = await import('../../src/renderer/src/views/downloads/rowText')
    const { tr: dict } = await import('../../src/renderer/src/i18n/tr')
    const item = { url: 'https://x.com/NASA', title: 'https://x.com/NASA', site: 'x', status: 'error', preset: { kind: 'video' }, error: { code: 'profile', detail: '' } }
    expect(rowTitle(item as never, dict)).toBe('X profili')
  })
})
