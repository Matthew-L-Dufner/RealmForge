import { useState } from 'react'
import { Input, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

/** Small labelled fields shared by the house rule settings editors. */

/* ------------------------------ small fields ----------------------------- */

export function Num({ label, value, onChange, min, max, step = 1, blank, hint }: { label: string; value: number | null; onChange(v: number | null): void; min?: number; max?: number; step?: number; blank?: string; hint?: string }) {
  const [text, setText] = useState(value === null ? '' : String(value))
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input
        type="number"
        value={text}
        min={min}
        max={max}
        step={step}
        placeholder={blank}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value)
          if (e.target.value === '' && blank !== undefined) return onChange(null)
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(v)
        }}
        className="h-8"
      />
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  )
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-md bg-background/40 px-2 py-1.5 text-sm">
      <span>{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  )
}

export function Text({ label, value, onChange, placeholder }: { label: string; value: string; onChange(v: string): void; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className="h-8" />
    </label>
  )
}

export function Choice<T extends string>({ label, value, options, labels, onChange }: { label: string; value: T; options: readonly T[]; labels: Record<T, string>; onChange(v: T): void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <NativeSelect value={value} aria-label={label} onChange={(e) => onChange(e.target.value as T)} className="h-8 text-sm">
        {options.map((o) => (
          <option key={o} value={o}>
            {labels[o]}
          </option>
        ))}
      </NativeSelect>
    </label>
  )
}

/** Comma-separated levels ("4, 8, 12"). */
export function Levels({ label, value, onChange }: { label: string; value: number[]; onChange(v: number[]): void }) {
  const [text, setText] = useState(value.join(', '))
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input
        value={text}
        aria-label={label}
        onChange={(e) => {
          setText(e.target.value)
          const nums = e.target.value
            .split(/[,\s]+/)
            .map((x) => Number(x))
            .filter((x) => Number.isInteger(x) && x >= 1 && x <= 30)
          onChange(nums)
        }}
        className="h-8"
      />
    </label>
  )
}

export const grid = 'grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3'
