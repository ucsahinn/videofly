const KEY = 'explore-seen'

let before: number | undefined
let read = false

/** Keşfet'e bir önceki oturumda bakılan an. Oturum boyunca aynı kalır: "yeni" işaretleri bakarken silinmesin. */
export function lastLook(now = Date.now()): number | undefined {
  if (read) return before
  read = true
  try {
    const value = Number(localStorage.getItem(KEY))
    before = value > 0 && value <= now ? value : undefined
    localStorage.setItem(KEY, String(now))
  } catch {
    // Saklanamıyorsa hiçbir şey yeni sayılmaz.
  }
  return before
}
