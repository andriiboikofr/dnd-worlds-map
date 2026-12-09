import { CaptureUpdateAction, FONT_FAMILY, convertToExcalidrawElements, newElementWith, restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawTextElement, FileId } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData } from '@excalidraw/excalidraw/types'
import { type API, assetFile, isRoster, variantOf } from './characters'
import { fileIdFor, getCampaign, loadAsset, newId, saveAsset } from './store'
import { type Variant, displayName, live } from './types'

// Every dimension's board has one spot listing all its characters: a title and a grid of cards
// (picture + name), kept in step with the characters by syncRoster. The cards are locked so a
// click can't drag them away; a click on a card jumps to the character instead (Board.tsx).
const COLS = 8, PITCH_X = 460, PITCH_Y = 560, SIDE = 380, HEAD = 260
export const ROSTER_TITLE = 'Персонажі цього виміру'
const OLD_TITLE = 'Персонажі без портрета на цій дошці' // the first version of this spot, made by the Miro import

type El = ExcalidrawElement
const byId = (a: El, b: El) => (a.id < b.id ? -1 : 1)

/** Picture for a character without a portrait: initials on a colour picked from the name. */
async function avatar(name: string): Promise<Blob> {
  const cv = Object.assign(document.createElement('canvas'), { width: 256, height: 256 })
  const g = cv.getContext('2d')!
  let hue = 0
  for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)!) % 360
  g.fillStyle = `hsl(${hue} 42% 52%)`
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = '#fff'
  g.font = '600 104px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase(), 128, 136)
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('no picture'))), 'image/png'))
}

/** The variant's portrait, or a made-up one; with the picture's file for the canvas. */
async function picture(v: Variant): Promise<{ fileId: string; file: BinaryFileData; w: number; h: number; avatarOf?: string }> {
  const c = getCampaign()
  const portrait = v.portrait ?? c.characters[v.characterId]?.portrait
  let blob = portrait ? await loadAsset(portrait) : undefined
  let fileId = portrait
  let avatarOf: string | undefined
  if (!blob || !fileId) {
    avatarOf = displayName(c, v)
    blob = await avatar(avatarOf)
    fileId = await fileIdFor(blob)
    await saveAsset(fileId, blob)
  }
  const bmp = await createImageBitmap(blob).catch(() => ({ width: 1, height: 1 }))
  const k = SIDE / Math.max(bmp.width, bmp.height)
  return { fileId, file: (await assetFile(fileId, blob))!, w: bmp.width * k, h: bmp.height * k, avatarOf }
}

let queue: Promise<void> = Promise.resolve()
/** Bring the board's character spot in line with the dimension's characters. Calls run one after another. */
export const syncRoster = (api: API, dimensionId: string) =>
  (queue = queue.then(() => syncNow(api, dimensionId)).catch((e) => console.error('roster', e)))

async function syncNow(api: API, dimensionId: string) {
  const c = getCampaign()
  const all = api.getSceneElementsIncludingDeleted()
  const alive = all.filter((e) => !e.isDeleted)
  const wanted = new Map(
    live(c.variants).filter((v) => v.dimensionId === dimensionId && !c.characters[v.characterId]?.deleted && c.characters[v.characterId]).map((v) => [v.id, v]),
  )
  const changed = new Map<string, El>()
  const edit = (el: El, patch: Partial<El>) => changed.set(el.id, newElementWith(changed.get(el.id) ?? el, patch as never))
  const added: El[] = []
  const files: BinaryFileData[] = []

  // The title marks the spot. Two laptops may each have made one: the same one survives on both.
  const titles = alive.filter((e) => e.type === 'text' && (e.customData?.roster === 'title' || e.customData?.miroId === 'roster-title')).sort(byId)
  titles.slice(1).forEach((t) => edit(t, { isDeleted: true }))
  let title = titles[0] as ExcalidrawTextElement | undefined
  if (!title && !wanted.size) return
  if (title && (title.customData?.roster !== 'title' || !title.locked || title.originalText === OLD_TITLE)) {
    const text = title.originalText === OLD_TITLE ? ROSTER_TITLE : title.originalText
    const fresh = restoreElements([{ ...title, text, originalText: text }], null, { refreshDimensions: true })[0]
    edit(title, { ...fresh, customData: { ...title.customData, roster: 'title' }, locked: true } as Partial<El>)
  }
  if (!title) {
    // left of everything else, so the grid can grow downwards without running into the board
    const rest = alive.filter((e) => !isRoster(e))
    const x = rest.length ? Math.min(...rest.map((e) => e.x)) - COLS * PITCH_X - 800 : 0
    const y = rest.length ? Math.min(...rest.map((e) => e.y)) : 0
    title = convertToExcalidrawElements([{ type: 'text', x, y: y + 20, text: ROSTER_TITLE, fontSize: 96, fontFamily: FONT_FAMILY.Nunito }])[0] as ExcalidrawTextElement
    added.push({ ...title, locked: true, customData: { roster: 'title' } })
  }
  const spot = { x: title.x, y: title.y - 20 }

  // Cards: one picture and one name per character; anything else goes.
  const cards = alive.filter((e) => isRoster(e) && e.id !== title.id && !changed.get(e.id)?.isDeleted).sort(byId)
  const kept = new Map<string, { image?: El; label?: El }>()
  for (const el of cards) {
    const v = variantOf(el)
    const card = v && wanted.has(v) ? (kept.get(v) ?? kept.set(v, {}).get(v)!) : undefined
    const slot = el.type === 'image' ? 'image' : el.type === 'text' ? 'label' : undefined
    if (!card || !slot || card[slot]) { edit(el, { isDeleted: true }); continue }
    card[slot] = el
    if (!el.locked || el.customData?.roster !== true) edit(el, { locked: true, customData: { ...el.customData, roster: true } })
  }

  const taken = new Set<number>()
  for (const [id, { image }] of kept) {
    if (!image || image.type !== 'image') continue
    const col = Math.round((image.x + image.width / 2 - spot.x - PITCH_X / 2) / PITCH_X)
    const row = Math.round((image.y + image.height - spot.y - HEAD - SIDE) / PITCH_Y)
    taken.add(row * COLS + col)
    // a new portrait, or a rename of someone who only has made-up initials
    const v = wanted.get(id)!
    const portrait = v.portrait ?? c.characters[v.characterId]?.portrait
    const stale = portrait ? image.fileId !== portrait : image.customData?.avatarOf !== displayName(c, v)
    if (stale) {
      const pic = await picture(v)
      files.push(pic.file)
      edit(image, { fileId: pic.fileId as FileId, customData: { ...image.customData, avatarOf: pic.avatarOf } } as Partial<El>)
    }
  }

  const missing = [...wanted.values()].filter((v) => !kept.get(v.id)?.image).sort((a, b) => displayName(c, a).localeCompare(displayName(c, b)))
  let slot = 0
  for (const v of missing) {
    while (taken.has(slot)) slot++
    taken.add(slot)
    const pic = await picture(v)
    files.push(pic.file)
    const cx = spot.x + (slot % COLS) * PITCH_X + PITCH_X / 2
    const top = spot.y + HEAD + Math.floor(slot / COLS) * PITCH_Y
    const name = displayName(c, v)
    const [image, label] = convertToExcalidrawElements([
      { type: 'image', fileId: pic.fileId as FileId, status: 'saved', x: cx - pic.w / 2, y: top + SIDE - pic.h, width: pic.w, height: pic.h },
      { type: 'text', text: name, x: cx, y: top + SIDE + 20, fontSize: 40, fontFamily: FONT_FAMILY.Nunito },
    ])
    const groupIds = [newId()]
    added.push(
      { ...image, groupIds, locked: true, customData: { variantId: v.id, roster: true, avatarOf: pic.avatarOf } },
      { ...label, x: cx - label.width / 2, groupIds, locked: true, customData: { variantId: v.id, roster: true, role: 'name' } },
    )
    // an old label without its picture
    const orphan = kept.get(v.id)?.label
    if (orphan) edit(orphan, { isDeleted: true })
  }

  if (!changed.size && !added.length) return
  if (files.length) api.addFiles(files)
  api.updateScene({ elements: [...all.map((e) => changed.get(e.id) ?? e), ...added], captureUpdate: CaptureUpdateAction.NEVER })
}

/** The character spot's own items. */
export const rosterElements = (api: API) => api.getSceneElements().filter(isRoster)

export type Place = { ids: string[]; about: string }

/** Where on the board (outside the character spot) a character appears, each with a few words on where that is. */
export function placesOf(api: API, variantId: string): Place[] {
  const alive = api.getSceneElements()
  const groups = new Map<string, El[]>()
  for (const e of alive) {
    if (variantOf(e) !== variantId || isRoster(e)) continue
    const key = e.groupIds.at(-1) ?? e.id
    ;(groups.get(key) ?? groups.set(key, []).get(key)!).push(e)
  }
  // headings: big free-standing text, and named frames
  const headings: { e: El; text: string }[] = alive.flatMap((e): { e: El; text: string }[] =>
    e.type === 'text' && !e.containerId && e.fontSize >= 28 && !e.customData?.variantId && !isRoster(e) ? [{ e, text: e.originalText }]
      : e.type === 'frame' && e.name ? [{ e, text: e.name }] : [])
  const centre = (e: El) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 })
  return [...groups.values()]
    .map((els) => {
      const x = els.reduce((s, e) => s + centre(e).x, 0) / els.length, y = els.reduce((s, e) => s + centre(e).y, 0) / els.length
      // the closest heading, where bigger headings reach further (a section title beats a nearby aside)
      const size = (e: El) => (e.type === 'text' ? e.fontSize : 200)
      const near = headings.map((h) => ({ ...h, d: Math.hypot(centre(h.e).x - x, centre(h.e).y - y) / Math.sqrt(size(h.e)) })).sort((a, b) => a.d - b.d)[0]
      const text = near?.text.replace(/\s+/g, ' ').trim()
      const image = els.find((e) => e.type === 'image')
      return { y, image: image ? image.width * image.height : 0, ids: els.map((e) => e.id), text }
    })
    .sort((a, b) => a.y - b.y)
    .map((p, _, all) => {
      // two pictures near the same heading still differ in size
      const what = !p.image ? 'Підпис' : all.filter((o) => o.image).length < 2 ? 'Зображення'
        : p.image === Math.max(...all.map((o) => o.image)) ? 'Більше зображення' : 'Менше зображення'
      return { ids: p.ids, about: p.text ? `${what} поруч із «${p.text.length > 40 ? p.text.slice(0, 39) + '…' : p.text}»` : what }
    })
}
