import { BookCopy, Plus, Search, Skull, UserRound } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Combatant } from '@shared/domain'
import type { StatBlock } from '@shared/statblock'
import { crInfo } from '../../lib/dnd'
import { blankCombatant, combatantFromStats, copyNames } from '../../lib/encounter'
import { matchesQuery } from '../../lib/entities'
import { cn } from '../../lib/utils'
import { useCreatures } from '../../stores/codexStores'
import { monsterSrdForRules, useSrd, type SrdEdition } from '../../stores/srdStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Input, NativeSelect } from '../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { renameDeep } from '../../lib/houseRules'
import { currentRules, useActiveRules } from '../../stores/houseRulesStore'
import { MONSTER_HP_LABELS, MONSTER_HP_MODES, type MonsterHpMode } from '@shared/houseRules'

type Source = 'world' | SrdEdition

interface Option {
  key: string
  name: string
  cr: string | null
  type: string
  stats: StatBlock | null
  refId: string | null
}

/** Popover to add world creatures or SRD monsters (several copies at once). */
export function AddCreatures({ existingNames, onAdd }: { existingNames: string[]; onAdd(list: Combatant[]): void }) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState<Source>('world')
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(1)
  const hpRule = useActiveRules().monsterHp
  const [hpMode, setHpMode] = useState<MonsterHpMode>(hpRule?.mode ?? 'average')
  const creatures = useCreatures((s) => s.items)
  const srdDefault = monsterSrdForRules(useActiveCampaign()?.rules)
  const srd = useSrd((s) => (source === 'world' ? undefined : s.monsters[source]))
  const load = useSrd((s) => s.load)

  useEffect(() => {
    if (open && source !== 'world') void load(source)
  }, [open, source, load])

  // Each time it opens, hit points start from the monster hit points rule (average without it).
  useEffect(() => {
    if (open) setHpMode(hpRule?.mode ?? 'average')
  }, [open, hpRule?.mode])

  const options = useMemo<Option[]>(() => {
    const all: Option[] =
      source === 'world'
        ? creatures.map((c) => ({ key: c.id, name: c.name, cr: c.stats?.cr ?? null, type: c.stats?.type ?? c.roleplay.role, stats: c.stats, refId: c.id }))
        : (srd ?? []).map((m) => ({ key: m.slug, name: m.name, cr: m.stats.cr, type: m.stats.type, stats: m.stats, refId: null }))
    return all.filter((o) => matchesQuery(`${o.name} ${o.type} cr ${o.cr ?? ''}`, query)).slice(0, 80)
  }, [source, creatures, srd, query])

  const add = (o: Option) => {
    const n = Math.max(1, Math.min(30, count))
    const names = copyNames(o.name, n, existingNames)
    // Each copy carries its own species adjustment state (resource points, exposure, suppressions).
    const overlay = o.refId ? (creatures.find((c) => c.id === o.refId)?.overlay ?? null) : null
    const list = names.map((name) => {
      const made = o.stats
        ? { ...combatantFromStats(name, o.refId ? o.stats : renameDeep(o.stats, currentRules().terms), { refId: o.refId, hp: hpMode }), kind: o.refId ? ('creature' as const) : ('custom' as const) }
        : blankCombatant({ name, kind: 'creature', refId: o.refId })
      return overlay ? { ...made, overlay: structuredClone(overlay) } : made
    })
    onAdd(list)
    setOpen(false)
    setQuery('')
    setCount(1)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        // An empty world has nothing to pick: open on the SRD instead.
        if (o && source === 'world' && creatures.length === 0) setSource(srdDefault)
        setOpen(o)
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Skull /> Add creatures
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 p-0">
        <div className="flex gap-1 border-b border-border p-1.5" role="tablist" aria-label="Creature source">
          {(['world', '5.2', '5.1', '3.5'] as Source[]).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={source === s}
              onClick={() => setSource(s)}
              className={cn('flex-1 cursor-pointer rounded px-2 py-1 text-xs', source === s ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent')}
            >
              {s === 'world' ? 'This world' : `SRD ${s}`}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 border-b border-border px-2.5">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Goblin, cr 2, undead…"
            aria-label="Search creatures"
            className="h-9 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex items-center gap-3 border-b border-border px-2.5 py-1.5 text-xs text-muted-foreground">
          <label className="flex items-center gap-1.5">
            How many
            <Input type="number" min={1} max={30} value={count} onChange={(e) => setCount(Number(e.target.value) || 1)} className="h-7 w-14 text-center" aria-label="How many" />
          </label>
          <label className="flex items-center gap-1.5" title={hpRule ? 'Monster hit points house rule' : undefined}>
            HP
            <NativeSelect value={hpMode} onChange={(e) => setHpMode(e.target.value as MonsterHpMode)} className="h-7 w-28 text-xs" aria-label="Hit points">
              {MONSTER_HP_MODES.map((m) => (
                <option key={m} value={m}>
                  {MONSTER_HP_LABELS[m]}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
        <div className="max-h-72 overflow-y-auto p-1">
          {source !== 'world' && !srd && <p className="p-3 text-center text-xs text-muted-foreground">Loading…</p>}
          {source === 'world' && creatures.length === 0 && (
            <p className="p-3 text-center text-xs text-muted-foreground">No NPCs or monsters in this world yet. Pick from the SRD tabs.</p>
          )}
          {options.map((o) => (
            <button
              key={o.key}
              onClick={() => add(o)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              {source === 'world' ? <UserRound className="size-3.5 shrink-0 text-muted-foreground" /> : <BookCopy className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate">{o.name}</span>
              {o.cr ? (
                <span className="text-[11px] text-muted-foreground">
                  CR {o.cr}
                  {/* 3.5e XP depends on the party's levels, so only 5e blocks show it here. */}
                  {!o.stats?.d35 && ` · ${(crInfo(o.cr)?.xp ?? 0).toLocaleString()} XP`}
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">no stats</span>
              )}
              <Plus className="size-3.5 text-muted-foreground" />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
