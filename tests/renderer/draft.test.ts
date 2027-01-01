import { describe, expect, it } from 'vitest'
import { layerRect, parseCoverStyle, COVER_H, COVER_W, START_LAYER } from '../../src/renderer/src/lib/cover'
import { countWords, hashtagReport, hashtags, keywordChecks, matchKeyword, parseDuration, speakingSeconds } from '../../src/renderer/src/lib/draft'
import {
  addTemplate, insertTemplate, loadTemplates, parseTemplates, removeTemplate, restoreTemplate, TEMPLATE_KEY, TEMPLATE_LIMIT, type Template
} from '../../src/renderer/src/lib/templates'

describe('hedef sözcük', () => {
  it('Türkçe ekleri, yumuşamayı ve harfleri hoş görür', () => {
    for (const [text, keyword] of [
      ['Yazılımcıların günü', 'yazılım'], ['IŞIK ayarı', 'ışık'], ['Kitabı okudum', 'kitap'], ['Ekmeği evde yapın', 'ekmek'],
      ["İstanbul'da bir gün", 'istanbul'], ['yazilim dersleri', 'yazılım'], ['Best cameras of the year', 'camera']
    ] as const) expect(matchKeyword(text, keyword), `${keyword} / ${text}`).toBe('together')
  })
  it('başka sözcüğü eşleştirmez', () => {
    expect(matchKeyword('Karpuz seçmek', 'kar')).toBe('none')
    expect(matchKeyword('Atlas okumak', 'at')).toBe('none')
    expect(matchKeyword('', 'kamera')).toBe('none')
  })
  it('sözcük öbeği: yan yana ya da dağınık', () => {
    expect(matchKeyword('Ev ekmeği tarifi', 'ev ekmek')).toBe('together')
    expect(matchKeyword('Ekmek için evde hazırlık', 'ev ekmek')).toBe('apart')
    expect(matchKeyword('Ekmek', 'ev ekmek')).toBe('none')
  })
  it('alan alan söylenir; boş alan ve boş sözcük denetlenmez', () => {
    expect(keywordChecks('ekmek', 'Ekmek tarifi', 'Merhaba\n\nBugün başlıyoruz\nEkmek yapıyoruz', ['ev', 'ekmek tarifi'])).toEqual([
      { field: 'title', state: 'together' }, { field: 'intro', state: 'later' }, { field: 'tags', state: 'together' }
    ])
    expect(keywordChecks('ev ekmek', '', '', ['ev', 'ekmek'])).toEqual([{ field: 'tags', state: 'apart' }])
    expect(keywordChecks('  ', 'a', 'b', ['c'])).toEqual([])
  })
})

describe('# etiketleri', () => {
  it('bağlantıdaki # ve rakam sayılmaz', () => {
    expect(hashtags('#Ekmek tarifi #1 https://a.com/s#bolum https://a.com/#ust (#ev_yapımı)')).toEqual(['#Ekmek', '#ev_yapımı'])
  })
  it('yineleneni bir kez bildirir, 60 üstünde uyarır', () => {
    expect(hashtagReport('#Ekmek', '#ekmek #EKMEK #tarif').repeated).toEqual(['#EKMEK'])
    const many = (n: number) => Array.from({ length: n }, (_, i) => `#e${i}`).join(' ')
    expect(hashtagReport('', many(60)).tooMany).toBe(false)
    expect(hashtagReport('', many(61)).tooMany).toBe(true)
  })
})

describe('konuşma metni', () => {
  it('sözcük sayar', () => {
    expect(countWords("Excel'de 3,5 saat sürdü - değil mi?")).toBe(6)
    expect(countWords('  \n ')).toBe(0)
  })
  it('süre yalnız geçerli hızla verilir', () => {
    expect(speakingSeconds(300, 150)).toBe(120)
    expect(speakingSeconds(300, 0)).toBeUndefined()
    expect(speakingSeconds(300, 900)).toBeUndefined()
  })
  it('kapak süresi yazımı', () => {
    expect(parseDuration('12:34')).toBe(754)
    expect(parseDuration('1:02:03')).toBe(3723)
    for (const bad of ['', '12', '1:75', '1:75:00', 'ab']) expect(parseDuration(bad)).toBeUndefined()
  })
})

const memory = (initial?: string) => {
  const data = new Map<string, string>(initial === undefined ? [] : [[TEMPLATE_KEY, initial]])
  const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
  return () => store
}
const template = (id: string, patch: Partial<Template> = {}): Template => ({ id, kind: 'description', name: id, text: `metin ${id}`, ...patch })

describe('şablonlar', () => {
  it('kaydeder, siler, eski yerine geri alır', () => {
    const store = memory()
    for (const id of ['a', 'b', 'c']) expect(addTemplate(store, template(id)).ok).toBe(true)
    expect(removeTemplate(store, 'b').ok).toBe(true)
    expect(restoreTemplate(store, template('b'), 1).ok).toBe(true)
    expect(loadTemplates(store).list.map((t) => t.id)).toEqual(['a', 'b', 'c'])
  })
  it('adsız, boş, aynı adlı ve sınır üstü kayıt alınmaz', () => {
    const store = memory()
    expect(addTemplate(store, template('a', { name: '  ' }))).toEqual({ ok: false, error: 'name' })
    expect(addTemplate(store, template('a', { text: ' ' }))).toEqual({ ok: false, error: 'text' })
    addTemplate(store, template('a'))
    expect(addTemplate(store, template('x', { name: 'A' }))).toEqual({ ok: false, error: 'exists' })
    for (let i = 1; i < TEMPLATE_LIMIT; i++) addTemplate(store, template(`n${i}`))
    expect(addTemplate(store, template('son'))).toEqual({ ok: false, error: 'full' })
    // Sınır tür başınadır.
    expect(addTemplate(store, template('etiket', { kind: 'tags' })).ok).toBe(true)
  })
  it('bozuk kayıt okunurken ayıklanır', () => {
    expect(parseTemplates('{')).toEqual({ list: [], damaged: true })
    expect(parseTemplates('{"a":1}')).toEqual({ list: [], damaged: true })
    const raw = JSON.stringify([template('a'), null, { id: 'b', kind: 'x', name: 'b', text: 't' }, template('c', { text: 'x'.repeat(6000) })])
    expect(parseTemplates(raw)).toEqual({ list: [template('a')], damaged: true })
    expect(parseTemplates(null)).toEqual({ list: [], damaged: false })
  })
  it('saklama başarısızsa söyler', () => {
    const full = () => ({ getItem: () => null, setItem: () => { throw new Error('quota') } })
    expect(addTemplate(full, template('a'))).toEqual({ ok: false, error: 'store' })
    expect(loadTemplates(() => { throw new Error('denied') }).failed).toBe(true)
  })
  it('sona ekler, sınırı aşmaz', () => {
    expect(insertTemplate('tags', 'a, b, ', 'c')).toBe('a, b, c')
    expect(insertTemplate('description', 'İlk\n', 'İkinci')).toBe('İlk\n\nİkinci')
    expect(insertTemplate('tags', 'a'.repeat(1999), 'bc')).toBeUndefined()
  })
})

describe('kapak katmanı ve biçimi', () => {
  it('oran korunur, tuvalden taşmaz', () => {
    expect(layerRect(200, 100, { x: 0, y: 0, size: 50 })).toEqual({ x: 0, y: 0, width: 640, height: 320 })
    const tall = layerRect(100, 1000, { x: 100, y: 100, size: 100 })
    expect(tall).toEqual({ x: COVER_W - 72, y: 0, width: 72, height: COVER_H })
  })
  it('bozuk biçim uygulanmaz', () => {
    const style = { position: 2, size: 120, colour: 'yellow', style: 'band', layer: START_LAYER }
    expect(parseCoverStyle(JSON.stringify(style))).toEqual(style)
    for (const bad of [null, '', 'null', JSON.stringify({ ...style, size: 9999 }), JSON.stringify({ ...style, colour: 'toString' }), JSON.stringify({ ...style, layer: {} })]) {
      expect(parseCoverStyle(bad)).toBeUndefined()
    }
  })
})
