import type { BackupKind } from '@shared/domain'

/** Labels for the automatic backup intervals (hours → text). */
export const INTERVAL_LABELS: Record<number, string> = {
  0: 'Off',
  1: 'Every hour',
  6: 'Every 6 hours',
  24: 'Every day',
  168: 'Every week'
}

export const BACKUP_KIND_LABELS: Record<BackupKind, string> = {
  manual: 'Manual',
  auto: 'Automatic',
  legacy: 'Older backup'
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let u = 0
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')} ${units[u]}`
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", "4 days ago", then the date. */
export function timeAgo(t: number, now: number): string {
  const d = Math.max(0, now - t)
  if (d < MINUTE) return 'just now'
  if (d < HOUR) return `${plural(Math.floor(d / MINUTE), 'minute')} ago`
  if (d < DAY) return `${plural(Math.floor(d / HOUR), 'hour')} ago`
  if (d < 2 * DAY) return 'yesterday'
  if (d < 14 * DAY) return `${Math.floor(d / DAY)} days ago`
  return new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

/** "now", "in 5 minutes", "in about 3 hours", "in 2 days". */
export function timeUntil(t: number, now: number): string {
  const d = t - now
  if (d < MINUTE) return 'now'
  if (d < HOUR) return `in ${plural(Math.ceil(d / MINUTE), 'minute')}`
  if (d < DAY) return `in about ${plural(Math.round(d / HOUR), 'hour')}`
  return `in ${plural(Math.round(d / DAY), 'day')}`
}

/** "15 Dec 2026, 20:31" in the DM's locale. */
export function formatStamp(t: number): string {
  return new Date(t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
