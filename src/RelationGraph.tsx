import { layoutGraph } from './graph'
import { useAssetUrl, useCampaign } from './store'
import { type Campaign, displayName, live } from './types'

type Props = { dimensionId: string; onPick: (variantId: string) => void; onClose: () => void }
const R = 34 // portrait radius

/** The relationships of one dimension as a scheme: only characters that have any, none of the board's other pictures. */
export function RelationGraph({ dimensionId, onPick, onClose }: Props) {
  const c = useCampaign()
  const alive = (id: string) => !!c.variants[id] && !c.variants[id].deleted && !c.dimensions[c.variants[id].dimensionId]?.deleted
  const here = (id: string) => c.variants[id]?.dimensionId === dimensionId
  const edges = live(c.relationships).filter((r) => alive(r.fromId) && alive(r.toId) && (here(r.fromId) || here(r.toId)))
  const groups = layoutGraph(edges.map((r) => ({ from: r.fromId, to: r.toId })))
  const shown = new Set(edges.flatMap((r) => [r.fromId, r.toId]))
  const alone = live(c.variants).filter((v) => here(v.id) && !shown.has(v.id)).length

  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal graph" role="dialog" aria-label="Схема зв'язків">
        <div className="row">
          <h2 className="grow">Зв'язки у вимірі «{c.dimensions[dimensionId]?.name}»</h2>
          <button onClick={onClose}>Закрити</button>
        </div>
        <p className="hint">
          {groups.length
            ? 'Стрілка веде від персонажа, у профілі якого записано зв\'язок. Клацніть персонажа, щоб перейти до нього на дошці.'
            : 'У цьому вимірі ще немає зв\'язків. Додайте їх у профілі персонажа, у розділі «Зв\'язки».'}
          {alone > 0 && ` Персонажів без зв'язків: ${alone} (їх тут не показано).`}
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
            const mine = edges.filter((r) => g.at[r.fromId])
            return (
              <svg key={n} width={g.w} height={g.h + 30} viewBox={`0 0 ${g.w} ${g.h + 30}`}>
                {mine.map((r) => {
                  const p = g.at[r.fromId], q = g.at[r.toId]
                  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1
                  const ux = (q.x - p.x) / len, uy = (q.y - p.y) / len
                  // Several relationships between the same two characters fan out instead of covering each other.
                  const same = mine.filter((o) => (o.fromId === r.fromId && o.toId === r.toId) || (o.fromId === r.toId && o.toId === r.fromId))
                  const side = r.fromId < r.toId ? 1 : -1 // keeps the fan the same whichever way a line points
                  const bend = (same.indexOf(r) - (same.length - 1) / 2) * 56 * side
                  const mx = (p.x + q.x) / 2 - uy * bend * side, my = (p.y + q.y) / 2 + ux * bend * side
                  const a = { x: p.x + ux * (R + 4), y: p.y + uy * (R + 4) }, z = { x: q.x - ux * (R + 6), y: q.y - uy * (R + 6) }
                  return (
                    <g key={r.id} className="edge">
                      <path d={`M${a.x} ${a.y} Q${mx} ${my} ${z.x} ${z.y}`} markerEnd="url(#rel-arrow)" />
                      {/* long labels are cut on the scheme; hovering shows the whole text */}
                      <text x={(a.x + 2 * mx + z.x) / 4} y={(a.y + 2 * my + z.y) / 4} dy="4">
                        <title>{r.label}</title>
                        {r.label.length > 26 ? r.label.slice(0, 25) + '…' : r.label}
                      </text>
                    </g>
                  )
                })}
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
