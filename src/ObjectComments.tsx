import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { useEffect, useReducer, useState } from 'react'
import type { API } from './characters'
import { getConfig } from './github'
import { newId, put, remove, useCampaign } from './store'
import { live } from './types'

// Comments on any object of a board, like Miro's: stored with the campaign as Comment records
// whose target is `el:<element id>`, and shown on the board as a 💬 badge on the object.

const target = (elementId: string) => `el:${elementId}`

/** The one object a selection stands for (a group counts as one, by its biggest item); none for a mixed selection. */
export function selectedObject(api: API, ids: string[]): string | undefined {
  const els = api.getSceneElements().filter((e) => ids.includes(e.id))
  if (!els.length) return
  const outer = els[0].groupIds.at(-1)
  if (els.length > 1 && !(outer && els.every((e) => e.groupIds.at(-1) === outer))) return
  return els.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a)).id
}

/** The thread of one object, with a box to add to it. */
export function ObjectComments({ elementId }: { elementId: string }) {
  const c = useCampaign()
  const [text, setText] = useState('')
  const thread = live(c.comments).filter((k) => k.targetId === target(elementId)).sort((a, b) => a.created - b.created)
  return (
    <>
      <h3>Коментарі до об'єкта</h3>
      {thread.map((k) => (
        <div className="comment" key={k.id}>
          <div className="row">
            <b className="grow">{k.author}</b>
            <small>{new Date(k.created).toLocaleDateString('uk')}</small>
            <button className="link" title="Видалити коментар" onClick={() => remove('comments', k.id)}>✕</button>
          </div>
          <p>{k.text}</p>
        </div>
      ))}
      <form onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        put('comments', { id: newId(), targetId: target(elementId), author: getConfig().user || 'Анонім_ка', text: text.trim(), created: Date.now() })
        setText('')
      }}>
        <textarea rows={2} placeholder="Додати коментар…" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row end"><button>Коментувати</button></div>
      </form>
    </>
  )
}

/** 💬 badges on the board's commented objects; `moved` fires whenever the view or the objects change. */
export function CommentPins({ getApi, moved, onPin }: { getApi: () => API | null; moved: EventTarget; onPin: (elementId: string) => void }) {
  const c = useCampaign()
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    moved.addEventListener('change', redraw)
    return () => moved.removeEventListener('change', redraw)
  }, [moved])
  const counts = new Map<string, number>()
  for (const k of live(c.comments)) if (k.targetId.startsWith('el:')) counts.set(k.targetId.slice(3), (counts.get(k.targetId.slice(3)) ?? 0) + 1)
  const api = getApi()
  if (!api || !counts.size) return null
  const s = api.getAppState()
  const z = s.zoom.value
  const at = (e: ExcalidrawElement) => ({ x: (e.x + e.width + s.scrollX) * z, y: (e.y + s.scrollY) * z }) // top-right corner on screen
  return (
    <>
      {api.getSceneElements().filter((e) => counts.has(e.id)).map((e) => {
        const p = at(e)
        if (p.x < -40 || p.y < -40 || p.x > s.width + 40 || p.y > s.height + 40) return null
        const n = counts.get(e.id)!
        return (
          <button key={e.id} className="pin" style={{ left: p.x, top: p.y }} onClick={() => onPin(e.id)}
            title={`Коментарів: ${n}. Клацніть, щоб прочитати`} aria-label={`Коментарі до об'єкта: ${n}`}>💬 {n}</button>
        )
      })}
    </>
  )
}
