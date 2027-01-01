/** Yükleme taslağı: hedef sözcük, etiket (#), konuşma metni ve süre. DOM'suz; puan üretmez. */
import { fold, words } from '@shared/insights'

/** Aksansız biçim: "yazilim" ile "yazılım" eşleşsin. */
const plain = (word: string): string => word.replace(/[çğöşüâîû]/g, (c) => ({ ç: 'c', ğ: 'g', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' })[c]!)
const tokens = (text: string): string[] => words(text).map(plain)

/** Sık çekim ve yapım ekleri, aksansız. "kar" sözcüğü "karpuz" ile eşleşmesin diye kalanın tümü ek olmalı. */
const SUFFIXES = /^(?:lar|ler|lik|luk|ci|cu|li|lu|siz|suz|dan|den|tan|ten|nda|nde|ndan|nden|da|de|ta|te|nin|nun|in|un|imiz|umuz|iniz|unuz|im|um|si|su|ni|nu|na|ne|yi|yu|ya|ye|yla|yle|la|le|ki|ca|ce|ma|me|mak|mek|mi|mu|dir|dur|tir|tur|di|du|ti|tu|mis|mus|iyor|uyor|yor|acak|ecek|a|e|i|u|n|m)*$/
/** Ünlüyle başlayan ekte yumuşayan son harf: kitap/kitabı, dert/derdi, ekmek/ekmeği, renk/rengi. */
const SOFT: Record<string, string> = { p: 'b', t: 'd', k: 'g' }

function sameWord(token: string, word: string): boolean {
  if (token === word) return true
  if (word.length < 2 || token.length - word.length > 14) return false
  if (token.startsWith(word)) {
    const rest = token.slice(word.length)
    // İngilizce çoğul yalnız tek başına.
    return rest === 's' || rest === 'es' || SUFFIXES.test(rest)
  }
  const soft = SOFT[word.at(-1)!]
  if (!soft || word.length < 3 || !token.startsWith(word.slice(0, -1) + soft)) return false
  const rest = token.slice(word.length)
  return /^[aeiu]/.test(rest) && SUFFIXES.test(rest)
}

/** together: sözcükler sırayla yan yana. apart: hepsi var ama dağınık. */
export type Match = 'together' | 'apart' | 'none'

export function matchKeyword(text: string, keyword: string): Match {
  const wanted = tokens(keyword)
  const found = tokens(text)
  if (!wanted.length) return 'none'
  if (found.some((_, i) => wanted.every((word, j) => found[i + j] !== undefined && sameWord(found[i + j]!, word)))) return 'together'
  return wanted.every((word) => found.some((token) => sameWord(token, word))) ? 'apart' : 'none'
}

export const INTRO_LINES = 2
export const INTRO_CHARS = 200
/** Açıklamanın listede ilk görünen kısmı. */
export const intro = (description: string): string =>
  description.split(/\r?\n/).filter((line) => line.trim()).slice(0, INTRO_LINES).join('\n').slice(0, INTRO_CHARS)

export interface KeywordCheck { field: 'title' | 'intro' | 'tags'; state: Match | 'later' }

/** Boş alan denetlenmez. "later": ilk satırlarda yok, açıklamanın devamında var. */
export function keywordChecks(keyword: string, title: string, description: string, tags: string[]): KeywordCheck[] {
  if (!tokens(keyword).length) return []
  const found: KeywordCheck[] = []
  if (title.trim()) found.push({ field: 'title', state: matchKeyword(title, keyword) })
  if (description.trim()) {
    const first = matchKeyword(intro(description), keyword)
    found.push({ field: 'intro', state: first === 'none' && matchKeyword(description, keyword) !== 'none' ? 'later' : first })
  }
  if (tags.length) {
    // Bir etiketin içinde tam geçmesi aranır; iki ayrı etikete bölünmüşse "dağınık".
    const inOne = tags.some((tag) => matchKeyword(tag, keyword) === 'together')
    found.push({ field: 'tags', state: inOne ? 'together' : matchKeyword(tags.join(' '), keyword) === 'none' ? 'none' : 'apart' })
  }
  return found
}

/** support.google.com/youtube/answer/6390658: bundan fazlasında YouTube hiçbirini saymaz. */
export const HASHTAG_LIMIT = 60

/** Bağlantı içindeki # ve yalnız rakamdan oluşanlar ("#1") etiket sayılmaz. */
export const hashtags = (text: string): string[] =>
  (text.normalize('NFC').match(/(?<![\p{L}\p{M}\p{N}_&/#?=.-])#[\p{L}\p{M}\p{N}_]+/gu) ?? []).filter((tag) => /\p{L}/u.test(tag))

export function hashtagReport(title: string, description: string): { all: string[]; tooMany: boolean; repeated: string[] } {
  const all = hashtags(`${title}\n${description}`)
  const keys = all.map(fold)
  return {
    all,
    tooMany: all.length > HASHTAG_LIMIT,
    repeated: [...new Map(all.flatMap((tag, i) => (keys.indexOf(keys[i]!) !== i ? [[keys[i]!, tag] as const] : []))).values()]
  }
}

export const DEFAULT_WPM = 150
export const MIN_WPM = 60
export const MAX_WPM = 300

/** "Excel'de" ve "3,5" tek sözcüktür. */
export const countWords = (text: string): number => text.match(/[\p{L}\p{M}\p{N}]+(?:['’.,-][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0

/** Hız aralık dışındaysa süre uydurulmaz. */
export const speakingSeconds = (count: number, wpm: number): number | undefined =>
  wpm >= MIN_WPM && wpm <= MAX_WPM ? (count / wpm) * 60 : undefined

/** "12:34" ya da "1:02:03". Başka yazım: undefined. */
export function parseDuration(text: string): number | undefined {
  const match = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(text.trim())
  if (!match || (match[1] !== undefined && Number(match[2]) > 59)) return undefined
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3])
}
