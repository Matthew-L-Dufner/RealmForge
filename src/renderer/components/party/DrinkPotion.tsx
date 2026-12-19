import { FlaskConical } from 'lucide-react'
import { useState } from 'react'
import type { CharacterRecord, GameRules } from '@shared/domain'
import { HEALING_POTIONS, potionsAt, potionUses } from '../../lib/variantRules'
import { useLoot } from '../../stores/codexStores'
import { drinkPotion } from '../../stores/houseRuleActions'
import { useActiveRules } from '../../stores/houseRulesStore'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

/**
 * Drink a potion of healing: the ones the character carries (then the stash) are used up; the
 * standard potions heal without touching loot. Bonus action or action, and the maximum as an
 * action, follow the potions rule. Shown when the rule is on or a potion is at hand.
 */
export function DrinkPotion({ pc, edition, compact }: { pc: CharacterRecord; edition: GameRules; compact?: boolean }) {
  const rules = useActiveRules()
  const loot = useLoot((s) => s.items)
  const [open, setOpen] = useState(false)
  const carried = potionsAt(loot, pc.id)
  if (!rules.potions && carried.length === 0) return null
  if (edition === '3.5e') return null
  const uses = potionUses(rules, edition)
  const carriedNames = new Set(carried.map((c) => c.potion.name))
  const others = HEALING_POTIONS.filter((p) => !carriedNames.has(p.name))

  const row = (label: string, sub: string, onUse: (i: number) => void, key: string) => (
    <div key={key} className="flex items-center gap-2 rounded-md bg-background/40 px-2 py-1.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{label}</p>
        <p className="text-[11px] text-muted-foreground">{sub}</p>
      </div>
      {uses.map((u, i) => (
        <Button key={u.key} size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => onUse(i)}>
          {u.label}
        </Button>
      ))}
    </div>
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Drink a potion: ${pc.name}`} title="Drink a potion of healing">
          <FlaskConical className={compact ? 'size-3.5' : undefined} />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="flex w-80 flex-col gap-1.5 p-3" aria-label="Drink a potion">
        <p className="text-xs font-semibold">{pc.name} drinks…</p>
        {carried.map(({ item, potion }) =>
          row(
            item.name,
            `${potion.dice} (max ${potion.max}) · ${item.ownerId ? 'carried' : 'party stash'}, ${item.qty} left`,
            (i) => {
              drinkPotion(pc, potion, uses[i]!, item)
              setOpen(false)
            },
            item.id
          )
        )}
        {others.map((potion) =>
          row(
            potion.name,
            `${potion.dice} (max ${potion.max}) · not from loot`,
            (i) => {
              drinkPotion(pc, potion, uses[i]!)
              setOpen(false)
            },
            potion.name
          )
        )}
        {rules.potions && <p className="text-[11px] text-muted-foreground">Potions house rule{rules.potions.maxAsAction ? ': drunk as an action, a potion heals its maximum' : ''}.</p>}
      </PopoverContent>
    </Popover>
  )
}
