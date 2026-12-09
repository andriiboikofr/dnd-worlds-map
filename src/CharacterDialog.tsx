import { useEffect, useState } from 'react'
import { askClipboardImage, pastedImage } from './clipboard'
import { useCampaign } from './store'
import { live } from './types'

type Props = {
  dimensionName: string
  /** Pre-filled when made from selected canvas items; those already carry their own picture. */
  initialName?: string
  fromSelection: boolean
  onSubmit: (name: string, sameAs: string, portrait?: File) => void
  onClose: () => void
}

export function CharacterDialog({ dimensionName, initialName = '', fromSelection, onSubmit, onClose }: Props) {
  const c = useCampaign()
  const [name, setName] = useState(initialName)
  const [sameAs, setSameAs] = useState('')
  const [portrait, setPortrait] = useState<File>()
  const [preview, setPreview] = useState<string>()
  useEffect(() => {
    if (!portrait) return setPreview(undefined)
    const url = URL.createObjectURL(portrait)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [portrait])

  const characters = live(c.characters)
  const general = (sameAs.trim() || name.trim()).toLowerCase()
  const match = characters.find((x) => x.name.trim().toLowerCase() === general)
  const elsewhere = match
    ? live(c.variants).filter((v) => v.characterId === match.id).map((v) => c.dimensions[v.dimensionId]?.name).filter(Boolean)
    : []

  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSubmit(name, sameAs, portrait) }}
        onPaste={(e) => {
          // a copied picture becomes the portrait; text still pastes into the fields as usual
          const file = !fromSelection && pastedImage(e)
          if (!file) return
          e.preventDefault()
          e.stopPropagation() // not onto the board behind
          setPortrait(file)
        }}>
        <h2>{fromSelection ? 'Персонаж із вибраного' : 'Новий персонаж'} у вимірі «{dimensionName}»</h2>
        <label>
          Ім'я в цьому вимірі
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} list="known-characters" placeholder="напр. Елара" />
        </label>
        <label>
          Та сама особа, що й <small>(лише якщо деінде має інше ім'я)</small>
          <input value={sameAs} onChange={(e) => setSameAs(e.target.value)} list="known-characters" placeholder="виберіть наявного персонажа" />
        </label>
        <datalist id="known-characters">
          {characters.map((x) => <option key={x.id} value={x.name} />)}
        </datalist>
        {!fromSelection && (
          <label>
            Портрет <small>(необов'язково)</small>
            <div className="row">
              {preview && <img className="preview" src={preview} alt="Портрет" />}
              <input className="grow" type="file" accept="image/*" onChange={(e) => setPortrait(e.target.files?.[0])} />
              <button type="button" onClick={async () => setPortrait((await askClipboardImage()) ?? portrait)}>Вставити</button>
            </div>
            <small>Або скопіюйте зображення й натисніть тут Ctrl+V (на Mac Cmd+V).</small>
          </label>
        )}
        {name.trim() && (
          <p className="hint">
            {match
              ? `Додає версію персонажа «${match.name}» у вимірі «${dimensionName}»${elsewhere.length ? `. Уже є у вимірах: ${elsewhere.join(', ')}` : ''}.`
              : `Створює нового персонажа «${sameAs.trim() || name.trim()}».`}
          </p>
        )}
        <div className="row end">
          <button type="button" onClick={onClose}>Скасувати</button>
          <button className="primary" disabled={!name.trim()}>Створити</button>
        </div>
      </form>
    </div>
  )
}
