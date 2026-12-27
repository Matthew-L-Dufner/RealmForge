import { describe, expect, it } from 'vitest'
import { floorsFromNames, guessFloor, type FloorRow } from '../src/renderer/lib/floorNames'
import { mapFromImage } from '../src/renderer/lib/importReview'

describe('floors from file names', () => {
  it('reads floor words at the end of a name', () => {
    expect(guessFloor('Old Mill - Loft')).toEqual({ building: 'Old Mill', floor: null, dir: 'up', label: 'Loft' })
    expect(guessFloor('Old Mill (Floor 2)')).toEqual({ building: 'Old Mill', floor: 2, dir: null, label: '' })
    expect(guessFloor('Old Mill - Wine cellar')).toEqual({ building: 'Old Mill', floor: -1, dir: null, label: 'Wine Cellar' })
    expect(guessFloor('Tower_L2')).toMatchObject({ building: 'Tower', floor: 2 })
    expect(guessFloor('Tower B1')).toMatchObject({ building: 'Tower', floor: -1 })
    expect(guessFloor('Inn, ground floor')).toMatchObject({ building: 'Inn', floor: 0 })
    expect(guessFloor('Keep 2nd floor')).toMatchObject({ building: 'Keep', floor: 2 })
    expect(guessFloor('Temple Crypt')).toMatchObject({ building: 'Temple', dir: 'down', label: 'Crypt' })
    // A name that is only a floor word belongs to its folder.
    expect(guessFloor('Upstairs', 'Maps/Old Mill')).toMatchObject({ building: 'Old Mill', dir: 'up' })
    expect(guessFloor('Upstairs')).toBeNull()
    for (const name of ['Brindle Vale', 'Room 12', 'Tower 2', 'Floorboards', 'Gallery of Mirrors']) expect(guessFloor(name)).toBeNull()
  })

  const row = (uid: string, name: string, file = `${name}.png`): FloorRow => ({ uid, name, file, map: mapFromImage(name, 'data:image/png;base64,AA==') })
  const by = (changes: ReturnType<typeof floorsFromNames>) => Object.fromEntries(changes.map((c) => [c.uid, [c.name, c.map.floor, c.map.floorOf ?? null, c.map.floorName ?? '']]))

  it('groups the floors of one building with the map named like it', () => {
    const changes = floorsFromNames([row('a', 'Old Mill'), row('b', 'Old Mill - Loft'), row('c', 'Old Mill (Cellar)'), row('d', 'Old Mill - Floor 2'), row('e', 'Hilltop')])
    expect(by(changes)).toEqual({
      a: ['Old Mill', 0, null, ''],
      b: ['Old Mill - Loft', 1, 'Old Mill', 'Loft'],
      c: ['Old Mill (Cellar)', -1, 'Old Mill', 'Cellar'],
      d: ['Old Mill - Floor 2', 2, 'Old Mill', '']
    })
  })

  it('names floor-word files after their folder, keeps the first of a number and needs two floors', () => {
    const changes = floorsFromNames([row('a', 'Ground', 'Old Mill/Ground.png'), row('b', 'Upstairs', 'Old Mill/Upstairs.png'), row('c', 'Level 1', 'Old Mill/Level 1.png')])
    expect(by(changes)).toEqual({ a: ['Old Mill', 0, null, ''], c: ['Old Mill – Floor 1', 1, 'Old Mill', ''], b: ['Old Mill – Upstairs', 2, 'Old Mill', 'Upstairs'] })
    // No ground floor: the one nearest the ground leads, the upper of two as near.
    expect(by(floorsFromNames([row('a', 'Keep B1'), row('b', 'Keep L1')]))).toEqual({ b: ['Keep L1', 1, null, ''], a: ['Keep B1', -1, 'Keep L1', ''] })
    expect(floorsFromNames([row('a', 'Tower - Loft'), row('b', 'Old Mill')])).toEqual([])
    // Rows a bundle already made floors stay as they are.
    const given = { ...row('a', 'Old Mill - Loft'), map: { ...row('a', 'x').map, floor: 3 } }
    expect(floorsFromNames([given, row('b', 'Old Mill')])).toEqual([])
  })
})

describe('floors in the folder review', () => {
  it('makes a building of folder images, updating a map the world already has', async () => {
    const { combineParts, imageReview, withFloorGuesses } = await import('../src/renderer/lib/folderImport')
    const { fromReview } = await import('../src/renderer/lib/importReview')
    const existing = { wiki: new Set<string>(), creature: new Set<string>(), quest: new Set<string>(), table: new Set<string>(), map: new Set(['old mill']) }
    const img = (path: string) => ({ path, format: 'png' as const, width: 2400, height: 1800, dataUrl: 'data:image/png;base64,AA==' })
    const parts = ['Maps/Old Mill.png', 'Maps/Old Mill - Loft.png', 'Maps/Hilltop.png'].map((file) => ({ file, items: imageReview(img(file), existing), image: true }))
    const before = combineParts(parts)
    expect(before.map((r) => [r.name, r.include, r.exists])).toEqual([['Old Mill', false, true], ['Old Mill - Loft', true, false], ['Hilltop', true, false]])
    const rows = withFloorGuesses(before, existing.map)
    expect(rows.map((r) => [r.name, r.include, r.updates ?? null, r.source.map?.floor ?? null, r.source.map?.floorOf ?? null])).toEqual([
      ['Old Mill', true, 'Old Mill', 0, null],
      ['Old Mill - Loft', true, null, 1, 'Old Mill'],
      ['Hilltop', true, null, null, null]
    ])
    const bundle = fromReview(rows, 'Folder')
    expect(bundle.maps.map((m) => [m.name, !!m.image, m.floorOf ?? null])).toEqual([['Old Mill', false, null], ['Old Mill - Loft', true, 'Old Mill'], ['Hilltop', true, null]])
  })
})
