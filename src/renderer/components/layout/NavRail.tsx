import type { ReactNode } from 'react'
import {
  Archive,
  CalendarDays,
  Footprints,
  Dna,
  FlaskConical,
  Gavel,
  NotebookPen,
  Pickaxe,
  BookOpen,
  BookMarked,
  ChevronDown,
  ChevronsLeft,
  Hammer,
  Hourglass,
  Play,
  ChevronsRight,
  Gem,
  Map as MapIcon,
  ScrollText,
  Settings,
  Shield,
  Swords,
  Table2,
  Users,
  type LucideIcon
} from 'lucide-react'
import { cn } from '../../lib/utils'
import { useUi, type PageId } from '../../stores/uiStore'
import { Tooltip } from '../ui/tooltip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { useActiveCampaign, useWorld } from '../../stores/worldStore'

export interface NavItem {
  id: PageId
  label: string
  icon: LucideIcon
  group: 'world' | 'campaign'
}

/** The World pages work with or without a campaign; the Campaign pages need one open. */
export const NAV_ITEMS: NavItem[] = [
  { id: 'maps', label: 'Maps', icon: MapIcon, group: 'world' },
  { id: 'wiki', label: 'World Wiki', icon: BookOpen, group: 'world' },
  { id: 'npcs', label: 'NPCs & Monsters', icon: Users, group: 'world' },
  { id: 'history', label: 'World History', icon: Hourglass, group: 'world' },
  { id: 'homebrew', label: 'Homebrew', icon: FlaskConical, group: 'world' },
  { id: 'species', label: 'Species Adjustments', icon: Dna, group: 'world' },
  { id: 'rules', label: 'House Rules', icon: Gavel, group: 'world' },
  { id: 'tables', label: 'Random Tables', icon: Table2, group: 'world' },
  { id: 'compendium', label: 'Compendium', icon: BookMarked, group: 'world' },
  { id: 'party', label: 'Party', icon: Shield, group: 'campaign' },
  { id: 'quests', label: 'Quests', icon: ScrollText, group: 'campaign' },
  { id: 'combat', label: 'Combat', icon: Swords, group: 'campaign' },
  { id: 'loot', label: 'Loot & XP', icon: Gem, group: 'campaign' },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, group: 'campaign' },
  { id: 'sessions', label: 'Sessions', icon: NotebookPen, group: 'campaign' },
  { id: 'tracker', label: 'NPC Tracker', icon: Footprints, group: 'campaign' },
  { id: 'gathering', label: 'Gathering', icon: Pickaxe, group: 'campaign' },
  { id: 'crafting', label: 'Crafting', icon: Hammer, group: 'campaign' },
  { id: 'saves', label: 'Saves', icon: Archive, group: 'campaign' }
]

export function NavRail() {
  const { page, setPage, navCollapsed, toggleNav } = useUi()
  const session = useWorld((s) => s.session)
  const campaign = useActiveCampaign()
  const openCampaign = useWorld((s) => s.openCampaign)

  const item = (id: PageId, label: string, Icon: LucideIcon, disabled = false) => {
    const active = page === id && !disabled
    const button = (
      <button
        key={id}
        onClick={() => !disabled && setPage(id)}
        aria-disabled={disabled || undefined}
        className={cn(
          'group flex h-9 w-full items-center gap-3 rounded-lg px-3 text-sm transition-colors',
          disabled
            ? 'cursor-default text-muted-foreground/40'
            : active
              ? 'cursor-pointer bg-primary/15 text-primary'
              : 'cursor-pointer text-muted-foreground hover:bg-accent hover:text-foreground'
        )}
        aria-current={active ? 'page' : undefined}
        data-nav={id}
      >
        <Icon className="size-5 shrink-0" />
        {!navCollapsed && <span className="flex-1 truncate text-left">{label}</span>}
      </button>
    )
    const tip = disabled ? `${label}: open a campaign to use it` : label
    return navCollapsed || disabled ? (
      <Tooltip key={id} content={tip} side="right">
        {button}
      </Tooltip>
    ) : (
      button
    )
  }

  const heading = (label: string, testId: string, extra?: ReactNode) =>
    navCollapsed ? (
      <div className="mx-2 my-1.5 border-t border-border" />
    ) : (
      <div className="mt-2 flex items-center gap-1 px-3 pb-1 pt-1" data-testid={testId}>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/70">{label}</span>
        {extra}
      </div>
    )

  const others = (session?.campaigns ?? []).filter((c) => c.id !== campaign?.id)

  return (
    <nav
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border bg-card/60 py-3 transition-[width] duration-150',
        navCollapsed ? 'w-16 px-2' : 'w-56 px-3'
      )}
      aria-label="Pages"
    >
      <div className={cn('mb-2 flex items-center gap-2 px-2', navCollapsed && 'justify-center px-0')}>
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary font-display text-base font-bold text-primary-foreground">
          R
        </div>
        {!navCollapsed && <span className="font-display text-base font-semibold tracking-wide">RealmForge</span>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {heading('World', 'nav-world')}
        {NAV_ITEMS.filter((n) => n.group === 'world').map((n) => item(n.id, n.label, n.icon))}
        {heading(
          campaign ? campaign.name : 'Campaign',
          'nav-campaign',
          !navCollapsed && session && (campaign ? others.length > 0 : session.campaigns.length > 0) ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={campaign ? 'Switch campaign' : 'Open a campaign'}>
                  <ChevronDown className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>{campaign ? 'Switch to' : 'Open a campaign'}</DropdownMenuLabel>
                {(campaign ? others : session.campaigns).map((c) => (
                  <DropdownMenuItem key={c.id} onSelect={() => void openCampaign(c.id)}>
                    <Play /> <span className="truncate">{c.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        )}
        {!campaign && !navCollapsed && (
          <p className="px-3 pb-1 text-[11px] leading-snug text-muted-foreground/70" data-testid="nav-no-campaign">
            {session?.campaigns.length ? 'Open a campaign to play: party, quests, combat and the clock.' : 'Create a campaign on the World Hub to play in this world.'}
          </p>
        )}
        {NAV_ITEMS.filter((n) => n.group === 'campaign').map((n) => item(n.id, n.label, n.icon, !campaign))}
      </div>
      <div className="flex flex-col gap-1 border-t border-border pt-3">
        {item('settings', 'Settings', Settings)}
        <button
          onClick={toggleNav}
          className="flex h-9 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={navCollapsed ? 'Expand navigation' : 'Collapse navigation'}
        >
          {navCollapsed ? <ChevronsRight className="size-5" /> : <ChevronsLeft className="size-5" />}
          {!navCollapsed && <span>Collapse</span>}
        </button>
      </div>
    </nav>
  )
}
