import type { EntityRef } from '@shared/richtext'
import { ENTITY_META } from '../../lib/entities'
import { useCreatures, useEncounters, useHistory, useParty, useQuests, useTables, useWiki } from '../../stores/codexStores'
import { findEntity, useEntities, useEntityTitle } from '../../stores/entityIndex'
import { CompendiumDetail } from '../compendium/CompendiumDetail'
import { useUi } from '../../stores/uiStore'
import { EncounterView } from '../combat/EncounterView'
import { CreatureEditor } from '../creatures/CreatureEditor'
import { HistoryEditor } from '../history/HistoryEditor'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { CharacterEditor } from '../party/CharacterEditor'
import { QuestEditor } from '../quests/QuestEditor'
import { TableEditor } from '../tables/TableEditor'
import { WikiEditor } from '../wiki/WikiEditor'

/** Slide-over for any wiki page / NPC / quest / PC / World History entry, opened from links, pins and the palette. */
export function EntityDrawer({ entity }: { entity: EntityRef }) {
  const closeDrawer = useUi((s) => s.closeDrawer)
  const drawerBack = useUi((s) => s.drawerBack)
  const canGoBack = useUi((s) => s.drawerHistory.length > 0)
  const entry = findEntity(useEntities(), entity)
  const page = useWiki((s) => (entity.kind === 'wiki' ? s.items.find((i) => i.id === entity.id) : undefined))
  const creature = useCreatures((s) => (entity.kind === 'creature' ? s.items.find((i) => i.id === entity.id) : undefined))
  const quest = useQuests((s) => (entity.kind === 'quest' ? s.items.find((i) => i.id === entity.id) : undefined))
  const pc = useParty((s) => (entity.kind === 'character' ? s.items.find((i) => i.id === entity.id) : undefined))
  const encounter = useEncounters((s) => (entity.kind === 'encounter' ? s.items.find((i) => i.id === entity.id) : undefined))
  const table = useTables((s) => (entity.kind === 'table' ? s.items.find((i) => i.id === entity.id) : undefined))
  const past = useHistory((s) => (entity.kind === 'history' ? s.items.find((i) => i.id === entity.id) : undefined))
  // Compendium entries of another SRD edition aren't in the index; their title still resolves.
  const srdTitle = useEntityTitle(entity.kind === 'compendium' ? entity : { kind: 'compendium', id: '' })
  const srd = entity.kind === 'compendium'
  const Icon = entry?.icon ?? ENTITY_META[entity.kind].icon

  return (
    <SlideOverDrawer
      title={entry?.title || (srd ? srdTitle : null) || (srd ? 'Compendium' : 'Missing entry')}
      icon={<Icon className="size-4" style={{ color: entry?.color }} />}
      onClose={closeDrawer}
      onBack={canGoBack ? drawerBack : undefined}
      className={encounter ? 'w-[720px]' : 'w-[480px]'}
    >
      {page && <WikiEditor key={page.id} page={page} compact />}
      {creature && <CreatureEditor key={creature.id} creature={creature} compact />}
      {quest && <QuestEditor key={quest.id} quest={quest} compact />}
      {pc && <CharacterEditor key={pc.id} character={pc} compact />}
      {encounter && <EncounterView key={encounter.id} encounter={encounter} compact />}
      {table && <TableEditor key={table.id} table={table} compact />}
      {past && <HistoryEditor key={past.id} entry={past} compact onDeleted={closeDrawer} />}
      {srd && <CompendiumDetail key={entity.id} id={entity.id} compact />}
      {!srd && !page && !creature && !quest && !pc && !encounter && !table && !past && (
        <p className="text-sm text-muted-foreground">This entry was deleted, or it belongs to a different campaign.</p>
      )}
    </SlideOverDrawer>
  )
}
