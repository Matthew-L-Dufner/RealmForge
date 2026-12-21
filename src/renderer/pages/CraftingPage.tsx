import { Ban, CheckCircle2, ChevronDown, Dices, Hammer, History, PackageOpen, Play, Plus, Recycle, Undo2, XCircle } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatDate, formatTime, harptos, minutesToDate, normalizeCalendar } from '@shared/calendar'
import type { CharacterRecord, CraftingProjectRecord, LootItemRecord } from '@shared/domain'
import { HOUSE_RULE_META } from '@shared/houseRules'
import { rankOf, unfamiliarDisadvantage, type CraftingParams, type GatheringParams, type ProfessionsParams } from '@shared/professions'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { Input, NativeSelect, Textarea } from '../components/ui/input'
import { Switch } from '../components/ui/switch'
import {
  blocksAfterCheck,
  craftBlocks,
  craftCheck,
  craftDc,
  craftXp,
  durationText,
  findComplexity,
  findTier,
  matchMaterials,
  materialScore,
  materialShortfalls,
  parseBlocks,
  parseDc,
  parseMaterials,
  parseQtyName,
  recipeFromPage,
  rerollBlocks,
  rollSalvagePct,
  salvageReturn,
  timeBlocksLeft,
  type Recipe
} from '../lib/crafting'
import type { RollMode } from '../lib/diceEngine'
import { fmtMod } from '../lib/dnd'
import { findProfession, gathererBonus, rollD20, typedD20, type D20 } from '../lib/gathering'
import { cn } from '../lib/utils'
import { finishProject, salvageItem, startProject, undoProject, workProjects } from '../stores/craftingActions'
import { useCrafting } from '../stores/craftingStore'
import { useHouseRules, useLoot, useParty, useWiki } from '../stores/codexStores'
import { useActiveRules } from '../stores/houseRulesStore'
import { usePastLock } from '../stores/pastLock'
import { useUi } from '../stores/uiStore'
import { useActiveCampaign } from '../stores/worldStore'

function Panel({ icon, title, aside, children, testId }: { icon: ReactNode; title: string; aside?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4" data-testid={testId} aria-label={title}>
      <div className="flex items-center gap-2">
        <span className="text-primary [&_svg]:size-4">{icon}</span>
        <h2 className="flex-1 font-display text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1', className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

/** The Crafting screen: needs the crafting house rule (professions and gathering add ranks and material tiers). */
export function CraftingPage() {
  const rules = useActiveRules()
  const campaign = useActiveCampaign()
  if (!campaign) return null
  if (!rules.crafting) return <TurnOnCrafting hasProfessions={!!rules.professions} />
  return <Crafting craft={rules.crafting} prof={rules.professions} gather={rules.gathering} />
}

function TurnOnCrafting({ hasProfessions }: { hasProfessions: boolean }) {
  const all = useHouseRules((s) => s.items)
  const create = useHouseRules((s) => s.create)
  const setPage = useUi((s) => s.setPage)
  const missing = (['crafting', 'professions'] as const).filter((k) => k === 'crafting' || !hasProfessions)
  const exists = all.some((r) => r.kind === 'crafting')
  const add = async () => {
    for (const kind of missing) if (!all.some((r) => r.kind === kind)) await create({ kind })
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-10 text-center" data-testid="crafting-off">
        <Hammer className="mx-auto size-10 text-primary" />
        <h1 className="font-display text-xl font-semibold">Crafting</h1>
        <p className="text-sm text-muted-foreground">
          Crafting follows the {HOUSE_RULE_META.crafting.label} house rule: work blocks, complexity, the check’s criticals, profession XP and salvage, so you can enter your own tables.
          {!hasProfessions && ` The ${HOUSE_RULE_META.professions.label} rule adds mastery ranks and gear to the crafter’s bonus.`}
        </p>
        {exists ? (
          <>
            <p className="text-sm">{HOUSE_RULE_META.crafting.label} is in this world but switched off for this campaign or its game rules.</p>
            <Button className="mx-auto" onClick={() => setPage('rules')}>
              Open House Rules
            </Button>
          </>
        ) : (
          <div className="flex justify-center gap-2">
            <Button onClick={() => void add()}>
              <Plus /> Add {missing.length === 2 ? 'the crafting and professions rules' : 'the rule'} from the catalogue
            </Button>
            <Button variant="outline" onClick={() => setPage('rules')}>
              House Rules
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ------------------------------- the screen ------------------------------- */

const combine = (a: RollMode, unfamiliar: boolean): RollMode => (!unfamiliar ? a : a === 'advantage' ? 'normal' : 'disadvantage')
const dice = (rolls: number[]) => (rolls.length > 1 ? `[${rolls.join(', ')}]` : String(rolls[0]))
const holderName = (party: CharacterRecord[], id: string | null) => (id ? (party.find((p) => p.id === id)?.name ?? 'someone') : 'stash')

interface CraftProps {
  craft: CraftingParams
  prof: ProfessionsParams | null
  gather: GatheringParams | null
}

function Crafting(props: CraftProps) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-6xl gap-6 p-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-4">
          <NewProject {...props} />
          <SalvagePanel {...props} />
        </div>
        <div className="flex flex-col gap-4">
          <ProjectsPanel craft={props.craft} />
          <FinishedPanel />
        </div>
      </div>
    </div>
  )
}

interface Manual {
  name: string
  profession: string
  dc: string
  blocks: string
  materials: string
  result: string
}
const NO_MANUAL: Manual = { name: '', profession: '', dc: '', blocks: '1', materials: '', result: '' }

function NewProject({ craft, prof, gather }: CraftProps) {
  const wiki = useWiki((s) => s.items)
  const party = useParty((s) => s.items)
  const loot = useLoot((s) => s.items)
  const past = usePastLock((s) => s.view !== null)
  const pending = useCrafting((s) => s.pendingRecipe)
  const recipes = useMemo(() => wiki.filter((w) => w.type === 'recipe').sort((a, b) => a.title.localeCompare(b.title)), [wiki])

  const [recipeId, setRecipeId] = useState<string>(pending ?? recipes[0]?.id ?? '')
  useEffect(() => {
    if (pending) {
      setRecipeId(pending)
      useCrafting.getState().craftRecipe(null)
    }
  }, [pending])
  const page = recipes.find((r) => r.id === recipeId) ?? null
  const [manual, setManual] = useState<Manual>(NO_MANUAL)
  const recipe: Recipe = useMemo(
    () =>
      page
        ? recipeFromPage(page, craft)
        : {
            pageId: null,
            name: manual.name.trim(),
            profession: manual.profession.trim(),
            complexity: '',
            dc: parseDc(manual.dc),
            blocks: parseBlocks(manual.blocks || '1', craft),
            materials: parseMaterials(manual.materials),
            result: manual.result.trim() ? parseQtyName(manual.result) : { qty: 1, name: '' },
            makes: [],
            tier: '',
            rank: null
          },
    [page, manual, craft]
  )

  const [tier, setTier] = useState('')
  const [complexity, setComplexity] = useState('')
  const [crafterId, setCrafterId] = useState('')
  const [crew, setCrew] = useState(1)
  const [extraDc, setExtraDc] = useState(0)
  const [extraBlocks, setExtraBlocks] = useState(0)
  const [blocksPick, setBlocksPick] = useState<number | null>(null)
  const [picks, setPicks] = useState<Record<number, { lootId?: string | null; qty?: number }>>({})
  const [make, setMake] = useState('')
  const [resultName, setResultName] = useState('')
  const [resultQty, setResultQty] = useState<number | null>(null)
  const [carry, setCarry] = useState(true)
  const [mode, setMode] = useState<RollMode>('normal')
  const [unfamiliar, setUnfamiliar] = useState(false)
  const [extraBonus, setExtraBonus] = useState(0)
  const [typed, setTyped] = useState('')
  const [d20, setD20] = useState<D20 | null>(null)
  const [rerolled, setRerolled] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  // A new recipe starts a new project.
  useEffect(() => {
    setPicks({})
    setMake('')
    setResultName('')
    setResultQty(null)
    setBlocksPick(null)
    setComplexity('')
    setD20(null)
    setRerolled(false)
  }, [recipeId])

  const crafter = party.find((p) => p.id === crafterId) ?? null
  const cp = crafter ? findProfession(crafter.sheet.professions, recipe.profession) : null
  const bonus = prof && cp ? gathererBonus(cp, prof, extraBonus) : null
  const rank = prof && cp ? rankOf(cp, prof).rank : null
  const total = bonus ? bonus.gather : extraBonus
  const rollMode = combine(mode, unfamiliar && !!prof && unfamiliarDisadvantage(prof, rank ?? 0))
  const tierText = recipe.tier || tier || null
  const choice = { tier: tierText, complexity: complexity || null, blocks: blocksPick, extraDc, extraBlocks }
  const dc = craftDc(recipe, craft, gather, choice)
  const blocks = craftBlocks(recipe, craft, gather, choice)
  const check = d20 ? craftCheck(craft, { d20, bonus: total, dc: dc.dc, rerolled }) : null
  const blocksTotal = blocksAfterCheck(blocks.blocks + (check?.rerolled ? rerollBlocks(craft) : 0), check)
  const auto = useMemo(() => matchMaterials(recipe.materials, loot, crafterId || null), [recipe.materials, loot, crafterId])
  const mats = auto.map((m, i) => ({ ...m, lootId: picks[i]?.lootId !== undefined ? picks[i]!.lootId! : m.lootId, qty: picks[i]?.qty ?? m.qty }))
  const short = materialShortfalls(mats, loot)
  const made = make || recipe.makes[0] || ''
  const result = resultName.trim() || recipe.result.name || made || recipe.name
  const qty = resultQty ?? recipe.result.qty
  const name = recipe.name || result
  const level = findComplexity(craft, complexity || recipe.complexity)
  const lowRank = recipe.rank !== null && (rank ?? 0) < recipe.rank
  const crafting = (prof?.professions ?? []).filter((p) => p.kind === 'crafting')

  const roll = () => {
    const n = Number(typed)
    setD20(typed.trim() !== '' && Number.isFinite(n) ? typedD20(n) : rollD20(rollMode))
    setRerolled(false)
  }
  const reroll = () => {
    setD20(rollD20(rollMode))
    setRerolled(true)
  }

  const start = async () => {
    const die = d20 ?? (typed.trim() !== '' && Number.isFinite(Number(typed)) ? typedD20(Number(typed)) : rollD20(rollMode))
    if (!d20) setD20(die)
    const c = craftCheck(craft, { d20: die, bonus: total, dc: dc.dc, rerolled })
    setBusy(true)
    const p = await startProject({
      recipeId: page?.id ?? null,
      name,
      profession: recipe.profession,
      characterId: crafter?.id ?? null,
      tier: tierText ?? '',
      complexity: level?.name ?? recipe.complexity,
      dc: dc.dc,
      blocks: blocksAfterCheck(blocks.blocks + (c.rerolled ? rerollBlocks(craft) : 0), c),
      crew,
      materials: mats.map((m) => ({ name: m.need.names[0] ?? m.need.text, lootId: m.lootId, qty: m.qty })),
      resultName: result,
      resultQty: qty,
      carry,
      check: c,
      note: note.trim()
    })
    setBusy(false)
    if (p) {
      setD20(null)
      setTyped('')
      setRerolled(false)
      setPicks({})
      setNote('')
    }
  }

  return (
    <Panel icon={<Hammer />} title="New project" testId="crafting-new">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Recipe" className="col-span-2">
          <NativeSelect value={recipeId} onChange={(e) => setRecipeId(e.target.value)} aria-label="Recipe" className="h-8 text-sm">
            {recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
                {r.data.fields.profession ? ` · ${r.data.fields.profession}` : ''}
              </option>
            ))}
            <option value="">Without a recipe (type it in)</option>
          </NativeSelect>
        </Field>
        {recipes.length === 0 && (
          <p className="col-span-2 text-xs text-muted-foreground">Recipes are Homebrew pages of type Recipe (or imported). Without one, type the project in below.</p>
        )}
        {!page && (
          <>
            <Field label="Project">
              <Input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} placeholder="Iron lantern" aria-label="Project name" className="h-8" />
            </Field>
            <Field label="Profession">
              <Input value={manual.profession} list="craft-professions" onChange={(e) => setManual({ ...manual, profession: e.target.value })} placeholder="Smithing" aria-label="Profession" className="h-8" />
              <datalist id="craft-professions">
                {crafting.map((p) => (
                  <option key={p.name} value={p.name} />
                ))}
              </datalist>
            </Field>
            <Field label="DC (empty: by tier)">
              <Input value={manual.dc} onChange={(e) => setManual({ ...manual, dc: e.target.value })} placeholder="15 or +2" aria-label="DC" className="h-8" />
            </Field>
            <Field label="Work blocks">
              <Input value={manual.blocks} onChange={(e) => setManual({ ...manual, blocks: e.target.value })} placeholder="4, 2-3, 3 hours" aria-label="Work blocks" className="h-8" />
            </Field>
            <Field label="Materials" className="col-span-2">
              <Input value={manual.materials} onChange={(e) => setManual({ ...manual, materials: e.target.value })} placeholder="2 Iron ingot + 1 Glass pane" aria-label="Materials" className="h-8" />
            </Field>
            <Field label="Result (empty: the project)" className="col-span-2">
              <Input value={manual.result} onChange={(e) => setManual({ ...manual, result: e.target.value })} placeholder="Iron lantern" aria-label="Result" className="h-8" />
            </Field>
          </>
        )}
        <Field label="Crafter">
          <NativeSelect value={crafterId} onChange={(e) => setCrafterId(e.target.value)} aria-label="Crafter" className="h-8 text-sm">
            <option value="">The party (no one in particular)</option>
            {party.map((pc) => (
              <option key={pc.id} value={pc.id}>
                {pc.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Material tier">
          {recipe.tier ? (
            <Input value={findTier(gather, recipe.tier)?.name ?? recipe.tier} readOnly aria-label="Material tier" className="h-8" />
          ) : (
            <NativeSelect value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Material tier" className="h-8 text-sm">
              <option value="">None</option>
              {(gather?.tiers ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (DC {t.dc})
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label="Complexity">
          <NativeSelect value={complexity} onChange={(e) => setComplexity(e.target.value)} aria-label="Complexity" className="h-8 text-sm">
            <option value="">{recipe.complexity ? `The recipe’s (${recipe.complexity})` : 'None'}</option>
            {craft.complexity.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (+{c.dc})
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Crew (workers)">
          <Input type="number" min={1} value={crew} onChange={(e) => setCrew(Math.max(1, Math.round(Number(e.target.value)) || 1))} aria-label="Crew" className="h-8" />
        </Field>
        {recipe.makes.length > 0 && (
          <Field label="Item">
            <NativeSelect value={made} onChange={(e) => setMake(e.target.value)} aria-label="Item made" className="h-8 text-sm">
              {recipe.makes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {recipe.blocks.max > recipe.blocks.min && !recipe.blocks.byTier.length && (
          <Field label={`Work blocks (${recipe.blocks.min}–${recipe.blocks.max})`}>
            <Input
              type="number"
              min={recipe.blocks.min}
              max={recipe.blocks.max}
              value={blocksPick ?? recipe.blocks.min}
              onChange={(e) => setBlocksPick(Number(e.target.value))}
              aria-label="Work blocks in the range"
              className="h-8"
            />
          </Field>
        )}
      </div>

      {crafter && (
        <p className="text-xs text-muted-foreground" data-testid="crafter-bonus">
          {cp && bonus ? `${crafter.name}: ${cp.name} rank ${bonus.rank} ${bonus.title}, ${fmtMod(bonus.gather)}` : `${crafter.name} has no ${recipe.profession || 'profession'} on their sheet`}
          {lowRank && <span className="text-amber-300"> · the recipe needs rank {recipe.rank}</span>}
        </p>
      )}

      <div className="flex flex-col gap-1.5" data-testid="craft-materials">
        <span className="text-xs text-muted-foreground">Materials</span>
        {mats.length === 0 && <span className="text-xs text-muted-foreground">None listed.</span>}
        {mats.map((m, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm" data-testid="craft-material">
            <Input
              type="number"
              min={0}
              value={m.qty}
              onChange={(e) => setPicks((p) => ({ ...p, [i]: { ...p[i], qty: Math.max(0, Math.round(Number(e.target.value)) || 0) } }))}
              aria-label={`${m.need.names[0]} count`}
              className="h-7 w-16"
            />
            <span className="min-w-28">
              {m.need.names.join(' / ')}
              {m.need.qtyMax > m.need.qty && <span className="text-xs text-muted-foreground"> ({m.need.qty}–{m.need.qtyMax})</span>}
              {m.need.note && <span className="text-xs text-muted-foreground"> ({m.need.note})</span>}
            </span>
            <NativeSelect
              value={m.lootId ?? ''}
              onChange={(e) => setPicks((p) => ({ ...p, [i]: { ...p[i], lootId: e.target.value || null } }))}
              aria-label={`${m.need.names[0]} from`}
              className="h-7 flex-1 text-xs"
            >
              <option value="">Not from the loot</option>
              {(m.candidates.length ? m.candidates : loot).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} × {l.qty} ({holderName(party, l.ownerId)})
                </option>
              ))}
            </NativeSelect>
          </div>
        ))}
        {short.length > 0 && <p className="text-xs text-amber-300">Missing: {short.join('; ')}</p>}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Field label="Result" className="col-span-2">
          <Input value={resultName} placeholder={result} onChange={(e) => setResultName(e.target.value)} aria-label="Result name" className="h-8" />
        </Field>
        <Field label="How many">
          <Input type="number" min={1} value={qty} onChange={(e) => setResultQty(Math.max(1, Math.round(Number(e.target.value)) || 1))} aria-label="Result count" className="h-8" />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1 rounded-lg bg-background/40 p-2.5" data-testid="craft-dc">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-muted-foreground">Check DC</span>
            <span className="font-display text-2xl font-semibold tabular-nums text-primary">{dc.dc}</span>
          </div>
          {dc.parts.map((p, i) => (
            <div key={i} className="flex justify-between text-xs text-muted-foreground">
              <span>{p.label}</span>
              <span className="tabular-nums">{i === 0 ? p.value : fmtMod(p.value)}</span>
            </div>
          ))}
          <label className="mt-1 flex items-center justify-between gap-2 text-xs">
            Extra DC
            <Input type="number" value={extraDc} onChange={(e) => setExtraDc(Math.round(Number(e.target.value)) || 0)} aria-label="Extra DC" className="h-7 w-16" />
          </label>
        </div>
        <div className="flex flex-col gap-1 rounded-lg bg-background/40 p-2.5" data-testid="craft-blocks">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-muted-foreground">Work</span>
            <span className="font-display text-2xl font-semibold tabular-nums text-primary">{blocksTotal}</span>
          </div>
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>
              {blocks.base} block{blocks.base === 1 ? '' : 's'}
              {blocks.multiplier !== 1 && ` × ${blocks.multiplier}`}
            </span>
            <span>{craft.blockMinutes} min each</span>
          </div>
          {check?.halved && <div className="text-xs text-success">Halved by the natural 20</div>}
          {check?.rerolled && rerollBlocks(craft) > 0 && <div className="text-xs text-amber-300">+{rerollBlocks(craft)} for the re-roll</div>}
          <div className="text-xs text-muted-foreground">
            {durationText((blocksTotal * craft.blockMinutes) / crew)} of work{crew > 1 ? ` with ${crew} workers` : ''}
          </div>
          <label className="mt-1 flex items-center justify-between gap-2 text-xs">
            Extra blocks
            <Input type="number" value={extraBlocks} onChange={(e) => setExtraBlocks(Math.round(Number(e.target.value)) || 0)} aria-label="Extra blocks" className="h-7 w-16" />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <NativeSelect value={mode} onChange={(e) => setMode(e.target.value as RollMode)} aria-label="Roll mode" className="h-7 w-32 text-xs">
          <option value="normal">Normal</option>
          <option value="advantage">Advantage</option>
          <option value="disadvantage">Disadvantage</option>
        </NativeSelect>
        <label className="flex items-center gap-1.5">
          <Switch checked={unfamiliar} onCheckedChange={setUnfamiliar} aria-label="Unfamiliar craft" />
          Unfamiliar craft
        </label>
        {rollMode !== mode && <span className="text-amber-300">{rollMode === 'disadvantage' ? 'disadvantage: unfamiliar' : 'cancelled out'}</span>}
        <label className="flex items-center gap-1">
          bonus
          <Input type="number" value={extraBonus} onChange={(e) => setExtraBonus(Math.round(Number(e.target.value)) || 0)} aria-label="Extra bonus" className="h-7 w-14" />
        </label>
        <label className="flex items-center gap-1">
          d20
          <Input type="number" min={1} max={20} value={typed} placeholder="roll" onChange={(e) => setTyped(e.target.value)} aria-label="Check die" className="h-7 w-16" />
        </label>
        <Button size="sm" variant="secondary" className="h-7" onClick={roll}>
          <Dices /> Roll check
        </Button>
      </div>
      {check && (
        <div className={cn('flex flex-wrap items-center gap-2 rounded-md bg-background/50 p-2 text-xs', check.success ? 'text-success' : 'text-muted-foreground')} data-testid="craft-check">
          <span className="font-mono">
            {dice(check.rolls)} {fmtMod(check.bonus)} = {check.total}
          </span>
          <span>vs DC {check.dc}</span>
          <span className="font-medium">{check.success ? 'Will succeed' : 'Will fail'}</span>
          {check.nat20 && <span className="text-amber-300">natural 20{check.halved ? ': half the work' : ''}</span>}
          {check.nat1 && <span className="text-amber-300">natural 1{check.ruined ? ': the materials will be ruined' : ''}</span>}
          {check.canReroll && (
            <Button size="sm" variant="ghost" className="h-6" onClick={reroll}>
              Re-roll (+{rerollBlocks(craft)} block{rerollBlocks(craft) === 1 ? '' : 's'})
            </Button>
          )}
        </div>
      )}

      <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Project note" rows={1} className="text-sm" />
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={carry} onCheckedChange={setCarry} aria-label="The crafter carries the result" />
          {carry && crafter ? `Into ${crafter.name}’s pack` : 'Into the party stash'}
        </label>
        <span className="flex-1 text-xs text-muted-foreground">
          {craftXp(craft, blocksTotal, true)} {recipe.profession || 'profession'} XP on a success ({craftXp(craft, blocksTotal, false)} on a failure)
        </span>
        <Button onClick={() => void start()} disabled={busy || past || !name || short.length > 0} data-testid="start-project">
          <Play /> Start project
        </Button>
      </div>
    </Panel>
  )
}

/* -------------------------------- projects -------------------------------- */

function ProjectsPanel({ craft }: { craft: CraftingParams }) {
  const projects = useCrafting((s) => s.items)
  const party = useParty((s) => s.items)
  const past = usePastLock((s) => s.view !== null)
  const active = projects.filter((p) => p.status === 'active')
  const [hours, setHours] = useState(1)
  const dayBlocks = Math.max(1, Math.floor((craft.workDayHours * 60) / craft.blockMinutes))
  const work = (list: { p: CraftingProjectRecord; blocks: number }[]) => {
    const real = list.map(({ p, blocks }) => ({ id: p.id, blocks: Math.min(blocks, timeBlocksLeft(p.blocksTotal, p.blocksDone, p.crew)) })).filter((w) => w.blocks > 0)
    const minutes = Math.max(0, ...real.map((w) => w.blocks)) * craft.blockMinutes
    void workProjects(real, minutes)
  }
  const allBlocks = Math.max(1, Math.ceil((hours * 60) / craft.blockMinutes))
  return (
    <Panel
      icon={<Hammer />}
      title="Projects"
      testId="crafting-projects"
      aside={<span className="text-xs text-muted-foreground">{active.length} under way</span>}
    >
      {active.length === 0 && <p className="text-sm text-muted-foreground">No projects under way.</p>}
      {active.map((p) => {
        const left = timeBlocksLeft(p.blocksTotal, p.blocksDone, p.crew)
        return (
          <div key={p.id} className="flex flex-col gap-2 rounded-lg border border-border p-2.5" data-testid="project-row">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-medium">{p.name}</span>
              <span className="text-xs text-muted-foreground">
                {holderName(party, p.characterId) === 'stash' ? 'the party' : holderName(party, p.characterId)}
                {p.profession && ` · ${p.profession}`} · DC {p.dc}
                {p.crew > 1 && ` · crew of ${p.crew}`}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
              <div className="h-full bg-primary" style={{ width: `${Math.round((p.blocksDone / Math.max(1, p.blocksTotal)) * 100)}%` }} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span data-testid="project-progress">
                {p.blocksDone}/{p.blocksTotal} blocks · {durationText(left * craft.blockMinutes)} left
              </span>
              {p.check && (
                <span className={p.check.success ? 'text-success' : 'text-amber-300'} title="The check rolled at the start (for the DM)">
                  {dice(p.check.rolls)} {fmtMod(p.check.bonus)} = {p.check.total}: {p.check.success ? 'will succeed' : 'will fail'}
                </span>
              )}
              {p.resultName && (
                <span>
                  → {p.resultQty > 1 ? `${p.resultQty} ` : ''}
                  {p.resultName}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="secondary" className="h-7" disabled={past} onClick={() => work([{ p, blocks: 1 }])}>
                1 block
              </Button>
              {dayBlocks > 1 && (
                <Button size="sm" variant="secondary" className="h-7" disabled={past} onClick={() => work([{ p, blocks: dayBlocks }])}>
                  A work day ({craft.workDayHours} h)
                </Button>
              )}
              <Button size="sm" variant="secondary" className="h-7" disabled={past} onClick={() => work([{ p, blocks: left }])} data-testid="work-to-end">
                To the end
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="ghost" className="h-7" disabled={past}>
                    Finish now <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {p.check && <DropdownMenuItem onSelect={() => void finishProject(p.id, null)}>By the check ({p.check.success ? 'success' : 'failure'})</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => void finishProject(p.id, true)}>
                    <CheckCircle2 /> Success
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void finishProject(p.id, false)}>
                    <XCircle /> Failure
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button size="sm" variant="ghost" className="h-7" disabled={past} onClick={() => void undoProject(p.id)} aria-label={`Cancel ${p.name}`}>
                <Ban /> Cancel
              </Button>
            </div>
          </div>
        )
      })}
      {active.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-sm">
          <span className="text-muted-foreground">Work on all of them for</span>
          <Input type="number" min={0.25} step={0.25} value={hours} onChange={(e) => setHours(Math.max(0.25, Number(e.target.value) || 1))} aria-label="Hours of work" className="h-7 w-20" />
          <span className="text-muted-foreground">h ({allBlocks} block{allBlocks === 1 ? '' : 's'})</span>
          <Button size="sm" variant="secondary" disabled={past} onClick={() => work(active.map((p) => ({ p, blocks: allBlocks })))}>
            Work
          </Button>
        </div>
      )}
    </Panel>
  )
}

function FinishedPanel() {
  const projects = useCrafting((s) => s.items)
  const party = useParty((s) => s.items)
  const campaign = useActiveCampaign()
  const past = usePastLock((s) => s.view !== null)
  const cal = useMemo(() => normalizeCalendar(campaign?.calendar ?? harptos()), [campaign?.calendar])
  const done = projects.filter((p) => p.status !== 'active')
  const [all, setAll] = useState(false)
  const shown = all ? done : done.slice(0, 12)
  const when = (m: number) => {
    const d = minutesToDate(cal, m)
    return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
  }
  return (
    <Panel icon={<History />} title="Finished" testId="crafting-finished" aside={<span className="text-xs text-muted-foreground">{done.length}</span>}>
      {done.length === 0 && <p className="text-sm text-muted-foreground">Nothing finished yet in this campaign.</p>}
      <div className="flex flex-col divide-y divide-border">
        {shown.map((p) => (
          <div key={p.id} className="flex items-center gap-2 py-1.5 text-sm" data-testid="finished-row">
            {p.kind === 'salvage' ? <Recycle className="size-4 text-muted-foreground" /> : p.status === 'success' ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-amber-300" />}
            <div className="min-w-0 flex-1">
              <div>
                <span className="font-medium">{p.kind === 'salvage' ? `Took apart ${p.name}` : p.name}</span>{' '}
                <span className="text-muted-foreground">· {holderName(party, p.characterId) === 'stash' ? 'the party' : holderName(party, p.characterId)}</span>
              </div>
              <div className="truncate text-[11px] text-muted-foreground">
                {when(p.finishedAt ?? p.startedAt)} · {p.outputs.length ? p.outputs.map((o) => `${o.qty} ${o.name}`).join(', ') : p.check?.ruined ? 'materials ruined' : 'nothing back'}
                {p.gains.length > 0 && ` · +${p.gains.reduce((s, g) => s + g.xp, 0)} XP`}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void undoProject(p.id)} disabled={past} aria-label={`Undo ${p.name}`}>
              <Undo2 /> Undo
            </Button>
          </div>
        ))}
      </div>
      {done.length > 12 && (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${done.length}`}
        </Button>
      )}
    </Panel>
  )
}

/* --------------------------------- salvage -------------------------------- */

/** The recipe that makes an item of this name: by its result, title or the items it covers. */
function recipeFor(recipes: Recipe[], item: LootItemRecord | null): Recipe | null {
  if (!item) return null
  let best: { r: Recipe; s: number } | null = null
  for (const r of recipes) {
    const s = Math.max(materialScore(r.result.name || r.name, item.name), materialScore(r.name, item.name), ...r.makes.map((m) => materialScore(m, item.name)))
    if (s >= 2 && (!best || s > best.s)) best = { r, s }
  }
  return best?.r ?? null
}

function SalvagePanel({ craft }: CraftProps) {
  const wiki = useWiki((s) => s.items)
  const party = useParty((s) => s.items)
  const loot = useLoot((s) => s.items)
  const past = usePastLock((s) => s.view !== null)
  const recipes = useMemo(() => wiki.filter((w) => w.type === 'recipe').map((w) => recipeFromPage(w, craft)), [wiki, craft])
  const items = loot.filter((l) => l.qty > 0)
  const [lootId, setLootId] = useState('')
  const item = items.find((l) => l.id === lootId) ?? null
  const auto = recipeFor(recipes, item)
  const [recipeId, setRecipeId] = useState<string | null>(null)
  const recipe = recipeId === null ? auto : (recipes.find((r) => r.pageId === recipeId) ?? null)
  const [typed, setTyped] = useState('')
  const needs = recipe ? recipe.materials : parseMaterials(typed)
  const [magic, setMagic] = useState<boolean | null>(null)
  const isMagic = magic ?? (!!item && (item.requiresAttunement || !!item.wikiId))
  const range = isMagic ? craft.salvage.magic : craft.salvage.mundane
  const [pct, setPct] = useState<number | null>(null)
  const share = pct ?? (range[0] === range[1] ? range[0] : null)
  const back = share === null ? [] : salvageReturn(needs, share)
  const [who, setWho] = useState('')
  const [carry, setCarry] = useState(true)
  const minutes = craft.salvage.blocks * craft.blockMinutes
  const xp = craftXp(craft, craft.salvage.blocks, false)

  useEffect(() => {
    setRecipeId(null)
    setMagic(null)
    setPct(null)
  }, [lootId])

  const go = async () => {
    if (!item || share === null) return
    const salvager = party.find((p) => p.id === who) ?? null
    const ok = await salvageItem(
      {
        lootId: item.id,
        recipeId: recipe?.pageId ?? null,
        profession: recipe?.profession ?? '',
        characterId: salvager?.id ?? item.ownerId ?? null,
        pct: share,
        returns: back,
        blocks: craft.salvage.blocks,
        xp: recipe?.profession ? xp : 0,
        carry,
        note: ''
      },
      minutes
    )
    if (ok) {
      setLootId('')
      setPct(null)
    }
  }

  return (
    <Panel icon={<PackageOpen />} title="Salvage" testId="crafting-salvage">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Item to take apart" className="col-span-2">
          <NativeSelect value={lootId} onChange={(e) => setLootId(e.target.value)} aria-label="Item to salvage" className="h-8 text-sm">
            <option value="">Pick an item…</option>
            {items.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} × {l.qty} ({holderName(party, l.ownerId)})
              </option>
            ))}
          </NativeSelect>
        </Field>
        {item && (
          <>
            <Field label="Its recipe" className="col-span-2">
              <NativeSelect value={recipe?.pageId ?? ''} onChange={(e) => setRecipeId(e.target.value)} aria-label="Salvage recipe" className="h-8 text-sm">
                <option value="">No recipe: type the materials</option>
                {recipes.map((r) => (
                  <option key={r.pageId!} value={r.pageId!}>
                    {r.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {!recipe && (
              <Field label="Materials in it" className="col-span-2">
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="2 Iron ingot + 1 Leather strip" aria-label="Salvage materials" className="h-8" />
              </Field>
            )}
            <Field label="Who">
              <NativeSelect value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who salvages" className="h-8 text-sm">
                <option value="">{item.ownerId ? `${holderName(party, item.ownerId)} (carries it)` : 'The party'}</option>
                {party.map((pc) => (
                  <option key={pc.id} value={pc.id}>
                    {pc.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <label className="flex items-end gap-2 pb-1.5 text-sm">
              <Switch checked={isMagic} onCheckedChange={(v) => setMagic(v)} aria-label="Magic item" />
              Magic item
            </label>
          </>
        )}
      </div>
      {item && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              Keeps {range[0] === range[1] ? `${range[0]} %` : `${range[0]}–${range[1]} %`} of the materials:
            </span>
            <Input type="number" min={0} max={100} value={share ?? ''} placeholder="%" onChange={(e) => setPct(e.target.value === '' ? null : Math.max(0, Math.min(100, Math.round(Number(e.target.value)))))} aria-label="Share kept" className="h-7 w-16" />
            {range[0] !== range[1] && (
              <Button size="sm" variant="secondary" className="h-7" onClick={() => setPct(rollSalvagePct(range))}>
                <Dices /> Roll
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground" data-testid="salvage-back">
            {share === null ? 'Roll or type the share.' : back.length ? `Back: ${back.map((b) => `${b.qty} ${b.name}`).join(', ')}` : 'Nothing usable comes back.'} · {durationText(minutes)}
          </p>
          <div className="flex items-center gap-3 border-t border-border pt-3">
            <label className="flex flex-1 items-center gap-2 text-sm">
              <Switch checked={carry} onCheckedChange={setCarry} aria-label="The salvager keeps the materials" />
              {carry ? 'Into the salvager’s pack' : 'Into the party stash'}
            </label>
            <Button onClick={() => void go()} disabled={past || share === null} data-testid="salvage-item">
              <Recycle /> Take apart
            </Button>
          </div>
        </>
      )}
    </Panel>
  )
}
