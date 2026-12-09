import { Dices, FolderOpen, LogOut, MonitorPlay, Search } from 'lucide-react'
import { useCampaign } from '../../stores/campaignStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Kbd } from '../ui/input'
import { Tooltip } from '../ui/tooltip'

export function TopBar() {
  const campaign = useCampaign((s) => s.campaign)
  const close = useCampaign((s) => s.close)
  const { setPaletteOpen, toggleDice, drawer, setPage } = useUi()

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card/40 px-4">
      <button
        onClick={() => setPage('settings')}
        className="max-w-80 cursor-pointer truncate font-display text-sm font-semibold text-foreground hover:text-primary"
        title={campaign?.dir}
      >
        {campaign?.name}
      </button>

      <button
        onClick={() => setPaletteOpen(true)}
        className="mx-auto flex h-8 w-full max-w-md cursor-pointer items-center gap-2 rounded-md border border-border bg-background/60 px-3 text-sm text-muted-foreground hover:border-input"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Search or run a command…</span>
        <Kbd>Ctrl K</Kbd>
      </button>

      <div className="flex items-center gap-1">
        <Tooltip content="Dice roller">
          <Button
            variant={drawer?.kind === 'dice' ? 'secondary' : 'ghost'}
            size="icon-sm"
            onClick={toggleDice}
            aria-label="Dice roller"
          >
            <Dices />
          </Button>
        </Tooltip>
        <Tooltip content="Open Player View window">
          <Button variant="ghost" size="icon-sm" onClick={() => void window.api.playerView.open()} aria-label="Player View">
            <MonitorPlay />
          </Button>
        </Tooltip>
        <Tooltip content="Open campaign folder">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void window.api.campaign.revealFolder()}
            aria-label="Open campaign folder"
          >
            <FolderOpen />
          </Button>
        </Tooltip>
        <Tooltip content="Close campaign">
          <Button variant="ghost" size="icon-sm" onClick={() => void close()} aria-label="Close campaign">
            <LogOut />
          </Button>
        </Tooltip>
      </div>
    </header>
  )
}
