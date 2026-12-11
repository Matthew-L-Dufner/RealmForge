/**
 * Rebuilds reading order from positioned PDF text (pdf.js `getTextContent()` items): lines,
 * two-column page layouts (common in adventure books), paragraphs and headings by font size.
 * Pure — the pdf.js loading lives in `components/import/pdfExtract.ts`.
 */
import type { DocBlock } from '@shared/importBundle'

export interface PdfTextItem {
  str: string
  /** Left edge, PDF units (origin bottom-left). */
  x: number
  /** Baseline. */
  y: number
  width: number
  /** Font size. */
  size: number
}

export interface PdfPage {
  width: number
  height: number
  items: PdfTextItem[]
}

interface Line {
  x: number
  y: number
  right: number
  size: number
  text: string
  page: number
}

/** Groups items on (nearly) the same baseline into lines, left to right. */
function toLines(items: PdfTextItem[], page: number): Line[] {
  const sorted = items.filter((i) => i.str.trim() || i.str === ' ').sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: { items: PdfTextItem[]; y: number; size: number; right: number }[] = []
  for (const it of sorted) {
    // Same baseline *and* close enough horizontally: text in the other column is a different line.
    const line = lines.find(
      (l) => Math.abs(l.y - it.y) <= Math.max(2, Math.min(l.size, it.size) * 0.45) && it.x - l.right < Math.max(l.size, it.size) * 2.5
    )
    if (line) {
      line.items.push(it)
      line.size = Math.max(line.size, it.size)
      line.right = Math.max(line.right, it.x + it.width)
    } else lines.push({ items: [it], y: it.y, size: it.size, right: it.x + it.width })
  }
  return lines.map((l) => {
    const its = l.items.sort((a, b) => a.x - b.x)
    let text = ''
    let lastRight = -Infinity
    for (const it of its) {
      if (text && it.x - lastRight > it.size * 0.15 && !text.endsWith(' ') && !it.str.startsWith(' ')) text += ' '
      text += it.str
      lastRight = Math.max(lastRight, it.x + it.width)
    }
    // Use the dominant (most characters) size, so a large drop cap doesn't make the line a heading.
    const bySize = new Map<number, number>()
    for (const it of its) bySize.set(Math.round(it.size * 2) / 2, (bySize.get(Math.round(it.size * 2) / 2) ?? 0) + it.str.length)
    const size = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? l.size
    return { x: its[0]!.x, y: l.y, right: lastRight, size, text: text.replace(/\s+/g, ' ').trim(), page }
  })
}

/**
 * Splits a page into columns when nearly no line crosses the middle gutter, then reads the
 * left column before the right one. Full-width lines (titles) keep their position.
 */
function readingOrder(lines: Line[], pageWidth: number): Line[] {
  if (lines.length < 8) return lines.sort((a, b) => b.y - a.y || a.x - b.x)
  const mid = pageWidth / 2
  const crossing = lines.filter((l) => l.x < mid - 6 && l.right > mid + 6)
  const left = lines.filter((l) => l.right <= mid + 6)
  const right = lines.filter((l) => l.x >= mid - 6)
  if (crossing.length > lines.length * 0.15 || left.length < 3 || right.length < 3) return lines.sort((a, b) => b.y - a.y || a.x - b.x)
  // Full-width lines split the page into horizontal bands; each band is read left column then right.
  const out: Line[] = []
  const breaks = crossing.sort((a, b) => b.y - a.y)
  let top = Infinity
  for (const br of [...breaks, null]) {
    const bottom = br ? br.y : -Infinity
    const inBand = (l: Line) => l.y < top && l.y > bottom
    out.push(...left.filter(inBand).sort((a, b) => b.y - a.y), ...right.filter(inBand).sort((a, b) => b.y - a.y))
    if (br) out.push(br)
    top = bottom
  }
  return out
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)]! : 10
}

/** Converts pages of positioned text into paragraphs and headings. */
export function pdfToBlocks(pages: PdfPage[]): DocBlock[] {
  const ordered = pages.flatMap((p, i) => readingOrder(toLines(p.items, i + 1), p.width)).filter((l) => l.text)
  if (ordered.length === 0) return []

  // Drop running headers/footers and page numbers: identical short lines on many pages.
  const seen = new Map<string, Set<number>>()
  for (const l of ordered) {
    const k = l.text.replace(/\d+/g, '#')
    if (l.text.length <= 60) (seen.get(k) ?? seen.set(k, new Set()).get(k)!).add(l.page)
  }
  const repeated = (l: Line) => {
    const n = seen.get(l.text.replace(/\d+/g, '#'))?.size ?? 0
    return (pages.length >= 4 && n >= Math.max(3, pages.length * 0.4)) || /^\d{1,4}$/.test(l.text)
  }
  const lines = ordered.filter((l) => !repeated(l))

  // Body size = the size covering the most characters; larger sizes rank as heading levels.
  const chars = new Map<number, number>()
  for (const l of lines) chars.set(l.size, (chars.get(l.size) ?? 0) + l.text.length)
  const body = [...chars.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? median(lines.map((l) => l.size))
  const headingSizes = [...new Set(lines.filter((l) => l.size >= body * 1.18).map((l) => l.size))].sort((a, b) => b - a).slice(0, 5)
  const levelOf = (l: Line) => {
    const i = headingSizes.indexOf(l.size)
    return i < 0 || l.text.length > 120 ? 0 : i + 1
  }

  const blocks: DocBlock[] = []
  let prev: Line | null = null
  for (const l of lines) {
    const level = levelOf(l)
    const last = blocks[blocks.length - 1]
    const gap = prev && prev.page === l.page ? prev.y - l.y : 0
    const sameParagraph =
      last &&
      prev &&
      last.level === level &&
      (level > 0
        ? gap > 0 && gap < l.size * 1.6 // multi-line heading
        : (prev.page !== l.page || (gap > 0 && gap < l.size * 1.75)) && Math.abs(prev.size - l.size) < 0.6)
    if (sameParagraph) {
      // A hyphen at the line end usually splits a word.
      last.text = /[a-z]-$/.test(last.text) && /^[a-z]/.test(l.text) ? last.text.slice(0, -1) + l.text : `${last.text}\n${l.text}`
    } else blocks.push({ text: l.text, level, size: l.size, page: l.page })
    prev = l
  }
  return blocks
}
