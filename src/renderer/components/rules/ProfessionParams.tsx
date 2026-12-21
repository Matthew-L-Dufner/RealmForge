import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import {
  CRAFT_DC_FROM,
  PROFESSION_KINDS,
  slugId,
  YIELD_MODE_LABELS,
  YIELD_MODES,
  type ComplexityLevel,
  type CraftingCrits,
  type CraftingParams,
  type GatheringCrits,
  type GatheringParams,
  type GearTier,
  type MasteryRank,
  type PaceSearches,
  type ProfessionDef,
  type ProfessionsParams,
  type ResourceTier,
  type StudySource,
  type TierBlocks
} from '@shared/professions'
import { useActiveRules } from '../../stores/houseRulesStore'
import { Button } from '../ui/button'
import { Input, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'
import { Choice, grid, Num, Toggle } from './fields'

/* --------------------------------- cells ---------------------------------- */

/** A number in a table row (controlled, so rows can be removed and reordered). */
function NumCell({ label, value, onChange, step = 1, blank }: { label: string; value: number | null; onChange(v: number | null): void; step?: number; blank?: string }) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? (value === null ? '' : String(value))
  return (
    <Input
      type="number"
      step={step}
      value={shown}
      placeholder={blank}
      aria-label={label}
      onChange={(e) => {
        setText(e.target.value)
        if (e.target.value === '') return onChange(blank !== undefined ? null : 0)
        const v = Number(e.target.value)
        if (Number.isFinite(v)) onChange(v)
      }}
      onBlur={() => setText(null)}
      className="h-8"
    />
  )
}

function TextCell({ label, value, onChange, placeholder }: { label: string; value: string; onChange(v: string): void; placeholder?: string }) {
  return <Input value={value} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(e.target.value)} className="h-8" />
}

function Head({ cols, names }: { cols: string; names: string[] }) {
  return (
    <div className="grid gap-2 px-1 text-[11px] uppercase tracking-wide text-muted-foreground" style={{ gridTemplateColumns: cols }}>
      {names.map((n, i) => (
        <span key={i}>{n}</span>
      ))}
    </div>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background/40 p-3">
      <div className="text-xs font-medium">{title}</div>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      {children}
    </div>
  )
}

function RemoveButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <Button size="icon-sm" variant="ghost" aria-label={label} onClick={onClick}>
      <Trash2 />
    </Button>
  )
}

function AddButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <Button size="sm" variant="outline" className="self-start" onClick={onClick}>
      <Plus /> {label}
    </Button>
  )
}

const replace = <T,>(list: T[], i: number, patch: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...patch } : x))
const without = <T,>(list: T[], i: number) => list.filter((_, j) => j !== i)

/** Comma-separated whole numbers ("5, 10, 20"). */
function NumberList({ label, value, onChange, hint }: { label: string; value: number[]; onChange(v: number[]): void; hint?: string }) {
  const [text, setText] = useState(value.join(', '))
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input
        value={text}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value)
          onChange(
            e.target.value
              .split(/[,\s]+/)
              .map((x) => Number(x))
              .filter((x) => Number.isInteger(x) && x > 0 && x <= 100)
          )
        }}
        className="h-8"
      />
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  )
}

/* ------------------------------ professions ------------------------------- */

export function ProfessionsParamsEditor({ params, onChange }: { params: ProfessionsParams; onChange(p: ProfessionsParams): void }) {
  const set = (patch: Partial<ProfessionsParams>) => onChange({ ...params, ...patch })
  const { professions, ranks, gear, study } = params
  const rankCols = '2.2rem 1.4fr 1fr 0.8fr 6rem auto'
  return (
    <div className="flex flex-col gap-3" data-testid="professions-params">
      <Section title="Professions" hint="Gathering professions search and gather; crafting ones are for recipes.">
        <Head cols="1.5fr 1fr auto" names={['Name', 'Kind', '']} />
        {professions.map((p, i) => (
          <div key={i} className="grid items-center gap-2" style={{ gridTemplateColumns: '1.5fr 1fr auto' }} data-testid="profession-row">
            <TextCell label={`Profession ${i + 1}`} value={p.name} onChange={(name) => set({ professions: replace<ProfessionDef>(professions, i, { name }) })} />
            <NativeSelect
              value={p.kind}
              aria-label={`Kind of ${p.name || 'profession'}`}
              onChange={(e) => set({ professions: replace<ProfessionDef>(professions, i, { kind: e.target.value as ProfessionDef['kind'] }) })}
              className="h-8 text-sm"
            >
              {PROFESSION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k === 'gathering' ? 'Gathering' : 'Crafting'}
                </option>
              ))}
            </NativeSelect>
            <RemoveButton label={`Remove ${p.name || 'profession'}`} onClick={() => set({ professions: without(professions, i) })} />
          </div>
        ))}
        <AddButton label="Add profession" onClick={() => set({ professions: [...professions, { name: '', kind: 'gathering' }] })} />
      </Section>

      <Section title="Mastery ranks" hint="Total XP to reach each rank and the bonus it adds to the profession's rolls. A breakthrough rank also needs a quest or research, marked on the character.">
        <Head cols={rankCols} names={['Rank', 'Title', 'Total XP', 'Bonus', 'Breakthrough', '']} />
        {ranks.map((r, i) => (
          <div key={i} className="grid items-center gap-2" style={{ gridTemplateColumns: rankCols }} data-testid="rank-row">
            <span className="text-center text-sm tabular-nums text-muted-foreground">{i}</span>
            <TextCell label={`Rank ${i} title`} value={r.title} onChange={(title) => set({ ranks: replace<MasteryRank>(ranks, i, { title }) })} />
            {i === 0 ? (
              <span className="px-2 text-sm text-muted-foreground">0</span>
            ) : (
              <NumCell label={`Rank ${i} XP`} value={r.xp} onChange={(xp) => set({ ranks: replace<MasteryRank>(ranks, i, { xp: xp ?? 0 }) })} />
            )}
            <NumCell label={`Rank ${i} bonus`} value={r.bonus} onChange={(bonus) => set({ ranks: replace<MasteryRank>(ranks, i, { bonus: bonus ?? 0 }) })} />
            {i === 0 ? <span /> : <Switch checked={r.gate} onCheckedChange={(gate) => set({ ranks: replace<MasteryRank>(ranks, i, { gate }) })} aria-label={`Rank ${i} needs a breakthrough`} className="mx-auto" />}
            {ranks.length > 1 && i === ranks.length - 1 ? <RemoveButton label={`Remove rank ${i}`} onClick={() => set({ ranks: ranks.slice(0, -1) })} /> : <span className="w-7" />}
          </div>
        ))}
        <AddButton
          label="Add rank"
          onClick={() => {
            const last = ranks[ranks.length - 1]
            set({ ranks: [...ranks, { title: `Rank ${ranks.length}`, xp: (last?.xp ?? 0) * 2 || 100, bonus: (last?.bonus ?? 0) + 1, gate: false }] })
          }}
        />
      </Section>

      <Section title="Gear tiers" hint="Tools add their bonus to gathering (and crafting) rolls once the character's rank is high enough.">
        <Head cols="1.5fr 0.8fr 0.8fr auto" names={['Name', 'Bonus', 'Lowest rank', '']} />
        {gear.map((g, i) => (
          <div key={g.id || i} className="grid items-center gap-2" style={{ gridTemplateColumns: '1.5fr 0.8fr 0.8fr auto' }} data-testid="gear-row">
            <TextCell label={`Gear ${i + 1}`} value={g.name} onChange={(name) => set({ gear: replace<GearTier>(gear, i, { name }) })} />
            <NumCell label={`Bonus of ${g.name || 'gear'}`} value={g.bonus} onChange={(bonus) => set({ gear: replace<GearTier>(gear, i, { bonus: bonus ?? 0 }) })} />
            <NumCell label={`Lowest rank for ${g.name || 'gear'}`} value={g.minRank} onChange={(minRank) => set({ gear: replace<GearTier>(gear, i, { minRank: minRank ?? 0 }) })} />
            <RemoveButton label={`Remove ${g.name || 'gear'}`} onClick={() => set({ gear: without(gear, i) })} />
          </div>
        ))}
        <AddButton
          label="Add gear tier"
          onClick={() => set({ gear: [...gear, { id: slugId('gear', gear.map((g) => g.id)), name: '', bonus: (gear.at(-1)?.bonus ?? 0) + 1, minRank: gear.at(-1)?.minRank ?? 0 }] })}
        />
        <Toggle label="Gear also adds to search rolls" checked={params.gearOnSearch} onChange={(gearOnSearch) => set({ gearOnSearch })} />
      </Section>

      <Section title="Learning">
        <div className={grid}>
          <Num label="Disadvantage in unfamiliar land below rank" value={params.unfamiliarBelow} min={0} blank="never" hint="Empty: never" onChange={(unfamiliarBelow) => set({ unfamiliarBelow })} />
          <Num label="Mentor XP per find" value={params.mentorXp} min={0} onChange={(mentorXp) => set({ mentorXp: mentorXp ?? 0 })} hint="For partners of a higher-ranked gatherer" />
          <Num label="No mentor XP from rank" value={params.mentorCap} min={0} blank="never" hint="Empty: never stops" onChange={(mentorCap) => set({ mentorCap })} />
          <Num label="Study session (hours)" value={params.studyHours} min={0.25} step={0.25} onChange={(studyHours) => set({ studyHours: studyHours ?? 1 })} />
        </div>
        <Toggle
          label="Learning from a book lowers the bonus until fieldwork is done"
          checked={params.bookStart !== null}
          onChange={(on) => set({ bookStart: on ? { penalty: 1, fieldHours: 4 } : null })}
        />
        {params.bookStart && (
          <div className={grid}>
            <Num label="Book penalty" value={params.bookStart.penalty} min={0} onChange={(penalty) => set({ bookStart: { ...params.bookStart!, penalty: penalty ?? 0 } })} />
            <Num label="Field hours to lose it" value={params.bookStart.fieldHours} min={0} step={0.5} onChange={(fieldHours) => set({ bookStart: { ...params.bookStart!, fieldHours: fieldHours ?? 0 } })} />
          </div>
        )}
      </Section>

      <Section title="Study sources" hint="Books, teachers or research that give XP per study session, until the character reaches the cap rank.">
        <Head cols="1.5fr 0.8fr 0.8fr auto" names={['Source', 'XP', 'No XP from rank', '']} />
        {study.map((s, i) => (
          <div key={s.id || i} className="grid items-center gap-2" style={{ gridTemplateColumns: '1.5fr 0.8fr 0.8fr auto' }} data-testid="study-row">
            <TextCell label={`Study source ${i + 1}`} value={s.name} onChange={(name) => set({ study: replace<StudySource>(study, i, { name }) })} />
            <NumCell label={`XP from ${s.name || 'source'}`} value={s.xp} onChange={(xp) => set({ study: replace<StudySource>(study, i, { xp: xp ?? 0 }) })} />
            <NumCell label={`Cap rank of ${s.name || 'source'}`} value={s.capRank} blank="none" onChange={(capRank) => set({ study: replace<StudySource>(study, i, { capRank }) })} />
            <RemoveButton label={`Remove ${s.name || 'source'}`} onClick={() => set({ study: without(study, i) })} />
          </div>
        ))}
        <AddButton label="Add study source" onClick={() => set({ study: [...study, { id: slugId('study', study.map((s) => s.id)), name: '', xp: 10, capRank: null }] })} />
      </Section>
    </div>
  )
}

/* ------------------------------- gathering -------------------------------- */

export function GatheringParamsEditor({ params, onChange }: { params: GatheringParams; onChange(p: GatheringParams): void }) {
  const set = (patch: Partial<GatheringParams>) => onChange({ ...params, ...patch })
  const crits = (patch: Partial<GatheringCrits>) => set({ crits: { ...params.crits, ...patch } })
  const { tiers, pace, crits: c } = params
  const points = params.yield === 'points'
  const tierCols = points ? '1.4fr 0.7fr 0.8fr 0.8fr 0.8fr auto' : '1.4fr 0.7fr 0.8fr 0.8fr auto'
  return (
    <div className="flex flex-col gap-3" data-testid="gathering-params">
      <Section title="Resource tiers" hint="Resource zones on the maps name one of these tiers for each resource.">
        <Head cols={tierCols} names={['Tier', 'Search DC', ...(points ? ['Points / unit'] : []), 'Minutes / unit', 'XP / unit', '']} />
        {tiers.map((t, i) => (
          <div key={t.id || i} className="grid items-center gap-2" style={{ gridTemplateColumns: tierCols }} data-testid="tier-row">
            <TextCell label={`Tier ${i + 1}`} value={t.name} onChange={(name) => set({ tiers: replace<ResourceTier>(tiers, i, { name }) })} />
            <NumCell label={`DC of ${t.name || 'tier'}`} value={t.dc} onChange={(dc) => set({ tiers: replace<ResourceTier>(tiers, i, { dc: dc ?? 0 }) })} />
            {points && (
              <NumCell label={`Points per unit of ${t.name || 'tier'}`} value={t.pointsPerUnit} step={0.5} onChange={(v) => set({ tiers: replace<ResourceTier>(tiers, i, { pointsPerUnit: v ?? 1 }) })} />
            )}
            <NumCell label={`Minutes per unit of ${t.name || 'tier'}`} value={t.minutesPerUnit} onChange={(v) => set({ tiers: replace<ResourceTier>(tiers, i, { minutesPerUnit: v ?? 0 }) })} />
            <NumCell label={`XP per unit of ${t.name || 'tier'}`} value={t.xpPerUnit} onChange={(v) => set({ tiers: replace<ResourceTier>(tiers, i, { xpPerUnit: v ?? 0 }) })} />
            <RemoveButton label={`Remove ${t.name || 'tier'}`} onClick={() => set({ tiers: without(tiers, i) })} />
          </div>
        ))}
        <AddButton
          label="Add tier"
          onClick={() => {
            const last = tiers.at(-1)
            set({
              tiers: [
                ...tiers,
                {
                  id: slugId('tier', tiers.map((t) => t.id)),
                  name: '',
                  dc: (last?.dc ?? 7) + 3,
                  pointsPerUnit: (last?.pointsPerUnit ?? 3) + 1,
                  minutesPerUnit: last?.minutesPerUnit ?? 10,
                  xpPerUnit: last?.xpPerUnit ?? 1
                }
              ]
            })
          }}
        />
      </Section>

      <Section title="Yield and XP">
        <div className={grid}>
          <Choice label="Units from a gather roll" value={params.yield} options={YIELD_MODES} labels={YIELD_MODE_LABELS} onChange={(y) => set({ yield: y })} />
          {!points && <Num label="Points over the DC per extra unit" value={params.marginStep} min={1} onChange={(marginStep) => set({ marginStep: marginStep ?? 1 })} />}
          <Num label="XP per successful search" value={params.findXp} min={0} onChange={(findXp) => set({ findXp: findXp ?? 0 })} />
        </div>
      </Section>

      <Section title="Searching">
        <div className={grid}>
          <Num label="Minutes per search (stopped)" value={params.searchMinutes} min={1} onChange={(searchMinutes) => set({ searchMinutes: searchMinutes ?? 1 })} />
          <NumberList label="Out-of-area DC penalties" value={params.outOfArea} onChange={(outOfArea) => set({ outOfArea })} hint="Comma separated; the DM picks one" />
          <Num label="+DC per earlier find" value={params.escalation} min={0} onChange={(escalation) => set({ escalation: escalation ?? 0 })} />
          <Choice
            label="Finds count per"
            value={params.escalationArea}
            options={['cell', 'zone'] as const}
            labels={{ cell: 'Grid cell (square or hex)', zone: 'Resource zone' }}
            onChange={(escalationArea) => set({ escalationArea })}
          />
          <Num label="Finds respawn after (days)" value={params.respawnDays} min={0} blank="never" hint="Empty: never; zones may set their own" onChange={(respawnDays) => set({ respawnDays })} />
          <Num label="Gatherers at once" value={params.maxGatherers} min={1} blank="everyone" hint="Empty: everyone" onChange={(maxGatherers) => set({ maxGatherers })} />
          <Num label="Helpers need rank" value={params.helperMinRank} min={0} blank="any" hint="Empty: only the profession" onChange={(helperMinRank) => set({ helperMinRank })} />
        </div>
      </Section>

      <Section title="Searches per day while travelling" hint="The searches are part of the day's travel; gathering takes its own time.">
        <Head cols="1.5fr 1fr auto" names={['Pace', 'Searches', '']} />
        {pace.map((p, i) => (
          <div key={i} className="grid items-center gap-2" style={{ gridTemplateColumns: '1.5fr 1fr auto' }} data-testid="pace-row">
            <TextCell label={`Pace ${i + 1}`} value={p.pace} onChange={(v) => set({ pace: replace<PaceSearches>(pace, i, { pace: v }) })} />
            <NumCell label={`Searches at ${p.pace || 'pace'}`} value={p.rolls} onChange={(rolls) => set({ pace: replace<PaceSearches>(pace, i, { rolls: rolls ?? 0 }) })} />
            <RemoveButton label={`Remove ${p.pace || 'pace'}`} onClick={() => set({ pace: without(pace, i) })} />
          </div>
        ))}
        <AddButton label="Add pace" onClick={() => set({ pace: [...pace, { pace: '', rolls: 1 }] })} />
      </Section>

      <Section title="Critical results">
        <Toggle label="A natural 1 fails" checked={c.nat1Fails} onChange={(nat1Fails) => crits({ nat1Fails })} />
        {c.nat1Fails && (
          <div className={grid}>
            <Num label="Still 1 unit on a natural 1 from rank" value={c.nat1SalvageRank} min={0} blank="never" hint="Empty: never" onChange={(nat1SalvageRank) => crits({ nat1SalvageRank })} />
            <Num label="…for tiers up to DC" value={c.nat1SalvageMaxDc} min={0} onChange={(v) => crits({ nat1SalvageMaxDc: v ?? 0 })} />
          </div>
        )}
        <Toggle label="A natural 20 on a search always finds" checked={c.nat20Succeeds} onChange={(nat20Succeeds) => crits({ nat20Succeeds, nat20Tier: nat20Succeeds ? c.nat20Tier : null })} />
        {c.nat20Succeeds && (
          <div className={grid}>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Finds tier</span>
              <NativeSelect value={c.nat20Tier ?? ''} aria-label="Tier a natural 20 finds" onChange={(e) => crits({ nat20Tier: e.target.value || null })} className="h-8 text-sm">
                <option value="">The tier searched for</option>
                {tiers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name || t.id}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <Num label="Then gathers at least (units)" value={c.nat20MinUnits} min={0} onChange={(v) => crits({ nat20MinUnits: v ?? 0 })} hint="The gather can't fail" />
          </div>
        )}
        <Toggle
          label="A natural 20 on the gather roll"
          checked={c.nat20Gather !== null}
          onChange={(on) => crits({ nat20Gather: on ? { units: 2, minutes: null, tiers: [] } : null })}
        />
        {c.nat20Gather && (
          <div className="flex flex-col gap-2">
            <div className={grid}>
              <Num label="At least (units)" value={c.nat20Gather.units} min={0} onChange={(units) => crits({ nat20Gather: { ...c.nat20Gather!, units: units ?? 0 } })} />
              <Num label="In (minutes)" value={c.nat20Gather.minutes} min={0} blank="usual" hint="Empty: the usual time" onChange={(minutes) => crits({ nat20Gather: { ...c.nat20Gather!, minutes } })} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">Only on</span>
              {tiers.map((t) => {
                const on = c.nat20Gather!.tiers.includes(t.id)
                return (
                  <label key={t.id} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => crits({ nat20Gather: { ...c.nat20Gather!, tiers: on ? c.nat20Gather!.tiers.filter((x) => x !== t.id) : [...c.nat20Gather!.tiers, t.id] } })}
                    />
                    {t.name || t.id}
                  </label>
                )
              })}
              <span className="text-muted-foreground">(none ticked: every tier)</span>
            </div>
          </div>
        )}
        <Toggle label="Natural 20 on both the search and the gather" checked={c.double20 !== null} onChange={(on) => crits({ double20: on ? { units: 4, minutes: null } : null })} />
        {c.double20 && (
          <div className={grid}>
            <Num label="At least (units)" value={c.double20.units} min={0} onChange={(units) => crits({ double20: { ...c.double20!, units: units ?? 0 } })} />
            <Num label="In (minutes)" value={c.double20.minutes} min={0} blank="usual" hint="Empty: the usual time" onChange={(minutes) => crits({ double20: { ...c.double20!, minutes } })} />
          </div>
        )}
      </Section>
    </div>
  )
}

/* -------------------------------- crafting -------------------------------- */

const DC_FROM_LABELS: Record<(typeof CRAFT_DC_FROM)[number], string> = { tier: "The material tier's search DC", fixed: 'A base DC' }

/** A percent range (both ends the same for a fixed share; the rule sorts them). */
function PctRange({ label, value, onChange }: { label: string; value: [number, number]; onChange(v: [number, number]): void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
        <NumCell label={`${label} from`} value={value[0]} onChange={(v) => onChange([v ?? 0, value[1]])} />
        <span className="text-xs text-muted-foreground">to</span>
        <NumCell label={`${label} to`} value={value[1]} onChange={(v) => onChange([value[0], v ?? 0])} />
      </div>
    </label>
  )
}

export function CraftingParamsEditor({ params, onChange }: { params: CraftingParams; onChange(p: CraftingParams): void }) {
  const set = (patch: Partial<CraftingParams>) => onChange({ ...params, ...patch })
  const crits = (patch: Partial<CraftingCrits>) => set({ crits: { ...params.crits, ...patch } })
  const { complexity, tierBlocks, crits: c, salvage } = params
  const gatheringTiers = useActiveRules().gathering?.tiers ?? []
  const unused = gatheringTiers.filter((t) => !tierBlocks.some((b) => b.tier === t.id))
  const tierName = (id: string) => gatheringTiers.find((t) => t.id === id)?.name ?? id
  return (
    <div className="flex flex-col gap-3" data-testid="crafting-params">
      <Section title="Work blocks" hint="Projects are worked in blocks of game time; recipes give their work in blocks.">
        <div className={grid}>
          <Num label="Minutes per block" value={params.blockMinutes} min={1} onChange={(blockMinutes) => set({ blockMinutes: blockMinutes ?? 60 })} />
          <Num label="Hours in a work day" value={params.workDayHours} min={0.25} max={24} step={0.25} onChange={(workDayHours) => set({ workDayHours: workDayHours ?? 8 })} />
        </div>
        <Toggle label="Round multiplied blocks up" checked={params.roundUp} onChange={(roundUp) => set({ roundUp })} />
      </Section>

      <Section title="Check DC" hint="A recipe with a DC of its own uses it; otherwise the DC is built from these.">
        <div className={grid}>
          <Choice label="Base of the DC" value={params.dcFrom} options={CRAFT_DC_FROM} labels={DC_FROM_LABELS} onChange={(dcFrom) => set({ dcFrom })} />
          <Num
            label={params.dcFrom === 'tier' ? 'Base DC (no tier)' : 'Base DC'}
            value={params.baseDc}
            min={0}
            onChange={(baseDc) => set({ baseDc: baseDc ?? 10 })}
          />
        </div>
        <Head cols="1.5fr 1fr auto" names={['Complexity', '+DC', '']} />
        {complexity.map((l, i) => (
          <div key={l.id || i} className="grid items-center gap-2" style={{ gridTemplateColumns: '1.5fr 1fr auto' }} data-testid="complexity-row">
            <TextCell label={`Complexity ${i + 1}`} value={l.name} onChange={(name) => set({ complexity: replace<ComplexityLevel>(complexity, i, { name }) })} />
            <NumCell label={`DC of ${l.name || 'complexity'}`} value={l.dc} onChange={(dc) => set({ complexity: replace<ComplexityLevel>(complexity, i, { dc: dc ?? 0 }) })} />
            <RemoveButton label={`Remove ${l.name || 'complexity'}`} onClick={() => set({ complexity: without(complexity, i) })} />
          </div>
        ))}
        <AddButton
          label="Add complexity"
          onClick={() => set({ complexity: [...complexity, { id: slugId('level', complexity.map((l) => l.id)), name: '', dc: (complexity.at(-1)?.dc ?? 0) + 2 }] })}
        />
      </Section>

      <Section
        title="Work by material tier"
        hint={gatheringTiers.length ? 'Blocks × this for materials of a tier (tiers not listed: × 1).' : 'Add the gathering rule to name resource tiers; blocks are then multiplied per tier.'}
      >
        {tierBlocks.length > 0 && <Head cols="1.5fr 1fr auto" names={['Tier', 'Blocks ×', '']} />}
        {tierBlocks.map((b, i) => (
          <div key={b.tier || i} className="grid items-center gap-2" style={{ gridTemplateColumns: '1.5fr 1fr auto' }} data-testid="tier-blocks-row">
            {gatheringTiers.length ? (
              <NativeSelect
                value={b.tier}
                aria-label={`Tier ${i + 1}`}
                onChange={(e) => set({ tierBlocks: replace<TierBlocks>(tierBlocks, i, { tier: e.target.value }) })}
                className="h-8 text-sm"
              >
                {!gatheringTiers.some((t) => t.id === b.tier) && <option value={b.tier}>{b.tier}</option>}
                {gatheringTiers
                  .filter((t) => t.id === b.tier || !tierBlocks.some((x) => x.tier === t.id))
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name || t.id}
                    </option>
                  ))}
              </NativeSelect>
            ) : (
              <TextCell label={`Tier ${i + 1}`} value={b.tier} onChange={(tier) => set({ tierBlocks: replace<TierBlocks>(tierBlocks, i, { tier: tier.toLowerCase() }) })} />
            )}
            <NumCell label={`Blocks × for ${tierName(b.tier) || 'tier'}`} value={b.multiplier} step={0.25} onChange={(m) => set({ tierBlocks: replace<TierBlocks>(tierBlocks, i, { multiplier: m ?? 1 }) })} />
            <RemoveButton label={`Remove ${tierName(b.tier) || 'tier'}`} onClick={() => set({ tierBlocks: without(tierBlocks, i) })} />
          </div>
        ))}
        {(unused.length > 0 || !gatheringTiers.length) && (
          <AddButton
            label="Add tier"
            onClick={() => {
              const tier = unused[0]?.id ?? ''
              set({ tierBlocks: [...tierBlocks, { tier, multiplier: (tierBlocks.at(-1)?.multiplier ?? 1) + 0.5 }] })
            }}
          />
        )}
      </Section>

      <Section title="XP and failure">
        <div className={grid}>
          <Num label="Profession XP per block" value={params.xpPerBlock} min={0} step={0.5} onChange={(xpPerBlock) => set({ xpPerBlock: xpPerBlock ?? 0 })} />
          <Num label="XP for a finished item" value={params.successXp} min={0} onChange={(successXp) => set({ successXp: successXp ?? 0 })} />
          <Num label="Materials back on a failure (%)" value={params.failReturnPct} min={0} max={100} onChange={(failReturnPct) => set({ failReturnPct: failReturnPct ?? 0 })} />
        </div>
      </Section>

      <Section title="Critical results" hint="The check is rolled when a project starts.">
        <Toggle label="A natural 1 fails" checked={c.nat1Fails} onChange={(nat1Fails) => crits({ nat1Fails, nat1Ruins: nat1Fails && c.nat1Ruins })} />
        {c.nat1Fails && <Toggle label="…and ruins the materials" checked={c.nat1Ruins} onChange={(nat1Ruins) => crits({ nat1Ruins })} />}
        <Toggle label="A natural 1 may be re-rolled once" checked={c.reroll !== null} onChange={(on) => crits({ reroll: on ? { maxDc: 15, minutes: params.blockMinutes } : null })} />
        {c.reroll && (
          <div className={grid}>
            <Num label="On checks up to DC" value={c.reroll.maxDc} min={0} onChange={(maxDc) => crits({ reroll: { ...c.reroll!, maxDc: maxDc ?? 0 } })} />
            <Num label="For more work (minutes)" value={c.reroll.minutes} min={0} hint="Added to the project as blocks" onChange={(minutes) => crits({ reroll: { ...c.reroll!, minutes: minutes ?? 0 } })} />
          </div>
        )}
        <Toggle label="A natural 20 succeeds" checked={c.nat20Succeeds} onChange={(nat20Succeeds) => crits({ nat20Succeeds })} />
        <Toggle label="A natural 20 halves the work" checked={c.nat20Halves} onChange={(nat20Halves) => crits({ nat20Halves })} />
      </Section>

      <Section title="Salvage" hint="Taking an item apart gives back a share of its recipe's materials, rolled in the range.">
        <div className={grid}>
          <PctRange label="Mundane items (%)" value={salvage.mundane} onChange={(mundane) => set({ salvage: { ...salvage, mundane } })} />
          <PctRange label="Magic items (%)" value={salvage.magic} onChange={(magic) => set({ salvage: { ...salvage, magic } })} />
          <Num label="Blocks to take apart" value={salvage.blocks} min={0} onChange={(blocks) => set({ salvage: { ...salvage, blocks: blocks ?? 0 } })} />
        </div>
      </Section>
    </div>
  )
}
