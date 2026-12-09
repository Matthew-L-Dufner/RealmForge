import { Clock, FolderOpen, FolderPlus, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../components/ui/button'
import { Input, Label } from '../components/ui/input'
import { useCampaign } from '../stores/campaignStore'

export function WelcomePage() {
  const { recent, create, open, openDialog, removeRecent } = useCampaign()
  const [name, setName] = useState('')
  const [parentDir, setParentDir] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const choose = async () => {
    const dir = await window.api.campaign.chooseParentDir()
    if (dir) setParentDir(dir)
  }

  const submit = async () => {
    if (!name.trim()) return
    let dir = parentDir
    if (!dir) {
      dir = await window.api.campaign.chooseParentDir()
      if (!dir) return
      setParentDir(dir)
    }
    setBusy(true)
    await create(dir, name.trim())
    setBusy(false)
  }

  return (
    <div className="flex h-full overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(245,181,68,0.08),transparent_60%)]">
      <div className="m-auto grid w-full max-w-4xl gap-8 p-10 md:grid-cols-[1.1fr_1fr]">
        <div className="flex flex-col gap-6">
          <div>
            <div className="mb-4 grid size-12 place-items-center rounded-xl bg-primary font-display text-2xl font-bold text-primary-foreground">
              R
            </div>
            <h1 className="font-display text-3xl font-semibold">RealmForge</h1>
            <p className="mt-1 text-muted-foreground">Your offline campaign workshop for D&amp;D 5e.</p>
          </div>

          <form
            className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="size-4 text-primary" /> New campaign
            </h2>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-name">Name</Label>
              <Input id="new-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Curse of the Ember Crown" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Location</Label>
              <div className="flex gap-2">
                <div className="flex h-9 min-w-0 flex-1 items-center truncate rounded-md border border-input bg-background/60 px-3 font-mono text-xs text-muted-foreground">
                  {parentDir ?? 'Choose a folder…'}
                </div>
                <Button variant="secondary" onClick={() => void choose()}>
                  Browse
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                A folder named after the campaign is created here with campaign.db, maps/, tokens/ and handouts/.
              </p>
            </div>
            <Button type="submit" disabled={!name.trim() || busy}>
              <FolderPlus /> Create campaign
            </Button>
          </form>

          <Button variant="outline" onClick={() => void openDialog()}>
            <FolderOpen /> Open existing campaign folder…
          </Button>
        </div>

        <div className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <Clock className="size-4" /> Recent campaigns
          </h2>
          {recent.length === 0 && (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Campaigns you open will appear here.
            </p>
          )}
          <ul className="flex flex-col gap-2">
            {recent.map((r) => (
              <li key={r.dir} className="group relative">
                <button
                  onClick={() => void open(r.dir)}
                  className="flex w-full cursor-pointer flex-col items-start rounded-xl border border-border bg-card px-4 py-3 text-left hover:border-primary/50"
                >
                  <span className="font-medium">{r.name}</span>
                  <span className="w-full truncate font-mono text-[11px] text-muted-foreground">{r.dir}</span>
                  <span className="text-[11px] text-muted-foreground">
                    Last opened {new Date(r.lastOpenedAt).toLocaleString()}
                  </span>
                </button>
                <button
                  onClick={() => void removeRecent(r.dir)}
                  className="absolute right-2 top-2 hidden cursor-pointer rounded p-1 text-muted-foreground hover:text-foreground group-hover:block"
                  aria-label={`Remove ${r.name} from recent`}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
