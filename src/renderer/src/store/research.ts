import type { ChannelSave, Idea, Research, ErrorCode, SavedChannel } from '@shared/types'
import { create } from 'zustand'
import { api } from '../api'
import { savedChannelsText } from '../i18n/savedChannels'
import { recoverFocus } from '../lib/focus'
import type { Place } from '../lib/place'
import { createSequencer } from '../lib/research'
import { dict, toast } from './actions'
import { useNiche } from './niche'
import { useStore, type ResearchState } from './store'

export type Tool = 'feed' | 'niche' | 'preflight' | 'trial' | 'studio' | 'ranks' | 'saved'

/** Başlangıç sayfasında açık araç. asked: başka yerden istendi, odak da oraya taşınacak. */
export const useTool = create<{ tool: Tool; asked: boolean }>(() => ({ tool: 'feed', asked: false }))

/** Rapora giderken başlangıç sayfasında kalınan yer. */
export const home: { place?: Place } = {}

export function setTool(tool: Tool): void {
  useTool.setState({ tool })
}

export function openTool(tool: Tool): void {
  setTool(tool)
  useTool.setState({ asked: true })
}

useNiche.subscribe((state, before) => {
  if (state.reveal && !before.reveal) openTool('niche')
})

const next = createSequencer()
const set = (patch: Partial<ResearchState>) => useStore.setState((s) => ({ research: { ...s.research, ...patch } }))

const EMPTY_RESEARCH: ResearchState = { field: '', query: '', loading: false, result: null, error: null, back: [] }

/** push: açık rapor "Geri" için saklanır (listeden incelemeye geçiş). Yoksa yeni bir araştırmadır. */
/** push: süren rapor Geri geçmişine girer; 'keep': aynı şey yeniden denenir, geçmiş olduğu gibi kalır. */
export async function runResearch(text: string, push: boolean | 'keep' = false): Promise<void> {
  const query = text.trim()
  if (!query) return resetResearch()
  const current = next()
  const { research } = useStore.getState()
  const back = !push ? [] : push === 'keep' ? research.back : research.result ? [...research.back, research.result].slice(-10) : research.back
  set({ field: query, query, loading: true, error: null, result: null, back })
  let reply: Awaited<ReturnType<ReturnType<typeof api>['research']>>
  try {
    reply = await api().research(query)
  } catch {
    reply = { ok: false, error: { code: 'unknown', detail: '' } }
  }
  if (!current()) return
  if (reply.ok) set({ loading: false, result: reply.value })
  else if (reply.error.detail === 'aborted') restore()
  else set({ loading: false, error: reply.error })
}

/** Vazgeçilen ya da geri dönülen yer: bir önceki rapor, yoksa başlangıç. */
function restore(): void {
  const { back } = useStore.getState().research
  const result: Research | null = back.at(-1) ?? null
  set({ loading: false, error: null, result, back: back.slice(0, -1), ...(!result && { query: '' }) })
}

function stop(): void {
  next()
  // Boş metin yalnız süren isteği durdurur.
  if (useStore.getState().research.loading) void api().research('').catch(() => undefined)
}

export function cancelResearch(): void {
  stop()
  restore()
}

export const backResearch = cancelResearch

export function resetResearch(): void {
  stop()
  set(EMPTY_RESEARCH)
}

/** Araştır'ın başlangıç sayfasını açar. Açık rapor "Geri"de kalır; süren arama durursa söylenir. */
export function showResearchStart(): void {
  const { research } = useStore.getState()
  const stopped = research.loading ? research.query : ''
  stop()
  const back = research.result ? [...research.back, research.result].slice(-10) : research.back
  set({ ...EMPTY_RESEARCH, back })
  // Bildirimle gelinince akış baştan açılır; bir araç ayrıca istendiyse o kalır.
  home.place = undefined
  if (!useTool.getState().asked) setTool('feed')
  if (stopped) {
    const t = dict().research
    toast(t.stopped(stopped), {
      sticky: true,
      actions: [{ label: t.resume, run: () => { useStore.setState({ view: 'research' }); void runResearch(stopped, true) } }]
    })
  }
  if (typeof requestAnimationFrame === 'function') recoverFocus()
}

const IDEA_LIMIT = 500

export async function saveIdea(video: Omit<Idea, 'savedAt' | 'note'>): Promise<void> {
  try {
    const result = await api().saveIdea(video)
    if (!result.ok) {
      if (useStore.getState().ideas.length >= IDEA_LIMIT) return void toast(dict().research.ideaLimit)
      return failed(result.error.code)
    }
    const idea = result.value
    useStore.setState((s) => ({ ideas: s.ideas.some((i) => i.id === idea.id) ? s.ideas : [idea, ...s.ideas], announcement: dict().research.saved }))
  } catch {
    failed('unknown')
  }
}

export const draftNote = (id: string, note: string): void => useStore.setState((s) => ({ noteDrafts: { ...s.noteDrafts, [id]: note } }))

/** Taslak yalnız kaydı başarılı olunca silinir. */
export async function commitNote(id: string): Promise<boolean> {
  const { noteDrafts, ideas } = useStore.getState()
  const note = noteDrafts[id]
  const idea = ideas.find((i) => i.id === id)
  if (note === undefined || !idea) return false
  try {
    if (note !== idea.note) await api().noteIdea(id, note)
    useStore.setState((s) => {
      const drafts = { ...s.noteDrafts }
      if (drafts[id] === note) delete drafts[id]
      return { noteDrafts: drafts, ideas: s.ideas.map((i) => (i.id === id ? { ...i, note } : i)) }
    })
    return note !== idea.note
  } catch {
    toast(dict().research.noteFailed)
    return false
  }
}

/** Başarısızsa eski değer durur; başarılıysa ana sürecin döndürdüğü kayıt yazılır. */
export async function updateIdea(id: string, patch: Parameters<ReturnType<typeof api>['updateIdea']>[1]): Promise<boolean> {
  try {
    const result = await api().updateIdea(id, patch)
    if (!result.ok) {
      failed(result.error.code)
      return false
    }
    useStore.setState((s) => ({ ideas: s.ideas.map((i) => (i.id === id ? result.value : i)) }))
    return true
  } catch {
    failed('unknown')
    return false
  }
}

/** onRemoved: silinen kayıt, yazılmakta olan notuyla; geri almak için. */
export function removeIdea(idea: Idea, onRemoved: (idea: Idea) => void): void {
  const t = dict()
  const run = async () => {
    try {
      const removed = { ...idea, note: useStore.getState().noteDrafts[idea.id] ?? idea.note }
      await api().removeIdea(idea.id)
      useStore.setState((s) => {
        const drafts = { ...s.noteDrafts }
        delete drafts[idea.id]
        return { noteDrafts: drafts, ideas: s.ideas.filter((i) => i.id !== idea.id) }
      })
      onRemoved(removed)
    } catch {
      failed('unknown')
    }
  }
  // Notu olan kayıt tek tıkla silinmez.
  if (!(useStore.getState().noteDrafts[idea.id] ?? idea.note).trim()) return void run()
  useStore.setState({
    dialog: { type: 'confirm', title: t.research.removeIdeaTitle, body: t.research.removeIdeaBody(idea.title), action: t.research.removeIdea, run: () => void run() }
  })
}

export async function restoreIdea(idea: Idea): Promise<boolean> {
  try {
    const result = await api().restoreIdea(idea)
    if (!result.ok) {
      failed(result.error.code)
      return false
    }
    useStore.setState((s) => ({ ideas: [result.value, ...s.ideas.filter((i) => i.id !== idea.id)] }))
    return true
  } catch {
    failed('unknown')
    return false
  }
}

const CHANNEL_LIMIT = 500
const channelText = () => savedChannelsText[useStore.getState().settings.language]
/** Video ve kanal notu taslakları aynı sözlükte durur. */
export const channelDraft = (id: string) => `channel:${id}`

const putChannel = (item: SavedChannel) =>
  useStore.setState((s) => ({ savedChannels: s.savedChannels.some((c) => c.id === item.id) ? s.savedChannels.map((c) => (c.id === item.id ? item : c)) : [item, ...s.savedChannels] }))

export async function saveChannel(channel: ChannelSave): Promise<void> {
  try {
    const result = await api().saveChannel(channel)
    if (!result.ok) {
      if (useStore.getState().savedChannels.length >= CHANNEL_LIMIT) return void toast(channelText().limit)
      return failed(result.error.code)
    }
    putChannel(result.value)
    useStore.setState({ announcement: channelText().saved(result.value.title) })
  } catch {
    failed('unknown')
  }
}

export async function commitChannelNote(id: string): Promise<boolean> {
  const key = channelDraft(id)
  const { noteDrafts, savedChannels } = useStore.getState()
  const note = noteDrafts[key]
  const channel = savedChannels.find((c) => c.id === id)
  if (note === undefined || !channel) return false
  try {
    if (note !== channel.note) await api().noteSavedChannel(id, note)
    useStore.setState((s) => {
      const drafts = { ...s.noteDrafts }
      if (drafts[key] === note) delete drafts[key]
      return { noteDrafts: drafts, savedChannels: s.savedChannels.map((c) => (c.id === id ? { ...c, note } : c)) }
    })
    return note !== channel.note
  } catch {
    toast(dict().research.noteFailed)
    return false
  }
}

export async function tagChannel(id: string, tags: string[]): Promise<boolean> {
  try {
    const result = await api().updateSavedChannel(id, { tags })
    if (!result.ok) {
      failed(result.error.code)
      return false
    }
    putChannel(result.value)
    return true
  } catch {
    failed('unknown')
    return false
  }
}

/** Silinen kaydı, yazılmakta olan notuyla birlikte geri alınabilsin diye döndürür. */
export async function removeChannel(channel: SavedChannel): Promise<SavedChannel | null> {
  const removed = { ...channel, note: useStore.getState().noteDrafts[channelDraft(channel.id)] ?? channel.note }
  try {
    await api().removeSavedChannel(channel.id)
    useStore.setState((s) => {
      const drafts = { ...s.noteDrafts }
      delete drafts[channelDraft(channel.id)]
      return { noteDrafts: drafts, savedChannels: s.savedChannels.filter((c) => c.id !== channel.id) }
    })
    return removed
  } catch {
    failed('unknown')
    return null
  }
}

export async function restoreChannel(channel: SavedChannel): Promise<boolean> {
  try {
    const result = await api().restoreSavedChannel(channel)
    if (!result.ok) {
      failed(result.error.code)
      return false
    }
    putChannel(result.value)
    return true
  } catch {
    failed('unknown')
    return false
  }
}

function failed(code: ErrorCode): void {
  const error = code === 'unknown' ? dict().subs.operationFailed : `${dict().errors[code].what} ${dict().errors[code].next}`
  toast(error)
}

export async function watchChannel(url: string): Promise<void> {
  try {
    const result = await api().watchChannel(url)
    if (!result.ok && result.error.detail === 'aborted') return
    if (!result.ok) return result.error.detail === 'watch_limit' ? toast(dict().research.watchLimit) : failed(result.error.code)
    const item = result.value
    useStore.setState((s) => ({ watched: s.watched.some((w) => w.id === item.id) ? s.watched : [item, ...s.watched], announcement: dict().research.watching(item.title) }))
  } catch {
    failed('unknown')
  }
}

export function unwatchChannel(id: string, title: string): void {
  const t = dict()
  useStore.setState({
    dialog: {
      type: 'confirm',
      title: t.research.unwatchTitle,
      body: t.research.unwatchBody(title),
      action: t.research.unwatch,
      run: () => void api().unwatchChannel(id).catch(() => failed('unknown'))
    }
  })
}

export async function checkWatched(id?: string): Promise<void> {
  try {
    await api().checkWatched(id)
  } catch {
    failed('unknown')
  }
}

export async function copyText(text: string, done: string): Promise<void> {
  try {
    await api().copyText(text)
    toast(done)
  } catch {
    failed('unknown')
  }
}

export const saveCsv = (name: string, text: string): Promise<void> => saveFile(name, text, dict().research.csvSaved)

export async function saveFile(name: string, text: string, done: string): Promise<void> {
  try {
    const result = await api().saveText(name, text)
    if (!result.ok) failed(result.error.code)
    else if (result.value) toast(done)
  } catch {
    failed('unknown')
  }
}
