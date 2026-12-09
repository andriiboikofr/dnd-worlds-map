import { flushBoard } from './Board'
import { gitBlobSha, isAssetPath, isJsonPath, mergeFile, sniffMime } from './merge'
import { flushCampaign, listFiles, readFile, setDirty, toDataURL, writeFile } from './store'

// Sync = merge this browser's campaign folder with the one in a private GitHub repo,
// through GitHub's REST API (works from any browser, no git install).

export type SyncConfig = { owner: string; repo: string; token: string; user: string }

export const getConfig = (): SyncConfig => ({
  owner: '', repo: '', token: '', user: '',
  ...JSON.parse(localStorage.getItem('sync') ?? '{}'),
})
export const setConfig = (c: SyncConfig) => localStorage.setItem('sync', JSON.stringify(c))
export const isConfigured = (c = getConfig()) => !!(c.owner && c.repo && c.token)

/** A link that sets a friend's browser up for this campaign. It contains the token: treat it like a password. */
export const inviteLink = ({ owner, repo, token }: SyncConfig) =>
  `${location.origin}${location.pathname}#join=${btoa(JSON.stringify({ owner, repo, token }))}`

/** If the page was opened through an invite link, store its settings. The part after # never reaches a server. */
export function acceptInvite(): boolean {
  if (!location.hash.startsWith('#join=')) return false
  try {
    const { owner, repo, token } = JSON.parse(atob(location.hash.slice(6)))
    if (typeof owner !== 'string' || typeof repo !== 'string' || typeof token !== 'string') return false
    setConfig({ ...getConfig(), owner, repo, token })
    return true
  } catch {
    return false
  } finally {
    history.replaceState(null, '', location.pathname)
  }
}

class Moved extends Error {} // someone else synced while we were syncing: start over

const EXPLAIN: Record<number, string> = {
  401: 'GitHub відхилив токен. Можливо, він прострочений або введений з помилкою. Попросіть нове посилання-запрошення.',
  403: 'GitHub відмовив у доступі. Токену потрібен дозвіл «Contents: Read and write» для репозиторію кампанії.',
  404: 'Репозиторій кампанії не знайдено. Перевірте власника_цю й назву репозиторію та чи має токен до нього доступ.',
  409: 'Репозиторій кампанії зовсім порожній. Створіть його з файлом README і спробуйте ще раз.',
}

async function gh(c: SyncConfig, path: string, opts: { body?: unknown; method?: string; raw?: boolean } = {}): Promise<Response> {
  const url = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}${path}`
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      headers: {
        Authorization: `Bearer ${c.token}`,
        Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    })
    if (res.ok) return res
    // GitHub throttles bursts (e.g. uploading hundreds of images): wait as told, then go on.
    const wait = Number(res.headers.get('retry-after')) || (res.headers.get('x-ratelimit-remaining') === '0' ? 60 : 0)
    if ((res.status === 403 || res.status === 429) && wait && attempt < 5) {
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    if (opts.method === 'PATCH' && res.status === 422) throw new Moved()
    throw new Error(EXPLAIN[res.status] ?? `Помилка GitHub ${res.status}: ${(await res.text()).slice(0, 200)}`)
  }
}

const json = async (c: SyncConfig, path: string, opts?: Parameters<typeof gh>[2]) => (await gh(c, path, opts)).json()

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  const queue = [...items]
  await Promise.all(Array.from({ length: size }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item)
  }))
}

export type SyncResult = { pulled: number; pushed: number }

export async function sync(onProgress: (msg: string) => void = () => {}): Promise<SyncResult> {
  const c = getConfig()
  await flushBoard()
  await flushCampaign()
  for (let attempt = 0; ; attempt++) {
    try {
      return await syncOnce(c, onProgress)
    } catch (e) {
      if (!(e instanceof Moved) || attempt >= 2) throw e
    }
  }
}

async function syncOnce(c: SyncConfig, onProgress: (msg: string) => void): Promise<SyncResult> {
  onProgress('Перевірка GitHub…')
  const branch: string = (await json(c, '')).default_branch
  const head: string = (await json(c, `/git/ref/heads/${encodeURIComponent(branch)}`)).object.sha
  const baseTree: string = (await json(c, `/git/commits/${head}`)).tree.sha
  const tree = await json(c, `/git/trees/${baseTree}?recursive=1`)
  if (tree.truncated) throw new Error('У репозиторії кампанії забагато файлів для синхронізації.')
  const remote = new Map<string, string>(
    tree.tree.filter((e: { type: string }) => e.type === 'blob').map((e: { path: string; sha: string }) => [e.path, e.sha]),
  )
  const local = new Set(await listFiles())
  const download = async (path: string) => new Uint8Array(await (await gh(c, `/git/blobs/${remote.get(path)}`, { raw: true })).arrayBuffer())

  const push = new Map<string, string | Blob>()
  let pulled = 0

  // Boards and character data: merge whatever differs.
  for (const path of new Set([...remote.keys(), ...local])) {
    if (!isJsonPath(path)) continue
    const mine = ((await readFile(path)) as string | undefined) ?? null
    if (mine !== null && remote.get(path) === (await gitBlobSha(new TextEncoder().encode(mine)))) continue
    const theirs = remote.has(path) ? new TextDecoder().decode(await download(path)) : null
    const merged = mergeFile(path, mine, theirs)
    if (merged !== mine) {
      await writeFile(path, merged, true)
      pulled++
    }
    if (merged !== theirs) push.set(path, merged)
  }

  // Images are named by content hash, so they only ever need copying one way or the other.
  const missingHere = [...remote.keys()].filter((p) => isAssetPath(p) && !local.has(p))
  await pool(missingHere, 6, async (path) => {
    const bytes = await download(path)
    await writeFile(path, new Blob([bytes], { type: sniffMime(bytes) }), true)
    onProgress(`Завантаження зображень ${++pulled}/${missingHere.length}…`)
  })
  for (const path of local) if (isAssetPath(path) && !remote.has(path)) push.set(path, (await readFile(path)) as Blob)

  if (push.size) {
    const entries: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = []
    await pool([...push], 3, async ([path, value]) => {
      const content = (await toDataURL(new Blob([value]))).split(',')[1] ?? ''
      const { sha } = await json(c, '/git/blobs', { body: { content, encoding: 'base64' } })
      entries.push({ path, mode: '100644', type: 'blob', sha })
      onProgress(`Надсилання ${entries.length}/${push.size}…`)
    })
    // One commit for everything, so nobody can ever pull a half-uploaded campaign.
    const newTree = await json(c, '/git/trees', { body: { base_tree: baseTree, tree: entries } })
    const commit = await json(c, '/git/commits', {
      body: { message: `${c.user || 'Хтось'}: синхронізація (файлів: ${push.size})`, tree: newTree.sha, parents: [head] },
    })
    await gh(c, `/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: { sha: commit.sha } })
  }
  setDirty(false)
  return { pulled, pushed: push.size }
}
