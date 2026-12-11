import { ArrowRightLeft, Archive, Copy, Download, Save, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { formatDate, formatTime, minutesToDate } from '@shared/calendar'
import type { CampaignSaveInfo } from '@shared/domain'
import { CopyToWorldDialog, DuplicateCampaignDialog, ExportCampaignDialog } from '../components/saves/CampaignFileDialogs'
import { SaveFirstDialog } from '../components/timeline/SaveFirstDialog'
import { SaveRow } from '../components/timeline/TimelinePanel'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { useCampaignFiles } from '../stores/campaignFiles'
import { useGameClock } from '../stores/gameClock'
import { usePastLock } from '../stores/pastLock'
import { useTimeTravel } from '../stores/timeTravel'
import { useActiveCampaign } from '../stores/worldStore'

/**
 * Saves & campaign files: named saves and autosaves of the campaign (save, load, branch), and
 * whole-campaign export, import, duplicate and copy/move to another world.
 */
export function SavesPage() {
  const campaign = useActiveCampaign()
  const clock = useGameClock()
  const info = useTimeTravel((s) => s.info)
  const busy = useTimeTravel((s) => s.busy)
  const filesBusy = useCampaignFiles((s) => s.busy)
  const past = usePastLock((s) => s.view)
  const [name, setName] = useState('')
  const [restoring, setRestoring] = useState<CampaignSaveInfo | null>(null)
  const [branching, setBranching] = useState<CampaignSaveInfo | null>(null)
  const [dialog, setDialog] = useState<'export' | 'duplicate' | 'copy' | null>(null)

  useEffect(() => {
    void useTimeTravel.getState().loadInfo()
  }, [past, clock?.minutes])

  if (!campaign || !clock) return null
  const cal = clock.calendar
  const label = (m: number | null) => {
    if (m === null) return '—'
    const d = minutesToDate(cal, m)
    return `${formatDate(cal, d)}, ${formatTime(d.minuteOfDay)}`
  }
  const manual = info?.saves.filter((s) => s.kind === 'manual') ?? []
  const auto = info?.saves.filter((s) => s.kind === 'auto') ?? []
  const row = (s: CampaignSaveInfo) => (
    <SaveRow key={s.id} save={s} when={label(s.gameTime)} busy={busy || filesBusy} onRestore={() => setRestoring(s)} onBranch={() => setBranching(s)} />
  )

  return (
    <div className="h-full overflow-y-auto" data-testid="saves-page">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background/90 px-6 py-3 backdrop-blur">
        <Archive className="size-4 text-primary" />
        <h1 className="font-display text-base font-semibold">Saves</h1>
        <span className="text-xs text-muted-foreground">{campaign.name}</span>
      </div>

      <div className="mx-auto grid max-w-4xl gap-6 p-6">
        <section className="rounded-xl border border-border bg-card/60 p-5">
          <h2 className="mb-1 font-display text-base font-semibold">Saved states</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            A saved state holds the whole campaign at one moment: quests, party, loot, combat, fog, the clock, NPC tokens and
            shops. Load one to go back to it, or branch it into a new campaign to try another path.
          </p>
          <form
            className="mb-3 flex flex-wrap items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await useTimeTravel.getState().save(name.trim() || `Saved ${label(clock.minutes)}`)) setName('')
            }}
          >
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name (e.g. Before the dragon)"
              aria-label="Save name"
              className="h-8 w-64"
              maxLength={200}
              disabled={!!past}
            />
            <Button size="sm" type="submit" disabled={busy || !!past} title={past ? 'Return to the present to save the current state' : undefined}>
              <Save /> Save now
            </Button>
          </form>
          {manual.length > 0 ? (
            <ul className="divide-y divide-border rounded-lg border border-border" data-testid="manual-saves">
              {manual.map(row)}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No saved states yet.</p>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card/60 p-5">
          <h2 className="mb-1 font-display text-base font-semibold">Autosaves</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Made when a session ends, before a document or bundle import, and before a revert or restore that you don’t save
            first. The newest 10 are kept; rename one to keep it for good.
          </p>
          {auto.length > 0 ? (
            <ul className="divide-y divide-border rounded-lg border border-border" data-testid="autosaves">
              {auto.map(row)}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">No autosaves yet.</p>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card/60 p-5">
          <h2 className="mb-1 font-display text-base font-semibold">Campaign files & copies</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Share or back up the whole campaign as one <code>.rfcampaign</code> file, or copy it inside this world or into
            another one.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" className="justify-start" disabled={filesBusy} onClick={() => setDialog('export')}>
              <Download /> Export campaign…
            </Button>
            <Button variant="secondary" className="justify-start" disabled={filesBusy} onClick={() => void useCampaignFiles.getState().importFile()}>
              <Upload /> Import a campaign file…
            </Button>
            <Button variant="secondary" className="justify-start" disabled={filesBusy} onClick={() => setDialog('duplicate')}>
              <Copy /> Duplicate campaign…
            </Button>
            <Button variant="secondary" className="justify-start" disabled={filesBusy} onClick={() => setDialog('copy')}>
              <ArrowRightLeft /> Copy or move to another world…
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Imported campaigns are added to this world next to this one; open them from the World Hub.</p>
        </section>
      </div>

      <SaveFirstDialog
        open={!!restoring}
        onOpenChange={(o) => !o && setRestoring(null)}
        title={`Load “${restoring?.name ?? ''}”?`}
        description={`The campaign goes back to this saved state and the clock to ${label(restoring?.gameTime ?? null)}. The current state is replaced, unless you save it first (otherwise it is kept as an autosave).`}
        defaultName={`Before loading ${restoring?.name ?? 'a save'}`}
        actionLabel="Load"
        busy={busy}
        onConfirm={async (saveAs) => {
          if (restoring && (await useTimeTravel.getState().restoreSave(restoring.id, saveAs))) setRestoring(null)
        }}
      />
      <DuplicateCampaignDialog campaign={branching ? campaign : null} fromSave={branching} onClose={() => setBranching(null)} />
      <DuplicateCampaignDialog campaign={dialog === 'duplicate' ? campaign : null} onClose={() => setDialog(null)} />
      <ExportCampaignDialog campaign={dialog === 'export' ? campaign : null} onClose={() => setDialog(null)} />
      <CopyToWorldDialog campaign={dialog === 'copy' ? campaign : null} onClose={() => setDialog(null)} />
    </div>
  )
}
