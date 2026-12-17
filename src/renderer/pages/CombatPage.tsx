import { Plus, Swords } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { EncounterStatus } from '@shared/domain'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { EncounterView } from '../components/combat/EncounterView'
import { Button } from '../components/ui/button'
import { combatDifficulty } from '../lib/encounter'
import { formatEl } from '../lib/rules35'
import { matchesQuery } from '../lib/entities'
import { useEncounters, useParty } from '../stores/codexStores'

const GROUP_LABEL: Record<EncounterStatus, string> = { running: 'In progress', planned: 'Planned', finished: 'Finished' }
const GROUP_ORDER: EncounterStatus[] = ['running', 'planned', 'finished']

export function CombatPage() {
  const { items, selectedId, select, create } = useEncounters()
  const party = useParty((s) => s.items)
  const [query, setQuery] = useState('')
  const selected = items.find((e) => e.id === selectedId)

  const groups = useMemo(() => {
    const q = query.trim()
    return GROUP_ORDER.map((status) => ({
      status,
      rows: items.filter((e) => e.status === status && (!q || matchesQuery(`${e.name} ${e.combatants.map((c) => c.name).join(' ')}`, q)))
    }))
  }, [items, query])

  const newEncounter = async () => {
    const e = await create({ name: 'New encounter' })
    if (e) select(e.id)
  }

  return (
    <MasterDetail
      title="Combat"
      icon={<Swords className="size-4 text-primary" />}
      query={query}
      onQuery={setQuery}
      searchPlaceholder="Search encounters, creatures…"
      actions={
        <Button size="icon-sm" variant="ghost" aria-label="New encounter" onClick={() => void newEncounter()}>
          <Plus />
        </Button>
      }
      list={
        items.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">No encounters in this campaign yet.</p>
        ) : (
          groups.map((g) =>
            g.rows.length === 0 ? null : (
              <div key={g.status}>
                <ListGroupLabel count={g.rows.length}>{GROUP_LABEL[g.status]}</ListGroupLabel>
                {g.rows.map((e) => {
                  const enemies = e.combatants.filter((c) => c.kind !== 'pc' && !c.ally)
                  const levels = party.map((p) => p.level)
                  const d = combatDifficulty(e.rules, levels, enemies)
                  return (
                    <ListItem
                      key={e.id}
                      active={e.id === selectedId}
                      onClick={() => select(e.id)}
                      icon={<Swords className={e.status === 'running' ? 'size-4 shrink-0 text-destructive' : 'size-4 shrink-0 text-muted-foreground'} />}
                      title={e.name}
                      subtitle={
                        e.status === 'running'
                          ? `Round ${e.round}`
                          : `${enemies.length} enem${enemies.length === 1 ? 'y' : 'ies'}${d.d35 && d.d35.el !== null ? ` · EL ${formatEl(d.d35.el)}` : ''}${party.length ? ` · ${d.overBudget ? 'Over budget' : d.rating}` : ''}`
                      }
                    />
                  )
                })}
              </div>
            )
          )
        )
      }
      detail={
        selected ? (
          <EncounterView key={selected.id} encounter={selected} />
        ) : (
          <EmptyDetail
            icon={<Swords />}
            title="Encounters & initiative"
            body="Build a fight from your world’s monsters or the SRD and see its difficulty for the party, then run it: initiative order, quick HP math, conditions with round timers, concentration and legendary actions. When it ends, award the XP."
            action={
              <Button onClick={() => void newEncounter()}>
                <Plus /> New encounter
              </Button>
            }
          />
        )
      }
    />
  )
}
