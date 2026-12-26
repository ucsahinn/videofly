import { resolve } from 'node:path'

const same = (path: string) => resolve(path).toLowerCase()

/**
 * Arayüzden gelen yol yalnız zaten bilinen ya da bu oturumda seçiciyle seçilmişse kabul edilir.
 * Böylece ele geçirilmiş bir arayüz dosyaları başka yere (özellikle ağ paylaşımına) yazdıramaz.
 */
export class PathGate {
  private picked = new Set<string>()

  constructor(private readonly known: () => string[]) {}

  pick(path: string): void {
    this.picked.add(same(path))
  }

  allows(value: unknown): value is string {
    if (typeof value !== 'string' || !value) return false
    const wanted = same(value)
    return this.picked.has(wanted) || this.known().some((k) => !!k && same(k) === wanted)
  }

  /** İzinli olmayan yol alanını yamadan çıkarır; alan eski değerinde kalır. */
  strip(patch: Record<string, unknown>, ...fields: string[]): Record<string, unknown> {
    const out = { ...patch }
    for (const field of fields) if (out[field] !== '' && !this.allows(out[field])) delete out[field]
    return out
  }
}
