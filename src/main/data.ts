import { randomBytes } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import type { AddResult, AppEvent } from '@shared/types'
import { withoutCredentials } from './lib/proxy'
import { normalizeUrl, parseHttpUrl, siteOf } from './lib/urls'
import type { Queue } from './queue'
import { absolutePath, isObject, toClip, toPreset } from './settings'
import { toPublic, toPublicSub, type Store, type StoredDownload, type StoredSubscription } from './store'

const str = (v: unknown, max = 500): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const array = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : [])

/** Yedekten kendiliğinden değişmemesi gereken ayarlar: ağ, dosya konumu, oturum ve Windows başlangıcı. */
const PROTECTED = ['proxy', 'folder', 'cookieSource', 'cookieFile', 'launchAtLogin']

export async function exportData(store: Store, kind: 'links' | 'backup', file: string): Promise<void> {
  const { downloads, subscriptions, settings } = store.state
  const content = kind === 'links'
    ? downloads.map((d) => d.url).join('\r\n')
    : JSON.stringify({
        videofly: 1,
        settings: { ...settings, cookieFile: '', proxy: withoutCredentials(settings.proxy) },
        subscriptions: subscriptions.map((s) => ({ ...toPublicSub(s), seen: s.seen })),
        downloads: downloads.map(toPublic)
      })
  await writeFile(file, content, 'utf8')
}

export interface ImportDeps {
  store: Store
  queue: Queue
  emit: (event: AppEvent) => void
  updateSettings: (patch: unknown) => unknown
}

const key = (d: Pick<StoredDownload, 'url' | 'preset' | 'clip'>) => `${d.url}|${d.preset.kind}|${d.clip?.start ?? ''}-${d.clip?.end ?? ''}`

/** İçe aktarılan dosya da güvenilmeyen girdidir; her alan yeniden doğrulanır. */
export async function importData({ store, queue, emit, updateSettings }: ImportDeps, file: string): Promise<AddResult> {
  if ((await stat(file)).size > 50_000_000) throw new Error('Dosya çok büyük')
  const text = await readFile(file, 'utf8')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  if (!isObject(data) || data.videofly !== 1) return queue.add({ text })

  if (isObject(data.settings)) {
    updateSettings(Object.fromEntries(Object.entries(data.settings).filter(([name]) => !PROTECTED.includes(name))))
  }
  const { state } = store
  // Ağ paylaşımı yolu yedekten kabul edilmez (yazmak bile Windows kimliğini karşıya gönderir).
  const folderFrom = (v: unknown) =>
    absolutePath(v) && (!/^[\\/]{2}/.test(v) || resolve(v).startsWith(resolve(state.settings.folder) + sep)) ? v : state.settings.folder

  const subscriptionIds = new Map<unknown, string>()
  for (const raw of array(data.subscriptions)) {
    const url = str(raw.url, 2000)
    if (!url || !parseHttpUrl(url)) continue
    let sub = state.subscriptions.find((s) => s.url === url)
    if (!sub) {
      sub = {
        id: randomBytes(5).toString('hex'), url, site: siteOf(url), title: str(raw.title) ?? url,
        preset: toPreset(raw.preset, state.settings.preset), folder: folderFrom(raw.folder),
        enabled: raw.enabled !== false, checking: false, downloadedCount: num(raw.downloadedCount) ?? 0,
        // Kırpılmaz: unutulan her kimlik sonraki denetimde yeniden indirilir.
        seen: Array.isArray(raw.seen) ? raw.seen.filter((v): v is string => typeof v === 'string') : []
      } satisfies StoredSubscription
      state.subscriptions.push(sub)
      emit({ type: 'subscription', item: toPublicSub(sub) })
    }
    subscriptionIds.set(raw.id, sub.id)
  }

  const result: AddResult = { added: [], duplicates: [], invalid: 0 }
  // Yalnız önceden var olanlarla karşılaştırılır; yedeğin kendi içindeki kopyalar korunur.
  const existing = new Map(state.downloads.map((d) => [key(d), d.id]))
  const restored: StoredDownload[] = []
  for (const raw of array(data.downloads)) {
    const rawUrl = str(raw.url, 2000)
    if (!rawUrl || !parseHttpUrl(rawUrl)) {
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
    const item: StoredDownload = {
      id: randomBytes(5).toString('hex'), url, site: siteOf(url), title: str(raw.title) ?? url,
      author: str(raw.author), duration: num(raw.duration), status: done ? 'done' : 'paused', preset, clip,
      progress: done ? 1 : null, folder: folderFrom(raw.folder), subscriptionId: subscriptionIds.get(raw.subscriptionId),
      createdAt: num(raw.createdAt) ?? Date.now(), finishedAt: num(raw.finishedAt)
    }
    restored.push(item)
    result.added.push(item.id)
  }
  queue.restore(restored)
  store.save()
  return result
}
