import { expect, test } from 'vitest'
import { type Edge, layoutGraph, relKind } from './graph'

const e = (from: string, to: string, type?: Edge['type']): Edge => ({ id: `${from}-${to}`, from, to, type })

test('layoutGraph: a family tree, plus everyone else on their own row', () => {
  const groups = layoutGraph([
    e('mum', 'kid1', 'parent'), e('dad', 'kid1', 'parent'), e('mum', 'kid2', 'parent'),
    e('mum', 'dad', 'partner'), e('kid1', 'friend', 'friend'), e('kid2', 'grandkid', 'parent'),
    e('x', 'y'), e('y', 'x'), // two plain relationships between one pair
  ])
  expect(groups.map((g) => Object.keys(g.at).sort())).toEqual([['dad', 'friend', 'grandkid', 'kid1', 'kid2', 'mum'], ['x', 'y']])

  const [tree, pair] = groups
  const { at } = tree
  expect(at.mum.y).toBe(at.dad.y) // partners on one row
  expect(at.kid1.y).toBeGreaterThan(at.mum.y) // children below parents
  expect(at.kid2.y).toBe(at.kid1.y)
  expect(at.grandkid.y).toBeGreaterThan(at.kid2.y)
  expect(at.friend.y).toBe(at.kid1.y) // a friend stands next to their friend
  expect(Math.abs(at.grandkid.x - at.kid2.x)).toBeLessThan(Math.abs(at.grandkid.x - at.kid1.x)) // under their own parent
  expect(pair.at.x.y).toBe(pair.at.y.y)

  for (const g of groups) {
    const pts = Object.values(g.at)
    for (const p of pts) expect(p.x > 0 && p.x < g.w && p.y > 0 && p.y < g.h).toBe(true)
    for (const p of pts) for (const q of pts) if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(100)
  }
  expect(layoutGraph([])).toEqual([])
})

test('relKind: typed relationships, and family words in older ones', () => {
  const r = (label: string, type?: Edge['type']) => relKind({ id: 'r', fromId: 'A', toId: 'B', label, type })
  expect(r('мачуха', 'parent')).toMatchObject({ from: 'A', to: 'B', type: 'parent' })
  expect(r('син')).toMatchObject({ from: 'B', to: 'A', type: 'parent' }) // A is B's son: B is the parent
  expect(r('виховував (не батько)')).toMatchObject({ from: 'A', to: 'B', type: 'parent' })
  expect(r('сестра')).toMatchObject({ type: 'sibling' })
  expect(r('подруга')).toMatchObject({ type: 'friend' })
  expect(r('вбила')).toMatchObject({ type: 'enemy' })
  expect(r('дитина обрала її душу').type).toBeUndefined() // not a family word on its own
  expect(r('заступник').type).toBeUndefined()
})
