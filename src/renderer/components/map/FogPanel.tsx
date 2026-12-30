import { Brush, CloudFog, DoorOpen, Eye, EyeOff, Pentagon, RectangleHorizontal, Undo2 } from 'lucide-react'
import type { MapRecord } from '@shared/domain'
import { hasWalls } from '@shared/walls'
import { isFullyRevealed, wholeMap, type FogBrush } from '../../lib/fog'
import { cn } from '../../lib/utils'
import { useMapState } from '../../stores/mapStateStore'
import { useMaps } from '../../stores/mapStore'
import { Button } from '../ui/button'
import { Label } from '../ui/input'
import { Switch } from '../ui/switch'
import { FloatingPanel } from './FloatingPanel'

const BRUSHES: { id: FogBrush; label: string; icon: typeof Brush; key: string }[] = [
  { id: 'rect', label: 'Box', icon: RectangleHorizontal, key: '1' },
  { id: 'brush', label: 'Brush', icon: Brush, key: '2' },
  { id: 'poly', label: 'Polygon', icon: Pentagon, key: '3' },
  { id: 'room', label: 'Room', icon: DoorOpen, key: '4' }
]

/** Fog of war controls for the fog tool (O), in a panel the DM can move off the area being revealed. */
export function FogPanel({ map, onClose }: { map: MapRecord; onClose(): void }) {
  const state = useMapState((s) => s.states[map.id])
  const canUndo = useMapState((s) => (s.history[map.id]?.length ?? 0) > 0)
  const { update, setFog, undoFog } = useMapState.getState()
  const fogMode = useMaps((s) => s.fogMode)
  const fogBrush = useMaps((s) => s.fogBrush)
  const fogRadius = useMaps((s) => s.fogRadius)
  const setFogOptions = useMaps((s) => s.setFogOptions)
  if (!state) return null
  const revealedAll = isFullyRevealed(state.fog, map.width, map.height)

  return (
    <FloatingPanel id="fog" title="Fog of War" icon={<CloudFog className="size-4 shrink-0 text-primary" />} onClose={onClose} closeLabel="Close fog of war" testId="fog-panel">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label htmlFor="fog-enabled">Fog on this map</Label>
          <Switch id="fog-enabled" checked={state.fogEnabled} onCheckedChange={(v) => update(map.id, { fogEnabled: v }, true)} />
        </div>
        {!state.fogEnabled && (
          <p className="text-xs text-muted-foreground">Turn fog on to hide the map from the Player View, then reveal areas as the party explores.</p>
        )}

        {state.fogEnabled && (
          <>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-background/60 p-1">
              {(['reveal', 'hide'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setFogOptions({ fogMode: m })}
                  aria-pressed={fogMode === m}
                  className={cn(
                    'flex cursor-pointer items-center justify-center gap-1.5 rounded-md py-1 text-xs font-medium',
                    fogMode === m ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {m === 'reveal' ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                  {m === 'reveal' ? 'Reveal' : 'Hide'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-lg bg-background/60 p-1">
              {BRUSHES.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setFogOptions({ fogBrush: b.id })}
                  aria-pressed={fogBrush === b.id}
                  title={`${b.label} (${b.key})`}
                  className={cn(
                    'flex cursor-pointer items-center justify-center gap-1 rounded-md py-1 text-xs font-medium',
                    fogBrush === b.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <b.icon className="size-3.5" /> {b.label}
                </button>
              ))}
            </div>

            {fogBrush === 'brush' && (
              <div className="flex flex-col gap-1">
                <Label>Brush size</Label>
                <input
                  type="range"
                  min={8}
                  max={160}
                  step={2}
                  value={fogRadius}
                  onChange={(e) => setFogOptions({ fogRadius: Number(e.target.value) })}
                  className="accent-primary"
                  aria-label="Brush size"
                />
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {fogBrush === 'rect'
                ? 'Drag a box on the map.'
                : fogBrush === 'brush'
                  ? 'Paint by dragging on the map.'
                  : fogBrush === 'room'
                    ? hasWalls(map.vtt)
                      ? 'Click inside a room: everything in sight from that spot is revealed, up to the walls and closed doors.'
                      : 'Click a spot: this map has no walls yet, so it reveals everything (draw walls with W).'
                    : 'Click corners; Enter, double-click or the first point closes it.'}{' '}
              Hold <kbd className="font-mono">Alt</kbd> to {fogMode === 'reveal' ? 'hide' : 'reveal'} instead. Players see the fog as solid black.
            </p>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" disabled={revealedAll} onClick={() => setFog(map.id, [wholeMap('reveal', map.width, map.height)])}>
                Reveal all
              </Button>
              <Button variant="secondary" size="sm" disabled={state.fog.length === 0} onClick={() => setFog(map.id, [])}>
                Cover all
              </Button>
            </div>
            <Button variant="ghost" size="sm" disabled={!canUndo} onClick={() => undoFog(map.id)}>
              <Undo2 /> Undo <span className="text-muted-foreground">Ctrl+Z</span>
            </Button>
          </>
        )}
      </div>
    </FloatingPanel>
  )
}
