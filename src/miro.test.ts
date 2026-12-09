import { expect, test } from 'vitest'
import { bindLoose, convertMiro, plain } from './miro'

const items = [
  { id: 'f', type: 'frame', data: { title: 'Court' }, position: { x: 1000, y: 1000 }, geometry: { width: 800, height: 600 } },
  // inside the frame: centre given from the frame's top-left corner (600, 700)
  { id: 'img', type: 'image', parent: { id: 'f' }, position: { x: 200, y: 150, relativeTo: 'parent_top_left' }, geometry: { width: 100, height: 100, rotation: 90 } },
  { id: 'name', type: 'text', parent: { id: 'f' }, data: { content: '<p><strong>Elara</strong> &amp; co</p>' }, position: { x: 200, y: 215, relativeTo: 'parent_top_left' }, geometry: { width: 120 }, style: { fontSize: '18' } },
  { id: 'far', type: 'text', data: { content: 'Unrelated' }, position: { x: 5000, y: 5000 }, geometry: { width: 120 }, createdAt: '2024-03-01T10:00:00Z' },
  { id: 'note', type: 'sticky_note', data: { content: '<p>line one</p><p>line two</p>' }, position: { x: 0, y: 0 }, geometry: { width: 200, height: 200 }, style: { fillColor: 'pink' } },
  { id: 'emb', type: 'embed', data: { url: 'https://example.com' }, position: { x: -500, y: 0 }, geometry: { width: 300, height: 200 } },
]
const connectors = [
  { id: 'c1', startItem: { id: 'note' }, endItem: { id: 'img' }, captions: [{ content: '<p>knows</p>' }] },
  { id: 'c2', startItem: { id: 'note' } },
]

test('plain strips Miro HTML', () => {
  expect(plain('<p>a<br>b</p><p>c &lt;3</p>')).toBe('a\nb\nc <3')
  // the entities Miro's own export uses for quotes, plus signs and emoji
  expect(plain('&#34;a&#34; &#43;5 it&#39;s &#x1f49b;')).toBe('"a" +5 it\'s 💛')
})

test('convertMiro: what Miro cannot hand over, and sticky text that fits', () => {
  const big = { position: { x: 0, y: 0 }, geometry: { width: 200, height: 200 } }
  const { skeletons, report } = convertMiro([
    { id: 'pen', type: 'curve', ...big },
    { id: 'doc', type: 'unsupported', ...big },
    { id: 'short', type: 'sticky_note', data: { content: 'Hi' }, ...big },
    { id: 'long', type: 'sticky_note', data: { content: 'word '.repeat(45) }, ...big },
  ], [], {}) as { skeletons: Record<string, any>[]; report: Record<string, number> }
  expect(skeletons.map((s) => s.id)).toEqual(['miro-doc', 'miro-short', 'miro-long']) // the pen drawing is left out...
  expect(report).toMatchObject({ curve: 1, unsupported: 1, placeholder: 1 }) // ...but counted
  expect(skeletons[1].label.fontSize).toBe(29) // short text: big, capped by the note's width
  expect(skeletons[2].label.fontSize).toBeLessThan(13) // long text: shrunk to fit
})

test('convertMiro: positions, types, connectors, character candidates', () => {
  const { skeletons, candidates, report, links } = convertMiro(items, connectors, { img: 'hash1' })
  const get = (id: string) => skeletons.find((s) => 'id' in s && s.id === `miro-${id}`) as Record<string, any>

  // frame top-left = centre - half size; child = frame top-left + its centre - half size
  expect(get('f')).toMatchObject({ type: 'frame', x: 600, y: 700, name: 'Court', children: ['miro-img', 'miro-name'] })
  expect(get('img')).toMatchObject({ type: 'image', x: 750, y: 800, width: 100, height: 100, fileId: 'hash1' })
  expect(get('img').angle).toBeCloseTo(Math.PI / 2)
  expect(get('name')).toMatchObject({ type: 'text', text: 'Elara & co', fontSize: 18 })
  expect(get('far').customData).toEqual({ miroId: 'far', created: Date.UTC(2024, 2, 1, 10) }) // made in Miro then
  expect(get('name').customData.created).toBe(0) // not known
  expect(get('note')).toMatchObject({ type: 'rectangle', backgroundColor: '#ea94bb', label: { text: 'line one\nline two' } })
  expect(get('emb')).toMatchObject({ type: 'rectangle', label: { text: '[Miro embed] https://example.com' } })
  expect(skeletons.at(-1)).toBe(get('f')) // frames come after their children

  const arrow = get('c1')
  expect(arrow).toMatchObject({ type: 'arrow', label: { text: 'knows' }, endArrowhead: 'arrow', startArrowhead: null })
  // starts on the note's edge (the note spans -100..100), not at its centre
  expect(Math.max(Math.abs(arrow.x), Math.abs(arrow.y))).toBeCloseTo(100)
  expect(links).toEqual([{ arrow: 'c1', start: 'note', end: 'img' }])

  expect(candidates).toEqual([{ imageId: 'img', textId: 'name', name: 'Elara & co' }])
  expect(report).toMatchObject({ image: 1, placeholder: 1, connector: 1, loose_connector: 1 })
})

test('bindLoose attaches arrow ends the converter left unattached', () => {
  const els = [
    { id: 'A', type: 'arrow', customData: { miroId: 'c1' }, startBinding: { elementId: 'N' }, endBinding: null },
    { id: 'N', type: 'rectangle', customData: { miroId: 'note' } },
    { id: 'I', type: 'image', customData: { miroId: 'img' }, boundElements: null },
  ]
  const out = bindLoose(els, [{ arrow: 'c1', start: 'note', end: 'img' }])
  expect(out[0].endBinding).toMatchObject({ elementId: 'I' })
  expect(out[0].startBinding).toEqual({ elementId: 'N' }) // already attached: untouched
  expect(out[2].boundElements).toEqual([{ id: 'A', type: 'arrow' }])
})
