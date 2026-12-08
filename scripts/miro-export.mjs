#!/usr/bin/env node
// Dumps one Miro board (items, connectors, original images) into a folder that the
// app's "Import from Miro" reads. Plain Node 22+, no dependencies.
//
//   MIRO_TOKEN=xxxx node scripts/miro-export.mjs <boardId> [outDir]
//
// boardId is the part of the board URL after /board/, e.g. uXjVOfjkmAk=
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const [boardId, outDir = path.join('miro-export', (boardId ?? '').replace(/[^\w-]/g, ''))] = process.argv.slice(2)
const token = process.env.MIRO_TOKEN
if (!boardId || !token) {
  console.error('Використання: MIRO_TOKEN=<токен> node scripts/miro-export.mjs <boardId> [тека]')
  process.exit(1)
}

const API = `https://api.miro.com/v2/boards/${encodeURIComponent(boardId)}`
const auth = { Authorization: `Bearer ${token}` }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function get(url, headers = auth) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers })
    if (res.status === 429 && attempt < 6) {
      await sleep(2 ** attempt * 1000) // rate limited: back off and retry
      continue
    }
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}\n${(await res.text()).slice(0, 300)}`)
    return res
  }
}

async function all(what) {
  const out = []
  for (let cursor; ; ) {
    const page = await (await get(`${API}/${what}?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)).json()
    out.push(...page.data)
    process.stdout.write(`\r${what}: ${out.length}/${page.total ?? '?'}   `)
    cursor = page.cursor
    if (!cursor || !page.data.length) break
  }
  console.log()
  return out
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/bmp': 'bmp' }

async function downloadImage(item) {
  // The item carries a link to a short-lived (60 s) download URL; ask for the original, not the preview.
  const link = new URL(item.data?.imageUrl ?? (await (await get(`${API}/images/${item.id}`)).json()).data.imageUrl)
  link.searchParams.set('format', 'original')
  link.searchParams.set('redirect', 'false')
  const { url } = await (await get(link)).json()
  // The signed URL normally needs no token (and may reject one); fall back to sending it.
  const res = await get(url, {}).catch(() => get(url))
  const type = (res.headers.get('content-type') ?? '').split(';')[0]
  const file = `${item.id}.${EXT[type] ?? 'png'}`
  await writeFile(path.join(outDir, 'images', file), Buffer.from(await res.arrayBuffer()))
}

await mkdir(path.join(outDir, 'images'), { recursive: true })
const items = await all('items')
const connectors = await all('connectors')
await writeFile(path.join(outDir, 'items.json'), JSON.stringify(items, null, 1))
await writeFile(path.join(outDir, 'connectors.json'), JSON.stringify(connectors, null, 1))

const images = items.filter((i) => i.type === 'image')
const failed = []
for (const [n, item] of images.entries()) {
  process.stdout.write(`\rзображення: ${n + 1}/${images.length}   `)
  await downloadImage(item).catch((e) => failed.push(`${item.id}: ${e.message.split('\n')[0]}`))
}
console.log()

const types = {}
for (const i of items) types[i.type] = (types[i.type] ?? 0) + 1
console.log('Типи елементів:', types)
if (failed.length) console.log(`\nНе вдалося завантажити зображень: ${failed.length} (на дошці будуть заглушки):\n  ${failed.join('\n  ')}`)
console.log(`\nГотово. У застосунку: ☰ > Імпорт із Miro > виберіть теку\n  ${path.resolve(outDir)}`)
