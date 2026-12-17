import { BookMarked, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { searchRules, type QuickRefEdition } from '../../lib/rulesReference'
import { searchRules35 } from '../../lib/rulesReference35'
import { cn } from '../../lib/utils'
import { useUi } from '../../stores/uiStore'
import { SlideOverDrawer } from '../layout/SlideOverDrawer'

const EDITIONS: { id: QuickRefEdition; label: string }[] = [
  { id: '2024', label: '2024' },
  { id: '2014', label: '2014' },
  { id: 'both', label: 'Both' },
  { id: '3.5e', label: '3.5e' }
]

/** Searchable SRD rules summaries for use at the table. */
export function QuickReferenceDrawer({ section, query: initialQuery }: { section?: string; query?: string }) {
  const closeDrawer = useUi((s) => s.closeDrawer)
  const edition = useUi((s) => s.rulesEdition)
  const setEdition = useUi((s) => s.setRulesEdition)
  const [query, setQuery] = useState(initialQuery ?? '')
  const results = useMemo(() => (edition === '3.5e' ? searchRules35(query) : searchRules(query, edition)), [query, edition])
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (section) document.getElementById(`rules-${section}`)?.scrollIntoView({ block: 'start' })
  }, [section])

  return (
    <SlideOverDrawer title="Quick reference" icon={<BookMarked className="size-4 text-primary" />} onClose={closeDrawer}>
      <div className="flex flex-col gap-3" data-testid="quick-reference">
        <div className="flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-md border border-input bg-background/60 px-2">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Prone, cover, falling, torch…"
              aria-label="Search rules"
              className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="cursor-pointer text-muted-foreground">
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <div className="flex rounded-md border border-border p-0.5 text-xs" role="radiogroup" aria-label="Rules edition">
            {EDITIONS.map((e) => (
              <button
                key={e.id}
                role="radio"
                aria-checked={edition === e.id}
                onClick={() => setEdition(e.id)}
                className={cn('cursor-pointer rounded px-2 py-1', edition === e.id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                {e.label}
              </button>
            ))}
          </div>
        </div>
        {!query && (
          <nav className="flex flex-wrap gap-1" aria-label="Sections">
            {results.map((s) => (
              <button
                key={s.id}
                onClick={() => document.getElementById(`rules-${s.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
                className="cursor-pointer rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
              >
                {s.title}
              </button>
            ))}
          </nav>
        )}
        <div ref={scrollRef} className="flex flex-col gap-4">
          {results.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No rules match “{query}”.</p>}
          {results.map((s) => (
            <section key={s.id} id={`rules-${s.id}`} className="scroll-mt-2">
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-primary">{s.title}</h3>
              <dl className="flex flex-col gap-1.5">
                {s.entries.map((e, i) => (
                  <div key={`${e.name}-${i}`} className="rounded-md border border-border/60 bg-background/40 px-2.5 py-1.5" data-testid="rule-entry">
                    <dt className="flex items-center gap-2 text-sm font-medium">
                      {e.name}
                      {e.edition && edition === 'both' && (
                        <span className="rounded bg-secondary px-1 text-[10px] font-normal text-muted-foreground">{e.edition}</span>
                      )}
                    </dt>
                    <dd className="text-xs leading-relaxed text-muted-foreground">{e.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          {edition === '3.5e'
            ? 'Summaries of the SRD 3.5 (Open Game Content, Open Game License v1.0a). See Settings › Licenses.'
            : 'Summaries of the SRD 5.1 and 5.2 (CC-BY-4.0). See Settings › Licenses.'}
        </p>
      </div>
    </SlideOverDrawer>
  )
}
