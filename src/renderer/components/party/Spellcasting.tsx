import { Brain, ChevronDown, Plus, RotateCcw, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { spellLevelLabel, type SrdSpell } from '@shared/compendium'
import type { CharacterRecord } from '@shared/domain'
import { castableLevels, hasSpellcasting, ordinal, restSpellcasting, SPELL_LEVELS, spellRulesFor, withAutoSlots, type CharacterSpell, type Spellcasting } from '@shared/spellcasting'
import { cn } from '../../lib/utils'
import { homebrewSpell, homebrewSpellRef } from '@shared/homebrew'
import type { WikiPageRecord } from '@shared/domain'
import { useParty, useWiki } from '../../stores/codexStores'
import { characterSpellFromPage, currentHomebrewCasters, spellTarget } from '../../stores/homebrewStore'
import { addSpellToCharacter, castCharacterSpell, characterSpellFrom, endConcentration, setSpellcasting } from '../../stores/compendiumActions'
import { useCompendium } from '../../stores/compendiumStore'
import { openEntity, SPELL_COLOR, useCampaignEdition } from '../../stores/entityIndex'
import { useUi } from '../../stores/uiStore'
import { useActiveCampaign } from '../../stores/worldStore'
import { matchesQuery } from '../../lib/entities'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Switch } from '../ui/switch'

/** Clickable pips: filled = unspent. Clicking a filled pip spends down to it, an empty one restores up to it. */
function Pips({ max, used, onUsed, label, size = 'sm' }: { max: number; used: number; onUsed(used: number): void; label: string; size?: 'sm' | 'md' }) {
  const left = max - used
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={`${label}: ${left} of ${max} left`}>
      {Array.from({ length: max }, (_, i) => (
        <button
          key={i}
          aria-label={`${label} slot ${i + 1}${i < left ? '' : ' (spent)'}`}
          onClick={() => onUsed(max - (i < left ? i : i + 1))}
          className={cn(
            'cursor-pointer rounded-full border transition-colors',
            size === 'md' ? 'size-4' : 'size-3',
            i < left ? 'border-[#c084fc] bg-[#c084fc]' : 'border-muted-foreground/50 bg-transparent hover:border-[#c084fc]'
          )}
        />
      ))}
    </div>
  )
}

/** Concentration chip (with an end button), or nothing. */
export function ConcentrationChip({ pc, className }: { pc: CharacterRecord; className?: string }) {
  const c = pc.spellcasting.concentration
  if (!c) return null
  return (
    <span className={cn('flex min-w-0 items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary', className)} title="Concentrating">
      <Brain className="size-3 shrink-0" />
      {spellTarget(c.ref) ? (
        <button onClick={() => openEntity(spellTarget(c.ref)!)} className="min-w-0 cursor-pointer truncate hover:underline">
          {c.name || 'Concentrating'}
        </button>
      ) : (
        <span className="truncate">{c.name || 'Concentrating'}</span>
      )}
      <button aria-label={`End ${pc.name}'s concentration`} title="End concentration" onClick={() => endConcentration(pc)} className="cursor-pointer">
        <X className="size-3" />
      </button>
    </span>
  )
}

/** Spell slot pips and concentration for a party card (nothing for non-casters). */
export function SpellSlotsSummary({ pc }: { pc: CharacterRecord }) {
  const sc = pc.spellcasting
  if (!hasSpellcasting(sc)) return null
  const levels = SPELL_LEVELS.filter((l) => sc.slots[l - 1]! > 0)
  const set = (next: Spellcasting) => setSpellcasting(pc, next)
  return (
    <div className="flex flex-col gap-1.5" aria-label="Spell slots">
      {(levels.length > 0 || sc.pact) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Sparkles className="size-3.5 shrink-0" style={{ color: SPELL_COLOR }} aria-hidden />
          {levels.map((l) => (
            <span key={l} className="flex items-center gap-1" title={`${ordinal(l)}-level slots`}>
              <span className="text-[10px] font-semibold tabular-nums text-muted-foreground">{l}</span>
              <Pips max={sc.slots[l - 1]!} used={sc.used[l - 1]!} label={`${ordinal(l)}-level`} onUsed={(u) => set({ ...sc, used: sc.used.map((x, i) => (i === l - 1 ? u : x)) })} />
            </span>
          ))}
          {sc.pact && (
            <span className="flex items-center gap-1" title={`Pact Magic: level ${sc.pact.level} slots (back on a short rest)`}>
              <span className="text-[10px] font-semibold text-muted-foreground">P{sc.pact.level}</span>
              <Pips max={sc.pact.max} used={sc.pact.used} label="Pact" onUsed={(u) => set({ ...sc, pact: { ...sc.pact!, used: u } })} />
            </span>
          )}
        </div>
      )}
      <ConcentrationChip pc={pc} className="self-start" />
    </div>
  )
}

function CastMenu({ pc, spell }: { pc: CharacterRecord; spell: CharacterSpell }) {
  if (spell.level === 0) {
    return (
      <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => castCharacterSpell(pc, spell, null)}>
        Cast
      </Button>
    )
  }
  const options = castableLevels(pc.spellcasting, spell.level)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="ghost" className="h-7 px-2" aria-label={`Cast ${spell.name}`}>
          Cast <ChevronDown className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel>Cast {spell.name} with…</DropdownMenuLabel>
        {options.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">No slot of level {spell.level}+ left</div>}
        {options.map((o) => {
          const left = o.pact ? pc.spellcasting.pact!.max - pc.spellcasting.pact!.used : pc.spellcasting.slots[o.level - 1]! - pc.spellcasting.used[o.level - 1]!
          return (
            <DropdownMenuItem key={`${o.pact}-${o.level}`} onSelect={() => castCharacterSpell(pc, spell, o)}>
              {o.pact ? `Pact slot (level ${o.level})` : `${ordinal(o.level)}-level slot`}
              <span className="ml-auto pl-3 text-[11px] text-muted-foreground">{left} left</span>
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => castCharacterSpell(pc, spell, null)}>Without a slot (ritual, item, feature)</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const homebrewLevelLabel = (level: number) => (level === 0 ? 'Cantrip' : `${ordinal(level)} level`)

type SpellHit = { key: string; name: string; has: boolean; concentration: boolean; page?: WikiPageRecord; srd?: SrdSpell }

function AddSpell({ pc }: { pc: CharacterRecord }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const edition = useCampaignEdition()
  const compendium = useCompendium((s) => s.data[edition])
  useEffect(() => {
    if (!compendium) void useCompendium.getState().load(edition)
  }, [compendium, edition])
  const pages = useWiki((s) => s.items)
  const hits = useMemo((): SpellHit[] => {
    const q = query.trim()
    if (!q) return []
    const has = new Set(pc.spellcasting.spells.map((s) => s.ref))
    const lower = q.toLowerCase()
    const rank = (a: SpellHit, b: SpellHit) => Number(!a.name.toLowerCase().startsWith(lower)) - Number(!b.name.toLowerCase().startsWith(lower)) || a.name.localeCompare(b.name)
    // The world's homebrew spells first, then the SRD.
    const own: SpellHit[] = pages
      .filter((p) => p.type === 'spell' && p.title.trim() && matchesQuery(p.title, q))
      .map((page) => ({ key: page.id, name: page.title.trim(), page, has: has.has(homebrewSpellRef(page.id)), concentration: homebrewSpell(page).concentration }))
      .sort(rank)
      .slice(0, 5)
    const srd: SpellHit[] = (compendium?.spells ?? [])
      .filter((s) => matchesQuery(s.name, q))
      .map((s) => ({ key: s.slug, name: s.name, srd: s, has: has.has(`spell:${edition}:${s.slug}`), concentration: s.concentration }))
      .sort(rank)
      .slice(0, 8 - own.length)
    return [...own, ...srd]
  }, [query, compendium, pages, pc.spellcasting.spells, edition])
  const homebrew = query.trim() && !hits.some((h) => h.name.toLowerCase() === query.trim().toLowerCase())
  const spellOf = (h: SpellHit): CharacterSpell => (h.page ? characterSpellFromPage(h.page) : characterSpellFrom(edition, h.srd!))

  const add = (spell: CharacterSpell) => {
    if (addSpellToCharacter(pc, spell)) setQuery('')
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-md border border-input bg-background/60 px-2">
        <Plus className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const first = hits.find((h) => !h.has)
              if (first) add(spellOf(first))
              else if (homebrew) add({ ref: null, name: query.trim(), level: 1, prepared: true, concentration: false })
            } else if (e.key === 'Escape') setQuery('')
          }}
          placeholder={`Add a spell (SRD ${edition})…`}
          aria-label="Add a spell"
          className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      {open && (hits.length > 0 || homebrew) && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-border bg-popover py-1 shadow-lg" role="listbox">
          {hits.map((h) => (
            <button
              key={h.key}
              disabled={h.has}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(spellOf(h))}
              className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent disabled:cursor-default disabled:opacity-50"
            >
              <span className="flex-1 truncate">{h.name}</span>
              {h.page && <span className="rounded bg-secondary px-1 text-[10px] text-muted-foreground">Homebrew</span>}
              {h.concentration && <Brain className="size-3 text-primary/70" aria-label="Concentration" />}
              <span className="text-[11px] text-muted-foreground">{h.has ? 'known' : h.srd ? spellLevelLabel(h.srd, edition) : homebrewLevelLabel(homebrewSpell(h.page!).level)}</span>
            </button>
          ))}
          {homebrew && (
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add({ ref: null, name: query.trim(), level: 1, prepared: true, concentration: false })}
              className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent"
            >
              <Plus className="size-3.5" /> Add “{query.trim()}” by name (no page)
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** Spellcasting section of the character editor: slots (auto from the class or by hand), concentration and the spell list. */
export function SpellcastingEditor({ pc, compact }: { pc: CharacterRecord; compact: boolean }) {
  const update = useParty((s) => s.update)
  const rules = spellRulesFor(useActiveCampaign()?.rules)
  const sc = pc.spellcasting
  const set = (next: Spellcasting, immediate = true) => update(pc.id, { spellcasting: next }, immediate)
  const setSpell = (i: number, patch: Partial<CharacterSpell>) => set({ ...sc, spells: sc.spells.map((s, j) => (j === i ? { ...s, ...patch } : s)) }, false)
  // 3.5e: spells per day are always set by hand.
  const auto = sc.autoSlots && rules !== '3.5e'
  const levels = auto ? SPELL_LEVELS.filter((l) => sc.slots[l - 1]! > 0) : [...SPELL_LEVELS]
  const groups = useMemo(() => {
    const by = new Map<number, { spell: CharacterSpell; index: number }[]>()
    sc.spells.forEach((spell, index) => by.set(spell.level, [...(by.get(spell.level) ?? []), { spell, index }]))
    return [...by.entries()].sort(([a], [b]) => a - b)
  }, [sc.spells])
  const prepared = sc.spells.filter((s) => s.level > 0 && s.prepared).length

  const rest = (kind: 'short' | 'long') => {
    set(restSpellcasting(sc, kind))
    useUi.getState().toast(kind === 'long' ? `${pc.name}: spell slots restored, concentration ended` : `${pc.name}: pact slots restored`, 'success')
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-background/30 p-3" aria-label="Spellcasting">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-4" style={{ color: SPELL_COLOR }} />
        <h3 className="flex-1 font-display text-sm font-semibold">Spellcasting</h3>
        {rules === '3.5e' ? (
          <span className="text-xs text-muted-foreground" title="Spells per day depend on class tables and bonus spells: set them by hand">
            3.5e: spells per day by hand
          </span>
        ) : (
          <label className="flex items-center gap-2 text-xs text-muted-foreground" title={`Slots follow the class levels (${rules} rules); turn off to set them by hand`}>
            Slots from class
            <Switch
              checked={sc.autoSlots}
              onCheckedChange={(autoSlots) => set(autoSlots ? withAutoSlots({ ...sc, autoSlots }, pc.classes, pc.level, rules, currentHomebrewCasters()) : { ...sc, autoSlots })}
              aria-label="Spell slots from class"
            />
          </label>
        )}
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => rest('short')} disabled={!sc.pact} title="Short rest: pact slots back">
          <RotateCcw /> Short
        </Button>
        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => rest('long')} title="Long rest: every slot back, concentration ends">
          <RotateCcw /> Long
        </Button>
      </div>

      {levels.length === 0 && !sc.pact ? (
        <p className="text-xs text-muted-foreground">
          No spell slots{auto ? ` for “${pc.classes || `level ${pc.level}`}”` : ''}. {auto ? 'Write classes with levels, such as “Wizard 5” or “Paladin 4 / Warlock 2”, or set the slots by hand.' : ''}
        </p>
      ) : (
        <div className={cn('grid gap-x-4 gap-y-2', compact ? 'grid-cols-1' : 'grid-cols-2')}>
          {levels.map((l) => (
            <div key={l} className="flex items-center gap-2">
              <span className="w-16 shrink-0 text-xs text-muted-foreground">{ordinal(l)} level</span>
              {!auto && (
                <input
                  type="number"
                  min={0}
                  max={9}
                  value={sc.slots[l - 1]}
                  aria-label={`${ordinal(l)}-level slots`}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(9, Number(e.target.value) || 0))
                    set({ ...sc, slots: sc.slots.map((x, i) => (i === l - 1 ? n : x)), used: sc.used.map((u, i) => (i === l - 1 ? Math.min(u, n) : u)) })
                  }}
                  className="h-7 w-11 rounded-md border border-input bg-background/60 text-center text-xs tabular-nums outline-none focus:border-ring"
                />
              )}
              <Pips size="md" max={sc.slots[l - 1]!} used={sc.used[l - 1]!} label={`${ordinal(l)}-level`} onUsed={(u) => set({ ...sc, used: sc.used.map((x, i) => (i === l - 1 ? u : x)) })} />
            </div>
          ))}
          {sc.pact && (
            <div className="flex items-center gap-2" title="Warlock Pact Magic: back on a short rest">
              <span className="w-16 shrink-0 text-xs text-muted-foreground">Pact ({ordinal(sc.pact.level)})</span>
              <Pips size="md" max={sc.pact.max} used={sc.pact.used} label="Pact" onUsed={(u) => set({ ...sc, pact: { ...sc.pact!, used: u } })} />
            </div>
          )}
        </div>
      )}
      {!auto && rules !== '3.5e' && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          Pact slots
          <input
            type="number"
            min={0}
            max={9}
            value={sc.pact?.max ?? 0}
            aria-label="Pact slots"
            onChange={(e) => {
              const max = Math.max(0, Math.min(9, Number(e.target.value) || 0))
              set({ ...sc, pact: max ? { level: sc.pact?.level ?? 1, max, used: Math.min(sc.pact?.used ?? 0, max) } : null })
            }}
            className="h-7 w-11 rounded-md border border-input bg-background/60 text-center tabular-nums outline-none focus:border-ring"
          />
          of level
          <input
            type="number"
            min={1}
            max={9}
            value={sc.pact?.level ?? 1}
            disabled={!sc.pact}
            aria-label="Pact slot level"
            onChange={(e) => sc.pact && set({ ...sc, pact: { ...sc.pact, level: Math.max(1, Math.min(9, Number(e.target.value) || 1)) } })}
            className="h-7 w-11 rounded-md border border-input bg-background/60 text-center tabular-nums outline-none focus:border-ring disabled:opacity-50"
          />
        </div>
      )}

      <div className="flex items-center gap-2">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Concentration</span>
        {sc.concentration ? <ConcentrationChip pc={pc} /> : <span className="text-xs text-muted-foreground">none</span>}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
          <span className="flex-1">Spells ({sc.spells.length})</span>
          {prepared > 0 && <span className="normal-case tracking-normal">{prepared} prepared</span>}
        </div>
        {groups.map(([level, rows]) => (
          <div key={level} className="flex flex-col">
            <div className="pb-0.5 pt-1.5 text-[11px] font-medium text-muted-foreground">{level === 0 ? 'Cantrips' : `${ordinal(level)} level`}</div>
            {rows.map(({ spell, index }) => (
              <div key={`${spell.ref ?? spell.name}-${index}`} className="group flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-accent/50">
                {spell.level > 0 ? (
                  <input
                    type="checkbox"
                    checked={spell.prepared}
                    onChange={(e) => setSpell(index, { prepared: e.target.checked })}
                    aria-label={`${spell.name} prepared`}
                    title="Prepared"
                    className="size-3.5 cursor-pointer accent-[#c084fc]"
                  />
                ) : (
                  <span className="size-3.5" />
                )}
                {spellTarget(spell.ref) ? (
                  <button onClick={() => openEntity(spellTarget(spell.ref)!)} title={spell.ref?.startsWith('wiki:') ? 'Homebrew spell: open its page' : undefined} className={cn('min-w-0 flex-1 cursor-pointer truncate text-left text-sm hover:text-primary', spell.level > 0 && !spell.prepared && 'text-muted-foreground')}>
                    {spell.name}
                  </button>
                ) : (
                  <span className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className={cn('truncate text-sm', spell.level > 0 && !spell.prepared && 'text-muted-foreground')}>{spell.name}</span>
                    <input
                      type="number"
                      min={0}
                      max={9}
                      value={spell.level}
                      onChange={(e) => setSpell(index, { level: Math.max(0, Math.min(9, Number(e.target.value) || 0)) })}
                      aria-label={`${spell.name} level`}
                      title="Spell level (homebrew)"
                      className="h-6 w-9 rounded border border-input bg-transparent text-center text-[11px] tabular-nums outline-none"
                    />
                  </span>
                )}
                <button
                  onClick={() => setSpell(index, { concentration: !spell.concentration })}
                  aria-pressed={spell.concentration}
                  aria-label={`${spell.name} needs concentration`}
                  title={spell.concentration ? 'Concentration' : 'No concentration'}
                  disabled={!!spell.ref}
                  className={cn('grid size-6 place-items-center rounded', spell.concentration ? 'text-primary' : 'text-muted-foreground/30', !spell.ref && 'cursor-pointer hover:bg-accent')}
                >
                  <Brain className="size-3.5" />
                </button>
                <CastMenu pc={pc} spell={spell} />
                <button
                  aria-label={`Remove ${spell.name}`}
                  onClick={() => set({ ...sc, spells: sc.spells.filter((_, j) => j !== index) })}
                  className="cursor-pointer text-muted-foreground opacity-0 hover:text-foreground group-hover:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        ))}
        <AddSpell pc={pc} />
      </div>
    </section>
  )
}
