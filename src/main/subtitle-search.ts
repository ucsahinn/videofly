/** İnmiş dosyaların altyazılarında arama: yandaki dosyalar ve gömülü metin akışları (bir kez çıkarılıp saklanır). */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fold } from '@shared/insights'
import type { Result, SubtitleHit } from '@shared/types'
import { FORMAT_GUARD } from './engine/args'
import { SRT_LIMIT } from './engine/clip'
import { decodeText, findSidecars, INVISIBLE, plainSrt, probeSource } from './engine/edit'
import { toFailure } from './engine/errors'
import type { Engines } from './engine/paths'
import { run } from './engine/run'
import { MEDIA_EXTENSIONS } from './lib/filenames'

const HIT_LIMIT = 200
const QUERY_MIN = 2
const STREAM_LIMIT = 8
const TEXT_LIMIT = 300
/** Yalnız bu özelliğin yazdığı dosyalar silinir. */
const CACHED = /^[0-9a-f]{40}\./

export interface SubtitleSearchDeps {
  items: () => { id: string; title: string; status: string; filePath?: string; createdAt: number; finishedAt?: number }[]
  engines: Pick<Engines, 'paths' | 'env'>
  cache: string
  language: () => 'tr' | 'en'
  log: (message: string) => void
}

export interface Cue { start: number; text: string }

const TIMING = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->/
const ASS = /^Dialogue:[^,]*,\s*(\d+):(\d{2}):(\d{2})[.](\d{1,3}),(?:[^,]*,){7}(.*)$/
const seconds = (h: string | undefined, m: string, s: string, f: string): number => Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(`0.${f}`)

const clean = (line: string): string =>
  plainSrt(line.replace(/<[\d:.]+>/g, '').replace(INVISIBLE, ''))
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

/** Kayan otomatik altyazı aynı satırı yineler: her satır ilk görüldüğü anla bir kez kalır. */
function collapse(blocks: { start: number; lines: string[] }[]): Cue[] {
  const cues: Cue[] = []
  let previous = new Set<string>()
  for (const { start, lines } of blocks) {
    const fresh = lines.filter((l) => !previous.has(l))
    if (lines.length) previous = new Set(lines)
    const text = fresh.join(' ')
    if (!text) continue
    const last = cues.at(-1)
    // Sözcük sözcük uzayan satır yeni satır değildir.
    if (last && text.startsWith(`${last.text} `)) {
      last.text = text
    } else cues.push({ start, text })
  }
  return cues
}

/** SRT, VTT ve ASS metni. */
export function parseCues(source: string, ext: string): Cue[] {
  const rows = source.split(/\r?\n/)
  if (ext === '.ass') {
    const blocks = rows.flatMap((row) => {
      const m = ASS.exec(row)
      return m ? [{ start: seconds(m[1], m[2]!, m[3]!, m[4]!), lines: m[5]!.split(/\\[Nn]/).map(clean).filter(Boolean) }] : []
    })
    return collapse(blocks.sort((a, b) => a.start - b.start))
  }
  const blocks: { start: number; lines: string[] }[] = []
  let block: (typeof blocks)[number] | undefined
  for (const row of rows) {
    const m = TIMING.exec(row)
    if (m) blocks.push((block = { start: seconds(m[1], m[2]!, m[3]!, m[4]!), lines: [] }))
    else if (row === '') block = undefined
    else if (block) {
      const line = clean(row)
      if (line) block.lines.push(line)
    }
  }
  return collapse(blocks)
}

export class SubtitleSearch {
  private current?: AbortController

  constructor(private readonly deps: SubtitleSearchDeps) {}

  stop(): void {
    this.current?.abort()
    this.current = undefined
  }

  async search(query: string): Promise<Result<SubtitleHit[]>> {
    this.stop()
    const needle = fold(String(query).trim().slice(0, 200))
    if (needle.length < QUERY_MIN) return { ok: true, value: [] }
    const controller = (this.current = new AbortController())
    const { signal } = controller
    const aborted = { ok: false, error: { code: 'unknown', detail: 'aborted' } } as const
    try {
      const files = await this.files()
      if (signal.aborted) return aborted
      await this.sweep(new Set(files.map((f) => f.key)))
      const hits: SubtitleHit[] = []
      for (const file of files) {
        if (hits.length >= HIT_LIMIT) break
        const cues = [...(await this.sidecars(file.path)), ...(await this.embedded(file.path, file.key, signal))]
        if (signal.aborted) return aborted
        const seen = new Set<string>()
        for (const cue of cues.sort((a, b) => a.start - b.start)) {
          const folded = fold(cue.text)
          if (!folded.includes(needle)) continue
          const id = `${Math.round(cue.start)}|${folded}`
          if (seen.has(id)) continue
          seen.add(id)
          hits.push({ downloadId: file.id, title: file.title, start: cue.start, text: cue.text.slice(0, TEXT_LIMIT) })
          if (hits.length >= HIT_LIMIT) break
        }
      }
      return { ok: true, value: hits }
    } catch (e) {
      return signal.aborted ? aborted : { ok: false, error: toFailure(e) }
    } finally {
      if (this.current === controller) this.current = undefined
    }
  }

  /** Bitmiş ve yerinde duran indirmeler, en yeni önde. */
  private async files(): Promise<{ id: string; title: string; path: string; key: string }[]> {
    const items = this.deps.items()
      .filter((i) => i.status === 'done' && i.filePath && MEDIA_EXTENSIONS.includes(extname(i.filePath).toLowerCase()))
      .sort((a, b) => (b.finishedAt ?? b.createdAt) - (a.finishedAt ?? a.createdAt))
    const found = []
    for (const { id, title, filePath } of items) {
      const info = await stat(filePath!).catch(() => undefined)
      if (!info?.isFile()) continue
      const key = createHash('sha1').update(`${filePath}|${info.size}|${info.mtimeMs}`).digest('hex')
      found.push({ id, title, path: filePath!, key })
    }
    return found
  }

  /** Silinen ya da değişen dosyaların eski kayıtları ve yarıda kalan çıkarmalar. */
  private async sweep(keys: Set<string>): Promise<void> {
    const names = await readdir(this.deps.cache).catch(() => [] as string[])
    for (const name of names) {
      if (CACHED.test(name) && !(name.endsWith('.json') && keys.has(name.slice(0, 40)))) await rm(join(this.deps.cache, name), { force: true }).catch(() => undefined)
    }
  }

  private async sidecars(file: string): Promise<Cue[]> {
    const language = this.deps.language()
    const cues: Cue[] = []
    for (const { path } of findSidecars(file, language)) {
      try {
        if ((await stat(path)).size > SRT_LIMIT) continue
        cues.push(...parseCues(decodeText(await readFile(path), language), extname(path).toLowerCase()))
      } catch {
        // Okunamayan altyazı aramayı durdurmaz.
      }
    }
    return cues
  }

  private async embedded(file: string, key: string, signal: AbortSignal): Promise<Cue[]> {
    const cache = join(this.deps.cache, `${key}.json`)
    try {
      const saved: unknown = JSON.parse(await readFile(cache, 'utf8'))
      if (Array.isArray(saved)) return saved as Cue[]
    } catch {
      // Henüz çıkarılmamış.
    }
    if (signal.aborted) return []
    const parts: string[] = []
    try {
      const paths = this.deps.engines.paths()
      const options = { env: this.deps.engines.env(), signal }
      const streams = (await probeSource(paths, file, options)).subtitles.slice(0, STREAM_LIMIT)
      await mkdir(this.deps.cache, { recursive: true })
      const stem = `${key}.${randomUUID().slice(0, 8)}`
      parts.push(...streams.map((_, i) => join(this.deps.cache, `${stem}.${i}.srt`)))
      if (streams.length) {
        const outputs = streams.flatMap((s, i) => ['-map', `0:s:${s.index}`, '-c:s', 'srt', '-fs', String(SRT_LIMIT), parts[i]!])
        const result = await run(paths.ffmpeg, ['-y', '-v', 'error', ...FORMAT_GUARD, '-i', file, ...outputs], { ...options, timeoutMs: 120_000 })
        if (signal.aborted) return []
        if (result.code !== 0) throw new Error(result.stderr.slice(-300))
      }
      const cues: Cue[] = []
      for (const part of parts) cues.push(...parseCues(await readFile(part, 'utf8'), '.srt'))
      // Altyazısız dosya da kaydedilir ki her aramada yeniden incelenmesin.
      await writeFile(`${cache}.tmp`, JSON.stringify(cues), 'utf8')
      await rename(`${cache}.tmp`, cache)
      return cues
    } catch (e) {
      if (!signal.aborted) this.deps.log(`altyazı okunamadı: ${toFailure(e).detail}`)
      return []
    } finally {
      for (const part of parts) await rm(part, { force: true }).catch(() => undefined)
    }
  }
}
