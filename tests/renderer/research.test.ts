import { beforeEach, describe, expect, it } from 'vitest'
import type { Research, ResearchVideo, Result, VideoflyApi } from '@shared/types'
import { setApi } from '../../src/renderer/src/api'
import {
  clipAt, createSequencer, editBlock, editRequest, fileName, filterComments, promptText, sameChannel, sortVideos, toCsv,
  TRANSCRIPT_CAP, type EditForm, type EditSource
} from '../../src/renderer/src/lib/research'
import { cancelResearch, runResearch } from '../../src/renderer/src/store/research'
import { applyEvent, useStore } from '../../src/renderer/src/store/store'

const video = (patch: Partial<ResearchVideo>): ResearchVideo => ({ id: 'a', url: 'https://youtu.be/a', title: 't', ...patch })

describe('CSV', () => {
  it('BOM ile başlar, formül gibi hücreler ve tırnaklar korunur', () => {
    const csv = toCsv(['=1+1', '+a', '-b', '@c', 'düz "x"; y'].map((title) => video({ title })), ['Başlık'], 'tr')
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const cells = csv.split('\r\n').slice(1, -1).map((row) => row.split('";"')[0])
    expect(cells).toEqual(['"\'=1+1', '"\'+a', '"\'-b', '"\'@c', '"düz ""x""; y'])
  })
  it('Türkçede noktalı virgül ve ondalık virgül, İngilizcede virgül', () => {
    const list = [video({ views: 1200, multiple: 4.25, publishedAt: 0, duration: 61 })]
    expect(toCsv(list, ['a'], 'tr')).toContain('"t";"https://youtu.be/a";"1200";"4,25";"1970-01-01";"61";"yaklaşık"')
    expect(toCsv(list, ['a'], 'en')).toContain('"t","https://youtu.be/a","1200","4.25","1970-01-01","61","approximate"')
  })
  it('dosya adı temizlenir', () => {
    expect(fileName('a/b: "c"?')).toBe('a b c.csv')
    expect(fileName('///')).toBe('videofly.csv')
  })
})

describe('yapay zekâ metni', () => {
  const labels = { intro: 'i', title: 'B', channel: 'K', numbers: 'S', opening: 'A', transcript: 'D', noTranscript: 'yok', cut: '(kesildi)' }
  const data = { title: 'Başlık', author: 'Kanal', url: 'u' }
  it('başlık, sayılar, açılış ve döküm yer alır', () => {
    const text = promptText(data, ['n1'], [{ start: 0, text: 'merhaba' }, { start: 90, text: 'sonra' }], labels)
    expect(text).toContain('B: Başlık')
    expect(text).toContain('- n1')
    expect(text).toContain('A:\nmerhaba\n')
    expect(text).toContain('[1:30] sonra')
  })
  it('döküm 60 bin karakterde kesilir, yoksa söylenir', () => {
    const long = promptText(data, [], [{ start: 100, text: 'x'.repeat(TRANSCRIPT_CAP * 2) }], labels)
    expect(long.endsWith('(kesildi)')).toBe(true)
    expect(long.length).toBeLessThan(TRANSCRIPT_CAP + 200)
    expect(promptText(data, [], null, labels).endsWith('yok')).toBe(true)
  })
})

describe('yorum süzgeci', () => {
  const list = ['Güzel', 'Nasıl yaptın?', 'link atar mısın', 'Müzik harika'].map((text, i) => ({ text, likes: i, byOwner: false }))
  it('sorular soru işareti ya da soru ekiyle bulunur', () => {
    expect(filterComments(list, 'questions').map((c) => c.text)).toEqual(['Nasıl yaptın?', 'link atar mısın'])
  })
  it('beğeni sırası listeyi bozmaz', () => {
    expect(filterComments(list, 'likes')[0]!.likes).toBe(3)
    expect(filterComments(list, 'all')[0]!.likes).toBe(0)
  })
})

describe('küçük yardımcılar', () => {
  it('sıralamada ölçüsüz olanlar sona kalır', () => {
    const list = [video({ id: '1' }), video({ id: '2', multiple: 1 }), video({ id: '3', multiple: 3 })]
    expect(sortVideos(list, 'multiple').map((v) => v.id)).toEqual(['3', '2', '1'])
  })
  it('kesit video sonunu aşmaz; kanal adresleri sekmeden bağımsız eşleşir', () => {
    expect(clipAt(95.6, 100)).toEqual({ start: 95, end: 100 })
    expect(clipAt(10, undefined)).toEqual({ start: 10, end: 40 })
    expect(sameChannel('https://www.youtube.com/@Ad/videos', 'https://youtube.com/@ad')).toBe(true)
  })
})

describe('düzenleme isteği', () => {
  const source: EditSource = { duration: 100, hasAudio: true, hasSubtitles: true, audioOnly: false }
  const form: EditForm = { clip: null, vertical: 'crop', position: 0.2, burn: true, captionStyle: 'lines', silence: true, loudness: true, output: 'mp4' }
  it('çıktıyla anlamsız seçenekler isteğe girmez', () => {
    expect(editRequest('d', { ...form, output: 'mp3' }, source)).toEqual({ id: 'd', output: 'mp3', cutSilence: true, loudness: true })
    expect(editRequest('d', { ...form, output: 'gif' }, source)).toEqual({ id: 'd', output: 'gif', vertical: { mode: 'crop', position: 0.2 }, burnSubtitles: true })
    expect(editRequest('d', form, { ...source, hasSubtitles: false, hasAudio: false }).burnSubtitles).toBeUndefined()
  })
  it('boş işlem ve uzun GIF engellenir', () => {
    const empty: EditForm = { ...form, vertical: 'off', burn: false, silence: false, loudness: false, clip: { start: 0, end: 100 } }
    expect(editBlock(empty, source)).toBe('nothing')
    expect(editBlock({ ...empty, output: 'gif' }, source)).toBe('gifLength')
    expect(editBlock({ ...empty, output: 'gif', clip: { start: 0, end: 15 } }, { ...source, duration: 15.5 })).toBeNull()
    expect(editBlock({ ...empty, output: 'gif', clip: { start: 5, end: 20 } }, source)).toBeNull()
  })
})

describe('istek sırası', () => {
  it('yalnız en son istek geçerlidir', () => {
    const next = createSequencer()
    const first = next()
    const second = next()
    expect([first(), second()]).toEqual([false, true])
  })

  const pending = new Map<string, (r: Result<Research>) => void>()
  const report = (term: string): Result<Research> => ({ ok: true, value: { type: 'keyword', term, videos: [], suggestions: [] } })
  const term = () => {
    const { result } = useStore.getState().research
    return result?.type === 'keyword' ? result.term : null
  }
  beforeEach(() => {
    pending.clear()
    setApi({ research: (text: string) => new Promise<Result<Research>>((resolve) => pending.set(text, resolve)) } as VideoflyApi)
    useStore.setState({ research: { field: '', query: '', loading: false, result: null, error: null, back: [] } })
  })

  it('eski isteğin geç yanıtı yok sayılır', async () => {
    const old = runResearch('eski')
    const fresh = runResearch('yeni')
    pending.get('yeni')!(report('yeni'))
    await fresh
    pending.get('eski')!(report('eski'))
    await old
    expect(term()).toBe('yeni')
  })
  it('vazgeçilen istek sessizdir ve önceki rapora döner', async () => {
    const first = runResearch('bir')
    pending.get('bir')!(report('bir'))
    await first
    const second = runResearch('iki', true)
    cancelResearch()
    pending.get('iki')!({ ok: false, error: { code: 'unknown', detail: 'aborted' } })
    await second
    expect(term()).toBe('bir')
    expect(useStore.getState().research.error).toBeNull()
  })
})

describe('olaylar', () => {
  it('izlenen kanal eklenir, güncellenir, silinir; düzenleme işi saklanır', () => {
    useStore.setState({ watched: [], edits: {} })
    const item = { id: 'w', url: 'u', title: 'bir', addedAt: 0, checking: false, videos: [] }
    applyEvent({ type: 'watched', item })
    applyEvent({ type: 'watched', item: { ...item, title: 'iki' } })
    expect(useStore.getState().watched.map((w) => w.title)).toEqual(['iki'])
    applyEvent({ type: 'watched-removed', id: 'w' })
    expect(useStore.getState().watched).toEqual([])
    applyEvent({ type: 'edit', job: { id: 'j', downloadId: 'd', title: 't', status: 'running', progress: null } })
    expect(useStore.getState().edits.j?.status).toBe('running')
  })
})
