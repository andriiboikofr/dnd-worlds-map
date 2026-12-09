import { CaptureUpdateAction, FONT_FAMILY, convertToExcalidrawElements, newElementWith, restoreElements } from '@excalidraw/excalidraw'
import type { ExcalidrawElement, ExcalidrawTextElement, FileId } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData } from '@excalidraw/excalidraw/types'
import { type API, assetFile, isRoster, placeGroups, variantOf } from './characters'
import { fileIdFor, getCampaign, loadAsset, newId, saveAsset } from './store'
import { type Variant, displayName, live } from './types'

// Every dimension's board has one spot listing all its characters: a title and a grid of cards
// (picture + name), kept in step with the characters by syncRoster. The cards are locked so a
// click can't drag them away; a click on a card jumps to the character instead (Board.tsx).
const COLS = 8, PITCH_X = 460, PITCH_Y = 560, SIDE = 380, HEAD = 260
export const ROSTER_TITLE = 'Персонажі_ки цього виміру'
// earlier titles of this spot (the first one made by the Miro import), renamed when met
const OLD_TITLES = ['Персонажі без портрета на цій дошці', 'Персонажі цього виміру']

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
  if (title && (title.customData?.roster !== 'title' || !title.locked || OLD_TITLES.includes(title.originalText))) {
    const text = OLD_TITLES.includes(title.originalText) ? ROSTER_TITLE : title.originalText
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

export type Place = { ids: string[]; about: string; when: string; first: boolean; near: string[] }

// When a place was put on the board: its own time (`customData.created`, stamped by Board.tsx or
// taken from Miro), or for older Miro items just their order: Miro numbers items as they are made.
type When = { t: number; miro?: bigint }
function whenOf(els: El[]): When {
  const times = els.map((e) => Number(e.customData?.created) || 0).filter(Boolean)
  if (times.length) return { t: Math.min(...times) }
  const ids = els.map((e) => String(e.customData?.miroId ?? '')).filter((id) => /^\d+$/.test(id)).map(BigInt)
  return ids.length ? { t: 0, miro: ids.reduce((a, b) => (a < b ? a : b)) } : { t: Infinity }
}
const earlier = (a: When, b: When) =>
  a.miro !== undefined && b.miro !== undefined ? (a.miro < b.miro ? -1 : a.miro > b.miro ? 1 : 0) : a.t - b.t
const whenText = (w: When) =>
  w.miro !== undefined ? 'перенесено з Miro'
    : Number.isFinite(w.t) ? `додано ${new Date(w.t).toLocaleString('uk', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`
      : 'час невідомий'

/**
 * Where on the board (outside the character spot) a character appears, earliest first: a few words
 * on where that is, when it was added, and the three characters standing nearest.
 */
export function placesOf(api: API, variantId: string): Place[] {
  const alive = api.getSceneElements()
  const c = getCampaign()
  // headings: big free-standing text, and named frames
  const headings: { e: El; text: string }[] = alive.flatMap((e): { e: El; text: string }[] =>
    e.type === 'text' && !e.containerId && e.fontSize >= 28 && !e.customData?.variantId && !isRoster(e) ? [{ e, text: e.originalText }]
      : e.type === 'frame' && e.name ? [{ e, text: e.name }] : [])
  const centre = (e: El) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 })
  // everyone else's pictures and labels on the board
  const others = alive.filter((e) => variantOf(e) && variantOf(e) !== variantId && !isRoster(e) && c.variants[variantOf(e)!] && !c.variants[variantOf(e)!].deleted)
  const places = placeGroups(api, variantId).map((els) => {
    const x = els.reduce((s, e) => s + centre(e).x, 0) / els.length, y = els.reduce((s, e) => s + centre(e).y, 0) / els.length
    // the closest heading, where bigger headings reach further (a section title beats a nearby aside)
    const size = (e: El) => (e.type === 'text' ? e.fontSize : 200)
    const heading = headings.map((h) => ({ ...h, d: Math.hypot(centre(h.e).x - x, centre(h.e).y - y) / Math.sqrt(size(h.e)) })).sort((a, b) => a.d - b.d)[0]
    const near: string[] = []
    for (const e of [...others].sort((a, b) => Math.hypot(centre(a).x - x, centre(a).y - y) - Math.hypot(centre(b).x - x, centre(b).y - y))) {
      const name = displayName(c, c.variants[variantOf(e)!])
      if (!near.includes(name)) near.push(name)
      if (near.length === 3) break
    }
    const image = els.find((e) => e.type === 'image')
    return { when: whenOf(els), image: image ? image.width * image.height : 0, ids: els.map((e) => e.id), text: heading?.text.replace(/\s+/g, ' ').trim(), near }
  }).sort((a, b) => earlier(a.when, b.when))

  // two pictures near the same heading still differ in size
  const sizes = new Set(places.filter((o) => o.image).map((o) => Math.round(o.image)))
  return places.map((p, i) => {
    const what = !p.image ? 'Підпис' : sizes.size < 2 ? 'Зображення'
      : Math.round(p.image) === Math.max(...sizes) ? 'Більше зображення' : 'Менше зображення'
    return {
      ids: p.ids, near: p.near, when: whenText(p.when),
      // only when it is really known to come before the others
      first: i === 0 && places.length > 1 && Number.isFinite(p.when.t) && earlier(p.when, places[1].when) < 0,
      about: p.text ? `${what} поруч із «${p.text.length > 40 ? p.text.slice(0, 39) + '…' : p.text}»` : what,
    }
  })
}
