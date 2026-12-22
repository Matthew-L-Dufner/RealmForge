import { Check, Film, Hand, Image, Map as MapIcon, RotateCcw, Store, Trash2, X } from 'lucide-react'
import { ACTION_KINDS, ACTION_KIND_LABEL, type ActionRule, type PlayerControls, type SharedKind, type SharedRef } from '@shared/gameProtocol'
import { shareTarget } from '../../lib/sharedViews'
import { cn, errorMessage } from '../../lib/utils'
import { useHandouts, useParty, useWiki } from '../../stores/codexStores'
import { useHosting } from '../../stores/gameStore'
import { useMaps } from '../../stores/mapStore'
import { askText, usePlayerActions, type ActivityEntry } from '../../stores/playerActionsStore'
import { stopSharing } from '../../stores/sharingStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Label, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

const RULE_LABEL: Record<ActionRule, string> = { apply: 'Apply', ask: 'Ask me first', off: 'Off' }

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** What players may do from their own PC: apply, ask first or off, per kind of action. */
export function ActionSettings() {
  const toast = useUi((s) => s.toast)
  const controls = useHosting((s) => s.status?.controls)
  if (!controls) return null
  const save = async (next: PlayerControls) => {
    try {
      useHosting.getState().setStatus(await window.api.host.controls(next))
    } catch (err) {
      toast(errorMessage(err), 'error')
    }
  }
  return (
    <section className="flex flex-col gap-2" data-testid="action-settings">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">What players can do</h3>
      <p className="text-xs text-muted-foreground">Players act only on their own character. You can always do it for them from here.</p>
      <ul className="flex flex-col gap-1">
        {ACTION_KINDS.map((k) => (
          <li key={k} className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate" title={ACTION_KIND_HINT[k]}>{ACTION_KIND_LABEL[k]}</span>
            <NativeSelect
              aria-label={ACTION_KIND_LABEL[k]}
              className="h-8 w-36 text-xs"
              value={controls.rules[k]}
              onChange={(e) => void save({ ...controls, rules: { ...controls.rules, [k]: e.target.value as ActionRule } })}
              data-testid={`action-rule-${k}`}
            >
              {(Object.keys(RULE_LABEL) as ActionRule[]).map((r) => (
                <option key={r} value={r}>
                  {RULE_LABEL[r]}
                </option>
              ))}
            </NativeSelect>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="move-on-turn">Token moves only on their turn</Label>
        <Switch id="move-on-turn" checked={controls.moveOnTurn} onCheckedChange={(v) => void save({ ...controls, moveOnTurn: v })} />
      </div>
    </section>
  )
}

/** Take over / Hand back one character (their player's controls lock until handed back). */
export function TakeOverButton({ characterId, name }: { characterId: string; name: string }) {
  const toast = useUi((s) => s.toast)
  const taken = useHosting((s) => !!s.status?.takenOver.includes(characterId))
  const toggle = async () => {
    try {
      useHosting.getState().setStatus(await window.api.host.takeOver(characterId, !taken))
      toast(taken ? `Handed ${name} back` : `You have ${name}: their player’s controls are locked`, 'info')
    } catch (err) {
      toast(errorMessage(err), 'error')
    }
  }
  return (
    <Button
      size="sm"
      variant={taken ? 'default' : 'ghost'}
      title={taken ? 'Give the player their controls back' : 'Lock this player’s controls while you handle their character'}
      onClick={() => void toggle()}
      data-testid="take-over"
    >
      <Hand /> {taken ? 'Hand back' : 'Take over'}
    </Button>
  )
}

const SHARE_ICON: Record<SharedKind, typeof Store> = { shop: Store, handout: Image, map: MapIcon }
const NO_SHARES: SharedRef[] = []
const ACTION_KIND_HINT: Record<(typeof ACTION_KINDS)[number], string> = {
  move: 'Drag their own battle token on the map',
  hp: 'Damage, healing and temporary hit points',
  conditions: 'Add or remove conditions',
  spells: 'Spend and recover spell slots, cast spells, end concentration',
  deathSaves: 'Roll a death save at 0 hit points',
  inspiration: 'Take or use Heroic Inspiration',
  rolls: 'Roll dice; the result shows on the table screen',
  buy: 'Buy from a vendor you shared with them'
}

/** What is shared with players, with Stop sharing. */
export function SharedList() {
  const shared = useHosting((s) => s.status?.shared) ?? NO_SHARES
  const party = useParty((s) => s.items)
  const wiki = useWiki((s) => s.items)
  const handouts = useHandouts((s) => s.items)
  const maps = useMaps((s) => s.maps)
  const names = new Map(party.map((c) => [c.id, c.name]))
  return (
    <section className="flex flex-col gap-2" data-testid="shared-list">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Shared with players</h3>
      {shared.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nothing yet. Use <span className="font-medium text-foreground">Share with players</span> on a shop, a handout or a map: players open it in their own window.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {shared.map((r) => {
            const handout = r.kind === 'handout' ? handouts.find((h) => h.id === r.refId) : undefined
            const title = r.kind === 'shop' ? wiki.find((p) => p.id === r.refId)?.title : r.kind === 'map' ? maps.find((m) => m.id === r.refId)?.name : handout?.title
            const Icon = handout?.kind === 'video' ? Film : SHARE_ICON[r.kind]
            return (
              <li key={r.id} className="flex items-center gap-2 rounded-md bg-background/40 px-2 py-1.5 text-xs" data-testid="shared-item">
                <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{title ?? 'Deleted'}</span>
                  <span className="text-muted-foreground"> · {shareTarget(r, names)}</span>
                </span>
                <Button size="icon-sm" variant="ghost" aria-label="Stop sharing" title="Stop sharing" onClick={() => void stopSharing(r.id)}>
                  <Trash2 />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const STATUS_LABEL: Record<ActivityEntry['status'], string> = { waiting: 'Waiting', done: 'Done', refused: 'Refused', undone: 'Undone', gone: 'Gone' }

/** Every player action this session, with undo. */
export function ActivityList() {
  const activity = usePlayerActions((s) => s.activity)
  const asks = usePlayerActions((s) => s.asks)
  return (
    <section className="flex flex-col gap-2" data-testid="player-activity">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Player activity</h3>
      {asks.length > 0 && <AskList />}
      {activity.length === 0 ? (
        <p className="text-xs text-muted-foreground">What players do shows here, with undo.</p>
      ) : (
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
          {activity.map((e) => (
            <li key={e.id} className="flex items-start gap-2 rounded-md bg-background/40 px-2 py-1.5 text-xs" data-testid="activity-entry" data-status={e.status}>
              <span className="w-10 shrink-0 tabular-nums text-muted-foreground">{time(e.at)}</span>
              <span className="min-w-0 flex-1">
                <span className={cn('block', e.status === 'undone' && 'line-through opacity-60')}>{e.text}</span>
                <span className={cn('block text-muted-foreground', e.status === 'refused' && 'text-red-300')}>
                  {STATUS_LABEL[e.status]}
                  {e.result ? ` · ${e.result}` : ''}
                </span>
              </span>
              {e.status === 'done' && e.undoable && (
                <Button size="icon-sm" variant="ghost" aria-label="Undo" title="Undo" onClick={() => void usePlayerActions.getState().undo(e.id)} data-testid="activity-undo">
                  <RotateCcw />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function AskList() {
  const asks = usePlayerActions((s) => s.asks)
  return (
    <ul className="flex flex-col gap-1">
      {asks.map((r) => (
        <li key={r.id} className="flex items-center gap-2 rounded-md border border-primary/40 bg-primary/5 px-2 py-1.5 text-xs">
          <span className="min-w-0 flex-1">{askText(r)}</span>
          <Button size="icon-sm" variant="ghost" aria-label="Refuse" onClick={() => void usePlayerActions.getState().refuse(r.id)}>
            <X />
          </Button>
          <Button size="icon-sm" aria-label="Allow" onClick={() => void usePlayerActions.getState().allow(r.id)}>
            <Check />
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** "Ask me first" requests as cards wherever the DM is (beside join requests). */
export function ActionAskCards() {
  const asks = usePlayerActions((s) => s.asks)
  if (asks.length === 0) return null
  return (
    <div className="pointer-events-none fixed bottom-4 left-[26rem] z-40 flex w-80 flex-col gap-2">
      {asks.slice(0, 4).map((r) => (
        <div key={r.id} className="pointer-events-auto animate-fade-in rounded-xl border border-primary/50 bg-card p-3 shadow-2xl shadow-black/60" data-testid="action-ask">
          <p className="text-sm">{askText(r)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{r.player} asks · {time(r.at)}</p>
          <div className="mt-2 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => void usePlayerActions.getState().refuse(r.id)}>
              <X /> Refuse
            </Button>
            <Button size="sm" onClick={() => void usePlayerActions.getState().allow(r.id)} data-testid="action-allow">
              <Check /> Allow
            </Button>
          </div>
        </div>
      ))}
      {asks.length > 4 && <p className="pointer-events-auto rounded-md bg-card px-2 py-1 text-xs text-muted-foreground">{asks.length - 4} more in the Players panel</p>}
    </div>
  )
}
