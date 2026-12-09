import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  deleteAssetFile,
  importAssetFile,
  resolveAssetPath,
  writeAssetBuffer
} from '../src/main/services/assetStore'
import { makeTempDir, removeDir } from './helpers'

let dir: string
beforeEach(() => {
  dir = makeTempDir()
})
afterEach(() => removeDir(dir))

describe('assetStore', () => {
  it('resolves paths inside the campaign folder', () => {
    expect(resolveAssetPath(dir, 'maps/a.png')).toBe(path.join(dir, 'maps', 'a.png'))
    expect(resolveAssetPath(dir, 'maps/My%20Map.png')).toBe(path.join(dir, 'maps', 'My Map.png'))
  })

  it('blocks path traversal and absolute paths', () => {
    expect(resolveAssetPath(dir, '../secret.txt')).toBeNull()
    expect(resolveAssetPath(dir, 'maps/../../secret.txt')).toBeNull()
    expect(resolveAssetPath(dir, '%2e%2e/secret.txt')).toBeNull()
    expect(resolveAssetPath(dir, '..%5Csecret.txt')).toBeNull()
    expect(resolveAssetPath(dir, 'C:/Windows/win.ini')).toBeNull()
    expect(resolveAssetPath(dir, '')).toBeNull()
    expect(resolveAssetPath(dir, '%E0%A4%A')).toBeNull()
  })

  it('imports, writes and deletes assets with portable paths', () => {
    const src = path.join(dir, 'source.PNG')
    fs.writeFileSync(src, 'x')
    const rel = importAssetFile(dir, src, 'maps')
    expect(rel).toMatch(/^maps\/[0-9a-f-]{36}\.png$/)
    expect(fs.existsSync(resolveAssetPath(dir, rel)!)).toBe(true)

    const rel2 = writeAssetBuffer(dir, Buffer.from('y'), 'tokens', '.webp')
    expect(rel2).toMatch(/^tokens\/.+\.webp$/)

    deleteAssetFile(dir, rel)
    expect(fs.existsSync(resolveAssetPath(dir, rel)!)).toBe(false)
  })
})
