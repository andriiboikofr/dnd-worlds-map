import { useEffect, useState, useSyncExternalStore } from 'react'
import { mergeSameNames } from './dedupe'
import { parseCampaign, serializeCampaign, sha1Hex } from './merge'
import { type Campaign, type Rec, emptyCampaign } from './types'

// The campaign is a folder of files (campaign.json, boards/*.json, assets/*) kept in
// IndexedDB under the same paths it has on GitHub and in an export zip.

let dbp: Promise<IDBDatabase> | undefined
const db = () =>
  (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('dnd-worlds', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('files')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  }))

const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) => {
  const d = await db()
  return new Promise<T>((res, rej) => {
    const r = fn(d.transaction('files', mode).objectStore('files'))
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

export type FileValue = string | Blob
export const readFile = (path: string) => run<FileValue | undefined>('readonly', (s) => s.get(path))
export const listFiles = () => run('readonly', (s) => s.getAllKeys()) as Promise<string[]>

/** `fromSync` writes don't count as unsynced work. */
export async function writeFile(path: string, value: FileValue, fromSync = false) {
  await run('readwrite', (s) => s.put(value, path))
  if (!fromSync) setDirty(true)
}

// --- reactive state -------------------------------------------------------

let campaign = emptyCampaign()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const getCampaign = () => campaign
export const useCampaign = () => useSyncExternalStore(subscribe, getCampaign)
export const onCampaignChange = subscribe

const isDirty = () => localStorage.getItem('dirty') === '1'
export const useDirty = () => useSyncExternalStore(subscribe, isDirty)
export function setDirty(v: boolean) {
  if (v === isDirty()) return
  localStorage.setItem('dirty', v ? '1' : '0')
  emit()
}

export async function loadCampaign() {
  campaign = parseCampaign((await readFile('campaign.json')) as string | undefined)
  mergeDuplicates() // after every load, sync and import
  emit()
}

/** One general character per name (dedupe.ts). Returns how many records it changed. */
export function mergeDuplicates() {
  const fixes = mergeSameNames(campaign)
  for (const [table, rec] of fixes) put(table, rec as never)
  return fixes.length
}

let timer: ReturnType<typeof setTimeout> | undefined
export async function flushCampaign() {
  if (!timer) return
  clearTimeout(timer)
  timer = undefined
  await writeFile('campaign.json', serializeCampaign(campaign))
}

type Table = keyof Campaign
type Row<K extends Table> = Campaign[K][string]

/** Create or update a record; stamps `updated` and saves shortly after. */
export function put<K extends Table>(table: K, rec: Omit<Row<K>, 'updated'>) {
  const row = { ...rec, updated: Date.now() } as Rec
  campaign = { ...campaign, [table]: { ...campaign[table], [row.id]: row } }
  clearTimeout(timer)
  timer = setTimeout(flushCampaign, 300)
  emit()
}

export const remove = <K extends Table>(table: K, id: string) => {
  const rec = campaign[table][id]
  if (rec) put(table, { ...rec, deleted: true } as Row<K>)
}

export const newId = () => crypto.randomUUID()

// --- images ---------------------------------------------------------------

/** Images are named by a hash of their bytes, so the same picture is stored and uploaded once. */
export const fileIdFor = async (file: Blob) => sha1Hex(new Uint8Array(await file.arrayBuffer()))

const knownAssets = new Set<string>()
export async function saveAsset(id: string, blob: Blob) {
  if (knownAssets.has(id)) return
  if (!(await readFile(`assets/${id}`))) await writeFile(`assets/${id}`, blob)
  knownAssets.add(id)
}
export async function loadAsset(id: string): Promise<Blob | undefined> {
  const blob = await readFile(`assets/${id}`)
  if (blob instanceof Blob) knownAssets.add(id)
  return blob instanceof Blob ? blob : undefined
}
/** An address for showing a stored image; undefined while it loads or when there is none. */
export function useAssetUrl(id?: string) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let made: string | undefined
    setUrl(undefined)
    if (id) void loadAsset(id).then((blob) => blob && setUrl((made = URL.createObjectURL(blob))))
    return () => { if (made) URL.revokeObjectURL(made) }
  }, [id])
  return url
}
export const assetKnown = (id: string) => knownAssets.has(id)

export const toDataURL = (blob: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(blob)
  })
