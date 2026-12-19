import { useMemo } from 'react'
import { mentionsName } from '@shared/homebrew'
import { WIKI_META, wikiSubtitle } from '../../lib/wiki'
import { useWiki } from '../../stores/codexStores'
import { openEntity } from '../../stores/entityIndex'

/** The homebrew classes, subclasses and species a character's class and species text names, as links to their pages. */
export function HomebrewLinks({ classes, species }: { classes: string; species: string }) {
  const pages = useWiki((s) => s.items)
  const hits = useMemo(
    () =>
      pages.filter((p) =>
        p.type === 'class' || p.type === 'subclass' ? mentionsName(p.title, classes) : p.type === 'species' ? mentionsName(p.title, species) : false
      ),
    [pages, classes, species]
  )
  if (!hits.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="homebrew-links">
      <span className="text-muted-foreground">Homebrew</span>
      {hits.map((p) => {
        const m = WIKI_META[p.type]
        const sub = wikiSubtitle(p.type, p.data.fields)
        return (
          <button
            key={p.id}
            onClick={() => openEntity({ kind: 'wiki', id: p.id })}
            className="flex cursor-pointer items-center gap-1 rounded-full bg-secondary px-2 py-0.5 hover:bg-accent"
            title={`${m.label}: open its page`}
          >
            <m.icon className="size-3" style={{ color: m.color }} />
            {p.title}
            {sub && <span className="text-muted-foreground">· {sub}</span>}
          </button>
        )
      })}
    </div>
  )
}
