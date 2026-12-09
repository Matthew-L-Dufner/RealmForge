import { Plus } from 'lucide-react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/utils'
import { useLinkSuggest } from './linkSuggest'

/** Floating `[[` autocomplete list, positioned at the caret. Mounted once by RichEditor. */
export function LinkSuggestMenu() {
  const { open, items, index, rect, choose } = useLinkSuggest()
  if (!open || !rect || items.length === 0) return null
  const below = rect.bottom + 260 < window.innerHeight
  const style: React.CSSProperties = {
    left: Math.min(rect.left, window.innerWidth - 300),
    ...(below ? { top: rect.bottom + 6 } : { bottom: window.innerHeight - rect.top + 6 })
  }
  return createPortal(
    <div
      className="fixed z-[60] w-72 animate-fade-in overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-2xl shadow-black/60"
      style={style}
      role="listbox"
      aria-label="Link suggestions"
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((item, i) => {
        const active = i === index
        const key = item.type === 'entity' ? `${item.entry.kind}:${item.entry.id}` : item.label
        return (
          <button
            key={key}
            role="option"
            aria-selected={active}
            onMouseEnter={() => useLinkSuggest.setState({ index: i })}
            onClick={() => choose?.(item)}
            className={cn(
              'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm',
              active ? 'bg-accent text-accent-foreground' : 'text-foreground'
            )}
          >
            {item.type === 'entity' ? (
              <>
                <item.entry.icon className="size-4 shrink-0" style={{ color: item.entry.color }} />
                <span className="min-w-0 flex-1 truncate">{item.entry.title}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{item.entry.typeLabel}</span>
              </>
            ) : (
              <>
                <Plus className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.label}</span>
              </>
            )}
          </button>
        )
      })}
    </div>,
    document.body
  )
}
