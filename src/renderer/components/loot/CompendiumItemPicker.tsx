import { BookMarked, Gem } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { rarityTier } from '@shared/compendium'
import { filterItems, itemValueGp } from '../../lib/compendium'
import { addItemToLoot } from '../../stores/compendiumActions'
import { useCompendium } from '../../stores/compendiumStore'
import { ITEM_COLOR, useCampaignEdition } from '../../stores/entityIndex'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

/** "From compendium" on the Loot page: search the SRD magic items and add one to the loot. */
export function CompendiumItemPicker({ ownerId }: { ownerId: string | null }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const edition = useCampaignEdition()
  const compendium = useCompendium((s) => s.data[edition])
  useEffect(() => {
    if (open && !compendium) void useCompendium.getState().load(edition)
  }, [open, compendium, edition])
  const hits = useMemo(
    () => (compendium ? filterItems(compendium.items, { query, rarity: '', category: '', attunement: '' }).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 40) : []),
    [compendium, query]
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline">
          <BookMarked /> From compendium
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-1 p-2">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search SRD ${edition} magic items…`}
          aria-label="Search magic items"
          className="h-8 rounded-md border border-input bg-background/60 px-2 text-sm outline-none focus:border-ring"
        />
        <div className="max-h-72 overflow-y-auto" role="listbox" aria-label="Magic items">
          {!compendium && <p className="p-2 text-xs text-muted-foreground">Loading…</p>}
          {compendium && hits.length === 0 && <p className="p-2 text-xs text-muted-foreground">No magic item matches.</p>}
          {hits.map((item) => {
            const value = itemValueGp(item)
            return (
              <button
                key={item.slug}
                role="option"
                aria-selected={false}
                onClick={async () => {
                  if (await addItemToLoot(edition, item, ownerId)) setOpen(false)
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent"
              >
                <Gem className="size-3.5 shrink-0" style={{ color: ITEM_COLOR }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{item.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {item.category}, {rarityTier(item.rarity)}
                    {item.attunement && ' · attunement'}
                  </span>
                </span>
                {value > 0 && <span className="text-[11px] tabular-nums text-muted-foreground">{value.toLocaleString()} gp</span>}
              </button>
            )
          })}
        </div>
        <p className="px-1 pt-1 text-[10px] text-muted-foreground">Adds the item with its suggested value and links a World Wiki page for it.</p>
      </PopoverContent>
    </Popover>
  )
}
