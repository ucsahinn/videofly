import { describe, expect, it } from 'vitest'
import { parsePlan } from '../../src/main/engine/download'
import { ProgressAggregator } from '../../src/main/engine/progress'

const sample = (formatId: string, downloaded: number, total: number, finished = false, entry = 1) =>
  ({ formatId, entry, downloaded, total, finished })

describe('ilerleme', () => {
  it('görüntü ve ses tek oranda, geri gitmez', () => {
    const p = new ProgressAggregator()
    p.start(1, 1, [{ formatId: 'v', bytes: 900 }, { formatId: 'a', bytes: 100 }])
    const values = [sample('v', 450, 900), sample('v', 900, 900, true), sample('a', 1, 100), sample('a', 100, 100, true)]
      .map((s) => p.update(s).fraction!)
    expect(values[0]).toBeCloseTo(0.45 * 0.99)
    expect(values).toEqual([...values].sort((a, b) => a - b))
    expect(values.at(-1)).toBeCloseTo(0.99)
  })
  it('boyut tahmini büyürse oran geri gitmez', () => {
    const p = new ProgressAggregator()
    p.start(1, 1, [{ formatId: 'v' }])
    const first = p.update(sample('v', 50, 100)).fraction!
    expect(p.update(sample('v', 60, 1000)).fraction).toBe(first)
  })
  it('boyut yoksa oran bilinmez', () => {
    const p = new ProgressAggregator()
    p.start(1, 1, [{ formatId: 'v' }])
    expect(p.update({ formatId: 'v', entry: 1, downloaded: 10, finished: false }).fraction).toBeNull()
  })
  it('çok videolu gönderide öğeler paylaşır', () => {
    const p = new ProgressAggregator()
    p.start(1, 2, [{ formatId: 'v', bytes: 10 }])
    expect(p.update(sample('v', 10, 10, true)).fraction).toBeCloseTo(0.495)
    p.start(2, 2, [{ formatId: 'v', bytes: 10 }])
    expect(p.update(sample('v', 5, 10, false, 2)).fraction).toBeCloseTo(0.7425)
  })
  it('plan satırı çözülür', () => {
    expect(parsePlan(['1', '1', '401+251', '0', '[{"format_id":"401","filesize":5},{"format_id":"251","filesize_approx":2}]']).streams)
      .toEqual([{ formatId: '401', bytes: 5 }, { formatId: '251', bytes: 2 }])
    expect(parsePlan(['NA', 'NA', 'http-2176', '0', 'NA'])).toEqual({ entry: 1, entries: 1, streams: [{ formatId: 'http-2176', bytes: undefined }] })
  })
})
