import { Braces, Download, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { newOverlayState, type SpeciesOverlayRecord } from '@shared/speciesOverlay'
import { CATEGORY_LABELS, DURATION_LABELS, SPIKE_LABELS, abilityName, overlayView, tagLabel } from '../../lib/speciesOverlays'
import { errorMessage } from '../../lib/utils'
import { useCreatures, useParty } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { useOverlays } from '../../stores/overlayStore'
import { useUi } from '../../stores/uiStore'
import { DeleteButton } from '../codex/common'
import { Button } from '../ui/button'
import { NativeSelect } from '../ui/input'
import { Chip, ClockChip, DefenceChips, FeatureCard, ModifierList, Section, SuppressedList } from './OverlayParts'
import { OverlayJsonDialog } from './OverlayJsonDialog'

const NEUTRAL = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }

/** One overlay pack: what it gives level by level, with a preview at any level and variant. */
export function OverlayDetail({ overlay }: { overlay: SpeciesOverlayRecord }) {
  const def = overlay.definition
  const remove = useOverlays((s) => s.remove)
  const party = useParty((s) => s.items)
  const creatures = useCreatures((s) => s.items)
  const [level, setLevel] = useState(Math.min(20, Math.max(1, def.forkLevel)))
  const [variantId, setVariantId] = useState<string>(def.variants[0]?.id ?? '')
  const [editing, setEditing] = useState(false)
  const preview = useMemo(
    () => overlayView(def, { ...newOverlayState(def, level), selectedVariantId: variantId || null, currentResourcePoints: 0 }, { abilities: NEUTRAL, level }),
    [def, level, variantId]
  )
  const bearers = [
    ...party.filter((c) => c.overlay?.overlayId === def.id).map((c) => ({ id: c.id, name: c.name, kind: 'character' as const })),
    ...creatures.filter((c) => c.overlay?.overlayId === def.id).map((c) => ({ id: c.id, name: c.name, kind: 'creature' as const }))
  ]
  const exportPack = async () => {
    try {
      const dest = await window.api.overlays.exportPack(overlay.id)
      if (dest) useUi.getState().toast(`Saved ${dest}`, 'success')
    } catch (err) {
      useUi.getState().toast(errorMessage(err), 'error')
    }
  }

  const clock = def.exhaustionClock
  const outcome = clock?.maxLevelOutcome
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 p-6" data-testid="overlay-detail">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-xl font-semibold">{def.name}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <Chip>{CATEGORY_LABELS[def.category]}</Chip>
            <Chip>id: {def.id}</Chip>
            <Chip>Fork at level {def.forkLevel}</Chip>
            {def.languagesAdded?.map((l) => <Chip key={l}>{`+ ${l}`}</Chip>)}
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
          <Braces /> Edit JSON
        </Button>
        <Button variant="outline" size="sm" onClick={() => void exportPack()}>
          <Download /> Export pack
        </Button>
        <DeleteButton onConfirm={() => void remove(overlay.id)} confirmLabel="Delete overlay?" />
      </div>
      {def.loreSummary && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{def.loreSummary}</p>}

      {bearers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Users className="size-3.5" /> Used by
          {bearers.map((b) => (
            <button
              key={b.id}
              type="button"
              className="cursor-pointer rounded bg-secondary px-1.5 py-0.5 text-foreground hover:bg-secondary/70"
              onClick={() => openEntity({ kind: b.kind, id: b.id })}
            >
              {b.name}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Save DC">
          <p className="text-sm">
            {def.saveDcFormula.base} + {def.saveDcFormula.levelScaling === 'total_level' ? 'total level' : def.saveDcFormula.levelScaling === 'half_level' ? 'half the total level' : 'proficiency bonus'} +{' '}
            {abilityName(def.saveDcFormula.ability)} modifier
          </p>
        </Section>
        {def.abilityRules && (
          <Section title="Abilities">
            <div className="flex flex-wrap gap-1">
              {Object.entries(def.abilityRules.locks ?? {}).map(([a, v]) => (
                <Chip key={a} tone="warn">{`${a} fixed at ${v}`}</Chip>
              ))}
              {def.abilityRules.substitutions && (
                <>
                  {def.abilityRules.substitutions.hpPerLevelAbility && <Chip>{`HP per level use ${def.abilityRules.substitutions.hpPerLevelAbility}`}</Chip>}
                  {def.abilityRules.substitutions.concentrationAbility && <Chip>{`Concentration uses ${def.abilityRules.substitutions.concentrationAbility}`}</Chip>}
                  {def.abilityRules.substitutions.conSaveAbility && <Chip>{`CON saves use ${def.abilityRules.substitutions.conSaveAbility}`}</Chip>}
                  {def.abilityRules.substitutions.removesConScore && <Chip tone="warn">No CON score</Chip>}
                  <Chip>{`from level ${def.abilityRules.substitutions.unlockAtLevel}`}</Chip>
                </>
              )}
            </div>
          </Section>
        )}
      </div>

      {def.resourcePool && (
        <Section title={`Resource pool: ${def.resourcePool.name}`}>
          <p className="text-xs text-muted-foreground">{def.resourcePool.decayRule}</p>
          <div className="flex flex-wrap gap-1 text-xs">
            {Object.entries(def.resourcePool.baseCapsByLevel).map(([lv, cap]) => (
              <Chip key={lv}>{`Level ${lv}: ${cap}`}</Chip>
            ))}
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {def.resourcePool.tiers.map((t) => (
              <div key={t.id} className="rounded-md border border-border bg-background/40 p-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{t.name}</span>
                  <Chip>{`${t.minPoints}${t.maxPoints !== undefined ? `–${t.maxPoints}` : '+'} points`}</Chip>
                  <Chip>{`from level ${t.unlockAtLevel}`}</Chip>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{t.description}</p>
                <div className="mt-1.5">
                  <ModifierList modifiers={t.modifiers} />
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      {clock && (
        <Section title={`Exhaustion clock: ${clock.name}`}>
          <p className="text-sm">
            First level after {clock.initialGraceHours} hours without feeding, then one every {clock.stepHours} hours, up to level {clock.maxLevelBeforeStasis}. A long rest doesn't clear it.
          </p>
          <p className="text-xs text-muted-foreground">{clock.clearRule}</p>
          <div className="flex flex-col gap-1 text-xs">
            {clock.thresholdEffects.map((t, i) => (
              <div key={i} className="flex flex-wrap items-center gap-1.5">
                <Chip tone="warn">{`Level ${t.minExhaustionLevel}+`}</Chip>
                <span>{t.description}</span>
                {t.suppressesTags.map((tag) => (
                  <Chip key={tag} tone="danger">{`no ${tagLabel(tag)}`}</Chip>
                ))}
              </div>
            ))}
          </div>
          <div className="rounded-md border border-border bg-background/40 p-2.5 text-xs" data-testid="overlay-outcome">
            <span className="font-medium">At level {clock.maxLevelBeforeStasis}: </span>
            {outcome?.type === 'soul_consumption'
              ? `soul consumption — fatal ${outcome.graceHoursBeforeFatal ? `after ${outcome.graceHoursBeforeFatal} hours` : 'at once'}`
              : 'torpor (stasis, not fatal)'}
            {outcome?.recoveryRequirement && <p className="mt-1 text-muted-foreground">Recovery: {outcome.recoveryRequirement}</p>}
            {outcome?.fatalNote && <p className="mt-1 text-muted-foreground">{outcome.fatalNote}</p>}
          </div>
          {clock.frenzyRule && (
            <div className="rounded-md border border-border bg-background/40 p-2.5 text-xs">
              <span className="font-medium">Frenzy: </span>
              {clock.frenzyRule.triggerSummary} Restraint {clock.frenzyRule.restraintRoll.die}: {clock.frenzyRule.restraintRoll.failMax} or less fails, {clock.frenzyRule.restraintRoll.passMin}+ holds.{' '}
              <span className="text-muted-foreground">{clock.frenzyRule.failEffect}</span>
            </div>
          )}
        </Section>
      )}

      {def.weaknesses.length > 0 && (
        <Section title="Weaknesses">
          <div className="grid gap-2 md:grid-cols-2">
            {def.weaknesses.map((w) => (
              <div key={w.id} className="rounded-md border border-border bg-background/40 p-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium">{w.name}</span>
                  <Chip>{tagLabel(w.triggerTag)}</Chip>
                  <Chip>{DURATION_LABELS[w.duration]}</Chip>
                </div>
                <p className="mt-1 text-muted-foreground">{w.description}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {w.suppressesTags.map((t) => (
                    <Chip key={t} tone="danger">{`no ${tagLabel(t)}`}</Chip>
                  ))}
                  {w.damageByLevel?.map((d, i) => (
                    <Chip key={i} tone="warn">{`L${d.minLevel}–${d.maxLevel}: ${d.formula} ${d.damageType}`}</Chip>
                  ))}
                </div>
                {w.planeExceptions?.map((p) => (
                  <p key={p.planeTag} className="mt-1 text-muted-foreground">
                    {tagLabel(p.planeTag)}: {p.note}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="Progression">
        <div className="flex flex-col gap-2">
          {def.baseProgression.map((s, i) => (
            <div key={`${s.level}-${i}`} className="flex gap-3">
              <div className="w-16 shrink-0 pt-1 text-right">
                <div className="text-sm font-semibold">Level {s.level}</div>
                <Chip tone={s.spikeType === 'major' ? 'primary' : s.spikeType === 'fork' ? 'warn' : 'muted'}>{SPIKE_LABELS[s.spikeType]}</Chip>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 border-l border-border pl-3">
                {s.title && <div className="text-sm font-medium">{s.title}</div>}
                <div className="flex flex-wrap gap-1">
                  {Object.entries(s.abilityBonuses ?? {}).map(([a, v]) => (
                    <Chip key={a} tone="primary">{`${v! > 0 ? '+' : ''}${v} ${a}`}</Chip>
                  ))}
                  {s.naturalArmorBase !== undefined && <Chip>{`Natural armor ${s.naturalArmorBase} + DEX`}</Chip>}
                  {s.dr && <Chip>{`DR ${s.dr.value}/${s.dr.bypass || '—'}${s.dr.apexBonus ? ` (apex +${s.dr.apexBonus})` : ''}`}</Chip>}
                  {s.fastHealingOrRegen && <Chip tone="ok">{`${s.fastHealingOrRegen.tag === 'regeneration' ? 'Regeneration' : 'Fast healing'} ${s.fastHealingOrRegen.value}`}</Chip>}
                </div>
                {s.features.map((f) => (
                  <FeatureCard key={f.id} f={{ feature: f }} poolName={def.resourcePool?.name} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Section>

      {def.variants.length > 0 && (
        <Section title={`Variants (chosen at level ${def.forkLevel})`}>
          <div className="grid gap-3 md:grid-cols-2">
            {def.variants.map((v) => (
              <div key={v.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{v.name}</span>
                  {v.role && <Chip>{v.role}</Chip>}
                  {v.resourceCapBonusPerLevelAbove8 !== undefined && <Chip>{`+${v.resourceCapBonusPerLevelAbove8} cap per level above 8${v.resourceCapMax !== undefined ? ` (max ${v.resourceCapMax})` : ''}`}</Chip>}
                </div>
                {v.milestones.map((m) => (
                  <div key={m.level} className="flex flex-col gap-1">
                    <div className="text-xs font-semibold">
                      Level {m.level}: {m.title}
                    </div>
                    {m.features.map((f) => (
                      <FeatureCard key={f.id} f={{ feature: f }} poolName={def.resourcePool?.name} />
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section
        title="Preview"
        aside={
          <div className="ml-auto flex items-center gap-2 text-xs">
            <label htmlFor="overlay-preview-level">Level</label>
            <input
              id="overlay-preview-level"
              type="range"
              min={1}
              max={20}
              value={level}
              onChange={(e) => setLevel(Number(e.target.value))}
              className="w-40 accent-[var(--color-primary)]"
            />
            <span className="w-5 font-semibold">{level}</span>
            {def.variants.length > 0 && (
              <NativeSelect aria-label="Preview variant" value={variantId} onChange={(e) => setVariantId(e.target.value)} className="h-7 w-40 text-xs">
                <option value="">No variant</option>
                {def.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-2 rounded-md border border-border bg-card/50 p-3" data-testid="overlay-preview">
          <p className="text-xs text-muted-foreground">At level {level}, for a character with 10 in every ability and an empty pool:</p>
          <DefenceChips view={preview} />
          {preview.clock && clock && <ClockChip clock={preview.clock} name={clock.name} />}
          <SuppressedList view={preview} />
          {preview.needsVariant && <Chip tone="warn">Choose a variant</Chip>}
          {preview.resource && <Chip>{`${preview.resource.name} cap ${preview.resource.cap ?? '—'}`}</Chip>}
          <div className="grid gap-2 md:grid-cols-2">
            {preview.features.map((f) => (
              <FeatureCard key={f.feature.id} f={f} saveDc={preview.saveDc} poolName={def.resourcePool?.name} />
            ))}
          </div>
        </div>
      </Section>

      {editing && <OverlayJsonDialog overlay={overlay} onClose={() => setEditing(false)} />}
    </div>
  )
}
