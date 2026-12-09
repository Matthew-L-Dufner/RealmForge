import { Plus, Search, Trash2, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Label } from '../ui/input'

/** Label + control stack. */
export function Field({ label, htmlFor, children, className }: { label: ReactNode; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  )
}

/** Two-pane page: a searchable list on the left, details on the right. */
export function MasterDetail({
  title,
  icon,
  query,
  onQuery,
  actions,
  filters,
  list,
  detail,
  searchPlaceholder = 'Search…'
}: {
  title: string
  icon: ReactNode
  query: string
  onQuery(q: string): void
  actions?: ReactNode
  filters?: ReactNode
  list: ReactNode
  detail: ReactNode
  searchPlaceholder?: string
}) {
  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-72 shrink-0 flex-col border-r border-border bg-card/40">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
          {icon}
          <h1 className="flex-1 truncate font-display text-sm font-semibold">{title}</h1>
          {actions}
        </div>
        <div className="flex flex-col gap-2 border-b border-border p-2">
          <div className="flex items-center gap-2 rounded-md border border-input bg-background/60 px-2">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => onQuery(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label="Search list"
              className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button onClick={() => onQuery('')} aria-label="Clear search" className="cursor-pointer text-muted-foreground">
                <X className="size-3.5" />
              </button>
            )}
          </div>
          {filters}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">{list}</div>
      </aside>
      <section className="min-w-0 flex-1 overflow-y-auto">{detail}</section>
    </div>
  )
}

export function ListGroupLabel({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <div className="flex items-center gap-2 px-2 pb-1 pt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground first:pt-1">
      <span className="flex-1">{children}</span>
      {count !== undefined && <span className="tabular-nums">{count}</span>}
    </div>
  )
}

export function ListItem({
  active,
  onClick,
  icon,
  title,
  subtitle,
  trailing,
  indent = 0
}: {
  active: boolean
  onClick(): void
  icon?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  trailing?: ReactNode
  indent?: number
}) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      style={{ paddingLeft: 8 + indent * 14 }}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2 rounded-md py-1.5 pr-2 text-left',
        active ? 'bg-primary/15 text-foreground' : 'hover:bg-accent'
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-sm', active && 'text-primary')}>{title}</span>
        {subtitle && <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>}
      </span>
      {trailing}
    </button>
  )
}

export function EmptyDetail({ icon, title, body, action }: { icon: ReactNode; title: string; body: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <div className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary [&_svg]:size-7">{icon}</div>
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{body}</p>
        {action}
      </div>
    </div>
  )
}

/** Delete button that asks for confirmation inline. */
export function DeleteButton({ onConfirm, label = 'Delete', confirmLabel }: { onConfirm(): void; label?: string; confirmLabel?: string }) {
  const [confirming, setConfirming] = useState(false)
  return confirming ? (
    <span className="flex items-center gap-1">
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
      <Button variant="destructive" size="sm" onClick={onConfirm}>
        {confirmLabel ?? label}
      </Button>
    </span>
  ) : (
    <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
      <Trash2 /> {label}
    </Button>
  )
}

/** Chips with an inline input; Enter or comma adds a tag. */
export function TagInput({ value, onChange, placeholder = 'Add tag…' }: { value: string[]; onChange(tags: string[]): void; placeholder?: string }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const t = draft.trim().replace(/,$/, '')
    if (t && !value.includes(t)) onChange([...value, t])
    setDraft('')
  }
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-input bg-background/60 px-2 py-1">
      {value.map((t) => (
        <span key={t} className="flex items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-xs">
          {t}
          <button aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="cursor-pointer text-muted-foreground hover:text-foreground">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            add()
          } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
        }}
        onBlur={add}
        placeholder={value.length ? '' : placeholder}
        className="h-6 min-w-20 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
      />
    </div>
  )
}

export function NewButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <Button size="icon-sm" variant="ghost" onClick={onClick} aria-label={label} title={label}>
      <Plus />
    </Button>
  )
}

/** Big borderless title input used at the top of entity editors. */
export function TitleInput({ value, onChange, placeholder, ariaLabel }: { value: string; onChange(v: string): void; placeholder: string; ariaLabel: string }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className="w-full min-w-0 bg-transparent font-display text-2xl font-semibold outline-none placeholder:text-muted-foreground/50"
    />
  )
}
