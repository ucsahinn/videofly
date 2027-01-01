import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Result } from '@shared/types'
import { Ideas } from '../../src/main/ideas'
import { DAILY_LIMIT, Ranks } from '../../src/main/ranks'
import { tempDir } from './helpers'

const DAY = 86_400_000
const id = (n: number) => `video${String(n).padStart(6, '0')}`
const link = (n: number) => `https://www.youtube.com/watch?v=${id(n)}`

function make(file = join(tempDir(), 'ranks.json')) {
  const world = { now: 1_000 * DAY, asked: [] as string[], reply: { ok: true, value: [{ term: 'kulübe', position: 3 }] } as Result<{ term: string; position: number | null }[]> }
  const ranks = new Ranks({ file, log: () => undefined, now: () => world.now, everyMs: 0, search: async (url) => { world.asked.push(url); return world.reply } })
  return { ranks, world, file }
}

describe('sıra geçmişi', () => {
  it('her sonucu ekler, aynı sözcüğü büyük harfle de tanır ve diskten geri okur', () => {
    const { ranks, world, file } = make()
    ranks.record(link(1), 'Başlık', [{ term: 'Kulübe', position: 8 }])
    world.now += DAY
    ranks.record(`https://youtu.be/${id(1)}`, '', [{ term: 'kulübe', position: null }])
    const [track] = make(file).ranks.list()
    expect(track).toMatchObject({ id: id(1), title: 'Başlık', daily: false })
    expect(track!.terms).toEqual([{ term: 'Kulübe', points: [{ at: 1_000 * DAY, position: 8 }, { at: 1_001 * DAY, position: null }] }])
  })

  it('günlük denetim yalnız seçileni, günde bir kez arar; hata turu bitirir', async () => {
    const { ranks, world } = make()
    for (const n of [1, 2, 3]) ranks.record(link(n), '', [{ term: 'kulübe', position: 5 }])
    ranks.track(id(1), true)
    ranks.track(id(2), true)
    await ranks.checkDue()
    expect(world.asked).toEqual([])
    world.now += DAY
    await ranks.checkDue()
    expect(world.asked).toEqual([link(1), link(2)])
    await ranks.checkDue()
    expect(world.asked).toHaveLength(2)
    world.now += DAY
    world.reply = { ok: false, error: { code: 'bot_check', detail: '' } }
    await ranks.checkDue()
    expect(world.asked).toHaveLength(3)
  })

  it('günlük sınırı, bilinmeyen videoyu ve bozuk dosyayı karşılar', () => {
    const { ranks, file } = make()
    expect(ranks.track(id(9), true)).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    for (let n = 0; n <= DAILY_LIMIT; n++) ranks.record(link(n), '', [{ term: 'a', position: 1 }])
    for (let n = 0; n < DAILY_LIMIT; n++) expect(ranks.track(id(n), true).ok).toBe(true)
    expect(ranks.track(id(DAILY_LIMIT), true)).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    const data = JSON.parse(readFileSync(file, 'utf8'))
    data.tracks = [{ id: '../x', terms: [] }, { id: id(1), terms: [{ term: 'a', points: [{ at: 1, position: 999 }, { at: 2, position: 4 }] }] }, 5]
    writeFileSync(file, JSON.stringify(data))
    expect(make(file).ranks.list()).toEqual([{ id: id(1), url: link(1), title: '', daily: false, terms: [{ term: 'a', points: [{ at: 2, position: 4 }] }] }])
  })
})

describe('kaydedilenlerde aşama ve etiket', () => {
  it('etiketleri temizler, geçersiz aşamayı atar, yeniden kaydedince korur', () => {
    const ideas = new Ideas({ file: join(tempDir(), 'ideas.json'), thumbs: { register: () => '' }, emit: () => undefined, log: () => undefined })
    const video = { id: id(1), url: link(1), title: 'Bir' }
    ideas.save(video)
    expect(ideas.update(id(1), { stage: 'writing', tags: [' Kamp ', 'kamp', 5, 'x'.repeat(90)] })).toMatchObject({ ok: true, value: { stage: 'writing', tags: ['Kamp', 'x'.repeat(40)] } })
    ideas.save({ ...video, title: 'İki' })
    expect(ideas.list()[0]).toMatchObject({ title: 'İki', stage: 'writing', tags: ['Kamp', 'x'.repeat(40)] })
    expect(ideas.update(id(1), { stage: 'yok', tags: [] })).toMatchObject({ ok: true })
    expect(ideas.list()[0]!.stage).toBeUndefined()
    expect(ideas.update(id(2), {})).toMatchObject({ ok: false })
  })
})
