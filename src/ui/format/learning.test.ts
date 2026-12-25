import { describe, expect, it } from 'vitest'
import { createWorld, stepN, TICKS_PER_DAY } from '../../sim/index.ts'
import { FIRST_STEPS, FIRST_TIME_TIPS, nextStep, stepsShownByWorld } from './learning.ts'

describe('learning curve', () => {
  it('first steps go one at a time, in order', () => {
    expect(nextStep(new Set())!.id).toBe('pace')
    expect(nextStep(new Set(['pace']))!.id).toBe('follow')
    expect(nextStep(new Set(['pace', 'follow', 'story']))!.id).toBe('answer') // skipped ahead: the earliest open step
    expect(nextStep(new Set(FIRST_STEPS.map((s) => s.id)))).toBeNull()
  })

  it('the world itself shows when a prayer was answered and a prophet chosen', () => {
    const s = createWorld({ seed: 'learning' })
    stepN(s, TICKS_PER_DAY)
    expect(stepsShownByWorld(s)).toEqual([]) // time passing teaches nothing by itself
    s.spirit.counters.omens = 1 // an omen nobody prayed for teaches nothing about answering (a playtest)
    expect(stepsShownByWorld(s)).toEqual([])
    s.spirit.counters.answered = 1
    s.spirit.prophetId = s.citizens[0]!.id
    expect(stepsShownByWorld(s)).toEqual(['answer', 'prophet'])
  })

  it('every moment kind has a first-time tip', () => {
    for (const tip of Object.values(FIRST_TIME_TIPS)) expect(tip.length).toBeGreaterThan(20)
  })
})
