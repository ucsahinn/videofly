import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Diagnostic } from '@shared/types'
import { dictionaries } from '../../src/renderer/src/i18n'
import { explain } from '../../src/renderer/src/lib/diagnose'
import { updateStatus } from '../../src/renderer/src/lib/update'
import { makeDownload } from '../../src/renderer/src/mock/data'
import { acceptUpdate, add, followUpdate, installUpdate, offerList, reportAdd } from '../../src/renderer/src/store/actions'
import { setApi } from '../../src/renderer/src/api'
import type { VideoflyApi } from '@shared/types'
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
  it('ekleme iletişimi kesilince başarı göstermez', async () => {
    setApi({ add: vi.fn().mockRejectedValue(new Error('IPC')) } as unknown as VideoflyApi)
    expect((await add({ text: 'https://vimeo.com/123' })).added).toEqual([])
    expect(useStore.getState().toasts.map((item) => item.text)).toEqual([t.link.addFailed])
  })
  it('kurulum iletişimi kesilince tekrar denemeyi engellemez', async () => {
    const installAppUpdate = vi.fn().mockRejectedValueOnce(new Error('IPC')).mockResolvedValue({ ok: false })
    setApi({ installAppUpdate } as unknown as VideoflyApi)
    await installUpdate()
    await installUpdate()
    expect(installAppUpdate).toHaveBeenCalledTimes(2)
    expect(useStore.getState().toasts.map((item) => item.text)).toEqual([t.update.installFailed])
  })
  it('kurulum yerine daha yeni sürüm iniyorsa hata demez', async () => {
    useStore.setState({ update: { state: 'downloading', version: '9.9.9' } })
    setApi({ installAppUpdate: vi.fn().mockResolvedValue({ ok: false }) } as unknown as VideoflyApi)
    await installUpdate()
    expect(useStore.getState().toasts.map((item) => item.text)).toEqual([t.update.downloading('9.9.9')])
    useStore.setState({ update: undefined })
  })
  it('liste önerisi yalnız ilk kayıtta ve en fazla bir kez sunulur', () => {
    const item = { ...makeDownload(0), id: 'video', listUrl: undefined, group: undefined }
    reportAdd({ added: [item.id, 'list'], duplicates: [], invalid: 0 }, { text: item.url })
    offerList(item)
    const linked = { ...item, listUrl: 'https://www.youtube.com/playlist?list=PL1' }
    offerList(linked)
    expect(useStore.getState().toasts).toHaveLength(0)
    offerList({ ...linked, id: 'list' })
    expect(useStore.getState().toasts[0]?.text).toBe(t.options.partOfList)
    useStore.setState({ toasts: [] })
    offerList({ ...linked, id: 'list' })
    expect(useStore.getState().toasts).toHaveLength(0)
  })
  it('açılışta bir kez sorar, açık pencereyi bekler', () => {
    const update = { state: 'downloading', version: '2.0.0' } as const
    useStore.setState({ update, dialog: { type: 'options', url: 'x' } })
    followUpdate()
    expect(useStore.getState().dialog?.type).toBe('options')
    useStore.setState({ dialog: null })
    followUpdate()
    expect(useStore.getState().dialog?.type).toBe('update')
    // "Sonra": aynı açılışta yeniden sorulmaz.
    useStore.setState({ dialog: null, update: { ...update, state: 'ready' } })
    followUpdate()
    expect(useStore.getState().dialog).toBeNull()
  })
  it('onaylanan sürüm açık pencereyi ve süren düzenlemeyi yarıda kesmez', () => {
    const installAppUpdate = vi.fn().mockReturnValue(new Promise(() => undefined))
    setApi({ installAppUpdate } as unknown as VideoflyApi)
    const job = { id: 'e1', downloadId: 'd1', title: 'x', status: 'running', progress: 0.5 } as const
    useStore.setState({ update: { state: 'ready', version: '3.0.0' }, edits: { e1: job } })
    acceptUpdate()
    expect(useStore.getState().toasts.at(-1)?.text).toBe(t.update.afterEdits)
    useStore.setState({ edits: {}, dialog: { type: 'options', url: 'x' } })
    followUpdate()
    expect(installAppUpdate).not.toHaveBeenCalled()
    // İş de pencere de bitti; sürüm bu arada geri çekilirse kurulmaz.
    useStore.setState({ dialog: null, update: { state: 'idle' } })
    followUpdate()
    expect(installAppUpdate).not.toHaveBeenCalled()
  })
  it('inerken onaylanan sürüm inince kurulur, inemezse söylenir', () => {
    const installAppUpdate = vi.fn().mockReturnValue(new Promise(() => undefined))
    setApi({ installAppUpdate } as unknown as VideoflyApi)
    useStore.setState({ update: { state: 'downloading', version: '3.0.0' } })
    acceptUpdate()
    useStore.setState({ update: { state: 'error', error: 'network' } })
    followUpdate()
    expect(useStore.getState().toasts.at(-1)?.text).toBe(t.update.other)
    expect(installAppUpdate).not.toHaveBeenCalled()
    useStore.setState({ update: { state: 'downloading', version: '3.0.0' } })
    acceptUpdate()
    useStore.setState({ update: { state: 'ready', version: '3.0.0' } })
    followUpdate()
    expect(installAppUpdate).toHaveBeenCalledTimes(1)
  })
})

describe('güncelleme onayı', () => {
  beforeEach(async () => {
    // Önceki sınamadan kalan kurulum beklemesi yeni modülle sıfırlanır.
    vi.resetModules()
  })
  const load = async (api: Partial<VideoflyApi>) => {
    const actions = await import('../../src/renderer/src/store/actions')
    const { useStore: store } = await import('../../src/renderer/src/store/store')
    const { setApi: set } = await import('../../src/renderer/src/api')
    set(api as VideoflyApi)
    store.setState({ update: { state: 'downloading', version: '4.0.0' }, edits: {}, drafting: [], dialog: null, toasts: [] })
    return { ...actions, store }
  }
  it('"Sonra" onayı geri alır', async () => {
    const installAppUpdate = vi.fn()
    const { acceptUpdate, postponeUpdate, followUpdate, store } = await load({ installAppUpdate })
    acceptUpdate()
    postponeUpdate()
    store.setState({ update: { state: 'ready', version: '4.0.0' } })
    followUpdate()
    expect(installAppUpdate).not.toHaveBeenCalled()
  })
  it('onaylanan dosya kaybolursa yeniden indirilir', async () => {
    const checkAppUpdate = vi.fn().mockResolvedValue({ ok: true, value: { state: 'downloading', version: '4.0.0' } })
    const { acceptUpdate, followUpdate, store } = await load({ checkAppUpdate })
    acceptUpdate()
    store.setState({ update: { state: 'available', version: '4.0.0' } })
    followUpdate()
    expect(checkAppUpdate).toHaveBeenCalledTimes(1)
  })
  it('doğrulama sırasında başlayan düzenleme beklenir', async () => {
    const job = { id: 'e1', downloadId: 'd1', title: 'x', status: 'running', progress: 0 } as const
    const installAppUpdate = vi.fn()
    const { installUpdate, followUpdate, store } = await load({ installAppUpdate })
    store.setState({ update: { state: 'ready', version: '4.0.0' } })
    installAppUpdate.mockImplementationOnce(async () => (store.setState({ edits: { e1: job } }), { ok: false }))
    await installUpdate()
    expect(store.getState().toasts.map((item) => item.text)).toEqual([t.update.afterEdits])
    installAppUpdate.mockResolvedValue({ ok: true })
    store.setState({ edits: {} })
    followUpdate()
    expect(installAppUpdate).toHaveBeenCalledTimes(2)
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
