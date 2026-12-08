import { unzipSync, zipSync } from 'fflate'
import { flushBoard } from './Board'
import { isAssetPath, isJsonPath, mergeFile, sniffMime } from './merge'
import { flushCampaign, listFiles, readFile, writeFile } from './store'

/** Download the whole campaign as one zip: same files as on GitHub. */
export async function exportZip() {
  await flushBoard()
  await flushCampaign()
  const files: Record<string, Uint8Array> = {}
  for (const path of await listFiles()) {
    const v = (await readFile(path))!
    files[path] = typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(await v.arrayBuffer())
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([zipSync(files, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }))
  a.download = `dnd-campaign-${new Date().toISOString().slice(0, 10)}.zip`
  a.click()
  URL.revokeObjectURL(a.href)
}

/** Merge a campaign zip into this browser's campaign (same rules as Sync: nothing is overwritten blindly). */
export async function importZip(file: Blob): Promise<number> {
  await flushBoard()
  await flushCampaign()
  let count = 0
  for (const [name, bytes] of Object.entries(unzipSync(new Uint8Array(await file.arrayBuffer())))) {
    // Tolerate a zip that was re-packed with a wrapping folder.
    const path = name.replace(/^.*?(?=campaign\.json$|boards\/|assets\/)/, '')
    if (isJsonPath(path)) {
      await writeFile(path, mergeFile(path, ((await readFile(path)) as string | undefined) ?? null, new TextDecoder().decode(bytes)))
    } else if (isAssetPath(path)) {
      if (!(await readFile(path))) await writeFile(path, new Blob([bytes as Uint8Array<ArrayBuffer>], { type: sniffMime(bytes) }))
    } else continue
    count++
  }
  if (!count) throw new Error('Цей файл не схожий на експорт кампанії.')
  return count
}
