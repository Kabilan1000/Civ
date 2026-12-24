import { describe, expect, it } from 'vitest'
import { createWorld, stepN, TICKS_PER_DAY } from '../../sim/index.ts'
import { FIRST_STEPS, FIRST_TIME_TIPS, newlyUnlocked, nextStep, stepsShownByWorld, unlockedOmens } from './learning.ts'

describe('learning curve', () => {
  it('first steps go one at a time, in order', () => {
    expect(nextStep(new Set())!.id).toBe('pace')
    expect(nextStep(new Set(['pace']))!.id).toBe('follow')
    expect(nextStep(new Set(['pace', 'follow', 'story']))!.id).toBe('answer') // skipped ahead: the earliest open step
    expect(nextStep(new Set(FIRST_STEPS.map((s) => s.id)))).toBeNull()
  })

  it('the world itself shows when an omen was cast and a prophet chosen', () => {
    const s = createWorld({ seed: 'learning' })
    stepN(s, TICKS_PER_DAY)
    expect(stepsShownByWorld(s)).toEqual([]) // time passing teaches nothing by itself
    s.spirit.counters.omens = 1
    s.spirit.prophetId = s.citizens[0]!.id
    expect(stepsShownByWorld(s)).toEqual(['answer', 'prophet'])
  })

  it('new omens are announced exactly when their threshold is crossed', () => {
    expect(unlockedOmens(0)).toEqual(['dream'])
    expect(newlyUnlocked(5, 6)).toEqual(['calm'])
    expect(newlyUnlocked(6, 6)).toEqual([])
    expect(newlyUnlocked(10, 60)).toEqual(['healing', 'plenty', 'rain'])
    expect(newlyUnlocked(0, 1)).toEqual([]) // dream needs no announcement: it is there from the start
  })

  it('every moment kind has a first-time tip', () => {
    for (const tip of Object.values(FIRST_TIME_TIPS)) expect(tip.length).toBeGreaterThan(20)
  })
})
