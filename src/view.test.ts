import { expect, test } from 'vitest'
import { READABLE_ZOOM, readableView } from './view'

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

test('readableView: fits what fits, never zooms out into an unreadable overview', () => {
  const screen = { width: 1000, height: 800 }
  // a picture with its name: centred, not blown up beyond 100%
  const small = readableView(screen, [box(100, 100, 200, 300), box(120, 420, 160, 30)])
  expect(small.zoom.value).toBe(1)
  expect((200 + small.scrollX) * 1).toBe(500) // centre of the items lands mid-screen
  // a whole board: readable zoom, starting at its top-left corner instead
  const huge = readableView(screen, [box(-15000, -17000, 100, 100), box(25000, 14000, 100, 100)])
  expect(huge.zoom.value).toBe(READABLE_ZOOM)
  expect((-15000 + huge.scrollX) * READABLE_ZOOM).toBeCloseTo(60)
})
