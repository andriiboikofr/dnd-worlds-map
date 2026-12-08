import { expect, test } from 'vitest'
import { gitBlobSha, mergeCampaign, mergeElements, mergeFile, serializeCampaign, sniffMime } from './merge'
import { emptyCampaign } from './types'

const el = (id: string, version: number, versionNonce = 1, extra = {}) => ({ id, version, versionNonce, index: id, ...extra })

test('elements: each side keeps its own edits, higher version wins a clash', () => {
  const local = [el('a', 3), el('b', 1), el('mine', 1)]
  const remote = [el('a', 2), el('b', 5, 1, { isDeleted: true }), el('theirs', 1)]
  const merged = mergeElements(local, remote)
  expect(merged.map((e) => `${e.id}@${e.version}`)).toEqual(['a@3', 'b@5', 'mine@1', 'theirs@1'])
  expect(merged.find((e) => e.id === 'b')).toMatchObject({ isDeleted: true }) // deletion survives
})

test('elements: merge order does not matter', () => {
  const a = [el('x', 2, 7), el('y', 1)]
  const b = [el('x', 2, 3), el('z', 4)]
  expect(mergeElements(a, b)).toEqual(mergeElements(b, a))
})

test('campaign: later edit wins per record, both comments survive', () => {
  const a = emptyCampaign(), b = emptyCampaign()
  a.characters.c1 = { id: 'c1', name: 'Old', description: '', tags: [], fields: [], updated: 10 }
  b.characters.c1 = { ...a.characters.c1, name: 'New', updated: 20 }
  a.comments.k1 = { id: 'k1', targetId: 'c1', author: 'A', text: 'hi', created: 1, updated: 1 }
  b.comments.k2 = { id: 'k2', targetId: 'c1', author: 'B', text: 'yo', created: 2, updated: 2 }
  const m = mergeCampaign(a, b)
  expect(m.characters.c1.name).toBe('New')
  expect(Object.keys(m.comments).sort()).toEqual(['k1', 'k2'])
  // Both laptops must end on byte-identical files, or Sync would push forever.
  expect(serializeCampaign(m)).toBe(serializeCampaign(mergeCampaign(b, a)))
})

test('mergeFile: a missing side is treated as empty', () => {
  const board = JSON.stringify({ elements: [el('a', 1)] })
  expect(JSON.parse(mergeFile('boards/d1.json', null, board)).elements).toHaveLength(1)
  expect(JSON.parse(mergeFile('campaign.json', null, null))).toHaveProperty('variants')
})

test('gitBlobSha matches `git hash-object`', async () => {
  expect(await gitBlobSha(new TextEncoder().encode('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
})

test('sniffMime', () => {
  expect(sniffMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('image/png')
  expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image/jpeg')
})
