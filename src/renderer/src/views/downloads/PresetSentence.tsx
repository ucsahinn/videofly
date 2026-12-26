import { FolderOpen } from 'lucide-react'
import { Menu, type MenuEntry } from '../../components/Menu'
import { useLang, useT } from '../../i18n'
import { AUDIO_FORMATS, audioLabel, languageName, presetSentence, qualityChoices, qualityLabel, type Slot } from '../../lib/preset'
import { pickDefaultFolder, updatePreset } from '../../store/actions'
import { useStore } from '../../store/store'

export const SUBTITLE_LANGS = ['tr', 'en', 'de', 'fr', 'es', 'ar', 'ru', 'ja']

export function PresetSentence() {
  const t = useT()
  const lang = useLang()
  const preset = useStore((s) => s.settings.preset)
  const folder = useStore((s) => s.settings.folder)
  const subtitles = preset.subtitles

  const toggleLang = (code: string) => {
    const langs = !subtitles.enabled ? [code] : subtitles.langs.includes(code) ? subtitles.langs.filter((c) => c !== code) : [...subtitles.langs, code]
    updatePreset({ subtitles: { ...subtitles, langs, enabled: langs.length > 0 } })
  }

  const menus: Record<Slot, { name: string; entries: MenuEntry[] }> = {
    kind: {
      name: t.preset.kind,
      entries: (['video', 'audio'] as const).map((kind) => ({
        type: 'item', role: 'radio', label: t.preset[kind], checked: preset.kind === kind, onSelect: () => updatePreset({ kind })
      }))
    },
    quality: {
      name: t.preset.quality,
      entries: [
        ...qualityChoices(preset.quality).map((quality): MenuEntry => ({
          type: 'item', role: 'radio', label: qualityLabel(quality, lang), checked: preset.quality === quality, onSelect: () => updatePreset({ quality })
        })),
        { type: 'separator' },
        { type: 'note', label: t.preset.qualityNote }
      ]
    },
    compat: {
      name: t.preset.compat,
      entries: [
        { type: 'item', role: 'radio', label: t.preset.compatMax, hint: t.preset.compatMaxHint, checked: preset.compat === 'max', onSelect: () => updatePreset({ compat: 'max' }) },
        { type: 'item', role: 'radio', label: t.preset.compatUniversal, hint: t.preset.compatUniversalHint, checked: preset.compat === 'universal', onSelect: () => updatePreset({ compat: 'universal' }) }
      ]
    },
    audio: {
      name: t.preset.audioFormat,
      entries: AUDIO_FORMATS.map((audioFormat) => ({
        type: 'item', role: 'radio', label: audioLabel(audioFormat, lang), checked: preset.audioFormat === audioFormat, onSelect: () => updatePreset({ audioFormat })
      }))
    },
    subtitles: {
      name: t.preset.subtitles,
      entries: [
        { type: 'item', role: 'radio', label: t.preset.noSubtitles, checked: !subtitles.enabled, onSelect: () => updatePreset({ subtitles: { ...subtitles, enabled: false } }) },
        { type: 'separator' },
        ...SUBTITLE_LANGS.map((code): MenuEntry => ({
          type: 'item', role: 'checkbox', keepOpen: true, label: languageName(code, lang), checked: subtitles.enabled && subtitles.langs.includes(code), onSelect: () => toggleLang(code)
        })),
        { type: 'separator' },
        { type: 'item', role: 'checkbox', keepOpen: true, label: t.preset.autoSubtitles, checked: subtitles.auto, onSelect: () => updatePreset({ subtitles: { ...subtitles, auto: !subtitles.auto } }) }
      ]
    },
    folder: {
      name: t.preset.folder,
      entries: [
        { type: 'heading', label: t.preset.currentFolder },
        { type: 'note', label: folder },
        { type: 'item', label: t.preset.pickFolder, icon: <FolderOpen size={15} />, onSelect: () => void pickDefaultFolder() }
      ]
    }
  }

  return (
    <div className="sentence" role="group" aria-label={t.preset.group}>
      {presetSentence(preset, folder, lang).map((segment, i) =>
        segment.slot ? (
          <Menu key={segment.slot} className="slot" label={`${segment.text}. ${t.preset.change(menus[segment.slot].name)}`} entries={menus[segment.slot].entries}>
            <bdi>{segment.text}</bdi>
          </Menu>
        ) : (
          <span key={`text-${i}`}>{segment.text}</span>
        )
      )}
    </div>
  )
}
