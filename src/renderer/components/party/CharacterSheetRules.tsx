import { Award, Crosshair, HeartPulse, Languages, Plus, Shield, ShieldCheck, Sparkle, TrendingUp, TriangleAlert, Wand2, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { CharacterPatch, CharacterRecord, GameRules } from '@shared/domain'
import type { ActiveRules } from '@shared/houseRules'
import { ARMOR_KINDS, type ArmorKind, type Material, type PcArmor, type PcAttack, type PcSheet, type RenownEntry, type ScalingFeature } from '@shared/pcSheet'
import { ABILITIES, type AbilityKey } from '@shared/statblock'
import { ABILITY_SHORT, fmtMod } from '../../lib/dnd'
import {
  ARMOR_35,
  ARMOR_5E,
  attackBonus,
  attackEnchantments,
  critHealThreshold,
  damageBonus,
  factionsOf,
  featureValue,
  keenSteps,
  languageNames,
  renamedLanguage,
  renownIssues,
  threatRange,
  threatText,
  traitSaveDc
} from '../../lib/houseRules'
import { cn } from '../../lib/utils'
import { useWiki } from '../../stores/codexStores'
import { useOverlayView } from '../../stores/overlayStore'
import { characterSaves, overlayArmorBreakdown } from '../../lib/speciesOverlays'
import { openEntity } from '../../stores/entityIndex'
import { Button } from '../ui/button'
import { ProfessionsSection } from './ProfessionsSection'
import { Input, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

const newId = () => Math.random().toString(36).slice(2, 10)
const int = (v: string, fallback = 0) => {
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : fallback
}

function Section({ icon, title, children, aside, label }: { icon: ReactNode; title: string; children: ReactNode; aside?: ReactNode; label?: string }) {
  return (
    <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-background/30 p-3" aria-label={label ?? title}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-primary [&_svg]:size-4">{icon}</span>
        <h3 className="flex-1 font-display text-sm font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Small({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-[11px] text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

const MATERIAL_LABEL = (m: Material, rules: ActiveRules) =>
  m === 'masterwork' ? 'Masterwork' : m === 'lightMetal' ? rules.materials?.lightMetal || 'Light metal' : m === 'adamantine' ? 'Adamantine' : 'Ordinary'

/* -------------------------------- languages ------------------------------ */

function LanguagesSection({ pc, rules, setSheet }: { pc: CharacterRecord; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const [draft, setDraft] = useState('')
  const names = languageNames(rules)
  const langs = pc.sheet.languages
  const add = (raw: string) => {
    const name = raw.trim()
    if (!name || langs.some((l) => l.toLowerCase() === name.toLowerCase())) return setDraft('')
    setSheet({ languages: [...langs, name] })
    setDraft('')
  }
  const legacy = langs.map((l) => ({ from: l, to: renamedLanguage(l, rules) })).filter((x): x is { from: string; to: string } => !!x.to)
  const fixAll = () => setSheet({ languages: [...new Set(langs.map((l) => renamedLanguage(l, rules) ?? l))] })
  const listId = `langs-${pc.id}`
  return (
    <Section
      icon={<Languages />}
      title="Languages"
      aside={
        legacy.length > 0 && (
          <Button size="sm" variant="outline" className="h-7" onClick={fixAll} title={legacy.map((x) => `${x.from} → ${x.to}`).join(', ')}>
            Use the setting’s names ({legacy.length})
          </Button>
        )
      }
    >
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-input bg-background/60 px-2 py-1">
        {langs.map((l) => {
          const to = renamedLanguage(l, rules)
          return (
            <span key={l} className={cn('flex items-center gap-1 rounded px-1.5 py-0.5 text-xs', to ? 'bg-amber-500/15 text-amber-300' : 'bg-secondary')} title={to ? `Called ${to} in this setting` : undefined}>
              {l}
              {to && <span className="text-[10px]">→ {to}</span>}
              <button aria-label={`Remove language ${l}`} onClick={() => setSheet({ languages: langs.filter((x) => x !== l) })} className="cursor-pointer text-muted-foreground hover:text-foreground">
                <X className="size-3" />
              </button>
            </span>
          )
        })}
        <input
          value={draft}
          list={names.length ? listId : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add(draft.replace(/,$/, ''))
            } else if (e.key === 'Backspace' && !draft && langs.length) setSheet({ languages: langs.slice(0, -1) })
          }}
          onBlur={() => add(draft)}
          placeholder={langs.length ? '' : names.length ? 'Add a language of the setting…' : 'Add a language…'}
          aria-label="Add language"
          className="h-6 min-w-24 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
        />
        {names.length > 0 && (
          <datalist id={listId}>
            {rules.languages.map((l) => (
              <option key={l.name} value={l.name}>
                {[l.family, l.notes].filter(Boolean).join(' · ')}
              </option>
            ))}
          </datalist>
        )}
      </div>
    </Section>
  )
}

/* ---------------------------------- armor -------------------------------- */

function ArmorSection({ pc, edition, rules, setSheet }: { pc: CharacterRecord; edition: GameRules; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const a = pc.sheet.armor
  const setArmor = (patch: Partial<PcArmor>) => setSheet({ armor: { ...a, ...patch } })
  const view = useOverlayView(pc.overlay, { abilities: pc.abilities, level: pc.level })
  const { base: result, ac, note } = overlayArmorBreakdown(pc, edition, rules, view)
  const presets = edition === '3.5e' ? ARMOR_35 : ARMOR_5E
  const worn = a.kind === 'light' || a.kind === 'medium' || a.kind === 'heavy'
  const materials: Material[] = ['', 'masterwork', 'lightMetal', 'adamantine']
  return (
    <Section
      icon={<Shield />}
      title="Armor Class"
      aside={
        <label className="flex items-center gap-2 text-xs text-muted-foreground" title="Work Armor Class out from armor, DEX, shield and materials">
          From armor
          <Switch checked={a.auto} onCheckedChange={(auto) => setArmor({ auto })} aria-label="Armor Class from armor" />
        </label>
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Small label="Armor">
          <NativeSelect
            value={a.kind}
            aria-label="Armor type"
            onChange={(e) => {
              const kind = e.target.value as ArmorKind
              setArmor({ kind, ...(kind === 'natural' && edition !== '3.5e' && a.base < 11 ? { base: 13, name: a.name || 'Natural armor' } : {}), ...(kind === 'none' ? { name: '', maxDex: null } : {}) })
            }}
            className="h-8"
          >
            {ARMOR_KINDS.filter((k) => edition !== '3.5e' || k !== 'natural').map((k) => (
              <option key={k} value={k}>
                {k === 'none' ? 'No armor' : k === 'natural' ? 'Natural armor (13 + DEX…)' : `${k[0]!.toUpperCase()}${k.slice(1)} armor`}
              </option>
            ))}
          </NativeSelect>
        </Small>
        {worn && (
          <Small label="Preset">
            <NativeSelect
              value=""
              aria-label="Armor preset"
              onChange={(e) => {
                const p = presets.find((x) => x.name === e.target.value)
                if (p) setArmor({ name: p.name, kind: p.kind, base: p.base, maxDex: p.maxDex })
              }}
              className="h-8"
            >
              <option value="">Choose…</option>
              {presets.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} ({edition === '3.5e' ? `+${p.base}` : p.base}
                  {p.maxDex !== null && edition === '3.5e' ? `, DEX +${p.maxDex}` : ''})
                </option>
              ))}
            </NativeSelect>
          </Small>
        )}
        {a.kind !== 'none' && (
          <Small label="Name">
            <Input value={a.name} onChange={(e) => setArmor({ name: e.target.value })} className="h-8" aria-label="Armor name" />
          </Small>
        )}
        {a.kind !== 'none' && (
          <Small label={edition === '3.5e' ? 'Armor bonus' : a.kind === 'natural' ? 'Base (13 + DEX)' : 'Base AC'}>
            <Input type="number" min={0} value={a.base} onChange={(e) => setArmor({ base: int(e.target.value) })} className="h-8" aria-label="Armor base" />
          </Small>
        )}
        {worn && (
          <Small label="Max DEX">
            <Input
              type="number"
              min={0}
              value={a.maxDex ?? ''}
              placeholder={edition === '3.5e' ? '—' : a.kind === 'light' ? 'none' : a.kind === 'medium' ? '2' : '0'}
              onChange={(e) => setArmor({ maxDex: e.target.value === '' ? null : int(e.target.value) })}
              className="h-8"
              aria-label="Armor max DEX"
            />
          </Small>
        )}
        {worn && (
          <Small label="Material">
            <NativeSelect value={a.material} onChange={(e) => setArmor({ material: e.target.value as Material })} className="h-8" aria-label="Armor material">
              {materials.map((m) => (
                <option key={m} value={m}>
                  {MATERIAL_LABEL(m, rules)}
                </option>
              ))}
            </NativeSelect>
          </Small>
        )}
        <Small label="Shield">
          <Input type="number" min={0} value={a.shield} onChange={(e) => setArmor({ shield: int(e.target.value) })} className="h-8" aria-label="Shield bonus" />
        </Small>
        {edition === '3.5e' && (
          <Small label="Natural armor">
            <Input type="number" min={0} value={a.natural} onChange={(e) => setArmor({ natural: int(e.target.value) })} className="h-8" aria-label="Natural armor bonus" />
          </Small>
        )}
        <Small label="Other bonus">
          <Input type="number" value={a.bonus} onChange={(e) => setArmor({ bonus: int(e.target.value) })} className="h-8" aria-label="Other AC bonus" />
        </Small>
      </div>
      <p className="text-xs" data-testid="armor-ac">
        <span className={cn('font-semibold', a.auto ? 'text-primary' : 'text-foreground')}>AC {ac}</span>
        <span className="text-muted-foreground"> = {result.parts.map((p) => `${p.label} ${p.value >= 0 && p !== result.parts[0] ? '+' : ''}${p.value}`).join(' ')}</span>
        {note && <span className="text-muted-foreground"> · {note}</span>}
        {!a.auto && ac !== pc.ac && <span className="text-muted-foreground"> · the sheet says {pc.ac} (switch on “From armor” to use this)</span>}
      </p>
      {result.notes.map((n) => (
        <p key={n} className="text-[11px] text-muted-foreground">
          {n}
        </p>
      ))}
    </Section>
  )
}

/* ---------------------------------- saves -------------------------------- */

function SavesSection({ pc, edition, rules, setSheet }: { pc: CharacterRecord; edition: GameRules; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const view = useOverlayView(pc.overlay, { abilities: pc.abilities, level: pc.level })
  const saves = characterSaves(pc, edition, rules, view)
  const dcAbility = pc.sheet.traitAbility
  const trait = rules.traitSaveDc ? (dcAbility ? traitSaveDc(pc, dcAbility, rules) : null) : null
  return (
    <Section
      icon={<ShieldCheck />}
      title="Saving throws"
      aside={
        rules.traitSaveDc && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Trait save DC
            <NativeSelect value={dcAbility ?? ''} onChange={(e) => setSheet({ traitAbility: (e.target.value || null) as AbilityKey | null })} className="h-7 w-20 text-xs" aria-label="Trait save ability">
              <option value="">—</option>
              {ABILITIES.map((k) => (
                <option key={k} value={k}>
                  {ABILITY_SHORT[k]}
                </option>
              ))}
            </NativeSelect>
            {trait !== null && (
              <span className="font-semibold text-primary" data-testid="trait-dc">
                DC {trait}
              </span>
            )}
          </label>
        )
      }
    >
      <div className={cn('grid gap-2', edition === '3.5e' ? 'grid-cols-3' : 'grid-cols-6')}>
        {saves.map((s) =>
          edition === '3.5e' ? (
            <label key={s.key} className="flex flex-col items-center gap-0.5 rounded-lg border border-border bg-background/40 p-2">
              <span className="text-[11px] font-semibold text-muted-foreground">{s.label}</span>
              <span className="text-lg font-semibold tabular-nums">{fmtMod(s.value)}</span>
              <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                base
                <input
                  type="number"
                  value={pc.sheet.baseSaves[s.key as 'fort' | 'ref' | 'will']}
                  onChange={(e) => setSheet({ baseSaves: { ...pc.sheet.baseSaves, [s.key]: int(e.target.value) } })}
                  aria-label={`${s.label} base save`}
                  className="w-8 bg-transparent text-center tabular-nums outline-none"
                />
              </span>
            </label>
          ) : (
            <button
              key={s.key}
              onClick={() => setSheet({ saveProf: s.proficient ? pc.sheet.saveProf.filter((k) => k !== s.key) : [...pc.sheet.saveProf, s.key as AbilityKey] })}
              aria-pressed={s.proficient}
              aria-label={`${s.label} save proficiency`}
              title={s.proficient ? 'Proficient (click to remove)' : 'Click to mark proficient'}
              className={cn('flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border p-2', s.proficient ? 'border-primary/60 bg-primary/10' : 'border-border bg-background/40')}
            >
              <span className="text-[11px] font-semibold text-muted-foreground">{s.label}</span>
              <span className="text-lg font-semibold tabular-nums">{fmtMod(s.value)}</span>
            </button>
          )
        )}
      </div>
      {rules.materials && pc.sheet.armor.material === 'masterwork' && pc.sheet.armor.kind !== 'none' && pc.sheet.armor.kind !== 'natural' && (
        <p className="text-[11px] text-muted-foreground">Masterwork armor: +{rules.materials.masterworkSaves} to saves (included).</p>
      )}
    </Section>
  )
}

/* --------------------------------- attacks ------------------------------- */

function AttackRow({ pc, attack, edition, rules, onChange, onRemove }: { pc: CharacterRecord; attack: PcAttack; edition: GameRules; rules: ActiveRules; onChange(p: Partial<PcAttack>): void; onRemove(): void }) {
  const bonus = attackBonus(pc, attack, edition, rules)
  const dmg = damageBonus(pc, attack)
  const ench = attackEnchantments(attack, rules)
  const threat = threatRange(attack.critRange, keenSteps(attack, rules), rules.keenFloor)
  const unknown = attack.enchantments.filter((id) => !rules.enchantments.some((e) => e.id === id))
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-background/40 p-2" data-testid="attack-row">
      <div className="grid grid-cols-[1.4fr_5rem_1fr_1fr_auto] items-end gap-2">
        <Small label="Weapon">
          <Input value={attack.name} onChange={(e) => onChange({ name: e.target.value })} className="h-8" aria-label="Weapon name" />
        </Small>
        <Small label="Ability">
          <NativeSelect value={attack.ability} onChange={(e) => onChange({ ability: e.target.value as AbilityKey })} className="h-8" aria-label={`${attack.name} ability`}>
            {ABILITIES.map((k) => (
              <option key={k} value={k}>
                {ABILITY_SHORT[k]}
              </option>
            ))}
          </NativeSelect>
        </Small>
        <Small label="Damage">
          <Input value={attack.damage} onChange={(e) => onChange({ damage: e.target.value })} className="h-8" aria-label={`${attack.name} damage dice`} placeholder="1d8" />
        </Small>
        <Small label="Type">
          <Input value={attack.damageType} onChange={(e) => onChange({ damageType: e.target.value })} className="h-8" aria-label={`${attack.name} damage type`} placeholder="slashing" list="rf-damage-types" />
        </Small>
        <Button size="icon-sm" variant="ghost" aria-label={`Remove ${attack.name}`} onClick={onRemove}>
          <X />
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {edition !== '3.5e' && (
          <label className="flex items-end gap-1.5 pb-1.5 text-xs">
            <input type="checkbox" checked={attack.proficient} onChange={(e) => onChange({ proficient: e.target.checked })} className="accent-[var(--color-primary)]" />
            Proficient
          </label>
        )}
        <Small label={edition === '3.5e' ? 'BAB / other' : 'Other to hit'}>
          <Input type="number" value={attack.toHit} onChange={(e) => onChange({ toHit: int(e.target.value) })} className="h-8" aria-label={`${attack.name} other attack bonus`} />
        </Small>
        <Small label="Magic +">
          <Input type="number" value={attack.bonus} onChange={(e) => onChange({ bonus: int(e.target.value) })} className="h-8" aria-label={`${attack.name} magic bonus`} />
        </Small>
        <Small label="Crit from">
          <Input type="number" min={2} max={20} value={attack.critRange} onChange={(e) => onChange({ critRange: Math.max(2, Math.min(20, int(e.target.value, 20))) })} className="h-8" aria-label={`${attack.name} critical range`} />
        </Small>
        {edition === '3.5e' && (
          <Small label="Crit ×">
            <Input type="number" min={2} max={6} value={attack.critMult} onChange={(e) => onChange({ critMult: Math.max(2, Math.min(6, int(e.target.value, 2))) })} className="h-8" aria-label={`${attack.name} critical multiplier`} />
          </Small>
        )}
        <Small label="Material">
          <NativeSelect value={attack.material} onChange={(e) => onChange({ material: e.target.value as Material })} className="h-8" aria-label={`${attack.name} material`}>
            {(['', 'masterwork', 'adamantine'] as Material[]).map((m) => (
              <option key={m} value={m}>
                {MATERIAL_LABEL(m, rules)}
              </option>
            ))}
          </NativeSelect>
        </Small>
      </div>
      {(rules.enchantments.length > 0 || attack.enchantments.length > 0) && (
        <div className="flex flex-wrap items-center gap-1">
          <Wand2 className="size-3.5 text-muted-foreground" />
          {ench.map(({ enchantment: e, fits }) => (
            <span key={e.id} className={cn('flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]', fits ? 'bg-primary/15 text-primary' : 'bg-destructive/15 text-destructive')} title={fits ? e.text : `${e.text} — needs a ${e.damageTypes.join(' or ')} weapon`}>
              {e.name}
              {!fits && <TriangleAlert className="size-3" />}
              <button aria-label={`Remove ${e.name}`} onClick={() => onChange({ enchantments: attack.enchantments.filter((x) => x !== e.id) })} className="cursor-pointer">
                <X className="size-3" />
              </button>
            </span>
          ))}
          {unknown.map((id) => (
            <span key={id} className="flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground" title="Not in the house rules in effect">
              {id}
              <button aria-label={`Remove ${id}`} onClick={() => onChange({ enchantments: attack.enchantments.filter((x) => x !== id) })} className="cursor-pointer">
                <X className="size-3" />
              </button>
            </span>
          ))}
          {rules.enchantments.length > 0 && (
            <NativeSelect
              value=""
              onChange={(e) => e.target.value && onChange({ enchantments: [...attack.enchantments, e.target.value] })}
              className="h-7 w-auto text-[11px]"
              aria-label={`Add enchantment to ${attack.name}`}
            >
              <option value="">+ Enchantment</option>
              {rules.enchantments
                .filter((e) => !attack.enchantments.includes(e.id))
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
            </NativeSelect>
          )}
        </div>
      )}
      <p className="text-xs" data-testid="attack-summary">
        <span className="font-semibold text-primary">{fmtMod(bonus.total)} to hit</span>
        <span className="text-muted-foreground">
          {' · '}
          {attack.damage}
          {dmg ? fmtMod(dmg) : ''} {attack.damageType}
          {' · crit '}
          {threatText(threat)}
          {edition === '3.5e' ? ` ×${attack.critMult}` : ''}
        </span>
      </p>
    </div>
  )
}

function AttacksSection({ pc, edition, rules, setSheet }: { pc: CharacterRecord; edition: GameRules; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const attacks = pc.sheet.attacks
  const setAttack = (i: number, patch: Partial<PcAttack>) => setSheet({ attacks: attacks.map((a, j) => (j === i ? { ...a, ...patch } : a)) })
  const add = () =>
    setSheet({
      attacks: [
        ...attacks,
        { id: newId(), name: `Weapon ${attacks.length + 1}`, ability: 'str', proficient: true, bonus: 0, toHit: 0, damage: '1d8', damageType: 'slashing', critRange: 20, critMult: 2, material: '', enchantments: [] }
      ]
    })
  return (
    <Section
      icon={<Crosshair />}
      title="Attacks"
      aside={
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={add}>
          <Plus /> Add attack
        </Button>
      }
    >
      {attacks.length === 0 ? (
        <p className="text-xs text-muted-foreground">Weapons here are rolled from the combat tracker with the house rules (enchantments, materials, critical hits).</p>
      ) : (
        attacks.map((a, i) => (
          <AttackRow key={a.id} pc={pc} attack={a} edition={edition} rules={rules} onChange={(p) => setAttack(i, p)} onRemove={() => setSheet({ attacks: attacks.filter((_, j) => j !== i) })} />
        ))
      )}
      <datalist id="rf-damage-types">
        {['bludgeoning', 'piercing', 'slashing', 'acid', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'poison', 'psychic', 'radiant', 'thunder'].map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </Section>
  )
}

/* ---------------------------- critical healing ---------------------------- */

function CritHealingSection({ pc, rules, setSheet }: { pc: CharacterRecord; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const rule = rules.critHealing!
  const effective = critHealThreshold(pc, rules)
  const fromWeapon = rule.threatRanges && effective < Math.min(rule.threshold, pc.sheet.critRange)
  return (
    <Section icon={<HeartPulse />} title="Critical healing" label="Critical healing">
      <div className="flex flex-wrap items-end gap-3">
        <Small label="Critical range (features, feats, items)">
          <span className="flex items-center gap-1">
            <Input
              type="number"
              min={2}
              max={20}
              value={pc.sheet.critRange}
              onChange={(e) => setSheet({ critRange: Math.max(2, Math.min(20, int(e.target.value, 20))) })}
              className="h-8 w-16 text-center"
              aria-label="Critical range"
              disabled={!rule.threatRanges}
            />
            <span className="text-sm">–20</span>
          </span>
        </Small>
        <p className="pb-1.5 text-xs text-muted-foreground" data-testid="heal-crit">
          This character’s healing crits on{' '}
          <span className="font-semibold text-primary">
            {effective}
            {effective < 20 ? '–20' : ''}
          </span>{' '}
          (×{rule.multiplier}){fromWeapon ? ', from a weapon’s threat range' : ''}
          {!rule.threatRanges ? '; expanded ranges don’t count in this setting' : ''}.
        </p>
      </div>
    </Section>
  )
}

/* --------------------------------- scaling ------------------------------- */

function ScalingSection({ pc, rules, setSheet }: { pc: CharacterRecord; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const features = pc.sheet.features
  const setFeature = (i: number, patch: Partial<ScalingFeature>) => setSheet({ features: features.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  return (
    <Section
      icon={<TrendingUp />}
      title="Scaling features"
      aside={
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setSheet({ features: [...features, { id: newId(), name: 'Feature', schedule: 'combat', base: '1d6', step: '1d6' }] })}>
          <Plus /> Add feature
        </Button>
      }
    >
      {features.length === 0 && <p className="text-xs text-muted-foreground">Dice or numbers that grow with level (sneak attack dice, damage reduction, a signature spell’s uses). The app works out the current value and tells you on level-up.</p>}
      {features.map((f, i) => {
        const v = featureValue(f, pc.level, rules)
        return (
          <div key={f.id} className="grid grid-cols-[1.4fr_8rem_5rem_5rem_1fr_auto] items-end gap-2" data-testid="feature-row">
            <Small label="Feature">
              <Input value={f.name} onChange={(e) => setFeature(i, { name: e.target.value })} className="h-8" aria-label="Feature name" />
            </Small>
            <Small label="Schedule">
              <NativeSelect value={f.schedule} onChange={(e) => setFeature(i, { schedule: e.target.value as ScalingFeature['schedule'] })} className="h-8" aria-label={`${f.name} schedule`}>
                <option value="combat">Combat</option>
                <option value="magic">Magic</option>
              </NativeSelect>
            </Small>
            <Small label="At 1st">
              <Input value={f.base} onChange={(e) => setFeature(i, { base: e.target.value })} className="h-8" aria-label={`${f.name} base`} />
            </Small>
            <Small label="Step">
              <Input value={f.step} onChange={(e) => setFeature(i, { step: e.target.value })} className="h-8" aria-label={`${f.name} step`} />
            </Small>
            <div className="pb-1.5 text-xs" data-testid="feature-value">
              <span className="font-semibold text-primary">{v.value}</span>
              <span className="text-muted-foreground">{v.next ? ` · next at ${v.next}` : ' · max'}</span>
            </div>
            <Button size="icon-sm" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => setSheet({ features: features.filter((_, j) => j !== i) })}>
              <X />
            </Button>
          </div>
        )
      })}
    </Section>
  )
}

/* ---------------------------------- renown ------------------------------- */

function RenownSection({ pc, rules, setSheet }: { pc: CharacterRecord; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const pages = useWiki((s) => s.items)
  const factions = useMemo(() => factionsOf(pages), [pages])
  const renown = pc.sheet.renown
  const issues = renownIssues(pc, factions, rules)
  const setEntry = (i: number, patch: Partial<RenownEntry>) => setSheet({ renown: renown.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const unused = factions.filter((f) => !renown.some((r) => r.factionId === f.id))
  return (
    <Section
      icon={<Award />}
      title="Faction renown"
      aside={
        <NativeSelect
          value=""
          onChange={(e) => {
            const v = e.target.value
            if (!v) return
            const f = factions.find((x) => x.id === v)
            setSheet({ renown: [...renown, f ? { factionId: f.id, name: f.name, score: 0 } : { factionId: null, name: 'Faction', score: 0 }] })
          }}
          className="h-7 w-auto text-xs"
          aria-label="Add faction renown"
        >
          <option value="">+ Faction</option>
          {unused.map((f) => (
            <option key={f.id} value={f.id!}>
              {f.name}
            </option>
          ))}
          <option value="_free">Other (by name)</option>
        </NativeSelect>
      }
    >
      {renown.length === 0 && <p className="text-xs text-muted-foreground">Standing with factions. {rules.renown ? `A faction subclass needs ${rules.renown.threshold} or more (list subclasses on the faction’s page).` : ''}</p>}
      {renown.map((r, i) => {
        const page = r.factionId ? pages.find((p) => p.id === r.factionId) : null
        return (
          <div key={`${r.factionId ?? r.name}:${i}`} className="flex items-center gap-2" data-testid="renown-row">
            {page ? (
              <button className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm hover:text-primary hover:underline" onClick={() => openEntity({ kind: 'wiki', id: page.id })}>
                {page.title}
              </button>
            ) : (
              <Input value={r.name} onChange={(e) => setEntry(i, { name: e.target.value })} className="h-8 flex-1" aria-label="Faction name" />
            )}
            <Button size="icon-sm" variant="ghost" aria-label={`Lower renown with ${r.name}`} onClick={() => setEntry(i, { score: r.score - 1 })}>
              −
            </Button>
            <input
              type="number"
              value={r.score}
              onChange={(e) => setEntry(i, { score: int(e.target.value) })}
              aria-label={`Renown with ${page?.title ?? r.name}`}
              className={cn('h-8 w-14 rounded-md border border-input bg-background/60 text-center text-sm tabular-nums outline-none', rules.renown && r.score >= rules.renown.threshold && 'border-primary/60 text-primary')}
            />
            <Button size="icon-sm" variant="ghost" aria-label={`Raise renown with ${r.name}`} onClick={() => setEntry(i, { score: r.score + 1 })}>
              +
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label={`Remove renown with ${r.name}`} onClick={() => setSheet({ renown: renown.filter((_, j) => j !== i) })}>
              <X />
            </Button>
          </div>
        )
      })}
      {issues.map((x) => (
        <p key={`${x.faction}:${x.subclass}`} className="flex items-center gap-1.5 text-xs text-amber-300" data-testid="renown-issue">
          <TriangleAlert className="size-3.5 shrink-0" />
          {x.subclass} needs Renown {x.threshold} with {x.faction} (has {x.score}): keeps its features, no new levels until standing is restored.
        </p>
      ))}
    </Section>
  )
}

/* ---------------------------------- shell -------------------------------- */

/** The house-rule parts of a character: languages, Armor Class, saves, attacks, scaling and renown. */
export function CharacterSheetRules({ pc, edition, rules, set }: { pc: CharacterRecord; edition: GameRules; rules: ActiveRules; set(patch: CharacterPatch): void }) {
  const setSheet = (s: Partial<PcSheet>) => set({ sheet: { ...pc.sheet, ...s } })
  return (
    <div className="flex flex-col gap-3">
      <ArmorSection pc={pc} edition={edition} rules={rules} setSheet={setSheet} />
      <SavesSection pc={pc} edition={edition} rules={rules} setSheet={setSheet} />
      <AttacksSection pc={pc} edition={edition} rules={rules} setSheet={setSheet} />
      {rules.critHealing && <CritHealingSection pc={pc} rules={rules} setSheet={setSheet} />}
      {(rules.scaling || pc.sheet.features.length > 0) && <ScalingSection pc={pc} rules={rules} setSheet={setSheet} />}
      {(rules.renown || pc.sheet.renown.length > 0) && <RenownSection pc={pc} rules={rules} setSheet={setSheet} />}
      {(rules.professions || pc.sheet.professions.length > 0) && <ProfessionsSection pc={pc} rules={rules} setSheet={setSheet} />}
      <LanguagesSection pc={pc} rules={rules} setSheet={setSheet} />
      {rules.ids.length > 0 && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Sparkle className="size-3" /> {rules.ids.length} house rule{rules.ids.length === 1 ? '' : 's'} in effect
        </p>
      )}
    </div>
  )
}
