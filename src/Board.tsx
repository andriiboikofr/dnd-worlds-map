import { CaptureUpdateAction, Excalidraw, FONT_FAMILY, getSceneVersion, newElementWith, restoreElements, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { type API, applyNames, assetFile, isPulling, isRoster, pullNames, showElements, variantOf } from './characters'
import { parseBoard, serializeBoard } from './merge'
import { CommentPins } from './ObjectComments'
import { syncRoster } from './roster'
import { fitStickies } from './stickies'
import { assetKnown, fileIdFor, getCampaign, onCampaignChange, readFile, saveAsset, writeFile } from './store'
import { displayName, live } from './types'

let flush = async () => {}
/** Write the open board to storage now (before Sync, export, or closing the tab). */
export const flushBoard = () => flush()

type Props = {
  dimensionId: string
  /** Character to scroll to once the board has loaded. */
  focus?: string
  onApi: (api: API | null) => void
  onSelect: (elementIds: string[]) => void
  /** Go to a character: a card in the board's character spot was clicked, or the board opened for one (`focus`). */
  onRoster: (variantId: string) => void
  /** The 💬 badge of a commented object was clicked. */
  onPin: (elementId: string) => void
  topRight: ReactNode
}

/** One dimension's canvas. Mounted fresh (via `key`) for every dimension and after every Sync. */
export function Board({ dimensionId, focus, onApi, onSelect, onRoster, onPin, topRight }: Props) {
  const api = useRef<API | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const s = useRef({
    loaded: false, announced: false, count: 0, saved: -1, sel: '', view: '', timer: 0, roster: '', known: new Set<string>(),
    latest: null as null | { elements: readonly OrderedExcalidrawElement[]; appState: AppState; files: BinaryFiles },
  }).current
  const path = `boards/${dimensionId}.json`
  // tells the comment badges to follow the view; only they redraw, not the whole board
  const moved = useRef(new EventTarget()).current
  const onRosterRef = useRef(onRoster)
  onRosterRef.current = onRoster
  // The properties panel (colours, fonts…) can be tucked away to leave the whole canvas for writing or drawing.
  const [noProps, setNoProps] = useState(() => localStorage.getItem('no-props') === '1')
  useEffect(() => localStorage.setItem('no-props', noProps ? '1' : ''), [noProps])

  const load = useCallback(async () => {
    const raw = restoreElements(parseBoard<OrderedExcalidrawElement>((await readFile(path)) as string | undefined), null)
    s.saved = getSceneVersion(raw)
    const elements = applyNames(raw, getCampaign())
    const files: BinaryFiles = {}
    for (const el of elements) {
      if (el.type !== 'image' || !el.fileId || el.isDeleted || files[el.fileId]) continue
      const f = await assetFile(el.fileId)
      if (f) files[f.id] = f
    }
    const view = JSON.parse(localStorage.getItem(`view:${dimensionId}`) ?? 'null')
    s.count = elements.length
    s.known = new Set(elements.map((e) => e.id))
    s.loaded = true
    return {
      elements, files, scrollToContent: false,
      // Transparent, so the dotted background drawn behind the canvas (styles.css) shows through.
      appState: { currentItemRoughness: 0, currentItemFontFamily: FONT_FAMILY.Nunito, viewBackgroundColor: 'transparent', ...view },
    }
  }, [])

  const save = useCallback(async () => {
    clearTimeout(s.timer)
    s.timer = 0
    const cur = s.latest
    if (!cur || !s.loaded) return
    // Read the scene directly: it is newer than the last onChange when a rename was just applied.
    // (Once the canvas is torn down it reports nothing; then the last onChange is the truth.)
    const fresh = api.current?.getSceneElementsIncludingDeleted() ?? []
    const elements = fresh.length >= cur.elements.length ? fresh : cur.elements
    // The scene only ever grows (deleted items stay as tombstones), so fewer items than
    // were loaded means the canvas isn't ready: never overwrite a saved board with that.
    if (elements.length < s.count) return
    const { scrollX, scrollY, zoom } = cur.appState
    localStorage.setItem(`view:${dimensionId}`, JSON.stringify({ scrollX, scrollY, zoom }))
    const version = getSceneVersion(elements)
    if (version === s.saved) return
    s.saved = version
    pullNames(elements)
    for (const el of elements) {
      if (el.type !== 'image' || !el.fileId || assetKnown(el.fileId)) continue
      const file = cur.files[el.fileId]
      if (file) await saveAsset(el.fileId, await (await fetch(file.dataURL)).blob())
    }
    await writeFile(path, serializeBoard(elements))
  }, [])

  /** Characters of this dimension as the character spot shows them; it is redone when this changes. */
  const rosterKey = () => {
    const c = getCampaign()
    return live(c.variants).filter((v) => v.dimensionId === dimensionId && c.characters[v.characterId] && !c.characters[v.characterId].deleted)
      .map((v) => `${v.id}:${displayName(c, v)}:${v.portrait ?? c.characters[v.characterId].portrait ?? ''}`).sort().join()
  }
  const refreshRoster = () => {
    const key = rosterKey()
    if (!api.current || key === s.roster) return
    s.roster = key
    void syncRoster(api.current, dimensionId)
  }

  useEffect(() => {
    flush = save
    const stopListening = onCampaignChange(() => {
      const a = api.current
      if (!a || !s.loaded || isPulling()) return
      const els = a.getSceneElementsIncludingDeleted()
      const next = applyNames(els, getCampaign())
      if (next !== els) a.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.NEVER })
      if (s.announced) refreshRoster()
    })
    // A click (not a drag) on a card in the character spot. The cards are locked, so Excalidraw itself ignores it.
    let down: { x: number; y: number; variantId: string } | undefined
    const onDown = (e: PointerEvent) => {
      const a = api.current
      down = undefined
      if (!a || (e.target as Element).tagName !== 'CANVAS' || a.getAppState().activeTool.type !== 'selection') return
      const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, a.getAppState())
      const hit = a.getSceneElements().find((el) => isRoster(el) && variantOf(el) && p.x >= el.x && p.x <= el.x + el.width && p.y >= el.y && p.y <= el.y + el.height)
      if (hit) down = { x: e.clientX, y: e.clientY, variantId: variantOf(hit)! }
    }
    const onUp = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) onRosterRef.current(down.variantId)
      down = undefined
    }
    const el = wrap.current!
    el.addEventListener('pointerdown', onDown, true)
    addEventListener('pointerup', onUp, true)
    return () => {
      el.removeEventListener('pointerdown', onDown, true)
      removeEventListener('pointerup', onUp, true)
      stopListening()
      void save()
      flush = async () => {}
      onApi(null)
    }
  }, [])

  return (
    <div className={noProps ? 'board no-props' : 'board'} ref={wrap}>
    <Excalidraw
      initialData={load}
      excalidrawAPI={(a) => { api.current = a; onApi(a) }}
      generateIdForFile={fileIdFor}
      langCode="uk-UA"
      renderTopRightUI={() => (
        <>
          <button className="props-toggle" aria-pressed={noProps} onClick={() => setNoProps(!noProps)}
            title={noProps ? 'Показати панель властивостей' : 'Сховати панель властивостей'}
            aria-label={noProps ? 'Показати панель властивостей' : 'Сховати панель властивостей'}>🎨</button>
          {topRight}
        </>
      )}
      UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false } }}
      onChange={(elements, appState, files) => {
        if (!s.loaded) return
        s.latest = { elements, appState, files }
        moved.dispatchEvent(new Event('change'))
        // Keep the background grid glued to the scene: same offset and scale as the canvas.
        const zoom = appState.zoom.value
        const view = `${appState.scrollX},${appState.scrollY},${zoom}`
        if (view !== s.view && wrap.current) {
          s.view = view
          let step = 24
          while (step * zoom < 16) step *= 2 // zoomed far out: wider cells instead of a grey blur
          const style = wrap.current.style
          style.setProperty('--dots-size', `${step * zoom}px`)
          style.setProperty('--dots-x', `${appState.scrollX * zoom}px`)
          style.setProperty('--dots-y', `${appState.scrollY * zoom}px`)
        }
        if (!s.announced) {
          s.announced = true
          // first time on this board: not an overview of everything, but its start at a readable size
          const a = api.current
          if (a && !localStorage.getItem(`view:${dimensionId}`)) {
            const els = a.getSceneElements()
            const start = els.filter(isRoster)
            if (els.length) showElements(a, start.length ? start : els, false)
          }
          // arriving from another dimension to see a character: the same as picking it here
          if (focus) setTimeout(() => onRosterRef.current(focus))
          refreshRoster()
        }
        // Excalidraw keeps no creation time: stamp new items once they are finished (not mid-drawing or typing)
        if (!appState.newElement && !appState.editingTextElement && !appState.multiElement && api.current) {
          const fresh = elements.filter((e) => !s.known.has(e.id))
          fresh.forEach((e) => s.known.add(e.id))
          const now = Date.now()
          const stamp = new Map(fresh.filter((e) => !('created' in (e.customData ?? {}))).map((e) => [e.id, newElementWith(e, { customData: { ...e.customData, created: now } })]))
          if (stamp.size) api.current.updateScene({ elements: api.current.getSceneElementsIncludingDeleted().map((e) => stamp.get(e.id) ?? e), captureUpdate: CaptureUpdateAction.NEVER })
        }
        const fitted = fitStickies(elements, appState)
        if (fitted && api.current) {
          api.current.updateScene({ elements: api.current.getSceneElementsIncludingDeleted().map((e) => fitted.get(e.id) ?? e), captureUpdate: CaptureUpdateAction.NEVER })
        }
        const ids = Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id])
        if (ids.join() !== s.sel) {
          s.sel = ids.join()
          onSelect(ids)
        }
        // Throttled, not debounced: keeps saving even while someone draws without pause.
        s.timer ||= window.setTimeout(save, 400)
      }}
    />
    <CommentPins getApi={() => api.current} moved={moved} onPin={onPin} />
    </div>
  )
}
