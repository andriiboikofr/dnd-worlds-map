import { expect, test } from 'vitest'
import { mergeSameNames } from './dedupe'
import { type Campaign, emptyCampaign } from './types'

const ch = (id: string, name: string, more = {}) => ({ id, name, description: '', tags: [], fields: [], updated: 1, ...more })
const v = (id: string, characterId: string, dimensionId: string, more = {}) => ({ id, characterId, dimensionId, description: '', tags: [], fields: [], updated: 1, ...more })

test('mergeSameNames folds same-named general characters into one, losing nothing', () => {
  const c: Campaign = {
    ...emptyCampaign(),
    characters: {
      b: ch('b', 'Квіласі', { description: 'варлочка', tags: ['NPC'] }),
      a: ch('a', ' квіласі ', { portrait: 'p1', tags: ['NPC', 'жива'], fields: [{ label: 'Кріс', value: '+150' }] }),
      x: ch('x', 'Гуля'),
    },
    variants: {
      va: v('va', 'a', 'orig'), vb: v('vb', 'b', 'alt1', { name: 'Кассандра' }), vgone: v('vgone', 'b', 'alt2', { deleted: true }),
    },
    comments: { k: { id: 'k', targetId: 'b', author: 'A', text: 'про всіх', created: 1, updated: 1 } },
    relationships: { r: { id: 'r', fromId: 'x', toId: 'b', label: 'подруга', updated: 1 } },
  }
  const fixes = mergeSameNames(c)
  const got = (table: string, id: string) => fixes.find(([t, r]) => t === table && r.id === id)?.[1] as any

  expect(got('characters', 'b').deleted).toBe(true) // the larger id goes
  expect(got('characters', 'a')).toMatchObject({ portrait: 'p1', description: 'варлочка', tags: ['NPC', 'жива'], fields: [{ label: 'Кріс', value: '+150' }] })
  expect(got('variants', 'vb').characterId).toBe('a')
  expect(got('variants', 'vgone').characterId).toBe('a')
  expect(got('comments', 'k').targetId).toBe('a')
  expect(got('relationships', 'r')).toMatchObject({ fromId: 'x', toId: 'a' })
  expect(fixes.some(([, r]) => r.id === 'x')).toBe(false) // others untouched

  // once merged, nothing more to do
  const after = structuredClone(c)
  for (const [t, r] of fixes) (after[t] as Record<string, unknown>)[r.id] = r
  expect(mergeSameNames(after)).toEqual([])
})

test('mergeSameNames leaves apart two that are both in the same dimension', () => {
  const c: Campaign = {
    ...emptyCampaign(),
    characters: { a: ch('a', 'Ліа'), b: ch('b', 'Ліа') },
    variants: { va: v('va', 'a', 'd1'), vb: v('vb', 'b', 'd1') },
  }
  expect(mergeSameNames(c)).toEqual([])
})
