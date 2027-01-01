import { AudioLines, Captions, ChevronDown, FileAudio, Film, Folder, FolderOpen, Gauge, MonitorPlay } from 'lucide-react'
import { Menu, type MenuEntry } from '../../components/Menu'
import { useLang, useT } from '../../i18n'
import { AUDIO_FORMATS, audioLabel, languageName, presetSentence, qualityChoices, qualityLabel, type Slot } from '../../lib/preset'
import { pickDefaultFolder, updatePreset } from '../../store/actions'
import { useStore } from '../../store/store'

export const SUBTITLE_LANGS = ['tr', 'en', 'de', 'fr', 'es', 'ar', 'ru', 'ja']

export function PresetChips() {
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

  const icons: Record<Slot, typeof Film> = {
    kind: preset.kind === 'audio' ? AudioLines : Film,
    quality: Gauge,
    compat: MonitorPlay,
    audio: FileAudio,
    subtitles: Captions,
    folder: Folder
  }

  // Cümlenin bağ sözcükleri atılır; her seçim kendi düğmesinde durur.
  return (
    <div className="preset-chips" role="group" aria-label={t.preset.group}>
      {presetSentence(preset, folder, lang).map(({ slot, text }) => {
        if (!slot) return null
        const Icon = icons[slot]
        return (
          <Menu key={slot} className="preset-chip" label={`${text}. ${t.preset.change(menus[slot].name)}`} tip={menus[slot].name} entries={menus[slot].entries}>
            <Icon size={16} aria-hidden />
            <bdi data-slot={slot}>{text}</bdi>
            <ChevronDown className="preset-caret" size={14} aria-hidden />
          </Menu>
        )
      })}
    </div>
  )
}
