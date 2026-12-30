/**
 * The import review screen works on flat rows: one per bundle entry, with a kind the DM can
 * change (a "lore" guess can become an NPC), a name, an include checkbox and the body text.
 * `fromReview()` turns the rows back into a bundle, converting entries whose kind changed.
 */
import { defaultFloorName } from '@shared/floors'
import { emptyRoleplay, type WikiType } from '@shared/domain'
import { CASTER_LABELS, homebrewSpell, isOn, parseCasterProgression } from '@shared/homebrew'
import { describeParams, HOUSE_RULE_META, isAutomated, type HouseRuleKind } from '@shared/houseRules'
import { calendarSummary, type BundleCalendar } from '@shared/calendarImport'
import { formatYear } from '@shared/calendar'
import {
  emptyBundle,
  type BundleCharacter,
  type BundleEncounter,
  type BundleEvent,
  type BundleHandout,
  type BundlePicture,
  type BundleHistoryEntry,
  type BundleHouseRule,
  type BundleCreature,
  type BundleMap,
  type BundleQuest,
  type BundleReaction,
  type BundleTable,
  type BundleWikiPage,
  type ImportBundle
} from '@shared/importBundle'
import type { SpeciesOverlayDefinition } from '@shared/speciesOverlay'
import type { AnalysisNote } from './docAnalyzer'
import { ATTITUDE_LABELS, TRIGGER_LABELS } from './lore'
import { LAYER_LABEL } from './mapLayers'

export const REVIEW_KINDS = [
  'location',
  'faction',
  'lore',
  'deity',
  'shop',
  'item',
  'spell',
  'class',
  'subclass',
  'species',
  'feat',
  'recipe',
  'npc',
  'monster',
  'quest',
  'table',
  'map',
  'pc',
  'encounter',
  'event',
  'handout',
  'reaction',
  'houseRule',
  'overlay',
  'calendar',
  'history'
] as const
export type ReviewKind = (typeof REVIEW_KINDS)[number]

export const REVIEW_KIND_LABEL: Record<ReviewKind, string> = {
  location: 'Location',
  faction: 'Faction',
  lore: 'Lore',
  deity: 'Deity',
  shop: 'Shop',
  item: 'Magic item',
  spell: 'Spell',
  class: 'Class',
  subclass: 'Subclass',
  species: 'Species',
  feat: 'Feat',
  recipe: 'Recipe',
  npc: 'NPC',
  monster: 'Monster',
  quest: 'Quest',
  table: 'Random table',
  map: 'Map',
  pc: 'Player character',
  encounter: 'Encounter',
  event: 'Calendar event',
  handout: 'Handout',
  reaction: 'Lore reaction',
  houseRule: 'House rule',
  overlay: 'Species adjustment',
  calendar: 'Calendar',
  history: 'World History'
}

/** Kinds with their own structure: a row of one of these can't be switched to another kind. */
const FIXED_KINDS: readonly ReviewKind[] = ['table', 'map', 'pc', 'encounter', 'event', 'handout', 'reaction', 'houseRule', 'overlay', 'calendar', 'history']

/** An image-only map (no pins, zones or grid) can become a handout, a non-GIF image handout a map. */
function imageSwitchable(source: ReviewItem['source']): boolean {
  const { map, handout } = source
  // Phase 25: GIFs work as maps too (animated ones move); a video map stays a map.
  if (map) return !!map.image && 'dataUrl' in map.image && !placesMap(map)
  return !!handout && handout.kind === 'image' && !!handout.image && 'dataUrl' in handout.image
}

/** A portrait or handout image as a data URL (files are read when the bundle is opened), else null. */
export const pictureUrl = (p: BundlePicture | null | undefined): string | null => (p && 'dataUrl' in p ? p.dataUrl : null)

/** The portrait an NPC, monster or player character row brings, if any. */
export function rowPortrait(it: Pick<ReviewItem, 'kind' | 'source'>): string | null {
  if (it.kind === 'npc' || it.kind === 'monster') return pictureUrl(it.source.creature?.portrait)
  if (it.kind === 'pc') return pictureUrl(it.source.character?.portrait)
  return null
}

/**
 * An NPC, monster or character row whose name the world (or campaign) already has: with a
 * portrait it gives that entry its portrait (`updates`), unless the entry has one already
 * (`withPortrait`); otherwise it would add a second entry (`exists`).
 */
export function portraitRowState(
  name: string,
  hasPortrait: boolean,
  names: Set<string> | undefined,
  withPortrait?: Set<string>
): { exists: boolean; updates: string | null } {
  if (!names?.has(norm(name))) return { exists: false, updates: null }
  return hasPortrait && !withPortrait?.has(norm(name)) ? { exists: false, updates: name.trim() } : { exists: true, updates: null }
}

/** The row only gives an NPC, monster or character already here its portrait. */
export const givesPortrait = (it: Pick<ReviewItem, 'kind' | 'source' | 'updates'>) => !!it.updates && !!rowPortrait(it)

/** Kinds a row can be switched to. */
export function kindOptions(kind: ReviewKind, source: ReviewItem['source'] = {}): ReviewKind[] {
  if ((kind === 'map' || kind === 'handout') && imageSwitchable(source)) return ['map', 'handout']
  if (FIXED_KINDS.includes(kind)) return [kind]
  return REVIEW_KINDS.filter((k) => !FIXED_KINDS.includes(k))
}

export const mapFromImage = (name: string, dataUrl: string): BundleMap => ({ name, image: { dataUrl }, parent: null, grid: null, pins: [], zones: [] })
export const handoutFromImage = (title: string, dataUrl: string): BundleHandout => ({ title, kind: 'image', text: '', notes: '', image: { dataUrl }, campaignOnly: false })

export interface ReviewItem {
  uid: string
  kind: ReviewKind
  name: string
  include: boolean
  /** Markdown body: page content / creature or quest notes / table description. */
  text: string
  confidence: AnalysisNote['confidence'] | null
  reason: string
  /** Something with this name already exists in the world (unchecked by default). */
  exists: boolean
  /** Folder import: the file (path inside the folder) the row came from. */
  file?: string
  /** Folder import: read from document text, so "Analyze with Claude" replaces it. */
  fromDocument?: boolean
  /** Folder import: an earlier row (from this file) has the same kind and name, so this one starts unticked. */
  duplicateOf?: string
  /** House rules and overlays: the world's entry this one replaces when imported (it is updated, not added). */
  updates?: string
  /** The kind the analysis gave the row, kept while "What's in here?" sets another (choosing "Mixed" restores it). */
  autoKind?: ReviewKind
  /** Fields "What's in here?" sets (a group's kind, a place's kind…); used while the row has that kind. */
  preset?: { kind: ReviewKind; fields: Record<string, string> }
  source: {
    wiki?: BundleWikiPage
    creature?: BundleCreature
    quest?: BundleQuest
    table?: BundleTable
    map?: BundleMap
    character?: BundleCharacter
    encounter?: BundleEncounter
    event?: BundleEvent
    handout?: BundleHandout
    /** A lore reaction: the row's name is its source (the NPC, page or quest that reacts), its text the reaction. */
    reaction?: BundleReaction
    /** A house rule: the row's name is its title, its text the rule as written. */
    houseRule?: BundleHouseRule
    /** A species adjustment overlay: the row's name is its name, its text the lore summary. */
    overlay?: SpeciesOverlayDefinition
    /** The new calendar (the world's or the campaign's): the row's name is the calendar's name. */
    calendar?: BundleCalendar
    /** A World History event, era or holiday: the row's name is its title, its text what happened. */
    history?: BundleHistoryEntry
  }
}

export interface ExistingNames {
  wiki: Set<string>
  creature: Set<string>
  quest: Set<string>
  table: Set<string>
  map: Set<string>
  /** Optional: older callers don't know characters and encounters. */
  character?: Set<string>
  /** Names of the world's NPCs/monsters and the campaign's characters that have a portrait (lower case). */
  creaturePortrait?: Set<string>
  characterPortrait?: Set<string>
  encounter?: Set<string>
  /** The world's house rules (kind and title), so an import can say which rule it updates. */
  houseRule?: { kind: HouseRuleKind; title: string }[]
  /** The world's overlays by id (→ name), so an import can say which one it replaces. */
  overlay?: Map<string, string>
  /** The calendar name an imported calendar replaces (the world's, or the open campaign's own). */
  calendar?: string
  /** World History entries already in the world, as `kind|title` (lower case). */
  history?: Set<string>
}

/** Kinds whose rules are combined in play: an imported one is added unless a rule has the same title. */
const COMBINED_KINDS = new Set<HouseRuleKind>(['terms', 'languages', 'enchantments', 'reference'])

/** The world rule an imported house rule updates (same kind and title, or the only rule of a single-valued kind), as the import does. */
export function houseRuleUpdates(rule: { kind: HouseRuleKind; title: string }, existing: ExistingNames['houseRule'] = []): string | undefined {
  const same = existing.find((x) => x.kind === rule.kind && norm(x.title) === norm(rule.title)) ?? (COMBINED_KINDS.has(rule.kind) ? undefined : existing.find((x) => x.kind === rule.kind))
  return same?.title
}

const norm = (s: string) => s.trim().toLowerCase()

/** "24 walls, 3 doors, 2 lights" for a map row. */
function wallsSummary(v: NonNullable<BundleMap['walls']>): string {
  const segs = [...v.walls, ...v.objectWalls].reduce((n, w) => n + Math.max(0, w.points.length / 2 - 1), 0)
  const part = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '')
  return [part(segs, 'wall'), part(v.portals.length, 'door'), part(v.lights.length, 'light')].filter(Boolean).join(', ') || 'no walls'
}

/** A bundle map entry that says where the map sits or what is on it (more than a bare image). */
const placesMap = (m: BundleMap) =>
  !!(
    m.parent ||
    m.layer ||
    m.footprint ||
    m.layerZoom ||
    m.grid ||
    m.pins.length ||
    m.zones.length ||
    m.floorOf ||
    m.floor != null ||
    m.floorName ||
    m.align ||
    m.walls ||
    m.lighting !== undefined ||
    m.wallsBlockSight !== undefined
  )

/**
 * How a map row imports, by its name. An entry without an image updates the world's map of that
 * name (`updates`), and so does one with an image that also says where the map sits or what is on
 * it (a bundle imported again): the map keeps its image and the DM's markers. A bare image with a
 * name the world already has adds a second map (`exists`).
 */
export function mapRowState(map: BundleMap, name: string, maps: Set<string>): { exists: boolean; updates: string | null } {
  const there = maps.has(norm(name))
  if (there && (!map.image || placesMap(map))) return { exists: false, updates: name.trim() }
  return { exists: there, updates: null }
}

/** An image-less map row whose name matches no map in the world: importing it does nothing. */
export const mapUpdatesNothing = (it: Pick<ReviewItem, 'kind' | 'source' | 'updates'>) => it.kind === 'map' && !!it.source.map && !it.source.map.image && !it.updates

export function toReview(bundle: ImportBundle, notes: AnalysisNote[], existing: ExistingNames): ReviewItem[] {
  let n = 0
  const uid = () => `r${++n}`
  const note = (name: string) => notes.find((x) => x.name === name)
  const row = (kind: ReviewKind, name: string, text: string, exists: boolean, source: ReviewItem['source']): ReviewItem => {
    const hint = note(name)
    return { uid: uid(), kind, name, include: !exists, text, confidence: hint?.confidence ?? null, reason: hint?.reason ?? '', exists, source }
  }
  return [
    ...bundle.creatures.map((c) => {
      const { exists, updates } = portraitRowState(c.name, !!pictureUrl(c.portrait), existing.creature, existing.creaturePortrait)
      return { ...row(c.kind, c.name, c.notes, exists, { creature: c }), ...(updates ? { updates } : {}) }
    }),
    ...bundle.quests.map((q) => row('quest', q.title, q.notes, existing.quest.has(norm(q.title)), { quest: q })),
    ...bundle.wiki.map((w) => row(w.type, w.title, w.content, existing.wiki.has(norm(w.title)), { wiki: w })),
    ...bundle.tables.map((t) => row('table', t.name, t.description, existing.table.has(norm(t.name)), { table: t })),
    ...bundle.maps.map((m) => {
      const { exists, updates } = mapRowState(m, m.name, existing.map)
      const it = row('map', m.name, '', exists, { map: m })
      return updates ? { ...it, include: true, updates } : m.image ? it : { ...it, include: false }
    }),
    ...bundle.characters.map((c) => {
      const { exists, updates } = portraitRowState(c.name, !!pictureUrl(c.portrait), existing.character, existing.characterPortrait)
      return { ...row('pc', c.name, c.notes, exists, { character: c }), ...(updates ? { updates } : {}) }
    }),
    ...bundle.encounters.map((e) => row('encounter', e.name, e.notes, !!existing.encounter?.has(norm(e.name)), { encounter: e })),
    ...bundle.events.map((e) => row('event', e.title, e.notes, false, { event: e })),
    ...bundle.handouts.map((h) => row('handout', h.title, h.text, false, { handout: h })),
    ...(bundle.reactions ?? []).map((r) => row('reaction', r.source, r.reaction, false, { reaction: r })),
    ...(bundle.houseRules ?? []).map((h) => {
      const updates = houseRuleUpdates(h, existing.houseRule)
      return { ...row('houseRule', h.title, h.text, false, { houseRule: h }), ...(updates ? { updates } : {}) }
    }),
    ...(bundle.overlays ?? []).map((o) => {
      const updates = existing.overlay?.get(o.id)
      return { ...row('overlay', o.name, o.loreSummary, false, { overlay: o }), ...(updates ? { updates } : {}) }
    }),
    ...(bundle.calendar ? [{ ...row('calendar', bundle.calendar.calendar.name, '', false, { calendar: bundle.calendar }), ...(existing.calendar ? { updates: existing.calendar } : {}) }] : []),
    ...(bundle.history ?? []).map((h) => row('history', h.title, h.content, !!existing.history?.has(`${h.kind}|${norm(h.title)}`), { history: h }))
  ]
}

const firstLine = (text: string) => {
  const flat = text.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/[#>*_[\]]/g, '').replace(/\s+/g, ' ').trim()
  const m = /^(.{10,}?[.!?])(\s|$)/.exec(flat)
  return (m ? m[1]! : flat).slice(0, 200)
}

/** A wiki row's page fields as they will be imported: the analysis's (when the kind is unchanged) plus a preset's. */
export function rowFields(it: Pick<ReviewItem, 'kind' | 'source' | 'preset'>): Record<string, string> {
  const wiki = it.source.wiki
  return { ...(wiki && wiki.type === it.kind ? wiki.fields : {}), ...(it.preset?.kind === it.kind ? it.preset.fields : {}) }
}

/** Builds the bundle to import from the checked rows. */
export function fromReview(items: ReviewItem[], name: string): ImportBundle {
  const out = emptyBundle(name)
  // Reactions follow their source when the DM renames its row.
  const renamed = new Map<string, string>()
  for (const it of items) {
    const original = it.source.creature?.name ?? it.source.wiki?.title ?? it.source.quest?.title
    if (it.include && original && it.name.trim() && original.trim().toLowerCase() !== it.name.trim().toLowerCase()) renamed.set(original.trim().toLowerCase(), it.name.trim())
  }
  for (const it of items) {
    if (!it.include || !it.name.trim()) continue
    const title = it.name.trim()
    const { wiki, creature, quest, table, map, character, encounter, event, handout, reaction, houseRule, overlay, calendar, history } = it.source
    switch (it.kind) {
      case 'location':
      case 'faction':
      case 'lore':
      case 'deity':
      case 'shop':
      case 'item':
      case 'spell':
      case 'class':
      case 'subclass':
      case 'species':
      case 'feat':
      case 'recipe': {
        const type: WikiType = it.kind
        out.wiki.push({
          title,
          type,
          parent: wiki?.parent ?? null,
          fields: rowFields(it),
          tags: wiki?.tags ?? creature?.tags ?? [],
          content: it.text,
          inventory: type === 'shop' ? (wiki?.inventory ?? []) : []
        })
        break
      }
      case 'npc':
      case 'monster':
        out.creatures.push({
          name: title,
          kind: it.kind,
          roleplay: creature?.roleplay ?? emptyRoleplay(),
          stats: creature?.stats ?? null,
          notes: it.text,
          tags: creature?.tags ?? wiki?.tags ?? [],
          ...(creature?.overlay ? { overlay: creature.overlay } : {}),
          ...(creature?.portrait ? { portrait: creature.portrait } : {}),
          // The world already has this NPC: only the portrait goes onto it.
          ...(creature?.portrait && it.updates && norm(it.updates) === norm(title) ? { portraitOnly: true } : {})
        })
        break
      case 'quest':
        out.quests.push({
          title,
          status: quest?.status ?? 'rumor',
          summary: quest?.summary || firstLine(it.text),
          giver: quest?.giver ?? null,
          stages: quest?.stages ?? [],
          rewards: quest?.rewards ?? '',
          xp: quest?.xp ?? null,
          notes: it.text,
          playerVisible: quest?.playerVisible ?? false
        })
        break
      case 'table':
        if (table) out.tables.push({ ...table, name: title, description: it.text })
        break
      case 'map':
        // Updating a world map keeps its image, so the bundle's copy is not sent.
        if (map) out.maps.push({ ...map, name: title, image: it.updates && norm(it.updates) === norm(title) ? null : map.image })
        else if (pictureUrl(handout?.image)) out.maps.push(mapFromImage(title, pictureUrl(handout?.image)!))
        break
      case 'pc':
        if (character) {
          const { portraitOnly: _given, ...pc } = character
          const portraitOnly = !!character.portrait && !!it.updates && norm(it.updates) === norm(title)
          out.characters.push({ ...pc, name: title, notes: it.text, ...(portraitOnly ? { portraitOnly: true } : {}) })
        }
        break
      case 'encounter':
        if (encounter) out.encounters.push({ ...encounter, name: title, notes: it.text })
        break
      case 'event':
        if (event) out.events.push({ ...event, title, notes: it.text })
        break
      case 'handout':
        if (handout) out.handouts.push({ ...handout, title, text: it.text })
        else if (map?.image && 'dataUrl' in map.image) out.handouts.push({ ...handoutFromImage(title, map.image.dataUrl), text: it.text })
        break
      case 'reaction':
        if (reaction) out.reactions.push({ ...reaction, source: renamed.get(title.toLowerCase()) ?? title, reaction: it.text })
        break
      case 'houseRule':
        if (houseRule) out.houseRules.push({ ...houseRule, title, text: it.text })
        break
      case 'overlay':
        if (overlay) out.overlays.push({ ...overlay, name: title, loreSummary: it.text.trim() || overlay.loreSummary })
        break
      case 'calendar':
        if (calendar) out.calendar = { ...calendar, calendar: { ...calendar.calendar, name: title } }
        break
      case 'history':
        if (history) out.history.push({ ...history, title, content: it.text })
        break
    }
  }
  return out
}

/** "Era · 1201–1240", "Event · 15 Seedmoon 1024", "Holiday · every year, 1 Frostmoon", "Event · during the Age of Ash". */
export function historyDateText(h: BundleHistoryEntry): string {
  const kind = h.kind === 'era' ? 'Era' : h.kind === 'holiday' ? 'Holiday' : 'Event'
  const span = (from: number | null, to: number | null) => (from === null ? '' : to !== null && to !== from ? `${from}–${to}` : String(from))
  if (h.kind === 'holiday') return `${kind} · every year, ${[h.day, h.month].filter(Boolean).join(' ') || 'date not set'}`
  if (h.kind === 'era') return `${kind} · ${h.year === null ? 'undated' : h.endYear === null ? `${h.year} onward` : span(h.year, h.endYear)}`
  if (h.precision === 'era' || h.year === null) return `${kind} · ${h.era ? `during ${h.era}` : 'date unknown'}`
  if (h.precision === 'year') return `${kind} · ${span(h.year, h.endYear)}`
  if (h.precision === 'month') return `${kind} · ${[h.month, h.year].filter(Boolean).join(' ')}`
  return `${kind} · ${[h.day, h.month, h.year].filter((x) => x !== null && x !== '').join(' ')}`
}

/** One-line summary of a row for the review list. */
export function reviewSummary(it: ReviewItem): string {
  const { creature, quest, table, map, wiki } = it.source
  if ((it.kind === 'npc' || it.kind === 'monster') && givesPortrait(it)) return 'adds its portrait'
  const portrait = rowPortrait(it) ? ' · portrait' : ''
  if ((it.kind === 'npc' || it.kind === 'monster') && creature?.stats) {
    const s = creature.stats
    return `CR ${s.cr} · AC ${s.ac} · HP ${s.hp} · ${s.actions.length} action${s.actions.length === 1 ? '' : 's'}${creature.overlay ? ` · overlay ${creature.overlay.overlayId}` : ''}${portrait}`
  }
  if (it.kind === 'npc' && creature?.roleplay.role) return creature.roleplay.role + portrait
  if ((it.kind === 'npc' || it.kind === 'monster') && portrait) return 'portrait'
  if (it.kind === 'quest' && quest) return [quest.giver && `from ${quest.giver}`, quest.stages.length && `${quest.stages.length} stage${quest.stages.length === 1 ? '' : 's'}`, quest.xp && `${quest.xp} XP`].filter(Boolean).join(' · ')
  if (it.kind === 'table' && table) return `${table.dice || 'd' + table.entries.reduce((s, e) => s + e.weight, 0)} · ${table.entries.length} entries`
  if (it.kind === 'map' && map) {
    return [
      !map.image && (it.updates ? 'updates the map' : 'no image'),
      map.image && 'video' in map.image && 'video',
      map.parent && `in ${map.parent}`,
      map.floorOf && `${map.floorName || (map.floor != null ? defaultFloorName(map.floor) : 'a floor')} of ${map.floorOf}`,
      !map.floorOf && map.floor != null && `floor ${map.floor}`,
      map.layer && `${LAYER_LABEL[map.layer]} layer`,
      map.footprint && 'placed',
      map.walls && wallsSummary(map.walls),
      map.lighting === 'dark' && 'dark',
      map.lighting === 'clock' && 'light by the time of day',
      `${map.pins.length} pin${map.pins.length === 1 ? '' : 's'}`,
      map.zones.length > 0 && `${map.zones.length} zone${map.zones.length === 1 ? '' : 's'}`
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const { character, encounter, event, handout } = it.source
  if (it.kind === 'pc' && character && givesPortrait(it)) return 'adds its portrait'
  if (it.kind === 'pc' && character) {
    return [character.species, character.classes || (character.level ? `level ${character.level}` : ''), `AC ${character.ac}`, `HP ${character.hpMax}`, character.spells.length > 0 && `${character.spells.length} spell${character.spells.length === 1 ? '' : 's'}`, character.player && `played by ${character.player}`, character.overlay && `overlay ${character.overlay.overlayId}`, character.portrait && 'portrait']
      .filter(Boolean)
      .join(' · ')
  }
  if (it.kind === 'encounter' && encounter) return encounter.creatures.map((g) => (g.count > 1 ? `${g.count} × ${g.name}` : g.name)).join(', ')
  if (it.kind === 'event' && event) return `${event.day} ${event.month}${event.year !== null ? ` ${event.year}` : ''}${event.yearly ? ' · every year' : ''}`
  if (it.kind === 'reaction' && it.source.reaction) {
    const r = it.source.reaction
    return [`${ATTITUDE_LABELS[r.attitude]} · ${TRIGGER_LABELS[r.trigger].label.replace(/^(A|An) /, '').toLowerCase()}: ${r.target}`, r.check].filter(Boolean).join(' · ')
  }
  if (it.kind === 'houseRule' && it.source.houseRule) {
    const h = it.source.houseRule
    const meta = HOUSE_RULE_META[h.kind]
    if (!isAutomated(h.kind)) return h.params && (h.params as { pending?: boolean }).pending ? 'Pending · reference only' : 'Reference only'
    return [meta.label, describeParams(h.kind, h.params), h.editions.length < 3 && h.editions.join(', ')].filter(Boolean).join(' · ')
  }
  if (it.kind === 'overlay' && it.source.overlay) {
    const o = it.source.overlay
    return [o.category, `fork at level ${o.forkLevel}`, o.variants.length && `${o.variants.length} variant${o.variants.length === 1 ? '' : 's'}`, o.exhaustionClock && o.exhaustionClock.name, `id ${o.id}`].filter(Boolean).join(' · ')
  }
  if (it.kind === 'calendar' && it.source.calendar) {
    const { calendar: cal, today } = it.source.calendar
    const month = today ? cal.months[today.monthIndex] : undefined
    return [calendarSummary(cal), today && month && `today: ${today.day} ${month.name} ${formatYear(cal, today.year)}`].filter(Boolean).join(' · ')
  }
  if (it.kind === 'history' && it.source.history) return historyDateText(it.source.history)
  if (it.kind === 'handout' && handout) return `${handout.kind === 'image' ? 'Image' : 'Text'} handout${handout.campaignOnly ? ' · this campaign' : ''}`
  if (it.kind === 'shop' && wiki?.inventory.length) return `${wiki.inventory.length} items for sale`
  if (it.kind === 'item' && wiki?.fields.rarity) return [wiki.fields.itemType, wiki.fields.rarity].filter(Boolean).join(', ')
  const f = wiki || it.preset ? rowFields(it) : null
  if (it.kind === 'spell' && f) {
    const s = homebrewSpell({ id: '', title: it.name, data: { fields: f } })
    return [s.level === 0 ? 'Cantrip' : `Level ${s.level}`, s.school, s.concentration && 'concentration', s.ritual && 'ritual', s.classes.join(', ')].filter(Boolean).join(' · ')
  }
  if ((it.kind === 'class' || it.kind === 'subclass') && f) {
    const caster = f.caster ? CASTER_LABELS[parseCasterProgression(f.caster)] : ''
    return [it.kind === 'subclass' && f.className && `${f.className} subclass`, f.hitDie && `hit die ${f.hitDie}`, caster && caster !== 'None' && caster].filter(Boolean).join(' · ') || firstLine(it.text)
  }
  if (it.kind === 'species' && f && (f.size || f.speed)) return [f.size, f.speed && `speed ${f.speed}`, f.darkvision && `darkvision ${f.darkvision}`].filter(Boolean).join(' · ')
  if (it.kind === 'recipe' && f && (f.materials || f.profession))
    return [f.profession, f.materials && `needs ${f.materials}`, f.blocks && `${f.blocks}${/^[\d\s.–-]+$/.test(f.blocks) ? ' blocks' : ''}`, f.dc && `DC ${f.dc}`].filter(Boolean).join(' · ')
  if (it.kind === 'feat' && f && (f.category || f.prerequisite)) return [f.category, f.prerequisite && `needs ${f.prerequisite}`, isOn(f.repeatable) && 'repeatable'].filter(Boolean).join(' · ')
  const lead = !f ? '' : it.kind === 'location' || it.kind === 'faction' ? f.kind : it.kind === 'lore' ? f.category : it.kind === 'deity' ? f.epithet || f.domains || f.rank : ''
  return [lead, firstLine(it.text)].filter(Boolean).join(' · ')
}
