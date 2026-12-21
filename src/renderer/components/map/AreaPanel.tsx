import { Circle, Eye, EyeOff, Minus, Square, Target, Trash2, Triangle } from 'lucide-react'
import type { MapRecord } from '@shared/domain'
import { AREA_COLORS, AREA_LABEL, AREA_SHAPES, areaLabel, type AreaShape } from '../../lib/battleMap'
import { cn } from '../../lib/utils'
import { useBattle } from '../../stores/battleStore'
import { Button } from '../ui/button'
import { Input, Label } from '../ui/input'
import { Switch } from '../ui/switch'
import { FloatingPanel } from './FloatingPanel'

const SHAPE_ICON: Record<AreaShape, typeof Circle> = { circle: Circle, cone: Triangle, line: Minus, cube: Square }

/** Spell areas (S): pick a shape, then drag from the point of origin; list of the map's areas with show/hide for players. */
export function AreaPanel({ map, inCampaign, onClose }: { map: MapRecord; inCampaign: boolean; onClose(): void }) {
  const { areaShape, areaSize, lineWidth, color, showNew } = useBattle()
  const all = useBattle((s) => s.areas)
  const areas = all.filter((a) => a.mapId === map.id)
  const { setOptions, updateArea, removeArea, clearAreas } = useBattle.getState()

  return (
    <FloatingPanel id="areas" title="Spell Areas" icon={<Target className="size-4 shrink-0 text-primary" />} onClose={onClose} closeLabel="Close spell areas" testId="area-panel">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-background/60 p-1">
          {AREA_SHAPES.map((s) => {
            const Icon = SHAPE_ICON[s]
            return (
              <button
                key={s}
                onClick={() => setOptions({ areaShape: s })}
                aria-pressed={areaShape === s}
                className={cn(
                  'flex cursor-pointer flex-col items-center gap-0.5 rounded-md py-1 text-[11px] font-medium',
                  areaShape === s ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="size-3.5" /> {AREA_LABEL[s]}
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <label className="flex flex-1 items-center gap-1.5">
            {areaShape === 'circle' ? 'Radius' : areaShape === 'cube' ? 'Side' : 'Length'}
            <Input
              type="number"
              min={5}
              step={5}
              value={areaSize}
              onChange={(e) => setOptions({ areaSize: Math.max(1, Number(e.target.value) || 5) })}
              className="h-7 w-16 text-center"
              aria-label="Area size in feet"
            />
            ft
          </label>
          {areaShape === 'line' && (
            <label className="flex items-center gap-1.5">
              Width
              <Input
                type="number"
                min={5}
                step={5}
                value={lineWidth}
                onChange={(e) => setOptions({ lineWidth: Math.max(1, Number(e.target.value) || 5) })}
                className="h-7 w-14 text-center"
                aria-label="Line width in feet"
              />
            </label>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {AREA_COLORS.map((c) => (
            <button
              key={c}
              onClick={() => setOptions({ color: c })}
              aria-label={`Colour ${c}`}
              aria-pressed={color === c}
              className={cn('size-5 cursor-pointer rounded-full border-2', color === c ? 'border-foreground' : 'border-transparent')}
              style={{ background: c }}
            />
          ))}
        </div>
        <p className="text-[11px] leading-snug text-muted-foreground">
          Drag from the point of origin to aim and size it (5-ft steps), or click to drop one of the size above. Drag an area to move it; right-click one to remove it.
        </p>
        {inCampaign && (
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="area-show-new">Show new areas to players</Label>
            <Switch id="area-show-new" checked={showNew} onCheckedChange={(v) => setOptions({ showNew: v })} />
          </div>
        )}

        {areas.length > 0 && (
          <div className="flex flex-col gap-1 border-t border-border pt-2" data-testid="area-list">
            {areas.map((a) => {
              const Icon = SHAPE_ICON[a.shape]
              return (
                <div key={a.id} className="flex items-center gap-1.5" data-testid="area-row">
                  <Icon className="size-3.5 shrink-0" style={{ color: a.color }} />
                  <Input
                    value={a.label}
                    placeholder={areaLabel({ ...a, label: '' })}
                    onChange={(e) => updateArea(a.id, { label: e.target.value })}
                    className="h-7 min-w-0 flex-1 text-xs"
                    aria-label="Area label"
                  />
                  {inCampaign && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => updateArea(a.id, { shown: !a.shown })}
                      aria-pressed={a.shown}
                      aria-label={a.shown ? 'Hide from players' : 'Show to players'}
                      title={a.shown ? 'Players see it (click to hide)' : 'Only you see it (click to show players)'}
                    >
                      {a.shown ? <Eye className="text-primary" /> : <EyeOff />}
                    </Button>
                  )}
                  <Button size="icon-sm" variant="ghost" onClick={() => removeArea(a.id)} aria-label="Remove area">
                    <Trash2 />
                  </Button>
                </div>
              )
            })}
            <Button size="sm" variant="ghost" className="self-end text-xs" onClick={() => clearAreas(map.id)}>
              Clear all
            </Button>
          </div>
        )}
      </div>
    </FloatingPanel>
  )
}
