import { Hammer } from 'lucide-react'
import { NAV_ITEMS } from '../components/layout/NavRail'
import type { PageId } from '../stores/uiStore'

const DESCRIPTIONS: Partial<Record<PageId, string>> = {
  combat: 'Encounter builder with 5e CR/XP difficulty math and a live initiative tracker.',
  tables: 'Random table builder with CSV paste import, nested rolls and a global roller drawer.'
}

export function PlaceholderPage({ page }: { page: PageId }) {
  const item = NAV_ITEMS.find((n) => n.id === page)
  const Icon = item?.icon ?? Hammer
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="flex max-w-md flex-col items-center text-center">
        <div className="mb-4 grid size-16 place-items-center rounded-2xl bg-secondary text-muted-foreground">
          <Icon className="size-8" />
        </div>
        <h2 className="font-display text-xl font-semibold">{item?.label}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{DESCRIPTIONS[page]}</p>
        {item?.phase && (
          <span className="mt-4 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">
            Planned for Phase {item.phase}
          </span>
        )}
      </div>
    </div>
  )
}
