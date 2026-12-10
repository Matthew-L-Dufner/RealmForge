import { Check, ChevronDown, ChevronRight, Dices, FileUp, FolderOpen, Globe2, LogOut, MonitorPlay, Plus, Search, Table2 } from 'lucide-react'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { useImport } from '../../stores/importStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '../ui/dropdown-menu'
import { Kbd } from '../ui/input'
import { Tooltip } from '../ui/tooltip'

export function TopBar() {
  const session = useWorld((s) => s.session)
  const { openCampaign, leaveCampaign, closeWorld } = useWorld()
  const campaign = useActiveCampaign()
  const { setPaletteOpen, toggleDice, toggleTables, drawer } = useUi()

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card/40 px-4">
      <nav className="flex min-w-0 items-center gap-1 text-sm" aria-label="World and campaign">
        <Tooltip content="Back to the World Hub">
          <button
            onClick={() => void leaveCampaign()}
            className="flex max-w-56 cursor-pointer items-center gap-1.5 truncate rounded px-1.5 py-1 text-muted-foreground hover:text-foreground"
          >
            <Globe2 className="size-4 shrink-0" />
            <span className="truncate">{session?.world.name}</span>
          </button>
        </Tooltip>
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className="flex max-w-72 cursor-pointer items-center gap-1 rounded px-1.5 py-1 font-display font-semibold hover:bg-accent"
              aria-label="Switch campaign"
            >
              <span className="truncate">{campaign?.name}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Campaigns in {session?.world.name}</DropdownMenuLabel>
            {session?.campaigns.map((c) => (
              <DropdownMenuItem key={c.id} onSelect={() => c.id !== campaign?.id && void openCampaign(c.id)}>
                {c.id === campaign?.id ? <Check className="!text-primary" /> : <span className="size-4" />}
                <span className="truncate">{c.name}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void leaveCampaign()}>
              <Plus /> New campaign…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void leaveCampaign()}>
              <Globe2 /> World Hub
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>

      <button
        onClick={() => setPaletteOpen(true)}
        className="mx-auto flex h-8 w-full max-w-md cursor-pointer items-center gap-2 rounded-md border border-border bg-background/60 px-3 text-sm text-muted-foreground hover:border-input"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Search or run a command…</span>
        <Kbd>Ctrl K</Kbd>
      </button>

      <div className="flex items-center gap-1">
        <Tooltip content="Import NPCs, quests, stat blocks & maps from a PDF, Word file or bundle">
          <Button variant="ghost" size="icon-sm" onClick={() => useImport.getState().openDialog()} aria-label="Import">
            <FileUp />
          </Button>
        </Tooltip>
        <Tooltip content="Dice roller">
          <Button variant={drawer?.kind === 'dice' ? 'secondary' : 'ghost'} size="icon-sm" onClick={toggleDice} aria-label="Dice roller">
            <Dices />
          </Button>
        </Tooltip>
        <Tooltip content="Random table roller">
          <Button variant={drawer?.kind === 'tables' ? 'secondary' : 'ghost'} size="icon-sm" onClick={toggleTables} aria-label="Table roller">
            <Table2 />
          </Button>
        </Tooltip>
        <Tooltip content="Open Player View window">
          <Button variant="ghost" size="icon-sm" onClick={() => void window.api.playerView.open()} aria-label="Player View">
            <MonitorPlay />
          </Button>
        </Tooltip>
        <Tooltip content="Open world folder">
          <Button variant="ghost" size="icon-sm" onClick={() => void window.api.world.revealFolder()} aria-label="Open world folder">
            <FolderOpen />
          </Button>
        </Tooltip>
        <Tooltip content="Close world">
          <Button variant="ghost" size="icon-sm" onClick={() => void closeWorld()} aria-label="Close world">
            <LogOut />
          </Button>
        </Tooltip>
      </div>
    </header>
  )
}
