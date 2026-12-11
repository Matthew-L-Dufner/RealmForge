/** Pure helpers for session prep and the live log. */
import type { SessionLogRecord, SessionRecord } from '@shared/domain'
import type { RichDoc, RichNode } from '@shared/richtext'

/** Real time as "HH:MM". */
export function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Real-world session length, e.g. "3 h 25 min". */
export function realDuration(fromMs: number, toMs: number): string {
  const min = Math.max(0, Math.round((toMs - fromMs) / 60000))
  const h = Math.floor(min / 60)
  return h ? `${h} h ${min % 60} min` : `${min} min`
}

/** Today's local date as YYYY-MM-DD. */
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Patch that starts a session (Main ends any other live session of the campaign). */
export function startPatch(s: SessionRecord, now: number, gameTime: number | null) {
  return {
    status: 'live' as const,
    startedAt: s.startedAt ?? now,
    endedAt: null,
    gameStart: s.gameStart ?? gameTime,
    playedOn: s.playedOn || todayIso(new Date(now))
  }
}

export function endPatch(now: number, gameTime: number | null) {
  return { status: 'done' as const, endedAt: now, gameEnd: gameTime }
}

/**
 * Appends the log to a recap document as a bullet list under a "From the session log" heading.
 * Returns the new document (the original is not modified).
 */
export function appendLogToRecap(recap: RichDoc, entries: SessionLogRecord[]): RichDoc {
  const items: RichNode[] = entries
    .filter((e) => e.text.trim())
    .map((e) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: e.text.trim() }] }] }))
  if (items.length === 0) return recap
  const base: RichNode[] = recap?.content ? [...recap.content] : []
  // Drop a lone empty paragraph from a fresh document.
  const cleaned = base.length === 1 && base[0]?.type === 'paragraph' && !base[0].content?.length ? [] : base
  return {
    type: 'doc',
    content: [
      ...cleaned,
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'From the session log' }] },
      { type: 'bulletList', content: items }
    ]
  }
}
