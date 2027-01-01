import { describe, expect, it } from 'vitest'
import type { CaptionWord, Download } from '@shared/types'
import { makeDownload } from '../../src/renderer/src/mock/data'
import { captionSentences, covers, cutPlan, fillerWords, sentencesIn, sentenceText, cutRequest, keepEdit, type KeptEdit } from '../../src/renderer/src/lib/captionEdit'
import { buildRows } from '../../src/renderer/src/lib/groups'
import { visibleIds, type ListView } from '../../src/renderer/src/lib/list'
import { applyEvent, useStore } from '../../src/renderer/src/store/store'
import { queuedIds, queueMoves, reordered, type QueueStep } from '../../src/renderer/src/lib/queue'

const view: ListView = { query: '', state: 'all', kind: 'all', sort: 'newest' }
const item = (id: string, createdAt: number, patch: Partial<Download> = {}): Download =>
  ({ ...makeDownload(1, { status: 'queued', createdAt, title: id, ...patch }), id })
const record = (items: Download[]) => Object.fromEntries(items.map((d) => [d.id, d]))
const keys = (downloads: Record<string, Download>, sort: ListView['sort'] = 'newest') =>
  buildRows(Object.values(downloads), { ...view, sort }, {}).map((row) => row.key)

describe('kuyruk sırası listede görünür', () => {
  // Ana süreç sırası: a, b, c (a ilk başlar). d bitmiş ve en yeni.
  const downloads = record([item('a', 1), item('b', 2), item('c', 3), item('d', 4, { status: 'done' })])

  it('en yeni ve en eski sıralamada bekleyenler kuyruk sırasıyla, sıradaki önde dizilir', () => {
    expect(keys(downloads)).toEqual(['d', 'a', 'b', 'c'])
    expect(keys(downloads, 'oldest')).toEqual(['a', 'b', 'c', 'd'])
    expect(visibleIds(Object.values(downloads), view)).toEqual(['d', 'a', 'b', 'c'])
  })

  it('her hareket satırı gözle görülür biçimde taşır', () => {
    const move = (id: string, step: QueueStep) => {
      const before = queueMoves(buildRows(Object.values(downloads), view, {}), downloads, id)[step]
      return before === undefined ? undefined : keys(reordered(downloads, [id], before))
    }
    expect(move('c', 'next')).toEqual(['d', 'c', 'a', 'b'])
    expect(move('b', 'up')).toEqual(['d', 'b', 'a', 'c'])
    expect(move('b', 'down')).toEqual(['d', 'a', 'c', 'b'])
    expect(move('a', 'up')).toBeUndefined()
    expect(move('a', 'next')).toBeUndefined()
    expect(move('c', 'down')).toBeUndefined()
  })

  it('grup komşu için tek bloktur; grup içindeki satır kardeşleriyle yer değiştirir', () => {
    const group = { id: 'g', title: 'Liste', kind: 'playlist' as const, url: 'u', folder: 'f', total: 2 }
    const mixed = record([item('x', 1), item('m1', 2, { group, groupIndex: 1 }), item('m2', 2, { group, groupIndex: 2 }), item('y', 3)])
    const rows = buildRows(Object.values(mixed), view, { g: true })
    expect(rows.map((r) => r.key)).toEqual(['x', 'g:g', 'm1', 'm2', 'y'])
    expect(queuedIds(reordered(mixed, ['y'], queueMoves(rows, mixed, 'y').up!))).toEqual(['x', 'y', 'm1', 'm2'])
    expect(queuedIds(reordered(mixed, ['x'], queueMoves(rows, mixed, 'x').down!))).toEqual(['m1', 'm2', 'x', 'y'])
    expect(queueMoves(rows, mixed, 'm1').up).toBeUndefined()
    expect(queueMoves(rows, mixed, 'm2').up).toBe('m1')
  })
})

const words = (list: [string, number, number][]): CaptionWord[] => list.map(([text, start, end]) => ({ text, start, end }))

describe('kesit değişince düzeltmeler', () => {
  const sentences = captionSentences(words([['bir', 10, 11], ['iki.', 11, 12], ['üç', 20, 21], ['dört.', 21, 22]]))
  const plan = (clip?: { start: number; end: number }) =>
    cutPlan({ sentences, texts: ['BİR iki.', 'üç dört.'], cut: [], fillers: [], clip, duration: 100 })

  it('okunan aralık kesiti kapsıyorsa döküm kullanılır', () => {
    expect(covers(undefined, { start: 5, end: 9 })).toBe(true)
    expect(covers({ start: 0, end: 50 }, { start: 5, end: 9 })).toBe(true)
    expect(covers({ start: 5, end: 9 }, { start: 5, end: 12 })).toBe(false)
    expect(covers({ start: 5, end: 9 }, undefined)).toBe(false)
  })

  it('kesitin içinde kalan sözcükler düzeltmeleriyle kalır', () => {
    expect(sentencesIn(sentences, { start: 0, end: 15 })).toEqual([0])
    expect(plan({ start: 0, end: 15 }).words.map((w) => w.text)).toEqual(['BİR', 'iki.'])
    expect(plan().words.map((w) => w.text)).toEqual(['BİR', 'iki.', 'üç', 'dört.'])
  })
})

describe('yazıdan keserek düzenleme', () => {
  const all = words([['Ormanda', 0, 1], ['ııı', 2, 3], ['şey', 3.2, 3.5], ['kurdum.', 3.6, 4], ['Şey', 6, 6.5], ['ikinci', 8, 9], ['cümle.', 9, 10]])
  const sentences = captionSentences(all)
  const texts = sentences.map(sentenceText)
  const plan = (cut: number[], fillers: CaptionWord[] = [], clip?: { start: number; end: number }) =>
    cutPlan({ sentences, texts, cut, fillers, clip, duration: 10 })

  it('seçilen cümle ilk sözcükten son sözcüğe çıkarılır, sözcükleri yazılmaz', () => {
    const result = plan([0])
    expect(result.drop).toEqual([{ start: 0, end: 4 }])
    expect(result.removed).toBe(4)
    expect(result.words.map((w) => w.text)).toEqual(['Şey', 'ikinci', 'cümle.'])
    expect(result.all).toBe(false)
    expect(plan([0], [], { start: 2, end: 10 }).drop).toEqual([{ start: 2, end: 4 }])
  })

  it('her şey çıkarılamaz', () => {
    expect(plan(sentences.map((_, i) => i)).all).toBe(true)
    expect(plan([]).all).toBe(false)
  })

  it('dolgu sesleri: şey yalnız duraklamalar arasında tek başınayken', () => {
    expect(fillerWords(all).map((w) => w.start)).toEqual([2, 6])
    expect(fillerWords(words([['um,', 0, 1], ['Uh', 1, 2], ['erm.', 2, 3], ['hmm', 3, 4], ['eee', 4, 5], ['umut', 5, 6], ['er', 6, 7]])).map((w) => w.text))
      .toEqual(['um,', 'Uh', 'erm.', 'hmm', 'eee'])
  })

  it('yalnız seçilen dolgu sesi çıkar, kalan sözcüklerin zamanı kaymaz', () => {
    const result = plan([], [all[1]!])
    expect(result.drop).toEqual([{ start: 2, end: 3 }])
    expect(result.words.map((w) => [w.text, w.start]).slice(0, 3)).toEqual([['Ormanda', 0], ['şey', 3.2], ['kurdum.', 3.6]])
  })
})

describe('gönderilmemiş düzeltmeler', () => {
  const form = { clip: null, vertical: 'off', position: 0.5, burn: false, captionStyle: 'lines', silence: false, loudness: false, output: 'gif' } as const
  const source = { duration: 5, hasAudio: true, hasSubtitles: false, audioOnly: false }
  const kept: KeptEdit = { form: { ...form }, review: { status: 'done', sentences: [], texts: [], cut: [0], listed: false, fillers: [] } }

  it('indirme başına saklanır, indirme silinince gider', () => {
    useStore.setState({ reviews: keepEdit(keepEdit({}, 'a', kept), 'b', kept) })
    applyEvent({ type: 'download-removed', ids: ['a'] })
    expect(Object.keys(useStore.getState().reviews)).toEqual(['b'])
    expect(keepEdit(useStore.getState().reviews, 'b')).toEqual({})
  })

  it('altyazı işlenmeyen GIF de seçilen kesimleri gönderir', () => {
    expect(cutRequest('a', { ...form }, source, undefined, [{ start: 1, end: 2 }])).toEqual({ id: 'a', output: 'gif', drop: [{ start: 1, end: 2 }] })
    expect(cutRequest('a', { ...form }, { ...source, hasAudio: false }, undefined, [{ start: 1, end: 2 }]).drop).toBeUndefined()
  })

  it('dolgu çıkıp sözcük sayısı değişince yeni sözcükler çıkarılan araya düşmez', () => {
    const sentences = captionSentences(words([['bir', 0, 1], ['ııı', 1, 5], ['iki.', 5, 6]]))
    const plan = cutPlan({ sentences, texts: ['bir tane ııı daha iki.'], cut: [], fillers: [sentences[0]![1]!], clip: undefined, duration: 6 })
    expect(plan.words.map((w) => [w.text, w.start, w.end])).toEqual([['bir', 0, 1 / 3], ['tane', 1 / 3, 2 / 3], ['daha', 2 / 3, 1], ['iki.', 5, 6]])
    const all = cutPlan({ sentences, texts: ['tek ııı çift üç dört.'], cut: [], fillers: [sentences[0]![1]!], clip: undefined, duration: 6 })
    expect(all.words.map((w) => [w.text, w.start, w.end])).toEqual([['tek', 0, 0.5], ['çift', 0.5, 1], ['üç', 5, 5.5], ['dört.', 5.5, 6]])
  })

  it('aynı dolgu sesi iki kez geçiyorsa seçilen çıkar', () => {
    const sentences = captionSentences(words([['ııı', 0, 1], ['ben', 1, 2], ['ııı', 2, 3], ['geldim.', 3, 4]]))
    for (const text of ['ııı ben ııı geldim.', 'ııı ben ııı eve geldim.']) {
      const plan = cutPlan({ sentences, texts: [text], cut: [], fillers: [sentences[0]![2]!], clip: undefined, duration: 4 })
      expect(plan.words.slice(0, 2).map((w) => [w.text, w.start])).toEqual([['ııı', 0], ['ben', 1]])
      expect(plan.words.at(-1)!.text).toBe('geldim.')
    }
  })

  it('kesitin başını aşan cümleye eklenen sözcükler kaybolmaz', () => {
    const sentences = captionSentences(words([['bir', 8, 9], ['iki', 9, 10], ['üç', 10, 11], ['dört', 11, 12]]))
    const plan = cutPlan({ sentences, texts: ['bir iki üç dört beş altı'], cut: [], fillers: [], clip: { start: 10, end: 12 }, duration: 20 })
    expect(plan.words.map((w) => w.text)).toEqual(['üç', 'dört', 'beş', 'altı'])
  })

  it('düzeltmeler ancak onları taşıyan iş başarıyla bitince silinir', () => {
    const job = { id: 'e1', downloadId: 'a', title: 'x', progress: null }
    useStore.setState({ edits: {}, reviews: { a: { ...kept, job: 'e1' } } })
    applyEvent({ type: 'edit', job: { ...job, status: 'error' } })
    applyEvent({ type: 'edit', job: { ...job, id: 'e2', status: 'done' } })
    expect(useStore.getState().reviews.a).toBeDefined()
    applyEvent({ type: 'edit', job: { ...job, status: 'done' } })
    expect(useStore.getState().reviews.a).toBeUndefined()
    useStore.setState({ edits: {} })
  })
})
