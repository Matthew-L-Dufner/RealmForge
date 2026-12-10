import { Dices, Plus, Table2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { TableEditor } from '../components/tables/TableEditor'
import { Button } from '../components/ui/button'
import { matchesQuery } from '../lib/entities'
import { tableDice } from '../lib/tables'
import { useTables } from '../stores/codexStores'
import { useTableRolls } from '../stores/tableRollStore'
import { useUi } from '../stores/uiStore'

const SAMPLE = [
  { weight: 2, text: 'Clear skies' },
  { weight: 2, text: 'Light rain for {1d4} hours' },
  { weight: 1, text: 'Thick fog' },
  { weight: 1, text: 'Thunderstorm' }
]

export function TablesPage() {
  const { items, selectedId, select, create } = useTables()
  const roll = useTableRolls((s) => s.roll)
  const [query, setQuery] = useState('')
  const selected = items.find((t) => t.id === selectedId)

  const groups = useMemo(() => {
    const q = query.trim()
    const hits = items.filter((t) => !q || matchesQuery(`${t.name} ${t.folder} ${t.entries.map((e) => e.text).join(' ')}`, q))
    const byFolder = new Map<string, typeof hits>()
    for (const t of hits) byFolder.set(t.folder, [...(byFolder.get(t.folder) ?? []), t])
    return [...byFolder.entries()].sort(([a], [b]) => (a ? (b ? a.localeCompare(b) : -1) : 1))
  }, [items, query])

  const newTable = async (sample = false) => {
    const t = await create(
      sample
        ? { name: 'Weather', folder: 'Travel', entries: SAMPLE.map((e) => ({ ...e, id: crypto.randomUUID() })) }
        : { name: 'New table', folder: selected?.folder ?? '' }
    )
    if (t) select(t.id)
  }

  return (
    <MasterDetail
      title="Random Tables"
      icon={<Table2 className="size-4 text-primary" />}
      query={query}
      onQuery={setQuery}
      searchPlaceholder="Search tables and entries…"
      actions={
        <>
          <Button size="icon-sm" variant="ghost" aria-label="Open table roller" title="Table roller" onClick={() => useUi.getState().toggleTables()}>
            <Dices />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="New table" onClick={() => void newTable()}>
            <Plus />
          </Button>
        </>
      }
      list={
        items.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">No random tables in this world yet.</p>
        ) : (
          groups.map(([folder, rows]) => (
            <div key={folder || '_'}>
              <ListGroupLabel count={rows.length}>{folder || 'Unsorted'}</ListGroupLabel>
              {rows.map((t) => (
                <ListItem
                  key={t.id}
                  active={t.id === selectedId}
                  onClick={() => select(t.id)}
                  icon={<Table2 className="size-4 shrink-0 text-[#22d3ee]" />}
                  title={t.name}
                  subtitle={`${tableDice(t) || 'empty'} · ${t.entries.length} entries`}
                  trailing={
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={`Roll on ${t.name}`}
                      onClick={(ev) => {
                        ev.stopPropagation()
                        roll(t.id)
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') {
                          ev.stopPropagation()
                          roll(t.id)
                        }
                      }}
                      className="grid size-7 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-background hover:text-primary"
                    >
                      <Dices className="size-4" />
                    </span>
                  }
                />
              ))}
            </div>
          ))
        )
      }
      detail={
        selected ? (
          <TableEditor key={selected.id} table={selected} />
        ) : (
          <EmptyDetail
            icon={<Table2 />}
            title="Random tables"
            body="Build tables for encounters, names, weather and loot, or paste them from a book. Entries can roll dice and other tables. Link a table to an encounter zone on a map to roll it there. Tables are shared by every campaign in this world."
            action={
              <div className="flex gap-2">
                <Button onClick={() => void newTable()}>
                  <Plus /> New table
                </Button>
                <Button variant="outline" onClick={() => void newTable(true)}>
                  Start from an example
                </Button>
              </div>
            }
          />
        )
      }
    />
  )
}
