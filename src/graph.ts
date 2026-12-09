// Lays out a relationship scheme. Each group of connected characters is drawn on its own:
// its most connected character in the middle, the others on a ring around it.
// Pure data in, data out, so it is unit-tested.

export type Group = { w: number; h: number; at: Record<string, { x: number; y: number }> }

export function layoutGraph(edges: { from: string; to: string }[], spacing = 190): Group[] {
  const near = new Map<string, Set<string>>()
  const link = (a: string, b: string) => (near.get(a) ?? near.set(a, new Set()).get(a)!).add(b)
  for (const e of edges) {
    link(e.from, e.to)
    link(e.to, e.from)
  }

  const seen = new Set<string>()
  const groups: Group[] = []
  for (const start of near.keys()) {
    if (seen.has(start)) continue
    const ids: string[] = []
    const queue = [start]
    seen.add(start)
    for (let id; (id = queue.shift()); ) {
      ids.push(id)
      for (const n of near.get(id)!) if (!seen.has(n)) queue.push((seen.add(n), n))
    }
    const hub = ids.reduce((a, b) => (near.get(b)!.size > near.get(a)!.size ? b : a))
    // Walking outwards from the hub keeps characters who know each other side by side on the ring.
    const ring: string[] = []
    const done = new Set([hub])
    const visit = (id: string) => {
      for (const n of near.get(id)!) if (!done.has(n)) {
        done.add(n)
        ring.push(n)
        visit(n)
      }
    }
    visit(hub)

    if (ring.length === 1) {
      // a pair: side by side, far enough apart for the label between them
      const h = spacing * 0.9
      groups.push({ w: spacing * 2.4, h, at: { [hub]: { x: spacing * 0.5, y: h / 2 }, [ring[0]]: { x: spacing * 1.9, y: h / 2 } } })
      continue
    }
    const r = Math.max(spacing, (ring.length * spacing) / (2 * Math.PI))
    const size = 2 * r + spacing
    const at: Group['at'] = { [hub]: { x: size / 2, y: size / 2 } }
    ring.forEach((id, k) => {
      const a = (k / ring.length) * 2 * Math.PI - Math.PI / 2
      at[id] = { x: size / 2 + r * Math.cos(a), y: size / 2 + r * Math.sin(a) }
    })
    groups.push({ w: size, h: size, at })
  }
  return groups.sort((a, b) => Object.keys(b.at).length - Object.keys(a.at).length)
}
