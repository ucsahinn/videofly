/** Konuşmadan altyazı: whisper çıktısını okuma, uydurma ayıklama, SRT ve sözcük vurgulu ASS. */

import type { EditRequest } from '@shared/types'
import { EngineError } from './errors'

/** Zamanlar saniye. */
export interface Word { start: number; end: number; text: string }

/** Whisper sözcüğün sonunu çoğu kez sonraki sözcüğe kadar uzatır: sessizlikte yazı asılı kalmasın. */
const WORD_MAX = 2
const PAUSE = 0.8
/** DTW zamanı sözcük parçasının sonuna yakındır: söyleniş bundan bu kadar önce başlar (sn). */
const LEAD = 0.3
/** Bir altyazı parçasının en uzun süresi (sn). */
const CUE_MAX = 7
/** Vurgu rengi arayüzdeki --accent (#ffc542); ASS sırası mavi-yeşil-kırmızı. */
export const ACCENT = '&H42C5FF&'
const GROUP = 4

/**
 * `-ml 1 -sow -ojf` çıktısı: her parça bir sözcüktür. Eksik ya da bozuk alan atlanır.
 * offsets baştaki sessizliği ilk sözcüğe katar (ölçüldü: 2,8 sn erken); -dtw zamanı varsa o kullanılır.
 */
export function parseWhisper(json: string, offset = 0): { language: string; words: Word[] } {
  let data: { result?: { language?: unknown }; transcription?: { offsets?: { from?: number; to?: number }; text?: unknown; tokens?: { text?: string; t_dtw?: number }[] }[] }
  try {
    data = JSON.parse(json) as typeof data
  } catch {
    // Ayrıştırma hatasının iletisi dökümden parça taşır; günlüğe geçmesin.
    throw new EngineError('unknown', 'döküm okunamadı')
  }
  const language = data.result?.language
  const words: Word[] = []
  for (const part of data.transcription ?? []) {
    const { from, to } = part.offsets ?? {}
    const text = typeof part.text === 'string' ? clean(part.text) : ''
    if (!text || !Number.isFinite(from) || !Number.isFinite(to)) continue
    // t_dtw saniyenin yüzde biri; -1 yok demektir.
    const times = (part.tokens ?? []).filter((t) => !t.text?.startsWith('[_') && (t.t_dtw ?? -1) >= 0).map((t) => t.t_dtw! / 100)
    let start = from! / 1000 + offset
    let end = to! / 1000 + offset
    if (times.length) {
      const before = words.at(-1)?.end ?? offset
      start = Math.max(before, times[0]! + offset - LEAD)
      end = times.at(-1)! + offset
    }
    words.push({ start, end: Math.max(start + 0.05, Math.min(end, start + WORD_MAX)), text })
  }
  return { language: typeof language === 'string' && /^[a-z]{2,3}$/.test(language) ? language : 'und', words }
}

/** Döküm altyazıya komut olarak girmesin: ASS ayraçları, ters bölü, etiket ve denetim karakterleri. */
export function clean(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/\{/g, '(').replace(/\}/g, ')')
    .replace(/\\/g, '/')
    .replace(/</g, '‹').replace(/>/g, '›')
    .replace(/\s+/g, ' ')
    .trim()
}

const BRACKETED = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g
const spoken = (text: string): boolean => /[\p{L}\p{N}]/u.test(text.replace(BRACKETED, ''))
const key = (words: Word[]): string => words.map((w) => w.text).join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * Sözcükleri cümlelere böler; yalnız ayraç içi olanları ([Müzik]) ve arka arkaya yinelenen
 * aynı cümleyi (whisper'ın sessizlikte uydurduğu) atar. keepAll: kullanıcının yazdığı metinden hiçbir şey atılmaz.
 */
export function sentences(words: Word[], keepAll = false): Word[][] {
  const all: Word[][] = []
  let current: Word[] = []
  const flush = (): void => {
    if (current.length) all.push(current)
    current = []
  }
  for (const word of words) {
    const last = current.at(-1)
    if ((last && word.start - last.end > PAUSE) || /^[[(*♪]/.test(word.text)) flush()
    current.push(word)
    if (/[.!?…\])♪]$/.test(word.text)) flush()
  }
  flush()
  if (keepAll) return all
  const kept: Word[][] = []
  let before = ''
  for (const sentence of all) {
    if (!spoken(sentence.map((w) => w.text).join(' '))) continue
    const now = key(sentence)
    if (now !== before) kept.push(sentence)
    before = now
  }
  return kept
}

function wrap(words: Word[], width: number): string[] {
  const lines: string[] = []
  for (const { text } of words) {
    const last = lines.at(-1)
    if (last !== undefined && last.length + 1 + text.length <= width) lines[lines.length - 1] = `${last} ${text}`
    else lines.push(text)
  }
  return lines
}

/** Son sözcüğün zamanı bitişini değil söylenişini verir: yazı biraz daha durur, yakındaki sonrakine dek titremez. */
const HOLD = 0.8
const holdUntil = (end: number, next = Infinity): number => Math.min(end + HOLD, next)

const stamp = (seconds: number): string => {
  const ms = Math.round(seconds * 1000)
  const pad = (n: number, size = 2) => String(n).padStart(size, '0')
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`
}

/** En çok iki satırlık parçalar; boş döküm boş metin verir. */
export function toSrt(words: Word[], width = 42, keepAll = false): string {
  const cues: Word[][] = []
  for (const sentence of sentences(words, keepAll)) {
    let cue: Word[] = []
    for (const word of sentence) {
      if (cue.length && (wrap([...cue, word], width).length > 2 || word.end - cue[0]!.start > CUE_MAX)) {
        cues.push(cue)
        cue = []
      }
      cue.push(word)
    }
    cues.push(cue)
  }
  return cues.map((cue, i) => {
    const end = holdUntil(cue.at(-1)!.end, cues[i + 1]?.[0]!.start)
    return `${i + 1}\n${stamp(cue[0]!.start)} --> ${stamp(end)}\n${wrap(cue, width).join('\n')}\n`
  }).join('\n')
}

/** 3-4 sözcüklük öbekler: cümle eşit parçalara bölünür, sığmayan erken kapanır. */
function groups(words: Word[], chars: number, keepAll: boolean): Word[][] {
  const out: Word[][] = []
  for (const sentence of sentences(words, keepAll)) {
    const size = Math.ceil(sentence.length / Math.ceil(sentence.length / GROUP))
    let group: Word[] = []
    for (const word of sentence) {
      if (group.length && (group.length >= size || wrap([...group, word], chars).length > 1)) {
        out.push(group)
        group = []
      }
      group.push(word)
    }
    out.push(group)
  }
  return out
}

const assTime = (seconds: number): string => {
  const cs = Math.round(seconds * 100)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(cs / 360_000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`
}

export type Shape = NonNullable<NonNullable<EditRequest['vertical']>['shape']>
type Look = NonNullable<EditRequest['captionLook']>

/** Dikey yerleşimin çıktı yüksekliği; genişlik hep 1080. */
export const SHAPE_HEIGHT: Record<Shape, number> = { '9:16': 1920, '1:1': 1080, '4:5': 1350 }

/** Ölçüler libass'ın 384x288 betik alanına göredir. */
export interface CaptionLayout { size: number; outline: number; side: number; marginV: number; place: Look['place']; chars: number }

const LOOK_SIZE = { s: 0.8, m: 1, l: 1.3 }
const round = (n: number): number => Math.round(n * 100) / 100

/** headlineBottom: üstteki başlığın kapladığı yükseklik (görüntüye oranla); üstteki altyazı onun altına iner. */
export function captionLayout(
  style: 'lines' | 'words', portrait: boolean, shape: Shape = '9:16', look?: Look, headlineBottom = 0
): CaptionLayout {
  const words = style === 'words'
  // Dikeyde alt kısım uygulama düğmeleriyle kapanır: yazı yukarıda durur.
  const [size, side, bottom, chars] = portrait ? [words ? 14 : 11, 20, 60, words ? 24 : 28] : [words ? 20 : 18, 10, 18, words ? 40 : 42]
  // Yazı boyu yükseklikle ölçeklenir: kısa karede (1:1, 4:5) genişliğe göre aynı kalsın diye büyütülür.
  const grow = portrait ? SHAPE_HEIGHT['9:16'] / SHAPE_HEIGHT[shape] : 1
  const scale = LOOK_SIZE[look?.size ?? 'm']
  const place = look?.place ?? 'bottom'
  let marginV = portrait && shape !== '9:16' ? 24 : bottom
  if (place === 'top') marginV = Math.max(portrait && shape === '9:16' ? 40 : 18, headlineBottom ? Math.ceil(headlineBottom * 288) + 6 : 0)
  return { size: round(size * grow * scale), outline: round(grow), side, marginV, place, chars: Math.round(chars / scale) }
}

/** Tek sözcük kipinde yazı, öbekli kipin bu katı. */
const SINGLE_SCALE = 2

/** Ölçüler subtitleFilter ile aynı. words: konuşulan sözcük vurgu renginde; box: dolu kutu içinde; single: yalnız o, büyük. */
export function toAss(
  words: Word[], portrait: boolean, layout = captionLayout('words', portrait), keepAll = false, kind: 'words' | 'box' | 'single' = 'words'
): string {
  const { size, outline, side, marginV, place, chars } = layout
  const alignment = { bottom: 2, middle: 5, top: 8 }[place]
  const style = (name: string, fontSize: number, edge: string, border: number, width: number): string =>
    `${name},Segoe UI,${fontSize},&H00FFFFFF,&H00FFFFFF,${edge},&H00000000,-1,0,0,0,100,100,0,0,${border},${width},0,${alignment},${side},${side},${marginV},1`
  const main = (fontSize: number, width: number): string => style('D', fontSize, '&H00000000', 1, width)
  const event = (layer: number, start: number, end: number, name: string, text: string): string =>
    `Dialogue: ${layer},${assTime(start)},${assTime(end)},${name},,0,0,0,,${text}`
  if (kind === 'single') {
    const big = round(size * SINGLE_SCALE)
    // Boşluksuz uzun sözcük satıra bölünemez: sığacak kadar küçülür.
    const room = Math.max(1, Math.floor((chars * 0.9) / SINGLE_SCALE))
    const flat = sentences(words, keepAll)
    const events = flat.flatMap((sentence, s) => sentence.map((word, i) => {
      const end = sentence[i + 1]?.start ?? holdUntil(word.end, flat[s + 1]?.[0]!.start)
      const shrink = word.text.length > room ? `{\\fs${round((big * room) / word.text.length)}}` : ''
      return event(0, word.start, end, 'D', shrink + word.text)
    }))
    return assFile([384, 288], main(big, round(outline * 1.5)), events)
  }
  const all = groups(words, chars, keepAll)
  const events = all.flatMap((group, g) => {
    return group.map((word, i) => {
      const end = group[i + 1]?.start ?? holdUntil(word.end, all[g + 1]?.[0]!.start)
      const marked = (on: string, off = '\\r'): string => group.map((w, j) => (j === i ? `{${on}}${w.text}{${off}}` : w.text)).join(' ')
      if (kind === 'words') return [event(0, word.start, end, 'D', marked(`\\c${ACCENT}`))]
      // Kutu altta ayrı katman: aynı yazı görünmez basılır, yalnız konuşulan sözcüğün arkası dolar.
      return [
        // Boşluklar da gizli kalmalı: yoksa her boşlukta kutu parçası çıkar.
        event(0, word.start, end, 'B', `{\\alpha&HFF&}${marked('\\alpha&H00&\\1a&HFF&', '\\alpha&HFF&')}`),
        event(1, word.start, end, 'D', marked('\\c&H000000&\\bord0'))
      ]
    }).flat()
  })
  const box = style('B', size, `&H00${ACCENT.slice(2, -1)}`, 3, round(size * 0.12))
  return assFile([384, 288], kind === 'box' ? `${main(size, outline)}\nStyle: ${box}` : main(size, outline), events)
}

function assFile([width, height]: [number, number], style: string, events: string[], info: string[] = []): string {
  return [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${width}`, `PlayResY: ${height}`, 'ScaledBorderAndShadow: yes', ...info, '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: ${style}`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events, ''
  ].join('\n')
}

// ---- açılış başlığı ----

export const HEADLINE_SECONDS = 4
const HEADLINE_LINES = 3

/** Segoe UI Bold'da karakterin yazı boyuna oranla yaklaşık genişliği; taşmasın diye cömert. */
function advance(char: string): number {
  if (/[ ıiIİjl.,:;'’!|()\[\]]/.test(char)) return 0.25
  if (/[MWmw@%—]/.test(char)) return 0.75
  if (/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60]|\p{Extended_Pictographic}/u.test(char)) return 1
  return /\p{Lu}/u.test(char) ? 0.56 : 0.46
}
const measure = (text: string): number => [...text].reduce((sum, c) => sum + advance(c), 0)

/** Sözcük sınırından böler; satıra tek başına sığmayan sözcük harf harf bölünür. */
function fit(text: string, room: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const joined = line ? `${line} ${word}` : word
    if (measure(joined) <= room) {
      line = joined
      continue
    }
    if (line) lines.push(line)
    line = ''
    for (const char of word) {
      if (line && measure(line + char) > room) {
        lines.push(line)
        line = ''
      }
      line += char
    }
  }
  if (line) lines.push(line)
  return lines
}

/**
 * İlk saniyelerde üstte duran yazı; ölçüler görüntünün gerçek pikselleridir. En çok 3 satır: sığmazsa küçülür.
 * text, clean'den geçmiş olmalı. bottom: yazının alt kenarı (görüntü yüksekliğine oranla).
 */
export function headlineAss(text: string, width: number, height: number): { ass: string; lines: string[]; bottom: number } {
  const side = Math.round(width * 0.055)
  // Tam dikey görüntünün üstünde uygulama başlıkları durur.
  const top = Math.round(height * (height / width > 1.5 ? 0.12 : 0.06))
  let size = Math.max(8, Math.round(Math.min(width, height) * 0.075))
  let lines = fit(text, (width - 2 * side) / size)
  while (lines.length > HEADLINE_LINES && size > 8) {
    size = Math.floor(size * 0.92)
    lines = fit(text, (width - 2 * side) / size)
  }
  const style = `H,Segoe UI,${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,${Math.max(1, Math.round(size / 14))},0,8,${side},${side},${top},1`
  const event = `Dialogue: 0,${assTime(0)},${assTime(HEADLINE_SECONDS)},H,,0,0,0,,${lines.join('\\N')}`
  // Satırları biz böleriz (WrapStyle 2): libass dördüncü satır açmasın.
  return { ass: assFile([width, height], style, [event], ['WrapStyle: 2']), lines, bottom: (top + lines.length * size) / height }
}
