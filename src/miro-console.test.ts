import { expect, test, vi } from 'vitest'
import { convertMiro } from './miro'
import code from './miro-console.js?raw'

// Runs the console code against a stand-in for Miro's Web SDK and checks that what it
// downloads is what the converter expects.
test('console code turns Web SDK items into a file the converter reads', async () => {
  const sdk = [
    { id: 'f', type: 'frame', title: 'Court', x: 1000, y: 1000, width: 800, height: 600, relativeTo: 'canvas_center' },
    { id: 'img', type: 'image', url: 'data:image/png;base64,AAAA', x: 200, y: 150, width: 100, height: 100, rotation: 90, parentId: 'f', relativeTo: 'parent_top_left', getDataUrl: async () => 'data:image/png;base64,AAAA' },
    { id: 'name', type: 'text', content: '<p>Elara</p>', x: 200, y: 215, width: 120, height: 20, parentId: 'f', relativeTo: 'parent_top_left', style: { fontSize: 18 } },
    { id: 'note', type: 'sticky_note', content: '<p>hi</p>', x: 0, y: 0, width: 200, height: 200, style: { fillColor: 'pink' } },
    { id: 'broken', type: 'image', x: 0, y: 900, width: 50, height: 50, getDataUrl: async () => { throw new Error('no access') } },
    { id: 'c1', type: 'connector', start: { item: 'note', snapTo: 'right' }, end: { item: 'img', position: { x: 0, y: 0.5 } }, captions: [{ content: 'knows' }], style: { endStrokeCap: 'stealth' } },
    { id: 't', type: 'tag', title: 'not an item' },
  ]
  let file: Blob | undefined
  let fileName = ''
  vi.stubGlobal('miro', { board: { get: async () => sdk, getInfo: async () => ({ id: 'uXjVO=' }) } })
  vi.stubGlobal('document', { createElement: () => ({ download: '', click() { fileName = this.download } }) })
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((file = b as Blob), 'blob:test'))
  vi.spyOn(console, 'log').mockImplementation(() => {})

  await (0, eval)(code)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()

  expect(fileName).toBe('miro-uXjVO.json')
  const dump = JSON.parse(await file!.text())
  expect(dump.items.map((i: { id: string }) => i.id)).toEqual(['f', 'img', 'name', 'note', 'broken']) // tag left out
  expect(dump.images).toEqual({ img: 'data:image/png;base64,AAAA' }) // the unreadable picture is skipped, not fatal
  expect(dump.items[1].data.url).toBeUndefined() // picture bytes are not duplicated inside the item
  expect(dump.connectors[0]).toMatchObject({
    startItem: { id: 'note', position: { x: '100%', y: '50%' } }, // snapTo: 'right'
    endItem: { id: 'img', position: { x: '0%', y: '50%' } },
  })

  const { skeletons, candidates, report } = convertMiro(dump.items, dump.connectors, { img: 'hash1' })
  const get = (id: string) => skeletons.find((s) => 'id' in s && s.id === `miro-${id}`) as Record<string, any>
  expect(get('img')).toMatchObject({ type: 'image', x: 750, y: 800, fileId: 'hash1' }) // frame-relative, as with the REST export
  expect(get('note')).toMatchObject({ backgroundColor: '#ea94bb' })
  expect(get('c1')).toMatchObject({ type: 'arrow', x: 100, y: 0, label: { text: 'knows' } })
  expect(candidates).toEqual([{ imageId: 'img', textId: 'name', name: 'Elara' }])
  expect(report).toMatchObject({ image: 2, placeholder: 1, connector: 1 })
})
