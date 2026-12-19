import { useState } from 'react'
import { ExternalLink, HeartPlus, ImagePlus, X } from 'lucide-react'
import { assetUrl } from '@preload/types'
import type { CharacterPatch, CharacterRecord } from '@shared/domain'
import { ABILITIES } from '@shared/statblock'
import { abilityMod, ABILITY_SHORT, fmtMod, levelFromClasses } from '../../lib/dnd'
import { cn } from '../../lib/utils'
import { useParty, useWiki } from '../../stores/codexStores'
import { openEntityPage } from '../../stores/entityIndex'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { spellRulesFor, withAutoSlots } from '@shared/spellcasting'
import { SpellcastingEditor } from './Spellcasting'
import { CharacterSheetRules } from './CharacterSheetRules'
import { factionsOf, improvedFeatures, renownIssues, withArmorAc } from '../../lib/houseRules'
import { hitDieFor, levelUpHp } from '../../lib/variantRules'
import { currentHomebrewCasters, currentHomebrewHitDice } from '../../stores/homebrewStore'
import { HomebrewLinks } from '../homebrew/HomebrewLinks'
import { homebrewSpecies } from '@shared/homebrew'
import { useActiveRules } from '../../stores/houseRulesStore'
import { abilityInputMax, scoreOverMax } from '@shared/houseRules'
import { Backlinks } from '../codex/Backlinks'
import { CharacterReactions } from '../lore/ReactionsPanel'
import { OverlayPanel } from '../overlays/OverlayPanel'
import { characterArmorClass, hpAbility } from '../../lib/speciesOverlays'
import { overlayDefinition, useOverlays, useOverlayView } from '../../stores/overlayStore'
import { applyPcHp } from '../../stores/houseRuleActions'
import { applyHpChange } from '../../lib/dnd'
import { DeleteButton, Field, TitleInput } from '../codex/common'
import { RichEditor } from '../editor/RichEditor'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

const int = (v: string, fallback = 0) => {
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : fallback
}

export function CharacterEditor({ character: pc, compact = false }: { character: CharacterRecord; compact?: boolean }) {
  const update = useParty((s) => s.update)
  const remove = useParty((s) => s.remove)
  const upsert = useParty((s) => s.upsert)
  const edition = useActiveCampaign()?.rules ?? '5.5e'
  const houseRules = useActiveRules()
  const overlays = useOverlays((s) => s.items)
  const overlay = useOverlayView(pc.overlay, { abilities: pc.abilities, level: pc.level })
  /** Every change keeps an automatic Armor Class in step (house rules: armor, materials; the species adjustment). */
  const set = (patch: CharacterPatch) =>
    update(pc.id, withArmorAc(pc, patch, edition, houseRules, (next) => characterArmorClass(next, edition, houseRules, overlayDefinition(overlays, next.overlay))))
  const rules = spellRulesFor(edition)
  const speciesPages = useWiki((s) => s.items).filter((p) => p.type === 'species' && p.title.trim())
  const speciesNames = speciesPages.map((p) => p.title.trim())
  // Picking one of the world's homebrew species takes its walking speed.
  const setSpecies = (species: string) => {
    const page = speciesPages.find((p) => p.title.trim().toLowerCase() === species.trim().toLowerCase())
    const speed = page ? homebrewSpecies(page).speed : null
    set({ species, ...(speed && speed !== pc.speed ? { speed } : {}) })
  }
  /** Class or level changes recompute automatic spell slots and tell the DM what improved. */
  // The classes before the last level-up, so the level-up HP button rolls the class that grew.
  const [levelFrom, setLevelFrom] = useState<{ id: string; classes: string } | null>(null)
  const setClassLevel = (classes: string, level: number) => {
    if (level > pc.level && levelFrom?.id !== pc.id) setLevelFrom({ id: pc.id, classes: pc.classes })
    const spellcasting = withAutoSlots(pc.spellcasting, classes, level, rules, currentHomebrewCasters())
    set({ classes, level, ...(spellcasting !== pc.spellcasting ? { spellcasting } : {}) })
    if (level > pc.level) {
      const better = improvedFeatures(pc.sheet, pc.level, level, houseRules)
      if (better.length) useUi.getState().toast(`${pc.name} level ${level}: ${better.map((b) => `${b.name} ${b.before} → ${b.after}`).join(', ')}`, 'success')
    }
    if (houseRules.renown && classes !== pc.classes) {
      const factions = factionsOf(useWiki.getState().items)
      const before = new Set(renownIssues(pc, factions, houseRules).map((x) => x.subclass))
      const added = renownIssues({ ...pc, classes }, factions, houseRules).filter((x) => !before.has(x.subclass))
      for (const x of added) useUi.getState().toast(`${x.subclass} needs Renown ${x.threshold} with ${x.faction}; ${pc.name} has ${x.score}.`, 'error')
    }
  }

  const num = (key: keyof CharacterRecord, label: string, opts: { min?: number; nullable?: boolean } = {}) => (
    <Field label={label} htmlFor={`pc-${key}`}>
      <Input
        id={`pc-${key}`}
        type="number"
        min={opts.min}
        value={pc[key] === null ? '' : String(pc[key])}
        placeholder={opts.nullable ? '—' : undefined}
        onChange={(e) => set({ [key]: opts.nullable && e.target.value === '' ? null : int(e.target.value, opts.min ?? 0) })}
      />
    </Field>
  )

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-5', compact ? '' : 'max-w-3xl p-6')}>
      <div className="flex gap-4">
        <div className="group relative size-20 shrink-0 overflow-hidden rounded-xl border border-border bg-background/50">
          {pc.portraitPath ? (
            <img src={assetUrl(pc.portraitPath)} alt="" className="size-full object-cover" />
          ) : (
            <div className="grid size-full place-items-center font-display text-3xl text-muted-foreground">{pc.name.slice(0, 1).toUpperCase()}</div>
          )}
          <div className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
            <button
              aria-label="Choose portrait"
              onClick={async () => {
                const rel = await window.api.portrait.choose('character', pc.id)
                if (rel) upsert({ ...pc, portraitPath: rel })
              }}
              className="cursor-pointer rounded p-1 hover:bg-white/10"
            >
              <ImagePlus className="size-4" />
            </button>
            {pc.portraitPath && (
              <button
                aria-label="Remove portrait"
                onClick={() => {
                  void window.api.portrait.clear('character', pc.id)
                  upsert({ ...pc, portraitPath: null })
                }}
                className="cursor-pointer rounded p-1 hover:bg-white/10"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <TitleInput value={pc.name} onChange={(name) => set({ name })} placeholder="Character name" ariaLabel="Character name" />
          <div className="grid grid-cols-2 gap-2">
            <Input value={pc.player} onChange={(e) => set({ player: e.target.value })} placeholder="Player" aria-label="Player" />
            <Input value={pc.species} onChange={(e) => setSpecies(e.target.value)} placeholder="Species" aria-label="Species" list="pc-species-opts" />
            <datalist id="pc-species-opts">
              {speciesNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[1fr_5rem_6rem] gap-3">
        <Field label="Class(es)" htmlFor="pc-classes">
          <Input id="pc-classes" value={pc.classes} placeholder="Wizard 5  ·  Fighter 3 / Rogue 2" onChange={(e) => setClassLevel(e.target.value, levelFromClasses(e.target.value) || pc.level)}
          />
        </Field>
        <Field label="Level" htmlFor="pc-level">
          <Input id="pc-level" type="number" min={1} max={20} value={pc.level} onChange={(e) => setClassLevel(pc.classes, Math.max(1, Math.min(20, int(e.target.value, 1))))} />
        </Field>
        {num('xp', 'XP', { min: 0 })}
      </div>
      <HomebrewLinks classes={pc.classes} species={pc.species} />

      <div className={cn('grid gap-3', compact ? 'grid-cols-3' : 'grid-cols-6')}>
        {pc.sheet.armor.auto ? (
          <Field label="AC" htmlFor="pc-ac">
            <Input id="pc-ac" type="number" value={pc.ac} readOnly title="Worked out from armor (Armor Class below)" className="text-primary" />
          </Field>
        ) : (
          num('ac', 'AC', { min: 0 })
        )}
        {num('hpMax', 'Max HP', { min: 1 })}
        {num('hpCurrent', 'Current HP', { min: 0 })}
        {num('hpTemp', 'Temp HP', { min: 0 })}
        {num('speed', 'Speed', { min: 0 })}
        {num('initiativeBonus', 'Init bonus')}
        {num('passivePerception', 'Passive Perc.', { min: 0 })}
        {num('passiveInsight', 'Passive Insight', { min: 0 })}
        {num('passiveInvestigation', 'Passive Inv.', { min: 0 })}
        {num('spellSaveDc', 'Spell save DC', { min: 0, nullable: true })}
        <Field label="Senses" htmlFor="pc-senses" className={compact ? 'col-span-2' : 'col-span-2'}>
          <Input id="pc-senses" value={pc.senses} placeholder="Darkvision 60 ft." onChange={(e) => set({ senses: e.target.value })} />
        </Field>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const die = hitDieFor(pc.classes, edition, { extra: currentHomebrewHitDice(), ...(levelFrom?.id === pc.id ? { before: levelFrom.classes } : {}) })
            if (!die) {
              useUi.getState().toast('No hit die known for this class: add the hit points by hand', 'error')
              return
            }
            const hpKey = hpAbility(overlay)
            const hp = levelUpHp(die, (overlay?.abilities ?? pc.abilities)[hpKey], houseRules.levelUpHp)
            set({ hpMax: pc.hpMax + hp.gain, hpCurrent: pc.hpCurrent + hp.gain })
            useUi.getState().toast(`${pc.name}: +${hp.gain} max HP (${hp.text})`, 'success')
          }}
          title={`Add one level’s hit points: ${houseRules.levelUpHp ? `${houseRules.levelUpHp.mode} (house rule)` : 'the hit die’s average'} + ${hpAbility(overlay).toUpperCase()} modifier`}
        >
          <HeartPlus /> Level-up HP
        </Button>
        {houseRules.encumbrance && (
          <Field label="Other gear (lb)" htmlFor="pc-gear">
            <Input
              id="pc-gear"
              type="number"
              min={0}
              step="any"
              className="h-8 w-28"
              value={pc.sheet.otherGearLb}
              title="Gear that isn’t on the Loot page (encumbrance)"
              onChange={(e) => set({ sheet: { ...pc.sheet, otherGearLb: Math.max(0, Number(e.target.value) || 0) } })}
            />
          </Field>
        )}
      </div>

      <Field label="Ability scores">
        <div className="grid grid-cols-6 gap-2">
          {ABILITIES.map((a) => {
            const over = scoreOverMax(pc.abilities[a], houseRules, 'pc')
            return (
              <label
                key={a}
                title={over !== null ? `Above the ability score maximum of ${over} (house rule)` : undefined}
                className={cn('flex flex-col items-center gap-0.5 rounded-lg border bg-background/40 p-2', over !== null ? 'border-amber-500/70' : 'border-border')}
              >
                <span className="text-[11px] font-semibold text-muted-foreground">{ABILITY_SHORT[a]}</span>
                <input
                  type="number"
                  min={1}
                  max={abilityInputMax(houseRules, 'pc')}
                  value={pc.abilities[a]}
                  aria-label={`${ABILITY_SHORT[a]} score`}
                  onChange={(e) => set({ abilities: { ...pc.abilities, [a]: int(e.target.value, 10) } })}
                  className="w-full bg-transparent text-center text-lg font-semibold tabular-nums outline-none"
                />
                <span className="text-xs text-muted-foreground">{fmtMod(abilityMod(pc.abilities[a]))}</span>
                {over !== null && <span className="text-[10px] text-amber-400">over {over}</span>}
              </label>
            )
          })}
        </div>
      </Field>

      <CharacterSheetRules pc={pc} edition={edition} rules={houseRules} set={set} />

      {(overlays.length > 0 || pc.overlay) && (
        <OverlayPanel
          state={pc.overlay}
          onChange={(o) => set({ overlay: o })}
          name={pc.name}
          abilities={pc.abilities}
          level={pc.level}
          classes={pc.classes}
          compact={compact}
          onDamage={(amount) => applyPcHp(pc, applyHpChange(pc, { kind: 'damage', amount }))}
        />
      )}

      <SpellcastingEditor pc={pc} compact={compact} />

      <Field label="Notes">
        <RichEditor key={pc.id} value={pc.notes} onChange={(notes) => set({ notes })} minHeight={compact ? 120 : 180} placeholder="Backstory hooks, goals, items to watch… type [[ to link" />
      </Field>

      <CharacterReactions pc={pc} />

      <Backlinks entity={{ kind: 'character', id: pc.id }} />

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Only in this campaign · saves automatically</span>
        {compact && (
          <Button variant="outline" size="sm" onClick={() => openEntityPage({ kind: 'character', id: pc.id })}>
            <ExternalLink /> Open in Party
          </Button>
        )}
        <DeleteButton
          confirmLabel="Remove from party"
          onConfirm={async () => {
            if (await remove(pc.id)) {
              const d = useUi.getState().drawer
              if (d?.kind === 'entity' && d.ref.id === pc.id) useUi.getState().drawerBack()
            }
          }}
        />
      </div>
    </div>
  )
}
