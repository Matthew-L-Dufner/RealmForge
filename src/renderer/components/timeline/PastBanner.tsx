import { History, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { formatDate, formatTime, harptos, minutesToDate, normalizeCalendar } from '@shared/calendar'
import { usePastLock } from '../../stores/pastLock'
import { useTimeTravel } from '../../stores/timeTravel'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { SaveFirstDialog } from './SaveFirstDialog'

/** Shown while the DM views the campaign as it was at an earlier time. */
export function PastBanner() {
  const view = usePastLock((s) => s.view)
  const campaign = useActiveCampaign()
  const busy = useTimeTravel((s) => s.busy)
  const [confirm, setConfirm] = useState(false)
  if (!view || !campaign) return null
  const cal = normalizeCalendar(campaign.calendar ?? harptos())
  const label = (m: number) => {
    const d = minutesToDate(cal, m)
    return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
  }

  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-primary/40 bg-primary/10 px-4 py-1.5 text-sm"
      data-testid="past-banner"
    >
      <History className="size-4 shrink-0 text-primary" />
      <span className="min-w-0">
        <span className="font-semibold text-primary">Viewing the past:</span> {label(view.time)}
        <span className="text-muted-foreground"> · read-only · the present is {label(view.presentTime)}</span>
      </span>
      <span className="ml-auto flex items-center gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void useTimeTravel.getState().returnToPresent()}>
          Return to present
        </Button>
        <Button size="sm" disabled={busy} onClick={() => setConfirm(true)}>
          <Undo2 /> Revert campaign to this time…
        </Button>
      </span>
      <SaveFirstDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Revert to ${label(view.time)}?`}
        description="The campaign goes back to how it was at this time and the clock is set to it. Everything that happened after it is replaced, unless you save the current state first."
        defaultName={`Before revert to ${formatDate(cal, minutesToDate(cal, view.time))}`}
        actionLabel="Revert"
        busy={busy}
        onConfirm={async (saveAs) => {
          if (await useTimeTravel.getState().revert(saveAs)) setConfirm(false)
        }}
      />
    </div>
  )
}
