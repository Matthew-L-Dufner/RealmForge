import { BookMarked, Brain, ExternalLink, Gem, HandCoins, Sparkles, UserPlus, WandSparkles } from 'lucide-react'
import { compendiumId, parseCompendiumId, spellLevelLabel, type SrdEdition, type SrdMagicItem, type SrdSpell } from '@shared/compendium'
import { itemValueGp } from '../../lib/compendium'
import { cn } from '../../lib/utils'
import { useParty, useWiki } from '../../stores/codexStores'
import { addItemToLoot, addSpellToCharacter, characterSpellFrom } from '../../stores/compendiumActions'
import { useCompendium, useCompendiumEntry, type CompendiumEntry } from '../../stores/compendiumStore'
import { ITEM_COLOR, openEntity, openEntityPage, SPELL_COLOR } from '../../stores/entityIndex'
import { Backlinks } from '../codex/Backlinks'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { CompendiumText } from './CompendiumText'
import { useMemo } from 'react'
import { renameDeep } from '../../lib/houseRules'
import { useWorld } from '../../stores/worldStore'
import { useActiveRules } from '../../stores/houseRulesStore'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md bg-background/40 px-2.5 py-1.5">
      <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="text-sm">{value || '—'}</span>
    </div>
  )
}

function SrdBadge({ edition }: { edition: SrdEdition }) {
  return (
    <span
      className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
      title={`System Reference Document ${edition} (${edition === '3.5' ? 'Open Game Content, Open Game License v1.0a' : 'CC-BY-4.0'})`}
    >
      SRD {edition}
    </span>
  )
}

/** "Concentration, up to 1 minute" */
export function spellDuration(s: Pick<SrdSpell, 'duration' | 'concentration'>): string {
  if (!s.concentration || /concentration/i.test(s.duration)) return s.duration
  return `Concentration, ${s.duration.charAt(0).toLowerCase()}${s.duration.slice(1)}`
}

function SpellView({ edition, spell, compact }: { edition: SrdEdition; spell: SrdSpell; compact: boolean }) {
  // Characters and loot are the campaign's: working on the world alone has neither.
  const inCampaign = useWorld((s) => !!s.session?.activeCampaignId)
  const party = useParty((s) => s.items)
  const ref = compendiumId('spell', edition, spell.slug)
  const casters = party.filter((p) => !p.spellcasting.spells.some((s) => s.ref === ref))
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <WandSparkles className="size-5 shrink-0" style={{ color: SPELL_COLOR }} />
          <h2 className="min-w-0 flex-1 truncate font-display text-2xl font-semibold">{spell.name}</h2>
          <SrdBadge edition={edition} />
        </div>
        <p className="text-sm italic text-muted-foreground">
          {spellLevelLabel(spell, edition)}
          {spell.ritual && ' (ritual)'}
          {spell.classes.length > 0 && !spell.levelText && <span className="not-italic"> · {spell.classes.join(', ')}</span>}
        </p>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {spell.concentration && (
            <span className="flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] text-primary">
              <Brain className="size-3" /> Concentration
            </span>
          )}
          {spell.ritual && <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px]">Ritual</span>}
        </div>
      </header>

      <div className={cn('grid gap-2', compact ? 'grid-cols-2' : 'grid-cols-4')}>
        <Stat label="Casting time" value={spell.castingTime} />
        <Stat label="Range" value={spell.range} />
        <Stat label="Components" value={spell.components} />
        <Stat label="Duration" value={spellDuration(spell)} />
        {spell.target !== undefined && <Stat label={spell.targetLabel || 'Target'} value={spell.target} />}
        {spell.save !== undefined && <Stat label="Saving throw" value={spell.save} />}
        {spell.sr !== undefined && <Stat label="Spell resistance" value={spell.sr} />}
      </div>

      <CompendiumText text={spell.desc} label={spell.name} />
      {spell.higherLevel && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          <span className="font-semibold italic text-foreground">{edition === '5.2' ? 'Using a Higher-Level Spell Slot.' : 'At Higher Levels.'} </span>
          {spell.higherLevel}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {inCampaign && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={party.length === 0} title={party.length === 0 ? 'Add characters on the Party page first' : undefined}>
                <UserPlus /> Add to a character
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-44">
              <DropdownMenuLabel>Add {spell.name} to…</DropdownMenuLabel>
              {casters.length === 0 && <div className="px-2 py-1.5 text-xs text-muted-foreground">Every character has it</div>}
              {casters.map((pc) => (
                <DropdownMenuItem key={pc.id} onSelect={() => addSpellToCharacter(pc, characterSpellFrom(edition, spell))}>
                  {pc.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <span className="flex-1" />
        {compact && (
          <Button size="sm" variant="ghost" onClick={() => openEntityPage({ kind: 'compendium', id: ref })}>
            <ExternalLink /> Open in Compendium
          </Button>
        )}
      </div>
      <Backlinks entity={{ kind: 'compendium', id: ref }} />
    </div>
  )
}

function ItemView({ edition, item, compact }: { edition: SrdEdition; item: SrdMagicItem; compact: boolean }) {
  // Characters and loot are the campaign's: working on the world alone has neither.
  const inCampaign = useWorld((s) => !!s.session?.activeCampaignId)
  const party = useParty((s) => s.items)
  const page = useWiki((s) => s.items.find((p) => p.type === 'item' && p.title.trim().toLowerCase() === item.name.toLowerCase()))
  const data = useCompendium((s) => s.data[edition])
  const ref = compendiumId('item', edition, item.slug)
  const value = itemValueGp(item)
  const is35 = edition === '3.5'
  const variants = item.variants.map((slug) => data?.items.find((i) => i.slug === slug)).filter((v): v is SrdMagicItem => !!v)
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <Gem className="size-5 shrink-0" style={{ color: ITEM_COLOR }} />
          <h2 className="min-w-0 flex-1 truncate font-display text-2xl font-semibold">{item.name}</h2>
          <SrdBadge edition={edition} />
        </div>
        <p className="text-sm italic text-muted-foreground">
          {is35 ? (
            item.subtitle
          ) : (
            <>
              {item.category}, {item.rarity.toLowerCase() === 'varies' ? 'rarity varies' : item.rarity.toLowerCase()}
              {item.attunement && ` (${item.attunement})`}
            </>
          )}
        </p>
      </header>

      {is35 ? (
        <div className={cn('grid gap-2', compact ? 'grid-cols-2' : 'grid-cols-4')}>
          <Stat label="Type" value={item.category} />
          <Stat label="Aura" value={item.aura ?? ''} />
          <Stat label="Caster level" value={item.casterLevel ? String(item.casterLevel) : ''} />
          <Stat label="Price" value={item.price || (value ? `${value.toLocaleString()} gp` : 'Varies')} />
          {item.weight && <Stat label="Weight" value={item.weight} />}
        </div>
      ) : (
        <div className={cn('grid gap-2', compact ? 'grid-cols-2' : 'grid-cols-4')}>
          <Stat label="Type" value={item.category} />
          <Stat label="Rarity" value={item.rarity} />
          <Stat label="Attunement" value={item.attunement ? 'Required' : 'No'} />
          <Stat label="Suggested value" value={value ? `${value.toLocaleString()} gp` : 'Priceless / varies'} />
        </div>
      )}

      {variants.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Variants</span>
          {variants.map((v) => (
            <button
              key={v.slug}
              onClick={() => openEntity({ kind: 'compendium', id: compendiumId('item', edition, v.slug) })}
              className="cursor-pointer rounded-full border border-border px-2 py-0.5 text-xs hover:border-primary hover:text-primary"
            >
              {v.name}
            </button>
          ))}
        </div>
      )}

      <CompendiumText text={item.desc} label={item.name} />
      {item.construction && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          <span className="font-semibold text-foreground">Construction: </span>
          {item.construction}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        {inCampaign && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm">
                <HandCoins /> Add to loot
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="min-w-44">
              <DropdownMenuLabel>Give {item.name} to…</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => void addItemToLoot(edition, item, null)}>Party stash</DropdownMenuItem>
              {party.length > 0 && <DropdownMenuSeparator />}
              {party.map((pc) => (
                <DropdownMenuItem key={pc.id} onSelect={() => void addItemToLoot(edition, item, pc.id)}>
                  {pc.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {page && (
          <Button size="sm" variant="outline" onClick={() => openEntity({ kind: 'wiki', id: page.id })} title="This world's page for the item">
            <Sparkles /> World page
          </Button>
        )}
        <span className="flex-1" />
        {compact && (
          <Button size="sm" variant="ghost" onClick={() => openEntityPage({ kind: 'compendium', id: ref })}>
            <ExternalLink /> Open in Compendium
          </Button>
        )}
      </div>
      <p className="-mt-2 text-[11px] text-muted-foreground">
        Adding to loot also creates a magic item page in the World Wiki (or links the existing one), so you can add your own notes.
      </p>
      <Backlinks entity={{ kind: 'compendium', id: ref }} />
    </div>
  )
}

/** A compendium entry already looked up. */
export function CompendiumEntryView({ entry: raw, compact = false }: { entry: CompendiumEntry; compact?: boolean }) {
  const terms = useActiveRules().terms
  // The setting's names for planes, materials and languages (house rules).
  const entry = useMemo(() => renameDeep(raw, terms), [raw, terms])
  return entry.type === 'spell' ? <SpellView edition={entry.edition} spell={entry.spell} compact={compact} /> : <ItemView edition={entry.edition} item={entry.item} compact={compact} />
}

/** Spell or magic item by compendium id (loads its edition when needed). */
export function CompendiumDetail({ id, compact = false }: { id: string; compact?: boolean }) {
  const entry = useCompendiumEntry(id)
  const loaded = useCompendium((s) => {
    const edition = parseCompendiumId(id)?.edition
    return !!edition && !!s.data[edition]
  })
  if (entry) return <CompendiumEntryView entry={entry} compact={compact} />
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <BookMarked className="size-4" />
      {loaded ? 'This compendium entry no longer exists.' : 'Loading the compendium…'}
    </p>
  )
}
