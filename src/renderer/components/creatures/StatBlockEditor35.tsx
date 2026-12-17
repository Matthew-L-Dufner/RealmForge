import { ABILITIES, CREATURE_SIZES_35, type AbilityKey, type StatBlock, type StatBlock35 } from '@shared/statblock'
import { abilityMod, ABILITY_SHORT, fmtMod } from '../../lib/dnd'
import { CR_OPTIONS_35 } from '../../lib/rules35'
import { Field } from '../codex/common'
import { Input, NativeSelect, Textarea } from '../ui/input'
import { EntryList } from './StatBlockEditor'

const int = (v: string, fallback = 0) => {
  const n = Number.parseInt(v.replace(/[–−]/g, '-'), 10)
  return Number.isFinite(n) ? n : fallback
}

/** Form for every line of a 3.5e stat block. Changes are emitted as a whole new block. */
export function StatBlockEditor35({ stats, onChange }: { stats: StatBlock & { d35: StatBlock35 }; onChange(stats: StatBlock): void }) {
  const d = stats.d35
  const set = (patch: Partial<StatBlock>) => {
    const next = { ...stats, ...patch }
    // The printed Hit Dice line follows the formula and average.
    onChange({ ...next, d35: { ...d, ...next.d35, hitDice: next.hpFormula ? `${next.hpFormula} (${next.hp} hp)` : `${next.hp} hp` } })
  }
  const set35 = (patch: Partial<StatBlock35>) => set({ d35: { ...d, ...patch } })
  const text = (key: 'type' | 'alignment' | 'speed' | 'skills', label: string, placeholder = '') => (
    <Field label={label} htmlFor={`sb35-${key}`}>
      <Input id={`sb35-${key}`} value={stats[key]} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  )
  const line = (key: { [K in keyof StatBlock35]: StatBlock35[K] extends string ? K : never }[keyof StatBlock35], label: string, placeholder = '', className = '') => (
    <Field label={label} htmlFor={`sb35-${key}`} className={className}>
      <Input id={`sb35-${key}`} value={d[key]} placeholder={placeholder} onChange={(e) => set35({ [key]: e.target.value })} />
    </Field>
  )
  const save = (key: 'fort' | 'ref' | 'will', label: string) => (
    <Field label={label} htmlFor={`sb35-${key}`}>
      <Input
        id={`sb35-${key}`}
        value={d[key] === null ? '' : String(d[key])}
        placeholder="—"
        onChange={(e) => set35({ [key]: e.target.value.trim() === '' ? null : int(e.target.value) })}
      />
    </Field>
  )
  const setAbility = (a: AbilityKey, v: string) => {
    const lacking = v.trim() === '' || v.trim() === '—'
    set({
      abilities: { ...stats.abilities, [a]: lacking ? 0 : Math.max(0, Math.min(99, int(v, 10))) },
      d35: { ...d, nonabilities: lacking ? [...new Set([...d.nonabilities, a])] : d.nonabilities.filter((x) => x !== a) }
    })
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-3 gap-3">
        <Field label="Size" htmlFor="sb35-size">
          <NativeSelect id="sb35-size" value={stats.size} onChange={(e) => set({ size: e.target.value })}>
            {CREATURE_SIZES_35.map((s) => (
              <option key={s}>{s}</option>
            ))}
            {!CREATURE_SIZES_35.includes(stats.size as never) && <option>{stats.size}</option>}
          </NativeSelect>
        </Field>
        {text('type', 'Type', 'Monstrous Humanoid (Earth)')}
        {text('alignment', 'Alignment', 'Usually chaotic evil')}
      </div>

      <div className="grid grid-cols-4 gap-3">
        <Field label="Hit dice" htmlFor="sb35-hd">
          <Input id="sb35-hd" value={stats.hpFormula} placeholder="4d8+19" onChange={(e) => set({ hpFormula: e.target.value })} />
        </Field>
        <Field label="HP" htmlFor="sb35-hp">
          <Input id="sb35-hp" type="number" value={stats.hp} onChange={(e) => set({ hp: Math.max(1, int(e.target.value, 1)) })} />
        </Field>
        <Field label="Initiative" htmlFor="sb35-init">
          <Input id="sb35-init" value={fmtMod(d.init).replace('−', '-')} onChange={(e) => set35({ init: int(e.target.value) })} />
        </Field>
        {text('speed', 'Speed', '30 ft. (6 squares)')}
        <Field label="AC" htmlFor="sb35-ac">
          <Input id="sb35-ac" type="number" value={stats.ac} onChange={(e) => set({ ac: int(e.target.value, 10) })} />
        </Field>
        <Field label="Touch" htmlFor="sb35-touch">
          <Input id="sb35-touch" type="number" value={d.touch} onChange={(e) => set35({ touch: int(e.target.value, 10) })} />
        </Field>
        <Field label="Flat-footed" htmlFor="sb35-ff">
          <Input id="sb35-ff" type="number" value={d.flatFooted} onChange={(e) => set35({ flatFooted: int(e.target.value, 10) })} />
        </Field>
        <Field label="AC breakdown" htmlFor="sb35-acnote">
          <Input id="sb35-acnote" value={stats.acNote} placeholder="+2 Dex, +4 natural" onChange={(e) => set({ acNote: e.target.value })} />
        </Field>
        {line('baseAttack', 'Base attack', '+4')}
        {line('grapple', 'Grapple', '+6')}
        {line('space', 'Space', '5 ft.')}
        {line('reach', 'Reach', '5 ft.')}
      </div>

      <div className="grid grid-cols-1 gap-3">
        {line('attack', 'Attack', 'Claw +6 melee (1d4+2)')}
        {line('fullAttack', 'Full attack', '2 claws +6 melee (1d4+2) and bite +4 melee (1d6+1)')}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {line('specialAttacks', 'Special attacks', 'Breath weapon, frightful presence')}
        {line('specialQualities', 'Special qualities', 'Damage reduction 10/magic, darkvision 60 ft.')}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {save('fort', 'Fort save')}
        {save('ref', 'Ref save')}
        {save('will', 'Will save')}
      </div>

      <div>
        <div className="grid grid-cols-6 gap-2">
          {ABILITIES.map((a) => {
            const lacking = d.nonabilities.includes(a)
            return (
              <div key={a} className="flex flex-col items-center gap-1 rounded-lg border border-border bg-background/40 p-2">
                <label htmlFor={`sb35-ab-${a}`} className="text-[11px] font-semibold text-muted-foreground">
                  {ABILITY_SHORT[a]}
                </label>
                <input
                  id={`sb35-ab-${a}`}
                  value={lacking ? '' : stats.abilities[a]}
                  placeholder="—"
                  onChange={(e) => setAbility(a, e.target.value)}
                  className="w-full bg-transparent text-center text-lg font-semibold tabular-nums outline-none placeholder:text-muted-foreground"
                />
                <span className="text-xs text-muted-foreground">{lacking ? '—' : fmtMod(abilityMod(stats.abilities[a]))}</span>
              </div>
            )
          })}
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">Leave a score empty for an ability the creature lacks (“Con —”).</p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {text('skills', 'Skills', 'Hide +7, Listen +4, Spot +4')}
        {line('feats', 'Feats', 'Multiattack, Toughness')}
        {line('environment', 'Environment', 'Temperate hills')}
        {line('organization', 'Organization', 'Solitary, pair, or gang (3–5)')}
        <Field label="Challenge rating" htmlFor="sb35-cr">
          <NativeSelect id="sb35-cr" value={stats.cr} onChange={(e) => set({ cr: e.target.value })}>
            {CR_OPTIONS_35.map((cr) => (
              <option key={cr} value={cr}>
                CR {cr}
              </option>
            ))}
            {!CR_OPTIONS_35.includes(stats.cr) && <option value={stats.cr}>CR {stats.cr}</option>}
          </NativeSelect>
        </Field>
        {line('treasure', 'Treasure', 'Standard')}
        {line('advancement', 'Advancement', '5–8 HD (Large)')}
        {line('levelAdjustment', 'Level adjustment', '—')}
      </div>

      <EntryList label="Special Abilities" singular="special ability" entries={stats.traits} onChange={(traits) => set({ traits })} />

      <Field label="Description" htmlFor="sb35-desc">
        <Textarea
          id="sb35-desc"
          value={d.description}
          placeholder="What it looks like, how it fights…"
          onChange={(e) => set35({ description: e.target.value })}
          className="min-h-24 text-sm"
        />
      </Field>
    </div>
  )
}
