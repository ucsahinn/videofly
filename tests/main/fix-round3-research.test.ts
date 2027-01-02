import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseTimeline } from '../../src/main/trends'
import { Research, type ResearchDeps } from '../../src/main/research'
import { defaultSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { tempDir } from './helpers'

const explore = `)]}'\n${JSON.stringify({ widgets: [
  { id: 'TIMESERIES', token: 't-1', request: { a: 1 } }, { id: 'RELATED_QUERIES', token: 't-2', request: { b: 1 } }
] })}`
const timeline = (value: number) => `)]}',\n${JSON.stringify({ default: { timelineData: [{ time: '1700000000', value: [value] }] } })}`
const related = `)]}',\n${JSON.stringify({ default: { rankedList: [] } })}`

describe('Trends çizgisi', () => {
  it('bitmemiş hafta çizgiye girmez; tek nokta oysa kalır', () => {
    const body = (rows: unknown[]) => JSON.stringify({ default: { timelineData: rows } })
    const whole = { time: '1700000000', value: [50] }
    const partial = { time: '1700604800', value: [5], isPartial: true }
    expect(parseTimeline(body([whole, partial]))).toEqual([{ at: 1_700_000_000_000, values: [50] }])
    expect(parseTimeline(body([partial]))).toHaveLength(1)
  })
})

describe('ilgi önbelleği', () => {
  it('bir saat sonra yeniden sorulur: tepside günlerce açık uygulama eski grafiği göstermez', async () => {
    const dir = tempDir()
    let now = Date.parse('2027-01-01T00:00:00Z')
    let level = 10
    let calls = 0
    const research = new Research({
      store: new Store(join(dir, 's.json'), defaultSettings(dir, 'tr'), 60_000), emit: () => undefined,
      thumbs: { register: (u) => u }, file: join(dir, 'r.json'), temp: dir, onBreakout: () => undefined, log: () => undefined,
      now: () => now,
      request: async (value) => {
        calls++
        const path = new URL(value).pathname
        return { status: 200, headers: {}, body: path.endsWith('explore') ? explore : path.endsWith('multiline') ? timeline(level) : related }
      }
    } as Partial<ResearchDeps> as ResearchDeps)
    const ask = async () => {
      const reply = await research.keywordInterest('ahşap', 'TR', '7d')
      return reply.ok ? reply.value?.points[0]?.value : undefined
    }
    expect(await ask()).toBe(10)
    level = 90
    now += 59 * 60_000
    expect(await ask()).toBe(10)
    const before = calls
    now += 2 * 60_000
    expect(await ask()).toBe(90)
    expect(calls).toBeGreaterThan(before)
  })
})
