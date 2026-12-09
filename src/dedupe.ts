import { type Campaign, type Character, type Rec, live } from './types'

// Two general characters with the same name are the same person: a name is how the app finds a
// character (resolveVariant in characters.ts). Doubles appear when two laptops, or an imported zip,
// each made one. Every such group is folded into the one with the smallest id, so all laptops
// make the same choice and their syncs agree.

export type Fix = [table: keyof Campaign, rec: Rec & Record<string, unknown>]

/** The record changes that merge same-named general characters; none when there are no doubles. */
export function mergeSameNames(c: Campaign): Fix[] {
  const groups = new Map<string, Character[]>()
  for (const ch of live(c.characters)) {
    const key = ch.name.trim().toLowerCase()
    if (key) groups.set(key, [...(groups.get(key) ?? []), ch])
  }
  const out: Fix[] = []
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const [keep, ...rest] = [...list].sort((a, b) => (a.id < b.id ? -1 : 1))
    let merged: Character = keep
    const taken = new Set(live(c.variants).filter((v) => v.characterId === keep.id).map((v) => v.dimensionId))
    for (const other of rest) {
      const versions = Object.values(c.variants).filter((v) => v.characterId === other.id)
      // shortcut: both already have a version in the same dimension: left apart, since merging those
      // would mean relinking that board's pictures; fold by hand (unlink one) if it ever happens.
      if (versions.some((v) => !v.deleted && taken.has(v.dimensionId))) continue
      for (const v of versions) {
        if (!v.deleted) taken.add(v.dimensionId)
        out.push(['variants', { ...v, characterId: keep.id }])
      }
      for (const k of Object.values(c.comments)) if (k.targetId === other.id) out.push(['comments', { ...k, targetId: keep.id }])
      for (const r of Object.values(c.relationships)) {
        if (r.fromId === other.id || r.toId === other.id) {
          out.push(['relationships', { ...r, fromId: r.fromId === other.id ? keep.id : r.fromId, toId: r.toId === other.id ? keep.id : r.toId }])
        }
      }
      // nothing written about either is lost
      merged = {
        ...merged,
        portrait: merged.portrait ?? other.portrait,
        description: [...new Set([merged.description, other.description].map((d) => d.trim()).filter(Boolean))].join('\n\n'),
        tags: [...new Set([...merged.tags, ...other.tags])],
        fields: [...merged.fields, ...other.fields.filter((f) => !merged.fields.some((m) => m.label === f.label && m.value === f.value))],
      }
      out.push(['characters', { ...other, deleted: true }])
    }
    if (merged !== keep) out.push(['characters', merged])
  }
  return out
}
