import type { AudioFormat, Preset, Quality } from '@shared/types'
import { folderName, type Lang } from './format'

export const QUALITIES: Quality[] = ['best', 4320, 2160, 1440, 1080, 720, 480, 360]
export const AUDIO_FORMATS: AudioFormat[] = ['original', 'mp3', 'm4a', 'opus', 'wav']

export function qualityLabel(quality: Quality, lang: Lang): string {
  if (quality === 'best') return lang === 'tr' ? 'En yüksek' : 'Highest'
  if (quality === 4320) return '8K'
  if (quality === 2160) return '4K'
  return `${quality}p`
}

export function audioLabel(format: AudioFormat, lang: Lang): string {
  if (format === 'original') return lang === 'tr' ? 'Özgün' : 'Original'
  return format === 'opus' ? 'Opus' : format.toUpperCase()
}

export function languageName(code: string, lang: Lang): string {
  try {
    return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

export type Slot = 'kind' | 'quality' | 'compat' | 'audio' | 'subtitles' | 'folder'
export type Segment = { text: string; slot?: Slot }

function subtitlePhrase(preset: Preset, lang: Lang): string {
  const { enabled, langs } = preset.subtitles
  if (!enabled || !langs.length) return lang === 'tr' ? 'altyazısız' : 'without subtitles'
  if (langs.length > 2) return lang === 'tr' ? `${langs.length} dilde altyazıyla` : `with subtitles in ${langs.length} languages`
  const names = langs.map((code) => languageName(code, lang))
  return lang === 'tr' ? `${names.join(' ve ')} altyazıyla` : `with ${names.join(' and ')} subtitles`
}

export function presetSentence(preset: Preset, folder: string, lang: Lang): Segment[] {
  const video = preset.kind === 'video'
  const tr = lang === 'tr'
  const name = folderName(folder)
  const quality =
    preset.quality === 'best'
      ? tr ? 'en yüksek kalitede' : 'the highest quality'
      : tr ? `${qualityLabel(preset.quality, lang)} kalitede` : qualityLabel(preset.quality, lang)
  const audio =
    preset.audioFormat === 'original'
      ? tr ? 'özgün biçimde' : 'its original format'
      : tr ? `${audioLabel(preset.audioFormat, lang)} biçiminde` : `${audioLabel(preset.audioFormat, lang)} format`
  const compat =
    preset.compat === 'max'
      ? tr ? 'en iyi görüntüyle' : 'with the best picture'
      : tr ? 'her cihazda açılacak biçimde' : 'playable on any device'
  const main: Segment = video ? { text: quality, slot: 'quality' } : { text: audio, slot: 'audio' }
  const extras: Segment[] = video
    ? [{ text: ', ' }, { text: compat, slot: 'compat' }, { text: ', ' }, { text: subtitlePhrase(preset, lang), slot: 'subtitles' }]
    : []

  if (tr) {
    return [
      { text: video ? 'Video' : 'Ses', slot: 'kind' },
      { text: ' olarak, ' },
      main,
      ...extras,
      { text: ', ' },
      { text: name, slot: 'folder' },
      { text: ' klasörüne indir.' }
    ]
  }
  return [
    { text: 'Download as ' },
    { text: video ? 'video' : 'audio', slot: 'kind' },
    { text: ' in ' },
    main,
    ...extras,
    { text: ', to the ' },
    { text: name, slot: 'folder' },
    { text: ' folder.' }
  ]
}

export function presetSummary(preset: Preset, lang: Lang): string {
  if (preset.kind === 'audio') return `${lang === 'tr' ? 'Ses' : 'Audio'}, ${audioLabel(preset.audioFormat, lang)}`
  return `Video, ${qualityLabel(preset.quality, lang)}`
}
