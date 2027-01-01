import { describe, expect, it } from 'vitest'
import { DEFAULT_PRESET, type Download } from '@shared/types'
import { schedule as words } from '@/i18n/schedule'
import { buttonText, isScheduled, locative, nextTextChange, parseLocal, startsText, timeProblem, toLocalInput, tomorrowMorning, tonight, whenTime } from '@/lib/schedule'
import { metaParts } from '@/views/downloads/rowText'
import { dictionaries } from '@/i18n'

// Yerel saatle kurulur: sınama her saat diliminde aynı sonucu verir.
const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime()
const now = at(1, 14, 30)

describe('hazır saatler', () => {
  it('bu gece bir sonraki 02:00, yarın sabah ertesi takvim günü', () => {
    expect(tonight(now)).toBe(at(2, 2))
    expect(tonight(at(1, 0, 30))).toBe(at(1, 2))
    // 1 dakikadan az kaldıysa bir sonraki geceye geçer.
    expect(tonight(at(1, 1, 59) + 30_000)).toBe(at(2, 2))
    expect(tonight(at(1, 1, 59))).toBe(at(1, 2))
    expect(tomorrowMorning(now)).toBe(at(2, 8))
    expect(tomorrowMorning(at(31, 23))).toBe(new Date(2027, 1, 1, 8).getTime())
  })
  it('seçime göre saati verir', () => {
    expect(whenTime('now', '', now)).toBeNull()
    expect(whenTime('tonight', '', now)).toBe(at(2, 2))
    expect(whenTime('pick', '2027-01-03T09:15', now)).toBe(at(3, 9, 15))
    expect(whenTime('pick', '', now)).toBeNull()
  })
})

describe('geçerlilik', () => {
  it('en az 1 dakika, en çok 30 gün sonrasını kabul eder', () => {
    expect(timeProblem(null, now)).toBe('empty')
    expect(timeProblem(now - 1, now)).toBe('soon')
    expect(timeProblem(now + 59_999, now)).toBe('soon')
    expect(timeProblem(now + 60_000, now)).toBeNull()
    expect(timeProblem(now + 30 * 86_400_000, now)).toBeNull()
    expect(timeProblem(now + 30 * 86_400_000 + 1, now)).toBe('late')
  })
  it('datetime-local değerini yerel saatle gidiş dönüş okur', () => {
    expect(toLocalInput(at(3, 9, 5))).toBe('2027-01-03T09:05')
    expect(parseLocal('2027-01-03T09:05')).toBe(at(3, 9, 5))
    expect(parseLocal('bozuk')).toBeNull()
  })
})

describe('metin', () => {
  it('Türkçe eki saatin okunuşuna uydurur', () => {
    const suffix = (h: number, m = 0) => locative(at(1, h, m))
    expect([suffix(0), suffix(2), suffix(3), suffix(6), suffix(9), suffix(10), suffix(20), suffix(14, 30), suffix(14, 40), suffix(14, 50)])
      .toEqual(['da', 'de', 'te', 'da', 'da', 'da', 'de', 'da', 'ta', 'de'])
  })
  it('bugün, yarın, sonra tarih yazar', () => {
    const early = at(1, 0, 30)
    expect(startsText(at(1, 2), early, 'tr')).toBe("Bugün 02:00'de başlayacak")
    expect(startsText(at(2, 8), now, 'tr')).toBe("Yarın 08:00'de başlayacak")
    expect(startsText(at(3, 14), now, 'tr')).toBe("3 Ocak 14:00'te başlayacak")
    expect(startsText(at(1, 20), now, 'en')).toBe('Starts today at 8:00 PM')
    expect(startsText(at(2, 2), now, 'en')).toBe('Starts tomorrow at 2:00 AM')
    expect(startsText(at(3, 14), now, 'en')).toBe('Starts on January 3 at 2:00 PM')
  })
  it('düğme 24 saatten uzaktaysa günü de söyler', () => {
    expect(buttonText(at(2, 2), now, 'tr')).toBe("02:00'de indir")
    expect(buttonText(at(2, 23), now, 'tr')).toBe("Yarın 23:00'te indir")
    expect(buttonText(at(5, 8), now, 'tr')).toBe("5 Ocak 08:00'de indir")
    expect(buttonText(at(2, 2), now, 'en')).toBe('Download at 2:00 AM')
    expect(buttonText(at(5, 8), now, 'en')).toBe('Download January 5 at 8:00 AM')
  })
  it('iki dil aynı anahtarları taşır', () => {
    expect(Object.keys(words.en)).toEqual(Object.keys(words.tr))
    expect(Object.keys(words.en.problems)).toEqual(Object.keys(words.tr.problems))
  })
})

describe('bekleyen satır', () => {
  const item = (patch: Partial<Download>): Download => ({
    id: 'a', url: 'https://youtu.be/a', site: 'youtube', title: 'a', status: 'queued', preset: DEFAULT_PRESET, progress: null, folder: '', createdAt: 0, ...patch
  })

  it('saati gelmemiş olanı ayırır', () => {
    expect(isScheduled(item({ startAt: now + 1 }), now)).toBe(true)
    expect(isScheduled(item({ startAt: now }), now)).toBe(false)
    expect(isScheduled(item({}), now)).toBe(false)
    expect(isScheduled(item({ status: 'downloading', startAt: now + 1 }), now)).toBe(false)
  })
  it('sıra numarası yerine saatini yazar', () => {
    const startAt = Date.now() + 3_600_000
    expect(metaParts(item({ startAt }), dictionaries.tr, 'tr', 2)).toEqual([startsText(startAt, Date.now(), 'tr')])
  })
  it('metin gece yarısında ya da saatinde yenilenir', () => {
    expect(nextTextChange(at(3, 14), now)).toBe(at(2, 0))
    expect(nextTextChange(at(1, 20), now)).toBe(at(1, 20))
  })
})
