import { BookMarked, Brain, Gem, WandSparkles } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { editionForRules, RARITY_ORDER, rarityTier, SPELL_SCHOOLS, SRD_EDITIONS, type SrdEdition, type SrdMagicItem } from '@shared/compendium'
import { ordinal } from '@shared/spellcasting'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { CompendiumEntryView } from '../components/compendium/CompendiumDetail'
import { NativeSelect } from '../components/ui/input'
import { filterItems, filterSpells, groupByLevel, spellClasses, variesInRarity } from '../lib/compendium'
import { cn } from '../lib/utils'
import { EMPTY_FILTERS, findCompendium, itemRef, spellRef, useCompendium } from '../stores/compendiumStore'
import { ITEM_COLOR, SPELL_COLOR } from '../stores/entityIndex'
import { useWorld } from '../stores/worldStore'

const EDITION_LABEL: Record<SrdEdition, string> = { '5.2': 'SRD 5.2 (2024)', '5.1': 'SRD 5.1 (2014)', '3.5': 'SRD 3.5 (3.5e)' }

const levelGroupLabel = (level: number, edition: SrdEdition) => (level === 0 ? (edition === '3.5' ? '0 level' : 'Cantrips') : `${ordinal(level)} level`)

/** 3.5 spell schools include Universal. */
const SCHOOLS_35 = [...SPELL_SCHOOLS, 'Universal']

function Toggle({ on, onClick, children, title }: { on: boolean; onClick(): void; children: React.ReactNode; title?: string }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      title={title}
      className={cn(
        'flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs',
        on ? 'border-primary/60 bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground'
      )}
    >
      {children}
    </button>
  )
}

/** SRD spells and magic items: searchable, filterable and linkable (`[[Fireball]]`). */
export function CompendiumPage() {
  const { tab, setTab, edition: chosen, setEdition, selected, select, setFilters, data, load } = useCompendium()
  const campaignEdition = useWorld((s) => editionForRules(s.session?.campaigns.find((c) => c.id === s.session?.activeCampaignId)?.rules))
  const edition = chosen ?? campaignEdition
  const compendium = data[edition]

  useEffect(() => {
    void load(edition)
  }, [edition, load])

  const is35 = edition === '3.5'
  // 3.5 entries have no concentration, ritual, rarity or attunement: those filters don't apply (and are hidden).
  const rawFilters = useCompendium((s) => s.filters)
  const filters = useMemo(() => (is35 ? { ...rawFilters, concentration: false, ritual: false, rarity: '', attunement: '' as const } : rawFilters), [rawFilters, is35])
  const spellGroups = useMemo(() => (compendium ? groupByLevel(filterSpells(compendium.spells, filters), filters.className) : []), [compendium, filters])
  const itemGroups = useMemo(() => {
    if (!compendium) return []
    const by = new Map<string, SrdMagicItem[]>()
    if (compendium.edition === '3.5') {
      // 3.5 items have no rarity: group them by type.
      for (const i of filterItems(compendium.items, filters)) by.set(i.category, [...(by.get(i.category) ?? []), i])
      return [...by.keys()].sort().map((t) => [t, by.get(t)!] as const)
    }
    for (const i of filterItems(compendium.items, filters)) {
      const tier = variesInRarity(i.rarity) ? 'Varies' : rarityTier(i.rarity)
      by.set(tier, [...(by.get(tier) ?? []), i])
    }
    return RARITY_ORDER.filter((t) => by.has(t)).map((t) => [t, by.get(t)!] as const)
  }, [compendium, filters])
  const classes = useMemo(() => (compendium ? spellClasses(compendium.spells) : []), [compendium])
  const categories = useMemo(() => (compendium ? [...new Set(compendium.items.map((i) => i.category))].sort() : []), [compendium])

  const entry = selected ? findCompendium(data, selected) : undefined
  const shown = entry && entry.edition === edition ? entry : undefined
  const count = tab === 'spell' ? spellGroups.reduce((n, [, s]) => n + s.length, 0) : itemGroups.reduce((n, [, i]) => n + i.length, 0)
  const filtered =
    tab === 'spell'
      ? filters.level !== null || !!filters.school || !!filters.className || filters.concentration || filters.ritual
      : !!filters.rarity || !!filters.category || !!filters.attunement

  const filterBar = (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1 rounded-md bg-background/60 p-0.5" role="tablist" aria-label="Compendium section">
        {(['spell', 'item'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              'flex h-7 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded text-xs',
              tab === t ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t === 'spell' ? <WandSparkles className="size-3.5" style={{ color: SPELL_COLOR }} /> : <Gem className="size-3.5" style={{ color: ITEM_COLOR }} />}
            {t === 'spell' ? 'Spells' : 'Magic items'}
          </button>
        ))}
      </div>
      <NativeSelect value={edition} onChange={(e) => setEdition(e.target.value as SrdEdition)} className="h-8 text-xs" aria-label="SRD edition">
        {SRD_EDITIONS.map((e) => (
          <option key={e} value={e}>
            {EDITION_LABEL[e]}
            {e === campaignEdition ? ' · this campaign' : ''}
          </option>
        ))}
      </NativeSelect>
      {tab === 'spell' ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NativeSelect
              value={filters.level ?? ''}
              onChange={(e) => setFilters({ level: e.target.value === '' ? null : Number(e.target.value) })}
              className="h-8 text-xs"
              aria-label="Spell level"
            >
              <option value="">Any level</option>
              {Array.from({ length: 10 }, (_, l) => (
                <option key={l} value={l}>
                  {l === 0 && !is35 ? 'Cantrip' : `Level ${l}`}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect value={filters.school} onChange={(e) => setFilters({ school: e.target.value })} className="h-8 text-xs" aria-label="School">
              <option value="">Any school</option>
              {(is35 ? SCHOOLS_35 : SPELL_SCHOOLS).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </NativeSelect>
          </div>
          <NativeSelect value={filters.className} onChange={(e) => setFilters({ className: e.target.value })} className="h-8 text-xs" aria-label="Class">
            <option value="">Any class</option>
            {classes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </NativeSelect>
          {!is35 && (
          <div className="flex flex-wrap gap-1.5">
            <Toggle on={filters.concentration} onClick={() => setFilters({ concentration: !filters.concentration })}>
              <Brain className="size-3" /> Concentration
            </Toggle>
            <Toggle on={filters.ritual} onClick={() => setFilters({ ritual: !filters.ritual })}>
              Ritual
            </Toggle>
          </div>
          )}
        </>
      ) : (
        <>
          <div className={cn('grid gap-2', is35 ? 'grid-cols-1' : 'grid-cols-2')}>
            {!is35 && (
              <NativeSelect value={filters.rarity} onChange={(e) => setFilters({ rarity: e.target.value })} className="h-8 text-xs" aria-label="Rarity">
                <option value="">Any rarity</option>
                {RARITY_ORDER.filter((r) => r !== 'Varies').map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </NativeSelect>
            )}
            <NativeSelect value={filters.category} onChange={(e) => setFilters({ category: e.target.value })} className="h-8 text-xs" aria-label="Item type">
              <option value="">Any type</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </NativeSelect>
          </div>
          {!is35 && (
            <NativeSelect value={filters.attunement} onChange={(e) => setFilters({ attunement: e.target.value as '' | 'yes' | 'no' })} className="h-8 text-xs" aria-label="Attunement">
              <option value="">Attunement: any</option>
              <option value="yes">Requires attunement</option>
              <option value="no">No attunement</option>
            </NativeSelect>
          )}
        </>
      )}
      {filtered && (
        <button onClick={() => setFilters({ ...EMPTY_FILTERS, query: filters.query })} className="cursor-pointer self-start text-[11px] text-muted-foreground underline hover:text-foreground">
          Clear filters
        </button>
      )}
    </div>
  )

  const list = !compendium ? (
    <p className="p-2 text-sm text-muted-foreground">Loading…</p>
  ) : count === 0 ? (
    <p className="p-2 text-sm text-muted-foreground">Nothing matches.</p>
  ) : tab === 'spell' ? (
    spellGroups.map(([level, spells]) => (
      <div key={level}>
        <ListGroupLabel count={spells.length}>{levelGroupLabel(level, edition)}</ListGroupLabel>
        {spells.map((s) => {
          const id = spellRef(edition, s)
          return (
            <ListItem
              key={id}
              active={selected === id}
              onClick={() => select(id)}
              title={s.name}
              subtitle={[s.school, s.ritual && 'ritual'].filter(Boolean).join(' · ')}
              trailing={s.concentration ? <Brain className="size-3.5 shrink-0 text-primary/70" aria-label="Concentration" /> : undefined}
            />
          )
        })}
      </div>
    ))
  ) : (
    itemGroups.map(([tier, items]) => (
      <div key={tier}>
        <ListGroupLabel count={items.length}>{tier}</ListGroupLabel>
        {items.map((i) => {
          const id = itemRef(edition, i)
          return (
            <ListItem
              key={id}
              active={selected === id}
              onClick={() => select(id)}
              title={i.name}
              subtitle={is35 ? [i.aura, i.price].filter(Boolean).join(' · ') : [i.category, i.attunement && 'attunement'].filter(Boolean).join(' · ')}
            />
          )
        })}
      </div>
    ))
  )

  return (
    <MasterDetail
      title="Compendium"
      icon={<BookMarked className="size-4 text-primary" />}
      query={filters.query}
      onQuery={(query) => setFilters({ query })}
      searchPlaceholder={tab === 'spell' ? 'Search spells…' : 'Search magic items…'}
      filters={filterBar}
      list={list}
      detail={
        shown ? (
          <div className="mx-auto w-full max-w-3xl p-6">
            <CompendiumEntryView key={shown.id} entry={shown} />
          </div>
        ) : (
          <EmptyDetail
            icon={tab === 'spell' ? <WandSparkles /> : <Gem />}
            title={tab === 'spell' ? 'Spells' : 'Magic items'}
            body={
              <>
                {compendium ? `${tab === 'spell' ? compendium.spells.length : compendium.items.length} ${tab === 'spell' ? 'spells' : 'magic items'} from the ${EDITION_LABEL[edition]}.` : ''}{' '}
                Pick one to read it, add {tab === 'spell' ? 'spells to a character' : 'items to the party’s loot'}, or link it anywhere with{' '}
                <code className="rounded bg-muted px-1 text-xs">[[{tab === 'spell' ? 'Fireball' : 'Bag of Holding'}]]</code>.
              </>
            }
          />
        )
      }
    />
  )
}
