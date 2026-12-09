import { ArrowLeft, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'

/**
 * Right-hand, non-modal slide-over. It overlays the page without unmounting it, so the
 * DM keeps their map zoom / combat state (CLAUDE.md: non-destructive navigation).
 */
export function SlideOverDrawer({
  title,
  icon,
  onClose,
  children,
  footer,
  className,
  onBack
}: {
  title: ReactNode
  icon?: ReactNode
  onClose(): void
  /** Shows a Back button (e.g. after following a [[link]] inside the drawer). */
  onBack?: () => void
  children: ReactNode
  footer?: ReactNode
  className?: string
}) {
  return (
    <aside
      className={cn(
        'absolute inset-y-0 right-0 z-30 flex w-[380px] max-w-[90vw] animate-slide-in-right flex-col border-l border-border bg-card shadow-2xl shadow-black/60',
        className
      )}
      role="complementary"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        {onBack && (
          <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back" className="-ml-2">
            <ArrowLeft />
          </Button>
        )}
        {icon}
        <h2 className="flex-1 truncate font-display text-sm font-semibold">{title}</h2>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close drawer (Esc)">
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      {footer && <div className="shrink-0 border-t border-border p-3">{footer}</div>}
    </aside>
  )
}
