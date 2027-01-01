/** Bir sayfada kalınan yer: kaydırma ve odaktaki öğe (adıyla ve aynı adlılar arasındaki sırasıyla). */
export interface Place {
  top: number
  key?: string
  nth: number
}

export const placeKeys = (elements: { tagName: string; textContent: string | null; getAttribute(name: string): string | null }[]): string[] =>
  elements.map((el) => `${el.tagName}:${el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''}`)

/** Bulunamazsa -1. */
export function findPlace(keys: string[], place: Place): number {
  let seen = 0
  return keys.findIndex((key) => key === place.key && seen++ === place.nth)
}
