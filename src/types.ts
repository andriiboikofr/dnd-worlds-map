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
/** `targetId` is a Character id (about all dimensions) or a Variant id (about one). */
export type Comment = Rec & { targetId: string; author: string; text: string; created: number }
/** Between two Variants (one dimension's versions). Old records may hold Character ids. */
export type Relationship = Rec & { fromId: string; toId: string; label: string }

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
