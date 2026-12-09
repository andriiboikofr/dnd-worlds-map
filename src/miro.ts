import type { convertToExcalidrawElements } from '@excalidraw/excalidraw'

// Turns a Miro board dump (scripts/miro-export.mjs) into Excalidraw "skeleton" elements.
// Pure data in, data out: no browser or Excalidraw runtime needed, so it is unit-tested.

export type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number]

type Any = Record<string, any>
export type MiroItem = {
  id: string
  type: string
  data?: Any
  style?: Any
  position?: { x: number; y: number; relativeTo?: string }
  geometry?: { width?: number; height?: number; rotation?: number }
  parent?: { id: string } | null
  createdAt?: string
}
export type MiroConnector = {
  id: string
  startItem?: { id: string; position?: { x: string; y: string } }
  endItem?: { id: string; position?: { x: string; y: string } }
  captions?: { content?: string }[]
  style?: Any
}

export type Candidate = { imageId: string; textId: string; name: string }
/** Arrow ends by Miro id, so arrows can be attached to their items after conversion. */
export type Link = { arrow: string; start: string; end: string }
type Box = { x: number; y: number; w: number; h: number; cx: number; cy: number }

const NUNITO = 6 // Excalidraw's FONT_FAMILY.Nunito
/** Miro's sticky note colours (also offered for new stickies, stickies.tsx). */
export const STICKY: Record<string, string> = {
  gray: '#f5f6f8', light_yellow: '#fff9b1', yellow: '#f5d128', orange: '#ff9d48', light_green: '#d5f692',
  green: '#c9df56', dark_green: '#93d275', cyan: '#67c6c0', light_pink: '#ffcee0', pink: '#ea94bb',
  violet: '#c6a2d2', red: '#f0939d', light_blue: '#a6ccf5', blue: '#6cd8fa', dark_blue: '#9eaaff', black: '#1a1a1a',
}

/** Miro stores text as simple HTML. */
export const plain = (html: unknown): string =>
  String(html ?? '')
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** Miro shrinks a sticky's text until it fits; pick the size that roughly fills the note the same way. */
export const stickyFont = (text: string, b: { w: number; h: number }) =>
  Math.max(4, Math.min(Math.round(b.w / 7), Math.floor(Math.sqrt((b.w * b.h * 0.6) / (0.7 * Math.max(text.length, 1))))))

const isNameLike = (text: string) => !!text && text.length <= 60 && !text.includes('\n')

export function convertMiro(items: MiroItem[], connectors: MiroConnector[], fileIds: Record<string, string>) {
  const byId = new Map(items.map((i) => [i.id, i]))
  const report: Record<string, number> = {}
  const count = (k: string) => (report[k] = (report[k] ?? 0) + 1)

  const boxes = new Map<string, Box>()
  const box = (i: MiroItem): Box => {
    const known = boxes.get(i.id)
    if (known) return known
    const fontSize = Number(i.style?.fontSize) || 14
    const w = i.geometry?.width ?? 100
    const h = i.geometry?.height ?? (i.type === 'text' ? plain(i.data?.content).split('\n').length * fontSize * 1.25 : w)
    // Miro gives the centre of an item; inside a frame it is measured from the frame's top-left corner.
    let cx = i.position?.x ?? 0, cy = i.position?.y ?? 0
    const rel = i.position?.relativeTo
    const parent = rel?.startsWith('parent_') && i.parent ? byId.get(i.parent.id) : undefined
    if (parent) {
      const p = box(parent)
      cx += rel === 'parent_center' ? p.cx : p.x
      cy += rel === 'parent_center' ? p.cy : p.y
    }
    const b = { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy }
    boxes.set(i.id, b)
    return b
  }

  const skeletons: Skeleton[] = []
  const frames: Skeleton[] = []
  // Miro's API does not expose stacking order: put big things (maps, backgrounds) underneath small ones.
  const ordered = [...items].sort((a, b) => box(b).w * box(b).h - box(a).w * box(a).h)

  for (const i of ordered) {
    const b = box(i)
    const s = i.style ?? {}
    const base = {
      id: `miro-${i.id}`, x: b.x, y: b.y, width: b.w, height: b.h, roughness: 0,
      angle: (((i.geometry?.rotation ?? 0) * Math.PI) / 180) as never,
      // when it was made in Miro (0: not known), so the board can tell which picture came first
      customData: { miroId: i.id, created: Date.parse(i.createdAt ?? '') || 0 },
    }
    const text = plain(i.data?.content ?? i.data?.title)
    const fontSize = Number(s.fontSize) || 14
    const label = (t: string, size = fontSize, more: Any = {}) =>
      t ? { label: { text: t, fontSize: size, fontFamily: NUNITO, strokeColor: s.color ?? '#1e1e1e', ...more } } : {}
    const fill = !s.fillColor || Number(s.fillOpacity) === 0 ? 'transparent' : s.fillColor
    const placeholder = (what: string) => {
      count('placeholder')
      skeletons.push({ ...base, type: 'rectangle', strokeStyle: 'dashed', strokeColor: '#868e96', backgroundColor: '#f1f3f5', fillStyle: 'solid', ...label(what, 14) } as Skeleton)
    }
    count(i.type)

    switch (i.type) {
      case 'frame':
        frames.push({
          ...base, type: 'frame', name: plain(i.data?.title) || undefined,
          children: items.filter((c) => c.parent?.id === i.id).map((c) => `miro-${c.id}`),
        } as Skeleton)
        break
      case 'image':
        if (fileIds[i.id]) skeletons.push({ ...base, type: 'image', fileId: fileIds[i.id] as never, status: 'saved' })
        else placeholder(`[зображення відсутнє] ${plain(i.data?.title)}`)
        break
      case 'text':
        if (!text) break
        if (isNameLike(text)) {
          skeletons.push({ ...base, type: 'text', text, fontSize, fontFamily: NUNITO, strokeColor: s.color ?? '#1e1e1e' } as Skeleton)
        } else {
          // Long text goes in an invisible box so it wraps at the width it had in Miro.
          skeletons.push({
            ...base, type: 'rectangle', strokeColor: 'transparent', backgroundColor: fill, fillStyle: 'solid',
            ...label(text, fontSize, { textAlign: s.textAlign ?? 'left', verticalAlign: 'top' }),
          } as Skeleton)
        }
        break
      case 'sticky_note':
        skeletons.push({
          ...base, type: 'rectangle', strokeColor: 'transparent', fillStyle: 'solid',
          backgroundColor: STICKY[s.fillColor] ?? STICKY.light_yellow,
          ...label(text, stickyFont(text, b)),
        } as Skeleton)
        break
      case 'shape': {
        const kind = i.data?.shape ?? 'rectangle'
        skeletons.push({
          ...base,
          type: /circle|oval/.test(kind) ? 'ellipse' : kind === 'rhombus' ? 'diamond' : 'rectangle',
          roundness: kind === 'round_rectangle' ? { type: 3 } : null,
          backgroundColor: fill, fillStyle: 'solid',
          strokeColor: Number(s.borderOpacity) === 0 ? 'transparent' : (s.borderColor ?? '#1e1e1e'),
          strokeWidth: Math.min(4, Math.max(1, Number(s.borderWidth) || 2)),
          ...label(text),
        } as Skeleton)
        break
      }
      case 'card':
      case 'app_card':
        skeletons.push({
          ...base, type: 'rectangle', backgroundColor: '#ffffff', fillStyle: 'solid', strokeColor: s.cardTheme ?? s.fillColor ?? '#2d9bf0',
          ...label([plain(i.data?.title), plain(i.data?.description)].filter(Boolean).join('\n'), 14, { textAlign: 'left', verticalAlign: 'top' }),
        } as Skeleton)
        break
      case 'curve':
        // A pen drawing: Miro gives its box but not its line, so there is nothing to draw. Counted in the report.
        break
      case 'unsupported':
        // Miro's own name for what its SDK cannot read at all, such as a document placed on the board.
        placeholder('[документ або інший елемент Miro, який не експортується]')
        break
      default:
        // Nothing vanishes silently: unsupported items become a labelled box.
        placeholder(`[Miro ${i.type}] ${plain(i.data?.title ?? i.data?.url ?? '')}`)
    }
  }

  const links: Link[] = []
  for (const cn of connectors) {
    const a = cn.startItem && byId.get(cn.startItem.id), z = cn.endItem && byId.get(cn.endItem.id)
    if (!a || !z) {
      count('loose_connector')
      continue
    }
    count('connector')
    const p = anchor(box(a), cn.startItem!.position, box(z))
    const q = anchor(box(z), cn.endItem!.position, box(a))
    const cap = (c: unknown, fallback: string | null) => (c === undefined ? fallback : c === 'none' ? null : 'arrow')
    const caption = plain(cn.captions?.[0]?.content)
    links.push({ arrow: cn.id, start: a.id, end: z.id })
    skeletons.push({
      type: 'arrow', id: `miro-${cn.id}`, x: p.x, y: p.y, width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y),
      points: [[0, 0], [q.x - p.x, q.y - p.y]] as never,
      strokeColor: cn.style?.strokeColor ?? '#1e1e1e', roughness: 0,
      strokeStyle: cn.style?.strokeStyle === 'dashed' ? 'dashed' : cn.style?.strokeStyle === 'dotted' ? 'dotted' : 'solid',
      startArrowhead: cap(cn.style?.startStrokeCap, null) as never,
      endArrowhead: cap(cn.style?.endStrokeCap, 'arrow') as never,
      customData: { miroId: cn.id },
      ...(caption ? { label: { text: caption, fontSize: 14, fontFamily: NUNITO } } : {}),
    } as Skeleton)
  }

  return { skeletons: [...skeletons, ...frames], links, report, candidates: findCharacters(items, box) }
}

/** Where a connector touches an item: Miro's stated point, else the edge facing the other item. */
function anchor(b: Box, pos: { x: string; y: string } | undefined, other: Box) {
  if (pos) return { x: b.x + (parseFloat(pos.x) / 100) * b.w, y: b.y + (parseFloat(pos.y) / 100) * b.h }
  const dx = other.cx - b.cx, dy = other.cy - b.cy
  const t = Math.min(1, 0.5 / Math.max(Math.abs(dx) / b.w, Math.abs(dy) / b.h, 1e-9))
  return { x: b.cx + dx * t, y: b.cy + dy * t }
}

/** "Image with a name text": pair each image with the closest short text sitting under it. */
function findCharacters(items: MiroItem[], box: (i: MiroItem) => Box): Candidate[] {
  const texts = items.filter((i) => i.type === 'text').map((i) => ({ i, name: plain(i.data?.content) })).filter((t) => isNameLike(t.name))
  const pairs: { d: number; imageId: string; textId: string; name: string }[] = []
  for (const im of items.filter((i) => i.type === 'image')) {
    const b = box(im)
    for (const t of texts) {
      const tb = box(t.i)
      const dx = Math.abs(tb.cx - b.cx)
      const dy = tb.cy - (b.y + b.h) // how far the text's centre is below the image's bottom edge
      if (dx <= b.w * 0.6 && dy >= -b.h * 0.35 && dy <= Math.max(b.h * 0.5, 60))
        pairs.push({ d: Math.hypot(dx, dy), imageId: im.id, textId: t.i.id, name: t.name })
    }
  }
  const used = new Set<string>()
  return pairs.sort((a, b) => a.d - b.d).flatMap(({ imageId, textId, name }) => {
    if (used.has(imageId) || used.has(textId)) return []
    used.add(imageId).add(textId)
    return [{ imageId, textId, name }]
  })
}

type Bindable = { id: string; type: string; customData?: Any; boundElements?: readonly { id: string; type: string }[] | null; startBinding?: unknown; endBinding?: unknown }

/**
 * Excalidraw's converter only attaches arrows to boxes. Attach the remaining ends
 * (to images and texts) so arrows between portraits follow them when moved.
 */
export function bindLoose<T extends Bindable>(elements: T[], links: Link[]): T[] {
  const byMiro = new Map(elements.filter((e) => e.customData?.miroId).map((e) => [e.customData!.miroId as string, e]))
  const patch = new Map<string, Any>()
  const edit = (e: T) => patch.get(e.id) ?? patch.set(e.id, { ...e }).get(e.id)!
  for (const l of links) {
    const arrow = byMiro.get(l.arrow)
    if (!arrow) continue
    for (const [side, miroId] of [['startBinding', l.start], ['endBinding', l.end]] as const) {
      const target = byMiro.get(miroId)
      if (!target || arrow[side] || target.type === 'frame') continue
      edit(arrow)[side] = { elementId: target.id, focus: 0, gap: 4 }
      const t = edit(target)
      t.boundElements = [...(t.boundElements ?? []).filter((b: { id: string }) => b.id !== arrow.id), { id: arrow.id, type: 'arrow' }]
    }
  }
  return elements.map((e) => (patch.get(e.id) as T) ?? e)
}
