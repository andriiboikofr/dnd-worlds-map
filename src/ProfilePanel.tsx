import { useEffect, useRef, useState } from 'react'
import { getConfig } from './github'
import { fileIdFor, getCampaign, mergeDuplicates, newId, put, remove, saveAsset, useAssetUrl, useCampaign } from './store'
import { askClipboardImage, draggingImage, droppedImage, isWritable, pastedImage } from './clipboard'
import { relKind } from './graph'
import { type Character, type Profile, type RelType, type Variant, displayName, live } from './types'

type Props = { variantId: string; onJump: (variantId: string) => void; onUnlink: () => void }

/** Profile of the selected character: this dimension's version on top, the general character below. */
export function ProfilePanel({ variantId, onJump, onUnlink }: Props) {
  const c = useCampaign()
  const v = c.variants[variantId]
  const ch = v && c.characters[v.characterId]
  const [comment, setComment] = useState('')
  const [onlyHere, setOnlyHere] = useState(false)
  const [rel, setRel] = useState({ role: '', label: '', toId: '' })
  const panel = useRef<HTMLElement>(null)
  const [dropping, setDropping] = useState(false)

  /** A pasted or dropped picture becomes this version's portrait. */
  const setPicture = async (file?: Blob) => {
    const cur = getCampaign().variants[variantId]
    if (!file || !cur) return
    const fileId = await fileIdFor(file)
    await saveAsset(fileId, file)
    put('variants', { ...cur, portrait: fileId })
  }
  // Ctrl+V / Cmd+V after a click on this panel (outside a text field) sets the portrait. Caught before
  // the board's own paste handlers see it, or the picture would also land on the board.
  useEffect(() => {
    let here = false
    const down = (e: PointerEvent) => (here = !!panel.current?.contains(e.target as Node))
    const paste = (e: ClipboardEvent) => {
      const file = here && !isWritable(document.activeElement) ? pastedImage(e) : undefined
      if (!file) return
      e.preventDefault()
      e.stopImmediatePropagation()
      void setPicture(file)
    }
    addEventListener('pointerdown', down, true)
    addEventListener('paste', paste, true)
    return () => {
      removeEventListener('pointerdown', down, true)
      removeEventListener('paste', paste, true)
    }
  }, [variantId])
  if (!v || v.deleted || !ch) return null

  const dim = c.dimensions[v.dimensionId]?.name ?? '?'
  const others = live(c.variants).filter((o) => o.characterId === ch.id && o.id !== v.id && !c.dimensions[o.dimensionId]?.deleted)
  const comments = live(c.comments).filter((k) => k.targetId === ch.id || k.targetId === v.id).sort((a, b) => a.created - b.created)
  // Relationships join two versions. Ones made before that joined general characters: still listed, marked, so they can be redone.
  const mine = (id: string) => id === v.id || id === ch.id
  const who = (id: string) => {
    const o = c.variants[id]
    if (o) return o.deleted ? undefined : `${displayName(c, o)} (${c.dimensions[o.dimensionId]?.name ?? '?'})`
    return c.characters[id] && `${c.characters[id].name} (усі виміри)`
  }
  const relations = live(c.relationships).filter((r) => (mine(r.fromId) ? who(r.toId) : mine(r.toId) && who(r.fromId)))
  /** What the other person is to this one, e.g. «дитина: Рук (Двір)». */
  const describe = (r: (typeof relations)[number]) => {
    const k = relKind(r)
    if (!k.type) return mine(r.fromId) ? `${r.label} → ${who(r.toId)}` : `${who(r.fromId)} → ${r.label}`
    const role = k.type === 'parent' ? (mine(k.from) ? 'child' : 'parent') : k.type
    return `${ROLES[role]}: ${who(mine(k.from) ? k.to : k.from)}${r.label ? ` (${r.label})` : ''}`
  }
  // Kinds the players made up themselves, offered again so they stay spelled the same.
  const ownKinds = [...new Set(live(c.relationships).filter((r) => !relKind(r).type).map((r) => r.label))].sort()
  const dims = live(c.dimensions).sort((a, b) => +(b.id === v.dimensionId) - +(a.id === v.dimensionId) || a.created - b.created)

  return (
    <aside ref={panel} className={dropping ? 'side right dropping' : 'side right'}
      onDragOver={(e) => { if (draggingImage(e.dataTransfer)) { e.preventDefault(); setDropping(true) } }}
      onDragLeave={(e) => { if (!panel.current?.contains(e.relatedTarget as Node)) setDropping(false) }}
      onDrop={async (e) => {
        if (!draggingImage(e.dataTransfer)) return
        e.preventDefault()
        setDropping(false)
        const file = await droppedImage(e.dataTransfer)
        if (file) void setPicture(file)
        else alert('Не вдалося взяти це зображення. Збережіть його на комп\'ютер або скопіюйте й вставте (Ctrl+V).')
      }}>
      <div className="row">
        <Portrait id={v.portrait ?? ch.portrait} onPick={(id) => put('variants', { ...v, portrait: id })} />
        <label className="grow">
          Ім'я у вимірі «{dim}»
          <input value={v.name ?? ''} placeholder={ch.name} onChange={(e) => put('variants', { ...v, name: e.target.value || undefined })} />
        </label>
      </div>

      <h3>У вимірі «{dim}»</h3>
      <ProfileFields p={v} onChange={(patch) => put('variants', { ...v, ...patch })} />

      <h3>Зв'язки у вимірі «{dim}»</h3>
      {relations.map((r) => (
        <div className="row" key={r.id}>
          <span className="grow">{describe(r)}</span>
          <button className="link" title="Прибрати" onClick={() => remove('relationships', r.id)}>✕</button>
        </div>
      ))}
      <form className="rel-form" onSubmit={(e) => {
        e.preventDefault()
        const label = rel.label.trim()
        if (!rel.role || !rel.toId || (rel.role === 'other' && !label)) return
        const id = newId()
        if (rel.role === 'other') put('relationships', { id, fromId: v.id, toId: rel.toId, label })
        // stored the way the scheme reads it: parent → child
        else if (rel.role === 'child') put('relationships', { id, fromId: v.id, toId: rel.toId, label, type: 'parent' })
        else if (rel.role === 'parent') put('relationships', { id, fromId: rel.toId, toId: v.id, label, type: 'parent' })
        else put('relationships', { id, fromId: v.id, toId: rel.toId, label, type: rel.role as RelType })
        setRel({ role: '', label: '', toId: '' })
      }}>
        <div className="row">
          <select value={rel.role} onChange={(e) => setRel({ ...rel, role: e.target.value })} aria-label="Ким доводиться">
            <option value="">ким доводиться…</option>
            {Object.entries(ROLES).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
            <option value="other">інше…</option>
          </select>
          <select value={rel.toId} onChange={(e) => setRel({ ...rel, toId: e.target.value })} aria-label="Інш_ий_а персонаж_ка">
            <option value="">хто…</option>
            {dims.map((d) => {
              const opts = live(c.variants).filter((o) => o.dimensionId === d.id && o.id !== v.id).sort((x, y) => displayName(c, x).localeCompare(displayName(c, y)))
              return opts.length > 0 && (
                <optgroup key={d.id} label={d.name}>
                  {opts.map((o) => <option key={o.id} value={o.id}>{displayName(c, o)}</option>)}
                </optgroup>
              )
            })}
          </select>
        </div>
        <div className="row">
          <input className="grow" list="own-kinds" value={rel.label} onChange={(e) => setRel({ ...rel, label: e.target.value })}
            placeholder={rel.role === 'other' ? 'який зв\'язок, напр. заступник' : 'уточнення, необов\'язково'} />
          <datalist id="own-kinds">{ownKinds.map((k) => <option key={k} value={k} />)}</datalist>
          <button disabled={!rel.role || !rel.toId || (rel.role === 'other' && !rel.label.trim())}>Додати</button>
        </div>
      </form>

      <h3>У всіх вимірах</h3>
      <label>
        Загальне ім'я <small>(або виберіть наявного_у персонажа_ку зі списку)</small>
        <input value={ch.name} list="general-names" title="Ім'я, яке вже є в списку, робить цю версію частиною того_тієї персонажа_ки"
          onChange={(e) => {
            put('characters', { ...ch, name: e.target.value })
            // picked from the list (not typed): join that character right away
            if ((e.nativeEvent as InputEvent).inputType !== 'insertText') joinSameName(e.target.value)
          }}
          onBlur={(e) => joinSameName(e.target.value)} />
        <datalist id="general-names">
          {live(c.characters).filter((o) => o.id !== ch.id).sort((a, b) => a.name.localeCompare(b.name)).map((o) => <option key={o.id} value={o.name} />)}
        </datalist>
      </label>
      <ProfileFields p={ch} onChange={(patch) => put('characters', { ...ch, ...patch })} />

      <h3>Також з'являється у</h3>
      <div className="chips">
        {others.map((o) => (
          <button key={o.id} className="chip" onClick={() => onJump(o.id)}>
            {c.dimensions[o.dimensionId]?.name}{o.name ? ` (як ${o.name})` : ''}
          </button>
        ))}
        {!others.length && <span className="hint">Поки що лише в цьому вимірі.</span>}
      </div>

      <h3>Коментарі</h3>
      {comments.map((k) => (
        <div className="comment" key={k.id}>
          <div className="row">
            <b className="grow">{k.author}</b>
            {k.targetId === v.id && <span className="chip on">{dim}</span>}
            <small>{new Date(k.created).toLocaleDateString('uk')}</small>
            <button className="link" title="Видалити коментар" onClick={() => remove('comments', k.id)}>✕</button>
          </div>
          <p>{k.text}</p>
        </div>
      ))}
      <form onSubmit={(e) => {
        e.preventDefault()
        if (!comment.trim()) return
        put('comments', { id: newId(), targetId: onlyHere ? v.id : ch.id, author: getConfig().user || 'Анонім_ка', text: comment.trim(), created: Date.now() })
        setComment('')
      }}>
        <textarea rows={2} placeholder="Додати коментар…" value={comment} onChange={(e) => setComment(e.target.value)} />
        <div className="row">
          <label className="check grow"><input type="checkbox" checked={onlyHere} onChange={(e) => setOnlyHere(e.target.checked)} /> лише про вимір «{dim}»</label>
          <button>Коментувати</button>
        </div>
      </form>

      <button className="danger" onClick={() => confirm(`Прибрати персонажа_ку «${displayName(c, v)}» з виміру «${dim}»? Зображення залишиться на дошці.`) && onUnlink()}>
        Прибрати з виміру «{dim}»
      </button>
    </aside>
  )
}

/** A general name that is already taken means the same person: fold the two (dedupe.ts), or say why not. */
function joinSameName(name: string) {
  const key = name.trim().toLowerCase()
  if (!key) return
  mergeDuplicates()
  const c = getCampaign()
  const same = live(c.characters).filter((x) => x.name.trim().toLowerCase() === key)
  if (same.length > 1) {
    alert(`«${name.trim()}» уже є, і обидва_і персонажі_ки мають версію в одному й тому ж вимірі, тож їх не об'єднано. Приберіть одну з версій із виміру або виберіть інше ім'я.`)
  }
}

/** What the other person is to the one whose profile this is. */
const ROLES: Record<'parent' | 'child' | Exclude<RelType, 'parent'>, string> = {
  parent: 'батько / мати', child: 'дитина', partner: '♥ партнер_ка', sibling: 'брат / сестра',
  friend: '🤝 друг / подруга', enemy: '⚔ ворог_иня',
}

function ProfileFields({ p, onChange }: { p: Character | Variant; onChange: (patch: Partial<Profile>) => void }) {
  const setField = (i: number, patch: Partial<Profile['fields'][number]>) =>
    onChange({ fields: p.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  return (
    <>
      <textarea rows={3} placeholder="Опис…" value={p.description} onChange={(e) => onChange({ description: e.target.value })} />
      <TagsInput tags={p.tags} onChange={(tags) => onChange({ tags })} />
      {p.fields.map((f, i) => (
        <div className="row" key={i}>
          <input className="field-label" placeholder="Назва" value={f.label} onChange={(e) => setField(i, { label: e.target.value })} />
          <input className="grow" placeholder="Значення" value={f.value} onChange={(e) => setField(i, { value: e.target.value })} />
          <button className="link" title="Прибрати поле" onClick={() => onChange({ fields: p.fields.filter((_, j) => j !== i) })}>✕</button>
        </div>
      ))}
      <button className="link" onClick={() => onChange({ fields: [...p.fields, { label: '', value: '' }] })}>＋ Додати поле</button>
    </>
  )
}

function TagsInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const [text, setText] = useState(tags.join(', '))
  useEffect(() => setText(tags.join(', ')), [tags.join()])
  const commit = () => onChange([...new Set(text.split(',').map((t) => t.trim()).filter(Boolean))])
  return (
    <input placeholder="Теги через кому (напр. NPC, мертв_ий_а)" value={text} onChange={(e) => setText(e.target.value)}
      onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
  )
}

function Portrait({ id, onPick }: { id?: string; onPick: (id: string) => void }) {
  const url = useAssetUrl(id)
  const use = async (file?: Blob) => {
    if (!file) return
    const fileId = await fileIdFor(file)
    await saveAsset(fileId, file)
    onPick(fileId)
  }
  return (
    <div className="portrait-pick">
      <label className="portrait" title="Змінити портрет: вибрати файл">
        {url ? <img src={url} alt="Портрет" /> : <span>＋</span>}
        <input type="file" accept="image/*" hidden onChange={(e) => void use(e.target.files?.[0])} />
      </label>
      <button type="button" className="link" onClick={async () => use(await askClipboardImage())}
        title="Вставити скопійоване зображення як портрет. Ще можна клацнути на панелі й натиснути Ctrl+V (Cmd+V) або перетягнути зображення на панель">
        Вставити
      </button>
    </div>
  )
}
