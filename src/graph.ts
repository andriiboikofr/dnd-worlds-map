// The relationship scheme: what kind each relationship is, and where everyone stands.
// Family is laid out like a family tree (parents above children, partners and siblings
// side by side); every other relationship keeps people on the same row.
// Pure data in, data out, so it is unit-tested.
import type { RelType, Relationship } from './types'

export type Edge = { id: string; from: string; to: string; type?: RelType }
export type Group = { w: number; h: number; at: Record<string, { x: number; y: number }> }

// Relationships typed in before there were types: recognise the plain family words.
// `child` means the label names the child ("син" written in the son's profile), so the ends swap.
const GUESS: [RegExp, RelType, boolean?][] = [
  [/^(син|донька|дочка|дитина)$/i, 'parent', true],
  [/^(батько|мати|мама|тато)$|виховув|опікун/i, 'parent'],
  [/^(брат|сестра|брати|сестри)$/i, 'sibling'],
  [/кохан|партнер|наречен|^(чоловік|дружина)$/i, 'partner'],
  [/^(друг|подруга|друзі|товариш|товаришка)$/i, 'friend'],
  [/ворог|вбив|вбила|ненавид/i, 'enemy'],
]

/** The relationship as the scheme draws it: its kind, and for family who is the parent. */
export function relKind(r: Pick<Relationship, 'id' | 'fromId' | 'toId' | 'label' | 'type'>): Edge {
  if (r.type) return { id: r.id, from: r.fromId, to: r.toId, type: r.type }
  const hit = GUESS.find(([re]) => re.test(r.label.trim()))
  if (!hit) return { id: r.id, from: r.fromId, to: r.toId }
  return hit[2] ? { id: r.id, from: r.toId, to: r.fromId, type: hit[1] } : { id: r.id, from: r.fromId, to: r.toId, type: hit[1] }
}

export function layoutGraph(edges: Edge[], spacing = 190, row = 210): Group[] {
  const near = new Map<string, Edge[]>()
  for (const e of edges) for (const id of [e.from, e.to]) (near.get(id) ?? near.set(id, []).get(id)!).push(e)

  const seen = new Set<string>()
  const groups: Group[] = []
  for (const start of near.keys()) {
    if (seen.has(start)) continue
    // Generations: a child is one row below its parent, everyone else on their partner's row.
    const level = new Map([[start, 0]])
    const queue = [start]
    seen.add(start)
    for (let id; (id = queue.shift()); ) {
      for (const e of near.get(id)!) {
        const other = e.from === id ? e.to : e.from
        if (seen.has(other)) continue
        seen.add(other)
        level.set(other, level.get(id)! + (e.type !== 'parent' ? 0 : e.from === id ? 1 : -1))
        queue.push(other)
      }
    }
    const top = Math.min(...level.values())
    const rows: string[][] = []
    for (const [id, l] of level) (rows[l - top] ??= []).push(id)

    const width = Math.max(...rows.map((r) => r.length))
    const x = new Map<string, number>()
    rows.forEach((r) => r.forEach((id, i) => x.set(id, ((width - r.length) / 2 + i + 0.5) * spacing)))
    // Put children under their parents and parents over their children: a few sweeps of
    // "sort each row by where its relatives in the next row stand".
    const family = (id: string, l: number) =>
      near.get(id)!.filter((e) => e.type === 'parent').map((e) => (e.from === id ? e.to : e.from)).filter((o) => level.get(o)! - top === l)
    for (let pass = 0; pass < 4; pass++) {
      const order = pass % 2 ? [...rows.keys()].reverse() : [...rows.keys()]
      for (const l of order) {
        const towards = pass % 2 ? l + 1 : l - 1
        const key = (id: string) => {
          const rel = family(id, towards)
          return rel.length ? rel.reduce((s, o) => s + x.get(o)!, 0) / rel.length : x.get(id)!
        }
        const wanted = rows[l].map((id) => [id, key(id)] as const).sort((a, b) => a[1] - b[1])
        rows[l] = wanted.map(([id]) => id)
        // stand where the relatives are, but never closer than `spacing` to the neighbour on the left
        let prev = -Infinity
        for (const [id, k] of wanted) x.set(id, (prev = Math.max(k, prev + spacing)))
      }
    }
    const left = Math.min(...x.values()) - spacing / 2
    const at: Group['at'] = {}
    rows.forEach((r, l) => r.forEach((id) => (at[id] = { x: x.get(id)! - left, y: (l + 0.5) * row })))
    groups.push({ w: Math.max(...x.values()) - left + spacing / 2, h: rows.length * row, at })
  }
  return groups.sort((a, b) => Object.keys(b.at).length - Object.keys(a.at).length)
}
