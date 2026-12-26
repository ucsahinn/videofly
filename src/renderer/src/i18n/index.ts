import type { ErrorCode } from '@shared/types'
import { canConnect } from '../lib/sites'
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
  youtube: 'YouTube', instagram: 'Instagram', x: 'X', tiktok: 'TikTok', facebook: 'Facebook', vimeo: 'Vimeo', reddit: 'Reddit', twitch: 'Twitch',
  'soundcloud.com': 'SoundCloud', 'bandcamp.com': 'Bandcamp', 'mixcloud.com': 'Mixcloud', 'audiomack.com': 'Audiomack', 'dailymotion.com': 'Dailymotion'
}

export function siteName(site: string): string {
  return SITES[site] ?? site
}

/** Hata metni; doğrulama isteyen site adıyla yazılır. */
export function errorText(t: Dict, code: ErrorCode, site?: string, audio?: boolean): { what: string; next: string } {
  const base = code === 'no_video' && audio ? t.silentAudio : t.errors[code]
  if (code !== 'bot_check' || !site) return base
  return {
    what: site === 'youtube' ? t.botCheck.youtube : base.what,
    next: canConnect(code, site) ? `${base.next} ${t.botCheck.connect}` : base.next
  }
}
