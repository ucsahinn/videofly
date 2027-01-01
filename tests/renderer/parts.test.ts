import { describe, expect, it } from 'vitest'
import { cutRequest, repeatedWords, spokenSentence } from '../../src/renderer/src/lib/captionEdit'
import { addPart, estimateSize, hull, movePart, PART_LIMIT, producedSeconds, record, removePart, setPart, splitPart, splitTarget, type Part, type Step } from '../../src/renderer/src/lib/parts'
import { editBlock, editRequest, losslessBlock, type EditForm, type EditSource } from '../../src/renderer/src/lib/research'
import { shortcut } from '../../src/renderer/src/lib/timeline'
import { parts as texts } from '../../src/renderer/src/i18n/parts'

const two: Part[] = [{ id: 1, start: 0, end: 10 }, { id: 2, start: 20, end: 30 }]
const source: EditSource = { duration: 100, hasAudio: true, hasSubtitles: false, audioOnly: false }
const form: EditForm = { clip: null, vertical: 'off', position: 0.5, burn: false, captionStyle: 'lines', silence: false, loudness: false, output: 'mp4' }

describe('parça işlemleri', () => {
  it('ekler, siler, taşır, uçlarını değiştirir', () => {
    expect(addPart(two, { start: 40, end: 50 }).map((p) => p.id)).toEqual([1, 2, 3])
    expect(removePart(two, 1)).toEqual([two[1]])
    expect(movePart(two, 2, 0).map((p) => p.id)).toEqual([2, 1])
    expect(movePart(two, 1, 9).map((p) => p.id)).toEqual([2, 1])
    expect(movePart(two, 1, -1)).toBe(two)
    expect(setPart(two, 2, { start: 21, end: 25 })[1]).toEqual({ id: 2, start: 21, end: 25 })
  })

  it('motorun parça sınırını aşmaz', () => {
    const full = Array.from({ length: PART_LIMIT }, (_, i) => ({ id: i + 1, start: i * 3, end: i * 3 + 3 }))
    expect(addPart(full, { start: 0, end: 5 })).toBe(full)
    expect(splitPart(full, 1, 1.5)).toBeNull()
  })

  it('seçili parçayı ikiye böler, kısa yarı bırakmaz', () => {
    expect(splitPart(two, 1, 4)).toEqual([{ id: 1, start: 0, end: 4 }, { id: 3, start: 4, end: 10 }, two[1]])
    expect(splitPart(two, 1, 0.5)).toBeNull()
    expect(splitPart(two, 1, 25)).toBeNull()
    expect(splitTarget(two, null, 25)).toBe(two[1])
    expect(splitTarget(two, 1, 25)).toBe(two[0])
    expect(splitTarget(two, null, 15)).toBeUndefined()
    expect(shortcut('s', false, { typing: false, space: false, arrows: false })).toEqual({ type: 'split' })
    expect(shortcut('s', false, { typing: true, space: false, arrows: false })).toBeNull()
  })

  it('geri alma adımlarını tutar, aynı sürüklemeyi tek adım sayar', () => {
    let history: Step[] = record([], [])
    history = record(history, two, '1:0')
    history = record(history, [two[0]!], '1:0')
    expect(history).toHaveLength(2)
    expect(history.at(-1)!.parts).toBe(two)
    expect(record(history, two, '1:1')).toHaveLength(3)
    expect(hull([two[1]!, two[0]!])).toEqual({ start: 0, end: 30 })
  })
})

describe('istek', () => {
  it('parçaları kimliksiz gönderir; ayrı dosya en az iki parçada', () => {
    expect(editRequest('d', { ...form, clip: { start: 1, end: 5 }, parts: two, separate: true }, source)).toEqual({ id: 'd', output: 'mp4', parts: [{ start: 0, end: 10 }, { start: 20, end: 30 }], separate: true })
    expect(editRequest('d', { ...form, parts: [two[0]!], separate: true }, source).separate).toBeUndefined()
    expect(editBlock({ ...form, parts: [two[0]!] }, source)).toBeNull()
  })

  it('gürültü azaltmayı yalnız ses varken gönderir', () => {
    expect(editRequest('d', { ...form, denoise: true }, source).denoise).toBe(true)
    expect(editRequest('d', { ...form, denoise: true }, { ...source, hasAudio: false }).denoise).toBeUndefined()
  })

  it('hızlı kesmeyi yalnız kesme istendiğinde gönderir', () => {
    const cut = { ...form, clip: { start: 1, end: 5 }, lossless: true }
    expect(editRequest('d', cut, source).lossless).toBe(true)
    expect(editRequest('d', { ...cut, loudness: true }, source).lossless).toBeUndefined()
    expect(editRequest('d', { ...cut, output: 'mp3' }, source).lossless).toBeUndefined()
    expect(editRequest('d', { ...form, lossless: true }, source).lossless).toBeUndefined()
    expect(cutRequest('d', cut, source, undefined, [{ start: 2, end: 3 }])).not.toHaveProperty('lossless')
    expect(losslessBlock({ id: 'd', output: 'mp4' })).toBe('noCut')
    expect(losslessBlock({ id: 'd', output: 'mp4', parts: two, denoise: true })).toBe('busy')
  })

  it('gif sınırı birleşikte toplama, ayrıda her parçaya bakar', () => {
    const gif: EditForm = { ...form, output: 'gif', parts: two }
    expect(editBlock(gif, source)).toBe('gifLength')
    expect(editBlock({ ...gif, separate: true }, source)).toBeNull()
  })
})

describe('süre ve boyut', () => {
  const none = () => []
  it('parçaları toplar, atılacakları düşer, gifi kırpar', () => {
    expect(producedSeconds(two, none, 'mp4', false, 15)).toBe(20)
    expect(producedSeconds(two, () => [{ start: 0, end: 2 }], 'mp4', false, 15)).toBe(18)
    expect(producedSeconds(two, none, 'gif', false, 15)).toBe(15)
    expect(producedSeconds(two, none, 'gif', true, 15)).toBe(20)
  })

  it('bilinmeyen boyutu uydurmaz', () => {
    const base = { output: 'mp4' as const, lossless: false, seconds: 10, sound: true, source: { duration: 100 } }
    expect(estimateSize(base)).toBeNull()
    expect(estimateSize({ ...base, lossless: true })).toBeNull()
    expect(estimateSize({ ...base, lossless: true, source: { duration: 100, bytes: 1000 } })).toBe(100)
    expect(estimateSize({ ...base, output: 'mp3' })).toBe(237_500)
    expect(estimateSize({ ...base, seconds: 0, output: 'mp3' })).toBeNull()
    const media = { width: 1920, height: 1080, fps: 30 } as NonNullable<Parameters<typeof estimateSize>[0]['source']['media']>
    const wide = estimateSize({ ...base, source: { duration: 100, media } })!
    expect(wide).toBeGreaterThan(1_000_000)
    expect(estimateSize({ ...base, vertical: { mode: 'crop', shape: '1:1', position: 0.5 }, source: { duration: 100, media } })!).toBeLessThan(wide)
    expect(estimateSize({ ...base, output: 'gif', source: { duration: 100, media } })).toBe(480 * 270 * 12 * 10 * 0.3)
  })
})

describe('döküm', () => {
  const word = (text: string, start: number) => ({ text, start, end: start + 0.3 })
  it('art arda yinelenen sözcükte öncekileri bulur', () => {
    const words = [word('Ben', 0), word('ben,', 0.4), word('ben', 0.8), word('geldim.', 1.2), word('Geldim', 1.6), word('ve', 2), word('ve', 9)]
    expect(repeatedWords(words)).toEqual([words[0], words[1]])
  })

  it('konuşulan cümleyi görünenler arasından seçer', () => {
    const sentences = [[word('a', 0)], [word('b', 5)]]
    expect(spokenSentence(sentences, [0, 1], 5.1)).toBe(1)
    expect(spokenSentence(sentences, [0], 5.1)).toBe(-1)
    expect(spokenSentence(sentences, [0, 1], 3)).toBe(-1)
  })
})

it('iki dil aynı anahtarları taşır', () => {
  const keys = (value: object): string[] => Object.entries(value).flatMap(([k, v]) => (typeof v === 'object' ? keys(v).map((each) => `${k}.${each}`) : [k]))
  expect(keys(texts.en)).toEqual(keys(texts.tr))
})
