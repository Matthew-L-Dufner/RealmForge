import { Grid3x3 } from 'lucide-react'
import type { GridType, MapRecord } from '@shared/domain'
import { cn } from '../../lib/utils'
import { useMaps } from '../../stores/mapStore'
import { useActiveRules } from '../../stores/houseRulesStore'
import { Button } from '../ui/button'
import { Input, Label } from '../ui/input'
import { Switch } from '../ui/switch'
import { FloatingPanel } from './FloatingPanel'

const GRID_TYPES: { id: GridType; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'square', label: 'Square' },
  { id: 'hex', label: 'Hex' }
]

function NumberField({
  label,
  value,
  onChange,
  step = 1,
  min
}: {
  label: string
  value: number
  onChange(v: number): void
  step?: number
  min?: number
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label>{label}</Label>
      <Input
        type="number"
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : ''}
        step={step}
        min={min}
        onChange={(e) => {
          const v = parseFloat(e.target.value)
          if (Number.isFinite(v) && (min === undefined || v >= min)) onChange(v)
        }}
        className="h-8"
      />
    </div>
  )
}

export function GridSettingsPanel({ map, onClose, onCalibrate }: { map: MapRecord; onClose(): void; onCalibrate(): void }) {
  const updateMap = useMaps((s) => s.updateMap)
  const set = (patch: Parameters<typeof updateMap>[1]) => updateMap(map.id, patch)
  const travel = useActiveRules().travelScale
  const onTravelScale = !!travel && map.gridType === 'hex' && map.distanceUnit === 'mi' && Math.abs(map.distancePerCell - travel.milesPerHex) < 0.005

  return (
    <FloatingPanel id="grid" title="Grid & Scale" icon={<Grid3x3 className="size-4 shrink-0 text-primary" />} onClose={onClose} closeLabel="Close grid settings" testId="grid-panel">

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label htmlFor="grid-visible">Show grid</Label>
          <Switch id="grid-visible" checked={map.gridVisible} onCheckedChange={(v) => set({ gridVisible: v })} />
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-lg bg-background/60 p-1">
          {GRID_TYPES.map((t) => (
            <button
              key={t.id}
              onClick={() => set({ gridType: t.id, gridVisible: t.id !== 'none' ? true : map.gridVisible })}
              className={cn(
                'cursor-pointer rounded-md py-1 text-xs font-medium',
                map.gridType === t.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <NumberField label="Cell px" value={map.gridSize} min={4} step={0.5} onChange={(v) => set({ gridSize: v })} />
          <NumberField label="Offset X" value={map.gridOffsetX} step={0.5} onChange={(v) => set({ gridOffsetX: v })} />
          <NumberField label="Offset Y" value={map.gridOffsetY} step={0.5} onChange={(v) => set({ gridOffsetY: v })} />
        </div>

        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label>Opacity</Label>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={map.gridOpacity}
              onChange={(e) => set({ gridOpacity: parseFloat(e.target.value) })}
              className="accent-primary"
            />
          </div>
          <input
            type="color"
            value={map.gridColor}
            onChange={(e) => set({ gridColor: e.target.value })}
            className="h-8 w-10 cursor-pointer rounded border border-input bg-transparent"
            aria-label="Grid colour"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="Distance / cell"
            value={map.distancePerCell}
            min={0.01}
            step={0.5}
            onChange={(v) => set({ distancePerCell: v })}
          />
          <div className="flex flex-col gap-1">
            <Label>Unit</Label>
            <Input
              value={map.distanceUnit}
              onChange={(e) => set({ distanceUnit: e.target.value.slice(0, 12) })}
              list="distance-units"
              className="h-8"
            />
            <datalist id="distance-units">
              <option value="ft" />
              <option value="m" />
              <option value="mi" />
              <option value="km" />
            </datalist>
          </div>
        </div>

        {travel && (
          <Button
            variant={onTravelScale ? 'ghost' : 'outline'}
            size="sm"
            disabled={onTravelScale}
            onClick={() => set({ gridType: 'hex', gridVisible: true, distancePerCell: travel.milesPerHex, distanceUnit: 'mi' })}
            title="House rule: regional maps use this many miles per hex"
          >
            {onTravelScale ? `Travel scale: ${travel.milesPerHex} mi per hex` : `Use the travel scale (${travel.milesPerHex} mi per hex)`}
          </Button>
        )}

        <Button variant="secondary" size="sm" onClick={onCalibrate}>
          Calibrate scale with a line…
        </Button>
      </div>
    </FloatingPanel>
  )
}
