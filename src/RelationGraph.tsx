import { type Edge, layoutGraph, relKind } from './graph'
import { useAssetUrl, useCampaign } from './store'
import { type Campaign, REL_TYPES, displayName, live } from './types'

type Props = { dimensionId: string; onPick: (variantId: string) => void; onClose: () => void }
const R = 34 // portrait radius

/** The relationships of one dimension as a scheme: only characters that have any, none of the board's other pictures. */
export function RelationGraph({ dimensionId, onPick, onClose }: Props) {
  const c = useCampaign()
  const alive = (id: string) => !!c.variants[id] && !c.variants[id].deleted && !c.dimensions[c.variants[id].dimensionId]?.deleted
  const here = (id: string) => c.variants[id]?.dimensionId === dimensionId
  const rels = live(c.relationships).filter((r) => alive(r.fromId) && alive(r.toId) && (here(r.fromId) || here(r.toId)))
  const labels = Object.fromEntries(rels.map((r) => [r.id, r.label]))
  const edges = rels.map(relKind)
  const groups = layoutGraph(edges)
  const shown = new Set(edges.flatMap((e) => [e.from, e.to]))
  const alone = live(c.variants).filter((v) => here(v.id) && !shown.has(v.id)).length

  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal graph" role="dialog" aria-label="Схема зв'язків">
        <div className="row">
          <h2 className="grow">Зв'язки у вимірі «{c.dimensions[dimensionId]?.name}»</h2>
          <button onClick={onClose}>Закрити</button>
        </div>
        {groups.length > 0 && (
          <p className="legend">
            <span className="k-parent">┬ батьки й діти</span> <span className="k-partner">♥ партнери_ки</span>{' '}
            <span className="k-sibling">┌┐ брати й сестри</span> <span className="k-friend">🤝 друзі й подруги</span>{' '}
            <span className="k-enemy">⚔ вороги_ині</span> <span>→ інше</span>
          </p>
        )}
        <p className="hint">
          {groups.length
            ? 'Клацніть персонажа_ку, щоб перейти до нього_неї на дошці.'
            : 'У цьому вимірі ще немає зв\'язків. Додайте їх у профілі персонажа_ки, у розділі «Зв\'язки».'}
          {alone > 0 && ` Персонажів_ок без зв'язків: ${alone} (їх тут не показано).`}
        </p>
        {/* shared by every group below */}
        <svg width="0" height="0" aria-hidden="true">
          <defs>
            <marker id="rel-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 10 5 0 10z" fill="context-stroke" />
            </marker>
            <clipPath id="rel-round" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5" /></clipPath>
          </defs>
        </svg>
        <div className="groups">
          {groups.map((g, n) => {
            const mine = edges.filter((e) => g.at[e.from])
            return (
              <svg key={n} width={g.w} height={g.h} viewBox={`0 0 ${g.w} ${g.h}`}>
                {mine.map((e) => <Line key={e.id} e={e} g={g} mine={mine} label={labels[e.id]} />)}
                {Object.entries(g.at).map(([id, at]) => (
                  <Person key={id} c={c} id={id} at={at} elsewhere={!here(id)} onPick={() => onPick(id)} />
                ))}
              </svg>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** One relationship, drawn the way its kind is drawn everywhere on the scheme. */
function Line({ e, g, mine, label }: { e: Edge; g: { at: Record<string, { x: number; y: number }> }; mine: Edge[]; label: string }) {
  const p = g.at[e.from], q = g.at[e.to]
  const text = label || (e.type ? '' : '?')
  const title = <title>{e.type ? `${REL_TYPES[e.type].name}${label ? `: ${label}` : ''}` : label}</title>
  const caption = (x: number, y: number) => text && (
    <text x={x} y={y}>{text.length > 26 ? text.slice(0, 25) + '…' : text}</text>
  )

  if (e.type === 'parent' && q.y > p.y) {
    // family-tree elbow: down from under the parent's name, across, down onto the child
    const bar = q.y - R - 26
    return (
      <g className="edge k-parent">{title}
        <path d={`M${p.x} ${p.y + R + 36} V${bar} H${q.x} V${q.y - R - 4}`} />
        {caption((p.x + q.x) / 2, bar - 6)}
      </g>
    )
  }
  if (e.type === 'sibling' && q.y === p.y) {
    // a bracket over the two heads
    const top = p.y - R - 22
    return (
      <g className="edge k-sibling">{title}
        <path d={`M${p.x} ${p.y - R - 4} V${top} H${q.x} V${q.y - R - 4}`} />
        {caption((p.x + q.x) / 2, top - 6)}
      </g>
    )
  }

  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
  const ux = (q.x - p.x) / len, uy = (q.y - p.y) / len
  // Several plain relationships between the same two people fan out; on a row, a long line arcs over the people between.
  const same = mine.filter((o) => (o.from === e.from && o.to === e.to) || (o.from === e.to && o.to === e.from))
  const side = e.from < e.to ? 1 : -1
  let bend = (same.indexOf(e) - (same.length - 1) / 2) * 56
  if (p.y === q.y && Math.abs(q.x - p.x) > 260) bend += (Math.abs(q.x - p.x) / 4) * (q.x > p.x ? 1 : -1)
  const mx = (p.x + q.x) / 2 + uy * bend * side, my = (p.y + q.y) / 2 - ux * bend * side
  const a = { x: p.x + ux * (R + 4), y: p.y + uy * (R + 4) }, z = { x: q.x - ux * (R + 6), y: q.y - uy * (R + 6) }
  const cx = (a.x + 2 * mx + z.x) / 4, cy = (a.y + 2 * my + z.y) / 4
  const symbol = e.type ? REL_TYPES[e.type].symbol : ''
  return (
    <g className={`edge k-${e.type ?? 'other'}`}>{title}
      <path d={`M${a.x} ${a.y} Q${mx} ${my} ${z.x} ${z.y}`} markerEnd={e.type ? undefined : 'url(#rel-arrow)'} />
      {symbol && <text className="symbol" x={cx} y={cy + 6}>{symbol}</text>}
      {caption(cx, symbol ? cy + 26 : cy + 4)}
    </g>
  )
}

function Person({ c, id, at, elsewhere, onPick }: { c: Campaign; id: string; at: { x: number; y: number }; elsewhere: boolean; onPick: () => void }) {
  const v = c.variants[id]
  const name = displayName(c, v)
  const url = useAssetUrl(v.portrait ?? c.characters[v.characterId]?.portrait)
  return (
    <g className="person" role="button" tabIndex={0} aria-label={name} onClick={onPick} onKeyDown={(e) => e.key === 'Enter' && onPick()}>
      <circle cx={at.x} cy={at.y} r={R} />
      {url
        ? <image href={url} x={at.x - R} y={at.y - R} width={2 * R} height={2 * R} preserveAspectRatio="xMidYMid slice" clipPath="url(#rel-round)" />
        : <text className="initial" x={at.x} y={at.y} dy="8">{name[0]}</text>}
      <text x={at.x} y={at.y + R + 16}>{name}</text>
      {elsewhere && <text className="where" x={at.x} y={at.y + R + 30}>{c.dimensions[v.dimensionId]?.name}</text>}
    </g>
  )
}
