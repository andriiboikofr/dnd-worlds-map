import { expect, test } from 'vitest'
import { layoutGraph } from './graph'

test('layoutGraph: groups, hub in the middle, nobody on top of anybody', () => {
  const groups = layoutGraph([
    { from: 'hub', to: 'a' }, { from: 'b', to: 'hub' }, { from: 'hub', to: 'c' }, { from: 'a', to: 'b' },
    { from: 'x', to: 'y' }, { from: 'y', to: 'x' }, // two relationships between one pair
  ])
  expect(groups.map((g) => Object.keys(g.at).sort())).toEqual([['a', 'b', 'c', 'hub'], ['x', 'y']]) // bigger group first

  const [big, pair] = groups
  expect(big.at.hub).toEqual({ x: big.w / 2, y: big.h / 2 })
  for (const g of groups) {
    const pts = Object.values(g.at)
    for (const p of pts) {
      expect(p.x).toBeGreaterThan(0)
      expect(p.x).toBeLessThan(g.w)
      expect(p.y).toBeGreaterThan(0)
      expect(p.y).toBeLessThan(g.h)
    }
    for (const p of pts) for (const q of pts) if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(100)
  }
  expect(pair.at.x.y).toBe(pair.at.y.y) // a pair sits side by side
  expect(layoutGraph([])).toEqual([])
})
