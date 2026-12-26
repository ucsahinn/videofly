import type { Diagnostic } from '@shared/types'
import type { Dict } from '../i18n'

export type Fix = keyof Dict['diagnose']['fix']
export interface Explained { what: string; next?: string; fix?: Fix }

const FIXES: Partial<Record<Diagnostic['id'], Fix>> = { engine: 'engine', folder: 'folder', disk: 'folder', proxy: 'proxy', update: 'update' }

/** Sonucu kullanıcıya söylenecek cümleye, yapılacak işe ve varsa düğmeye çevirir. */
export function explain(t: Dict, result: Diagnostic, proxy: string): Explained {
  const text = t.diagnose[result.id]
  const measured = (what: string) => (result.detail ? `${what} (${result.detail}).` : `${what}.`)
  if (result.status === 'ok') return { what: measured(text.ok) }
  if (result.id === 'youtube') {
    if (result.code === 'bot_check' || result.code === 'login_required') {
      return { what: measured(t.diagnose.youtubeCheck.what), next: t.diagnose.youtubeCheck.next, fix: 'youtube' }
    }
    // Ağ sorunu motoru güncellemekle çözülmez; vekil açıksa ilk şüpheli odur.
    if (result.code === 'network') {
      return { what: measured(text[result.status]), next: proxy ? t.diagnose.proxy.next : t.diagnose.internet.next, fix: proxy ? 'proxy' : undefined }
    }
    return { what: measured(text[result.status]), next: text.next, fix: 'engine' }
  }
  // Sürüm bilgisi alınamadıysa yeni sürüm var denmez.
  if (result.id === 'update' && result.code) return { what: `${text.fail}.`, next: t.diagnose.internet.next }
  // Vekil açıkken internet hatasının ilk şüphelisi vekildir.
  const fix = result.id === 'internet' && proxy ? 'proxy' : FIXES[result.id]
  return { what: measured(text[result.status]), next: text.next, fix }
}
