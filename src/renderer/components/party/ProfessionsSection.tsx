import { GraduationCap, Plus, TriangleAlert, X } from 'lucide-react'
import { useState } from 'react'
import type { CharacterRecord } from '@shared/domain'
import type { ActiveRules } from '@shared/houseRules'
import type { PcSheet } from '@shared/pcSheet'
import { newCharacterProfession, professionDef, rankOf, type CharacterProfession, type ProfessionsParams } from '@shared/professions'
import { fmtMod } from '../../lib/dnd'
import { gathererBonus } from '../../lib/gathering'
import { useUi } from '../../stores/uiStore'
import { Button } from '../ui/button'
import { Input, NativeSelect } from '../ui/input'
import { Switch } from '../ui/switch'

const int = (v: string, fallback = 0) => {
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : fallback
}

/** A character's professions: rank and title from XP and breakthroughs, gear, book learning, other bonus. */
export function ProfessionsSection({ pc, rules, setSheet }: { pc: CharacterRecord; rules: ActiveRules; setSheet(s: Partial<PcSheet>): void }) {
  const profRules = rules.professions
  const list = pc.sheet.professions
  const setList = (professions: CharacterProfession[]) => setSheet({ professions })
  const setAt = (i: number, patch: Partial<CharacterProfession>) => setList(list.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  const [adding, setAdding] = useState('')
  const setPage = useUi((s) => s.setPage)
  const available = (profRules?.professions ?? []).filter((d) => !list.some((p) => p.name.toLowerCase() === d.name.toLowerCase()))

  const add = (name: string) => {
    const n = name.trim()
    if (!n || list.some((p) => p.name.toLowerCase() === n.toLowerCase())) return
    setList([...list, newCharacterProfession(n, profRules)])
    setAdding('')
  }

  return (
    <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-background/30 p-3" aria-label="Professions" data-testid="professions-section">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-primary [&_svg]:size-4">
          <GraduationCap />
        </span>
        <h3 className="flex-1 font-display text-sm font-semibold">Professions</h3>
        {available.length > 0 ? (
          <NativeSelect value="" onChange={(e) => add(e.target.value)} aria-label="Add a profession" className="h-7 w-44 text-xs">
            <option value="">Add a profession…</option>
            {available.map((d) => (
              <option key={d.name} value={d.name}>
                {d.name} ({d.kind})
              </option>
            ))}
          </NativeSelect>
        ) : (
          <div className="flex items-center gap-1">
            <Input value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add(adding)} placeholder="Profession" aria-label="New profession" className="h-7 w-32 text-xs" />
            <Button size="icon-sm" variant="ghost" aria-label="Add profession" onClick={() => add(adding)} disabled={!adding.trim()}>
              <Plus />
            </Button>
          </div>
        )}
      </div>
      {!profRules && (
        <p className="text-[11px] text-muted-foreground">
          Ranks, titles and gear come from the Professions house rule, which is off in this campaign.{' '}
          <button className="cursor-pointer text-primary underline-offset-2 hover:underline" onClick={() => setPage('rules')}>
            House Rules
          </button>
        </p>
      )}
      {list.length === 0 && <p className="text-xs text-muted-foreground">No professions yet.</p>}
      {list.map((p, i) => (
        <ProfessionRow key={p.name} prof={p} rules={profRules} onChange={(patch) => setAt(i, patch)} onRemove={() => setList(list.filter((_, j) => j !== i))} />
      ))}
    </section>
  )
}

function ProfessionRow({ prof, rules, onChange, onRemove }: { prof: CharacterProfession; rules: ProfessionsParams | null; onChange(p: Partial<CharacterProfession>): void; onRemove(): void }) {
  const info = rules ? rankOf(prof, rules) : null
  const bonus = rules ? gathererBonus(prof, rules) : null
  const def = rules ? professionDef(rules, prof.name) : null
  const prevXp = info && rules ? (rules.ranks[info.rank]?.xp ?? 0) : 0
  const pct = info?.nextXp ? Math.min(100, Math.max(0, ((prof.xp - prevXp) / Math.max(1, info.nextXp - prevXp)) * 100)) : 100
  const gated = rules ? rules.ranks.map((r, n) => ({ ...r, n })).filter((r) => r.gate && r.n > 0) : []
  const fieldNeeded = rules?.bookStart ? rules.bookStart.fieldHours * 60 : 0

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-background/40 p-2.5" data-testid="profession-entry">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{prof.name}</span>
        {def && <span className="rounded bg-card px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{def.kind}</span>}
        {rules && !def && <span className="text-[11px] text-amber-300">Not in the rule’s list</span>}
        <span className="flex-1" />
        {info && (
          <span className="text-sm" data-testid="profession-rank">
            Rank {info.rank} · <span className="text-primary">{info.title}</span>
          </span>
        )}
        {bonus && (
          <span className="rounded bg-card px-1.5 py-0.5 font-mono text-xs" title={bonus.parts.map((x) => `${x.label} ${fmtMod(x.value)}`).join(', ')}>
            {fmtMod(bonus.gather)}
          </span>
        )}
        <Button size="icon-sm" variant="ghost" aria-label={`Remove ${prof.name}`} onClick={onRemove}>
          <X />
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">XP</span>
          <Input type="number" min={0} value={prof.xp} onChange={(e) => onChange({ xp: Math.max(0, int(e.target.value)) })} aria-label={`${prof.name} XP`} className="h-8 w-24" />
        </label>
        {info && (
          <div className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">{info.nextXp === null ? 'Top rank' : `${prof.xp.toLocaleString('en-US')} / ${info.nextXp.toLocaleString('en-US')} to rank ${info.rank + 1}`}</span>
            <div className="h-1.5 overflow-hidden rounded-full bg-card">
              <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
        {rules && rules.gear.length > 0 && (
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">Gear</span>
            <NativeSelect value={prof.gear ?? ''} onChange={(e) => onChange({ gear: e.target.value || null })} aria-label={`${prof.name} gear`} className="h-8 text-xs">
              <option value="">None</option>
              {rules.gear.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({fmtMod(g.bonus)}
                  {g.minRank > 0 ? `, rank ${g.minRank}+` : ''})
                </option>
              ))}
            </NativeSelect>
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">Other bonus</span>
          <Input type="number" value={prof.bonus} onChange={(e) => onChange({ bonus: int(e.target.value) })} aria-label={`${prof.name} other bonus`} className="h-8 w-16" />
        </label>
      </div>

      {info?.gearTooHigh && (
        <p className="flex items-center gap-1.5 text-[11px] text-amber-300">
          <TriangleAlert className="size-3" /> {info.gear?.name} needs rank {info.gear?.minRank}: no bonus yet
        </p>
      )}
      {info?.waitingForBreakthrough !== null && info?.waitingForBreakthrough !== undefined && (
        <p className="flex items-center gap-1.5 text-[11px] text-amber-300" data-testid="breakthrough-needed">
          <TriangleAlert className="size-3" /> Enough XP for rank {info.waitingForBreakthrough} ({rules?.ranks[info.waitingForBreakthrough]?.title}): it needs a breakthrough
        </p>
      )}
      {gated.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-muted-foreground">Breakthroughs</span>
          {gated.map((r) => {
            const on = prof.unlocked.includes(r.n)
            return (
              <label key={r.n} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={on}
                  aria-label={`${prof.name} breakthrough to rank ${r.n}`}
                  onChange={() => onChange({ unlocked: on ? prof.unlocked.filter((x) => x !== r.n) : [...prof.unlocked, r.n].sort((a, b) => a - b) })}
                />
                {r.title} (rank {r.n})
              </label>
            )
          })}
        </div>
      )}
      {rules?.bookStart && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2">
            <Switch checked={prof.bookOnly} onCheckedChange={(bookOnly) => onChange({ bookOnly })} aria-label={`${prof.name} learned from a book`} />
            Learned from a book
          </label>
          {prof.bookOnly && (
            <span className={info?.bookPenalty ? 'text-amber-300' : 'text-muted-foreground'}>
              Fieldwork {(prof.fieldMinutes / 60).toFixed(1)} / {rules.bookStart.fieldHours} h
              {info?.bookPenalty ? ` · −${info.bookPenalty} until then` : ' · done'}
            </span>
          )}
          {prof.bookOnly && prof.fieldMinutes < fieldNeeded && (
            <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => onChange({ fieldMinutes: fieldNeeded })}>
              Mark done
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
