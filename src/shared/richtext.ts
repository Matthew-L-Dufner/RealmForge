/**
 * Rich text is stored as TipTap/ProseMirror JSON. These helpers walk that JSON without
 * importing TipTap, so Main (link indexing) and tests can use them.
 */
export interface RichNode {
  type?: string
  attrs?: Record<string, unknown>
  content?: RichNode[]
  text?: string
  marks?: { type: string; attrs?: Record<string, unknown> }[]
}

/** A document is the root `doc` node, or null when empty. */
export type RichDoc = RichNode | null

export const ENTITY_KINDS = ['wiki', 'creature', 'quest', 'character', 'map', 'encounter', 'table', 'compendium', 'history'] as const
export type EntityKind = (typeof ENTITY_KINDS)[number]

export interface EntityRef {
  kind: EntityKind
  id: string
}

export function isEntityKind(v: unknown): v is EntityKind {
  return typeof v === 'string' && (ENTITY_KINDS as readonly string[]).includes(v)
}

function walk(node: RichNode | undefined, visit: (n: RichNode) => void): void {
  if (!node || typeof node !== 'object') return
  visit(node)
  if (Array.isArray(node.content)) for (const child of node.content) walk(child, visit)
}

/** Unique `[[wiki links]]` in a document, in order of first appearance. */
export function extractLinks(doc: RichDoc): EntityRef[] {
  const seen = new Set<string>()
  const out: EntityRef[] = []
  walk(doc ?? undefined, (n) => {
    if (n.type !== 'wikiLink') return
    const kind = n.attrs?.kind
    const id = n.attrs?.id
    if (!isEntityKind(kind) || typeof id !== 'string' || !id) return
    const key = `${kind}:${id}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ kind, id })
  })
  return out
}

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'callout', 'codeBlock'])

/** Plain text of a document (links render as their label), for search and previews. */
export function docToPlainText(doc: RichDoc): string {
  const parts: string[] = []
  const rec = (node: RichNode | undefined) => {
    if (!node) return
    if (node.type === 'text') parts.push(node.text ?? '')
    else if (node.type === 'wikiLink') parts.push(String(node.attrs?.label ?? ''))
    else if (node.type === 'hardBreak') parts.push('\n')
    if (Array.isArray(node.content)) node.content.forEach(rec)
    if (node.type && BLOCK_TYPES.has(node.type)) parts.push('\n')
  }
  rec(doc ?? undefined)
  return parts
    .join('')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

/** Builds a minimal document from plain text (one paragraph per line). */
export function docFromText(text: string): RichDoc {
  const lines = text.split(/\r?\n/)
  if (!text.trim()) return null
  return {
    type: 'doc',
    content: lines.map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' }))
  }
}
