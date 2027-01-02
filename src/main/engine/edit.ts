/** İnen dosyadan yeni dosya üretmenin FFmpeg tarafı: inceleme, altyazı seçimi, süzgeç ve argüman kurucular. */
import { readdirSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { EditRequest } from '@shared/types'
import { FORMAT_GUARD, type EnginePaths } from './args'
import { captionLayout, SHAPE_HEIGHT, type Shape } from './captions'
import type { Chapter } from './clip'
import { EngineError, errorDetail, mapError } from './errors'
import { parseProbe } from './ffmpeg'
import { run, type RunOptions } from './run'

export const GIF_SECONDS = 15
const GIF_WIDTH = 480
const GIF_FPS = 12
export const SILENCE_DB = -35
export const SILENCE_MIN = 0.6
export const SILENCE_PAD = 0.15
/** Sessizlik kesiminde sesin dilim boyu (örnek, 48 kHz): kesim sınırı en çok 10 ms kayar. */
const CHUNK = 480

/** Görüntüye işlenebilen (metin) altyazılar; PGS/VobSub gibi resim altyazıları dışarıda. */
const TEXT_SUBS = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text'])
const SIDECARS = ['.srt', '.ass', '.vtt']

export interface SourceInfo {
  duration: number
  hasAudio: boolean
  /** Kapak görseli sayılmaz. */
  video?: {
    /** Döndürme ve piksel oranı uygulanmış görünen boyut. */
    width: number; height: number
    /** "30000/1001" biçiminde. */
    rate: string; fps: number
    hdr?: 'smpte2084' | 'arib-std-b67'
    codec?: string
    /** Görüntünün bittiği an; her kapsayıcı yazmaz. */
    end?: number
  }
  /** Bütün ses akışlarının codec'leri. */
  audioCodecs?: string[]
  /** Metin altyazı akışları; index altyazılar arasındaki sıradır (0:s:index). */
  subtitles: { index: number; lang?: string }[]
  chapters: Chapter[]
}

interface Stream {
  start_time?: string
  duration?: string
  codec_type?: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  sample_aspect_ratio?: string
  color_transfer?: string
  tags?: { language?: string; rotate?: string }
  side_data_list?: { rotation?: number }[]
  disposition?: { attached_pic?: number }
}

export function parseSource(json: string, file: string): SourceInfo {
  const data = JSON.parse(json) as { streams?: Stream[]; chapters?: { start_time?: string; end_time?: string; tags?: { title?: string } }[] }
  const streams = data.streams ?? []
  const media = parseProbe(json, file)
  const stream = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  let video: SourceInfo['video']
  if (stream?.width && stream.height) {
    const [sn = 1, sd = 1] = (stream.sample_aspect_ratio ?? '').split(':').map(Number)
    let width = sn > 0 && sd > 0 ? Math.round((stream.width * sn) / sd) : stream.width
    let height = stream.height
    const rotation = Number(stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? stream.tags?.rotate ?? 0)
    if (Math.abs(Math.round(rotation / 90)) % 2 === 1) [width, height] = [height, width]
    const usable = !!media.fps && media.fps <= 60
    video = {
      width, height,
      rate: usable ? stream.avg_frame_rate! : (media.fps ?? 0) > 60 ? '60' : '30',
      fps: usable ? media.fps! : (media.fps ?? 0) > 60 ? 60 : 30,
      hdr: stream.color_transfer === 'smpte2084' || stream.color_transfer === 'arib-std-b67' ? stream.color_transfer : undefined,
      codec: stream.codec_name,
      end: Number(stream.duration) > 0 ? (Number(stream.start_time) || 0) + Number(stream.duration) : undefined
    }
  }
  return {
    duration: media.duration ?? 0,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
    video,
    audioCodecs: streams.filter((s) => s.codec_type === 'audio').map((s) => s.codec_name ?? ''),
    subtitles: streams
      .filter((s) => s.codec_type === 'subtitle')
      .map((s, index) => ({ index, lang: s.tags?.language, codec: s.codec_name ?? '' }))
      .filter((s) => TEXT_SUBS.has(s.codec))
      .map(({ index, lang }) => ({ index, lang })),
    chapters: (data.chapters ?? [])
      .map((c) => ({ start: Number(c.start_time), end: Number(c.end_time), title: c.tags?.title ?? '' }))
      .filter((c) => c.end > c.start)
  }
}

export async function probeSource(paths: EnginePaths, file: string, options: RunOptions = {}): Promise<SourceInfo> {
  const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', ...FORMAT_GUARD, file]
  const result = await run(paths.ffprobe, args, { ...options, capture: true, timeoutMs: 60_000 })
  if (result.code !== 0) throw editError(result.stderr)
  return parseSource(result.stdout, file)
}

// ---- altyazı ----

const LANG_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/
const speaks = (tag: string | undefined, language: 'tr' | 'en'): boolean => {
  const primary = tag?.split('-')[0]!.toLowerCase()
  return primary === language || primary === (language === 'tr' ? 'tur' : 'eng')
}

export interface Sidecar { path: string; lang?: string }

/** Dosyanın yanındaki aynı adlı altyazılar; arayüz dilindeki başta, sonra dilsiz olan. */
export function findSidecars(file: string, language: 'tr' | 'en', list: (dir: string) => string[] = readdirSync): Sidecar[] {
  const dir = dirname(file)
  const stem = basename(file, extname(file))
  let names: string[]
  try {
    names = list(dir)
  } catch {
    return []
  }
  const found: (Sidecar & { rank: number })[] = []
  for (const name of [...names].sort()) {
    const ext = extname(name).toLowerCase()
    const base = name.slice(0, -ext.length || undefined)
    if (!SIDECARS.includes(ext)) continue
    let lang: string | undefined
    if (base.toLowerCase() !== stem.toLowerCase()) {
      // Küçültme uzunluğu değiştirebilir (İ): ön ek özgün addan aynı uzunlukta alınır.
      if (base.slice(0, stem.length).toLowerCase() !== stem.toLowerCase() || base[stem.length] !== '.') continue
      lang = base.slice(stem.length + 1)
      if (!LANG_TAG.test(lang)) continue
    }
    // `ad.tr-2.srt` bizim sonradan yazdığımız kopyadır: özgün altyazının önüne geçmez.
    const copy = lang && /-\d$/.test(lang) ? 5 : 0
    const rank = (speaks(lang, language) ? 0 : lang === undefined ? 1 : 2) * 10 + copy + SIDECARS.indexOf(ext)
    found.push({ path: join(dir, name), lang, rank })
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ path, lang }) => ({ path, lang }))
}

export type SubtitleSource = { file: string } | { stream: number }

/** Yan dosya ile gömülü akış arasından seçim: önce arayüz dilindeki, eşitlikte yan dosya. */
export function pickSubtitle(sidecars: Sidecar[], embedded: SourceInfo['subtitles'], language: 'tr' | 'en'): SubtitleSource | undefined {
  const side = sidecars.find((s) => speaks(s.lang, language))
  if (side) return { file: side.path }
  const inner = embedded.find((s) => speaks(s.lang, language))
  if (inner) return { stream: inner.index }
  if (sidecars[0]) return { file: sidecars[0].path }
  return embedded[0] && { stream: embedded[0].index }
}

/** Eski Türkçe altyazılar çoğu kez Windows-1254'tür; libass UTF-8 ister. */
export function decodeText(data: Uint8Array, language: 'tr' | 'en'): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder(language === 'tr' ? 'windows-1254' : 'windows-1252').decode(data)
  }
}

/** Kaynağın yazı tipi, boy ve konum etiketleri atılır: görünümü biz belirleriz. */
export const plainSrt = (text: string): string => text.replace(/<\/?[a-zA-Z][^<>\n]{0,200}>|\{[^{}\n]{0,200}\}/g, '')

/** Genişliği olmayan boşluklar; emoji ve Farsça birleştiricileri dışında. */
export const INVISIBLE = /[\u200B\u2060\uFEFF]/g

/** FFmpeg altyazı dosyasını içeriğinden tanır: metindeki "<MPD" dosyayı başka adreslere bağlanan bir listeye çevirirdi. */
export const noMarkup = (text: string): string => text.replace(/<(?=\S)/g, '‹')

/**
 * Biçimli altyazı aynı satırı gölge için aynı anda birkaç kez yazabilir: işlenince üst üste binerdi.
 * Bloklar baştan kurulur; numara ve saat dışında kalan yabancı metin dosyaya geçmez.
 */
export function uniqueSrt(text: string): string {
  let last: { start: number; body: string } | undefined
  const kept: string[] = []
  for (const block of text.replace(INVISIBLE, '').split(/\r?\n(?:[ \t]*\r?\n)+/)) {
    // Saat en çok 4 hane: sınırsız tekrar, art arda rakam dolu bozuk altyazıda uygulamayı dondurur.
    const at = /(\d{1,4}):(\d\d):(\d\d)[,.](\d{3})[ \t]*-->[ \t]*(\d{1,4}:\d\d:\d\d[,.]\d{3})[^\n]*\n([\s\S]*)/.exec(block)
    if (!at) continue
    const start = Number(at[1]) * 3600 + Number(at[2]) * 60 + Number(at[3]) + Number(at[4]) / 1000
    const body = at[6]!.replace(/\s+/g, ' ').trim()
    if (!body || (last?.body === body && start - last.start < 0.3)) continue
    last = { start, body }
    const from = `${at[1]}:${at[2]}:${at[3]},${at[4]}`
    kept.push(`${kept.length + 1}\n${from} --> ${at[5]}\n${noMarkup(at[6]!.trim())}`)
  }
  return kept.length ? `${kept.join('\n\n')}\n` : ''
}

// ---- sessizlik ----

export interface Range { start: number; end: number }

/** Yalnız süzgecin kendi satırları: dosyanın açıklamasındaki benzer metin de stderr'e basılır. */
export const isSilenceLine = (line: string): boolean => /^\[[^\]]*silencedetect[^\]]*\]\s*silence_/i.test(line)

export function parseSilences(stderr: string, duration: number): Range[] {
  const ranges: Range[] = []
  let start: number | undefined
  for (const match of stderr.matchAll(/silence_(start|end):\s*(-?\d+(?:\.\d+)?(?:e-?\d+)?)/g)) {
    const value = Math.max(0, Number(match[2]))
    if (match[1] === 'start') start = value
    else if (start !== undefined) {
      ranges.push({ start, end: value })
      start = undefined
    }
  }
  if (start !== undefined && duration > start) ranges.push({ start, end: duration })
  return ranges
}

/** Sessizliklerin dışında kalan aralıklar; konuşmanın iki yanında `pad` kadar pay bırakılır. */
export function keepRanges(silences: Range[], duration: number, pad = SILENCE_PAD): Range[] {
  const keep: Range[] = []
  let from = 0
  for (const { start, end } of silences) {
    // Baştaki ve sondaki sessizliğin dış yanında korunacak ses yok.
    const a = start <= 0.05 ? 0 : start + pad
    const b = end >= duration - 0.05 ? duration : end - pad
    if (b <= a) continue
    if (a - from > 0.05) keep.push({ start: from, end: a })
    from = Math.max(from, b)
  }
  if (duration - from > 0.05) keep.push({ start: from, end: duration })
  return keep
}

/** Sınırlar kare sınırına oturtulur: görüntü ile ses aynı yerden kesilir. */
export function snapRanges(ranges: Range[], fps: number): Range[] {
  const snap = (t: number): number => Math.round(t * fps) / fps
  const out: Range[] = []
  for (const r of ranges) {
    const start = snap(r.start)
    const end = snap(r.end)
    const last = out.at(-1)
    if (end <= start) continue
    if (last && start <= last.end) last.end = end
    else out.push({ start, end })
  }
  return out
}

/** keep aralıklarından drop'takiler çıkarılır. */
export function without(keep: Range[], drop: Range[]): Range[] {
  let rest = keep
  for (const d of drop) {
    rest = rest.flatMap((r) => (d.end <= r.start || d.start >= r.end ? [r]
      : [{ start: r.start, end: d.start }, { start: d.end, end: r.end }].filter((p) => p.end - p.start > 0.05)))
  }
  return rest
}

export const totalLength = (ranges: Range[]): number => ranges.reduce((sum, r) => sum + r.end - r.start, 0)

/**
 * select/aselect ifadesi. İkili arama ağacı: binlerce aralıkta da ifade derinliği ve
 * kare başına iş küçük kalır (FFmpeg uzun toplam zincirini kabul etmez).
 */
export function selectExpr(ranges: Range[], slack: number): string {
  if (ranges.length === 1) {
    const { start, end } = ranges[0]!
    return `gte(t,${(start - slack).toFixed(4)})*lt(t,${(end - slack).toFixed(4)})`
  }
  const mid = Math.ceil(ranges.length / 2)
  return `if(lt(t,${(ranges[mid]!.start - slack).toFixed(4)}),${selectExpr(ranges.slice(0, mid), slack)},${selectExpr(ranges.slice(mid), slack)})`
}

export function silenceArgs(input: string, clip?: Range, gap = SILENCE_MIN): string[] {
  return [
    '-hide_banner', '-nostats', ...inputArgs(input, clip), '-map', '0:a:0', '-vn', '-sn', '-dn',
    '-af', `${SYNC},silencedetect=noise=${SILENCE_DB}dB:d=${gap}`, '-f', 'null', '-'
  ]
}

// ---- süzgeçler ----

/** Akış 0'dan geç başlıyorsa boşluk sessizlikle doldurulur: tespit ve kesim aynı zaman eksenini görür. */
const SYNC = 'aresample=48000:async=1:first_pts=0'

/** HDR kaynak SDR'ye indirilir; giriş renk bilgisi açıkça verilir (eksik etiket zscale'i düşürmesin). */
export function toneFilter(hdr: string): string {
  return `zscale=tin=${hdr}:pin=bt2020:min=bt2020nc:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p`
}

/** Kırpma oranı ve bulanık arka planın küçük boyu; 9:16 bugünkü süzgecin aynısıdır. */
const SHAPES: Record<Shape, { w: string; h: string; back: string }> = {
  '9:16': { w: 'ih*9/16', h: 'iw*16/9', back: '270:480' },
  '1:1': { w: 'ih', h: 'iw', back: '270:270' },
  '4:5': { w: 'ih*4/5', h: 'iw*5/4', back: '272:340' }
}

/** Dikey yerleşim; giriş ve çıkış tek görüntü akışı. */
export function verticalFilter(vertical: NonNullable<EditRequest['vertical']>): string {
  const shape = vertical.shape ?? '9:16'
  const { w, h, back } = SHAPES[shape]
  const size = `1080:${SHAPE_HEIGHT[shape]}`
  if (vertical.mode === 'crop') {
    const x = Math.min(1, Math.max(0, vertical.position)).toFixed(4)
    return `crop=w='min(iw,${w})':h='min(ih,${h})':x='(iw-ow)*${x}':y='(ih-oh)/2',scale=${size},setsar=1`
  }
  // Bulanıklık küçük görüntüde yapılır: aynı sonuç, çok daha hızlı.
  return 'split[back][front];' +
    `[back]scale=${back}:force_original_aspect_ratio=increase,crop=${back},gblur=sigma=8,scale=${size}[blurred];` +
    `[front]scale=${size}:force_original_aspect_ratio=decrease:force_divisible_by=2[whole];` +
    '[blurred][whole]overlay=(W-w)/2:(H-h)/2,setsar=1'
}

/** force_style hizayı eski SSA sayılarıyla okur (numpad değil): 10 orta, 6 üst. */
const FORCE_ALIGNMENT = { bottom: '', middle: ',Alignment=10', top: ',Alignment=6' }

export function subtitleFilter(name: string, portrait: boolean, offset: number, layout = captionLayout('lines', portrait)): string {
  const { size, outline, side, marginV, place } = layout
  const style = `FontName=Segoe UI,FontSize=${size}${portrait ? ',Bold=1' : ''},Outline=${outline},Shadow=0` +
    `${portrait ? `,MarginL=${side},MarginR=${side}` : ''},MarginV=${marginV}${FORCE_ALIGNMENT[place]}`
  // Konuşmadan üretilen ASS kendi biçimini taşır.
  const burn = name.endsWith('.ass') ? `subtitles=f=${name}` : `subtitles=f=${name}:charenc=UTF-8:force_style='${style}'`
  // Kesitte kareler 0'dan başlar; altyazı kaynak zamanında işlenip geri kaydırılır.
  return offset > 0 ? `setpts=PTS+${offset.toFixed(3)}/TB,${burn},setpts=PTS-${offset.toFixed(3)}/TB` : burn
}

export interface Plan {
  input: string
  output: string
  format: EditRequest['output']
  source: SourceInfo
  clip?: Range
  vertical?: EditRequest['vertical']
  /** İş klasöründeki (ffmpeg'in çalışma klasörü) yalın ASCII adlı altyazı. */
  subtitle?: string
  captionLook?: EditRequest['captionLook']
  /** İş klasöründeki açılış başlığı ASS'i; bottom: kapladığı yükseklik (görüntüye oranla). */
  headline?: { file: string; bottom: number; /** Parçanın yeni dosyadaki başlangıcı. */ offset?: number }
  /** Sessizlik kesiminde korunacak aralıklar (kesit zamanında). */
  keep?: Range[]
  loudness?: boolean
  denoise?: boolean
  /** Sonradan birleştirilecek ara parçanın süresi: görüntü ve ses tam bu kadar, ses kayıpsız. */
  segment?: number
}

/** loudnorm 192 kHz verir: geri indirilir. */
export const LOUDNORM = 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000'

/** Ses akışının sonundaki işlemler. Gürültü azaltma ılımlı: uğultu 80 Hz altından atılır, konuşma bandına az dokunulur. */
function soundSteps(plan: Pick<Plan, 'denoise' | 'loudness'>): string[] {
  return [
    ...(plan.denoise ? ['highpass=f=80', 'afftdn=nr=12:nf=-40:tn=1'] : []),
    ...(plan.loudness ? [LOUDNORM] : [])
  ]
}

const GIF_STEPS = [
  `trim=duration=${GIF_SECONDS},fps=${GIF_FPS},scale='min(${GIF_WIDTH},iw)':-2:flags=lanczos`,
  'split[sample][draw];[sample]palettegen=stats_mode=diff[palette];[draw][palette]paletteuse=dither=bayer:bayer_scale=3'
]

export function filterGraph(plan: Plan): { graph: string; maps: string[] } {
  const { source, format, keep, segment } = plan
  const chains: string[] = []
  const maps: string[] = []

  if (format !== 'mp3' && source.video) {
    const video = source.video
    const steps: string[] = []
    // Kesimde kareler sabit aralıklı olmalı; gif zaten seyreltilir.
    if (keep || segment !== undefined) steps.push(`fps=${video.rate}:start_time=0`)
    if (video.hdr) steps.push(toneFilter(video.hdr))
    steps.push("scale='trunc(iw*sar/2)*2':'trunc(ih/2)*2',setsar=1")
    if (plan.vertical) steps.push(verticalFilter(plan.vertical))
    if (plan.subtitle) {
      const portrait = !!plan.vertical || video.height > video.width
      const layout = captionLayout('lines', portrait, plan.vertical?.shape, plan.captionLook, plan.headline?.bottom)
      steps.push(subtitleFilter(plan.subtitle, portrait, plan.clip?.start ?? 0, layout))
    }
    if (keep) steps.push(`select='${selectExpr(keep, 0.25 / video.fps)}',setpts=N/FRAME_RATE/TB`)
    // Kesimden sonra: zamanlar çıktınınkidir, başlık gerçekten ilk saniyelerde görünür.
    if (plan.headline) {
      const { file, offset = 0 } = plan.headline
      const burn = `subtitles=f=${file}`
      steps.push(offset > 0 ? `setpts=PTS+${offset.toFixed(3)}/TB,${burn},setpts=PTS-${offset.toFixed(3)}/TB` : burn)
    }
    // Birleşimde ses kaymasın: kısa kalan son kare uzatılır.
    if (segment !== undefined) steps.push(`tpad=stop_mode=clone:stop_duration=1,trim=duration=${segment.toFixed(4)}`)
    if (format === 'gif') steps.push(...GIF_STEPS)
    else steps.push('format=yuv420p')
    chains.push(`[0:V:0]${steps.join(',')}[v]`)
    maps.push('-map', '[v]')
  }

  if (format !== 'gif' && source.hasAudio) {
    const steps = [SYNC]
    // Aralıkta hiç ses yoksa (ses erken biter ya da geç başlar) FFmpeg boş akışta bütün işi düşürür.
    if (plan.clip && segment === undefined) steps.push(`apad=whole_len=${Math.round((plan.clip.end - plan.clip.start) * 48_000)}`)
    if (keep) steps.push(`asetnsamples=n=${CHUNK}:p=0,aselect='${selectExpr(keep, CHUNK / 96_000)}',asetpts=N/SR/TB`)
    if (segment !== undefined) {
      const samples = Math.round(segment * 48_000)
      steps.push(`apad=whole_len=${samples},atrim=end_sample=${samples}`)
    }
    steps.push(...soundSteps(plan))
    chains.push(`[0:a:0]${steps.join(',')}[a]`)
    maps.push('-map', '[a]')
  }
  return { graph: chains.join(';'), maps }
}

export function inputArgs(input: string, clip?: Range): string[] {
  return [
    ...(clip ? ['-ss', clip.start.toFixed(3), '-t', (clip.end - clip.start).toFixed(3)] : []),
    ...FORMAT_GUARD, '-i', input
  ]
}

const AAC = [
  // fast: varsayılan yöntem, sessiz bölümlü mono seste 192k ile hiç bitmeyebiliyor (ölçüldü: 12 kaynağın 8'i).
  '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-movflags', '+faststart'
]
const MP3 = ['-c:a', 'libmp3lame', '-q:a', '2']
const REPORT = ['-n', '-v', 'error', '-nostats', '-progress', 'pipe:1']

/** graphFile: süzgeç dosyadan okunur (çok aralıklı kesim komut satırına sığmaz). */
export function encodeArgs(plan: Plan, graphFile: string, maps: string[]): string[] {
  const sound = plan.segment !== undefined ? ['-c:a', 'pcm_s16le'] : AAC
  const codec = plan.format === 'mp3'
    ? (plan.segment !== undefined ? sound : MP3)
    : plan.format === 'gif'
      ? ['-loop', '0']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
          ...(plan.source.video?.hdr ? ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'] : []),
          ...sound]
  return [
    ...REPORT, ...inputArgs(plan.input, plan.clip),
    '-/filter_complex', graphFile, ...maps, '-map_metadata', '0', '-map_chapters', '-1', ...codec, plan.output
  ]
}

// ---- birleştirme ve kayıpsız kesme ----

/** Ara parçaların birleşimi: görüntü kopyalanır, ses (ve gif) burada bir kez işlenir. */
export function joinGraph(plan: Plan): { graph: string; maps: string[] } {
  if (plan.format === 'gif') return { graph: `[0:V:0]${GIF_STEPS.join(',')}[v]`, maps: ['-map', '[v]'] }
  const video = plan.format === 'mp4' ? ['-map', '0:v:0'] : []
  if (!plan.source.hasAudio) return { graph: '', maps: video }
  return { graph: `[0:a:0]${[SYNC, ...soundSteps(plan)].join(',')}[a]`, maps: [...video, '-map', '[a]'] }
}

/** list: iş klasöründeki concat listesi. plan.input yalnız dosya bilgileri (başlık, sanatçı) için açılır. */
export function joinArgs(plan: Plan, list: string, graphFile: string | undefined, maps: string[]): string[] {
  const codec = plan.format === 'mp3' ? MP3 : plan.format === 'gif' ? ['-loop', '0'] : ['-c:v', 'copy', ...AAC]
  return [
    ...REPORT, '-f', 'concat', '-i', list, ...FORMAT_GUARD, '-i', plan.input,
    ...(graphFile ? ['-/filter_complex', graphFile] : []), ...maps, '-map_metadata', '1', '-map_chapters', '-1', ...codec, plan.output
  ]
}

const MP4_VIDEO = new Set(['h264', 'hevc', 'av1', 'mpeg4'])
const MP4_AUDIO = new Set(['aac', 'mp3', 'ac3', 'eac3', 'alac'])

/** Kopyalanacak akışlar MP4'te her yerde açılmıyorsa MKV. */
export function copyExtension(source: SourceInfo): '.mp4' | '.mkv' {
  return MP4_VIDEO.has(source.video?.codec ?? '') && (source.audioCodecs ?? []).every((c) => MP4_AUDIO.has(c)) ? '.mp4' : '.mkv'
}

const containerArgs = (output: string, source: SourceInfo): string[] => (output.endsWith('.mp4')
  // hvc1: Apple oynatıcıları hev1 etiketli HEVC'yi açmaz.
  ? [...(source.video?.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-movflags', '+faststart']
  : [])

/** Yeniden kodlamadan kesme: görüntü istenen yerden önceki anahtar karede başlar. */
export function copyArgs(input: string, range: Range, output: string, source: SourceInfo): string[] {
  return [
    ...REPORT, ...inputArgs(input, range), '-map', '0:V:0', '-map', '0:a?', '-c', 'copy', '-avoid_negative_ts', 'make_zero',
    '-map_metadata', '0', '-map_chapters', '-1', ...containerArgs(output, source), output
  ]
}

export function copyJoinArgs(input: string, list: string, output: string, source: SourceInfo): string[] {
  return [
    ...REPORT, '-f', 'concat', '-i', list, ...FORMAT_GUARD, '-i', input, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy',
    '-map_metadata', '1', '-map_chapters', '-1', ...containerArgs(output, source), output
  ]
}

/** -progress satırından 0-1 ilerleme; ilgisiz satırda ya da süre bilinmiyorsa undefined. */
export function outFraction(line: string, duration: number): number | undefined {
  const us = /^out_time_us=(\d+)/.exec(line)?.[1]
  return us && duration > 0 ? Math.min(1, Number(us) / 1e6 / duration) : undefined
}

/** FFmpeg asıl nedeni son satıra yazmaz: disk ve erişim hataları bütün çıktıda aranır. */
export function editError(stderr: string): EngineError {
  for (const line of stderr.split(/\r?\n/)) {
    const failure = mapError(line)
    if (failure.code === 'disk_full' || failure.code === 'file_access') return new EngineError(failure.code, failure.detail)
  }
  return new EngineError('unknown', errorDetail(stderr))
}
