import type { RankTrack } from '@shared/types'
import { create } from 'zustand'
import { api } from '../api'
import { dict, toast } from './actions'
import { useStore } from './store'
import { TRACK_LIMIT } from '../lib/rank'

interface Tracks { list: RankTrack[] }
export const useTracks = create<Tracks>(() => ({ list: [] }))

export async function loadTracks(): Promise<void> {
  try {
    const result = await api().rankTracks()
    if (result.ok) useTracks.setState({ list: result.value })
  } catch {
    // Geçmiş gösterilemiyorsa bölüm boş kalır.
  }
}

export async function setDaily(track: RankTrack, daily: boolean): Promise<void> {
  const full = daily && useTracks.getState().list.filter((t) => t.daily).length >= TRACK_LIMIT
  if (full) return void toast(dict().research.track.full)
  try {
    const result = await api().trackRank(track.id, daily)
    if (!result.ok) toast(dict().subs.operationFailed)
  } catch {
    toast(dict().subs.operationFailed)
  }
  await loadTracks()
}

/** Sıra geçmişi geri gelmez: önce sorulur. */
export function removeTrack(track: RankTrack): void {
  const t = dict()
  const run = async () => {
    try {
      await api().removeRank(track.id)
    } catch {
      toast(dict().subs.operationFailed)
    }
    await loadTracks()
  }
  useStore.setState({
    dialog: { type: 'confirm', title: t.research.rankRemove.title, body: t.research.rankRemove.body(track.title), action: t.research.track.remove, run: () => void run() }
  })
}
