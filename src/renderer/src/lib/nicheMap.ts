/** Konu x kanal haritası ve "siz nerede olurdunuz" sırası. Yalnız gelen veriden; puan yok. */
import { fold, median, words } from '@shared/insights'
import type { NicheChannel, NicheResearch, ResearchVideo } from '@shared/types'

export interface MapColumn {
  term: string
  /** Başlıkta hepsi aranan sözcükler, karşılaştırma biçiminde. */
  needles: string[]
  /** Aynı sözcükler yazıldığı gibi: ekranda "yapımı" noktalı i'ye dönmesin. */
  shown: string[]
}
export interface MapCell {
  videos: ResearchVideo[]
  /** İzlenmesi bilinen video yoksa yok. */
  median?: number
}
export interface MapRow { channel: NicheChannel; cells: (MapCell | undefined)[] }
export interface NicheMapData {
  columns: MapColumn[]
  rows: MapRow[]
  /** Hücre ortancalarının en büyüğü; koyuluk buna göre. */
  max: number
}

/** Alt aramaların hepsi ana konunun sonuçlarıdır; onlarda yalnız eklenen sözcük aranır ("fiyatları"). */
export function mapColumns(mainTerm: string, branches: NicheResearch['branches']): MapColumn[] {
  const main = new Set(words(mainTerm))
  const seen = new Set<string>()
  return branches.flatMap(({ term }) => {
    const all = (term.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? []).map((text) => ({ text, key: fold(text) }))
    const added = all.filter((w) => !main.has(w.key))
    const used = added.length ? added : all
    const needles = used.map((w) => w.key)
    const key = needles.join(' ')
    if (!key || seen.has(key)) return []
    seen.add(key)
    return [{ term, needles, shown: used.map((w) => w.text) }]
  })
}

/** Ek almış sözcük sayılır ("kulübe" → "kulübeye"); iki harfliler yalnız tam eşleşir. */
export function titleMatches(title: string, needles: string[]): boolean {
  const found = words(title)
  return needles.length > 0 && needles.every((n) => found.some((w) => w === n || (n.length >= 3 && w.startsWith(n))))
}

export function buildMap(mainTerm: string, branches: NicheResearch['branches'], channels: NicheChannel[]): NicheMapData {
  const columns = mapColumns(mainTerm, branches)
  const rows = channels.map((channel) => ({
    channel,
    cells: columns.map((column): MapCell | undefined => {
      const videos = channel.videos
        .filter((v) => titleMatches(v.title, column.needles))
        .map((v) => ({ ...v, author: v.author ?? channel.title, channelUrl: v.channelUrl ?? channel.url }))
        .sort((a, b) => (b.views ?? -1) - (a.views ?? -1))
      return videos.length ? { videos, median: median(videos.flatMap((v) => v.views ?? [])) } : undefined
    })
  }))
  const max = Math.max(0, ...rows.flatMap((r) => r.cells.map((c) => c?.median ?? 0)))
  return { columns, rows, max }
}

/** 1-4: sarının koyuluk basamağı. 0: izlenmesi bilinmiyor, renk yok. */
export const heatLevel = (value: number | undefined, max: number): 0 | 1 | 2 | 3 | 4 =>
  value === undefined || max <= 0 ? 0 : (Math.min(4, Math.max(1, Math.ceil((value / max) * 4))) as 1 | 2 | 3 | 4)

export interface PlaceRow { url: string; title: string; value: number; you: boolean }
export interface Standing {
  /** Eşit değerler aynı sırayı paylaşır. */
  rank: number
  /** Siz dahil sıraya giren sayısı. */
  total: number
  /** Değeri bilinmediği için sıraya girmeyen kanal. */
  unknown: number
  rows: PlaceRow[]
}

/** own: kendi kanalınız listedeyse iki kez sayılmasın. */
export function standing(channels: NicheChannel[], by: 'followers' | 'medianViews', mine: number, own?: string): Standing {
  const others = channels.filter((c) => c.url !== own)
  const known = others.flatMap((c) => {
    const value = c[by]
    // Ortancada 0, "hiç izlenme bilinmiyor" demektir.
    return value === undefined || (by === 'medianViews' && value <= 0) ? [] : [{ url: c.url, title: c.title, value, you: false }]
  })
  const rows = [...known, { url: '', title: '', value: mine, you: true }].sort((a, b) => b.value - a.value || Number(b.you) - Number(a.you))
  return { rank: known.filter((r) => r.value > mine).length + 1, total: rows.length, unknown: others.length - known.length, rows }
}
