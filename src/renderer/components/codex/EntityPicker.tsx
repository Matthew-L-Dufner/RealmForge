import { ChevronsUpDown, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { EntityKind, EntityRef } from '@shared/richtext'
import { cn } from '../../lib/utils'
import { findEntity, searchEntities, useEntities, type EntityEntry } from '../../stores/entityIndex'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

/** Searchable picker for linking to a wiki page / NPC / quest / PC / map. */
export function EntityPicker({
  value,
  onChange,
  kinds,
  placeholder = 'Link an entry…',
  id,
  filter,
  onCreate,
  createLabel
}: {
  value: EntityRef | null
  onChange(ref: EntityRef | null, entry?: EntityEntry): void
  kinds?: EntityKind[]
  placeholder?: string
  id?: string
  filter?: (e: EntityEntry) => boolean
  /** Offers "Create …" for the typed name when nothing matches exactly. */
  onCreate?: (name: string) => Promise<EntityRef | null>
  createLabel?: (name: string) => string
}) {
  const entities = useEntities()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const selected = findEntity(entities, value)

  const results = useMemo(() => {
    const pool = filter ? entities.filter(filter) : entities
    return searchEntities(pool, query, 30, kinds)
  }, [entities, query, kinds, filter])
  const canCreate = !!onCreate && query.trim() && !results.some((r) => r.title.toLowerCase() === query.trim().toLowerCase())
  const total = results.length + (canCreate ? 1 : 0)

  const pick = async (i: number) => {
    const entry = results[i]
    if (entry) onChange({ kind: entry.kind, id: entry.id }, entry)
    else if (canCreate && onCreate) {
      const ref = await onCreate(query.trim())
      if (ref) onChange(ref)
    }
    setOpen(false)
    setQuery('')
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setIndex(0)
      }}
    >
      <div className="flex items-center gap-1">
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border border-input bg-background/60 px-2.5 text-left text-sm hover:border-ring/60"
          >
            {selected ? (
              <>
                <selected.icon className="size-4 shrink-0" style={{ color: selected.color }} />
                <span className="min-w-0 flex-1 truncate">{selected.title}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{selected.typeLabel}</span>
              </>
            ) : (
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {value ? 'Missing entry (deleted or in another campaign)' : placeholder}
              </span>
            )}
            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="Clear link"
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0">
        <div className="flex items-center gap-2 border-b border-border px-2.5">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setIndex((i) => Math.min(total - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setIndex((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                void pick(index)
              }
            }}
            placeholder="Search…"
            className="h-9 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-64 overflow-y-auto p-1" role="listbox">
          {total === 0 && <p className="px-2 py-3 text-center text-xs text-muted-foreground">Nothing found</p>}
          {results.map((r, i) => (
            <button
              key={`${r.kind}:${r.id}`}
              type="button"
              role="option"
              aria-selected={i === index}
              onMouseEnter={() => setIndex(i)}
              onClick={() => void pick(i)}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm',
                i === index && 'bg-accent text-accent-foreground'
              )}
            >
              <r.icon className="size-4 shrink-0" style={{ color: r.color }} />
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground">{r.typeLabel}</span>
            </button>
          ))}
          {canCreate && (
            <button
              type="button"
              onMouseEnter={() => setIndex(results.length)}
              onClick={() => void pick(results.length)}
              className={cn(
                'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-primary',
                index === results.length && 'bg-accent'
              )}
            >
              + {createLabel ? createLabel(query.trim()) : `Create “${query.trim()}”`}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
