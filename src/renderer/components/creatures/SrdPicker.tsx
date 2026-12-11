import { BookCopy, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { SrdMonster } from '@shared/statblock'
import { matchesQuery } from '../../lib/entities'
import { cn } from '../../lib/utils'
import { SRD_EDITIONS, useSrd, type SrdEdition } from '../../stores/srdStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

/** Popover to pick an SRD monster (used to give an NPC combat stats). */
export function SrdPicker({ onPick, label = 'Copy stats from SRD…' }: { onPick(m: SrdMonster, edition: SrdEdition): void; label?: string }) {
  const [open, setOpen] = useState(false)
  // SRD 5.1 for 5e (and 3.5e, which uses the 5e tools for now), SRD 5.2 for 5.5e.
  const rules = useActiveCampaign()?.rules
  const [edition, setEdition] = useState<SrdEdition>(rules && rules !== '5.5e' ? '5.1' : '5.2')
  const [query, setQuery] = useState('')
  const list = useSrd((s) => s.monsters[edition])
  const load = useSrd((s) => s.load)

  useEffect(() => {
    if (open) void load(edition)
  }, [open, edition, load])

  const results = useMemo(
    () => (list ?? []).filter((m) => matchesQuery(`${m.name} ${m.stats.type} cr ${m.stats.cr}`, query)).slice(0, 60),
    [list, query]
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <BookCopy /> {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0">
        <div className="flex gap-1 border-b border-border p-1.5">
          {(Object.keys(SRD_EDITIONS) as SrdEdition[]).map((e) => (
            <button
              key={e}
              onClick={() => setEdition(e)}
              className={cn('flex-1 cursor-pointer rounded px-2 py-1 text-xs', edition === e ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent')}
            >
              {SRD_EDITIONS[e].label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 border-b border-border px-2.5">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Bandit, cr 1/2, dragon…"
            className="h-9 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {!list && <p className="p-3 text-center text-xs text-muted-foreground">Loading…</p>}
          {results.map((m) => (
            <button
              key={m.slug}
              onClick={() => {
                onPick(m, edition)
                setOpen(false)
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              <span className="text-[11px] text-muted-foreground">CR {m.stats.cr}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
