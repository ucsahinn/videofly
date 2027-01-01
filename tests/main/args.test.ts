import { describe, expect, it } from 'vitest'
import { DEFAULT_PRESET, type Preset } from '@shared/types'
import { baseArgs, FORMATS, networkArgs, perJobRate, presetArgs } from '../../src/main/engine/args'

const preset = (patch: Partial<Preset> = {}): Preset => ({ ...DEFAULT_PRESET, ...patch })
const value = (args: string[], flag: string) => args[args.indexOf(flag) + 1]

describe('presetArgs', () => {
  it('en iyi kalite: çözünürlük, fps, HDR sırasıyla; yeniden kodlama yok', () => {
    const args = presetArgs(preset())
    expect(value(args, '-f')).toBe('bv*+ba/b')
    expect(value(args, '-S')).toBe('lang,res,fps,hdr:12,quality,vbr,vcodec,channels,acodec,proto,br')
    expect(value(args, '--merge-output-format')).toBe('mp4/mkv')
    expect(args).not.toContain('--recode-video')
    expect(args).not.toContain('--force-keyframes-at-cuts')
  })

  it('kalite sınırı sıralamaya girer', () => {
    expect(value(presetArgs(preset({ quality: 1080 })), '-S')).toContain('res:1080')
  })

  it('universal: önce H.264 + AAC, sonra en iyisi', () => {
    const format = value(presetArgs(preset({ compat: 'universal' })), '-f')!
    expect(format.startsWith("bv*[vcodec~='^(avc|h264)']+ba[acodec~=?'^(mp4a|aac)']/")).toBe(true)
    expect(format.endsWith('/bv*+ba/b')).toBe(true)
  })

  it('dublaj: özgün dil ve kaynakta olmayan dil eklenmez', () => {
    const args = presetArgs(preset({ audioLangs: ['de', 'en', 'fr'] }), { originalLang: 'en-US', availableAudio: ['en-US', 'de-DE'] })
    expect(value(args, '-f')).toBe('bv+ba+ba[language^=de]/bv*+ba/b')
    expect(args).toContain('--audio-multistreams')
    expect(value(args, '--merge-output-format')).toBe('mkv')
  })

  it('özgün ses yeniden kodlanmaz, muxed kaynaktan çıkarılır', () => {
    const args = presetArgs(preset({ kind: 'audio' }))
    expect(value(args, '-f')).toBe('ba/b')
    expect(args).toContain('-x')
    expect(value(args, '--audio-format')).toBe('best')
  })

  it('WAV için kapak gömülmez', () => {
    expect(presetArgs(preset({ kind: 'audio', audioFormat: 'wav' }))).not.toContain('--embed-thumbnail')
    expect(presetArgs(preset({ kind: 'audio', audioFormat: 'mp3' }))).toContain('--embed-thumbnail')
  })

  it('altyazı, SponsorBlock ve klip', () => {
    const args = presetArgs(
      preset({ subtitles: { enabled: true, langs: ['tr', '$(x)'], auto: true, embed: true }, sponsorBlock: true }),
      { clip: { start: 0, end: 6 } }
    )
    expect(value(args, '--sub-langs')).toBe('tr,tr-(?-i:[A-Z]{2})')
    expect(args).toEqual(expect.arrayContaining(['--write-subs', '--write-auto-subs', '--convert-subs', '--sponsorblock-remove', '--force-keyframes-at-cuts']))
    expect(value(args, '--download-sections')).toBe('*0-6')
  })
})

describe('motor ve ağ argümanları', () => {
  it('ayar dosyası yok sayılır, motor yolları verilir', () => {
    expect(baseArgs({ deno: 'C:\\b\\deno.exe', ffmpeg: 'C:\\b\\ffmpeg.exe' }, 'C:\\b')).toEqual(
      ['--ignore-config', '--encoding', 'utf-8', '--js-runtimes', 'deno:C:\\b\\deno.exe', '--ffmpeg-location', 'C:\\b'])
  })
  it('hız sınırı iş sayısına bölünür', () => {
    expect(perJobRate(900, 3, 10)).toBe(300)
    expect(perJobRate(900, 3, 1)).toBe(900)
    expect(perJobRate(0, 3, 2)).toBe(0)
    expect(networkArgs({ rateKBps: 300, proxy: 'socks5://h:1' })).toEqual(
      ['--socket-timeout', '30', '--limit-rate', '300K', '--proxy', 'socks5://h:1'])
  })
})

describe('FLAC, MKV ve canlıyı baştan', () => {
  it('FLAC dönüştürülür, kapak gömülür', () => {
    const args = presetArgs(preset({ kind: 'audio', audioFormat: 'flac' }))
    expect(value(args, '--audio-format')).toBe('flac')
    expect(args).toContain('--embed-thumbnail')
  })
  it('MKV yeniden kodlamadan; uyumlu kipte ve seste yok', () => {
    const args = presetArgs(preset({ container: 'mkv' }), { mp4Only: true })
    expect(value(args, '--merge-output-format')).toBe('mkv')
    expect(value(args, '--remux-video')).toBe('mkv')
    expect(args).not.toContain('--recode-video')
    expect(args).toContain('VideoRemuxer+ffmpeg_i:-format_whitelist ' + FORMATS)
    for (const patch of [{ container: 'auto' }, { container: 'mkv', compat: 'universal' }, { container: 'mkv', kind: 'audio' }] as const) {
      expect(presetArgs(preset(patch))).not.toContain('--remux-video')
    }
  })
  it('baştan kayıt yalnız yayındaki öğede', () => {
    expect(presetArgs(preset({ liveFromStart: true }), { live: true })).toContain('--live-from-start')
    expect(presetArgs(preset({ liveFromStart: true }))).not.toContain('--live-from-start')
    expect(presetArgs(preset(), { live: true })).not.toContain('--live-from-start')
  })
})
