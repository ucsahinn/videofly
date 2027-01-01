/** Konuşmadan altyazı: whisper çıktısını okuma, uydurma ayıklama, SRT ve sözcük vurgulu ASS. */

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
 * aynı cümleyi (whisper'ın sessizlikte uydurduğu) atar.
 */
export function sentences(words: Word[]): Word[][] {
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
export function toSrt(words: Word[], width = 42): string {
  const cues: Word[][] = []
  for (const sentence of sentences(words)) {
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
function groups(words: Word[], chars: number): Word[][] {
  const out: Word[][] = []
  for (const sentence of sentences(words)) {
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

/** Ölçüler subtitleFilter ile aynı 384x288 betik alanında; konuşulan sözcük vurgu renginde. */
export function toAss(words: Word[], portrait: boolean): string {
  // Dikeyde alt kısım uygulama düğmeleriyle kapanır: yazı yukarıda durur.
  const [size, side, bottom, chars] = portrait ? [14, 20, 60, 24] : [20, 10, 18, 40]
  const all = groups(words, chars)
  const events = all.flatMap((group, g) => {
    return group.map((word, i) => {
      const end = group[i + 1]?.start ?? holdUntil(word.end, all[g + 1]?.[0]!.start)
      const text = group.map((w, j) => (j === i ? `{\\c${ACCENT}}${w.text}{\\r}` : w.text)).join(' ')
      return `Dialogue: 0,${assTime(word.start)},${assTime(end)},D,,0,0,0,,${text}`
    })
  })
  return [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 384', 'PlayResY: 288', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: D,Segoe UI,${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,1,0,2,${side},${side},${bottom},1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events, ''
  ].join('\n')
}
