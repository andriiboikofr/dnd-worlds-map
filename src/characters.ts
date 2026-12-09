import {
  CaptureUpdateAction, FONT_FAMILY, convertToExcalidrawElements, newElementWith, restoreElements,
  viewportCoordsToSceneCoords,
} from '@excalidraw/excalidraw'
import type { ExcalidrawElement, FileId } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { fileIdFor, getCampaign, loadAsset, newId, put, remove, saveAsset, toDataURL } from './store'
import { readableView } from './view'
import { type Campaign, displayName, live } from './types'

// A canvas item belongs to a character through `customData.variantId`.
// The text item that shows the character's name additionally has `customData.role = 'name'`.

export type API = ExcalidrawImperativeAPI
export const variantOf = (el: ExcalidrawElement): string | undefined => el.customData?.variantId
/** Part of the board's character spot (roster.ts). Its first version came from the Miro import as `roster-…` items. */
export const isRoster = (el: ExcalidrawElement) => !!el.customData?.roster || String(el.customData?.miroId ?? '').startsWith('roster-')

export async function assetFile(id: string, blob?: Blob): Promise<BinaryFileData | undefined> {
  blob ??= await loadAsset(id)
  if (!blob) return
  return { id: id as FileId, dataURL: (await toDataURL(blob)) as DataURL, mimeType: blob.type as BinaryFileData['mimeType'], created: Date.now() }
}

/** Profile -> canvas: make every name label show the character's current name. */
export function applyNames<T extends ExcalidrawElement>(els: readonly T[], c: Campaign): readonly T[] {
  const changed = new Set<string>()
  const out = els.map((el) => {
    if (el.isDeleted || el.type !== 'text' || el.customData?.role !== 'name') return el
    const v = c.variants[el.customData.variantId]
    if (!v || v.deleted) return el
    const name = displayName(c, v)
    if (el.originalText === name) return el
    changed.add(el.id)
    return newElementWith(el, { text: name, originalText: name } as never)
  })
  if (!changed.size) return els
  // Re-measure the changed labels so their box fits the new text.
  const measured = new Map(restoreElements(out, null, { refreshDimensions: true }).map((e) => [e.id, e]))
  return out.map((el) => (changed.has(el.id) ? ((measured.get(el.id) as unknown as T) ?? el) : el))
}

let pulling = false
/** True while a rename is flowing canvas -> profile, so it isn't pushed straight back over what is being typed. */
export const isPulling = () => pulling

/** Canvas -> profile: a name label edited on the board renames the character in this dimension. */
export function pullNames(els: readonly ExcalidrawElement[]) {
  pulling = true
  try {
    pullNamesNow(els)
  } finally {
    pulling = false
  }
}

function pullNamesNow(els: readonly ExcalidrawElement[]) {
  for (const el of els) {
    if (el.isDeleted || el.type !== 'text' || el.customData?.role !== 'name') continue
    const c = getCampaign()
    const v = c.variants[el.customData.variantId]
    const text = el.originalText.trim()
    if (!v || v.deleted || !text || text === displayName(c, v)) continue
    put('variants', { ...v, name: text === c.characters[v.characterId]?.name ? undefined : text })
  }
}

/** Selected items plus the labels inside selected boxes; which of them is the name / portrait. */
function pick(api: API, elementIds: readonly string[]) {
  const all = api.getSceneElementsIncludingDeleted()
  const ids = new Set(elementIds)
  for (const el of all) if (ids.has(el.id)) for (const b of el.boundElements ?? []) if (b.type === 'text') ids.add(b.id)
  const picked = all.filter((e) => ids.has(e.id) && !e.isDeleted)
  const texts = picked.filter((e) => e.type === 'text')
  return {
    all, ids, picked,
    nameEl: texts.find((e) => !e.containerId) ?? texts[0],
    image: picked.find((e) => e.type === 'image'),
  }
}

export const suggestName = (api: API, elementIds: readonly string[]) =>
  pick(api, elementIds).nameEl?.originalText.trim().split('\n')[0] ?? ''

/**
 * Find or create the general character and its variant in this dimension.
 * `sameAs` names the general character when it is called differently here.
 */
export function resolveVariant(dimensionId: string, name: string, sameAs = ''): string {
  name = name.trim()
  const general = sameAs.trim() || name
  let ch = live(getCampaign().characters).find((x) => x.name.trim().toLowerCase() === general.toLowerCase())
  if (!ch) {
    ch = { id: newId(), name: general, description: '', tags: [], fields: [], updated: 0 }
    put('characters', ch)
  }
  const existing = live(getCampaign().variants).find((x) => x.characterId === ch.id && x.dimensionId === dimensionId)
  if (existing) return existing.id
  const id = newId()
  put('variants', {
    id, characterId: ch.id, dimensionId, description: '', tags: [], fields: [],
    name: name.toLowerCase() === ch.name.toLowerCase() ? undefined : name,
  })
  return id
}

/** Turn canvas items into a character: tag them, group them, use the image as portrait. */
export function linkElements(api: API, variantId: string, elementIds: readonly string[]) {
  const { all, ids, picked, nameEl, image } = pick(api, elementIds)
  const outer = picked[0]?.groupIds.at(-1)
  const alreadyGrouped = picked.length < 2 || (!!outer && picked.every((e) => e.groupIds.at(-1) === outer))
  const gid = newId()
  const next = all.map((el) =>
    ids.has(el.id)
      ? newElementWith(el, {
          customData: { ...el.customData, variantId, role: el.id === nameEl?.id ? 'name' : undefined },
          groupIds: alreadyGrouped ? el.groupIds : [...el.groupIds, gid],
        })
      : el,
  )
  api.updateScene({ elements: applyNames(next, getCampaign()), captureUpdate: CaptureUpdateAction.IMMEDIATELY })

  if (image?.type === 'image' && image.fileId) {
    const c = getCampaign()
    const v = c.variants[variantId]
    const ch = c.characters[v.characterId]
    if (!v.portrait) put('variants', { ...v, portrait: image.fileId })
    if (!ch.portrait) put('characters', { ...ch, portrait: image.fileId })
  }
}

/** Remove the character from this dimension; its canvas items stay as plain graphics. */
export function unlinkVariant(api: API, variantId: string) {
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map((el) =>
      variantOf(el) === variantId ? newElementWith(el, { customData: { ...el.customData, variantId: undefined, role: undefined } }) : el,
    ),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
  remove('variants', variantId)
}

/** Put a picture in the middle of the view and select it (for a paste Excalidraw did not take itself). */
export async function addPicture(api: API, file: Blob) {
  const s = api.getAppState()
  const { x, y } = viewportCoordsToSceneCoords({ clientX: s.offsetLeft + s.width / 2, clientY: s.offsetTop + s.height / 2 }, s)
  const id = await fileIdFor(file)
  await saveAsset(id, file)
  api.addFiles([(await assetFile(id, file))!])
  const bmp = await createImageBitmap(file).catch(() => ({ width: 300, height: 300 }))
  // its own size, but never more than half the visible height
  const k = Math.min(1, (s.height / 2 / s.zoom.value) / Math.max(bmp.width, bmp.height))
  const w = bmp.width * k, h = bmp.height * k
  const [image] = convertToExcalidrawElements([{ type: 'image', fileId: id as FileId, status: 'saved', x: x - w / 2, y: y - h / 2, width: w, height: h }])
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), image],
    appState: { selectedElementIds: { [image.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
}

/** Drop a new portrait + name label in the middle of the view; returns the new item ids. */
export async function createOnCanvas(api: API, name: string, portrait?: File): Promise<string[]> {
  const s = api.getAppState()
  const { x, y } = viewportCoordsToSceneCoords({ clientX: s.offsetLeft + s.width / 2, clientY: s.offsetTop + s.height / 2 }, s)
  type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number]
  let top: Skeleton = {
    type: 'ellipse', x: x - 60, y: y - 60, width: 120, height: 120,
    backgroundColor: '#e9ecef', strokeColor: '#868e96', fillStyle: 'solid', roughness: 0,
  }
  if (portrait) {
    const id = await fileIdFor(portrait)
    await saveAsset(id, portrait)
    api.addFiles([(await assetFile(id, portrait))!])
    const h = 160
    // shortcut: some browsers can't measure SVGs here; those get a square box the user can resize.
    const w = await createImageBitmap(portrait).then((b) => (h * b.width) / b.height, () => h)
    top = { type: 'image', fileId: id as FileId, status: 'saved', x: x - w / 2, y: y - h / 2, width: w, height: h }
  }
  const [shape, label] = convertToExcalidrawElements([
    top,
    { type: 'text', text: name, x, y: y + 92, fontSize: 20, fontFamily: FONT_FAMILY.Nunito },
  ])
  const centred = newElementWith(label, { x: x - label.width / 2 })
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), shape, centred],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  })
  return [shape.id, centred.id]
}

/**
 * The separate places a character has on the board (a picture with its name label is one place),
 * top to bottom. The card in the character spot is not counted.
 */
export function placeGroups(api: API, variantId: string): ExcalidrawElement[][] {
  const groups = new Map<string, ExcalidrawElement[]>()
  for (const e of api.getSceneElements()) {
    if (variantOf(e) !== variantId || isRoster(e)) continue
    const key = e.groupIds.at(-1) ?? e.id
    ;(groups.get(key) ?? groups.set(key, []).get(key)!).push(e)
  }
  const top = (els: ExcalidrawElement[]) => Math.min(...els.map((e) => e.y))
  return [...groups.values()].sort((a, b) => top(a) - top(b))
}

/**
 * Scroll to a character on the open board and select it (which opens its profile). Only one of its
 * places: fitting several far-apart ones at once would zoom out until nothing can be read.
 */
export function jumpTo(api: API, variantId: string) {
  const [first] = placeGroups(api, variantId)
  showElements(api, first ?? api.getSceneElements().filter((e) => variantOf(e) === variantId))
}

/** Scroll the view to these items; select them unless `select` is false. */
export function showElements(api: API, els: readonly ExcalidrawElement[], select = true) {
  if (!els.length) return
  api.updateScene({ appState: readableView(api.getAppState(), els) })
  if (!select) return
  const group = els[0].groupIds.at(-1)
  api.updateScene({
    appState: {
      selectedElementIds: Object.fromEntries(els.map((e) => [e.id, true as const])),
      selectedGroupIds: group ? { [group]: true } : {},
    },
  })
}
