import { Award, ChevronLeft, ChevronRight, Dices, Flag, Play, RotateCcw, Square, UserPlus, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Combatant, EncounterPatch, EncounterRecord } from '@shared/domain'
import {
  blankCombatant,
  combatDifficulty,
  copyNames,
  encounterEnemies,
  encounterXp,
  newId,
  nextTurn,
  previousTurn,
  rollInitiative,
  sortByInitiative,
  startCombat
} from '../../lib/encounter'
import { formatEl } from '../../lib/rules35'
import { cn } from '../../lib/utils'
import { useEncounters, useParty } from '../../stores/codexStores'
import { logToLiveSession } from '../../stores/sessionLogStore'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Backlinks } from '../codex/Backlinks'
import { DeleteButton, TitleInput } from '../codex/common'
import { RichEditor } from '../editor/RichEditor'
import { Button } from '../ui/button'
import { NativeSelect } from '../ui/input'
import { AddCreatures } from './AddCreatures'
import { AwardXpDialog } from './AwardXpDialog'
import { CombatantRow } from './CombatantRow'
import { DifficultyMeter } from './DifficultyMeter'

const STATUS_LABEL = { planned: 'Planned', running: 'In progress', finished: 'Finished' } as const

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

/** Encounter builder + initiative tracker. */
export function EncounterView({ encounter: e, compact = false }: { encounter: EncounterRecord; compact?: boolean }) {
  const update = useEncounters((s) => s.update)
  const remove = useEncounters((s) => s.remove)
  const party = useParty((s) => s.items)
  const campaign = useActiveCampaign()
  const [awardOpen, setAwardOpen] = useState(false)
  const set = (patch: EncounterPatch, immediate = false) => update(e.id, patch, immediate)
  const running = e.status === 'running'

  const order = useMemo(() => (running ? sortByInitiative(e.combatants) : e.combatants), [e.combatants, running])
  const pcsHere = e.combatants.filter((c) => c.kind === 'pc')
  const levelOf = (id: string | null) => party.find((p) => p.id === id)?.level
  const levels = pcsHere.length ? pcsHere.map((c) => levelOf(c.refId)).filter((l): l is number => !!l) : party.map((p) => p.level)
  const enemies = encounterEnemies(e.combatants)
  const difficulty = combatDifficulty(e.rules, levels, enemies)
  const is35 = e.rules === '3.5e'
  const defeated = encounterEnemies(e.combatants, true)
  /** 3.5e awards depend on each character's level: the dialog works them out from these CRs. */
  const awardCrs = is35 ? (defeated.length ? defeated : enemies).map((c) => c.cr) : undefined
  const partyNote = pcsHere.length ? `${levels.length} PC${levels.length === 1 ? '' : 's'} in this fight` : party.length ? `whole party (${party.length})` : undefined
  const totalXp = encounterXp(e.combatants)
  const defeatedXp = encounterXp(e.combatants, true)
  const milestone = campaign?.xpMode === 'milestone'
  const hasXp = is35 ? difficulty.baseXp > 0 : totalXp > 0

  const setCombatants = (combatants: Combatant[], extra: EncounterPatch = {}) => set({ combatants, ...extra })
  const patchCombatant = (id: string, patch: Partial<Combatant>) => setCombatants(e.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)))

  const addParty = () => {
    const have = new Set(pcsHere.map((c) => c.refId))
    const added = party
      .filter((p) => !have.has(p.id))
      .map((p) => blankCombatant({ name: p.name, kind: 'pc', refId: p.id, initiativeBonus: p.initiativeBonus, ac: p.ac, hpMax: p.hpMax, hpCurrent: p.hpCurrent }))
    if (added.length === 0) {
      useUi.getState().toast(party.length ? 'The whole party is already here' : 'Add characters on the Party page first', 'info')
      return
    }
    setCombatants([...e.combatants, ...added])
  }

  const addCustom = () => {
    const [name] = copyNames('Combatant', 1, e.combatants.map((c) => c.name))
    setCombatants([...e.combatants, blankCombatant({ name: name!, kind: 'custom' })])
  }

  /** Rolls initiative for creatures (PCs enter what their players rolled). `all` rerolls everyone. */
  const rollMissing = (all = false) => {
    let n = 0
    const combatants = e.combatants.map((c) => {
      if (c.kind === 'pc' || (!all && c.initiative !== null)) return c
      n++
      return { ...c, initiative: rollInitiative(c.initiativeBonus) }
    })
    setCombatants(combatants)
    useUi.getState().toast(n ? `Rolled initiative for ${n} creature${n === 1 ? '' : 's'}` : 'Every creature already has initiative', 'info')
  }

  const start = () => {
    // Creatures without initiative roll automatically; PCs keep theirs (enter what the players rolled).
    const withInit = e.combatants.map((c) => (c.initiative === null && c.kind !== 'pc' ? { ...c, initiative: rollInitiative(c.initiativeBonus) } : c))
    const s = startCombat(withInit)
    set({ ...s, status: 'running' }, true)
    logToLiveSession('combat', `Combat started: ${e.name}`)
  }

  const advance = () => {
    const s = nextTurn(e)
    for (const x of s.expired) useUi.getState().toast(`${x.combatant}: ${x.condition} ended`, 'info')
    // Mirror expired conditions onto PCs' party cards.
    for (const x of s.expired) {
      const c = e.combatants.find((cc) => cc.name === x.combatant && cc.kind === 'pc')
      const pc = c && party.find((p) => p.id === c.refId)
      if (pc) useParty.getState().update(pc.id, { conditions: pc.conditions.filter((n) => n !== x.condition) })
    }
    set({ round: s.round, turnId: s.turnId, combatants: s.combatants }, true)
  }

  const back = () => {
    const s = previousTurn(e)
    set({ round: s.round, turnId: s.turnId, combatants: s.combatants }, true)
  }

  const end = () => {
    set({ status: 'finished', turnId: null }, true)
    const fallen = e.combatants.filter((c) => c.defeated && c.kind !== 'pc').map((c) => c.name)
    logToLiveSession(
      'combat',
      `Combat ended: ${e.name} after ${e.round} round${e.round === 1 ? '' : 's'}${fallen.length ? ` · defeated ${fallen.join(', ')}` : ''}`
    )
    if (!milestone && !e.xpAwarded && hasXp && party.length > 0) setAwardOpen(true)
  }

  const reset = () =>
    set(
      {
        status: 'planned',
        round: 0,
        turnId: null,
        combatants: e.combatants.map((c) => ({ ...c, initiative: c.kind === 'pc' ? null : c.initiative, defeated: false, legendaryUsed: 0, conditions: [], concentration: null, hpCurrent: c.hpMax, hpTemp: 0 }))
      },
      true
    )

  // N = next turn, B = back a turn while the tracker is on screen.
  useEffect(() => {
    if (!running || compact) return
    const onKey = (ev: KeyboardEvent) => {
      if (isTypingTarget(ev.target) || ev.ctrlKey || ev.metaKey || ev.altKey || document.querySelector('[role="dialog"]')) return
      if (useUi.getState().page !== 'combat') return
      const k = ev.key.toLowerCase()
      if (k === 'n') {
        ev.preventDefault()
        advance()
      } else if (k === 'b') {
        ev.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const current = e.combatants.find((c) => c.id === e.turnId)

  return (
    <div className={cn('mx-auto flex w-full flex-col gap-4', compact ? '' : 'max-w-5xl p-6')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <TitleInput value={e.name} onChange={(name) => set({ name })} placeholder="Encounter name" ariaLabel="Encounter name" />
        </div>
        <span
          className={cn(
            'rounded-full px-2.5 py-0.5 text-xs',
            running ? 'bg-destructive/20 text-destructive' : e.status === 'finished' ? 'bg-success/15 text-success' : 'bg-secondary text-muted-foreground'
          )}
        >
          {STATUS_LABEL[e.status]}
        </span>
        <NativeSelect value={e.rules} onChange={(ev) => set({ rules: ev.target.value as EncounterRecord['rules'] })} aria-label="Difficulty rules" className="h-8 w-auto text-xs">
          <option value="2024">2024 rules</option>
          <option value="2014">2014 rules</option>
          <option value="3.5e">3.5e rules</option>
        </NativeSelect>
      </div>

      <div className="rounded-xl border border-border bg-card/60 p-4">
        <DifficultyMeter difficulty={difficulty} partyNote={partyNote} />
      </div>

      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-2 rounded-lg bg-background/90 px-1 py-1 backdrop-blur">
        {running ? (
          <>
            <div className="mr-2 flex items-baseline gap-2">
              <span className="font-display text-lg font-semibold">Round {e.round}</span>
              {current && <span className="text-sm text-muted-foreground">· {current.name}’s turn</span>}
            </div>
            <Button size="sm" variant="outline" onClick={back} title="Previous turn (B)">
              <ChevronLeft /> Back
            </Button>
            <Button size="sm" onClick={advance} title="Next turn (N)">
              Next turn <ChevronRight />
            </Button>
            <Button size="sm" variant="outline" onClick={() => rollMissing()} title="Roll for creatures without initiative">
              <Dices /> Roll missing
            </Button>
            <span className="flex-1" />
            <Button size="sm" variant="destructive" onClick={end}>
              <Square /> End combat
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" onClick={addParty}>
              <Users /> Add party
            </Button>
            <AddCreatures existingNames={e.combatants.map((c) => c.name)} onAdd={(list) => setCombatants([...e.combatants, ...list])} />
            <Button size="sm" variant="ghost" onClick={addCustom}>
              <UserPlus /> Custom
            </Button>
            <Button size="sm" variant="ghost" onClick={() => rollMissing(true)} disabled={!e.combatants.some((c) => c.kind !== 'pc')}>
              <Dices /> Roll initiative
            </Button>
            <span className="flex-1" />
            {e.status === 'finished' && (
              <>
                {!milestone && (
                  <Button size="sm" variant="outline" onClick={() => setAwardOpen(true)} disabled={party.length === 0}>
                    <Award /> {e.xpAwarded ? 'Award more XP' : 'Award XP'}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={reset} title="Reset HP, conditions and initiative to run it again">
                  <RotateCcw /> Reset
                </Button>
              </>
            )}
            <Button size="sm" onClick={start} disabled={e.combatants.length === 0}>
              <Play /> {e.status === 'finished' ? 'Restart combat' : 'Start combat'}
            </Button>
          </>
        )}
      </div>

      {e.combatants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Add the party and some creatures to see how tough the fight is, then start combat to run initiative.
        </div>
      ) : (
        <div className="flex flex-col gap-2" aria-label="Initiative order">
          {order.map((c) => (
            <CombatantRow
              key={c.id}
              combatant={c}
              isTurn={running && c.id === e.turnId}
              onChange={(patch) => patchCombatant(c.id, patch)}
              onRemove={() => setCombatants(e.combatants.filter((x) => x.id !== c.id), e.turnId === c.id ? { turnId: null } : {})}
              onDuplicate={() => {
                const [name] = copyNames(c.name.replace(/ \d+$/, ''), 1, e.combatants.map((x) => x.name))
                setCombatants([...e.combatants, { ...structuredClone(c), id: newId(), name: name!, initiative: null, hpCurrent: c.hpMax, hpTemp: 0, conditions: [], defeated: false }])
              }}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <Flag className="mr-1 inline size-3.5" />
          {enemies.length} enem{enemies.length === 1 ? 'y' : 'ies'}
          {is35
            ? ` · EL ${formatEl(difficulty.d35?.el ?? null)} · ${difficulty.baseXp.toLocaleString()} XP for the party`
            : ` · ${totalXp.toLocaleString()} XP total`}
          {(running || e.status === 'finished') && (is35 ? ` · ${defeated.length} defeated` : ` · ${defeatedXp.toLocaleString()} XP defeated`)}
        </span>
        {milestone && <span>Milestone campaign: no XP is awarded</span>}
        {e.xpAwarded && <span className="text-success">XP awarded</span>}
        {running && <span className="ml-auto">N next turn · B back</span>}
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Notes</h3>
        <RichEditor key={e.id} value={e.notes} onChange={(notes) => set({ notes })} minHeight={compact ? 100 : 140} placeholder="Terrain, tactics, treasure… type [[ to link" />
      </section>

      <Backlinks entity={{ kind: 'encounter', id: e.id }} />

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="flex-1 text-[11px] text-muted-foreground">Only in this campaign · saves automatically</span>
        <DeleteButton onConfirm={() => void remove(e.id)} confirmLabel="Delete encounter" />
      </div>

      <AwardXpDialog
        open={awardOpen}
        onOpenChange={setAwardOpen}
        amount={defeatedXp || totalXp}
        crs={awardCrs}
        reason={e.name}
        recipientIds={pcsHere.map((c) => c.refId!).filter(Boolean)}
        encounterId={e.id}
      />
    </div>
  )
}
