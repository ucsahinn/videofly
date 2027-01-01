import { useId, useRef, useState } from 'react'
import { useT } from '../i18n'

/** Windows'un dosya alanı kendi dilinde yazar ve biçim almaz: gizli durur, düğme onu açar. */
export function FilePick({ label, accept, clear, onPick }: { label: string; accept: string; clear?: { label: string; onClear: () => void }; onPick: (file: File) => void }) {
  const t = useT()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [name, setName] = useState('')
  return (
    <div className="file-pick">
      <span id={`${id}-label`}>{label}</span>
      <div>
        <button ref={button} type="button" className="button is-small" aria-describedby={`${id}-label ${id}-name`} onClick={() => input.current?.click()}>{t.settings.pickFile}</button>
        <span id={`${id}-name`} className="hint" dir="auto">{name || t.settings.noFile}</span>
        {clear && name && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setName('')
              clear.onClear()
              button.current?.focus()
            }}
          >
            {clear.label}
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        onChange={(event) => {
          const file = event.target.files?.[0]
          // Aynı dosya yeniden seçilebilsin.
          event.target.value = ''
          if (!file) return
          setName(file.name)
          onPick(file)
        }}
      />
    </div>
  )
}
