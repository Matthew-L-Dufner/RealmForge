import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import {
  ENCHANTMENT_EFFECTS,
  entryId,
  normalizeParams,
  type Enchantment,
  type EnchantmentEffect,
  type HouseRuleKind,
  type HouseRuleParamsMap,
  type LanguageEntry,
  type TermPair
} from '@shared/houseRules'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

/* ------------------------------ small fields ----------------------------- */

function Num({ label, value, onChange, min, max, step = 1, blank, hint }: { label: string; value: number | null; onChange(v: number | null): void; min?: number; max?: number; step?: number; blank?: string; hint?: string }) {
  const [text, setText] = useState(value === null ? '' : String(value))
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input
        type="number"
        value={text}
        min={min}
        max={max}
        step={step}
        placeholder={blank}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value)
          if (e.target.value === '' && blank !== undefined) return onChange(null)
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(v)
        }}
        className="h-8"
      />
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-md bg-background/40 px-2 py-1.5 text-sm">
      <span>{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  )
}

function Text({ label, value, onChange, placeholder }: { label: string; value: string; onChange(v: string): void; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className="h-8" />
    </label>
  )
}

/** Comma-separated levels ("4, 8, 12"). */
function Levels({ label, value, onChange }: { label: string; value: number[]; onChange(v: number[]): void }) {
  const [text, setText] = useState(value.join(', '))
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input
        value={text}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value)
          const nums = e.target.value
            .split(/[,\s]+/)
            .map((x) => Number(x))
            .filter((x) => Number.isInteger(x) && x >= 1 && x <= 30)
          onChange(nums)
        }}
        className="h-8"
      />
    </label>
  )
}

const grid = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3'

/* -------------------------------- lists ---------------------------------- */

function TermsEditor({ pairs, onChange }: { pairs: TermPair[]; onChange(p: TermPair[]): void }) {
  const set = (i: number, patch: Partial<TermPair>) => onChange(pairs.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[1fr_1fr_auto_auto] gap-2 px-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        <span>Legacy term</span>
        <span>Setting name</span>
        <span title="Only replace when the capitals match">Exact case</span>
        <span />
      </div>
      {pairs.map((p, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_auto_auto] items-center gap-2">
          <Input value={p.from} onChange={(e) => set(i, { from: e.target.value })} aria-label={`Legacy term ${i + 1}`} className="h-8" />
          <Input value={p.to} onChange={(e) => set(i, { to: e.target.value })} aria-label={`Setting name ${i + 1}`} className="h-8" />
          <Switch checked={p.matchCase} onCheckedChange={(matchCase) => set(i, { matchCase })} aria-label={`Exact case for ${p.from || 'term'}`} className="mx-auto" />
          <Button size="icon-sm" variant="ghost" aria-label={`Remove ${p.from || 'term'}`} onClick={() => onChange(pairs.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button size="sm" variant="outline" className="self-start" onClick={() => onChange([...pairs, { from: '', to: '', matchCase: false }])}>
        <Plus /> Add term
      </Button>
    </div>
  )
}

function LanguagesEditor({ languages, onChange }: { languages: LanguageEntry[]; onChange(l: LanguageEntry[]): void }) {
  const set = (i: number, patch: Partial<LanguageEntry>) => onChange(languages.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[1fr_1fr_1.2fr_1.4fr_auto] gap-2 px-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        <span>Language</span>
        <span>Family</span>
        <span>Replaces</span>
        <span>Speakers</span>
        <span />
      </div>
      {languages.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_1.2fr_1.4fr_auto] items-center gap-2" data-testid="language-row">
          <Input value={l.name} onChange={(e) => set(i, { name: e.target.value })} aria-label={`Language ${i + 1}`} className="h-8" />
          <Input value={l.family} onChange={(e) => set(i, { family: e.target.value })} aria-label={`Family of ${l.name}`} className="h-8" />
          <Input
            defaultValue={l.replaces.join(', ')}
            onChange={(e) =>
              set(i, {
                replaces: e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
              })
            }
            placeholder="Legacy names, comma separated"
            aria-label={`Languages ${l.name} replaces`}
            className="h-8"
          />
          <Input value={l.notes} onChange={(e) => set(i, { notes: e.target.value })} aria-label={`Speakers of ${l.name}`} className="h-8" />
          <Button size="icon-sm" variant="ghost" aria-label={`Remove ${l.name || 'language'}`} onClick={() => onChange(languages.filter((_, j) => j !== i))}>
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button size="sm" variant="outline" className="self-start" onClick={() => onChange([...languages, { name: '', family: languages.at(-1)?.family ?? '', replaces: [], notes: '' }])}>
        <Plus /> Add language
      </Button>
    </div>
  )
}

const EFFECT_LABEL: Record<EnchantmentEffect, string> = {
  keen: 'Keen (threat range)',
  bleed: 'Bleed on a crit',
  concussive: 'Extra dice on a hit / near miss',
  sharpness: 'Extra damage on a crit',
  note: 'Note only'
}

function EnchantmentsEditor({ items, onChange }: { items: Enchantment[]; onChange(i: Enchantment[]): void }) {
  const set = (i: number, patch: Partial<Enchantment>) => onChange(items.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  return (
    <div className="flex flex-col gap-2">
      {items.map((e, i) => (
        <div key={e.id} className="flex flex-col gap-2 rounded-lg border border-border bg-background/40 p-2" data-testid="enchantment-row">
          <div className="grid grid-cols-[1.2fr_1.2fr_7rem_auto] items-end gap-2">
            <Text label="Name" value={e.name} onChange={(name) => set(i, { name })} />
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Effect</span>
              <NativeSelect value={e.effect} onChange={(ev) => set(i, { effect: ev.target.value as EnchantmentEffect })} aria-label={`Effect of ${e.name}`} className="h-8">
                {ENCHANTMENT_EFFECTS.map((k) => (
                  <option key={k} value={k}>
                    {EFFECT_LABEL[k]}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <Num label="Cost (gp)" value={e.costGp} min={0} onChange={(v) => set(i, { costGp: v ?? 0 })} />
            <Button size="icon-sm" variant="ghost" aria-label={`Remove ${e.name}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
            {e.effect === 'keen' && <Num label="Doublings" value={e.keenSteps} min={0} max={4} onChange={(v) => set(i, { keenSteps: v ?? 0 })} />}
            {(e.effect === 'bleed' || e.effect === 'concussive') && <Text label="Dice" value={e.dice} onChange={(dice) => set(i, { dice })} placeholder="2d6" />}
            {e.effect === 'bleed' && <Num label="Rounds" value={e.rounds} min={0} onChange={(v) => set(i, { rounds: v ?? 0 })} />}
            {e.effect === 'concussive' && <Num label="Within … of AC" value={e.within} min={0} onChange={(v) => set(i, { within: v ?? 0 })} />}
            {e.effect === 'sharpness' && <Num label="Extra damage" value={e.bonus} onChange={(v) => set(i, { bonus: v ?? 0 })} />}
            <Text
              label="Weapon damage types"
              value={e.damageTypes.join(', ')}
              onChange={(v) =>
                set(i, {
                  damageTypes: v
                    .split(',')
                    .map((x) => x.trim().toLowerCase())
                    .filter(Boolean)
                })
              }
              placeholder="any"
            />
          </div>
          <Text label="Effect text" value={e.text} onChange={(text) => set(i, { text })} />
        </div>
      ))}
      <Button
        size="sm"
        variant="outline"
        className="self-start"
        onClick={() =>
          onChange([
            ...items,
            { id: entryId('New enchantment', items.map((x) => x.id)), name: 'New enchantment', effect: 'sharpness', keenSteps: 0, dice: '', rounds: 0, within: 0, bonus: 5, damageTypes: [], costGp: 0, text: '' }
          ])
        }
      >
        <Plus /> Add enchantment
      </Button>
    </div>
  )
}

/* -------------------------------- editor --------------------------------- */

/** The settings of one house rule; every change is saved (validated in Main). */
export function RuleParams<K extends HouseRuleKind>({ kind, params, onChange }: { kind: K; params: HouseRuleParamsMap[K]; onChange(p: HouseRuleParamsMap[K]): void }) {
  const p = params as unknown as Record<string, unknown>
  const set = (patch: Record<string, unknown>) => onChange(normalizeParams(kind, { ...p, ...patch }) as HouseRuleParamsMap[K])
  const raw = (patch: Record<string, unknown>) => onChange({ ...p, ...patch } as HouseRuleParamsMap[K])

  switch (kind) {
    case 'traitSaveDc': {
      const v = params as HouseRuleParamsMap['traitSaveDc']
      return (
        <div className={grid}>
          <Num label="Base DC" value={v.base} min={0} onChange={(base) => set({ base })} />
          <Toggle label="Add character level" checked={v.addLevel} onChange={(addLevel) => set({ addLevel })} />
          <Toggle label="Add proficiency bonus" checked={v.addProficiency} onChange={(addProficiency) => set({ addProficiency })} />
        </div>
      )
    }
    case 'naturalArmor': {
      const v = params as HouseRuleParamsMap['naturalArmor']
      return (
        <div className={grid}>
          <Num label="Max DEX from natural armor" value={v.maxDex} min={0} blank="no cap" hint="Leave empty for no cap" onChange={(maxDex) => set({ maxDex })} />
        </div>
      )
    }
    case 'scaling': {
      const v = params as HouseRuleParamsMap['scaling']
      return (
        <div className={grid}>
          <Levels label="Combat scaling at levels" value={v.combatLevels} onChange={(combatLevels) => raw({ combatLevels })} />
          <Levels label="Magic progression +1 at levels" value={v.magicLevels} onChange={(magicLevels) => raw({ magicLevels })} />
          <Num label="Magic progression at 1st level" value={v.magicBase} min={0} onChange={(magicBase) => set({ magicBase })} />
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">3.5e campaigns</span>
            <NativeSelect value={v.legacy35} onChange={(e) => set({ legacy35: e.target.value })} aria-label="3.5e scaling" className="h-8">
              <option value="unified">Unified schedule (magic keeps every 3)</option>
              <option value="every3">Every 3 levels for everything</option>
            </NativeSelect>
          </label>
        </div>
      )
    }
    case 'dimLight': {
      const v = params as HouseRuleParamsMap['dimLight']
      return (
        <div className={grid}>
          <Text label="Trait name" value={v.name} onChange={(name) => raw({ name })} />
          <Text label="Replaces" value={v.replaces} onChange={(replaces) => raw({ replaces })} />
          <Num label="Dim light penalty" value={v.penalty} min={0} onChange={(penalty) => set({ penalty })} hint="To passive Perception without the trait" />
        </div>
      )
    }
    case 'terms':
      return <TermsEditor pairs={(params as HouseRuleParamsMap['terms']).pairs} onChange={(pairs) => raw({ pairs })} />
    case 'languages':
      return <LanguagesEditor languages={(params as HouseRuleParamsMap['languages']).languages} onChange={(languages) => raw({ languages })} />
    case 'travelScale': {
      const v = params as HouseRuleParamsMap['travelScale']
      return (
        <div className={grid}>
          <Num label="Miles per hex" value={v.milesPerHex} min={0.01} step={0.01} onChange={(milesPerHex) => set({ milesPerHex })} />
        </div>
      )
    }
    case 'renown': {
      const v = params as HouseRuleParamsMap['renown']
      return (
        <div className={grid}>
          <Num label="Renown needed" value={v.threshold} min={0} onChange={(threshold) => set({ threshold })} />
        </div>
      )
    }
    case 'twoActions': {
      const v = params as HouseRuleParamsMap['twoActions']
      return (
        <div className={grid}>
          <Num label="From character level" value={v.level} min={1} max={30} onChange={(level) => set({ level })} />
          <Num label="Actions per turn" value={v.actions} min={1} max={5} onChange={(actions) => set({ actions })} />
          <Num label="Creatures from CR" value={v.creatureCr} min={0} step={0.125} onChange={(creatureCr) => set({ creatureCr })} />
        </div>
      )
    }
    case 'opportunityAttacks': {
      const v = params as HouseRuleParamsMap['opportunityAttacks']
      return (
        <div className={grid}>
          <Num label="Move longer than (ft)" value={v.minMove} min={0} step={5} onChange={(minMove) => set({ minMove })} />
        </div>
      )
    }
    case 'charging': {
      const v = params as HouseRuleParamsMap['charging']
      return (
        <div className={grid}>
          <Text label="Feat that allows it" value={v.feat} onChange={(feat) => raw({ feat })} />
        </div>
      )
    }
    case 'downed': {
      const v = params as HouseRuleParamsMap['downed']
      return (
        <div className={grid}>
          <Num label="Allowed failed death saves" value={v.maxFailed} min={0} max={2} onChange={(maxFailed) => set({ maxFailed })} />
          <Toggle label="Can stabilize" checked={v.stabilize} onChange={(stabilize) => set({ stabilize })} />
          <Toggle label="Can give Heroic Inspiration" checked={v.inspire} onChange={(inspire) => set({ inspire })} />
          <Toggle label="Once each time downed" checked={v.oncePerDowned} onChange={(oncePerDowned) => set({ oncePerDowned })} />
        </div>
      )
    }
    case 'tempHp': {
      const v = params as HouseRuleParamsMap['tempHp']
      return (
        <div className={grid}>
          <Num label="Stack up to" value={v.cap} min={0} onChange={(cap) => set({ cap })} />
        </div>
      )
    }
    case 'enchantments': {
      const v = params as HouseRuleParamsMap['enchantments']
      return (
        <div className="flex flex-col gap-3">
          <div className={grid}>
            <Num label="Keen can't go past (natural roll)" value={v.keenFloor} min={2} max={20} onChange={(keenFloor) => set({ keenFloor })} hint={`Widest threat range: ${v.keenFloor}–20`} />
          </div>
          <EnchantmentsEditor items={v.items} onChange={(items) => raw({ items })} />
        </div>
      )
    }
    case 'materials': {
      const v = params as HouseRuleParamsMap['materials']
      return (
        <div className="flex flex-col gap-3">
          <Label>Masterwork</Label>
          <div className={grid}>
            <Num label="Weapon: attack bonus" value={v.masterworkAttack} onChange={(masterworkAttack) => set({ masterworkAttack })} />
            <Num label="Armor: bonus to saves" value={v.masterworkSaves} onChange={(masterworkSaves) => set({ masterworkSaves })} />
            <Num label="Extra cost (gp)" value={v.masterworkCostGp} min={0} onChange={(masterworkCostGp) => set({ masterworkCostGp })} />
          </div>
          <Label>Light armor metal</Label>
          <div className={grid}>
            <Text label="Name" value={v.lightMetal} onChange={(lightMetal) => raw({ lightMetal })} />
            <Num label="Categories lighter" value={v.lightMetalSteps} min={0} max={3} onChange={(lightMetalSteps) => set({ lightMetalSteps })} />
            <Num label="Max DEX bonus +" value={v.lightMetalMaxDex} min={0} onChange={(lightMetalMaxDex) => set({ lightMetalMaxDex })} />
          </div>
          <Toggle label="Adamantine weapons: hits on constructs are critical hits" checked={v.adamantineConstructs} onChange={(adamantineConstructs) => set({ adamantineConstructs })} />
        </div>
      )
    }
    case 'reference': {
      const v = params as HouseRuleParamsMap['reference']
      return <Toggle label="Pending (not finalized)" checked={v.pending} onChange={(pending) => set({ pending })} />
    }
    case 'delay':
    case 'freeSpeech':
      return <p className="text-xs text-muted-foreground">No settings.</p>
  }
  return null
}
