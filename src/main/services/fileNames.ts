/** Turns a user-supplied name into a safe Windows/macOS/Linux folder or file name. */
export function sanitizeFolderName(name: string, fallback = 'World'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
  const reserved = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i
  if (!cleaned || reserved.test(cleaned)) return fallback
  return cleaned.slice(0, 80)
}
