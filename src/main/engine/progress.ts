export interface PlannedStream { formatId: string; bytes?: number }

export interface ProgressSample {
  formatId: string
  entry: number
  downloaded: number
  total?: number
  finished: boolean
}

export interface ProgressState { fraction: number | null; bytesDone: number; bytesTotal?: number }

/** İndirme bitince birleştirme payı kalır. */
const DOWNLOAD_SHARE = 0.99

/** Ayrı görüntü/ses akışlarını ve çok videolu gönderileri tek, geri gitmeyen orana toplar. */
export class ProgressAggregator {
  private entries = 1
  private entry = 1
  private plan: PlannedStream[] = []
  private seen = new Map<string, { downloaded: number; total?: number; finished: boolean }>()
  private doneBytes = 0
  private best = 0

  start(entry: number, entries: number, plan: PlannedStream[]): void {
    if (entry !== this.entry) {
      for (const s of this.seen.values()) this.doneBytes += s.downloaded
      this.seen.clear()
    }
    this.entry = entry
    this.entries = Math.max(1, entries, entry)
    this.plan = plan
  }

  update(sample: ProgressSample): ProgressState {
    const previous = this.seen.get(sample.formatId)
    this.seen.set(sample.formatId, {
      downloaded: Math.max(sample.downloaded, previous?.downloaded ?? 0),
      total: sample.total ?? previous?.total,
      finished: sample.finished || (previous?.finished ?? false)
    })
    const ids = this.plan.length ? this.plan.map((p) => p.formatId) : [...this.seen.keys()]
    for (const id of this.seen.keys()) if (!ids.includes(id)) ids.push(id)

    const sizes = ids.map((id) => this.seen.get(id)?.total ?? this.plan.find((p) => p.formatId === id)?.bytes)
    const known = sizes.every((s): s is number => s !== undefined && s > 0)
    let done = 0
    let total = 0
    ids.forEach((id, i) => {
      const s = this.seen.get(id)
      // Boyut bilinmiyorsa her akışa eşit ağırlık.
      const weight = known ? sizes[i]! : 1
      const size = sizes[i]
      const part = !s ? 0 : s.finished ? 1 : size ? Math.min(1, s.downloaded / size) : 0
      done += part * weight
      total += weight
    })
    const anySize = [...this.seen.values()].some((s) => s.total || s.finished) || known
    if (anySize && total > 0) {
      const overall = ((this.entry - 1 + done / total) / this.entries) * DOWNLOAD_SHARE
      this.best = Math.max(this.best, overall)
    }
    const current = [...this.seen.values()].reduce((a, s) => a + s.downloaded, 0)
    return {
      fraction: anySize ? this.best : null,
      bytesDone: this.doneBytes + current,
      bytesTotal: known && this.entries === 1 ? sizes.reduce<number>((a, b) => a + (b ?? 0), 0) : undefined
    }
  }
}
