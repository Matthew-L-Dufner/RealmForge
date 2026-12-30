import { DoorOpen, Eraser, Lightbulb, Minus, Undo2, Waypoints } from 'lucide-react'
import type { MapLighting, MapRecord } from '@shared/domain'
import { hasWalls, lightOn } from '@shared/walls'
import { pxPerFoot } from '@shared/tracker'
import { cn } from '../../lib/utils'
import { wallCounts } from '../../lib/wallEdit'
import { useMapState } from '../../stores/mapStateStore'
import { useMaps, type WallTool } from '../../stores/mapStore'
import { usePastLock } from '../../stores/pastLock'
import { setAllLights, toggleLight, undoWalls, useWallHistory } from '../../stores/wallActions'
import { useActiveCampaign } from '../../stores/worldStore'
import { Button } from '../ui/button'
import { Input, Label } from '../ui/input'
import { Switch } from '../ui/switch'
import { FloatingPanel } from './FloatingPanel'

const TOOLS: { id: WallTool; label: string; icon: typeof Minus }[] = [
  { id: 'wall', label: 'Wall', icon: Minus },
  { id: 'door', label: 'Door', icon: DoorOpen },
  { id: 'erase', label: 'Erase', icon: Eraser },
  { id: 'light', label: 'Light', icon: Lightbulb }
]

const LIGHTINGS: { id: MapLighting; label: string }[] = [
  { id: 'day', label: 'Daylight' },
  { id: 'dark', label: 'Dark' },
  { id: 'clock', label: 'By the time of day' }
]

const HINT: Record<WallTool, string> = {
  wall: 'Click points along a wall; Enter or double-click ends it, right-click takes back a point. Points snap to wall ends and grid corners (Alt: no snapping).',
  door: 'Click both ends of a door. Doors start closed; with the select tool (V), click a door’s handle to open or close it in this campaign.',
  erase: 'Click a wall, door or light to remove it.',
  light: 'Click to place a light that reaches this far.'
}

/**
 * Phase 26: walls, doors and lights (W). Drawing them changes the world's map (every campaign);
 * which doors are open and which lights are lit belongs to the campaign.
 */
export function WallsPanel({ map, onClose }: { map: MapRecord; onClose(): void }) {
  const wallTool = useMaps((s) => s.wallTool)
  const lightFt = useMaps((s) => s.wallLightFt)
  const showWalls = useMaps((s) => s.showWalls)
  const showSight = useMaps((s) => s.showSight)
  const setWallOptions = useMaps((s) => s.setWallOptions)
  const setShowSight = useMaps((s) => s.setShowSight)
  const updateMap = useMaps((s) => s.updateMap)
  const canUndo = useWallHistory((s) => (s.history[map.id]?.length ?? 0) > 0)
  const campaign = useActiveCampaign()
  const state = useMapState((s) => s.states[map.id])
  const past = usePastLock((s) => !!s.view)
  const counts = wallCounts(map.vtt)
  const lighting = map.lighting ?? 'day'
  const lights = map.vtt?.lights ?? []

  return (
    <FloatingPanel id="walls" title="Walls & Light" icon={<Waypoints className="size-4 shrink-0 text-primary" />} onClose={onClose} closeLabel="Close walls and light" testId="walls-panel">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label htmlFor="walls-show">Show walls when this panel is closed</Label>
          <Switch id="walls-show" checked={showWalls} onCheckedChange={(v) => setWallOptions({ showWalls: v })} />
        </div>

        <div className="flex flex-col gap-1">
          <Label>Light on this map</Label>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-background/60 p-1">
            {LIGHTINGS.map((l) => (
              <button
                key={l.id}
                onClick={() => updateMap(map.id, { lighting: l.id === 'day' ? null : l.id })}
                aria-pressed={lighting === l.id}
                className={cn(
                  'cursor-pointer rounded-md px-1 py-1 text-[11px] font-medium leading-tight',
                  lighting === l.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {l.label}
              </button>
            ))}
          </div>
          {lighting === 'clock' && <p className="text-[11px] text-muted-foreground">Daylight from 6:00 to 18:00 on the campaign clock, dark at night.</p>}
        </div>

        <div className="flex items-center justify-between">
          <Label htmlFor="walls-block">Walls block sight</Label>
          <Switch id="walls-block" checked={map.wallsBlockSight !== false} onCheckedChange={(v) => updateMap(map.id, { wallsBlockSight: v })} />
        </div>
        {campaign && (
          <div className="flex items-center justify-between">
            <Label htmlFor="walls-sight">Outline what the party sees</Label>
            <Switch id="walls-sight" checked={showSight} onCheckedChange={setShowSight} />
          </div>
        )}

        <div className="grid grid-cols-4 gap-1 rounded-lg bg-background/60 p-1" role="group" aria-label="Walls tool">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              onClick={() => setWallOptions({ wallTool: t.id })}
              aria-pressed={wallTool === t.id}
              className={cn(
                'flex cursor-pointer flex-col items-center gap-0.5 rounded-md py-1 text-[11px] font-medium',
                wallTool === t.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <t.icon className="size-3.5" /> {t.label}
            </button>
          ))}
        </div>
        {wallTool === 'light' && (
          <label className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">Reaches (ft)</span>
            <Input
              type="number"
              min={5}
              max={500}
              step={5}
              className="h-8 w-20"
              value={lightFt}
              onChange={(e) => setWallOptions({ wallLightFt: Math.max(5, Math.min(500, Number(e.target.value) || 30)) })}
              aria-label="Light reaches, in feet"
            />
          </label>
        )}
        <p className="text-[11px] leading-relaxed text-muted-foreground">{HINT[wallTool]}</p>
        <p className="text-xs text-muted-foreground" data-testid="walls-counts">
          {counts.walls} wall{counts.walls === 1 ? '' : 's'} · {counts.doors} door{counts.doors === 1 ? '' : 's'} · {counts.lights} light{counts.lights === 1 ? '' : 's'}
          {!hasWalls(map.vtt) && ' — nothing stops sight yet'}
        </p>

        {campaign && state && lights.length > 0 && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <Label>Lights in this campaign</Label>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" disabled={past} onClick={() => setAllLights(map, true)}>
                  All on
                </Button>
                <Button variant="ghost" size="sm" disabled={past} onClick={() => setAllLights(map, false)}>
                  All off
                </Button>
              </div>
            </div>
            <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto pr-1">
              {lights.map((l, i) => (
                <li key={l.id ?? i} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block size-2.5 rounded-full" style={{ background: l.color }} />
                    Light {i + 1} · {Math.round(l.range / pxPerFoot(map))} ft
                  </span>
                  <Switch
                    checked={lightOn(l, state.lights)}
                    disabled={past || !l.id}
                    onCheckedChange={(v) => l.id && toggleLight(map, l.id, v)}
                    aria-label={`Light ${i + 1} lit`}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}

        <Button variant="ghost" size="sm" disabled={!canUndo} onClick={() => undoWalls(map.id)}>
          <Undo2 /> Undo <span className="text-muted-foreground">Ctrl+Z</span>
        </Button>
      </div>
    </FloatingPanel>
  )
}
