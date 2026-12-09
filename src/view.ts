// Where to look when showing something on the board. Pure maths, so it is unit-tested.

type Box = { x: number; y: number; width: number; height: number }

/** Never zoom out further than this to show something: below it nobody can read the board. */
export const READABLE_ZOOM = 0.4

/**
 * The view that shows these items: all of them at up to 100% if they fit at a readable zoom;
 * otherwise their top-left part at that readable zoom (rather than a far-away overview).
 */
export function readableView(s: { width: number; height: number }, els: readonly Box[]) {
  const x1 = Math.min(...els.map((e) => e.x)), y1 = Math.min(...els.map((e) => e.y))
  const x2 = Math.max(...els.map((e) => e.x + e.width)), y2 = Math.max(...els.map((e) => e.y + e.height))
  const fit = Math.min(s.width / ((x2 - x1) * 1.2), s.height / ((y2 - y1) * 1.2), 1)
  const zoom = Math.max(fit, READABLE_ZOOM)
  // Excalidraw draws a scene point at (point + scroll) * zoom
  const scroll = zoom > fit
    ? { scrollX: 60 / zoom - x1, scrollY: 110 / zoom - y1 } // room for the toolbar above
    : { scrollX: s.width / 2 / zoom - (x1 + x2) / 2, scrollY: s.height / 2 / zoom - (y1 + y2) / 2 }
  return { zoom: { value: zoom as never }, ...scroll }
}
