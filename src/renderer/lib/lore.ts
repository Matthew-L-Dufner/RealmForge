/**
 * Lore reactions: which reactions come up when the party meets a world entry (in combat, near it
 * on the map, at its shop, on its page during a live session, as a quest moves on) or a character
 * casts a spell near it. Pure: the stores gather who is present and record the matches.
 */
import type {
  Attitude,
  CharacterRecord,
  LoreAlertRecord,
  LoreContext,
  LoreReactionRecord,
  LootItemRecord,
  PinRecord,
  ReactionSourceKind,
  ReactionTrigger,
  TrackerRecord,
  WikiPageRecord,
  CreatureRecord
} from '@shared/domain'
import type { SrdSpell } from '@shared/compendium'
import { docToPlainText } from '@shared/richtext'

/* --------------------------------- text --------------------------------- */

export const TRIGGER_LABELS: Record<ReactionTrigger, { label: string; hint: string }> = {
  character: { label: 'A player character', hint: 'One PC, by name' },
  item: { label: 'An item', hint: 'Carried by a PC or in the party stash, e.g. Holy symbol of Bane' },
  spell: { label: 'A spell', hint: 'When it is cast nearby, e.g. Animate Dead' },
  school: { label: 'A school of magic', hint: 'When a spell of it is cast nearby, e.g. Necromancy' },
  damage: { label: 'A damage type', hint: 'When a spell that deals it is cast nearby, e.g. fire' },
  class: { label: 'A class', hint: 'e.g. Paladin, Warlock' },
  species: { label: 'A species', hint: 'e.g. Elf, Tiefling' },
  trait: { label: 'A trait or background', hint: 'Found in a PC’s name, classes, species or notes, e.g. Acolyte, Zhentarim' }
}

export const ATTITUDE_LABELS: Record<Attitude, string> = {
  friendly: 'Friendly',
  wary: 'Wary',
  hostile: 'Hostile',
  afraid: 'Afraid',
  curious: 'Curious',
  other: 'Reacts'
}

export const CONTEXT_LABELS: Record<LoreContext, string> = {
  combat: 'Combat',
  cast: 'Spell cast',
  map: 'On the map',
  shop: 'At the shop',
  quest: 'Quest'
}

/** Reactions to magic fire when a spell is cast near the source, not when the party just meets it. */
export const CAST_TRIGGERS: readonly ReactionTrigger[] = ['spell', 'school', 'damage']

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether `text` mentions `needle` as whole words (case and accents ignored). */
export function mentions(text: string, needle: string): boolean {
  const n = fold(needle)
  if (!n) return false
  return new RegExp(`(^|[^a-z0-9])${escapeRe(n)}($|[^a-z0-9])`).test(fold(text))
}

/** A short line for lists: "Hostile to the class Paladin". */
export function describeReaction(r: Pick<LoreReactionRecord, 'trigger' | 'target' | 'attitude'>, characterName?: string): string {
  const who = ATTITUDE_LABELS[r.attitude]
  const to = r.attitude === 'curious' ? 'about' : r.attitude === 'afraid' || r.attitude === 'wary' ? 'of' : 'to'
  switch (r.trigger) {
    case 'character':
      return `${who} ${to} ${characterName ?? (r.target || 'a player character')}`
    case 'item':
      return `${who} ${to} ${r.target}`
    case 'spell':
      return `${who} ${to} the spell ${r.target}`
    case 'school':
      return `${who} ${to} ${r.target} magic`
    case 'damage':
      return `${who} ${to} ${r.target.toLowerCase()} magic`
    case 'class':
      return `${who} ${to} ${plural(r.target)}`
    case 'species':
      return `${who} ${to} ${plural(r.target)}`
    case 'trait':
      return `${who} ${to} ${r.target}`
  }
}

function plural(word: string): string {
  const w = word.trim()
  if (!w || /s$/i.test(w)) return w
  if (/^(dwarf|elf|half-elf|wood elf|high elf|dark elf)$/i.test(w)) return w.replace(/f$/i, 'ves')
  if (/^(human|half-orc|orc|gnome|halfling|tiefling|dragonborn|goliath|aasimar|genasi)$/i.test(w) || /[a-z]$/i.test(w)) return `${w}s`
  return w
}

/* --------------------------------- spells -------------------------------- */

export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'] as const

/** 3.5e energy names that mean the same as a 5e damage type. */
const SAME_DAMAGE: Record<string, string> = { electricity: 'lightning', sonic: 'thunder', 'negative energy': 'necrotic', 'positive energy': 'radiant' }

export interface SpellTags {
  school: string
  /** Damage types and 3.5e descriptors, lower case ("fire", "evil", "mind-affecting"). */
  kinds: string[]
}

/** School and damage types of a spell (from its text; 3.5e descriptors such as [Fire] too). */
export function spellTags(spell: Pick<SrdSpell, 'school' | 'desc' | 'higherLevel'> & Partial<Pick<SrdSpell, 'schoolText'>>): SpellTags {
  const kinds = new Set<string>()
  const text = `${spell.desc}\n${spell.higherLevel}`.toLowerCase()
  // "8d6 fire damage"; not "resistance to fire damage" or "immune to cold and fire damage".
  for (const t of DAMAGE_TYPES) {
    for (const m of text.matchAll(new RegExp(`\\b${t}\\s+damage`, 'g'))) {
      const before = text.slice(Math.max(0, m.index - 60), m.index)
      if (/(resistan|immun|vulnerab)\w*\s+to\s+(?:[a-z]+(?:,\s*|\s+or\s+|\s+and\s+|,\s+or\s+|,\s+and\s+))*$/.test(before)) continue
      kinds.add(t)
      break
    }
  }
  for (const m of (spell.schoolText ?? '').matchAll(/\[([^\]]+)\]/g)) {
    for (const d of m[1]!.split(/,\s*/)) {
      const k = d.trim().toLowerCase()
      if (!k) continue
      kinds.add(k)
      if (SAME_DAMAGE[k]) kinds.add(SAME_DAMAGE[k])
    }
  }
  return { school: spell.school, kinds: [...kinds] }
}

/** A spell being cast: its name and compendium entry (a homebrew spell page in the same shape; null for a spell typed by name). */
export interface CastSpell {
  name: string
  ref: string | null
  srd: SrdSpell | null
}

function damageMatches(tags: SpellTags | null, target: string): boolean {
  if (!tags) return false
  const t = fold(target).replace(/\s+damage$/, '')
  const same = SAME_DAMAGE[t]
  return tags.kinds.some((k) => k === t || (same !== undefined && k === same))
}

/* ------------------------------- matching ------------------------------- */

export interface LoreSourceRef {
  kind: ReactionSourceKind
  id: string
}

export interface LoreMatch {
  reaction: LoreReactionRecord
  /** null = the party as a whole (an item in the stash, a quest moving on). */
  characterId: string | null
  detail: string
}

export interface LoreParty {
  characters: CharacterRecord[]
  loot: LootItemRecord[]
}

const isSource = (r: LoreReactionRecord, sources: LoreSourceRef[]) => sources.some((s) => s.kind === r.sourceKind && s.id === r.sourceId)

function notesOf(c: CharacterRecord): string {
  try {
    return docToPlainText(c.notes)
  } catch {
    return ''
  }
}

function itemMatch(r: LoreReactionRecord, item: LootItemRecord): boolean {
  if (r.targetRef && item.wikiId === r.targetRef) return true
  return !!r.target && (mentions(item.name, r.target) || fold(item.name) === fold(r.target))
}

/**
 * What comes up when the party meets the sources: reactions to a PC, the items they (or the stash)
 * carry, their class, species and traits. `characters` are those present (the whole party unless
 * a combat says otherwise); the stash counts whenever the party is there.
 */
export function meetMatches(reactions: LoreReactionRecord[], sources: LoreSourceRef[], party: LoreParty): LoreMatch[] {
  const out: LoreMatch[] = []
  const present = new Set(party.characters.map((c) => c.id))
  for (const r of reactions) {
    if (r.muted || CAST_TRIGGERS.includes(r.trigger) || !isSource(r, sources)) continue
    if (r.trigger === 'item') {
      for (const c of party.characters) {
        const carried = party.loot.find((l) => l.ownerId === c.id && itemMatch(r, l))
        if (carried) out.push({ reaction: r, characterId: c.id, detail: `${c.name} carries ${carried.name}` })
        else if (r.target && mentions(notesOf(c), r.target)) out.push({ reaction: r, characterId: c.id, detail: `${c.name} has ${r.target} (notes)` })
      }
      const stash = party.loot.find((l) => l.ownerId === null && itemMatch(r, l))
      if (stash && present.size) out.push({ reaction: r, characterId: null, detail: `${stash.name} is in the party stash` })
      continue
    }
    for (const c of party.characters) {
      const hit = characterHit(r, c)
      if (hit) out.push({ reaction: r, characterId: c.id, detail: hit })
    }
  }
  return out
}

function characterHit(r: LoreReactionRecord, c: CharacterRecord): string | null {
  switch (r.trigger) {
    case 'character':
      return r.targetRef === c.id ? `${c.name} is here` : null
    case 'class':
      return mentions(c.classes, r.target) ? `${c.name} is a ${r.target}` : null
    case 'species':
      return mentions(c.species, r.target) ? `${c.name} is a ${c.species.trim() || r.target}` : null
    case 'trait': {
      const where = [c.name, c.classes, c.species].some((t) => mentions(t, r.target)) || mentions(notesOf(c), r.target)
      return where ? `${c.name}: ${r.target}` : null
    }
    default:
      return null
  }
}

/** What comes up when `caster` casts a spell near the sources (magic reactions, and reactions to the caster themself are not repeated). */
export function castMatches(reactions: LoreReactionRecord[], sources: LoreSourceRef[], caster: Pick<CharacterRecord, 'id' | 'name'> | null, spell: CastSpell): LoreMatch[] {
  const tags = spell.srd ? spellTags(spell.srd) : null
  const who = caster?.name ?? 'Someone'
  const out: LoreMatch[] = []
  for (const r of reactions) {
    if (r.muted || !CAST_TRIGGERS.includes(r.trigger) || !isSource(r, sources)) continue
    let hit = false
    if (r.trigger === 'spell') hit = (!!r.targetRef && r.targetRef === spell.ref) || (!!r.target && fold(r.target) === fold(spell.name))
    else if (r.trigger === 'school') hit = !!tags && fold(tags.school) === fold(r.target)
    else hit = damageMatches(tags, r.target)
    if (hit) out.push({ reaction: r, characterId: caster?.id ?? null, detail: `${who} cast ${spell.name}` })
  }
  return out
}

/* -------------------------------- presence ------------------------------- */

/** Feet around the party token in which pins and trackers count as met. */
export const MEET_RADIUS_FT = 60

/** Sources whose pins or tracker tokens are within `radiusPx` of the party token on its map. */
export function nearbySources(
  party: { mapId: string; x: number; y: number },
  pins: Pick<PinRecord, 'mapId' | 'x' | 'y' | 'entityKind' | 'entityId'>[],
  trackers: Pick<TrackerRecord, 'mapId' | 'x' | 'y' | 'creatureId'>[],
  radiusPx: number
): LoreSourceRef[] {
  const near = (p: { mapId: string; x: number; y: number }) => p.mapId === party.mapId && Math.hypot(p.x - party.x, p.y - party.y) <= radiusPx
  const out: LoreSourceRef[] = []
  for (const p of pins) {
    if (!near(p) || !p.entityId) continue
    if (p.entityKind === 'wiki' || p.entityKind === 'creature' || p.entityKind === 'quest') out.push({ kind: p.entityKind, id: p.entityId })
  }
  for (const t of trackers) if (t.creatureId && near(t)) out.push({ kind: 'creature', id: t.creatureId })
  return uniqueSources(out)
}

/** A shop and the NPCs named as its shopkeeper. */
export function shopSources(shop: Pick<WikiPageRecord, 'id' | 'data'>, creatures: Pick<CreatureRecord, 'id' | 'name'>[]): LoreSourceRef[] {
  const owner = shop.data.fields.owner ?? ''
  const out: LoreSourceRef[] = [{ kind: 'wiki', id: shop.id }]
  if (owner.trim()) for (const c of creatures) if (c.name.trim() && (mentions(owner, c.name) || fold(owner) === fold(c.name))) out.push({ kind: 'creature', id: c.id })
  return out
}

export function uniqueSources(list: LoreSourceRef[]): LoreSourceRef[] {
  const seen = new Set<string>()
  return list.filter((s) => {
    const k = `${s.kind}:${s.id}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/* --------------------------------- dedupe -------------------------------- */

/** Alerts repeat once per live session, or once per in-game day when no session is live. */
export function dedupeScope(liveSessionId: string | null, gameTime: number | null): string {
  return liveSessionId ? `session:${liveSessionId}` : `day:${Math.floor((gameTime ?? 0) / 1440)}`
}

export function matchKey(m: Pick<LoreMatch, 'reaction' | 'characterId' | 'detail'>, context: LoreContext): string {
  return `${m.reaction.id}|${m.characterId ?? 'party'}|${context === 'cast' ? `cast:${fold(m.detail)}` : 'meet'}`
}

/** Drops matches already alerted in this scope (and duplicates within the list); marks the rest as seen. */
export function freshMatches(matches: LoreMatch[], context: LoreContext, seen: Set<string>): LoreMatch[] {
  const out: LoreMatch[] = []
  for (const m of matches) {
    const k = matchKey(m, context)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(m)
  }
  return out
}

/** Seen keys rebuilt from earlier alerts in the same scope (after a restart). */
export function seenFromAlerts(alerts: LoreAlertRecord[], reactions: LoreReactionRecord[], scope: string, liveSessionId: string | null): Set<string> {
  const byId = new Map(reactions.map((r) => [r.id, r]))
  const seen = new Set<string>()
  for (const a of alerts) {
    const r = byId.get(a.reactionId)
    if (!r) continue
    const inScope = liveSessionId ? a.sessionId === liveSessionId : dedupeScope(null, a.gameTime) === scope
    if (inScope) seen.add(matchKey({ reaction: r, characterId: a.characterId, detail: a.detail }, a.context))
  }
  return seen
}
