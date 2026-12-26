import { describe, expect, it } from 'vitest'
import { THANKS_FAITH, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, serialize } from '../serialize.ts'
import type { WorldState } from '../types.ts'
import { createWorld, stepN } from '../world.ts'
import { checkGoals, currentAge, GOALS } from './goals.ts'
import { castOmen, chooseDomain, omenCost, updateSpirit } from './spirit.ts'

const DAY = TICKS_PER_DAY

describe('tribe goals', () => {
  it('a new spirit can answer every kind of petition; answering the first prayer reaches a goal at once', () => {
    const s = createWorld({ seed: 'goals-first' })
    expect(s.spirit.unlocked).toEqual(['dream', 'calm', 'healing', 'plenty'])
    expect(currentAge(s)).toBe(1)
    s.spirit.faith = 10
    expect(castOmen(s, 'blessing', { citizenId: s.citizens[0]!.id })).toEqual({ ok: false, reason: 'not unlocked yet: reach the tribe goal that grants it' })
    s.citizens[1]!.needs.energy = 5
    s.spirit.prophetId = s.citizens[2]!.id // a sure prophet relays a weariness prayer
    s.citizens[2]!.belief = 100
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers.map((p) => [p.scope, p.kind])).toEqual([['person', 'weariness']])
    const before = s.spirit.faith
    const r = castOmen(s, 'dream', { citizenId: s.citizens[1]!.id })
    expect(r.ok && r.act.answered).toBe(1)
    expect(s.spirit.goals.map((g) => g.id)).toContain('firstAnswer') // reached at once, not at the next dawn
    expect(s.spirit.faith).toBe(before - 2 + Math.min(THANKS_FAITH, 2 - 1)) // dream's cost, the thanks (never more than cost − 1); the goal's reward is Rain (in time for the first winter)
    expect(s.spirit.unlocked).toContain('rain')
    expect(s.events.some((e) => e.kind === 'goalReached' && e.data?.goal === 'firstAnswer' && e.data?.unlock === 'rain')).toBe(true)
  })

  it('goals are reached age by age: a later age waits even when its goals are already met', () => {
    const s = createWorld({ seed: 'goals-ages' })
    for (const c of s.citizens) c.homeId = 1 // everyone housed: an age-2 goal is met...
    checkGoals(s)
    expect(s.spirit.goals.map((g) => g.id)).not.toContain('homes') // ...but age 1 isn't done
    s.spirit.counters.answered = 1
    s.spirit.counters.prophets = 1
    s.population.counters.births = 1
    const faith = s.spirit.faith
    checkGoals(s)
    const reached = s.spirit.goals.map((g) => g.id)
    expect(reached).toEqual(['firstAnswer', 'prophet', 'firstBirth', 'homes']) // age 2 opened at once
    expect(s.spirit.unlocked).toEqual(['dream', 'calm', 'healing', 'plenty', 'rain'])
    expect(s.spirit.faith).toBe(faith + 5) // the first answer's reward (the others enlarge the vessel)
    expect(currentAge(s)).toBe(2)
  })


  it('a child of the island who died before coming of age does not count', () => {
    const s = createWorld({ seed: 'goals-dead-child' })
    const cameOfAge = GOALS.find((g) => g.id === 'cameOfAge')!
    const kid = s.citizens[0]!
    kid.parentIds = [s.citizens[1]!.id, s.citizens[2]!.id] // born here, already grown
    expect(cameOfAge.progress(s).have).toBe(1)
    kid.alive = false
    expect(cameOfAge.progress(s).have).toBe(0)
  })

  it('every goal has a reward and a progress that a fresh world can read', () => {
    const s = createWorld({ seed: 'goals-progress' })
    for (const g of GOALS) {
      const { have, need } = g.progress(s)
      expect(need).toBeGreaterThan(0)
      expect(have).toBeGreaterThanOrEqual(0)
      expect(g.reward.unlock ?? g.reward.faith ?? g.reward.vessel).toBeTruthy()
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

  it('children of the blessed are born blessed — one blessed parent is enough — and it is counted', () => {
    const s = blessedWorld()
    s.citizens.forEach((c, i) => i % 2 === 0 && castOmen(s, 'blessing', { citizenId: c.id }))
    stepN(s, 60 * DAY)
    const known = (id: number) => s.citizens.some((c) => c.id === id)
    const born = s.citizens.filter((c) => c.parentIds !== null && c.parentIds.every(known)) // parents not yet archived
    expect(born.length).toBeGreaterThan(0)
    const byIdBlessed = (id: number) => s.citizens.find((c) => c.id === id)!.blessed
    for (const c of born) expect(c.blessed).toBe(c.parentIds!.some(byIdBlessed))
    const blessedBorn = born.filter((c) => c.blessed)
    expect(blessedBorn.length).toBeGreaterThan(0)
    expect(born.some((c) => c.parentIds!.filter(byIdBlessed).length === 1 && c.blessed)).toBe(true)
    expect(s.spirit.counters.bornBlessed).toBe(s.citizens.filter((c) => c.parentIds !== null && c.blessed).length)
    expect(blessedBorn[0]!.life[0]!.data).toEqual({ blessed: 1 })
  })

})
