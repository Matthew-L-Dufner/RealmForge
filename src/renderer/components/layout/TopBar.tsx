import { BookMarked, CalendarDays, Check, ChevronDown, ChevronRight, Dices, FileUp, FolderOpen, Globe2, LogOut, MonitorPlay, Plus, Search, Sparkles, Table2, Users } from 'lucide-react'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'
import { useImport } from '../../stores/importStore'
import { usePlayerView } from '../../stores/playerViewStore'
import { useHosting } from '../../stores/gameStore'
import { useUi } from '../../stores/uiStore'
import { useGameClock } from '../../stores/gameClock'
import { useSessions } from '../../stores/codexStores'
import { useLore } from '../../stores/loreStore'
import { formatDate, formatTime, partOfDay } from '@shared/calendar'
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
  const { openCampaign, leaveCampaign, closeWorld, exitWorld, worldFromCampaign } = useWorld()
  const campaign = useActiveCampaign()
  const toHub = () => void (campaign ? leaveCampaign() : exitWorld())
  const { setPaletteOpen, toggleDice, toggleTables, togglePlayerView, togglePlayers, toggleReference, toggleLore, drawer } = useUi()
  const playerOpen = usePlayerView((s) => s.open)
  const hosting = useHosting((s) => s.status?.hosting === true)
  const playersOn = useHosting((s) => (s.status?.hosting ? s.status.players.filter((p) => p.state === 'connected').length : 0))
  const waiting = useHosting((s) => s.requests.length)
  const loreCount = useLore((s) => s.alerts.filter((a) => !a.dismissed).length)

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card/40 px-4">
      <nav className="flex min-w-0 items-center gap-1 text-sm" aria-label="World and campaign">
        <Tooltip content="Back to the World Hub">
          <button
            onClick={toHub}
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
              data-testid="campaign-switch"
            >
              <span className={campaign ? 'truncate' : 'truncate font-normal text-muted-foreground'}>{campaign?.name ?? 'World only'}</span>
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
            {campaign && (
              <DropdownMenuItem onSelect={() => void worldFromCampaign()}>
                <Globe2 /> Work on the world only
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={toHub}>
              <Plus /> New campaign…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={toHub}>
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
        <GameClockChip />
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
        {campaign && (
        <Tooltip content="Lore inbox: reactions that came up in play">
          <Button variant={drawer?.kind === 'lore' ? 'secondary' : 'ghost'} size="icon-sm" onClick={toggleLore} aria-label="Lore inbox" className="relative">
            <Sparkles />
            {loreCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-fuchsia-400 px-1 text-[10px] font-semibold text-background" data-testid="lore-badge">
                {loreCount > 99 ? '99+' : loreCount}
              </span>
            )}
          </Button>
        </Tooltip>
        )}
        <Tooltip content="Rules quick reference">
          <Button variant={drawer?.kind === 'reference' ? 'secondary' : 'ghost'} size="icon-sm" onClick={toggleReference} aria-label="Quick reference">
            <BookMarked />
          </Button>
        </Tooltip>
        {campaign && (
        <Tooltip content="Player View: what your players see on the second screen">
          <Button
            variant={drawer?.kind === 'playerView' ? 'secondary' : 'ghost'}
            size="icon-sm"
            onClick={togglePlayerView}
            aria-label="Player View"
            className="relative"
          >
            <MonitorPlay />
            {playerOpen && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-emerald-400" />}
          </Button>
        </Tooltip>
        )}
        {campaign && (
        <Tooltip content={hosting ? `Players on their own PCs: ${playersOn} connected` : 'Players on their own PCs: host this game'}>
          <Button variant={drawer?.kind === 'players' ? 'secondary' : 'ghost'} size="icon-sm" onClick={togglePlayers} aria-label="Players" className="relative" data-testid="players-button">
            <Users />
            {waiting > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{waiting}</span>
            ) : (
              hosting && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-emerald-400" />
            )}
          </Button>
        </Tooltip>
        )}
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

/** In-game date and time; a dot shows while a session is live. Opens the Calendar. */
function GameClockChip() {
  const clock = useGameClock()
  const live = useSessions((s) => s.items.find((x) => x.status === 'live'))
  const setPage = useUi((s) => s.setPage)
  if (!clock) return null
  const { calendar, date } = clock
  return (
    <div className="mr-1 flex items-center gap-1">
      {live && (
        <Tooltip content={`Session ${live.number} is live`}>
          <button
            onClick={() => setPage('sessions')}
            className="flex cursor-pointer items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-300"
            data-testid="live-session-chip"
          >
            <span className="size-1.5 animate-pulse rounded-full bg-red-400" /> Live
          </button>
        </Tooltip>
      )}
      <Tooltip content="In-game date and time: open the Calendar">
        <button
          onClick={() => setPage('calendar')}
          className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground"
          data-testid="game-clock"
        >
          <CalendarDays className="size-3.5" />
          <span className="max-w-44 truncate">{formatDate(calendar, date)}</span>
          <span className="tabular-nums text-foreground">{formatTime(date.minuteOfDay)}</span>
          <span className="hidden 2xl:inline">· {partOfDay(date.minuteOfDay).label}</span>
        </button>
      </Tooltip>
    </div>
  )
}
