import type { AfterQueue, AddRequest, AddResult, AppEvent, AppUpdate, CollectionAnalysis, Diagnostic, Download, Result, SavedChannel, Settings, Shortcuts, Subscription, VideoAnalysis, VideoflyApi } from '@shared/types'
import { extractLinks } from '../lib/links'
import { accounts as seedAccounts, channelEntries, entries, FOLDER, makeDownload, scene, seedSavedChannels, settings as seedSettings, subscriptions as seedSubscriptions, TITLES } from './data'
import { researchMock, seedIdeas, seedWatched } from './research'
import { still } from './thumbs'

const MB = 1024 * 1024
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const ok = <T>(value: T): Result<T> => ({ ok: true, value })

const siteOf = (url: string) => {
  const host = new URL(url).hostname.replace(/^www\./, '')
  if (host.includes('youtu')) return 'youtube'
  if (host === 'x.com') return 'x'
  return host.split('.')[0]
}

/** ?perf=1: kare sürelerini saniyede bir konsola yazar. */
function logFrames(): void {
  let frames: number[] = []
  let last = performance.now()
  let since = last
  const tick = (now: number) => {
    frames.push(now - last)
    last = now
    if (now - since >= 1000) {
      const sorted = frames.sort((a, b) => a - b)
      const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))]!.toFixed(1)
      console.info(`frames n=${sorted.length} p50=${at(0.5)} p95=${at(0.95)} max=${at(1)} rows=${document.querySelectorAll('.row').length}`)
      frames = []
      since = now
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  // Uzun karelerin nedeni: betik mi, çizim mi.
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { styleAndLayoutStart: number; scripts: { invoker: string; duration: number }[] })[]) {
      const scripts = entry.scripts.map((s) => `${s.invoker} ${s.duration.toFixed(0)}`).join('; ')
      console.info(`frames long=${entry.duration.toFixed(0)} layout=${(entry.startTime + entry.duration - entry.styleAndLayoutStart).toFixed(0)} scripts=[${scripts}]`)
    }
  }).observe({ type: 'long-animation-frame' })
}

/** Sahne ?scene= ile seçilir; ?lang= ve ?theme= ekran görüntüleri içindir. */
export function createMockApi(search: string): VideoflyApi {
  const params = new URLSearchParams(search)
  const name = params.get('scene') ?? 'busy'
  if (params.has('perf')) logFrames()
  let downloads = scene(name)
  let subs = seedSubscriptions(name)
  let accounts = seedAccounts
  let settings: Settings = {
    ...seedSettings,
    language: params.get('lang') === 'en' ? 'en' : 'tr',
    theme: params.get('theme') === 'light' ? 'light' : params.get('theme') === 'dark' ? 'dark' : 'system'
  }
  // ?scene=noshortcuts: paketsiz çalışma; ?first: paketli uygulamanın ilk açılışı.
  let shortcuts: Shortcuts | null = name === 'noshortcuts' ? null : { startMenu: false, desktop: false }
  // ?update=none|idle|checking|available|downloading|ready|error, ?diag=ok|problems
  const version = '1.2.0'
  const notes = '- Yinelenen bağlantılar tek bildirimde toplanır.\n- Tanılama ekranı eklendi.\n- Kanal indirmelerinde daha az bekleme.'
  const updates: Record<string, AppUpdate> = {
    idle: { state: 'idle', checkedAt: Date.now() - 5 * 60000 },
    checking: { state: 'checking' },
    available: { state: 'available', version },
    downloading: { state: 'downloading', version, progress: 0.42 },
    ready: { state: 'ready', version, notes },
    error: { state: 'error', error: 'network' }
  }
  const updateParam = params.get('update') ?? 'idle'
  let appUpdate: AppUpdate | null = updateParam === 'none' ? null : (updates[updateParam] ?? updates.idle!)
  const setUpdate = (next: AppUpdate) => {
    appUpdate = next
    emit({ type: 'update', update: next })
  }
  const listeners = new Set<(e: AppEvent) => void>()
  const emit = (event: AppEvent) => listeners.forEach((listener) => listener(event))

  const update = (id: string, patch: Partial<Download>) => {
    downloads = downloads.map((d) => (d.id === id ? { ...d, ...patch } : d))
    const item = downloads.find((d) => d.id === id)
    if (item) emit({ type: 'download', item })
  }
  const insert = (item: Download) => {
    // Ana süreçteki gibi sona eklenir: dizideki yer kuyruktaki yerdir.
    downloads = [...downloads, item]
    emit({ type: 'download', item })
  }

  if (params.get('tick') !== 'off') {
    setInterval(() => {
      for (const d of downloads) {
        if (d.status !== 'downloading') continue
        const total = d.bytesTotal ?? 500 * MB
        const speed = (8 + Math.random() * 9) * MB
        const done = Math.min(total, (d.bytesDone ?? 0) + speed / 2)
        if (done < total) update(d.id, { bytesDone: done, bytesTotal: total, progress: done / total, speed, eta: (total - done) / speed })
        else {
          update(d.id, { status: 'processing', progress: null, speed: undefined, eta: undefined, bytesDone: total })
          setTimeout(() => update(d.id, { status: 'done', progress: 1, finishedAt: Date.now(), filePath: `${FOLDER}\\${d.id}.mkv`, media: { width: 3840, height: 2160, fps: 60, hdr: true } }), 1800)
        }
      }
      const free = settings.concurrent - downloads.filter((d) => d.status === 'downloading').length
      downloads.filter((d) => d.status === 'queued').slice(0, Math.max(0, free)).forEach((d) => {
        update(d.id, { status: 'downloading', progress: 0, bytesDone: 0 })
      })
    }, 500)
  }

  async function begin(item: Download): Promise<void> {
    await wait(1100)
    if (/playlist|\/@|\/channel\//.test(item.url)) {
      update(item.id, { status: 'choose', title: collectionOf(item.url).title, thumb: still(0), collection: { title: collectionOf(item.url).title, count: collectionOf(item.url).entries.filter((e) => e.section !== 'playlists').length, kind: item.url.includes('@') ? 'channel' : 'playlist' } })
    } else if (item.url.includes('instagram') && !accounts.find((a) => a.site === 'instagram')?.connected) {
      update(item.id, { status: 'error', error: { code: 'login_required', detail: 'login required' } })
    } else if (item.url.includes('hata')) {
      update(item.id, { status: 'error', error: { code: 'unavailable', detail: 'Video unavailable' } })
    } else {
      const i = Number(item.id.slice(1))
      const listUrl = /[?&]list=/.test(item.url) ? 'https://www.youtube.com/playlist?list=mock2' : undefined
      update(item.id, { listUrl, status: 'downloading', title: TITLES[i % TITLES.length], thumb: still(i), duration: 640, progress: 0, bytesDone: 0, bytesTotal: 320 * MB })
    }
  }

  async function add(request: AddRequest): Promise<AddResult> {
    const result: AddResult = { added: [], duplicates: [], invalid: 0 }
    for (const url of extractLinks(request.text)) {
      const existing = downloads.find((d) => d.url === url)
      if (existing && !request.allowDuplicate) {
        result.duplicates.push({ url, existingId: existing.id })
        continue
      }
      // Adresinde "eski" geçen bağlantı daha önce inmiş sayılır.
      if (url.includes('eski') && !request.allowDuplicate) {
        (result.seen ??= []).push({ url, title: 'Ormanda kulübe, ilk gece', at: Date.now() - 40 * 86_400_000 })
        continue
      }
      const item = makeDownload(downloads.length + 1, {
        url, site: siteOf(url), title: url, status: 'analyzing', progress: null, thumb: undefined, duration: undefined, author: undefined,
        media: undefined, filePath: undefined, preset: request.preset ?? settings.preset, clip: request.clip, createdAt: Date.now(), editPending: request.then ? true : undefined
      })
      item.id = `d${Date.now()}${result.added.length}`
      insert(item)
      result.added.push(item.id)
      void begin(item)
      // Denemede otomatik düzenleme bir süre sonra bitmiş sayılır.
      if (request.then) setTimeout(() => update(item.id, { editPending: undefined }), 30_000)
    }
    return result
  }

  const analysis = (url: string): VideoAnalysis => ({
    type: 'video', url, site: siteOf(url), title: TITLES[0], author: 'Gezgin Kamera', duration: 754, thumb: still(0), isLive: false,
    videoOptions: [
      { height: 4320, fps: 60, hdr: true, codec: 'AV1', bytes: 4100 * MB },
      { height: 2160, fps: 60, hdr: true, codec: 'VP9', bytes: 1900 * MB },
      { height: 1440, fps: 60, hdr: false, codec: 'VP9', bytes: 940 * MB },
      { height: 1080, fps: 60, hdr: false, codec: 'H.264', bytes: 520 * MB },
      { height: 720, fps: 30, hdr: false, codec: 'H.264', bytes: 230 * MB },
      { height: 360, fps: 30, hdr: false, codec: 'H.264', bytes: 70 * MB }
    ],
    audioBytes: 12 * MB,
    subtitles: [
      { code: 'tr', name: 'Türkçe' }, { code: 'en-US', name: 'English (United States)' }, { code: 'de-DE', name: 'German (Germany)' },
      ...['en-orig', 'ab', 'aa', 'af', 'ak', 'sq', 'am', 'ar', 'hy', 'as', 'ay', 'az', 'bn', 'ba', 'eu', 'be', 'bho', 'fr', 'de', 'es-419', 'iw', 'zh-Hans', 'ja', 'fil'].map((code) => ({ code, name: code, auto: true }))
    ],
    audioTracks: ['en-US', 'es-419', 'de', 'fr', 'ja', 'pt-BR', 'hi'].map((code) => ({ code, name: code })),
    listUrl: 'https://www.youtube.com/playlist?list=mock'
  })

  // Deneme sahneleri kullanıcı yeniden deneyene kadar başarısız kalır (istek saymak StrictMode'da kayar).
  let retried = false
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button')
      if (button && /^(Yeniden dene|Try again|Retry)$/.test(button.textContent?.trim() ?? '')) retried = true
    }, true)
  }
  const collectionOf = (url: string): CollectionAnalysis => {
    const base = { type: 'collection' as const, url, site: 'youtube', author: 'Gezgin Kamera' }
    if (url.includes('@')) {
      const huge = url.includes('devarsiv')
      // Shorts sekmesi alınamaz; yeniden denenince gelir.
      if (url.includes('eksikkanal')) {
        const failed = !retried
        return {
          ...base, title: 'Yarım Rota', kind: 'channel', sections: failed ? ['videos', 'streams'] : ['videos', 'shorts', 'streams'],
          failedSections: failed ? ['shorts'] : undefined, entries: channelEntries({ videos: 48, shorts: failed ? 0 : 90, streams: 5, playlists: 0 })
        }
      }
      if (url.includes('tekkanal')) return { ...base, title: 'Tek Sekme Atölyesi', kind: 'channel', sections: ['videos'], entries: channelEntries({ videos: 24, shorts: 0, streams: 0, playlists: 0 }) }
      return {
        ...base, title: huge ? 'Dev Arşiv' : 'Mavi Rota', kind: 'channel',
        sections: ['videos', 'shorts', 'streams', 'playlists'],
        entries: channelEntries(huge ? { videos: 5000, shorts: 5000, streams: 40, playlists: 20 } : { videos: 312, shorts: 540, streams: 12, playlists: 9 })
      }
    }
    if (url.includes('soundcloud')) {
      // Ad, süre ve kapak sonradan gelir.
      const bare = entries(12).map((e, i) => ({
        ...e, id: `24397100${i}`, url: `https://soundcloud.com/atolye/parca-${i}`, title: `soundcloud.com 24397100${i}`,
        duration: undefined, thumb: undefined, views: undefined, publishedAt: undefined, author: undefined
      }))
      return { ...base, site: 'soundcloud.com', title: 'Gece Seansları', kind: 'playlist', audioOnly: true, entries: bare }
    }
    if (url.includes('list=music')) {
      return { ...base, title: 'Akşam Dinletisi', kind: 'playlist', entries: entries(24).map((e, i) => ({ ...e, title: `Parça ${i + 1}: ney ve piyano`, duration: 150 + ((i * 37) % 200) })) }
    }
    return { ...base, title: 'Anadolu Yolculuğu, tüm bölümler', kind: 'playlist', entries: entries(42) }
  }

  const setSub = (id: string, patch: Partial<Subscription>) => {
    subs = subs.map((s) => (s.id === id ? { ...s, ...patch } : s))
    const item = subs.find((s) => s.id === id)
    if (item) emit({ type: 'subscription', item })
  }
  const each = (ids: string[], patch: (d: Download) => Partial<Download> | null) => {
    for (const d of downloads.filter((x) => ids.includes(x.id))) {
      const next = patch(d)
      if (next) update(d.id, next)
    }
  }
  const engine = { ready: true, ytdlp: '2026.12.11', ffmpeg: '8.0.1', deno: '2.6.3', updating: false }

  // ?dupe: arayüz dışından eklenen, zaten listede olan bağlantı.
  if (params.has('dupe')) setTimeout(() => emit({ type: 'duplicate', url: downloads[0]?.url ?? '', existingId: downloads[0]?.id ?? '' }), 800)

  // ?navigate=ms: bildirimden Araştır'ın açılması.
  if (params.has('navigate')) setTimeout(() => emit({ type: 'navigate', view: 'research' }), Number(params.get('navigate')))

  // Ekran görüntüsü ve deneme için olay tetikleme.
  Object.assign(window, { vfMock: { emit } })

  // ?after=wait|count: yeniden yüklemede süren seçim ve geri sayım.
  const seeded = params.get('after')
  let editFailed = 0
  const research = researchMock(params, emit, () => settings.language, (id) => downloads.find((d) => d.id === id)?.title ?? id)
  let after: AfterQueue = seeded ? { action: 'sleep', ...(seeded === 'count' && { at: Date.now() + 60_000 }) } : { action: 'none' }

  // ?seen=ms: panodan ya da site penceresinden gelen, daha önce inmiş bağlantı.
  if (params.has('seen')) setTimeout(() => emit({ type: 'seen', url: 'https://www.youtube.com/watch?v=eski', title: 'Ormanda kulübe, ilk gece', at: Date.now() - 40 * 86_400_000 }), Number(params.get('seen')))
  let savedChannels = seedSavedChannels(name)
  const keepChannel = (item: SavedChannel) => {
    savedChannels = savedChannels.some((c) => c.id === item.id) ? savedChannels.map((c) => (c.id === item.id ? item : c)) : [item, ...savedChannels]
    emit({ type: 'saved-channel', item })
    return ok(item)
  }
  const noChannel: Result<never> = { ok: false, error: { code: 'unknown', detail: 'mock' } }
  return {
    saveChannel: async (channel) => {
      if (name === 'error') return noChannel
      const id = channel.url.slice(channel.url.lastIndexOf('/') + 1).toLowerCase()
      return keepChannel(savedChannels.find((c) => c.id === id) ?? { ...channel, id, thumb: still(2), note: '', savedAt: Date.now() })
    },
    noteSavedChannel: async (id, note) => {
      const old = savedChannels.find((c) => c.id === id)
      if (name === 'error') throw new Error('mock')
      if (old) keepChannel({ ...old, note })
    },
    updateSavedChannel: async (id, patch) => {
      const old = savedChannels.find((c) => c.id === id)
      return old && name !== 'error' ? keepChannel({ ...old, tags: patch.tags ?? old.tags }) : noChannel
    },
    removeSavedChannel: async (id) => {
      savedChannels = savedChannels.filter((c) => c.id !== id)
      emit({ type: 'saved-channel-removed', id })
    },
    restoreSavedChannel: async (channel) => keepChannel(channel),
    reorder: async (ids, before) => {
      const moved = downloads.filter((d) => ids.includes(d.id))
      const rest = downloads.filter((d) => !ids.includes(d.id))
      const at = before === null ? rest.length : rest.findIndex((d) => d.id === before)
      downloads = [...rest.slice(0, at), ...moved, ...rest.slice(at)]
    },
    setAfterQueue: async (action) => {
      // ?scene=countdown: seçince sayım hemen başlar.
      after = { action, ...(name === 'countdown' && action !== 'none' && { at: Date.now() + 60_000 }) }
      emit({ type: 'after-queue', after })
      return { ok: true, value: after }
    },
    clearHistory: async () => 12,
    snapshot: async () => ({ after, downloads, subscriptions: subs, watched: seedWatched(name), ideas: seedIdeas(name), savedChannels, accounts, settings, engine, appVersion: '1.0.0', maximized: false, shortcuts, update: appUpdate, firstRun: params.has('first') }),
    onEvent: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    analyze: async (url) => {
      await wait(700)
      if (url.includes('hata')) return { ok: false, error: { code: 'unavailable', detail: '' } }
      if (url.includes('bilinmeyen')) return { ok: false, error: { code: 'unknown', detail: 'ERROR: [mock] unknown' } }
      const signedIn = accounts.some((a) => a.site === siteOf(url) && a.connected)
      if (url.includes('giris') && !signedIn) return { ok: false, error: { code: 'login_required', detail: 'login required' } }
      return ok(/playlist|\/@/.test(url) ? collectionOf(url) : analysis(url))
    },
    search: async (query) => {
      await wait(600)
      if (query.includes('yok')) return ok([])
      return ok(entries(8).map((e, i) => ({ ...e, title: TITLES[(i + query.length) % TITLES.length] })))
    },
    add,
    collection: async (id) => {
      const url = downloads.find((d) => d.id === id)?.url ?? ''
      // ?scene=slow: sayılar geç gelir; ?scene=countfail: yeniden denenene kadar alınamaz.
      await wait(name === 'slow' ? 4000 : 400)
      if (name === 'countfail' && !retried) return { ok: false, error: { code: 'network', detail: 'mock' } }
      if (url.includes('soundcloud')) {
        const late = collectionOf(url).entries.slice(1).map((e, i) => ({ ...e, title: `Seans ${i + 2}: gece kaydı`, duration: 200 + i * 17, thumb: still(i % 8) }))
        setTimeout(() => emit({ type: 'collection-entries', url, entries: late }), 2500)
      }
      if (!url.includes('giris')) return ok(collectionOf(url))
      if (!accounts.some((a) => a.site === siteOf(url) && a.connected)) return { ok: false, error: { code: 'login_required', detail: 'login required' } }
      // Bir girdinin kapağı bulunamasın: kırık görsel yerine boşluk denenir.
      const list = collectionOf(url)
      return ok({ ...list, entries: list.entries.map((e, i) => (i === 1 ? { ...e, thumb: '/yok.jpg' } : e)) })
    },
    chooseEntries: async (id, choice) => {
      const row = downloads.find((d) => d.id === id)
      if (!row) return { ok: false, error: { code: 'unknown', detail: '' } }
      const all = collectionOf(row.url)
      const chosen = all.entries.filter((e) =>
        choice.entryIds ? choice.entryIds.includes(e.id) : !choice.sections || choice.sections.includes(e.section ?? 'videos'))
      downloads = downloads.filter((d) => d.id !== id)
      emit({ type: 'download-removed', ids: [id] })
      const group = { id: `g${Date.now()}`, title: all.title, kind: all.kind, url: row.url, folder: choice.folder ?? row.folder, total: chosen.length }
      const added = chosen.map((e, i): Download => {
        const item = makeDownload(i, {
          url: e.url, title: e.title, thumb: e.thumb, duration: e.duration, group, groupIndex: i + 1, preset: choice.preset ?? row.preset,
          status: i < settings.concurrent ? 'downloading' : 'queued', progress: i < settings.concurrent ? 0 : null,
          bytesTotal: 120 * MB, bytesDone: 0, media: undefined, filePath: undefined, createdAt: Date.now()
        })
        item.id = `c${Date.now()}-${i}`
        return item
      })
      downloads = [...downloads, ...added]
      added.forEach((item) => emit({ type: 'download', item }))
      return ok({ added: added.map((d) => d.id), duplicates: [], invalid: 0 })
    },
    schedule: async (ids, startAt) => each(ids, (d) => (d.status === 'queued' || d.status === 'analyzing' || d.status === 'paused' ? { status: 'queued', startAt: startAt ?? undefined } : null)),
    pause: async (ids) => each(ids, (d) => (d.status === 'downloading' || d.status === 'queued' ? { status: 'paused', speed: undefined, eta: undefined } : null)),
    resume: async (ids) => each(ids, (d) => (d.status === 'paused' ? { status: 'downloading' } : null)),
    retry: async (ids) => {
      each(ids, () => ({ status: 'analyzing', error: undefined, progress: null, missing: false }))
      downloads.filter((d) => ids.includes(d.id)).forEach((d) => void begin(d))
    },
    remove: async (ids) => {
      downloads = downloads.filter((d) => !ids.includes(d.id))
      emit({ type: 'download-removed', ids })
    },
    createShortcut: async (where) => {
      shortcuts = { startMenu: false, desktop: false, ...shortcuts, [where]: true }
      emit({ type: 'shortcuts', shortcuts })
      return ok(null)
    },
    openFile: async (id) =>
      downloads.find((d) => d.id === id)?.missing ? { ok: false, error: { code: 'file_missing', detail: '' } } : ok(null),
    showInFolder: async () => ok(null),
    startDrag: () => undefined,
    subscribe: async ({ url, preset, folder, sections, filter }) => {
      await wait(800)
      if (url.includes('watch?v=')) return { ok: false, error: { code: 'not_a_list', detail: '' } }
      if (url.includes('hata')) return { ok: false, error: { code: 'unsupported', detail: '' } }
      const item: Subscription = { id: `s${Date.now()}`, url, site: siteOf(url), title: 'Yeni kanal', kind: url.includes('@') ? 'channel' : 'playlist', sections, filter, skippedCount: filter ? 0 : undefined, thumb: still(3), preset: preset ?? settings.preset, folder: folder ?? settings.folder, enabled: true, downloadedCount: 0, checking: false, lastCheckedAt: Date.now() }
      subs = [item, ...subs]
      emit({ type: 'subscription', item })
      return ok(item)
    },
    updateSubscription: async (id, { filter, ...patch }) =>
      setSub(id, { ...patch, ...(filter !== undefined && { filter: filter ?? undefined, skippedCount: filter ? 4 : 0 }) }),
    unsubscribe: async (id) => {
      subs = subs.filter((s) => s.id !== id)
      emit({ type: 'subscription-removed', id })
    },
    checkSubscriptions: async (id) => {
      const ids = id ? [id] : subs.map((s) => s.id)
      ids.forEach((x) => setSub(x, { checking: true }))
      await wait(1500)
      ids.forEach((x) => setSub(x, { checking: false, lastCheckedAt: Date.now() }))
    },
    ...research,
    // ?frame=fail: önizleme karesi alınamaz.
    videoFrame: async (id, at) => (params.get('frame') === 'fail' ? { ok: false, error: { code: 'unknown', detail: '' } } : research.videoFrame(id, at)),
    // ?editfail=once: düzenleme bilgisi ilk açılışta alınamaz (geliştirme modu iki kez sorar), yeniden denemede gelir.
    editInfo: async (id) => (params.get('editfail') === 'once' && editFailed++ < 2 ? ({ ok: false, error: { code: 'unknown', detail: '' } }) : research.editInfo(id)),
    // ?draft=ms: taslak yanıtı gecikir; yanıttan önce durdurma denenir.
    captionDraft: async (id, clip) => {
      const reply = await research.captionDraft(id, clip)
      await wait(Number(params.get('draft') ?? 0))
      return reply
    },
    // Dolgu sesleri ve duraklamalar olan döküm.
    captionWords: async () => ok([
      ['Ormanda', 0, 0.5], ['tek', 0.6, 0.9], ['başıma', 1, 1.5], ['ııı', 1.7, 2.4], ['kulübe', 2.6, 3.1], ['kurdum.', 3.2, 3.9],
      ['Şey', 5.2, 5.6], ['bu', 6, 6.3], ['bu', 6.4, 6.7], ['ilk', 6.8, 7.1], ['gece', 7.2, 7.7], ['çok', 7.8, 8.1], ['soğuktu.', 8.2, 9],
      ['Um,', 110, 110.6], ['sabah', 111, 111.5], ['ateş', 111.6, 112], ['yaktım.', 112.1, 113]
    ].map(([text, start, end]) => ({ text: String(text), start: Number(start), end: Number(end) }))),
    openSite: async (site) => {
      await wait(1200)
      accounts = accounts.map((a) => (a.site === site ? { ...a, connected: true } : a))
      emit({ type: 'accounts', accounts })
    },
    disconnectAccount: async (site) => {
      accounts = accounts.map((a) => (a.site === site ? { ...a, connected: false } : a))
      emit({ type: 'accounts', accounts })
    },
    updateSettings: async (patch) => {
      settings = { ...settings, ...patch }
      return settings
    },
    pickFolder: async () => 'D:\\Videolar\\Arşiv',
    pickCookieFile: async () => 'D:\\cookies.txt',
    exportData: async () => ok('D:\\videofly.json'),
    importData: async () => ok({ added: ['x', 'y'], duplicates: [], invalid: 0, pausedSubscriptions: subs.slice(0, 2).map((s) => s.id) }),
    updateEngine: async () => {
      emit({ type: 'engine', engine: { ...engine, updating: true } })
      await wait(1500)
      emit({ type: 'engine', engine })
      return ok(engine)
    },
    checkAppUpdate: async () => {
      setUpdate({ state: 'checking' })
      await wait(900)
      setUpdate({ state: 'downloading', version, progress: 0.3 })
      void wait(900).then(() => setUpdate({ state: 'downloading', version, progress: 0.7 })).then(() => wait(900)).then(() => setUpdate(updates.ready!))
      return ok(appUpdate!)
    },
    installAppUpdate: async () => ok(null),
    diagnose: async () => {
      const bad = params.get('diag') !== 'ok'
      const results: Diagnostic[] = bad
        ? [
            { id: 'engine', status: 'warn', detail: '2026.06.01' },
            { id: 'folder', status: 'fail', code: 'file_access' },
            { id: 'disk', status: 'warn', detail: params.get('lang') === 'en' ? '1.2 GB free' : '1,2 GB boş' },
            { id: 'internet', status: 'ok' },
            { id: 'youtube', status: 'fail', code: 'bot_check' },
            { id: 'proxy', status: 'fail', code: 'network' },
            { id: 'update', status: 'ok', detail: '1.0.0' }
          ]
        : [
            { id: 'engine', status: 'ok', detail: '2026.12.11' },
            { id: 'folder', status: 'ok' },
            { id: 'disk', status: 'ok', detail: params.get('lang') === 'en' ? '212 GB free' : '212 GB boş' },
            { id: 'internet', status: 'ok' },
            { id: 'youtube', status: 'ok' },
            { id: 'update', status: 'ok', detail: '1.0.0' }
          ]
      for (const result of results) {
        await wait(350)
        emit({ type: 'diagnostic', result })
      }
      return results
    },
    saveReport: async () => ok('D:\\videofly-rapor.txt'),
    copyReport: async () => ok(null),
    clearLogs: async () => ok(null),
    openLogs: async () => undefined,
    openExternal: async () => undefined,
    readClipboard: async () => (name === 'empty' ? '' : 'https://www.youtube.com/watch?v=pano'),
    copyText: async () => undefined,
    window: async () => undefined
  }
}
