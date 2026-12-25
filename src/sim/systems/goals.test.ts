import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from '../constants.ts'
import { deserialize, serialize } from '../serialize.ts'
import type { WorldState } from '../types.ts'
import { createWorld, stepN } from '../world.ts'
import { checkGoals, currentAge, GOALS } from './goals.ts'
import { castOmen, chooseDomain, omenCost, updateSpirit } from './spirit.ts'

const DAY = TICKS_PER_DAY

describe('tribe goals', () => {
  it('a new spirit has Dream and Calm; answering the first prayer unlocks Healing at once', () => {
    const s = createWorld({ seed: 'goals-first' })
    expect(s.spirit.unlocked).toEqual(['dream', 'calm'])
    expect(currentAge(s)).toBe(1)
    s.spirit.faith = 10
    expect(castOmen(s, 'healing', { citizenId: s.citizens[0]!.id })).toEqual({ ok: false, reason: 'not unlocked yet: reach the tribe goal that grants it' })
    s.citizens[1]!.needs.energy = 5
    s.spirit.prophetId = s.citizens[2]!.id // a sure prophet relays a weariness prayer
    s.citizens[2]!.belief = 100
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers.map((p) => [p.scope, p.kind])).toEqual([['person', 'weariness']])
    const r = castOmen(s, 'dream', { citizenId: s.citizens[1]!.id })
    expect(r.ok && r.act.answered).toBe(1)
    expect(s.spirit.goals.map((g) => g.id)).toContain('firstAnswer') // reached at once, not at the next dawn
    expect(s.spirit.unlocked).toContain('healing')
    expect(s.events.some((e) => e.kind === 'goalReached' && e.data?.goal === 'firstAnswer' && e.data?.unlock === 'healing')).toBe(true)
  })

  it('goals are reached age by age: a later age waits even when its goals are already met', () => {
    const s = createWorld({ seed: 'goals-ages' })
    for (const c of s.citizens) c.belief = 50 // devotion (age 2) is met...
    checkGoals(s)
    expect(s.spirit.goals.map((g) => g.id)).not.toContain('devotion') // ...but age 1 isn't done
    s.spirit.counters.answered = 1
    s.spirit.counters.prophets = 1
    s.population.counters.births = 1
    checkGoals(s)
    const reached = s.spirit.goals.map((g) => g.id)
    expect(reached.slice(0, 3)).toEqual(['firstAnswer', 'prophet', 'firstBirth'])
    expect(reached).toContain('devotion') // age 2 opened at once and its met goal was reached
    expect(s.spirit.unlocked).toEqual(['dream', 'calm', 'healing', 'plenty'])
    expect(s.spirit.faith).toBe(5 + 15) // the first birth's reward, and devotion's
    expect(currentAge(s)).toBe(2)
  })

  it('every goal has a reward and a progress that a fresh world can read', () => {
    const s = createWorld({ seed: 'goals-progress' })
    for (const g of GOALS) {
      const { have, need } = g.progress(s)
      expect(need).toBeGreaterThan(0)
      expect(have).toBeGreaterThanOrEqual(0)
      expect(g.reward.unlock ?? g.reward.faith).toBeTruthy()
    }
  })
})

describe("the spirit's nature", () => {
  it('omens of its nature cost half (rounded up); it is chosen once and recorded', () => {
    const s = createWorld({ seed: 'domain' })
    expect(omenCost(s, 'plenty')).toBe(5)
    expect(chooseDomain(s, 'harvest').ok).toBe(true)
    expect(omenCost(s, 'plenty')).toBe(3)
    expect(omenCost(s, 'rain')).toBe(3)
    expect(omenCost(s, 'healing')).toBe(4)
    expect(chooseDomain(s, 'healing').ok).toBe(false)
    expect(s.spirit.domainTick).toBe(s.tick)
    expect(deserialize(serialize(s)).spirit.domain).toBe('harvest')
  })
})

describe('blessings', () => {
  function blessedWorld(): WorldState {
    const s = createWorld({ seed: 'blessing' })
    s.spirit.faith = 500
    s.spirit.faithEarned = 500
    s.spirit.unlocked = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing']
    return s
  }

  it('raises diligence and resilience by 0.2 (to at most 1) and marks the person blessed', () => {
    const s = blessedWorld()
    const c = s.citizens[0]!
    c.personality.diligence = 0.5
    c.personality.resilience = 0.9
    const r = castOmen(s, 'blessing', { citizenId: c.id })
    expect(r.ok && r.act.effect).toEqual({ diligenceFrom: 0.5, diligenceTo: 0.7, resilienceFrom: 0.9, resilienceTo: 1 })
    expect(c.blessed).toBe(true)
    expect(castOmen(s, 'blessing', { citizenId: c.id }).ok).toBe(false) // once
  })

  it('children of the blessed are born blessed, and it is counted', () => {
    const s = blessedWorld()
    for (const c of s.citizens) castOmen(s, 'blessing', { citizenId: c.id })
    stepN(s, 40 * DAY)
    const born = s.citizens.filter((c) => c.parentIds !== null)
    expect(born.length).toBeGreaterThan(0)
    expect(born.every((c) => c.blessed)).toBe(true)
    expect(s.spirit.counters.bornBlessed).toBe(born.length)
    expect(born[0]!.life[0]!.data).toEqual({ blessed: 1 })
  })
})
