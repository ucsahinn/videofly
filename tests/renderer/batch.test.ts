import { siteOfUrl, canConnect } from '../../src/renderer/src/lib/sites'
import { mergeEntries } from '../../src/renderer/src/lib/collection'
import { countKind } from '../../src/renderer/src/lib/list'
import { isUnnamed } from '../../src/renderer/src/lib/sites'
import { siteName } from '../../src/renderer/src/i18n'
import { followSections, tabCounts, tabsOf } from '../../src/renderer/src/lib/collection'
import { channelEntries } from '../../src/renderer/src/mock/data'
import { dictionaries, errorText } from '../../src/renderer/src/i18n'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PRESET, type CollectionEntry, type Download } from '@shared/types'
import { en } from '@/i18n/en'
import { ofThem, tr } from '@/i18n/tr'
import { availableSorts, latest, replaceIn, sectionsOf, setRange, sortEntries, totals } from '@/lib/collection'
import { formatTotal } from '@/lib/format'
import { buildRows, rowIds, summarize } from '@/lib/groups'
import { counts, stateCounts, type ListView } from '@/lib/list'
import { EMPTY_SELECTION, select } from '@/lib/selection'

const view: ListView = { query: '', state: 'all', kind: 'all', sort: 'newest' }
const download = (id: string, patch: Partial<Download> = {}): Download => ({
  id, url: id, site: 'youtube', title: id, status: 'done', preset: DEFAULT_PRESET, progress: 1, folder: 'x', createdAt: 1, ...patch
})
const group = (id: string, title = id) => ({ id, title, kind: 'playlist' as const, url: id, folder: 'x', total: 9 })
const members = (id: string, count: number, patch: Partial<Download> = {}) =>
  Array.from({ length: count }, (_, i) => download(`${id}${i}`, { group: group(id, `Liste ${id}`), groupIndex: count - i, ...patch }))

const keys = (rows: ReturnType<typeof buildRows>) => rows.map((r) => r.key)

describe('gruplama', () => {
  it('üçten çok öğeli grup kapalı, az olan açık başlar; tek öğe normal satırdır', () => {
    const rows = buildRows([...members('a', 4, { createdAt: 3 }), ...members('b', 2, { createdAt: 2 }), ...members('c', 1)], view, {})
    expect(keys(rows)).toEqual(['g:a', 'g:b', 'b1', 'b0', 'c0'])
    expect(rows.at(-1)).toMatchObject({ type: 'item', child: false })
  })
  it('hatırlanan açık durum ve groupIndex sırası', () => {
    expect(keys(buildRows(members('a', 4), view, { a: true }))).toEqual(['g:a', 'a3', 'a2', 'a1', 'a0'])
  })
  it('kapalı grubun içindeki arama eşleşmesi görünür; grup adı eşleşirse kapalı kalır', () => {
    const items = members('a', 5)
    expect(keys(buildRows(items, { ...view, query: 'a3' }, {}))).toEqual(['g:a', 'a3'])
    expect(keys(buildRows(items, { ...view, query: 'liste' }, {}))).toEqual(['g:a'])
    expect(buildRows(items, { ...view, query: 'yok' }, {})).toEqual([])
  })
  it('süzgeç grubun yalnız eşleşen öğelerini kapsar', () => {
    const items = members('a', 4)
    items[1] = { ...items[1]!, status: 'error' }
    const [row] = buildRows(items, { ...view, state: 'error' }, {})
    expect(rowIds(row!)).toEqual(['a1'])
  })
  it('grup özetini hesaplar', () => {
    const items = members('a', 4)
    items[1] = { ...items[1]!, status: 'downloading', progress: 0.5, speed: 100, bytesTotal: 1000, bytesDone: 500 }
    items[2] = { ...items[2]!, status: 'error' }
    items[3] = { ...items[3]!, status: 'queued', progress: null }
    const s = summarize(items)
    expect(s).toMatchObject({ total: 4, done: 1, errors: 1, running: 1, queued: 1, speed: 100, progress: 0.375 })
    expect(s.eta).toBe(15)
    expect(s.current.id).toBe('a1')
  })
  it('grup satırı seçilince bütün öğeleri seçilir, Ctrl ile çıkarılır, Shift aralığı kapsar', () => {
    const expand = (k: string) => (k === 'g' ? ['g1', 'g2'] : [k])
    const order = ['x', 'g', 'y']
    const one = select(EMPTY_SELECTION, order, 'g', {}, expand)
    expect([...one.ids]).toEqual(['g1', 'g2'])
    expect([...select(one, order, 'g', { ctrl: true }, expand).ids]).toEqual([])
    expect([...select(select(EMPTY_SELECTION, order, 'x', {}, expand), order, 'y', { shift: true }, expand).ids]).toEqual(['x', 'g1', 'g2', 'y'])
  })
})

const entry = (id: string, patch: Partial<CollectionEntry> = {}): CollectionEntry => ({ id, url: id, title: id, alreadyDownloaded: false, ...patch })
const ids = (list: Iterable<CollectionEntry>) => [...list].map((e) => e.id)

describe('toplu seçim', () => {
  const videos = [entry('a', { duration: 30, views: 5 }), entry('b', { duration: 10 }), entry('c', { views: 9 })]
  it('yalnız verinin desteklediği sıralamaları sunar', () => {
    expect(availableSorts(videos, 'channel')).toEqual(['listed', 'views', 'shortest', 'longest'])
    expect(availableSorts([entry('a')], 'playlist')).toEqual(['listed'])
  })
  it('bilinmeyen değerleri sona koyarak sıralar', () => {
    expect(ids(sortEntries(videos, 'views', 'channel'))).toEqual(['c', 'a', 'b'])
    expect(ids(sortEntries(videos, 'shortest', 'channel'))).toEqual(['b', 'a', 'c'])
    expect(ids(sortEntries(videos, 'oldest', 'channel'))).toEqual(['c', 'b', 'a'])
    expect(ids(sortEntries(videos, 'newest', 'channel'))).toEqual(['a', 'b', 'c'])
  })
  it('son n: tarih varsa tarihe, yoksa kanalda başa, listede sona göre', () => {
    expect(ids(latest(videos, 2, 'channel'))).toEqual(['a', 'b'])
    expect(ids(latest(videos, 2, 'playlist'))).toEqual(['b', 'c'])
    expect(ids(latest([entry('a', { publishedAt: 1 }), entry('b', { publishedAt: 2 })], 1, 'playlist'))).toEqual(['b'])
  })
  it('sekmeler arasında seçim korunur', () => {
    const picked = new Set(['short-1'])
    expect([...replaceIn(picked, videos, [videos[1]!])]).toEqual(['short-1', 'b'])
    expect([...setRange(picked, videos, 2, 0, true)].sort()).toEqual(['a', 'b', 'c', 'short-1'])
    expect([...setRange(new Set(['a', 'b', 'short-1']), videos, 0, 1, false)]).toEqual(['short-1'])
  })
  it('sekmeleri ve toplamları verir', () => {
    expect(sectionsOf(videos)).toEqual([])
    expect(sectionsOf([entry('a'), entry('s', { section: 'shorts' })])).toEqual(['videos', 'shorts'])
    expect(totals([videos[0]!, videos[2]!, entry('l', { section: 'playlists' })])).toEqual({ videos: 2, lists: 1, seconds: 30, partial: true })
  })
})

describe('sayı ve etiketler', () => {
  it('Türkçe iyelik ekini okunuşa göre verir', () => {
    expect([0, 1, 2, 3, 6, 9, 10, 12, 20, 30, 40, 50, 60, 100, 1000].map(ofThem)).toEqual(
      ["0'ı", "1'i", "2'si", "3'ü", "6'sı", "9'u", "10'u", "12'si", "20'si", "30'u", "40'ı", "50'si", "60'ı", "100'ü", "1000'i"]
    )
    expect(tr.group.progress(12, 42, false, 'queued')).toBe("42 videodan 12'si indi")
    expect(tr.group.progress(3, 3, true, 'idle')).toBe('3 parçanın tamamı indi')
  })
  it('indirme düğmesini iki dilde adlandırır', () => {
    expect(tr.collection.get(18, 0, false, '')).toBe('18 videoyu indir')
    expect(tr.collection.get(18, 0, true, 'MP3')).toBe('18 parçayı MP3 olarak indir')
    expect(tr.collection.get(5, 3, false, '')).toBe('3 liste ve 5 videoyu indir')
    expect(tr.collection.get(0, 2, false, '')).toBe('2 listeyi indir')
    expect(en.collection.get(1, 0, true, 'MP3')).toBe('Download 1 track as MP3')
    expect(en.collection.get(5, 3, false, '')).toBe('Download 3 lists and 5 videos')
    expect(en.group.progress(1, 42, false, 'queued')).toBe('1 of 42 videos downloaded')
  })
})

describe('sayaçlar ve toplam süre', () => {
  it('seçimin süresini büyüklüğüne göre yazar', () => {
    expect([20, 35 * 60, 3600, 102 * 60, 100 * 3600, 1915 * 3600].map((n) => formatTotal(n, 'tr'))).toEqual(['1 dk', '35 dk', '1 sa', '1 sa 42 dk', '100 saat', '1.915 saat'])
    expect([35 * 60, 102 * 60, 1915 * 3600].map((n) => formatTotal(n, 'en'))).toEqual(['35 min', '1 h 42 min', '1,915 hours'])
  })
  it('seçim bekleyen liste satırı video sayılmaz', () => {
    expect(counts({ a: download('a', { status: 'choose' }), b: download('b') })).toMatchObject({ total: 2, videos: 1 })
  })
  it('ses seçiliyken parça der; hiç biten yoksa sırayı söyler', () => {
    expect(tr.collection.summary(14, 3, true)).toBe('3 liste ve 14 parça seçili')
    expect(en.collection.summary(1, 0, true)).toBe('1 track selected')
    expect(tr.group.progress(0, 2, true, 'queued')).toBe('2 parça sırada')
    expect(tr.group.progress(0, 42, false, 'running')).toBe('42 video iniyor')
    expect(tr.group.progress(0, 2, false, 'idle')).toBe('2 video')
    expect(en.group.progress(0, 2, true, 'queued')).toBe('2 tracks queued')
  })
})

describe('silme onayı ve hata metinleri', () => {
  const { tr, en } = dictionaries
  it('seçime göre ne silindiğini söyler', () => {
    expect(tr.confirm.removeBody(2, 0)).toBe('İnen dosyalar silinmez, diskte kalır.')
    expect(tr.confirm.removeBody(0, 1)).toBe('Bitmemiş indirme iptal edilir, yarım kalan veri silinir.')
    expect(tr.confirm.removeBody(1, 3)).toBe('Bitmemiş 3 indirme iptal edilir, yarım kalan veri silinir. Bitmiş dosya silinmez, diskte kalır.')
    expect(en.confirm.removeBody(0, 2)).toBe('2 unfinished downloads are cancelled and their partial data is deleted.')
    expect(en.confirm.removeBody(2, 1)).toContain('Finished files are not deleted')
    expect(en.confirm.removeBody(0, 0)).toContain('no file is deleted')
  })
  it('sessiz videodan ses istenince ayrı metin', () => {
    expect(errorText(tr, 'no_video', 'youtube', true).what).toBe('Alınacak ses bulunamadı.')
    expect(errorText(tr, 'no_video', 'youtube', false).what).toBe(tr.errors.no_video.what)
  })
  it('bağlantının sitesi', () => {
    expect(siteOfUrl('https://youtu.be/abc')).toBe('youtube')
    expect(siteOfUrl('https://m.facebook.com/x')).toBe('facebook')
    expect(siteOfUrl('https://notyoutube.com/x')).toBe('notyoutube.com')
    expect(siteOfUrl('bozuk')).toBe('')
    expect(canConnect('private', 'instagram')).toBe(true)
  })
})

describe('takip sekmeleri', () => {
  it('dokunulmadıysa sekme göndermez, adresteki sekmeyi işaretli gösterir', () => {
    expect(followSections('https://www.youtube.com/@x/shorts', null)).toEqual({ shown: ['shorts'], send: undefined })
    expect(followSections('https://www.youtube.com/@x/streams?view=0', null)).toEqual({ shown: ['streams'], send: undefined })
    expect(followSections('https://www.youtube.com/@x', null)).toEqual({ shown: ['videos'], send: undefined })
  })
  it('seçimi olduğu gibi, izlenemeyen sekmede görüneni gönderir', () => {
    expect(followSections('https://www.youtube.com/@x/shorts', ['videos', 'shorts']).send).toEqual(['videos', 'shorts'])
    expect(followSections('https://www.youtube.com/@x/playlists', null).send).toEqual(['videos'])
  })
})

describe('alınamayan sekme', () => {
  const entries = channelEntries({ videos: 3, shorts: 0, streams: 0, playlists: 2 })
  it('tek sekme kalsa da sırasında gösterilir', () => {
    expect(tabsOf(entries, ['videos'], ['shorts'])).toEqual(['videos', 'shorts', 'playlists'])
    expect(tabsOf(channelEntries({ videos: 3, shorts: 0, streams: 0, playlists: 0 }), undefined, ['streams'])).toEqual(['videos', 'streams'])
  })
  it('hata yoksa sekmeler değişmez', () => {
    expect(tabsOf(entries, ['videos', 'playlists'], [])).toEqual(['videos', 'playlists'])
  })
  it('satır sayıları oynatma listelerini saymaz', () => {
    expect(tabCounts(entries)).toEqual([['videos', 3]])
  })
})

describe('bot_check satır metni', () => {
  it('kendiliğinden deneneceğini söylemez', () => {
    expect(errorText(dictionaries.tr, 'bot_check', 'youtube').next).toBe('Biraz bekleyip yeniden deneyin. Hesabınızı bağlamak bunu azaltır.')
    expect(errorText(dictionaries.en, 'bot_check', 'youtube').next).not.toContain('by itself')
  })
})

describe('seçim düğmesi: tekil, çoğul ve hâl', () => {
  it.each([
    [1, 0, false, '1 videoyu indir', 'Download 1 video'],
    [5, 0, false, '5 videoyu indir', 'Download 5 videos'],
    [0, 1, false, '1 listeyi indir', 'Download 1 list'],
    [0, 3, false, '3 listeyi indir', 'Download 3 lists'],
    [1, 1, false, '1 liste ve 1 videoyu indir', 'Download 1 list and 1 video'],
    [5, 1, false, '1 liste ve 5 videoyu indir', 'Download 1 list and 5 videos'],
    [1, 3, false, '3 liste ve 1 videoyu indir', 'Download 3 lists and 1 video'],
    [1, 0, true, '1 parçayı indir', 'Download 1 track'],
    [2, 2, true, '2 liste ve 2 parçayı indir', 'Download 2 lists and 2 tracks']
  ])('%i video, %i liste, ses=%s', (videos, lists, audio, trText, enText) => {
    expect(tr.collection.get(videos, lists, audio, '')).toBe(trText)
    expect(en.collection.get(videos, lists, audio, '')).toBe(enText)
  })
  it('biçim adıyla', () => {
    expect(tr.collection.get(1, 1, true, 'MP3')).toBe('1 liste ve 1 parçayı MP3 olarak indir')
    expect(tr.collection.get(0, 2, true, 'MP3')).toBe('2 listeyi MP3 olarak indir')
  })
})

describe('sayaç ve site adı', () => {
  const item = (kind: 'video' | 'audio', status = 'done') => ({ status, preset: { ...DEFAULT_PRESET, kind } }) as Download
  it('video, parça, öğe', () => {
    expect(countKind([item('video'), item('video', 'choose')])).toBe('video')
    expect(countKind([item('audio'), item('video', 'choose')])).toBe('audio')
    expect(countKind([item('audio'), item('video')])).toBe('mixed')
    expect([tr.list.count(3, 'audio'), tr.list.count(3, 'mixed'), tr.list.running(1, 'audio')]).toEqual(['3 parça', '3 öğe', '1 parça iniyor'])
    expect([en.list.count(1, 'audio'), en.list.count(2, 'mixed'), en.list.running(2)]).toEqual(['1 track', '2 items', '2 videos downloading'])
  })
  it('bilinen site görünen adıyla, bilinmeyen alan adıyla', () => {
    expect(siteName('soundcloud.com')).toBe('SoundCloud')
    expect(siteName('ornek.org')).toBe('ornek.org')
  })
})

describe('grup ilerlemesi', () => {
  it('yalnız bir kısmı inerken hepsinin indiğini söylemez', () => {
    expect(tr.group.progress(0, 42, false, 'running', 1)).toBe("42 videodan 1'i iniyor")
    expect(en.group.progress(0, 42, false, 'running', 1)).toBe('Downloading 1 of 42 videos')
    expect(tr.group.progress(0, 3, false, 'running', 3)).toBe('3 video iniyor')
  })
})

describe('sonradan gelen girdiler', () => {
  const bare = { id: '2439710028', url: 'https://soundcloud.com/a/b', title: 'soundcloud.com 2439710028', alreadyDownloaded: true } as CollectionEntry
  it('uydurma adı tanır', () => {
    expect(isUnnamed(bare.title, bare.url, bare.id)).toBe(true)
    expect(isUnnamed('Gece kaydı', bare.url, bare.id)).toBe(false)
  })
  it('kimlikle işler, sırayı ve indirildi bilgisini korur', () => {
    const other = { ...bare, id: '1', title: 'Bir' }
    const merged = mergeEntries([other, bare], { [bare.id]: { ...bare, title: 'Seans', duration: 200, alreadyDownloaded: false } })
    expect(merged.map((e) => e.title)).toEqual(['Bir', 'Seans'])
    expect(merged[1]).toMatchObject({ duration: 200, alreadyDownloaded: true })
  })
})

describe('sıralama seçenekleri', () => {
  it('tarih yoksa yalnız liste sırası', () => {
    const entry = { id: '1', url: 'u', title: 't', alreadyDownloaded: false } as CollectionEntry
    expect(availableSorts([entry], 'channel')).toEqual(['listed'])
    expect(availableSorts([{ ...entry, publishedAt: 1 }], 'channel')).toEqual(['newest', 'oldest'])
  })
})

describe('site adına gelen ek', () => {
  it('okunuşa uyar, bilinmeyen sitede eksiz metin kullanılır', () => {
    expect(['YouTube', 'Vimeo', 'X', 'Reddit', 'Twitch'].map(tr.row.connectShort)).toEqual(['YouTube’a bağlan', 'Vimeo’ya bağlan', 'X’e bağlan', 'Reddit’e bağlan', 'Twitch’e bağlan'])
    expect(tr.row.connectShort('ornek.com')).toBe('Hesabınızı bağlayın')
  })
})

describe('ızgara ve sayaçlar', () => {
  it('ızgarada gruplar kapalı başlar, hatırlanan açık durum korunur', () => {
    expect(keys(buildRows(members('a', 2), view, {}, true))).toEqual(['g:a'])
    expect(keys(buildRows(members('a', 2), view, { a: true }, true))).toEqual(['g:a', 'a1', 'a0'])
  })
  it('durum sayıları tür süzgecine uyar', () => {
    const items = [
      download('a'), download('b', { status: 'queued' }), download('c', { status: 'error' }),
      download('d', { preset: { ...DEFAULT_PRESET, kind: 'audio' } })
    ]
    expect(stateCounts(items, 'all')).toEqual({ all: 4, active: 1, done: 2, error: 1 })
    expect(stateCounts(items, 'audio')).toEqual({ all: 1, active: 0, done: 1, error: 0 })
  })
})
