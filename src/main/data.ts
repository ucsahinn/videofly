import { randomBytes } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import type { ImportResult, AppEvent, Group, Idea, SavedChannel } from '@shared/types'
import { toSteps } from './edits'
import { replaceFile } from './lib/replace-file'
import { EngineError } from './engine/errors'
import type { Ideas } from './ideas'
import { toSections } from './lib/lists'
import { withoutCredentials } from './lib/proxy'
import { extractUrls, isLocalHost, normalizeUrl, parseHttpUrl, siteOf } from './lib/urls'
import type { Queue } from './queue'
import type { SavedChannels } from './saved-channels'
import { absolutePath, isObject, toClip, toCount, toFilter, toPreset } from './settings'
import { migrateSub, toFileTitle, toPublic, toPublicSub, toWatched, type Expand, type Naming, type Store, type StoredDownload, type StoredSubscription } from './store'

const str = (v: unknown, max = 500): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const array = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : [])

/** Yedekten kendiliğinden değişmemesi gereken ayarlar: ağ, dosya konumu, oturum ve Windows başlangıcı. */
const PROTECTED = ['proxy', 'folder', 'cookieSource', 'cookieFile', 'launchAtLogin', 'watchClipboard', 'autoDownloadClipboard', 'autoUpdateEngine', 'autoUpdateApp', 'keepHistory']

export async function exportData(store: Store, kind: 'links' | 'backup', file: string, ideas: Idea[] = [], channels: SavedChannel[] = []): Promise<void> {
  const { downloads, subscriptions, settings, watched } = store.state
  const content = kind === 'links'
    ? downloads.map((d) => d.url).join('\r\n')
    : JSON.stringify({
        videofly: 1,
        settings: { ...settings, cookieFile: '', proxy: withoutCredentials(settings.proxy) },
        subscriptions: subscriptions.map((s) => ({ ...toPublicSub(s), seen: s.seen })),
        watched: watched.map(({ id, title, addedAt }) => ({ id, title, addedAt })),
        // Görsel adresi kimlikten yeniden kurulur.
        ideas: ideas.map(({ thumb: _thumb, ...idea }) => idea),
        savedChannels: channels.map(({ thumb: _thumb, ...channel }) => channel),
        // Albüm, numara ve çözülecek liste bilgisi geri yüklemede kaybolmasın.
        downloads: downloads.map((d) => ({ ...toPublic(d), naming: d.naming, expand: d.expand, then: d.status === 'done' ? undefined : d.then }))
      })
  await replaceFile(file, content)
}

export interface ImportDeps {
  store: Store
  queue: Queue
  emit: (event: AppEvent) => void
  updateSettings: (patch: unknown) => unknown
  ideas?: Pick<Ideas, 'import'>
  savedChannels?: Pick<SavedChannels, 'import'>
}

const key = (d: Pick<StoredDownload, 'url' | 'preset' | 'clip'>) => `${d.url}|${d.preset.kind}|${d.clip?.start ?? ''}-${d.clip?.end ?? ''}`

type Folder = (v: unknown) => string

/** Yedekteki bağlantı yalnız dış bir siteyi gösterebilir: yerel ağ adresleri alınmaz. */
function remoteUrl(value: string): boolean {
  const url = parseHttpUrl(value)
  return !!url && !isLocalHost(url.hostname)
}

function toGroup(v: unknown, folderFrom: Folder): Group | undefined {
  if (!isObject(v)) return undefined
  const id = str(v.id, 40)
  const url = str(v.url, 2000)
  if (!id || !/^[\w-]+$/.test(id) || !url || !remoteUrl(url)) return undefined
  return {
    id, url, title: str(v.title) ?? url, kind: v.kind === 'channel' ? 'channel' : 'playlist',
    folder: folderFrom(v.folder), total: num(v.total) ?? 1
  }
}

function toNaming(v: unknown): Naming | undefined {
  if (!isObject(v)) return undefined
  const a = isObject(v.album) ? v.album : undefined
  const prefix = str(v.prefix, 8)
  const album = a && str(a.title) !== undefined
    ? { title: str(a.title)!, track: num(a.track) ?? 1, total: num(a.total) ?? 1, artist: str(a.artist) }
    : undefined
  return prefix || album ? { prefix: prefix && /^\d+$/.test(prefix) ? prefix : undefined, album } : undefined
}

function toExpand(v: unknown, folderFrom: Folder): Expand | undefined {
  return isObject(v) ? { folder: folderFrom(v.folder), numbered: v.numbered === true, asAlbum: v.asAlbum === true } : undefined
}

/** İçe aktarılan dosya da güvenilmeyen girdidir; her alan yeniden doğrulanır. */
export async function importData({ store, queue, emit, updateSettings, ideas, savedChannels }: ImportDeps, file: string): Promise<ImportResult> {
  if ((await stat(file)).size > 50_000_000) throw new Error('Dosya çok büyük')
  const text = await readFile(file, 'utf8')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  const backup = isObject(data) && data.videofly === 1
  // Bozuk ya da yabancı bir "yedek" bağlantı listesi sayılıp indirme başlatmasın.
  if (!backup && extname(file).toLowerCase() !== '.txt') throw new EngineError('unsupported', 'Videofly yedeği değil')
  if (!isObject(data) || !backup) {
    const { urls, invalid } = extractUrls(text)
    // Başkasının listesi yerel ağdaki bir cihaza istek gönderemez.
    const remote = urls.filter((url) => remoteUrl(url))
    const result = remote.length ? await queue.add({ text: remote.join('\n') }) : { added: [], duplicates: [], invalid: 0 }
    return { ...result, invalid: result.invalid + invalid + urls.length - remote.length, pausedSubscriptions: [] }
  }

  if (isObject(data.settings)) {
    updateSettings(Object.fromEntries(Object.entries(data.settings).filter(([name]) => !PROTECTED.includes(name))))
  }
  const { state } = store
  // Ağ paylaşımı yolu yedekten kabul edilmez (yazmak bile Windows kimliğini karşıya gönderir).
  const folderFrom = (v: unknown) =>
    absolutePath(v) && (!/^[\\/]{2}/.test(v) || resolve(v).startsWith(resolve(state.settings.folder) + sep)) ? v : state.settings.folder

  const subscriptionIds = new Map<unknown, string>()
  const groupIds = new Map<string, string>()
  const pausedSubscriptions: string[] = []
  for (const raw of array(data.subscriptions)) {
    const url = str(raw.url, 2000)
    if (!url || !remoteUrl(url)) continue
    let sub: StoredSubscription | undefined = state.subscriptions.find((s) => s.url === url)
    if (!sub) {
      sub = migrateSub({
        id: randomBytes(5).toString('hex'), url, site: siteOf(url), title: str(raw.title) ?? url,
        preset: toPreset(raw.preset, state.settings.preset), folder: folderFrom(raw.folder),
        // Başkasından alınan yedek kendiliğinden indirme başlatamaz: açmak kullanıcıya sorulur.
        enabled: false, checking: false, downloadedCount: num(raw.downloadedCount) ?? 0,
        // Kırpılmaz: unutulan her kimlik sonraki denetimde yeniden indirilir.
        seen: Array.isArray(raw.seen) ? raw.seen.filter((v): v is string => typeof v === 'string') : [],
        kind: raw.kind as StoredSubscription['kind'], sections: toSections(raw.sections),
        filter: toFilter(raw.filter), skippedCount: toCount(raw.skippedCount)
      })
      // Görülenler listesi boşsa bütün liste yeni sanılıp iner: ilk denetim yalnız işaretler.
      if (!sub.seen.length) sub.primeAll = true
      state.subscriptions.push(sub)
      if (raw.enabled !== false) pausedSubscriptions.push(sub.id)
      emit({ type: 'subscription', item: toPublicSub(sub) })
    }
    // Kimliksiz kayıt eşlenmez: yoksa takipsiz bütün indirmeler ona bağlanırdı.
    if (typeof raw.id !== 'string') continue
    subscriptionIds.set(raw.id, sub.id)
    groupIds.set(`sub-${raw.id}`, `sub-${sub.id}`)
  }

  // Var olanlar önde kalır: sınır aşılırsa yedekten gelen fazlalık düşer.
  const known = new Set(state.watched.map((w) => w.id))
  const merged = toWatched([...state.watched, ...array(data.watched).map((w) => ({ id: w.id, title: w.title, addedAt: w.addedAt }))])
  // Var olan kayıtların nesneleri korunur: süren denetim sonucunu onlara yazar.
  for (const w of merged) {
    if (known.has(w.id)) continue
    state.watched.push(w)
    emit({ type: 'watched', item: { ...w, checking: false, videos: [] } })
  }

  const result: ImportResult = { added: [], duplicates: [], invalid: 0, pausedSubscriptions }
  // Yalnız önceden var olanlarla karşılaştırılır; yedeğin kendi içindeki kopyalar korunur.
  const existing = new Map(state.downloads.map((d) => [key(d), d.id]))
  const restored: StoredDownload[] = []
  for (const raw of array(data.downloads)) {
    const rawUrl = str(raw.url, 2000)
    if (!rawUrl || !remoteUrl(rawUrl)) {
      result.invalid++
      continue
    }
    const { url } = normalizeUrl(rawUrl)
    const preset = toPreset(raw.preset, state.settings.preset)
    const clip = toClip(raw.clip)
    const existingId = existing.get(key({ url, preset, clip }))
    if (existingId) {
      result.duplicates.push({ url, existingId })
      continue
    }
    // Dosya yolu taşınmaz ki silme/açma dışarıdan yönlendirilemesin.
    const done = raw.status === 'done'
    const group = toGroup(raw.group, folderFrom)
    // Takip grubu, takibin yeni kimliğini izler.
    if (group) group.id = groupIds.get(group.id) ?? group.id
    const item: StoredDownload = {
      id: randomBytes(5).toString('hex'), url, site: siteOf(url), title: str(raw.title) ?? url,
      author: str(raw.author), duration: num(raw.duration), status: done ? 'done' : 'paused', missing: done || undefined, preset, clip,
      progress: done ? 1 : null, folder: folderFrom(raw.folder), subscriptionId: subscriptionIds.get(raw.subscriptionId),
      createdAt: num(raw.createdAt) ?? Date.now(), finishedAt: num(raw.finishedAt),
      group, groupIndex: group ? num(raw.groupIndex) : undefined, naming: toNaming(raw.naming), expand: toExpand(raw.expand, folderFrom),
      then: done ? undefined : toSteps(raw.then), fileTitle: done ? undefined : toFileTitle(raw.fileTitle), collectionTitle: group?.title
    }
    restored.push(item)
    result.added.push(item.id)
  }
  queue.restore(restored)
  ideas?.import(data.ideas)
  savedChannels?.import(data.savedChannels)
  store.save()
  return result
}
