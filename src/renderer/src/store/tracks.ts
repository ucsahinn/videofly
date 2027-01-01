import type { RankTrack } from '@shared/types'
import { create } from 'zustand'
import { api } from '../api'
import { dict, toast } from './actions'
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

export async function removeTrack(id: string): Promise<void> {
  try {
    await api().removeRank(id)
  } catch {
    toast(dict().subs.operationFailed)
  }
  await loadTracks()
}
