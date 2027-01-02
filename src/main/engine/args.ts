import type { Clip, Preset } from '@shared/types'

export interface ArgContext {
  clip?: Clip
  /** Kaynakta var olan dublaj dilleri; bilinmiyorsa istenenler aynen kullanılır. */
  availableAudio?: string[]
  originalLang?: string
  /** Öğe şu an yayında. */
  live?: boolean
  /** X ses akışında codec bildirmiyor, yt-dlp de gereksiz yere MKV seçiyor; akışlar hep H.264 + AAC. */
  mp4Only?: boolean
  /** Albüm olarak indirilen ses listesi. */
  album?: AlbumTags
  /** Akışlar MP4'e yazılamadı: her birleşimi kabul eden MKV istenir. */
  forceMkv?: boolean
  /** İndirilemeyen altyazı dilleri. */
  skipSubs?: string[]
}

export interface AlbumTags { title: string; track: number; total: number; artist?: string }

/**
 * Yalnız gerçek kapsayıcılar açılır. Medya kılığındaki DASH/concat listesi başka dosyalara (file:, UNC)
 * başvurabilir; UNC yolu Windows kimliğini karşıya gönderir.
 */
export const FORMATS = 'mov,matroska,mpegts,mpeg,mp3,aac,ac3,eac3,ogg,flac,wav,aiff,flv,avi,asf,gif,srt,webvtt,ass,ffmetadata,lrc,image2,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,mjpeg'
export const FORMAT_GUARD = ['-format_whitelist', FORMATS]

// pipe,fd: yt-dlp akışı FFmpeg'e standart girdiden verebilir; dosya yolu açtırmaz.
const PROTOCOLS = 'pipe,fd,http,https,httpproxy,tcp,tls,crypto,data,udp,rtp,rtmp,rtmpe,rtmps,rtmpt,rtmpte'

const POSTPROCESSORS = [
  'ExtractAudio', 'Metadata', 'Merger', 'VideoRemuxer', 'FixupM3u8', 'FixupM4a', 'FixupStretched', 'FixupTimestamp', 'FixupDuration', 'FixupDuplicateMoov',
  'EmbedSubtitle', 'EmbedThumbnail', 'ThumbnailsConvertor', 'SubtitlesConvertor'
]

/** yt-dlp'nin kendi FFmpeg çağrıları için aynı sınır (anahtar son işlem başına verilmek zorunda). */
export function guardArgs(): string[] {
  const guard = (pp: string, formats: string) => ['--postprocessor-args', `${pp}+ffmpeg_i:-format_whitelist ${formats}`]
  // SponsorBlock kesimi concat listesiyle yapılır.
  return [
    // Kötü niyetli akış listesi file: ile yerel dosya ya da ağ paylaşımı açtırabilir (kesitli ve canlı indirmeyi FFmpeg yapar).
    '--downloader-args', `ffmpeg_i:-protocol_whitelist ${PROTOCOLS}`,
    ...POSTPROCESSORS.flatMap((pp) => guard(pp, FORMATS)), ...guard('ModifyChapters', `concat,${FORMATS}`)
  ]
}

/** yt-dlp --postprocessor-args değeri POSIX kurallarıyla bölünür. */
export const shlexQuote = (value: string): string => `'${value.replaceAll("'", `'"'"'`)}'`

/** Albüm etiketleri FFmpeg'e doğrudan yazdırılır (bütün kapsayıcılarda aynı). */
export function albumArgs(album: AlbumTags, cover: boolean): string[] {
  const tags: [string, string][] = [['album', album.title], ['track', `${album.track}/${album.total}`]]
  if (album.artist) tags.push(['album_artist', album.artist])
  return [
    '--embed-metadata',
    // Sanatçı adındaki " - Topic" eki (otomatik müzik kanalları) etikete yazılmaz.
    '--replace-in-metadata', 'artist,creator,uploader,channel', '(?<!\\s)\\s+-\\s+Topic$', '',
    '--postprocessor-args', `Metadata+ffmpeg_o:${tags.map(([k, v]) => `-metadata ${shlexQuote(`${k}=${v}`)}`).join(' ')}`,
    // Kapak kare kırpılır. JPG kaynak dönüştürülmediği (ve kırpılamadığı) için PNG istenir.
    ...(cover ? ['--convert-thumbnails', 'png', '--postprocessor-args', `ThumbnailsConvertor+ffmpeg_o:-vf ${shlexQuote("crop='min(iw,ih)':'min(iw,ih)'")}`] : [])
  ]
}

const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/
export const isLangCode = (s: string): boolean => s === 'all' || LANG.test(s)

const base = (code: string) => code.split('-')[0]!.toLowerCase()

export function extraAudioLangs(preset: Preset, ctx: ArgContext): string[] {
  const available = ctx.availableAudio?.map(base)
  return preset.audioLangs.filter(
    (l) => LANG.test(l) && base(l) !== (ctx.originalLang ? base(ctx.originalLang) : '') && (!available || available.includes(base(l)))
  )
}

const H264 = "[vcodec~='^(avc|h264)']"
const AAC = "[acodec~=?'^(mp4a|aac)']"

function videoArgs(preset: Preset, ctx: ArgContext): string[] {
  const res = preset.quality === 'best' ? 'res' : `res:${preset.quality}`
  // Aynı çözünürlükte önce görüntü bit hızı: YouTube'un AV1 akışı VP9'un yarısı kadar veri taşıyabiliyor.
  const sort = ['lang', res, 'fps', 'hdr:12', 'quality', 'vbr', 'vcodec', 'channels', 'acodec', 'proto', 'br']
  const extra = extraAudioLangs(preset, ctx)
  const dubs = extra.map((l) => `+ba[language^=${l}]`).join('')
  // Özgün dil bilinmiyorsa (HLS'de diller eşit) ilk ses istenen dublajlardan biri olup iki kez eklenmesin.
  const first = ctx.originalLang ? '' : extra.map((l) => `[language!^=?${l}]`).join('')
  let format = 'bv*+ba/b'
  if (preset.compat === 'universal') {
    format = `bv*${H264}+ba${AAC}/b${H264}${AAC}/bv*${H264}+ba/b${H264}/bv*+ba/b`
    if (dubs) format = `bv${H264}+ba${AAC}${first}${extra.map((l) => `+ba[language^=${l}]${AAC}`).join('')}/bv+ba${first}${dubs}/${format}`
  } else if (dubs) {
    format = `bv+ba${first}${dubs}/${format}`
  }
  // "Her cihazda açılır" MP4 ister: ikisi birden seçiliyse o kazanır.
  const mkv = preset.container === 'mkv' && preset.compat !== 'universal'
  return [
    '-f', format,
    '-S', sort.join(','),
    ...(dubs ? ['--audio-multistreams'] : []),
    '--merge-output-format', mkv || ctx.forceMkv || (dubs && preset.compat === 'max') ? 'mkv' : ctx.mp4Only ? 'mp4' : 'mp4/mkv',
    // Tek akışlı kaynakta birleştirme olmaz: yeniden kodlamadan MKV'ye konur.
    ...(mkv ? ['--remux-video', 'mkv'] : [])
  ]
}

function audioArgs(preset: Preset): string[] {
  const codec = preset.audioFormat === 'm4a' ? ['acodec:aac'] : preset.audioFormat === 'opus' ? ['acodec:opus'] : []
  return [
    '-f', 'ba/b',
    '-S', ['lang', 'quality', ...codec, 'channels', 'acodec', 'br'].join(','),
    '-x', '--audio-format', preset.audioFormat === 'original' ? 'best' : preset.audioFormat,
    '--audio-quality', '0'
  ]
}

export function presetArgs(preset: Preset, ctx: ArgContext = {}): string[] {
  const video = preset.kind === 'video'
  const args = video ? videoArgs(preset, ctx) : audioArgs(preset)

  if (video && preset.subtitles.enabled) {
    const langs = preset.subtitles.langs.filter(isLangCode)
    // yt-dlp deseni harf ayırmadan eşler: (?-i:) olmazsa "tr" isteği tr-en, tr-fr gibi onlarca çeviriyi de ister.
    const wanted = langs.includes('all') ? ['all', '-live_chat'] : langs.flatMap((l) => [l, `${l}-(?-i:[A-Z]{2})`])
    // Alınamayan diller dışarıda bırakılır (yt-dlp "-dil"); kalanlar yine iner.
    const patterns = wanted.length ? [...wanted, ...(ctx.skipSubs ?? []).map((l) => `-${l}`)] : wanted
    if (patterns.length) {
      args.push('--write-subs', ...(preset.subtitles.auto ? ['--write-auto-subs'] : []), '--sub-langs', patterns.join(','))
      // Kesitte yt-dlp altyazıyı kesmez: yan dosya olarak alınır, clip.ts keser ve gömer.
      args.push(...(preset.subtitles.embed && !ctx.clip ? ['--embed-subs'] : ['--convert-subs', 'srt']))
    }
  }
  args.push(...guardArgs())
  if (preset.embedMetadata) args.push('--embed-metadata', '--embed-chapters')
  // WAV kapak görseli taşıyamaz.
  if (preset.embedThumbnail && (video || preset.audioFormat !== 'wav')) args.push('--embed-thumbnail')
  if (preset.saveThumbnail) args.push('--write-thumbnail')
  if (preset.embedThumbnail || preset.saveThumbnail) args.push('--convert-thumbnails', 'jpg')
  // Sondaki --convert-thumbnails öncekini geçersiz kılar.
  if (!video && ctx.album) args.push(...albumArgs(ctx.album, preset.embedThumbnail && preset.audioFormat !== 'wav'))
  if (preset.liveFromStart && ctx.live) args.push('--live-from-start')
  if (preset.sponsorBlock) args.push('--sponsorblock-remove', 'sponsor,selfpromo,interaction')
  if (ctx.clip) {
    args.push('--download-sections', `*${ctx.clip.start}-${ctx.clip.end}`, '--force-keyframes-at-cuts')
    // Kesin kesim yeniden kodlama ister; görsel kayıp olmayacak ayarla. Kopyalanan ses
    // önceki dizin noktasından başlar ve görüntüyle kayar: o da yeniden kodlanır.
    // Yalnız birleşik WebM veren kaynakta H.264/AAC .webm'e yazılamaz: ad seçimden sonra mkv olur.
    if (video) args.push('--replace-in-metadata', 'video:ext', '^webm$', 'mkv')
    if (video) args.push('--downloader-args', 'ffmpeg_o:-c:v libx264 -preset veryfast -crf 17 -c:a aac -b:a 320k')
  }
  return args
}

export interface NetworkOptions { rateKBps: number; proxy: string }

export function networkArgs({ rateKBps, proxy }: NetworkOptions): string[] {
  return [
    '--socket-timeout', '30',
    ...(rateKBps > 0 ? ['--limit-rate', `${rateKBps}K`] : []),
    ...(proxy ? ['--proxy', proxy] : [])
  ]
}

/** Toplam sınır, aynı anda çalışacak işlere başlangıçta bölünür. */
export function perJobRate(totalKBps: number, concurrent: number, pending: number): number {
  if (totalKBps <= 0) return 0
  return Math.max(1, Math.floor(totalKBps / Math.max(1, Math.min(concurrent, pending))))
}

export interface EnginePaths { ytdlp: string; ffmpeg: string; ffprobe: string; deno: string }

export function baseArgs(paths: Pick<EnginePaths, 'deno' | 'ffmpeg'>, ffmpegDir: string): string[] {
  return ['--ignore-config', '--encoding', 'utf-8', '--js-runtimes', `deno:${paths.deno}`, '--ffmpeg-location', ffmpegDir]
}
