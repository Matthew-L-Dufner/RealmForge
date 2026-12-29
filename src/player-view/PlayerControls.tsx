import { Dices, Film, Hand, Image as ImageIcon, Map as MapIcon, Minus, Plus, Share2, Sparkles, Store, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { coinsToCp, formatCp } from '@shared/economy'
import {
  BUY_QTY_MAX,
  HP_ACTION_MAX,
  ROLL_EXPR_MAX,
  ROLL_LABEL_MAX,
  type ActStatus,
  type ActionKind,
  type ActionRule,
  type PlayerAction,
  type PlayerControlsView,
  type PlayerSheet,
  type RollModeName,
  type SharedView
} from '@shared/gameProtocol'
import type { PlayerRoll } from '@shared/playerView'
import { useAssetUrl } from '../renderer/components/assetUrl'
import { PLAYER_CONDITIONS } from '../renderer/lib/playerActions'
import { cn } from '../renderer/lib/utils'

/* ------------------------------ Sending actions ------------------------------ */

interface ActToast {
  id: string
  label: string
  status: ActStatus | 'sent'
  text: string
  at: number
}

const TOAST_MS = 6000

/**
 * The player's actions on their own character (Phase 22b): each goes to the DM's app, which checks
 * and applies it (or asks the DM) and answers. The answers show as short notes.
 */
export function useActions(): { act(action: PlayerAction, label: string): void; toasts: ActToast[]; dismiss(id: string): void } {
  const [toasts, setToasts] = useState<ActToast[]>([])
  const labels = useRef(new Map<string, string>())
  useEffect(
    () =>
      window.api.join.onAck(({ id, status, text }) => {
        const label = labels.current.get(id) ?? ''
        if (status !== 'asked') labels.current.delete(id)
        setToasts((list) => [{ id, label, status, text, at: Date.now() }, ...list.filter((t) => t.id !== id)].slice(0, 5))
      }),
    []
  )
  useEffect(() => {
    if (toasts.length === 0) return
    const t = setInterval(() => setToasts((list) => list.filter((x) => x.status === 'asked' || Date.now() - x.at < TOAST_MS)), 1000)
    return () => clearInterval(t)
  }, [toasts.length])
  const act = (action: PlayerAction, label: string) => {
    void window.api.join.act(action).then((id) => {
      if (!id) {
        setToasts((list) => [{ id: `local-${Date.now()}`, label, status: 'refused' as const, text: 'Not connected to the DM.', at: Date.now() }, ...list].slice(0, 5))
        return
      }
      labels.current.set(id, label)
      setToasts((list) => [{ id, label, status: 'sent' as const, text: 'Sent to the DM…', at: Date.now() }, ...list].slice(0, 5))
    })
  }
  return { act, toasts, dismiss: (id) => setToasts((list) => list.filter((t) => t.id !== id)) }
}

const TOAST_STYLE: Record<ActToast['status'], string> = {
  sent: 'border-white/15 text-white/80',
  asked: 'border-amber-400/50 text-amber-100',
  done: 'border-emerald-400/50 text-emerald-100',
  refused: 'border-red-400/50 text-red-100'
}

export function ActToasts({ toasts, dismiss }: { toasts: ActToast[]; dismiss(id: string): void }) {
  if (toasts.length === 0) return null
  return (
    <div className="pointer-events-none absolute bottom-3 right-3 z-30 flex w-80 flex-col gap-1.5" data-testid="act-toasts">
      {toasts.map((t) => (
        <div key={t.id} className={cn('pointer-events-auto flex items-start gap-2 rounded-lg border bg-black/90 px-3 py-2 text-sm shadow-xl', TOAST_STYLE[t.status])} data-testid="act-toast" data-status={t.status}>
          <p className="min-w-0 flex-1">
            {t.label && <span className="font-medium text-white">{t.label}: </span>}
            {t.status === 'asked' ? 'Waiting for the DM.' : t.text}
          </p>
          <button className="cursor-pointer text-white/50 hover:text-white" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}

/** Whether a kind of action shows, and whether it asks the DM first. */
export function ruleOf(controls: PlayerControlsView | null, kind: ActionKind): ActionRule {
  if (!controls || controls.takenOver) return 'off'
  return controls.rules[kind]
}

function AskHint({ rule }: { rule: ActionRule }) {
  return rule === 'ask' ? <span className="text-[10px] font-normal normal-case tracking-normal text-amber-200/80"> · asks the DM</span> : null
}

/** Shown in the sheet while the DM handles the character. */
export function TakenOverNote() {
  return (
    <p className="flex items-center gap-2 rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-100" data-testid="taken-over">
      <Hand className="size-3.5 shrink-0" /> The DM is handling your character for now.
    </p>
  )
}

/* ------------------------------ Sheet controls ------------------------------ */

const inputCls = 'h-8 rounded-md border border-white/15 bg-white/5 px-2 text-sm text-white outline-none focus:border-primary'
const btnCls = 'cursor-pointer rounded-md bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/20 disabled:cursor-default disabled:opacity-40'

export function HpControls({ rule, act }: { rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  const [amount, setAmount] = useState('')
  const [crit, setCrit] = useState(false)
  if (rule === 'off') return null
  const n = Math.floor(Number(amount))
  const ok = Number.isFinite(n) && n >= 1 && n <= HP_ACTION_MAX
  const send = (change: 'damage' | 'heal' | 'temp') => {
    if (!ok) return
    act({ kind: 'hp', change, amount: n, crit: change === 'damage' && crit }, change === 'damage' ? `${n} damage` : change === 'heal' ? `Heal ${n}` : `${n} temp HP`)
    setAmount('')
    setCrit(false)
  }
  return (
    <div className="mt-2 flex flex-col gap-1.5" data-testid="hp-controls">
      <div className="flex items-center gap-1.5">
        <input
          className={cn(inputCls, 'w-16 tabular-nums')}
          inputMode="numeric"
          placeholder="HP"
          aria-label="Hit points"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
          onKeyDown={(e) => e.key === 'Enter' && send('damage')}
          data-testid="hp-amount"
        />
        <button className={cn(btnCls, 'bg-red-500/25 hover:bg-red-500/40')} disabled={!ok} onClick={() => send('damage')} data-testid="hp-damage">
          <Minus className="inline size-3" /> Damage
        </button>
        <button className={cn(btnCls, 'bg-emerald-500/25 hover:bg-emerald-500/40')} disabled={!ok} onClick={() => send('heal')} data-testid="hp-heal">
          <Plus className="inline size-3" /> Heal
        </button>
        <button className={cn(btnCls, 'bg-sky-500/25 hover:bg-sky-500/40')} disabled={!ok} onClick={() => send('temp')}>
          Temp
        </button>
      </div>
      <label className="flex items-center gap-1.5 text-[11px] text-white/60">
        <input type="checkbox" checked={crit} onChange={(e) => setCrit(e.target.checked)} /> The damage is from a critical hit
        <AskHint rule={rule} />
      </label>
    </div>
  )
}

export function ConditionControls({ sheet, rule, act }: { sheet: PlayerSheet; rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  if (rule === 'off') return null
  const has = new Set(sheet.conditions.map((c) => c.toLowerCase()))
  const left = PLAYER_CONDITIONS.filter((c) => !has.has(c.toLowerCase()))
  return (
    <div className="flex flex-wrap items-center gap-1" data-testid="condition-controls">
      {sheet.conditions.map((c) => {
        const mine = PLAYER_CONDITIONS.some((p) => p.toLowerCase() === c.toLowerCase())
        return (
          <span key={c} className="flex items-center gap-1 rounded bg-amber-400/15 px-1.5 text-xs text-amber-200">
            {c}
            {mine && (
              <button className="cursor-pointer text-amber-200/70 hover:text-white" aria-label={`End ${c}`} onClick={() => act({ kind: 'condition', name: c, on: false }, `End ${c}`)}>
                <X className="size-3" />
              </button>
            )}
          </span>
        )
      })}
      <select
        className={cn(inputCls, 'h-6 px-1 text-xs')}
        value=""
        aria-label="Add a condition"
        onChange={(e) => e.target.value && act({ kind: 'condition', name: e.target.value, on: true }, e.target.value)}
        data-testid="condition-add"
      >
        <option value="">+ Condition</option>
        {left.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <AskHint rule={rule} />
    </div>
  )
}

/** Slot pips: a lit pip is a slot left (click to spend it), a dark one a spent slot (click to get it back). */
export function SlotPips({ sheet, rule, act }: { sheet: PlayerSheet; rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  const can = rule !== 'off'
  const row = (key: string, label: string, max: number, used: number, level: number, pact: boolean) => (
    <div key={key} className="flex items-center gap-2 text-xs">
      <span className="w-14 text-white/60">{label}</span>
      <span className="flex gap-1">
        {Array.from({ length: max }, (_, i) => {
          const lit = i < max - used
          return (
            <button
              key={i}
              disabled={!can}
              className={cn('size-3 rounded-full border border-white/40', lit && 'border-violet-300 bg-violet-400', can && 'cursor-pointer hover:ring-2 hover:ring-white/30')}
              title={can ? (lit ? 'Spend this slot' : 'Get this slot back') : undefined}
              aria-label={`${label}: ${lit ? 'spend a slot' : 'get a slot back'}`}
              onClick={() => act({ kind: 'slot', level, pact, spend: lit }, lit ? `Spend a ${label.toLowerCase()} slot` : `Get a ${label.toLowerCase()} slot back`)}
              data-testid="slot-pip"
            />
          )
        })}
      </span>
    </div>
  )
  return (
    <>
      {sheet.slots.map((sl) => row(`l${sl.level}`, `Level ${sl.level}`, sl.max, sl.used, sl.level, false))}
      {sheet.pact && row('pact', `Pact (${sheet.pact.level})`, sheet.pact.max, sheet.pact.used, sheet.pact.level, true)}
    </>
  )
}

type SlotChoice = { level: number; pact: boolean } | null

/** The slots a spell of this level can use right now. */
function slotChoices(sheet: PlayerSheet, level: number): { key: string; label: string; slot: SlotChoice }[] {
  const out: { key: string; label: string; slot: SlotChoice }[] = []
  for (const sl of sheet.slots) if (sl.level >= level && sl.max - sl.used > 0) out.push({ key: `l${sl.level}`, label: `Level ${sl.level}`, slot: { level: sl.level, pact: false } })
  if (sheet.pact && sheet.pact.level >= level && sheet.pact.max - sheet.pact.used > 0) out.push({ key: 'pact', label: 'Pact slot', slot: { level: sheet.pact.level, pact: true } })
  return out
}

export function SpellList({ sheet, rule, act }: { sheet: PlayerSheet; rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  const [picking, setPicking] = useState<string | null>(null)
  const levels = [...new Set(sheet.spells.map((x) => x.level))].sort((a, b) => a - b)
  const can = rule !== 'off'
  return (
    <div className="flex flex-col gap-2" data-testid="spell-list">
      {levels.map((l) => (
        <div key={l}>
          <p className="text-[11px] text-white/50">{l === 0 ? 'Cantrips' : `Level ${l}`}</p>
          <ul className="flex flex-col">
            {sheet.spells
              .filter((x) => x.level === l)
              .map((x) => {
                const choices = l > 0 ? slotChoices(sheet, l) : []
                const open = picking === x.name
                return (
                  <li key={x.name} className="text-xs">
                    <div className="flex items-center gap-2 py-0.5">
                      <span className={cn('min-w-0 flex-1 truncate', l > 0 && !x.prepared && 'text-white/45')}>
                        {x.name}
                        {x.concentration && <span className="text-violet-300"> (C)</span>}
                        {l > 0 && !x.prepared && ' (not prepared)'}
                      </span>
                      {can && (
                        <button
                          className={btnCls}
                          onClick={() => (l === 0 ? act({ kind: 'cast', spell: x.name, slot: null }, `Cast ${x.name}`) : setPicking(open ? null : x.name))}
                          data-testid="spell-cast"
                        >
                          Cast
                        </button>
                      )}
                    </div>
                    {open && (
                      <div className="mb-1 flex flex-wrap items-center gap-1 rounded-md bg-white/5 p-1.5">
                        {choices.length === 0 && <span className="text-white/50">No slots left.</span>}
                        {choices.map((c) => (
                          <button
                            key={c.key}
                            className={cn(btnCls, 'bg-violet-500/30 hover:bg-violet-500/50')}
                            onClick={() => {
                              act({ kind: 'cast', spell: x.name, slot: c.slot }, `Cast ${x.name}`)
                              setPicking(null)
                            }}
                            data-testid="spell-slot"
                          >
                            {c.label}
                          </button>
                        ))}
                        <button
                          className={btnCls}
                          title="A ritual, or a spell cast some other way"
                          onClick={() => {
                            act({ kind: 'cast', spell: x.name, slot: null }, `Cast ${x.name}`)
                            setPicking(null)
                          }}
                        >
                          No slot
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
          </ul>
        </div>
      ))}
      {can && sheet.concentration && (
        <button className={cn(btnCls, 'self-start')} onClick={() => act({ kind: 'endConcentration' }, `End ${sheet.concentration}`)} data-testid="end-concentration">
          <Sparkles className="inline size-3" /> Stop concentrating on {sheet.concentration}
        </button>
      )}
      <AskHint rule={rule} />
    </div>
  )
}

export function DeathSaveButton({ sheet, rule, act }: { sheet: PlayerSheet; rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  const ds = sheet.deathSaves
  if (rule === 'off' || !ds || sheet.hp.current > 0 || ds.stable || ds.fail >= 3 || ds.success >= 3) return null
  return (
    <button className={cn(btnCls, 'mt-2 bg-red-500/25 hover:bg-red-500/40')} onClick={() => act({ kind: 'deathSave' }, 'Death save')} data-testid="death-save">
      <Dices className="inline size-3" /> Roll a death save
      <AskHint rule={rule} />
    </button>
  )
}

export function InspirationButton({ sheet, rule, act }: { sheet: PlayerSheet; rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  if (rule === 'off') return null
  return (
    <button
      className={cn(btnCls, sheet.inspiration && 'bg-primary/25 text-primary hover:bg-primary/40')}
      onClick={() => act({ kind: 'inspiration', on: !sheet.inspiration }, sheet.inspiration ? 'Use Heroic Inspiration' : 'Heroic Inspiration')}
      data-testid="inspiration"
    >
      {sheet.inspiration ? 'Use Heroic Inspiration' : 'I have Heroic Inspiration'}
      <AskHint rule={rule} />
    </button>
  )
}

const QUICK_DICE = ['d20', 'd4', 'd6', 'd8', 'd10', 'd12', 'd100']

/** Rolled in the DM's app, shown to the table. */
export function DiceRoller({ rule, act }: { rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  const [expr, setExpr] = useState('1d20')
  const [label, setLabel] = useState('')
  const [mode, setMode] = useState<RollModeName>('normal')
  if (rule === 'off') return null
  const roll = (e: string) => {
    const x = e.trim()
    if (!x) return
    act({ kind: 'roll', expr: x, label: label.trim(), mode }, label.trim() || x)
  }
  return (
    <section className="flex flex-col gap-1.5" data-testid="dice-roller">
      <h4 className="text-xs uppercase tracking-wide text-white/50">
        Roll <AskHint rule={rule} />
      </h4>
      <div className="flex gap-1.5">
        <input className={cn(inputCls, 'w-24')} value={expr} maxLength={ROLL_EXPR_MAX} onChange={(e) => setExpr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && roll(expr)} aria-label="Dice" data-testid="roll-expr" />
        <input className={cn(inputCls, 'min-w-0 flex-1')} value={label} maxLength={ROLL_LABEL_MAX} placeholder="What for (optional)" onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && roll(expr)} aria-label="What for" />
      </div>
      <div className="flex items-center gap-1.5">
        <select className={cn(inputCls, 'h-7 text-xs')} value={mode} onChange={(e) => setMode(e.target.value as RollModeName)} aria-label="Advantage">
          <option value="normal">Normal</option>
          <option value="advantage">Advantage</option>
          <option value="disadvantage">Disadvantage</option>
        </select>
        <button className={cn(btnCls, 'bg-primary/25 hover:bg-primary/40')} onClick={() => roll(expr)} data-testid="roll-send">
          <Dices className="inline size-3" /> Roll
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {QUICK_DICE.map((d) => (
          <button key={d} className={cn(btnCls, 'px-2 py-0.5')} onClick={() => roll(`1${d}`)}>
            {d}
          </button>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------ Rolls on the table ------------------------------ */

const ROLL_SHOWN_MS = 10_000

/** Rolls the frame carries, each shown for a while after this window first sees it (a local timer). */
export function useRecentRolls(rolls: PlayerRoll[] | undefined): PlayerRoll[] {
  const seen = useRef<Map<string, number> | null>(null)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!rolls) return
    if (!seen.current) {
      // Rolls made before this window opened don't pop up.
      seen.current = new Map(rolls.map((r) => [r.id, 0]))
      return
    }
    const now = Date.now()
    for (const r of rolls) if (!seen.current.has(r.id)) seen.current.set(r.id, now)
    tick((n) => n + 1)
  }, [rolls])
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const now = Date.now()
  return (rolls ?? []).filter((r) => now - (seen.current?.get(r.id) ?? 0) < ROLL_SHOWN_MS).slice(0, 4)
}

export function RollFeed({ rolls, className }: { rolls: PlayerRoll[] | undefined; className?: string }) {
  const shown = useRecentRolls(rolls)
  if (shown.length === 0) return null
  return (
    <div className={cn('pointer-events-none absolute right-4 top-14 z-10 flex w-72 flex-col gap-2', className)} data-testid="roll-feed">
      {shown.map((r) => (
        <div
          key={r.id}
          className={cn(
            'animate-fade-in rounded-xl border bg-black/85 px-4 py-2.5 shadow-2xl backdrop-blur',
            r.critical === 'success' ? 'border-primary shadow-[0_0_16px_rgba(245,181,68,0.5)]' : r.critical === 'failure' ? 'border-red-500/60' : 'border-white/15'
          )}
          data-testid="table-roll"
        >
          <div className="flex items-baseline gap-2">
            <p className="min-w-0 flex-1 truncate text-sm text-white/85">
              <span className="font-semibold text-white">{r.who}</span> · {r.label}
            </p>
            <span className={cn('font-display text-3xl font-semibold tabular-nums', r.critical === 'success' ? 'text-primary' : r.critical === 'failure' ? 'text-red-400' : 'text-white')}>{r.total}</span>
          </div>
          <p className="truncate text-xs text-white/50">{r.detail}</p>
        </div>
      ))}
    </div>
  )
}

/* ------------------------------ Shared with players ------------------------------ */

const SHARED_ICON = { shop: Store, handout: ImageIcon, map: MapIcon } as const

/** Tells the player when the DM shares something new (not what was already there when the window opened). */
export function useNewShares(shared: SharedView[] | null, onNew: (v: SharedView) => void): void {
  const known = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!shared) return
    if (!known.current) {
      known.current = new Set(shared.map((s) => s.id))
      return
    }
    for (const s of shared) {
      if (!known.current.has(s.id)) {
        known.current.add(s.id)
        onNew(s)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared])
}

export function SharedButton({ count, fresh, open, onClick }: { count: number; fresh: boolean; open: boolean; onClick(): void }) {
  if (count === 0) return null
  return (
    <button
      onClick={onClick}
      className={cn(
        'relative flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs backdrop-blur',
        open ? 'border-primary/60 bg-primary/20 text-white' : 'border-white/10 bg-black/70 text-white/80 hover:text-white'
      )}
      data-testid="shared-toggle"
      title="What the DM shared with you (S)"
    >
      <Share2 className="size-3.5" /> Shared ({count})
      {fresh && <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-primary" />}
    </button>
  )
}

export function SharedPanel({
  shared,
  sheet,
  controls,
  act,
  openId,
  setOpenId,
  onClose
}: {
  shared: SharedView[]
  sheet: PlayerSheet | null
  controls: PlayerControlsView | null
  act(a: PlayerAction, label: string): void
  openId: string | null
  setOpenId(id: string | null): void
  onClose(): void
}) {
  const open = shared.find((s) => s.id === openId) ?? null
  return (
    <div
      className="absolute bottom-3 right-3 top-14 z-20 flex w-[min(44rem,calc(100%-23rem))] min-w-80 flex-col overflow-hidden rounded-xl border border-white/10 bg-black/90 text-white shadow-2xl backdrop-blur"
      data-testid="shared-panel"
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <header className="flex items-center gap-2 border-b border-white/10 p-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {shared.map((s) => {
            const Icon = s.kind === 'handout' && s.videoPath ? Film : SHARED_ICON[s.kind]
            return (
              <button
                key={s.id}
                onClick={() => setOpenId(s.id)}
                className={cn('flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs', s.id === open?.id ? 'bg-primary/25 text-white' : 'bg-white/5 text-white/75 hover:bg-white/10')}
                data-testid="shared-tab"
              >
                <Icon className="size-3.5" /> <span className="max-w-40 truncate">{s.title}</span>
              </button>
            )
          })}
        </div>
        <button onClick={onClose} className="cursor-pointer rounded p-1 text-white/60 hover:text-white" aria-label="Close">
          <X className="size-4" />
        </button>
      </header>
      <div className="relative min-h-0 flex-1">
        {!open && <p className="grid h-full place-items-center text-sm text-white/50">Pick something above.</p>}
        {open?.kind === 'shop' && <ShopView view={open} sheet={sheet} rule={ruleOf(controls, 'buy')} act={act} />}
        {open?.kind === 'handout' && <HandoutView view={open} />}
        {open?.kind === 'map' && <ImagePanZoom key={open.id} path={open.imagePath} title={open.title} videoPath={open.videoPath} />}
      </div>
    </div>
  )
}

function ShopView({ view, sheet, rule, act }: { view: Extract<SharedView, { kind: 'shop' }>; sheet: PlayerSheet | null; rule: ActionRule; act(a: PlayerAction, label: string): void }) {
  const [qty, setQty] = useState<Record<string, number>>({})
  const [filter, setFilter] = useState('')
  const purse = sheet ? coinsToCp(sheet.coins) : null
  const items = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return q ? view.items.filter((i) => i.name.toLowerCase().includes(q)) : view.items
  }, [view.items, filter])
  return (
    <div className="flex h-full flex-col" data-testid="shared-shop">
      <div className="flex items-center gap-2 border-b border-white/10 p-3">
        <h3 className="min-w-0 flex-1 truncate font-display text-lg">{view.title}</h3>
        {purse !== null && <span className="text-xs text-white/60">You have {formatCp(purse)}</span>}
        <input className={cn(inputCls, 'w-36')} placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search the shop" />
      </div>
      {rule === 'off' && <p className="border-b border-white/10 px-3 py-2 text-xs text-white/60">Tell the DM what you’d like to buy.</p>}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-black/95 text-left text-[11px] uppercase tracking-wide text-white/50">
            <tr>
              <th className="px-3 py-1.5 font-medium">Item</th>
              <th className="px-2 py-1.5 font-medium">Price</th>
              <th className="px-2 py-1.5 font-medium">Left</th>
              {rule !== 'off' && <th className="px-3 py-1.5" />}
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const n = qty[it.id] ?? 1
              const soldOut = it.left === 0
              const short = purse !== null && it.priceCp !== null && it.priceCp * n > purse
              const tooMany = it.left !== null && n > it.left
              return (
                <tr key={it.id} className="border-t border-white/5" data-testid="shop-item">
                  <td className="px-3 py-1.5">{it.name}</td>
                  <td className="px-2 py-1.5 tabular-nums text-white/80">{it.price ?? 'Ask'}</td>
                  <td className="px-2 py-1.5 tabular-nums text-white/60">{it.left === null ? '—' : it.left}</td>
                  {rule !== 'off' && (
                    <td className="px-3 py-1.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <input
                          className={cn(inputCls, 'h-7 w-12 text-center tabular-nums')}
                          inputMode="numeric"
                          value={n}
                          aria-label={`How many ${it.name}`}
                          onChange={(e) => setQty((q) => ({ ...q, [it.id]: Math.max(1, Math.min(BUY_QTY_MAX, Math.floor(Number(e.target.value.replace(/\D/g, '')) || 1))) }))}
                        />
                        <button
                          className={cn(btnCls, 'bg-primary/25 hover:bg-primary/40')}
                          disabled={soldOut || it.priceCp === null || short || tooMany}
                          title={soldOut ? 'Sold out' : it.priceCp === null ? 'Ask the DM about the price' : short ? 'Not enough coin' : tooMany ? `Only ${it.left} left` : undefined}
                          onClick={() => act({ kind: 'buy', share: view.id, itemId: it.id, qty: n }, `Buy ${n > 1 ? `${n} × ` : ''}${it.name}`)}
                          data-testid="shop-buy"
                        >
                          {soldOut ? 'Sold out' : rule === 'ask' ? 'Ask to buy' : 'Buy'}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
        {items.length === 0 && <p className="p-4 text-center text-sm text-white/50">Nothing here.</p>}
      </div>
    </div>
  )
}

function HandoutView({ view }: { view: Extract<SharedView, { kind: 'handout' }> }) {
  const assetUrl = useAssetUrl()
  if (view.imagePath) return <ImagePanZoom key={view.id} path={view.imagePath} title={view.title} caption={view.text} />
  if (view.videoPath)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-4" data-testid="shared-video">
        <video src={assetUrl(view.videoPath)} controls autoPlay playsInline className="min-h-0 max-w-full flex-1 rounded-md bg-black" aria-label={view.title} />
        {view.text && <p className="max-w-xl text-center font-serif text-base whitespace-pre-wrap text-white/85">{view.text}</p>}
      </div>
    )
  return (
    <div className="h-full overflow-y-auto p-6" data-testid="shared-text">
      <article className="mx-auto max-w-2xl rounded-md bg-[#efe3c2] px-10 py-8 font-serif text-lg leading-relaxed whitespace-pre-wrap text-[#2b2116] shadow-2xl">
        <h3 className="mb-3 font-display text-2xl">{view.title}</h3>
        {view.text || ' '}
      </article>
    </div>
  )
}

/** An image the player can zoom (wheel) and pan (drag); double-click fits it again. */
function ImagePanZoom({ path, title, caption, videoPath }: { path: string; title: string; caption?: string; videoPath?: string | null }) {
  const assetUrl = useAssetUrl()
  const [v, setV] = useState({ scale: 1, x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)
  return (
    <div className="flex h-full flex-col" data-testid="shared-image">
      <div
        className="relative min-h-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
        onWheel={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const px = e.clientX - box.left - box.width / 2
          const py = e.clientY - box.top - box.height / 2
          setV((o) => {
            const scale = Math.max(0.5, Math.min(10, o.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
            const k = scale / o.scale
            return { scale, x: px - (px - o.x) * k, y: py - (py - o.y) * k }
          })
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (d) setV((o) => ({ ...o, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }))
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={() => setV({ scale: 1, x: 0, y: 0 })}
      >
        {videoPath ? (
          // Phase 25: a video map plays muted on a loop, its still frame showing until it starts.
          <video
            src={assetUrl(videoPath)}
            poster={assetUrl(path)}
            aria-label={title}
            muted
            loop
            autoPlay
            playsInline
            className="absolute inset-0 size-full object-contain"
            style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.scale})` }}
            data-testid="shared-map-video"
          />
        ) : (
          <img
            src={assetUrl(path)}
            alt={title}
            draggable={false}
            className="absolute inset-0 size-full object-contain"
            style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.scale})` }}
          />
        )}
      </div>
      {caption && <p className="border-t border-white/10 px-4 py-2 text-center font-serif text-sm whitespace-pre-wrap text-white/80">{caption}</p>}
    </div>
  )
}
