import { Eye } from 'lucide-react'
import { formatDate, minutesToDate } from '@shared/calendar'
import { useKnowledge } from '../../stores/codexStores'
import { useGameClock } from '../../stores/gameClock'
import { setKnown, useKnowledgeOf, type KnowledgeTarget } from '../../stores/knowledgeActions'
import { Label, Textarea } from '../ui/input'
import { Switch } from '../ui/switch'

/**
 * "The party knows this" on a wiki page or NPC (campaign only): puts it on the players' quest
 * board with a note written for them. The page's own notes never reach the players.
 */
export function PartyKnows({ target, person = false }: { target: KnowledgeTarget; person?: boolean }) {
  const clock = useGameClock()
  const entry = useKnowledgeOf(target)
  if (!clock) return null
  const id = `knows-${target.id}`
  const discovered = entry?.discoveredAt != null ? formatDate(clock.calendar, minutesToDate(clock.calendar, entry.discoveredAt)) : null
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border bg-background/30 p-3" data-testid="party-knows">
      <div className="flex items-center gap-2">
        <Eye className="size-4 shrink-0 text-primary" />
        <Label htmlFor={id} className="flex-1">
          {person ? 'The party has met them' : 'The party knows this'}
        </Label>
        <Switch id={id} checked={!!entry} onCheckedChange={(v) => void setKnown(target, v)} />
      </div>
      {entry ? (
        <>
          <Textarea
            aria-label="What the players know"
            rows={2}
            value={entry.note}
            placeholder={person ? 'What the players know about them, e.g. “Runs the Stonehill Inn; owes us a favour”' : 'What the players know, e.g. “A ruined keep east of town”'}
            onChange={(e) => useKnowledge.getState().update(entry.id, { note: e.target.value })}
          />
          <p className="text-[11px] text-muted-foreground">
            On the players’ quest board{discovered ? ` · since ${discovered}` : ''}. Only this note is shown, never your notes.
          </p>
        </>
      ) : (
        <p className="text-[11px] text-muted-foreground">Switch on to put it on the players’ quest board in this campaign.</p>
      )}
    </section>
  )
}
