/** Kaydedilenler: ekran görünümü ile kanal ve kapak panosunun saf kuralları. */
import { create } from 'zustand'
import { fold } from '@shared/insights'
import type { ChannelResearch, ChannelSave, Idea, SavedChannel, WatchedChannel } from '@shared/types'
import { videoIdOf } from './discover'
import { sameChannel } from './research'

export const COMPARE_MIN = 2
export const COMPARE_MAX = 4

/** Araştırmadan dönünce görünüm değişmesin. */
export const useSavedView = create<{
  kind: 'videos' | 'channels'
  view: 'board' | 'list' | 'covers'
  grouped: boolean
}>(() => ({ kind: 'videos', view: 'board', grouped: false }))

/** Rapordan kayıt: sayılar o an ekranda görülenlerdir; TikTok hesabı kaydedilmez. */
export function channelFrom(data: ChannelResearch, watched?: WatchedChannel): ChannelSave {
  return {
    url: data.url,
    title: data.title,
    coverId: [...data.videos, ...data.shorts].map((v) => videoIdOf(v.url)).find(Boolean),
    followers: data.followers ?? watched?.followers?.at(-1)?.count,
    medianViews: data.medianViews
  }
}

export const findSaved = (list: SavedChannel[], url: string): SavedChannel | undefined => list.find((c) => sameChannel(c.url, url))

/** En son kaydedilen önde; etiket verilirse yalnız onu taşıyanlar. */
export const listChannels = (list: SavedChannel[], tag: string): SavedChannel[] =>
  list.filter((c) => !tag || c.tags?.some((t) => fold(t) === fold(tag))).sort((a, b) => b.savedAt - a.savedAt)

export function tagsIn(list: { tags?: string[] }[]): string[] {
  const tags = new Map<string, string>()
  for (const tag of list.flatMap((item) => item.tags ?? [])) if (!tags.has(fold(tag))) tags.set(fold(tag), tag)
  return [...tags.values()].sort((a, b) => a.localeCompare(b, 'tr'))
}

/** Çok etiketli kapak her etiketin altında görünür; etiketsizler (tag: '') sonda. */
export function tagGroups(ideas: Idea[], only = ''): { tag: string; ideas: Idea[] }[] {
  const groups = tagsIn(ideas)
    .filter((tag) => !only || fold(tag) === fold(only))
    .map((tag) => ({ tag, ideas: ideas.filter((i) => i.tags?.some((t) => fold(t) === fold(tag))) }))
  const untagged = only ? [] : ideas.filter((i) => !i.tags?.length)
  return untagged.length ? [...groups, { tag: '', ideas: untagged }] : groups
}

/** Seçimi açıp kapatır; dördüncüden sonrası eklenmez. */
export function togglePick(picked: string[], id: string): string[] {
  if (picked.includes(id)) return picked.filter((p) => p !== id)
  return picked.length < COMPARE_MAX ? [...picked, id] : picked
}

/** Silinen kayıt seçimde kalmaz; sıra seçilme sırasıdır. */
export const pickedIdeas = (ideas: Idea[], picked: string[]): Idea[] => picked.flatMap((id) => ideas.find((i) => i.id === id) ?? [])
