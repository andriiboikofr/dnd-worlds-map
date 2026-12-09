import { useEffect, useState } from 'react'
import { getConfig } from './github'
import { fileIdFor, loadAsset, newId, put, remove, saveAsset, useCampaign } from './store'
import { type Character, type Profile, type Variant, displayName, live } from './types'

type Props = { variantId: string; onJump: (variantId: string) => void; onUnlink: () => void }

/** Profile of the selected character: this dimension's version on top, the general character below. */
export function ProfilePanel({ variantId, onJump, onUnlink }: Props) {
  const c = useCampaign()
  const v = c.variants[variantId]
  const ch = v && c.characters[v.characterId]
  const [comment, setComment] = useState('')
  const [onlyHere, setOnlyHere] = useState(false)
  const [rel, setRel] = useState({ label: '', toId: '' })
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
  const dims = live(c.dimensions).sort((a, b) => +(b.id === v.dimensionId) - +(a.id === v.dimensionId) || a.created - b.created)

  return (
    <aside className="side right">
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
          <span className="grow">{mine(r.fromId) ? `${r.label} → ${who(r.toId)}` : `${who(r.fromId)} → ${r.label}`}</span>
          <button className="link" title="Прибрати" onClick={() => remove('relationships', r.id)}>✕</button>
        </div>
      ))}
      <form className="row" onSubmit={(e) => {
        e.preventDefault()
        if (!rel.label.trim() || !rel.toId) return
        put('relationships', { id: newId(), fromId: v.id, toId: rel.toId, label: rel.label.trim() })
        setRel({ label: '', toId: '' })
      }}>
        <input className="grow" placeholder="напр. брат" value={rel.label} onChange={(e) => setRel({ ...rel, label: e.target.value })} />
        <select value={rel.toId} onChange={(e) => setRel({ ...rel, toId: e.target.value })} aria-label="Інший персонаж">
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
        <button>Додати</button>
      </form>

      <h3>У всіх вимірах</h3>
      <label>
        Загальне ім'я
        <input value={ch.name} onChange={(e) => put('characters', { ...ch, name: e.target.value })} />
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
        put('comments', { id: newId(), targetId: onlyHere ? v.id : ch.id, author: getConfig().user || 'Анонім', text: comment.trim(), created: Date.now() })
        setComment('')
      }}>
        <textarea rows={2} placeholder="Додати коментар…" value={comment} onChange={(e) => setComment(e.target.value)} />
        <div className="row">
          <label className="check grow"><input type="checkbox" checked={onlyHere} onChange={(e) => setOnlyHere(e.target.checked)} /> лише про вимір «{dim}»</label>
          <button>Коментувати</button>
        </div>
      </form>

      <button className="danger" onClick={() => confirm(`Прибрати персонажа «${displayName(c, v)}» з виміру «${dim}»? Зображення залишиться на дошці.`) && onUnlink()}>
        Прибрати з виміру «{dim}»
      </button>
    </aside>
  )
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
    <input placeholder="Теги через кому (напр. NPC, мертвий)" value={text} onChange={(e) => setText(e.target.value)}
      onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
  )
}

function Portrait({ id, onPick }: { id?: string; onPick: (id: string) => void }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let made: string | undefined
    setUrl(undefined)
    if (id) void loadAsset(id).then((blob) => blob && setUrl((made = URL.createObjectURL(blob))))
    return () => { if (made) URL.revokeObjectURL(made) }
  }, [id])
  return (
    <label className="portrait" title="Змінити портрет">
      {url ? <img src={url} alt="Портрет" /> : <span>＋</span>}
      <input type="file" accept="image/*" hidden onChange={async (e) => {
        const file = e.target.files?.[0]
        if (!file) return
        const fileId = await fileIdFor(file)
        await saveAsset(fileId, file)
        onPick(fileId)
      }} />
    </label>
  )
}
