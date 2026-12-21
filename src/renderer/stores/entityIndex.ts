import { Gem, WandSparkles, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { editionForRules, parseCompendiumId, rarityTier, spellLevelLabel, type Compendium, type SrdEdition } from '@shared/compendium'
import { harptos, type CalendarConfig } from '@shared/calendar'
import { formatHistoryDate, HISTORY_KIND_LABEL, sortHistory } from '@shared/history'
import type { EntityKind, EntityRef } from '@shared/richtext'
import { CREATURE_META, ENTITY_META, matchesQuery } from '../lib/entities'
import { QUEST_META } from '../lib/quests'
import { WIKI_META, wikiSubtitle } from '../lib/wiki'
import { useCreatures, useEncounters, useHistory, useParty, useQuests, useTables, useWiki } from './codexStores'
import { findCompendium, itemRef, spellRef, useCompendium } from './compendiumStore'
import { useMaps } from './mapStore'
import { useUi } from './uiStore'
import { currentGameRules, useGameRules, useWorld } from './worldStore'

/** A linkable thing, as shown in [[link]] autocomplete, pickers and the command palette. */
export interface EntityEntry extends EntityRef {
  title: string
  subtitle: string
  /** e.g. "Location", "NPC", "Quest". */
  typeLabel: string
  icon: LucideIcon
  color: string
}

type Sources = {
  wiki: ReturnType<typeof useWiki.getState>['items']
  creatures: ReturnType<typeof useCreatures.getState>['items']
  quests: ReturnType<typeof useQuests.getState>['items']
  party: ReturnType<typeof useParty.getState>['items']
  maps: ReturnType<typeof useMaps.getState>['maps']
  encounters: ReturnType<typeof useEncounters.getState>['items']
  tables: ReturnType<typeof useTables.getState>['items']
  history: ReturnType<typeof useHistory.getState>['items']
  /** The world calendar (World History is dated in it). */
  calendar: CalendarConfig
  /** SRD spells and magic items of the campaign's edition (once loaded). */
  compendium: Compendium | undefined
}

export const SPELL_COLOR = '#c084fc'
export const ITEM_COLOR = '#f59e0b'
export const HISTORY_COLOR = '#a3a3f5'

const ENCOUNTER_STATUS_LABEL = { planned: 'Planned', running: 'In progress', finished: 'Finished' } as const

function build(src: Sources): EntityEntry[] {
  const out: EntityEntry[] = []
  for (const p of src.wiki) {
    const m = WIKI_META[p.type]
    out.push({
      kind: 'wiki',
      id: p.id,
      title: p.title,
      subtitle: wikiSubtitle(p.type, p.data.fields),
      typeLabel: m.label,
      icon: m.icon,
      color: m.color
    })
  }
  for (const c of src.creatures) {
    const m = CREATURE_META[c.kind]
    const sub = c.kind === 'npc' ? c.roleplay.role : c.stats ? `CR ${c.stats.cr} ${c.stats.type}` : ''
    out.push({ kind: 'creature', id: c.id, title: c.name, subtitle: sub, typeLabel: m.label, icon: m.icon, color: m.color })
  }
  for (const q of src.quests) {
    const m = QUEST_META[q.status]
    out.push({ kind: 'quest', id: q.id, title: q.title, subtitle: m.label, typeLabel: 'Quest', icon: ENTITY_META.quest.icon, color: m.color })
  }
  for (const pc of src.party) {
    out.push({
      kind: 'character',
      id: pc.id,
      title: pc.name,
      subtitle: [pc.classes, pc.player && `played by ${pc.player}`].filter(Boolean).join(' · '),
      typeLabel: 'PC',
      icon: ENTITY_META.character.icon,
      color: '#3fb27f'
    })
  }
  for (const e of src.encounters) {
    const n = e.combatants.filter((c) => c.kind !== 'pc').length
    out.push({
      kind: 'encounter',
      id: e.id,
      title: e.name,
      subtitle: `${ENCOUNTER_STATUS_LABEL[e.status]} · ${n} creature${n === 1 ? '' : 's'}`,
      typeLabel: 'Encounter',
      icon: ENTITY_META.encounter.icon,
      color: '#ef4444'
    })
  }
  for (const t of src.tables) {
    out.push({
      kind: 'table',
      id: t.id,
      title: t.name,
      subtitle: [t.folder, `${t.entries.length} entries`].filter(Boolean).join(' · '),
      typeLabel: 'Random Table',
      icon: ENTITY_META.table.icon,
      color: '#22d3ee'
    })
  }
  for (const map of src.maps) {
    out.push({ kind: 'map', id: map.id, title: map.name, subtitle: '', typeLabel: 'Map', icon: ENTITY_META.map.icon, color: '#8b92a8' })
  }
  const history = sortHistory(src.history)
  for (const h of history) {
    out.push({
      kind: 'history',
      id: h.id,
      title: h.title || 'Untitled event',
      subtitle: formatHistoryDate(h, src.calendar, history),
      typeLabel: h.kind === 'event' ? 'World History' : HISTORY_KIND_LABEL[h.kind],
      icon: ENTITY_META.history.icon,
      color: HISTORY_COLOR
    })
  }
  const c = src.compendium
  if (c) {
    const source = `SRD ${c.edition}`
    for (const sp of c.spells) {
      out.push({ kind: 'compendium', id: spellRef(c.edition, sp), title: sp.name, subtitle: `${spellLevelLabel(sp, c.edition)} · ${source}`, typeLabel: 'Spell', icon: WandSparkles, color: SPELL_COLOR })
    }
    for (const it of c.items) {
      out.push({ kind: 'compendium', id: itemRef(c.edition, it), title: it.name, subtitle: `${c.edition === '3.5' ? [it.category, it.aura].filter(Boolean).join(', ') : `${it.category}, ${rarityTier(it.rarity)}`} · ${source}`, typeLabel: 'Magic Item', icon: Gem, color: ITEM_COLOR })
    }
  }
  return out
}

/** SRD edition of the open campaign (its rules setting), else of the world's default rules. */
export function campaignEdition(): SrdEdition {
  return editionForRules(currentGameRules())
}

/** Reactive SRD edition of the open campaign (or the world's default rules). */
export function useCampaignEdition(): SrdEdition {
  return editionForRules(useGameRules())
}

const worldCalendar = (): CalendarConfig => useWorld.getState().session?.world.calendar ?? harptos()

/** Snapshot of every linkable entity (non-reactive; for TipTap callbacks). */
export function listEntities(): EntityEntry[] {
  return build({
    wiki: useWiki.getState().items,
    creatures: useCreatures.getState().items,
    quests: useQuests.getState().items,
    party: useParty.getState().items,
    maps: useMaps.getState().maps,
    encounters: useEncounters.getState().items,
    tables: useTables.getState().items,
    history: useHistory.getState().items,
    calendar: worldCalendar(),
    compendium: useCompendium.getState().data[campaignEdition()]
  })
}

/** Reactive list of every linkable entity. */
export function useEntities(): EntityEntry[] {
  const wiki = useWiki((s) => s.items)
  const creatures = useCreatures((s) => s.items)
  const quests = useQuests((s) => s.items)
  const party = useParty((s) => s.items)
  const maps = useMaps((s) => s.maps)
  const encounters = useEncounters((s) => s.items)
  const tables = useTables((s) => s.items)
  const history = useHistory((s) => s.items)
  const calendar = useWorld((s) => s.session?.world.calendar)
  const edition = useCampaignEdition()
  const compendium = useCompendium((s) => s.data[edition])
  useEffect(() => {
    // SRD spells and items join the index once their (lazy) chunk is in.
    if (!compendium) void useCompendium.getState().load(edition)
  }, [compendium, edition])
  return useMemo(
    () => build({ wiki, creatures, quests, party, maps, encounters, tables, history, calendar: calendar ?? harptos(), compendium }),
    [wiki, creatures, quests, party, maps, encounters, tables, history, calendar, compendium]
  )
}

/** Ranks prefix matches first, then other token matches, then alphabetical. */
export function searchEntities(entries: EntityEntry[], query: string, limit = 8, kinds?: EntityKind[]): EntityEntry[] {
  const q = query.trim().toLowerCase()
  const pool = kinds ? entries.filter((e) => kinds.includes(e.kind)) : entries
  const hits = q ? pool.filter((e) => matchesQuery(`${e.title} ${e.typeLabel}`, q)) : pool
  const rank = (e: EntityEntry) => (e.title.toLowerCase() === q ? 0 : e.title.toLowerCase().startsWith(q) ? 1 : 2)
  // The world's own entries come before SRD entries that match as well.
  const srd = (e: EntityEntry) => (e.kind === 'compendium' ? 1 : 0)
  return [...hits].sort((a, b) => rank(a) - rank(b) || srd(a) - srd(b) || a.title.localeCompare(b.title)).slice(0, limit)
}

export function findEntity(entries: EntityEntry[], ref: EntityRef | null | undefined): EntityEntry | undefined {
  if (!ref) return undefined
  return entries.find((e) => e.kind === ref.kind && e.id === ref.id)
}

/** Live title of a single entity (null if it was deleted or isn't in this campaign). */
export function useEntityTitle(ref: EntityRef): string | null {
  const wiki = useWiki((s) => (ref.kind === 'wiki' ? s.items.find((i) => i.id === ref.id)?.title : undefined))
  const creature = useCreatures((s) => (ref.kind === 'creature' ? s.items.find((i) => i.id === ref.id)?.name : undefined))
  const quest = useQuests((s) => (ref.kind === 'quest' ? s.items.find((i) => i.id === ref.id)?.title : undefined))
  const pc = useParty((s) => (ref.kind === 'character' ? s.items.find((i) => i.id === ref.id)?.name : undefined))
  const map = useMaps((s) => (ref.kind === 'map' ? s.maps.find((i) => i.id === ref.id)?.name : undefined))
  const encounter = useEncounters((s) => (ref.kind === 'encounter' ? s.items.find((i) => i.id === ref.id)?.name : undefined))
  const table = useTables((s) => (ref.kind === 'table' ? s.items.find((i) => i.id === ref.id)?.name : undefined))
  const past = useHistory((s) => (ref.kind === 'history' ? s.items.find((i) => i.id === ref.id)?.title || 'Untitled event' : undefined))
  const srd = useCompendium((s) => {
    if (ref.kind !== 'compendium') return undefined
    const e = findCompendium(s.data, ref.id)
    return e && (e.type === 'spell' ? e.spell.name : e.item.name)
  })
  if (ref.kind === 'compendium' && srd === undefined) {
    // Load the entry's edition; the title appears once it's in.
    const ed = parseCompendiumId(ref.id)?.edition
    if (ed) void useCompendium.getState().load(ed)
  }
  return wiki ?? creature ?? quest ?? pc ?? map ?? encounter ?? table ?? past ?? srd ?? null
}

/** Opens an entity without leaving the current page: maps navigate, everything else opens in the drawer. */
export function openEntity(ref: EntityRef): void {
  const ui = useUi.getState()
  if (ref.kind === 'map') {
    ui.closeDrawer()
    ui.setPage('maps')
    void useMaps.getState().selectMap(ref.id)
    return
  }
  ui.openEntityDrawer(ref)
}

/** Navigates to an entity's own page and selects it there. */
export function openEntityPage(ref: EntityRef): void {
  const ui = useUi.getState()
  ui.closeDrawer()
  switch (ref.kind) {
    case 'wiki': {
      const wiki = useWiki.getState()
      const type = wiki.items.find((p) => p.id === ref.id)?.type
      wiki.select(ref.id)
      // Spells, classes, subclasses, species and feats open on the Homebrew page.
      ui.setPage(type && WIKI_META[type].group === 'homebrew' ? 'homebrew' : 'wiki')
      break
    }
    case 'creature':
      useCreatures.getState().select(ref.id)
      ui.setPage('npcs')
      break
    case 'quest':
      useQuests.getState().select(ref.id)
      ui.setPage('quests')
      break
    case 'character':
      useParty.getState().select(ref.id)
      ui.setPage('party')
      break
    case 'encounter':
      useEncounters.getState().select(ref.id)
      ui.setPage('combat')
      break
    case 'table':
      useTables.getState().select(ref.id)
      ui.setPage('tables')
      break
    case 'compendium':
      useCompendium.getState().select(ref.id)
      ui.setPage('compendium')
      break
    case 'history':
      useHistory.getState().select(ref.id)
      ui.setPage('history')
      break
    case 'map':
      openEntity(ref)
  }
}
