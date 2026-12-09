// Every record carries `updated` (ms) so two laptops can merge: the later edit wins.
// Nothing is ever removed, only marked `deleted`, so a deletion also survives a merge.
export type Rec = { id: string; updated: number; deleted?: boolean }

export type Field = { label: string; value: string }
export type Profile = { description: string; tags: string[]; fields: Field[]; portrait?: string }

export type Dimension = Rec & { name: string; created: number }
/** The general character: the entity that exists across dimensions. */
export type Character = Rec & Profile & { name: string }
/** One dimension's version of a character. `name` overrides the general name when set. */
export type Variant = Rec & Profile & { characterId: string; dimensionId: string; name?: string }
/** `targetId` is a Character id (about all dimensions), a Variant id (about one), or `el:<element id>` (an object on a board). */
export type Comment = Rec & { targetId: string; author: string; text: string; created: number }
/**
 * Between two Variants (one dimension's versions); old records may hold Character ids.
 * `type` gives it a fixed look on the scheme; `parent` points from the parent to the child.
 * Without a type, `label` is the kind itself (one the players made up); with one, an optional note.
 */
export type Relationship = Rec & { fromId: string; toId: string; label: string; type?: RelType }
export type RelType = 'parent' | 'partner' | 'sibling' | 'friend' | 'enemy'
export const REL_TYPES: Record<RelType, { name: string; symbol: string }> = {
  parent: { name: 'батьки й діти', symbol: '' },
  partner: { name: 'романтичні партнери_ки', symbol: '♥' },
  sibling: { name: 'брати й сестри', symbol: '' },
  friend: { name: 'друзі й подруги', symbol: '🤝' },
  enemy: { name: 'вороги_ині', symbol: '⚔' },
}

export type Campaign = {
  dimensions: Record<string, Dimension>
  characters: Record<string, Character>
  variants: Record<string, Variant>
  comments: Record<string, Comment>
  relationships: Record<string, Relationship>
}

export const TABLES = ['dimensions', 'characters', 'variants', 'comments', 'relationships'] as const

export const emptyCampaign = (): Campaign => ({
  dimensions: {},
  characters: {},
  variants: {},
  comments: {},
  relationships: {},
})

export const live = <T extends Rec>(table: Record<string, T>): T[] =>
  Object.values(table).filter((r) => !r.deleted)

export const displayName = (c: Campaign, v: Variant): string =>
  v.name || c.characters[v.characterId]?.name || '?'

/**
 * A name as search compares it: case, apostrophes, ї/є/ґ and doubled letters don't count,
 * so «Касандра» finds «Кассандра» and «Кіра» finds «Кїра».
 */
export const searchForm = (s: string) =>
  s.toLowerCase().replace(/['ʼ’`]/g, '').replace(/ї/g, 'і').replace(/є/g, 'е').replace(/ґ/g, 'г').replace(/(.)\1+/g, '$1').trim()
