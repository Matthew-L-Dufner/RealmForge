import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { ABILITIES, CREATURE_SIZES, isStatBlock35, type AbilityKey, type StatBlock, type StatEntry } from '@shared/statblock'
import { abilityMod, ABILITY_SHORT, CR_TABLE, crInfo, fmtMod } from '../../lib/dnd'
import { Field } from '../codex/common'
import { abilityInputMax, scoreOverMax } from '@shared/houseRules'
import { cn } from '../../lib/utils'
import { useActiveRules } from '../../stores/houseRulesStore'
import { Input, NativeSelect, Textarea } from '../ui/input'
import { StatBlockEditor35 } from './StatBlockEditor35'

type EntryKey = 'traits' | 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions'

const ENTRY_SECTIONS: { key: EntryKey; label: string; singular: string }[] = [
  { key: 'traits', label: 'Traits', singular: 'trait' },
  { key: 'actions', label: 'Actions', singular: 'action' },
  { key: 'bonusActions', label: 'Bonus Actions', singular: 'bonus action' },
  { key: 'reactions', label: 'Reactions', singular: 'reaction' },
  { key: 'legendaryActions', label: 'Legendary Actions', singular: 'legendary action' }
]

const num = (v: string, fallback = 0) => {
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : fallback
}

/** Form for every field of a stat block (5e, or 3.5e for blocks with 3.5e lines). Changes are emitted as a whole new block. */
export function StatBlockEditor({ stats, onChange }: { stats: StatBlock; onChange(stats: StatBlock): void }) {
  if (isStatBlock35(stats)) return <StatBlockEditor35 stats={stats} onChange={onChange} />
  return <StatBlockEditor5e stats={stats} onChange={onChange} />
}

function StatBlockEditor5e({ stats, onChange }: { stats: StatBlock; onChange(stats: StatBlock): void }) {
  const set = (patch: Partial<StatBlock>) => onChange({ ...stats, ...patch })
  const rules = useActiveRules()
  const info = crInfo(stats.cr)
  const setSave = (a: AbilityKey, v: string) => {
    const saves = { ...stats.saves }
    if (v.trim() === '') delete saves[a]
    else saves[a] = num(v.replace('+', ''))
    set({ saves })
  }
  const text = (key: keyof StatBlock, label: string, placeholder = '') => (
    <Field label={label} htmlFor={`sb-${key}`}>
      <Input id={`sb-${key}`} value={String(stats[key] ?? '')} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  )

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-3">
        <Field label="Size" htmlFor="sb-size">
          <NativeSelect id="sb-size" value={stats.size} onChange={(e) => set({ size: e.target.value })}>
            {CREATURE_SIZES.map((s) => (
              <option key={s}>{s}</option>
            ))}
            {!CREATURE_SIZES.includes(stats.size as never) && <option>{stats.size}</option>}
          </NativeSelect>
        </Field>
        {text('type', 'Type', 'humanoid (elf)')}
        {text('alignment', 'Alignment', 'neutral good')}
      </div>

      <div className="grid grid-cols-4 gap-3">
        <Field label="AC" htmlFor="sb-ac">
          <Input id="sb-ac" type="number" value={stats.ac} onChange={(e) => set({ ac: num(e.target.value, 10) })} />
        </Field>
        <Field label="AC note" htmlFor="sb-acnote" className="col-span-3">
          <Input id="sb-acnote" value={stats.acNote} placeholder="natural armor" onChange={(e) => set({ acNote: e.target.value })} />
        </Field>
        <Field label="HP" htmlFor="sb-hp">
          <Input id="sb-hp" type="number" value={stats.hp} onChange={(e) => set({ hp: num(e.target.value, 1) })} />
        </Field>
        <Field label="Hit dice" htmlFor="sb-hpf">
          <Input id="sb-hpf" value={stats.hpFormula} placeholder="2d8 + 2" onChange={(e) => set({ hpFormula: e.target.value })} />
        </Field>
        <Field label="Speed" htmlFor="sb-speed" className="col-span-2">
          <Input id="sb-speed" value={stats.speed} placeholder="30 ft., fly 60 ft." onChange={(e) => set({ speed: e.target.value })} />
        </Field>
      </div>

      <div>
        <div className="grid grid-cols-6 gap-2">
          {ABILITIES.map((a) => {
            const over = scoreOverMax(stats.abilities[a], rules, 'creature')
            return (
            <div
              key={a}
              title={over !== null ? `Above the ability score maximum of ${over} (house rule)` : undefined}
              className={cn('flex flex-col items-center gap-1 rounded-lg border bg-background/40 p-2', over !== null ? 'border-amber-500/70' : 'border-border')}
            >
              <label htmlFor={`sb-ab-${a}`} className="text-[11px] font-semibold text-muted-foreground">
                {ABILITY_SHORT[a]}
              </label>
              <input
                id={`sb-ab-${a}`}
                type="number"
                min={1}
                max={abilityInputMax(rules, 'creature')}
                value={stats.abilities[a]}
                onChange={(e) => set({ abilities: { ...stats.abilities, [a]: num(e.target.value, 10) } })}
                className="w-full bg-transparent text-center text-lg font-semibold tabular-nums outline-none"
              />
              <span className="text-xs text-muted-foreground">{fmtMod(abilityMod(stats.abilities[a]))}</span>
              <input
                aria-label={`${ABILITY_SHORT[a]} save bonus`}
                value={stats.saves[a] === undefined ? '' : fmtMod(stats.saves[a]!).replace('−', '-')}
                placeholder="save"
                onChange={(e) => setSave(a, e.target.value)}
                className="w-full rounded bg-background/60 text-center text-xs outline-none placeholder:text-muted-foreground/50"
              />
              {over !== null && <span className="text-[10px] text-amber-400">over {over}</span>}
            </div>
            )
          })}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">Fill in the save field only for proficient saving throws.</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {text('skills', 'Skills', 'Perception +4, Stealth +6')}
        {text('senses', 'Senses', 'darkvision 60 ft., passive Perception 14')}
        {text('vulnerabilities', 'Damage vulnerabilities')}
        {text('resistances', 'Damage resistances')}
        {text('immunities', 'Damage immunities')}
        {text('conditionImmunities', 'Condition immunities')}
        {text('languages', 'Languages', 'Common, Elvish')}
        <Field label={`Challenge${info ? ` · ${info.xp.toLocaleString()} XP · PB +${info.pb}` : ''}`} htmlFor="sb-cr">
          <NativeSelect id="sb-cr" value={stats.cr} onChange={(e) => set({ cr: e.target.value })}>
            {CR_TABLE.map((r) => (
              <option key={r.cr} value={r.cr}>
                CR {r.cr}
              </option>
            ))}
            {!CR_TABLE.some((r) => r.cr === stats.cr) && <option value={stats.cr}>CR {stats.cr}</option>}
          </NativeSelect>
        </Field>
      </div>

      {ENTRY_SECTIONS.map((s) => (
        <EntryList
          key={s.key}
          label={s.label}
          singular={s.singular}
          entries={stats[s.key]}
          onChange={(entries) => set({ [s.key]: entries })}
          extra={
            s.key === 'legendaryActions' && stats.legendaryActions.length > 0 ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Uses per round
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={stats.legendaryCount}
                  onChange={(e) => set({ legendaryCount: num(e.target.value, 3) })}
                  className="h-7 w-14 rounded border border-input bg-background/60 px-2 text-foreground"
                />
              </label>
            ) : null
          }
        />
      ))}
    </div>
  )
}

export function EntryList({
  label,
  singular,
  entries,
  onChange,
  extra
}: {
  label: string
  singular: string
  entries: StatEntry[]
  onChange(entries: StatEntry[]): void
  extra?: React.ReactNode
}) {
  const patch = (i: number, p: Partial<StatEntry>) => onChange(entries.map((e, j) => (j === i ? { ...e, ...p } : e)))
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= entries.length) return
    const next = [...entries]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    onChange(next)
  }
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-3 border-b border-primary/30 pb-1">
        <h4 className="flex-1 font-display text-sm font-semibold text-primary">{label}</h4>
        {extra}
        <button
          onClick={() => onChange([...entries, { name: '', desc: '' }])}
          className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <Plus className="size-3.5" /> Add {singular}
        </button>
      </div>
      {entries.map((e, i) => (
        <div key={i} className="group flex flex-col gap-1.5 rounded-lg border border-border bg-background/30 p-2">
          <div className="flex items-center gap-1">
            <Input
              value={e.name}
              placeholder="Name (e.g. Multiattack, Bite, Pack Tactics)"
              aria-label={`${singular} name`}
              onChange={(ev) => patch(i, { name: ev.target.value })}
              className="h-8 font-semibold"
            />
            <button aria-label="Move up" onClick={() => move(i, -1)} className="grid size-8 cursor-pointer place-items-center text-muted-foreground hover:text-foreground">
              <ArrowUp className="size-3.5" />
            </button>
            <button aria-label="Move down" onClick={() => move(i, 1)} className="grid size-8 cursor-pointer place-items-center text-muted-foreground hover:text-foreground">
              <ArrowDown className="size-3.5" />
            </button>
            <button
              aria-label={`Remove ${singular}`}
              onClick={() => onChange(entries.filter((_, j) => j !== i))}
              className="grid size-8 cursor-pointer place-items-center text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
          <Textarea
            value={e.desc}
            placeholder="Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage."
            aria-label={`${singular} description`}
            onChange={(ev) => patch(i, { desc: ev.target.value })}
            className="min-h-16 text-sm"
          />
        </div>
      ))}
    </section>
  )
}
