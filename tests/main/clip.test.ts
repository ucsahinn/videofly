import { describe, expect, it } from 'vitest'
import { DEFAULT_PRESET } from '@shared/types'
import { presetArgs } from '../../src/main/engine/args'
import { cutChapters, cutSrt, ffmetadata, subtitleLanguage } from '../../src/main/engine/clip'

const srt = [
  '1', '00:00:55,000 --> 00:00:59,000', 'önce', '',
  '2', '00:00:58,500 --> 00:01:02,000', 'başta taşan', '',
  '3', '00:01:10,000 --> 00:01:12,250', 'iki', 'satır', '',
  '4', '00:01:19,000 --> 00:01:25,000', 'sonda taşan', '',
  '5', '00:01:20,000 --> 00:01:22,000', 'sonra', ''
].join('\r\n')

describe('kesit', () => {
  it('altyazıyı kırpar, kaydırır ve yeniden numaralar', () => {
    expect(cutSrt(srt, 60, 80)).toBe(
      '1\n00:00:00,000 --> 00:00:02,000\nbaşta taşan\n\n' +
      '2\n00:00:10,000 --> 00:00:12,250\niki\nsatır\n\n' +
      '3\n00:00:19,000 --> 00:00:20,000\nsonda taşan\n'
    )
    expect(cutSrt(srt, 200, 220)).toBe('')
  })

  it('bölümleri aralığa sığdırır', () => {
    const chapters = [{ start: 0, end: 50, title: 'A' }, { start: 50, end: 70, title: 'B=1' }, { start: 70, end: 120, title: 'C' }]
    const cut = cutChapters(chapters, 63, 83)
    expect(cut).toEqual([{ start: 0, end: 7, title: 'B=1' }, { start: 7, end: 20, title: 'C' }])
    expect(ffmetadata(cut)).toContain('START=7000\nEND=20000\ntitle=C')
    expect(ffmetadata(cut)).toContain('title=B\\=1')
  })

  it('dil etiketini üç harfe çevirir', () => {
    expect(['tr', 'en-US', 'yue'].map(subtitleLanguage)).toEqual(['tur', 'eng', 'yue'])
  })

  it('kesitte sesi kopyalamaz ve altyazıyı yt-dlp ile gömmez', () => {
    const preset = { ...DEFAULT_PRESET, subtitles: { enabled: true, langs: ['tr'], embed: true, auto: false } }
    const args = presetArgs(preset, { clip: { start: 60, end: 80 } })
    expect(args.join(' ')).not.toContain('-c:a copy')
    expect(args).not.toContain('--embed-subs')
    expect(args.join(' ')).toContain('--convert-subs srt')
    expect(presetArgs(preset)).toContain('--embed-subs')
  })
})

describe('bozuk altyazı (TED)', () => {
  it('boş satırsız ikinci zaman satırı metne karışmaz ve yinelenmez', () => {
    const text = '1\n00:00:58,101 --> 00:01:00,846\nbir\niki\n00:00:58.101 --> 00:01:00.846\nbir\niki\n\n2\n00:01:00,870 --> 00:01:04,666\nüç\n'
    expect(cutSrt(text, 60, 70)).toBe('1\n00:00:00,000 --> 00:00:00,846\nbir\niki\n\n2\n00:00:00,870 --> 00:00:04,666\nüç\n')
  })
})
