import { CaptureUpdateAction, Excalidraw, FONT_FAMILY, getSceneVersion, restoreElements } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types'
import { type ReactNode, useCallback, useEffect, useRef } from 'react'
import { type API, applyNames, assetFile, isPulling, jumpTo, pullNames } from './characters'
import { parseBoard, serializeBoard } from './merge'
import { assetKnown, fileIdFor, getCampaign, onCampaignChange, readFile, saveAsset, writeFile } from './store'

let flush = async () => {}
/** Write the open board to storage now (before Sync, export, or closing the tab). */
export const flushBoard = () => flush()

type Props = {
  dimensionId: string
  /** Character to scroll to once the board has loaded. */
  focus?: string
  onApi: (api: API | null) => void
  onSelect: (elementIds: string[]) => void
  topRight: ReactNode
}

/** One dimension's canvas. Mounted fresh (via `key`) for every dimension and after every Sync. */
export function Board({ dimensionId, focus, onApi, onSelect, topRight }: Props) {
  const api = useRef<API | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const s = useRef({
    loaded: false, announced: false, count: 0, saved: -1, sel: '', view: '', timer: 0,
    latest: null as null | { elements: readonly OrderedExcalidrawElement[]; appState: AppState; files: BinaryFiles },
  }).current
  const path = `boards/${dimensionId}.json`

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
    s.loaded = true
    return {
      elements, files, scrollToContent: !view,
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

  useEffect(() => {
    flush = save
    const stopListening = onCampaignChange(() => {
      const a = api.current
      if (!a || !s.loaded || isPulling()) return
      const els = a.getSceneElementsIncludingDeleted()
      const next = applyNames(els, getCampaign())
      if (next !== els) a.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.NEVER })
    })
    return () => {
      stopListening()
      void save()
      flush = async () => {}
      onApi(null)
    }
  }, [])

  return (
    <div className="board" ref={wrap}>
    <Excalidraw
      initialData={load}
      excalidrawAPI={(a) => { api.current = a; onApi(a) }}
      generateIdForFile={fileIdFor}
      langCode="uk-UA"
      renderTopRightUI={() => <>{topRight}</>}
      UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false } }}
      onChange={(elements, appState, files) => {
        if (!s.loaded) return
        s.latest = { elements, appState, files }
        // Keep the background dots glued to the scene: same offset and scale as the canvas.
        const zoom = appState.zoom.value
        const view = `${appState.scrollX},${appState.scrollY},${zoom}`
        if (view !== s.view && wrap.current) {
          s.view = view
          let step = 24
          while (step * zoom < 16) step *= 2 // zoomed far out: thin the dots instead of letting them merge
          const style = wrap.current.style
          style.setProperty('--dots-size', `${step * zoom}px`)
          style.setProperty('--dots-x', `${appState.scrollX * zoom}px`)
          style.setProperty('--dots-y', `${appState.scrollY * zoom}px`)
        }
        if (!s.announced) {
          s.announced = true
          if (focus) setTimeout(() => api.current && jumpTo(api.current, focus))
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
    </div>
  )
}
