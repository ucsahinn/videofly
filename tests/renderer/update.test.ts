import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Diagnostic } from '@shared/types'
import { dictionaries } from '../../src/renderer/src/i18n'
import { explain } from '../../src/renderer/src/lib/diagnose'
import { updateStatus } from '../../src/renderer/src/lib/update'
import { makeDownload } from '../../src/renderer/src/mock/data'
import { offerUpdate } from '../../src/renderer/src/store/actions'
import { applyEvent, useStore } from '../../src/renderer/src/store/store'

const t = dictionaries.tr

describe('güncelleme durumu', () => {
  it('son denetim zamanını söyler', () => {
    expect(updateStatus(t, { state: 'idle', checkedAt: 60000 }, 'tr', 6 * 60000)).toBe('Güncel. Son denetim 5 dakika önce.')
    expect(updateStatus(t, { state: 'idle' }, 'tr')).toBe('Henüz denetlenmedi.')
  })
  it('hata cümlesi nedene göre değişir', () => {
    expect(updateStatus(t, { state: 'error', error: 'network' }, 'tr')).toContain('İnternet')
    expect(updateStatus(t, { state: 'error', error: 'disk_full' }, 'tr')).toContain('yer yok')
    expect(updateStatus(t, { state: 'error', error: 'unknown' }, 'tr')).toContain('alınamadı')
  })
  it("'update' olayı durumu değiştirir", () => {
    applyEvent({ type: 'update', update: { state: 'ready', version: '1.2.0' } })
    expect(useStore.getState().update?.version).toBe('1.2.0')
  })
})

describe('güncelleme hazır bildirimi', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
    useStore.setState({ downloads: {}, toasts: [] })
  })
  it('her sürüm için bir kez gösterilir', () => {
    offerUpdate('1.2.0')
    useStore.setState({ toasts: [] })
    offerUpdate('1.2.0')
    expect(useStore.getState().toasts).toEqual([])
    offerUpdate('1.3.0')
    expect(useStore.getState().toasts.map((x) => x.text)).toEqual(['Videofly 1.3.0 hazır'])
  })
  it('süren indirme varsa devam edeceğini söyler', () => {
    useStore.setState({ downloads: { a: { ...makeDownload(0), id: 'a', status: 'downloading' } } })
    offerUpdate('1.2.0')
    expect(useStore.getState().toasts[0]?.text).toContain('devam eder')
  })
})

describe('tanılama', () => {
  const say = (result: Diagnostic, proxy = '') => explain(t, result, proxy)
  it('sorunsuz sonuçta iş ve düğme yoktur', () => {
    expect(say({ id: 'disk', status: 'ok', detail: '212 GB boş' })).toEqual({ what: 'Diskte yeterli yer var (212 GB boş).' })
  })
  it('sorunda yapılacak işi ve düğmesini verir', () => {
    expect(say({ id: 'folder', status: 'fail' }).fix).toBe('folder')
    expect(say({ id: 'engine', status: 'warn' }).fix).toBe('engine')
    expect(say({ id: 'youtube', status: 'fail', code: 'bot_check' }).fix).toBe('youtube')
    expect(say({ id: 'youtube', status: 'fail', code: 'network' }).fix).toBeUndefined()
    expect(say({ id: 'internet', status: 'fail' }).fix).toBeUndefined()
    expect(say({ id: 'internet', status: 'fail' }, 'socks5://x').fix).toBe('proxy')
  })
  it('sonuçlar yalnız denetim sürerken eklenir ve aynı başlık tekrarlanmaz', () => {
    useStore.setState({ diagnosis: { running: true, results: [] } })
    applyEvent({ type: 'diagnostic', result: { id: 'disk', status: 'ok' } })
    applyEvent({ type: 'diagnostic', result: { id: 'disk', status: 'warn' } })
    expect(useStore.getState().diagnosis?.results).toEqual([{ id: 'disk', status: 'warn' }])
    useStore.setState({ diagnosis: null })
    applyEvent({ type: 'diagnostic', result: { id: 'disk', status: 'ok' } })
    expect(useStore.getState().diagnosis).toBeNull()
  })
})

describe('tanılama yanlış alarm vermez', () => {
  it('güncelleme denetlenemediyse yeni sürüm var demez', async () => {
    const { explain } = await import('../../src/renderer/src/lib/diagnose')
    const { tr: dict } = await import('../../src/renderer/src/i18n/tr')
    expect(explain(dict, { id: 'update', status: 'warn', code: 'network' }, '').what).toBe('Güncelleme denetlenemedi.')
    expect(explain(dict, { id: 'update', status: 'warn', detail: '1.2.0' }, '').what).toBe('Videofly için yeni sürüm var (1.2.0).')
  })
})

describe('YouTube ağ hatasında doğru öneri', () => {
  it('vekil açıksa vekili, kapalıysa bağlantıyı gösterir; motoru önermez', async () => {
    const { explain } = await import('../../src/renderer/src/lib/diagnose')
    const { tr: dict } = await import('../../src/renderer/src/i18n/tr')
    const failed = { id: 'youtube', status: 'fail', code: 'network' } as const
    expect(explain(dict, failed, 'http://127.0.0.1:9')).toMatchObject({ fix: 'proxy', next: dict.diagnose.proxy.next })
    expect(explain(dict, failed, '')).toMatchObject({ fix: undefined, next: dict.diagnose.internet.next })
  })
})
