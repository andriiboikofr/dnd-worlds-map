import { CaptureUpdateAction, convertToExcalidrawElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawTextElement } from '@excalidraw/excalidraw/element/types'
import type { AppState } from '@excalidraw/excalidraw/types'
import { useState } from 'react'
import type { API } from './characters'
import { STICKY, stickyFont } from './miro'

// Miro-style sticky notes: a square note in one of Miro's colours; its text shrinks to fit.

const NAMES: Record<string, string> = {
  gray: 'сірий', light_yellow: 'світло-жовтий', yellow: 'жовтий', orange: 'помаранчевий', light_green: 'світло-зелений',
  green: 'зелений', dark_green: 'темно-зелений', cyan: 'бірюзовий', light_pink: 'світло-рожевий', pink: 'рожевий',
  violet: 'фіолетовий', red: 'червоний', light_blue: 'блакитний', blue: 'синій', dark_blue: 'темно-синій', black: 'чорний',
}
const SIZE = 200
const ink = (bg: string) => (bg === STICKY.black ? '#ffffff' : '#1e1e1e')
const isSticky = (e: ExcalidrawElement) => !!e.customData?.sticky && !e.isDeleted
const PAD = 5 // Excalidraw's own padding inside a box

let ruler: CanvasRenderingContext2D | null = null
/** Break text into lines no wider than `width` (Excalidraw does not export its own wrapper). */
function wrap(text: string, font: string, width: number) {
  ruler ??= document.createElement('canvas').getContext('2d')
  ruler!.font = font
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (line && ruler!.measureText(next).width > width) { lines.push(line); line = word } else line = next
    }
    lines.push(line)
  }
  return { text: lines.join('\n'), width: Math.max(...lines.map((l) => ruler!.measureText(l).width)), lines: lines.length }
}

/** A new note in the middle of the view, ready to type into. */
function addSticky(api: API, colour: string) {
  const s = api.getAppState()
  const { x, y } = viewportCoordsToSceneCoords({ clientX: s.offsetLeft + s.width / 2, clientY: s.offsetTop + s.height / 2 }, s)
  const [note] = convertToExcalidrawElements([{
    type: 'rectangle', x: x - SIZE / 2, y: y - SIZE / 2, width: SIZE, height: SIZE, backgroundColor: colour,
    fillStyle: 'solid', strokeColor: 'transparent', roughness: 0, roundness: null, customData: { sticky: true },
  }])
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), note],
    appState: { selectedElementIds: { [note.id]: true }, currentItemStrokeColor: ink(colour) },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
  // Enter on a selected box starts typing in it, as a double click would. Excalidraw listens on its own container.
  setTimeout(() => document.querySelector('.board .excalidraw')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })), 60)
}

/** Repaint the selected stickies (and any other selected boxes) in a Miro colour. */
function recolour(api: API, colour: string) {
  const sel = api.getAppState().selectedElementIds
  const els = api.getSceneElementsIncludingDeleted()
  if (!els.some((e) => sel[e.id])) return
  api.updateScene({
    elements: els.map((e) => (sel[e.id] && ['rectangle', 'ellipse', 'diamond'].includes(e.type) ? { ...e, backgroundColor: colour, version: e.version + 1 } : e)),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
}

/**
 * Like Miro: a sticky stays square and its text grows or shrinks to fill it. Done once typing has
 * finished (while typing Excalidraw stretches the note instead). Returns the items to replace, if any.
 */
export function fitStickies(els: readonly ExcalidrawElement[], appState: Pick<AppState, 'editingTextElement'>) {
  if (appState.editingTextElement) return null
  const byId = new Map(els.map((e) => [e.id, e]))
  const out = new Map<string, ExcalidrawElement>()
  for (const note of els.filter(isSticky)) {
    const side = note.width
    const textId = note.boundElements?.find((b) => b.type === 'text')?.id
    const text = textId ? (byId.get(textId) as ExcalidrawTextElement | undefined) : undefined
    const size = text ? stickyFont(text.originalText, { w: side, h: side }) : 0
    const colour = ink(note.backgroundColor)
    if (note.height === side && (!text || text.isDeleted || (text.fontSize === size && text.strokeColor === colour))) continue
    const box = { ...note, height: side, version: note.version + 1 }
    out.set(note.id, box)
    if (!text || text.isDeleted) continue
    // re-wrap from the text as typed, at the new size, inside the square
    const w = wrap(text.originalText, `${size}px Nunito, sans-serif`, side - 2 * PAD)
    const height = w.lines * size * text.lineHeight
    out.set(text.id, {
      ...text, fontSize: size, strokeColor: colour, text: w.text, width: w.width, height,
      x: box.x + (side - w.width) / 2, y: box.y + (side - height) / 2, version: text.version + 1,
    } as ExcalidrawTextElement)
  }
  return out.size ? out : null
}

/** The «Стікер» button with Miro's colours. */
export function StickyTool({ api }: { api: API | null }) {
  const [colour, setColour] = useState(() => localStorage.getItem('sticky') ?? STICKY.light_yellow)
  return (
    <div className="sticky-tool">
      <button disabled={!api} onClick={() => api && addSticky(api, colour)} title="Додати стікер (колір — у стрілці поруч)">
        <span className="swatch" style={{ background: colour }} /> Стікер
      </button>
      <details>
        <summary title="Колір стікера" aria-label="Колір стікера">▾</summary>
        <div className="palette" onClick={(e) => ((e.currentTarget.parentElement as HTMLDetailsElement).open = false)}>
          {Object.entries(STICKY).map(([key, c]) => (
            <button key={key} className="swatch" style={{ background: c }} aria-pressed={c === colour} title={NAMES[key]} aria-label={NAMES[key]}
              onClick={() => { setColour(c); localStorage.setItem('sticky', c); if (api) recolour(api, c) }} />
          ))}
        </div>
      </details>
    </div>
  )
}
