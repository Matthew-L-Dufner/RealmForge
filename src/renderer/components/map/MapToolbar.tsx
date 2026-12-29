import { CalendarClock, CloudFog, Footprints, Grid3x3, Hand, Star, Hexagon, Layers, MapPinPlus, Maximize, Pause, Play, Ruler, Scaling, Target, Waypoints, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react'
import { PIN_CATEGORIES } from '@shared/domain'
import { PIN_META } from '../../lib/pins'
import { cn } from '../../lib/utils'
import { useMaps, type MapTool } from '../../stores/mapStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { Tooltip } from '../ui/tooltip'

function ToolButton({
  icon: Icon,
  label,
  shortcut,
  active,
  onClick
}: {
  icon: LucideIcon
  label: string
  shortcut?: string
  active?: boolean
  onClick(): void
}) {
  return (
    <Tooltip
      side="right"
      content={
        <span>
          {label}
          {shortcut && <span className="ml-2 text-muted-foreground">{shortcut}</span>}
        </span>
      }
    >
      <button
        onClick={onClick}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          'grid size-9 cursor-pointer place-items-center rounded-lg transition-colors',
          active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
        )}
      >
        <Icon className="size-[18px]" />
      </button>
    </Tooltip>
  )
}

/** Map tools that work on a campaign's state (hidden while working on the world alone). */
export const CAMPAIGN_TOOLS: MapTool[] = ['fog', 'party', 'tracker']

export function MapToolbar({
  hasVtt,
  animation,
  gridOpen,
  onToggleGrid,
  layersOpen,
  onToggleLayers,
  timeOpen,
  onToggleTime,
  onFit,
  onZoom
}: {
  hasVtt: boolean
  /** Phase 25: a moving map's pause button (null for still pictures). */
  animation: { paused: boolean; onToggle(): void } | null
  gridOpen: boolean
  onToggleGrid(): void
  layersOpen: boolean
  onToggleLayers(): void
  timeOpen: boolean
  onToggleTime(): void
  onFit(): void
  onZoom(factor: number): void
}) {
  const { tool, setTool, newPinCategory, setNewPinCategory, showWalls, toggleWalls } = useMaps()
  const inCampaign = !!useActiveCampaign()
  const all: { id: MapTool; icon: LucideIcon; label: string; shortcut: string }[] = [
    { id: 'select', icon: Hand, label: 'Select / Pan', shortcut: 'V' },
    { id: 'pin', icon: MapPinPlus, label: 'Drop Pin', shortcut: 'P' },
    { id: 'zone', icon: Hexagon, label: 'Draw Encounter Zone', shortcut: 'Z' },
    { id: 'fog', icon: CloudFog, label: 'Fog of War', shortcut: 'O' },
    { id: 'party', icon: Star, label: 'Place Party Token', shortcut: 'T' },
    { id: 'tracker', icon: Footprints, label: 'Place NPC / Monster Token', shortcut: 'A' },
    { id: 'ruler', icon: Ruler, label: 'Distance Ruler', shortcut: 'R' },
    { id: 'area', icon: Target, label: 'Spell Area', shortcut: 'S' },
    { id: 'calibrate', icon: Scaling, label: 'Calibrate Scale', shortcut: 'C' }
  ]
  // Fog, the party token and NPC tokens belong to a campaign.
  const tools = inCampaign ? all : all.filter((t) => !CAMPAIGN_TOOLS.includes(t.id))

  return (
    <div className="absolute left-3 top-3 z-20 flex flex-col gap-1 rounded-xl border border-border bg-card/90 p-1 shadow-xl backdrop-blur">
      {tools.map((t) => (
        <ToolButton key={t.id} {...t} active={tool === t.id} onClick={() => setTool(t.id)} />
      ))}
      {tool === 'pin' && (
        <div className="flex flex-col gap-1 border-t border-border pt-1">
          {PIN_CATEGORIES.map((c) => {
            const meta = PIN_META[c]
            return (
              <Tooltip key={c} side="right" content={`New pins: ${meta.label}`}>
                <button
                  onClick={() => setNewPinCategory(c)}
                  aria-label={meta.label}
                  className={cn(
                    'grid size-9 cursor-pointer place-items-center rounded-lg',
                    newPinCategory === c ? 'bg-accent' : 'hover:bg-accent/60'
                  )}
                >
                  <meta.icon className="size-4" style={{ color: meta.color }} />
                </button>
              </Tooltip>
            )
          })}
        </div>
      )}
      <div className="my-0.5 border-t border-border" />
      <ToolButton icon={Grid3x3} label="Grid & Scale" shortcut="G" active={gridOpen} onClick={onToggleGrid} />
      <ToolButton icon={Layers} label="Layers" shortcut="L" active={layersOpen} onClick={onToggleLayers} />
      <ToolButton icon={CalendarClock} label="Map over time" shortcut="H" active={timeOpen} onClick={onToggleTime} />
      {hasVtt && <ToolButton icon={Waypoints} label="Show VTT walls, doors & lights" shortcut="W" active={showWalls} onClick={toggleWalls} />}
      {animation && (
        <ToolButton
          icon={animation.paused ? Play : Pause}
          label={animation.paused ? 'Play the map’s animation (on every screen)' : 'Pause the map’s animation (on every screen)'}
          shortcut="M"
          active={animation.paused}
          onClick={animation.onToggle}
        />
      )}
      <div className="my-0.5 border-t border-border" />
      <ToolButton icon={ZoomIn} label="Zoom in" shortcut="+" onClick={() => onZoom(1.25)} />
      <ToolButton icon={ZoomOut} label="Zoom out" shortcut="−" onClick={() => onZoom(0.8)} />
      <ToolButton icon={Maximize} label="Fit to view" shortcut="F" onClick={onFit} />
    </div>
  )
}
