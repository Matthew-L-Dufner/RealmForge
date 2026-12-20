import { BookOpen, Plus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { WikiPageRecord, WikiType } from '@shared/domain'
import { docToPlainText } from '@shared/richtext'
import { EmptyDetail, ListGroupLabel, ListItem, MasterDetail } from '../components/codex/common'
import { Button } from '../components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { WikiEditor } from '../components/wiki/WikiEditor'
import { matchesQuery } from '../lib/entities'
import { cn } from '../lib/utils'
import { WIKI_META, WORLD_WIKI_TYPES, wikiSubtitle } from '../lib/wiki'
import { useWiki } from '../stores/codexStores'

/** Depth-first order with nesting depth, children under parents of the same type. */
function treeOrder(pages: WikiPageRecord[]): { page: WikiPageRecord; depth: number }[] {
  const ids = new Set(pages.map((p) => p.id))
  const children = new Map<string | null, WikiPageRecord[]>()
  for (const p of pages) {
    const key = p.parentId && ids.has(p.parentId) ? p.parentId : null
    children.set(key, [...(children.get(key) ?? []), p])
  }
  const out: { page: WikiPageRecord; depth: number }[] = []
  const seen = new Set<string>()
  const walk = (key: string | null, depth: number) => {
    for (const p of children.get(key) ?? []) {
      if (seen.has(p.id)) continue
      seen.add(p.id)
      out.push({ page: p, depth })
      walk(p.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

export function NewWikiMenu({ onCreate, children, types = WORLD_WIKI_TYPES }: { onCreate(type: WikiType): void; children: React.ReactNode; types?: WikiType[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {types.map((t) => {
          const m = WIKI_META[t]
          return (
            <DropdownMenuItem key={t} onSelect={() => onCreate(t)}>
              <m.icon style={{ color: m.color }} /> New {m.label.toLowerCase()}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export interface WikiBrowserProps {
  title: string
  icon: ReactNode
  /** The page types listed here, in list order. */
  types: WikiType[]
  newLabel: string
  emptyTitle: string
  emptyBody: ReactNode
  emptyIcon: ReactNode
}

/** A searchable list of wiki pages of some types with the page editor (World Wiki, Homebrew). */
export function WikiBrowser({ title, icon, types, newLabel, emptyTitle, emptyBody, emptyIcon }: WikiBrowserProps) {
  const { items, selectedId, select, create } = useWiki()
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<WikiType | null>(null)
  const selected = items.find((p) => p.id === selectedId && types.includes(p.type))

  const groups = useMemo(() => {
    const q = query.trim()
    const filtered = items.filter(
      (p) =>
        types.includes(p.type) &&
        (!typeFilter || p.type === typeFilter) &&
        (!q || matchesQuery(`${p.title} ${p.tags.join(' ')} ${Object.values(p.data.fields).join(' ')} ${docToPlainText(p.content)}`, q))
    )
    return types.map((type) => ({ type, rows: treeOrder(filtered.filter((p) => p.type === type)) })).filter((g) => g.rows.length > 0)
  }, [items, query, typeFilter, types])
  const any = items.some((p) => types.includes(p.type))

  const newPage = async (type: WikiType) => {
    const page = await create({ type, title: `New ${WIKI_META[type].label}` })
    if (page) select(page.id)
  }

  return (
    <MasterDetail
      title={title}
      icon={icon}
      query={query}
      onQuery={setQuery}
      searchPlaceholder="Search titles, tags, notes…"
      actions={
        <NewWikiMenu types={types} onCreate={(t) => void newPage(t)}>
          <Button size="icon-sm" variant="ghost" aria-label={newLabel}>
            <Plus />
          </Button>
        </NewWikiMenu>
      }
      filters={
        <div className="flex flex-wrap gap-1">
          {types.map((t) => {
            const m = WIKI_META[t]
            const on = typeFilter === t
            return (
              <button
                key={t}
                onClick={() => setTypeFilter(on ? null : t)}
                aria-pressed={on}
                className={cn(
                  'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                  on ? 'border-primary/60 bg-primary/10' : 'border-border text-muted-foreground hover:bg-accent'
                )}
              >
                <m.icon className="size-3" style={{ color: m.color }} /> {m.plural}
              </button>
            )
          })}
        </div>
      }
      list={
        groups.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">{any ? 'No matches' : 'No pages yet'}</p>
        ) : (
          groups.map((g) => {
            const m = WIKI_META[g.type]
            return (
              <div key={g.type}>
                <ListGroupLabel count={g.rows.length}>{m.plural}</ListGroupLabel>
                {g.rows.map(({ page, depth }) => (
                  <ListItem
                    key={page.id}
                    active={page.id === selectedId}
                    onClick={() => select(page.id)}
                    indent={depth}
                    icon={<m.icon className="size-4 shrink-0" style={{ color: m.color }} />}
                    title={page.title || 'Untitled'}
                    subtitle={wikiSubtitle(page.type, page.data.fields)}
                  />
                ))}
              </div>
            )
          })
        )
      }
      detail={
        selected ? (
          <WikiEditor key={selected.id} page={selected} />
        ) : (
          <EmptyDetail
            icon={emptyIcon}
            title={emptyTitle}
            body={emptyBody}
            action={
              <NewWikiMenu types={types} onCreate={(t) => void newPage(t)}>
                <Button>
                  <Plus /> New page
                </Button>
              </NewWikiMenu>
            }
          />
        )
      }
    />
  )
}

export function WikiPage() {
  return (
    <WikiBrowser
      title="World Wiki"
      icon={<BookOpen className="size-4 text-primary" />}
      types={WORLD_WIKI_TYPES}
      newLabel="New wiki page"
      emptyIcon={<BookOpen />}
      emptyTitle="Your world, written down"
      emptyBody={
        <>
          Locations, factions, deities, lore, shops and magic items live here and are shared by every campaign in this world.
          Type <span className="font-mono text-foreground">[[</span> in any notes to link pages, NPCs and quests.
        </>
      }
    />
  )
}
