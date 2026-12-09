import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createUrlGuard } from '../src/main/services/urlGuard'

const rendererDir = path.resolve('/app/resources/app.asar/out/renderer')
const page = (rel: string): string => pathToFileURL(path.join(rendererDir, rel)).href

describe('createUrlGuard (production)', () => {
  const isTrusted = createUrlGuard({ rendererDir })

  it('accepts the bundled pages', () => {
    expect(isTrusted(page('renderer/index.html'))).toBe(true)
    expect(isTrusted(page('player-view/index.html') + '#map')).toBe(true)
  })

  it('rejects other files, remote pages and garbage', () => {
    expect(isTrusted(pathToFileURL(path.resolve('/etc/passwd')).href)).toBe(false)
    expect(isTrusted(pathToFileURL(path.resolve('/app/resources/app.asar/out/renderer-evil/x.html')).href)).toBe(false)
    expect(isTrusted(page('../main/index.js'))).toBe(false)
    expect(isTrusted(pathToFileURL(rendererDir).href)).toBe(false)
    expect(isTrusted('https://example.com/renderer/index.html')).toBe(false)
    expect(isTrusted('rforge-asset://world/maps/a.png')).toBe(false)
    expect(isTrusted('not a url')).toBe(false)
  })
})

describe('createUrlGuard (dev server)', () => {
  const isTrusted = createUrlGuard({ devUrl: 'http://localhost:5173', rendererDir })

  it('accepts only the dev-server origin', () => {
    expect(isTrusted('http://localhost:5173/renderer/index.html')).toBe(true)
    expect(isTrusted('http://localhost:5174/renderer/index.html')).toBe(false)
    expect(isTrusted('http://localhost:5173.evil.com/')).toBe(false)
    expect(isTrusted(page('renderer/index.html'))).toBe(false)
  })
})
