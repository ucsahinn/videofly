export interface Release { tag_name?: string; published_at?: string; draft?: boolean; prerelease?: boolean }

const MIN_AGE = 2 * 86_400_000
const TAG = /^\d{4}\.\d{2}\.\d{2}(\.\d+)?$/

/** Otomatik güncelleme en az iki gündür yayında olan sürümü alır: bozuk ya da ele geçirilmiş yayın fark edilsin. */
export function matureTag(releases: Release[], now: number): string | undefined {
  return releases
    .filter((r) => !r.draft && !r.prerelease && TAG.test(r.tag_name ?? '') && now - Date.parse(r.published_at ?? '') >= MIN_AGE)
    .map((r) => r.tag_name!)
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]
}

export const isNewer = (tag: string, installed: string): boolean => tag.localeCompare(installed, 'en', { numeric: true }) > 0
