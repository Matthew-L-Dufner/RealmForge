import { describe, expect, it } from 'vitest'
import { characterFromFormFields } from '../src/renderer/lib/characterSheet'

describe('character sheet form fields', () => {
  it('reads a D&D Beyond export', () => {
    const pc = characterFromFormFields({
      CharacterName: 'Mira Thorn',
      'CLASS  LEVEL': 'Wizard 4 / Fighter 1',
      'PLAYER NAME': 'Sam',
      RACE: 'High Elf',
      BACKGROUND: 'Sage',
      'EXPERIENCE POINTS': '6,500',
      STR: '8', STRmod: '-1', DEX: '14', CON: '13', INT: '18', WIS: '12', CHA: '10',
      AC: '12', Init: '+2', Speed: '30 ft. (Walking)', MaxHP: '27',
      Passive1: '13', Passive2: '11', Passive3: '16',
      AdditionalSenses: 'Darkvision 60 ft.',
      spellSaveDC0: '15',
      GP: '1,250', SP: '4',
      FeaturesTraits1: 'Arcane Recovery', FeaturesTraits2: 'Second Wind',
      Equipment: 'Spellbook'
    })!
    expect(pc).toMatchObject({
      name: 'Mira Thorn',
      player: 'Sam',
      species: 'High Elf',
      classes: 'Wizard 4 / Fighter 1',
      ac: 12,
      hpMax: 27,
      speed: 30,
      initiativeBonus: 2,
      passivePerception: 13,
      passiveInsight: 11,
      passiveInvestigation: 16,
      spellSaveDc: 15,
      senses: 'Darkvision 60 ft.',
      xp: 6500
    })
    expect(pc.abilities).toEqual({ str: 8, dex: 14, con: 13, int: 18, wis: 12, cha: 10 })
    expect(pc.coins).toMatchObject({ gp: 1250, sp: 4 })
    expect(pc.notes).toContain('## Features & traits')
    expect(pc.notes).toContain('Arcane Recovery\n\nSecond Wind')
    expect(pc.notes).toContain('Sage')
  })

  it('reads the official fillable sheet and milestone XP', () => {
    const pc = characterFromFormFields({ CharacterName: 'Bram', ClassLevel: 'Cleric 3', 'Race ': 'Dwarf', XP: 'Milestone', HPMax: '24', Initiative: '-1', Passive: '14', STR: '14', DEX: '8', CON: '15', INT: '10', WIS: '16', CHA: '12' })!
    expect(pc).toMatchObject({ species: 'Dwarf', hpMax: 24, initiativeBonus: -1, passivePerception: 14, xp: 0 })
  })

  it('ignores ordinary forms', () => {
    expect(characterFromFormFields({ Name: 'Jo', Address: '1 Road' })).toBeNull()
    expect(characterFromFormFields({})).toBeNull()
  })
})
