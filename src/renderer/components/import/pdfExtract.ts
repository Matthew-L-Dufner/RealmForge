import type { DocBlock } from '@shared/importBundle'
import { pdfToBlocks, type PdfPage } from '../../lib/pdfLayout'

/**
 * Extracts positioned text from a PDF with pdf.js (lazy-loaded; its worker is bundled, so
 * nothing is fetched at runtime) and rebuilds paragraphs and headings with `pdfToBlocks`.
 */
export async function extractPdf(data: Uint8Array, onProgress?: (page: number, total: number) => void): Promise<{ blocks: DocBlock[]; pages: number; fields: Record<string, string> }> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const doc = await pdfjs.getDocument({
    data,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false
  }).promise
  try {
    const pages: PdfPage[] = []
    // Fillable form fields (character sheets): name → value, first non-empty value wins.
    const fields: Record<string, string> = {}
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const viewport = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const items = content.items.flatMap((it) => {
        if (!('str' in it) || !it.str) return []
        const [a, b, , , e, f] = it.transform as number[]
        return [{ str: it.str, x: e!, y: f!, width: it.width, size: Math.hypot(a!, b!) || it.height || 10 }]
      })
      for (const a of (await page.getAnnotations()) as { fieldName?: unknown; fieldValue?: unknown }[]) {
        if (typeof a.fieldName !== 'string') continue
        const v = Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : typeof a.fieldValue === 'string' ? a.fieldValue : ''
        if (v.trim() && !fields[a.fieldName]) fields[a.fieldName] = v
      }
      pages.push({ width: viewport.width, height: viewport.height, items })
      page.cleanup()
      onProgress?.(n, doc.numPages)
    }
    return { blocks: pdfToBlocks(pages), pages: doc.numPages, fields }
  } finally {
    void doc.loadingTask.destroy()
  }
}
