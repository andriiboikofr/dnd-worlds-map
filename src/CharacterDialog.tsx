import { useEffect, useState } from 'react'
import { askClipboardImage, draggingImage, droppedImage, pastedImage } from './clipboard'
import { useCampaign } from './store'
import { live } from './types'

type Props = {
  dimensionId: string
  dimensionName: string
  /** Pre-filled when made from selected canvas items; those already carry their own picture. */
  initialName?: string
  fromSelection: boolean
  onSubmit: (name: string, sameAs: string, portrait?: File) => void
  onClose: () => void
}

export function CharacterDialog({ dimensionId, dimensionName, initialName = '', fromSelection, onSubmit, onClose }: Props) {
  const c = useCampaign()
  const [name, setName] = useState(initialName)
  // the general character this one is a version of: picked from the chips, or found by the typed name
  const [chosen, setChosen] = useState<string>()
  const [portrait, setPortrait] = useState<File>()
  const [preview, setPreview] = useState<string>()
  useEffect(() => {
    if (!portrait) return setPreview(undefined)
    const url = URL.createObjectURL(portrait)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [portrait])

  const characters = live(c.characters)
  const typed = name.trim().toLowerCase()
  const match = characters.find((x) => x.id === chosen) ?? characters.find((x) => x.name.trim().toLowerCase() === typed)
  const sameAs = match?.name ?? ''
  const dimsOf = (id: string) => live(c.variants).filter((v) => v.characterId === id && !c.dimensions[v.dimensionId]?.deleted)
  // names sharing a word with what is typed come first («Темна Гуля» brings up «Гуля»)
  const words = typed.split(/\s+/).filter((w) => w.length > 1)
  const near = (n: string) => words.filter((w) => n.toLowerCase().includes(w)).length
  const chips = [...characters].sort((a, b) => near(b.name) - near(a.name) || a.name.localeCompare(b.name))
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
        }}
        onDragOver={(e) => { if (!fromSelection && draggingImage(e.dataTransfer)) e.preventDefault() }}
        onDrop={async (e) => {
          if (fromSelection || !draggingImage(e.dataTransfer)) return
          e.preventDefault()
          const file = await droppedImage(e.dataTransfer)
          if (file) setPortrait(file)
        }}>
        <h2>{fromSelection ? 'Персонаж_ка із вибраного' : 'Нов_ий_а персонаж_ка'} у вимірі «{dimensionName}»</h2>
        <label>
          Ім'я в цьому вимірі
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} list="known-characters" placeholder="напр. Елара" />
        </label>
        {chips.length > 0 && (
          <div>
            <label id="pick-general">Це версія вже відомого_ї персонажа_ки?</label>
            <small>Виберіть, якщо він_вона вже є в іншому вимірі, навіть під іншим ім'ям.</small>
            <div className="chips pick" role="listbox" aria-labelledby="pick-general">
              <button type="button" role="option" aria-selected={!match} className={`chip ${match ? '' : 'on'}`}
                onClick={() => setChosen(undefined)}>＋ Нов_ий_а персонаж_ка</button>
              {chips.map((x) => {
                const dims = dimsOf(x.id)
                return (
                  <button type="button" role="option" key={x.id} aria-selected={match?.id === x.id} className={`chip ${match?.id === x.id ? 'on' : ''}`}
                    title={dims.length ? `Є у вимірах: ${dims.map((v) => c.dimensions[v.dimensionId]?.name).join(', ')}` : 'Ще в жодному вимірі'}
                    onClick={() => { setChosen(x.id); if (!name.trim()) setName(x.name) }}>
                    {x.name}{dims.some((v) => v.dimensionId === dimensionId) && <small> · тут</small>}
                  </button>
                )
              })}
            </div>
          </div>
        )}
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
            <small>Або скопіюйте зображення й натисніть тут Ctrl+V (на Mac Cmd+V), чи перетягніть його у це вікно.</small>
          </label>
        )}
        {name.trim() && (
          <p className="hint">
            {match
              ? `Додає версію персонажа_ки «${match.name}» у вимірі «${dimensionName}»${match.name.toLowerCase() !== typed ? ` (тут — «${name.trim()}»)` : ''}${elsewhere.length ? `. Уже є у вимірах: ${elsewhere.join(', ')}` : ''}.`
              : `Створює нов_ого_у персонажа_ку «${name.trim()}».`}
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
