/**
 * Kesitin FFmpeg/yt-dlp'nin yapmadığı kısmı: altyazı ve bölümler kesilip kaydırılır,
 * yalnız sesli kesitte baştaki fazlalık atılır. Hedef: bütün akışlar 0'da başlar.
 */
import { readdirSync } from 'node:fs'
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { Clip, Preset } from '@shared/types'
import { FORMAT_GUARD, type EnginePaths } from './args'
import { EngineError, mapError } from './errors'
import { run } from './run'

const TIME = /(\d{1,4}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,4}):(\d{2}):(\d{2})[,.](\d{3})/

/** Altyazı site denetimindedir: bundan büyüğü okunmaz. */
export const SRT_LIMIT = 20 * 1024 * 1024

const millis = (h: string, m: string, s: string, ms: string): number => ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 + Number(ms)

function stamp(ms: number): string {
  const pad = (n: number, width = 2): string => String(n).padStart(width, '0')
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`
}

/** SRT'yi [start, end) aralığına kırpar ve 0'a kaydırır; hiç satır kalmazsa boş döner. */
export function cutSrt(text: string, start: number, end: number): string {
  const from = Math.round(start * 1000)
  const to = Math.round(end * 1000)
  const cues = new Map<string, string>()
  for (const block of text.replace(/^\uFEFF/, '').split(/\r?\n[ \t]*\r?\n/)) {
    // Bozuk kaynaklar (TED) boş satır koymadan ikinci bir zaman satırı yazar: metin sayılırsa FFmpeg
    // onu kesilmemiş zamanıyla ayrı altyazı olarak okur. Her zaman satırı yeni altyazıdır.
    const found: { time: RegExpExecArray; body: string[] }[] = []
    for (const line of block.split(/\r?\n/)) {
      const time = TIME.exec(line)
      if (time) found.push({ time, body: [] })
      else found.at(-1)?.body.push(line)
    }
    for (const { time: t, body } of found) {
      const a = Math.max(from, millis(t[1]!, t[2]!, t[3]!, t[4]!))
      const b = Math.min(to, millis(t[5]!, t[6]!, t[7]!, t[8]!))
      const words = body.join('\n').trim()
      if (b > a && words) cues.set(`${a} ${b} ${words}`, `${stamp(a - from)} --> ${stamp(b - from)}\n${words}\n`)
    }
  }
  return [...cues.values()].map((cue, i) => `${i + 1}\n${cue}`).join('\n')
}

export interface Chapter { start: number; end: number; title: string }

export function cutChapters(chapters: Chapter[], start: number, end: number): Chapter[] {
  return chapters
    .map((c) => ({ title: c.title, start: Math.max(start, c.start) - start, end: Math.min(end, c.end) - start }))
    // Kare yuvarlamasından doğan saniyelik kırıntılar bölüm sayılmaz.
    .filter((c) => c.end - c.start >= 0.5)
}

export function ffmetadata(chapters: Chapter[]): string {
  const escape = (s: string): string => s.replace(/[=;#\\\n]/g, (c) => `\\${c}`)
  return [
    ';FFMETADATA1',
    ...chapters.flatMap((c) => ['[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(c.start * 1000)}`, `END=${Math.round(c.end * 1000)}`, `title=${escape(c.title)}`])
  ].join('\n') + '\n'
}

const ISO3: Record<string, string> = {
  ar: 'ara', az: 'aze', bg: 'bul', bn: 'ben', ca: 'cat', cs: 'ces', da: 'dan', de: 'deu', el: 'ell', en: 'eng', es: 'spa', et: 'est',
  fa: 'fas', fi: 'fin', fr: 'fra', he: 'heb', hi: 'hin', hr: 'hrv', hu: 'hun', id: 'ind', it: 'ita', ja: 'jpn', ka: 'kat', kk: 'kaz',
  ko: 'kor', lt: 'lit', lv: 'lav', ms: 'msa', nl: 'nld', no: 'nor', pl: 'pol', pt: 'por', ro: 'ron', ru: 'rus', sk: 'slk', sl: 'slv',
  sr: 'srp', sv: 'swe', ta: 'tam', th: 'tha', tr: 'tur', uk: 'ukr', ur: 'urd', uz: 'uzb', vi: 'vie', zh: 'zho'
}

/** "en-US" -> "eng". */
export function subtitleLanguage(tag: string): string {
  const primary = tag.split('-')[0]!.toLowerCase()
  return ISO3[primary] ?? primary
}

interface Picture { width: number; height: number; codec: string }

interface Info { duration: number; chapters: Chapter[]; cover?: Picture; tags: Record<string, string> }

/** Ogg kapağı akış değil, FLAC resim bloğu olarak etikette taşınır. */
export function pictureBlock(data: Buffer, { width, height, codec }: Picture): string {
  const number = (n: number): Buffer => {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(n)
    return b
  }
  const mime = Buffer.from(codec === 'png' ? 'image/png' : 'image/jpeg')
  return Buffer.concat([
    number(3), number(mime.length), mime, number(0), number(width), number(height), number(24), number(0), number(data.length), data
  ]).toString('base64')
}

async function inspect(paths: EnginePaths, file: string, signal: AbortSignal): Promise<Info> {
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', ...FORMAT_GUARD, file]
  const result = await run(paths.ffprobe, args, { signal, capture: true, timeoutMs: 60_000 })
  if (result.code !== 0) throw new EngineError('unknown', result.stderr.trim().slice(-300))
  const data = JSON.parse(result.stdout) as {
    format?: { duration?: string }
    streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; tags?: Record<string, string>; disposition?: { attached_pic?: number } }[]
    chapters?: { start_time?: string; end_time?: string; tags?: { title?: string } }[]
  }
  const cover = data.streams?.find((s) => s.disposition?.attached_pic)
  return {
    tags: data.streams?.find((s) => s.codec_type === 'audio')?.tags ?? {},
    duration: Number(data.format?.duration) || 0,
    cover: cover && { width: cover.width ?? 0, height: cover.height ?? 0, codec: cover.codec_name ?? 'mjpeg' },
    chapters: (data.chapters ?? []).map((c) => ({ start: Number(c.start_time), end: Number(c.end_time), title: c.tags?.title ?? '' }))
  }
}

async function remux(paths: EnginePaths, file: string, args: string[], signal: AbortSignal): Promise<void> {
  const temp = `${file.slice(0, -extname(file).length)}.cut${extname(file)}`
  const result = await run(paths.ffmpeg, ['-y', '-v', 'error', ...args, temp], { signal })
  if (result.code !== 0) {
    await rm(temp, { force: true })
    const failure = mapError(result.stderr)
    throw new EngineError(failure.code, failure.detail)
  }
  await rm(file, { force: true })
  await rename(temp, file)
}

export async function finishClip(paths: EnginePaths, file: string, clip: Clip, preset: Preset, signal: AbortSignal): Promise<void> {
  const dir = dirname(file)
  const stem = basename(file, extname(file))
  const info = await inspect(paths, file, signal)

  const subs: { path: string; lang: string }[] = []
  if (preset.kind === 'video' && preset.subtitles.enabled) {
    for (const name of readdirSync(dir)) {
      if (!name.startsWith(`${stem}.`) || extname(name).toLowerCase() !== '.srt') continue
      const path = join(dir, name)
      const cut = (await stat(path)).size > SRT_LIMIT ? '' : cutSrt(await readFile(path, 'utf8'), clip.start, clip.end)
      if (!cut) {
        await rm(path, { force: true })
        continue
      }
      await writeFile(path, cut, 'utf8')
      subs.push({ path, lang: name.slice(stem.length + 1, -4) })
    }
  }

  const chapters = preset.embedMetadata && info.chapters.length ? cutChapters(info.chapters, clip.start, clip.end) : undefined
  const chapterFile = join(dir, `${stem}.chapters.txt`)
  if (chapters) await writeFile(chapterFile, ffmetadata(chapters), 'utf8')

  // Ses kopyalanarak kesildiyse dosya istenenden önceki dizin noktasından başlar.
  const excess = preset.kind === 'audio' ? info.duration - (clip.end - clip.start) : 0
  const lead = excess > 0.1 ? excess : 0
  const embed = preset.subtitles.embed ? subs : []
  if (!lead && !chapters && !embed.length) return

  const input = (path: string): string[] => [...FORMAT_GUARD, '-i', path]
  const inputs = lead ? ['-ss', lead.toFixed(3), ...input(file)] : input(file)
  // Ogg kapsayıcısı görsel akışı kabul etmez: yalnız ses kopyalanır, kapak etikete geri yazılır.
  const ogg = /\.(opus|ogg|oga)$/i.test(file)
  let next = 1
  // Kapak görselinin zamanı 0'dır; atlanmayan ikinci bir girdiden alınır.
  const cover = !ogg && lead && info.cover ? next++ : undefined
  if (cover !== undefined) inputs.push(...input(file))
  const chapterInput = chapters ? next++ : undefined
  if (chapterInput !== undefined) inputs.push(...input(chapterFile))
  const tagFile = join(dir, `${stem}.tags.txt`)
  let tagInput: number | undefined
  if (ogg && info.cover) {
    const image = join(dir, `${stem}.cover${info.cover.codec === 'png' ? '.png' : '.jpg'}`)
    const taken = await run(paths.ffmpeg, ['-y', '-v', 'error', ...input(file), '-map', '0:v:0', '-c', 'copy', '-frames:v', '1', image], { signal })
    if (taken.code === 0) {
      const escape = (s: string): string => s.replace(/[=;#\\\n]/g, (c) => `\\${c}`)
      const tags = { ...info.tags, METADATA_BLOCK_PICTURE: pictureBlock(await readFile(image), info.cover) }
      // Komut satırına sığmayacak kadar uzun: etiket dosyasıyla verilir.
      await writeFile(tagFile, `;FFMETADATA1\n${Object.entries(tags).map(([k, v]) => `${escape(k)}=${escape(v)}`).join('\n')}\n`, 'utf8')
      tagInput = next++
      inputs.push('-f', 'ffmetadata', ...input(tagFile))
      await rm(image, { force: true })
    }
  }
  const subInput = next
  for (const sub of embed) inputs.push(...input(sub.path))

  await remux(paths, file, [
    ...inputs,
    ...(ogg ? ['-map', '0:a'] : cover === undefined ? ['-map', '0'] : ['-map', '0:a', '-map', `${cover}:v?`]),
    ...embed.flatMap((_, i) => ['-map', `${subInput + i}:0`]),
    '-dn', '-ignore_unknown', '-map_metadata', '0',
    ...(tagInput === undefined ? [] : ['-map_metadata:s:a:0', `${tagInput}:g`]),
    ...(chapterInput === undefined ? [] : ['-map_chapters', String(chapterInput)]),
    '-c', 'copy',
    ...(embed.length ? ['-c:s', /\.(mp4|m4v|mov)$/i.test(file) ? 'mov_text' : 'srt'] : []),
    ...embed.flatMap((sub, i) => [`-metadata:s:s:${i}`, `language=${subtitleLanguage(sub.lang)}`])
  ], signal)

  if (chapters) await rm(chapterFile, { force: true })
  await rm(tagFile, { force: true })
  for (const sub of embed) await rm(sub.path, { force: true })
}
