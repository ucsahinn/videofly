import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditJob, VideoflyApi } from '@shared/types'
import { setApi } from '../../src/renderer/src/api'
import { dictionaries } from '../../src/renderer/src/i18n'
import { canTranscribe } from '../../src/renderer/src/lib/captions'
import { burnNote, editRequest, editRules, type EditForm, type EditSource } from '../../src/renderer/src/lib/research'
import { makeDownload } from '../../src/renderer/src/mock/data'
import { transcribe } from '../../src/renderer/src/store/actions'
import { useStore } from '../../src/renderer/src/store/store'

const source: EditSource = { duration: 100, hasAudio: true, hasSubtitles: false, audioOnly: false }
const form: EditForm = { clip: null, vertical: 'off', position: 0.5, burn: true, captionStyle: 'lines', silence: false, loudness: false, output: 'mp4' }

describe('konuşmadan altyazı isteği', () => {
  it('altyazı yoksa transcribe ve görünüm gider', () => {
    expect(editRequest('d', form, source)).toEqual({ id: 'd', output: 'mp4', burnSubtitles: true, transcribe: true, captionStyle: 'lines' })
    expect(editRequest('d', { ...form, captionStyle: 'words' }, source).captionStyle).toBe('words')
  })
  it('var olan altyazıda, sessiz ya da görüntüsüz dosyada gitmez', () => {
    expect(editRequest('d', form, { ...source, hasSubtitles: true })).toEqual({ id: 'd', output: 'mp4', burnSubtitles: true })
    for (const off of [{ hasAudio: false }, { audioOnly: true }]) {
      expect(editRules(form, { ...source, ...off }).burn).toBe(false)
      expect(editRequest('d', form, { ...source, ...off }).transcribe).toBeUndefined()
    }
    expect(editRequest('d', { ...form, output: 'mp3' }, source).transcribe).toBeUndefined()
    expect(editRequest('d', { ...form, burn: false }, source).transcribe).toBeUndefined()
  })
  it('seçeneğin altında duruma uyan not yazar', () => {
    expect(burnNote(form, source)).toBe('fromSpeech')
    expect(burnNote(form, { ...source, hasAudio: false })).toBe('noSubtitles')
    expect(burnNote(form, { ...source, hasSubtitles: true })).toBeNull()
    expect(burnNote({ output: 'mp3' }, source)).toBe('noPicture')
  })
})

describe('satır menüsü', () => {
  it('yalnız biten, dosyası duran ve sesi olabilecek öğede önerilir', () => {
    expect(canTranscribe(makeDownload(0))).toBe(true)
    expect(canTranscribe(makeDownload(0, { missing: true }))).toBe(false)
    expect(canTranscribe(makeDownload(0, { status: 'downloading' }))).toBe(false)
    expect(canTranscribe(makeDownload(0, { filePath: undefined }))).toBe(false)
    expect(canTranscribe(makeDownload(0, { media: { vcodec: 'av1' } }))).toBe(false)
  })
})

describe('transcribe eylemi', () => {
  const api = { transcribe: vi.fn() }
  beforeEach(() => {
    vi.resetAllMocks()
    setApi(api as unknown as VideoflyApi)
    useStore.setState({ edits: {}, toasts: [] })
  })

  it('iş listeye girer', async () => {
    const job: EditJob = { id: 'j', downloadId: 'd1', title: 'x', status: 'running', progress: 0 }
    api.transcribe.mockResolvedValue({ ok: true, value: job })
    await transcribe('d1')
    expect(useStore.getState().edits.j).toEqual(job)
  })
  it('reddedilen ya da kopan çağrı söylenir', async () => {
    api.transcribe.mockResolvedValue({ ok: false, error: { code: 'unsupported', detail: '' } })
    await transcribe('d1')
    api.transcribe.mockRejectedValue(new Error('ipc'))
    await transcribe('d1')
    expect(useStore.getState().toasts.map((x) => x.text)).toEqual([dictionaries.tr.edit.captionsFailed])
  })
})

it('iki dilde aynı anahtarlar var', () => {
  const keys = (o: object, prefix = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [prefix + k])).sort()
  expect(keys(dictionaries.en)).toEqual(keys(dictionaries.tr))
})
