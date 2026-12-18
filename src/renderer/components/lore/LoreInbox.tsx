import { Check, CheckCheck, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { formatDate, formatTime, minutesToDate } from '@shared/calendar'
import type { LoreAlertRecord, LoreReactionRecord } from '@shared/domain'
import { ATTITUDE_LABELS, CONTEXT_LABELS, describeReaction } from '../../lib/lore'
import { cn } from '../../lib/utils'
import { useParty, useReactions } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'
import { useGameClock } from '../../stores/gameClock'
import { useLore } from '../../stores/loreStore'
import { useUi } from '../../stores/uiStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'
import { Button } from '../ui/button'
import { ATTITUDE_COLORS, useSourceName } from './ReactionsPanel'

/** One alert: who reacts, how, to whom, and the check. */
function AlertBody({ alert, reaction }: { alert: LoreAlertRecord; reaction: LoreReactionRecord | undefined }) {
  const source = useSourceName(reaction ?? { sourceKind: 'wiki', sourceId: '' })
  const pc = useParty((s) => (reaction?.trigger === 'character' ? s.items.find((c) => c.id === reaction.targetRef)?.name : undefined))
  if (!reaction) return <p className="text-sm text-muted-foreground">{alert.detail} (the reaction was deleted)</p>
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex flex-wrap items-baseline gap-x-1.5">
        <button className="cursor-pointer truncate text-left font-medium text-foreground hover:underline" onClick={() => openEntity({ kind: reaction.sourceKind, id: reaction.sourceId })}>
          {source}
        </button>
        <span className={cn('text-xs', ATTITUDE_COLORS[reaction.attitude])}>{ATTITUDE_LABELS[reaction.attitude]}</span>
      </div>
      <span className="text-xs text-muted-foreground">
        {describeReaction(reaction, pc)} · {alert.detail}
      </span>
      {reaction.reaction && <p className="text-sm">{reaction.reaction}</p>}
      {reaction.check && <p className="text-xs text-primary">{reaction.check}</p>}
    </div>
  )
}

/** The character an alert is about, as a link to their card. */
function CharacterLink({ id }: { id: string | null }) {
  const name = useParty((s) => (id ? s.items.find((c) => c.id === id)?.name : undefined))
  if (!id || !name) return null
  return (
    <>
      {' · '}
      <button className="cursor-pointer text-primary hover:underline" onClick={() => openEntity({ kind: 'character', id })}>
        {name}
      </button>
    </>
  )
}

/** The Lore inbox drawer: every reaction that came up in this campaign. */
export function LoreInboxDrawer() {
  const alerts = useLore((s) => s.alerts)
  const reactions = useReactions((s) => s.items)
  const clock = useGameClock()
  const [showDismissed, setShowDismissed] = useState(false)
  const byId = new Map(reactions.map((r) => [r.id, r]))
  const open = alerts.filter((a) => !a.dismissed)
  const shown = showDismissed ? alerts : open
  const when = (a: LoreAlertRecord) => {
    if (!clock || a.gameTime === null) return ''
    const d = minutesToDate(clock.calendar, a.gameTime)
    return `${formatDate(clock.calendar, d)} · ${formatTime(d.minuteOfDay)}`
  }
  return (
    <SlideOverDrawer
      title="Lore inbox"
      icon={<Sparkles className="size-4 text-fuchsia-300" />}
      onClose={() => useUi.getState().closeDrawer()}
      footer={
        <div className="flex items-center gap-2">
          <label className="flex flex-1 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={showDismissed} onChange={(e) => setShowDismissed(e.target.checked)} className="accent-[var(--color-primary)]" />
            Show dismissed
          </label>
          <Button size="sm" variant="outline" disabled={!open.length} onClick={() => void useLore.getState().dismiss(null)}>
            <CheckCheck /> Dismiss all
          </Button>
        </div>
      }
    >
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing new. When the party meets an NPC, place or quest with a lore reaction to them, their items, class, species, traits or the magic they cast, it shows up here.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Lore alerts">
          {shown.map((a) => (
            <li key={a.id} className={cn('flex gap-2 rounded-md border border-border bg-background/40 p-2', a.dismissed && 'opacity-60')} data-testid="lore-alert">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <AlertBody alert={a} reaction={byId.get(a.reactionId)} />
                <span className="text-[11px] text-muted-foreground">
                  {CONTEXT_LABELS[a.context]}
                  {when(a) ? ` · ${when(a)}` : ''}
                  <CharacterLink id={a.characterId} />
                </span>
              </div>
              {!a.dismissed && (
                <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={() => void useLore.getState().dismiss([a.id])}>
                  <Check />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </SlideOverDrawer>
  )
}

/** Pop-up card for reactions that just came up (bottom right, until dismissed or closed). */
export function LoreAlertCard() {
  const recent = useLore((s) => s.recent)
  const alerts = useLore((s) => s.alerts)
  const reactions = useReactions((s) => s.items)
  const drawer = useUi((s) => s.drawer)
  const list = recent.map((id) => alerts.find((a) => a.id === id)).filter((a): a is LoreAlertRecord => !!a && !a.dismissed)
  // The inbox shows the same alerts; next to any other drawer, the card steps aside (drawers are 380 px).
  if (!list.length || drawer?.kind === 'lore') return null
  const byId = new Map(reactions.map((r) => [r.id, r]))
  return (
    <div
      style={{ right: drawer ? 396 : 16 }}
      className="fixed bottom-4 z-[65] flex w-[360px] max-w-[90vw] animate-fade-in flex-col gap-2 rounded-lg border border-fuchsia-300/40 bg-elevated p-3 shadow-2xl shadow-black/60"
      role="alert"
      aria-label="Lore reaction"
      data-testid="lore-card"
    >
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-fuchsia-300" />
        <span className="flex-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Lore reaction{list.length > 1 ? `s · ${list.length}` : ''}
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => useLore.getState().closeRecent()}>
          <X />
        </Button>
      </div>
      <ul className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
        {list.slice(0, 3).map((a) => (
          <li key={a.id} className="flex gap-2 border-t border-border pt-2 first:border-t-0 first:pt-0">
            <div className="min-w-0 flex-1">
              <AlertBody alert={a} reaction={byId.get(a.reactionId)} />
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="Got it" onClick={() => void useLore.getState().dismiss([a.id])}>
              <Check />
            </Button>
          </li>
        ))}
      </ul>
      {list.length > 3 && (
        <button className="cursor-pointer self-start text-xs text-primary hover:underline" onClick={() => useUi.getState().openDrawer({ kind: 'lore' })}>
          {list.length - 3} more in the Lore inbox
        </button>
      )}
    </div>
  )
}
