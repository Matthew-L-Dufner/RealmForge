import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { useUi } from '../../stores/uiStore'

export function Toaster() {
  const { toasts, dismissToast } = useUi()
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[70] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => {
        const Icon = t.tone === 'error' ? TriangleAlert : t.tone === 'success' ? CheckCircle2 : Info
        return (
          <div
            key={t.id}
            role="status"
            className={cn(
              'pointer-events-auto flex max-w-lg animate-fade-in items-center gap-2 rounded-lg border bg-elevated px-3 py-2 text-sm shadow-xl',
              t.tone === 'error' ? 'border-destructive/60' : 'border-border'
            )}
          >
            <Icon
              className={cn(
                'size-4 shrink-0',
                t.tone === 'error' ? 'text-destructive' : t.tone === 'success' ? 'text-success' : 'text-primary'
              )}
            />
            <span className="flex-1">{t.message}</span>
            <button className="cursor-pointer text-muted-foreground hover:text-foreground" onClick={() => dismissToast(t.id)}>
              <X className="size-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
