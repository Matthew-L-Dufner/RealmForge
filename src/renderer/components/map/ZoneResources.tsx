import { Pickaxe, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { ZoneResource } from '@shared/professions'
import { tierOf } from '../../lib/gathering'
import { useActiveRules } from '../../stores/houseRulesStore'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Input, Label, NativeSelect } from '../ui/input'

/** The resources a zone holds, with their profession and tier (from the gathering house rule). */
export function ZoneResources({ resources, onChange }: { resources: ZoneResource[]; onChange(r: ZoneResource[]): void }) {
  const rules = useActiveRules()
  const setPage = useUi((s) => s.setPage)
  const tiers = rules.gathering?.tiers ?? []
  const professions = (rules.professions?.professions ?? []).filter((p) => p.kind === 'gathering').map((p) => p.name)
  const set = (i: number, patch: Partial<ZoneResource>) => onChange(resources.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const cols = 'grid grid-cols-[1.4fr_1fr_1fr_4.2rem_auto] items-center gap-1.5'

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background/40 p-3" data-testid="zone-resources">
      <Label className="flex items-center gap-1.5">
        <Pickaxe className="size-3.5" /> Gathering resources
      </Label>
      {resources.length > 0 && (
        <div className={`${cols} px-0.5 text-[10px] uppercase tracking-wide text-muted-foreground`}>
          <span>Resource</span>
          <span>Profession</span>
          <span>Tier</span>
          <span title="Days until finds stop counting; empty = the rule's">Respawn</span>
          <span />
        </div>
      )}
      {resources.map((r, i) => {
        const tier = rules.gathering ? tierOf(rules.gathering, r.tier) : null
        return (
          <div key={i} className={cols} data-testid="zone-resource-row">
            <Input value={r.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Glimmersteel ore" aria-label={`Resource ${i + 1}`} className="h-8" />
            <ProfessionInput value={r.profession} options={professions} label={`Profession for ${r.name || 'resource'}`} onChange={(profession) => set(i, { profession })} />
            <NativeSelect value={tier?.id ?? r.tier} onChange={(e) => set(i, { tier: e.target.value })} aria-label={`Tier of ${r.name || 'resource'}`} className="h-8 text-xs">
              {!tier && <option value={r.tier}>{r.tier ? `${r.tier} (unknown)` : '— Tier —'}</option>}
              {tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (DC {t.dc})
                </option>
              ))}
            </NativeSelect>
            <Input
              type="number"
              min={0}
              value={r.respawnDays ?? ''}
              placeholder={rules.gathering?.respawnDays === null ? 'never' : String(rules.gathering?.respawnDays ?? '')}
              onChange={(e) => set(i, { respawnDays: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })}
              aria-label={`Respawn days for ${r.name || 'resource'}`}
              className="h-8"
            />
            <Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.name || 'resource'}`} onClick={() => onChange(resources.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
          </div>
        )
      })}
      <Button
        size="sm"
        variant="outline"
        className="self-start"
        onClick={() => onChange([...resources, { name: '', profession: professions[0] ?? '', tier: tiers[0]?.id ?? '', respawnDays: null }])}
      >
        <Plus /> Add resource
      </Button>
      {rules.gathering ? (
        <p className="text-[11px] text-muted-foreground">The Gathering screen finds these where the party token stands.</p>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          Tiers come from the Gathering house rule.{' '}
          <button className="cursor-pointer text-primary underline-offset-2 hover:underline" onClick={() => setPage('rules')}>
            House Rules
          </button>
        </p>
      )}
    </div>
  )
}

/** A profession from the rule's list, or one typed in. */
function ProfessionInput({ value, options, label, onChange }: { value: string; options: string[]; label: string; onChange(v: string): void }) {
  const known = options.some((o) => o.toLowerCase() === value.toLowerCase())
  const [typing, setTyping] = useState(!known && value !== '')
  if (typing || options.length === 0)
    return <Input value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => setTyping(!options.some((o) => o.toLowerCase() === value.toLowerCase()) && value !== '')} placeholder="Mining" aria-label={label} className="h-8" />
  return (
    <NativeSelect
      value={options.find((o) => o.toLowerCase() === value.toLowerCase()) ?? ''}
      onChange={(e) => (e.target.value === '\u0000other' ? setTyping(true) : onChange(e.target.value))}
      aria-label={label}
      className="h-8 text-xs"
    >
      {!known && <option value="">—</option>}
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
      <option value={'\u0000other'}>Other…</option>
    </NativeSelect>
  )
}
