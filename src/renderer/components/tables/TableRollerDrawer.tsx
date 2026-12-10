import { Dices, Search, Table2, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { matchesQuery } from '../../lib/entities'
import { useTables } from '../../stores/codexStores'
import { openEntityPage } from '../../stores/entityIndex'
import { useTableRolls } from '../../stores/tableRollStore'
import { useUi } from '../../stores/uiStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'

/** Global random-table roller: roll on any table from anywhere, with recent results. */
export function TableRollerDrawer() {
  const tables = useTables((s) => s.items)
  const { history, roll, clear } = useTableRolls()
  const closeDrawer = useUi((s) => s.closeDrawer)
  const [query, setQuery] = useState('')
  const results = useMemo(() => tables.filter((t) => matchesQuery(`${t.name} ${t.folder}`, query)), [tables, query])

  return (
    <SlideOverDrawer title="Table roller" icon={<Table2 className="size-4 text-primary" />} onClose={closeDrawer}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 rounded-md border border-input bg-background/60 px-2">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a table…"
            aria-label="Find a table"
            className="h-9 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex max-h-[40vh] flex-col gap-0.5 overflow-y-auto">
          {tables.length === 0 && <p className="p-3 text-center text-sm text-muted-foreground">No random tables in this world yet.</p>}
          {results.map((t) => (
            <div key={t.id} className="flex items-center gap-2 rounded-md px-2 py-1 hover:bg-accent">
              <button className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => openEntityPage({ kind: 'table', id: t.id })}>
                <span className="block truncate text-sm">{t.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{[t.folder, `${t.entries.length} entries`].filter(Boolean).join(' · ')}</span>
              </button>
              <Button size="sm" variant="secondary" onClick={() => roll(t.id)} disabled={t.entries.length === 0} aria-label={`Roll on ${t.name}`}>
                <Dices /> Roll
              </Button>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t border-border pt-3">
          <h3 className="flex-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Recent results</h3>
          {history.length > 0 && (
            <Button size="icon-sm" variant="ghost" onClick={clear} aria-label="Clear results">
              <Trash2 />
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-2" aria-live="polite">
          {history.length === 0 && <p className="text-sm text-muted-foreground">Results from tables and encounter zones show up here.</p>}
          {history.map((h) => (
            <div key={h.id} className="rounded-lg border border-border bg-background/40 p-2.5">
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span className="truncate">{h.source ? `${h.source} · ${h.tableName}` : h.tableName}</span>
                <span className="ml-auto font-mono tabular-nums">
                  {h.dice} → {h.roll}
                </span>
              </div>
              <div className="mt-1 text-sm">{h.text}</div>
              {h.details.length > 0 && <div className="mt-1 text-[11px] text-muted-foreground">{h.details.join(' · ')}</div>}
            </div>
          ))}
        </div>
      </div>
    </SlideOverDrawer>
  )
}
