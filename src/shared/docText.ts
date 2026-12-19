/**
 * Cleaning document text before the offline analyzer reads it: markdown written in a `.md` / `.txt`
 * file or typed into Word (`# Heading`, `**Armor Class** 15`, `*Wondrous item, rare*`, `| STR | DEX |`)
 * becomes plain lines with heading levels, as a printed book or a styled Word file gives them.
 * Used by Main (text and Word files) and the renderer (notes); no Node or DOM imports.
 */
import type { DocBlock } from './importBundle'

/** A markdown heading line: `## Title` → level 2 + text. */
export function markdownHeading(line: string): { level: number; text: string } | null {
  const h = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
  if (!h) return null
  const text = cleanInlineMarkdown(h[2]!)
  return text ? { level: h[1]!.length, text } : null
}

/**
 * Strips inline markdown from one line: emphasis (`***Name.***`, `**bold**`, `__bold__`, `*italic*`,
 * `_italic_`), images, `[text](url)` links (wiki `[[links]]` stay), blockquote marks and `* ` / `+ `
 * bullets (they become `- `).
 */
export function cleanInlineMarkdown(line: string): string {
  let l = line.replace(/^(\s*)>\s?/, '$1')
  l = l.replace(/^(\s*)[*+]\s+(?=\S)/, '$1- ')
  l = l
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/(^|[^[!])\[([^\]\n]+)\]\((?:[^)\s]+)(?:\s+"[^"]*")?\)/g, '$1$2')
    .replace(/\*\*\*([^*\n]+?)\*\*\*/g, '$1')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/(^|[\s(\-])__([^_\n]+?)__(?=$|[\s.,;:!?)])/g, '$1$2')
    .replace(/(^|[\s(\-])\*([^*\s][^*\n]*?)\*(?=$|[\s.,;:!?)])/g, '$1$2')
    .replace(/(^|[\s(\-])_([^_\s][^_\n]*?)_(?=$|[\s.,;:!?)])/g, '$1$2')
  return l.replace(/\\([*_#|>[\]()-])/g, '$1').replace(/[ \t]+$/, '')
}

/** A markdown rule (`---`, `***`, `___`) or a table's alignment row (`|---|:--:|`). */
const RULE = /^\s*(?:[-*_]\s*){3,}$/
const TABLE_ALIGN = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/

/** A line that carries no text: a markdown rule or a table's alignment row. */
export function isMarkdownRule(line: string): boolean {
  return RULE.test(line) || TABLE_ALIGN.test(line)
}

/** A markdown table row → `cell | cell` (as Word tables are read), or null. */
export function tableRow(line: string): string | null {
  if (!/^\s*\|.*\|\s*$/.test(line)) return null
  const cells = line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => cleanInlineMarkdown(c.trim()))
    .filter(Boolean)
  return cells.join(' | ')
}

/**
 * Plain text or markdown → blocks: paragraphs by blank lines, `#` headings, emphasis stripped,
 * table rows as `cell | cell` lines, rules and code fences dropped. Lines inside a paragraph stay
 * separate (`\n`), so stat block lines and list items keep their own line.
 */
export function markdownToDocBlocks(text: string): DocBlock[] {
  const out: DocBlock[] = []
  let body: string[] = []
  let fence = false
  const flush = () => {
    if (body.length) out.push({ text: body.join('\n'), level: 0 })
    body = []
  }
  for (const raw of text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence
      flush()
      continue
    }
    if (fence) {
      if (raw.trim()) body.push(raw.trim())
      continue
    }
    if (!raw.trim()) {
      flush()
      continue
    }
    const h = markdownHeading(raw)
    if (h) {
      flush()
      out.push(h)
      continue
    }
    // A table's alignment row sits inside the table; a rule ends the paragraph.
    if (raw.includes('|') && TABLE_ALIGN.test(raw)) continue
    if (isMarkdownRule(raw)) {
      flush()
      continue
    }
    const row = tableRow(raw)
    if (row !== null) {
      if (row) body.push(row)
      continue
    }
    const l = cleanInlineMarkdown(raw.trim())
    if (l.trim()) body.push(l.trim())
  }
  flush()
  return out
}
