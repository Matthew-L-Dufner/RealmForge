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
  ChevronsLeft,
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

export const NAV_ITEMS: { id: PageId; label: string; icon: LucideIcon; phase?: number }[] = [
  { id: 'maps', label: 'Maps', icon: MapIcon },
  { id: 'wiki', label: 'World Wiki', icon: BookOpen },
  { id: 'quests', label: 'Quests', icon: ScrollText },
  { id: 'combat', label: 'Combat', icon: Swords },
  { id: 'npcs', label: 'NPCs & Monsters', icon: Users },
  { id: 'party', label: 'Party', icon: Shield },
  { id: 'loot', label: 'Loot & XP', icon: Gem },
  { id: 'tables', label: 'Random Tables', icon: Table2 },
  { id: 'compendium', label: 'Compendium', icon: BookMarked },
  { id: 'homebrew', label: 'Homebrew', icon: FlaskConical },
  { id: 'tracker', label: 'NPC Tracker', icon: Footprints },
  { id: 'gathering', label: 'Gathering', icon: Pickaxe },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'sessions', label: 'Sessions', icon: NotebookPen },
  { id: 'rules', label: 'House Rules', icon: Gavel },
  { id: 'species', label: 'Species Adjustments', icon: Dna },
  { id: 'saves', label: 'Saves', icon: Archive }
]

export function NavRail() {
  const { page, setPage, navCollapsed, toggleNav } = useUi()

  const item = (id: PageId, label: string, Icon: LucideIcon, phase?: number) => {
    const active = page === id
    const button = (
      <button
        key={id}
        onClick={() => setPage(id)}
        className={cn(
          'group flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-sm transition-colors',
          active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
        )}
        aria-current={active ? 'page' : undefined}
      >
        <Icon className="size-5 shrink-0" />
        {!navCollapsed && (
          <span className="flex-1 truncate text-left">
            {label}
            {phase && <span className="ml-2 text-[10px] uppercase text-muted-foreground/60">soon</span>}
          </span>
        )}
      </button>
    )
    return navCollapsed ? (
      <Tooltip key={id} content={label} side="right">
        {button}
      </Tooltip>
    ) : (
      button
    )
  }

  return (
    <nav
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border bg-card/60 py-3 transition-[width] duration-150',
        navCollapsed ? 'w-16 px-2' : 'w-56 px-3'
      )}
    >
      <div className={cn('mb-4 flex items-center gap-2 px-2', navCollapsed && 'justify-center px-0')}>
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary font-display text-base font-bold text-primary-foreground">
          R
        </div>
        {!navCollapsed && <span className="font-display text-base font-semibold tracking-wide">RealmForge</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1">{NAV_ITEMS.map((n) => item(n.id, n.label, n.icon, n.phase))}</div>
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
