import { useState } from 'react'
import { remove, useCampaign } from './store'
import { live, searchForm } from './types'

type Props = { activeDimension: string; onJump: (variantId: string) => void }

/** Every general character, with a chip per dimension it appears in. */
export function CharacterList({ activeDimension, onJump }: Props) {
  const c = useCampaign()
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')

  const variants = live(c.variants).filter((v) => !c.dimensions[v.dimensionId]?.deleted)
  const rows = live(c.characters)
    .map((ch) => ({ ch, vs: variants.filter((v) => v.characterId === ch.id) }))
    .sort((a, b) => a.ch.name.localeCompare(b.ch.name))
  const tagsOf = (r: (typeof rows)[number]) => [...r.ch.tags, ...r.vs.flatMap((v) => v.tags)]
  const allTags = [...new Set(rows.flatMap(tagsOf))].sort()
  // any of a character's names counts: the general one and each dimension's own
  const q = searchForm(query)
  const hit = (n?: string) => !!n && searchForm(n).includes(q)
  const shown = rows.filter((r) => (!tag || tagsOf(r).includes(tag)) && (!q || hit(r.ch.name) || r.vs.some((v) => hit(v.name))))

  return (
    <aside className="side left">
      <input type="search" placeholder="Пошук персонажів_ок…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {allTags.length > 0 && (
        <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Фільтр за тегом">
          <option value="">Усі теги</option>
          {allTags.map((t) => <option key={t}>{t}</option>)}
        </select>
      )}
      <ul className="characters">
        {shown.map(({ ch, vs }) => {
          const here = vs.find((v) => v.dimensionId === activeDimension) ?? vs[0]
          return (
            <li key={ch.id}>
              <button className="link name" disabled={!here} onClick={() => here && onJump(here.id)}>{ch.name}</button>
              {!vs.length && (
                <button className="link" title="Видалити цього_цю персонажа_ку всюди"
                  onClick={() => confirm(`Видалити «${ch.name}» повністю?`) && remove('characters', ch.id)}>✕</button>
              )}
              {q && !hit(ch.name) && vs.filter((v) => hit(v.name)).map((v) => (
                <small key={v.id} className="alias">знайдено як «{v.name}» ({c.dimensions[v.dimensionId]?.name})</small>
              ))}
              <div className="chips">
                {vs.map((v) => (
                  <button key={v.id} className={`chip ${v.dimensionId === activeDimension ? 'on' : ''}`} onClick={() => onJump(v.id)}
                    title={v.name ? `Тут відомий як ${v.name}` : undefined}>
                    {c.dimensions[v.dimensionId]?.name}
                  </button>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
      {!rows.length && <p className="hint">Персонажів_ок ще немає. Натисніть «＋ Персонаж_ка» на дошці або виберіть зображення з іменем і натисніть «Зробити персонажем_кою».</p>}
    </aside>
  )
}
