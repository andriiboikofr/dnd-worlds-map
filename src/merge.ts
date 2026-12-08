import { type Campaign, type Rec, TABLES, emptyCampaign } from './types'

// The same merge is used by Sync and by zip import. It is symmetric and needs no
// "last synced" state: merging twice, or in either order, gives the same result.
// On an exact tie the remote side wins, so both laptops settle on one version.

/** Minimal view of an Excalidraw element: all the merge needs. */
export type El = { id: string; version: number; versionNonce: number; index?: string | null }

export const isJsonPath = (p: string) => p === 'campaign.json' || /^boards\/[\w-]+\.json$/.test(p)
export const isAssetPath = (p: string) => /^assets\/[\w.-]+$/.test(p)

function mergeRecords<T extends Rec>(local: Record<string, T>, remote: Record<string, T>) {
  const out = { ...local }
  for (const r of Object.values(remote)) {
    const mine = out[r.id]
    if (!mine || r.updated >= mine.updated) out[r.id] = r
  }
  return out
}

export function mergeCampaign(local: Campaign, remote: Campaign): Campaign {
  const out = emptyCampaign()
  for (const t of TABLES) (out[t] as Record<string, Rec>) = mergeRecords<Rec>(local[t], remote[t])
  return out
}

export function mergeElements<T extends El>(local: readonly T[], remote: readonly T[]): T[] {
  const byId = new Map(local.map((e) => [e.id, e]))
  for (const r of remote) {
    const mine = byId.get(r.id)
    // Excalidraw's own rule: higher version wins, lower nonce breaks a version tie.
    if (!mine || r.version > mine.version || (r.version === mine.version && r.versionNonce <= mine.versionNonce))
      byId.set(r.id, r)
  }
  return sortElements([...byId.values()])
}

// `index` is Excalidraw's fractional z-order key; plain string comparison is its order.
const sortElements = <T extends El>(els: T[]) =>
  els.sort((a, b) => {
    const ai = a.index ?? '', bi = b.index ?? ''
    return ai < bi ? -1 : ai > bi ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

export function parseCampaign(text: string | null | undefined): Campaign {
  const out = emptyCampaign()
  if (!text) return out
  const raw = JSON.parse(text)
  for (const t of TABLES) if (raw[t] && typeof raw[t] === 'object') out[t] = raw[t]
  return out
}

export function parseBoard<T extends El = El>(text: string | null | undefined): T[] {
  if (!text) return []
  const els = JSON.parse(text).elements
  return Array.isArray(els) ? els : []
}

// Stable output (sorted ids / z-order) so identical data always has the identical git hash.
export function serializeCampaign(c: Campaign): string {
  const out: Record<string, unknown> = {}
  for (const t of TABLES) out[t] = Object.fromEntries(Object.entries(c[t]).sort(([a], [b]) => (a < b ? -1 : 1)))
  return JSON.stringify(out, null, 1)
}

// shortcut: deleted elements stay in the file forever as tombstones so deletions
// merge correctly; prune ones older than a few months if boards get slow to load.
export const serializeBoard = (els: readonly El[]): string =>
  JSON.stringify({ elements: sortElements([...els]) }, null, 1)

export function mergeFile(path: string, local: string | null, remote: string | null): string {
  if (path === 'campaign.json') return serializeCampaign(mergeCampaign(parseCampaign(local), parseCampaign(remote)))
  return serializeBoard(mergeElements(parseBoard(local), parseBoard(remote)))
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

export const sha1Hex = async (bytes: Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest('SHA-1', bytes))

/** The id git gives a file with these bytes, so local files can be compared to GitHub without downloading. */
export async function gitBlobSha(bytes: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`)
  const all = new Uint8Array(head.length + bytes.length)
  all.set(head)
  all.set(bytes, head.length)
  return sha1Hex(all)
}

/** Image type from the first bytes: files on GitHub are stored without a type. */
export function sniffMime(b: Uint8Array): string {
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v)
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (starts(0xff, 0xd8)) return 'image/jpeg'
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45) return 'image/webp'
  if (starts(0x42, 0x4d)) return 'image/bmp'
  return 'image/svg+xml'
}
