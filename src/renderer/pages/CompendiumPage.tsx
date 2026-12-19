import { BookMarked, Brain, Gem, WandSparkles } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { editionForRules, RARITY_ORDER, rarityTier, SPELL_SCHOOLS, SRD_EDITIONS, type SrdEdition, type SrdMagicItem } from '@shared/compendium'
import { ordinal } from '@shared/spellcasting'
import { homebrewItemAsSrd, homebrewSpellAsSrd, homebrewSpellRef, parseHomebrewSpellRef } from '@shared/homebrew'
import { docToPlainText } from '@shared/richtext'
import { WikiEditor } from '../components/wiki/WikiEditor'
import { useWiki } from '../stores/codexStores'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { CompendiumEntryView } from '../components/compendium/CompendiumDetail'
import { NativeSelect } from '../components/ui/input'
import { filterItems, filterSpells, groupByLevel, spellClasses, variesInRarity } from '../lib/compendium'
import { cn } from '../lib/utils'
import { EMPTY_FILTERS, findCompendium, itemRef, spellRef, useCompendium } from '../stores/compendiumStore'
import { ITEM_COLOR, SPELL_COLOR } from '../stores/entityIndex'
import { useWorld } from '../stores/worldStore'

const EDITION_LABEL: Record<SrdEdition, string> = { '5.2': 'SRD 5.2 (2024)', '5.1': 'SRD 5.1 (2014)', '3.5': 'SRD 3.5 (3.5e)' }

/** Within a level, the world's homebrew spells come first. */
function sortHomebrewFirst<T extends { slug: string }>(list: T[], ids: Set<string>): T[] {
  return [...list].sort((a, b) => Number(!ids.has(a.slug)) - Number(!ids.has(b.slug)))
}

const levelGroupLabel = (level: number, edition: SrdEdition) => (level === 0 ? (edition === '3.5' ? '0 level' : 'Cantrips') : `${ordinal(level)} level`)

/** 3.5 spell schools include Universal. */
const SCHOOLS_35 = [...SPELL_SCHOOLS, 'Universal']

function HomebrewBadge() {
  return (
    <span className="shrink-0 rounded bg-secondary px-1 text-[10px] text-muted-foreground" title="This world's homebrew (a Homebrew page)">
      Homebrew
    </span>
  )
}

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
  // The world's homebrew spells and items are listed with the SRD's (slug = page id). Item pages copied from
  // the SRD (same name) are left out: the SRD entry is already listed.
  const pages = useWiki((s) => s.items)
  const homebrew = useMemo(() => {
    const srdItems = new Set((compendium?.items ?? []).map((i) => i.name.toLowerCase()))
    const spells = pages.filter((p) => p.type === 'spell' && p.title.trim()).map((p) => homebrewSpellAsSrd(p, docToPlainText(p.content)))
    const items = pages
      .filter((p) => p.type === 'item' && p.title.trim() && !srdItems.has(p.title.trim().toLowerCase()))
      .map((p) => homebrewItemAsSrd(p, docToPlainText(p.content)))
    return { spells, items, ids: new Set([...spells, ...items].map((x) => x.slug)) }
  }, [pages, compendium])
  const idOf = (slug: string, srdId: string) => (homebrew.ids.has(slug) ? homebrewSpellRef(slug) : srdId)
  const spellGroups = useMemo(
    () => (compendium ? groupByLevel(filterSpells([...homebrew.spells, ...compendium.spells], filters), filters.className).map(([l, list]) => [l, sortHomebrewFirst(list, homebrew.ids)] as [number, typeof list]) : []),
    [compendium, filters, homebrew]
  )
  const itemGroups = useMemo(() => {
    if (!compendium) return []
    const by = new Map<string, SrdMagicItem[]>()
    const all = [...homebrew.items, ...compendium.items]
    if (compendium.edition === '3.5') {
      // 3.5 items have no rarity: group them by type.
      for (const i of filterItems(all, filters)) by.set(i.category, [...(by.get(i.category) ?? []), i])
      return [...by.keys()].sort().map((t) => [t, by.get(t)!] as const)
    }
    for (const i of filterItems(all, filters)) {
      const tier = variesInRarity(i.rarity) ? 'Varies' : rarityTier(i.rarity)
      by.set(tier, [...(by.get(tier) ?? []), i])
    }
    return RARITY_ORDER.filter((t) => by.has(t)).map((t) => [t, by.get(t)!] as const)
  }, [compendium, filters, homebrew])
  const classes = useMemo(() => (compendium ? spellClasses([...homebrew.spells, ...compendium.spells]) : []), [compendium, homebrew])
  const categories = useMemo(() => (compendium ? [...new Set([...homebrew.items, ...compendium.items].map((i) => i.category))].sort() : []), [compendium, homebrew])

  const entry = selected ? findCompendium(data, selected) : undefined
  const shown = entry && entry.edition === edition ? entry : undefined
  const pageId = parseHomebrewSpellRef(selected)
  const shownPage = pageId ? pages.find((p) => p.id === pageId && (p.type === 'spell' || p.type === 'item')) : undefined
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
          const id = idOf(s.slug, spellRef(edition, s))
          const own = id !== spellRef(edition, s)
          return (
            <ListItem
              key={id}
              active={selected === id}
              onClick={() => select(id)}
              title={s.name}
              subtitle={[s.school, s.ritual && 'ritual'].filter(Boolean).join(' · ')}
              trailing={
                own || s.concentration ? (
                  <span className="flex items-center gap-1">
                    {own && <HomebrewBadge />}
                    {s.concentration && <Brain className="size-3.5 shrink-0 text-primary/70" aria-label="Concentration" />}
                  </span>
                ) : undefined
              }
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
          const id = idOf(i.slug, itemRef(edition, i))
          return (
            <ListItem
              key={id}
              active={selected === id}
              onClick={() => select(id)}
              title={i.name}
              subtitle={is35 ? [i.aura, i.price].filter(Boolean).join(' · ') : [i.category, i.attunement && 'attunement'].filter(Boolean).join(' · ')}
              trailing={id !== itemRef(edition, i) ? <HomebrewBadge /> : undefined}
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
        shownPage ? (
          <WikiEditor key={shownPage.id} page={shownPage} />
        ) : shown ? (
          <div className="mx-auto w-full max-w-3xl p-6">
            <CompendiumEntryView key={shown.id} entry={shown} />
          </div>
        ) : (
          <EmptyDetail
            icon={tab === 'spell' ? <WandSparkles /> : <Gem />}
            title={tab === 'spell' ? 'Spells' : 'Magic items'}
            body={
              <>
                {compendium ? `${tab === 'spell' ? compendium.spells.length : compendium.items.length} ${tab === 'spell' ? 'spells' : 'magic items'} from the ${EDITION_LABEL[edition]}` : ''}
                {compendium && (tab === 'spell' ? homebrew.spells : homebrew.items).length > 0 ? `, and ${(tab === 'spell' ? homebrew.spells : homebrew.items).length} of this world’s homebrew` : ''}
                {compendium ? '.' : ''}{' '}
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
