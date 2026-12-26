import { useStore } from '../store/store'
import { en } from './en'
import { tr, type Dict } from './tr'

export type { Dict }
export const dictionaries = { tr, en }

export function useLang() {
  return useStore((s) => s.settings.language)
}

export function useT(): Dict {
  return dictionaries[useLang()]
}

const SITES: Record<string, string> = {
  youtube: 'YouTube', instagram: 'Instagram', x: 'X', tiktok: 'TikTok', facebook: 'Facebook', vimeo: 'Vimeo', reddit: 'Reddit', twitch: 'Twitch'
}

export function siteName(site: string): string {
  return SITES[site] ?? site
}
