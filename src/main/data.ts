import { randomBytes } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import type { AddResult } from '@shared/types'
import { normalizeUrl, parseHttpUrl, siteOf } from './lib/urls'
import type { Queue } from './queue'
import { absolutePath, applySettings, isObject, toPreset } from './settings'
import { toPublic, toPublicSub, type Store, type StoredDownload, type StoredSubscription } from './store'

const str = (v: unknown, max = 500): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const array = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject).slice(0, 5000) : [])

export async function exportData(store: Store, kind: 'links' | 'backup', file: string): Promise<void> {
  const { downloads, subscriptions, settings } = store.state
  const content = kind === 'links'
    ? downloads.map((d) => d.url).join('\r\n')
    : JSON.stringify({
        videofly: 1,
        settings: { ...settings, cookieFile: '' },
        subscriptions: subscriptions.map((s) => ({ ...toPublicSub(s), seen: s.seen })),
        downloads: downloads.map(toPublic)
      }, null, 2)
  await writeFile(file, content, 'utf8')
}

/** İçe aktarılan dosya da güvenilmeyen girdidir; her alan yeniden doğrulanır. */
export async function importData(store: Store, queue: Queue, file: string): Promise<AddResult> {
  if ((await stat(file)).size > 20_000_000) throw new Error('Dosya çok büyük')
  const text = await readFile(file, 'utf8')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    data = null
  }
  if (!isObject(data) || data.videofly !== 1) return queue.add({ text })

  const state = store.state
  state.settings = applySettings(state.settings, data.settings)

  for (const raw of array(data.subscriptions)) {
    const url = str(raw.url, 2000)
    if (!url || !parseHttpUrl(url) || state.subscriptions.some((s) => s.url === url)) continue
    const sub: StoredSubscription = {
      id: randomBytes(5).toString('hex'), url, site: siteOf(url), title: str(raw.title) ?? url,
      preset: toPreset(raw.preset, state.settings.preset),
      folder: absolutePath(raw.folder) ? raw.folder : state.settings.folder,
      enabled: raw.enabled !== false, checking: false, downloadedCount: num(raw.downloadedCount) ?? 0,
      seen: Array.isArray(raw.seen) ? raw.seen.filter((v): v is string => typeof v === 'string').slice(0, 2000) : []
    }
    state.subscriptions.push(sub)
  }

  const result: AddResult = { added: [], duplicates: [], invalid: 0 }
  const pending: string[] = []
  for (const raw of array(data.downloads)) {
    const rawUrl = str(raw.url, 2000)
    if (!rawUrl || !parseHttpUrl(rawUrl)) {
      result.invalid++
      continue
    }
    const { url } = normalizeUrl(rawUrl)
    const preset = toPreset(raw.preset, state.settings.preset)
    const existing = state.downloads.find((d) => d.url === url && d.preset.kind === preset.kind)
    if (existing) {
      result.duplicates.push({ url, existingId: existing.id })
    } else if (raw.status === 'done' && absolutePath(raw.folder)) {
      // Geçmiş kaydı yeniden indirilmez; dosya yolu taşınmaz ki silme/açma dışarıdan yönlendirilemesin.
      const item: StoredDownload = {
        id: randomBytes(5).toString('hex'), url, site: siteOf(url), title: str(raw.title) ?? url,
        author: str(raw.author), duration: num(raw.duration), status: 'done', preset, progress: 1,
        folder: raw.folder, createdAt: num(raw.createdAt) ?? Date.now(), finishedAt: num(raw.finishedAt)
      }
      state.downloads.push(item)
      result.added.push(item.id)
    } else {
      pending.push(url)
    }
  }
  store.save()
  if (pending.length) {
    const added = queue.add({ text: pending.join('\n') })
    result.added.push(...added.added)
    result.duplicates.push(...added.duplicates)
  }
  return result
}
