import { Clock, FolderOpen, Globe2, Play, Swords, Upload, X, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { JoinedGames } from '../components/players/JoinGame'
import { Button } from '../components/ui/button'
import { Input, Label } from '../components/ui/input'
import { useWorld } from '../stores/worldStore'

const LAST_PARENT_KEY = 'rf.lastParentDir'

function StartCard({
  icon: Icon,
  title,
  blurb,
  placeholder,
  action,
  busy,
  onSubmit,
  testId
}: {
  icon: LucideIcon
  title: string
  blurb: ReactNode
  placeholder: string
  action: string
  busy: boolean
  onSubmit(name: string): void
  testId: string
}) {
  const [name, setName] = useState('')
  return (
    <form
      data-testid={testId}
      className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 transition-colors focus-within:border-primary/50"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onSubmit(name.trim())
      }}
    >
      <div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-6" />
      </div>
      <div>
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{blurb}</p>
      </div>
      <div className="mt-auto flex flex-col gap-1.5">
        <Label htmlFor={`${testId}-name`}>Name</Label>
        <Input id={`${testId}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} />
      </div>
      <Button type="submit" disabled={!name.trim() || busy}>
        {action}
      </Button>
    </form>
  )
}

export function WelcomePage() {
  const { recent, createWorld, quickStart, openWorld, openDialog, importWorldFile, removeRecent } = useWorld()
  const [parentDir, setParentDir] = useState<string | null>(localStorage.getItem(LAST_PARENT_KEY))
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!parentDir) void window.api.world.defaultParentDir().then(setParentDir)
  }, [parentDir])

  const choose = async () => {
    const dir = await window.api.world.chooseParentDir()
    if (dir) {
      setParentDir(dir)
      localStorage.setItem(LAST_PARENT_KEY, dir)
    }
  }

  const run = async (fn: (dir: string) => Promise<boolean>) => {
    if (!parentDir) return
    setBusy(true)
    if (await fn(parentDir)) localStorage.setItem(LAST_PARENT_KEY, parentDir)
    setBusy(false)
  }

  return (
    <div className="flex h-full overflow-y-auto bg-[radial-gradient(ellipse_at_top,rgba(245,181,68,0.08),transparent_60%)]">
      <div className="m-auto flex w-full max-w-5xl flex-col gap-8 p-10">
        <header className="flex items-center gap-4">
          <div className="grid size-12 place-items-center rounded-xl bg-primary font-display text-2xl font-bold text-primary-foreground">
            R
          </div>
          <div>
            <h1 className="font-display text-3xl font-semibold">RealmForge</h1>
            <p className="text-muted-foreground">Your offline campaign workshop for 5e, 5.5e and 3.5e games.</p>
          </div>
        </header>

        <div className="grid gap-4 md:grid-cols-2">
          <StartCard
            testId="create-world"
            icon={Globe2}
            title="Create a World"
            blurb="Build a setting once (maps, places, people), then run as many campaigns in it as you like."
            placeholder="The Forgotten Realms"
            action="Create world"
            busy={busy}
            onSubmit={(name) => void run((dir) => createWorld(dir, name))}
          />
          <StartCard
            testId="quick-start"
            icon={Swords}
            title="Jump into a Campaign"
            blurb="Start playing right away. A world with the same name is created for it, so you can add more campaigns to it later."
            placeholder="Lost Mine of Phandelver"
            action="Start campaign"
            busy={busy}
            onSubmit={(name) => void run((dir) => quickStart(dir, name))}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted-foreground">Saved in</span>
          <span className="min-w-0 max-w-xl flex-1 truncate rounded-md border border-border bg-background/60 px-3 py-1.5 font-mono text-xs text-muted-foreground" title={parentDir ?? ''}>
            {parentDir ?? '…'}
          </span>
          <Button variant="secondary" size="sm" onClick={() => void choose()}>
            Change…
          </Button>
          <Button variant="outline" size="sm" onClick={() => void openDialog()}>
            <FolderOpen /> Open existing world…
          </Button>
          <Button variant="outline" size="sm" disabled={busy || !parentDir} onClick={() => void run((dir) => importWorldFile(dir))}>
            <Upload /> Import world…
          </Button>
        </div>

        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <Clock className="size-4" /> Recent worlds
          </h2>
          {recent.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Worlds you open will appear here.
            </p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {recent.map((r) => (
                <li key={r.dir} className="group relative flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 hover:border-primary/40">
                  <button className="flex min-w-0 flex-1 cursor-pointer flex-col items-start text-left" onClick={() => void openWorld(r.dir)} title="Open World Hub">
                    <span className="flex items-center gap-2 font-medium">
                      <Globe2 className="size-4 text-muted-foreground" />
                      {r.name}
                    </span>
                    <span className="w-full truncate font-mono text-[11px] text-muted-foreground">{r.dir}</span>
                    <span className="text-[11px] text-muted-foreground">Last opened {new Date(r.lastOpenedAt).toLocaleString()}</span>
                  </button>
                  {r.lastCampaignId && (
                    <Button size="sm" className="max-w-48 shrink-0" onClick={() => void openWorld(r.dir, r.lastCampaignId)} title={`Resume ${r.lastCampaignName}`}>
                      <Play /> <span className="truncate">{r.lastCampaignName}</span>
                    </Button>
                  )}
                  <button
                    onClick={() => void removeRecent(r.dir)}
                    className="absolute -right-2 -top-2 hidden cursor-pointer rounded-full border border-border bg-elevated p-1 text-muted-foreground hover:text-foreground group-hover:block"
                    aria-label={`Remove ${r.name} from recent`}
                  >
                    <X className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <JoinedGames />
      </div>
    </div>
  )
}
