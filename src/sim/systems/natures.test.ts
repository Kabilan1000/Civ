import { describe, expect, it } from 'vitest'
import {
  DOMAIN_OMENS,
  FIRST_FEVER_DAY,
  GOAL_PEACE,
  HARMONY_QUARREL_BELIEF,
  HEAL_ANSWERS_TRIBE_MAX_SICK,
  OMENS,
  QUARREL_PRAYER_AFFINITY,
  RAIN_WINTER_COST_STEP,
  TICKS_PER_DAY,
} from '../constants.ts'
import { remember } from '../citizens/memory.ts'
import type { Citizen, Prayer, WorldState } from '../types.ts'
import { createWorld, stepN } from '../world.ts'
import { updateIllness } from './illness.ts'
import { castOmen, chooseDomain, omenCost, rainsThisWinter } from './spirit.ts'

// Natures balanced, Calm that matters, winter as a decision (schema v21, after the round-3 design review:
// Healing nature ended with twice Harmony's people; triage that never cast Calm did as well as everyone).

const DAY = TICKS_PER_DAY
const WINTER = 36 * DAY // first dawn of winter, year 1
const living = (s: WorldState) => s.citizens.filter((c) => c.alive)
const tribePrayer = (s: WorldState, kind: Prayer['kind'], citizenId: number, extra: Partial<Prayer> = {}): Prayer => {
  const p: Prayer = { id: s.spirit.nextPrayerId++, scope: 'tribe', kind, citizenId, tick: s.tick, expiresTick: s.tick + 2 * DAY, ...extra }
  s.spirit.prayers.push(p)
  return p
}

describe('natures', () => {
  it('each nature halves its own omens: Healing only Healing, Harmony Calm, Blessing and Dream', () => {
    expect(DOMAIN_OMENS.healing).toEqual(['healing'])
    expect([...DOMAIN_OMENS.harmony].sort()).toEqual(['blessing', 'calm', 'dream'])
    const s = createWorld({ seed: 'natures-cost' })
    chooseDomain(s, 'harmony')
    expect(omenCost(s, 'dream')).toBe(Math.ceil(OMENS.dream.cost / 2))
    expect(omenCost(s, 'healing')).toBe(OMENS.healing.cost)
  })

  it('Harvest: the bushes stir in winter without rain; for any other nature they sleep', () => {
    const regrowth = (domain: 'harvest' | 'healing') => {
      const s = createWorld({ seed: 'natures-harvest' })
      s.spirit.domain = domain
      s.tick = WINTER + 2 * DAY + 50 // a Harvest step (every 288 ticks) falls at WINTER + 2 days + 96
      for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0
      const before = s.ledger.foodRegrown
      stepN(s, 100) // (within the day: jumping the clock ages the bushes out at the next dawn)
      return s.ledger.foodRegrown - before
    }
    expect(regrowth('healing')).toBe(0)
    expect(regrowth('harvest')).toBeGreaterThan(0)
  })

  it('Harmony: an answered quarrel lifts everyone’s belief a little; other natures only the pair', () => {
    const run = (domain: 'harmony' | 'healing') => {
      const s = createWorld({ seed: 'natures-harmony' })
      s.spirit.domain = domain
      s.spirit.faith = 20
      const [a, b] = s.citizens as Citizen[]
      a!.relationships[String(b!.id)] = { familiarity: 50, affinity: QUARREL_PRAYER_AFFINITY - 5, lastTick: 0 }
      remember(s, a!, 'argument', -0.5, { subjectId: b!.id })
      remember(s, b!, 'argument', -0.5, { subjectId: a!.id })
      tribePrayer(s, 'quarrel', a!.id, { otherId: b!.id, count: 2 })
      // …and the prophet's relay about the same pair: one Calm answers both, the gift still comes once.
      s.spirit.prayers.push({ id: s.spirit.nextPrayerId++, scope: 'person', kind: 'quarrel', citizenId: a!.id, otherId: b!.id, tick: s.tick, expiresTick: s.tick + 2 * DAY })
      const onlooker = s.citizens.find((c) => c !== a && c !== b && c.alive)!
      const before = onlooker.belief
      expect(castOmen(s, 'calm', { citizenId: a!.id, otherId: b!.id }).ok).toBe(true)
      expect(s.spirit.prayers).toEqual([])
      return onlooker.belief - before
    }
    expect(run('harmony') - run('healing')).toBe(HARMONY_QUARREL_BELIEF)
  })

  it('one Healing answers the tribe’s sickness petition only when few are sick now (not when it opened)', () => {
    const answered = (sick: number, openedWith = sick) => {
      const s = createWorld({ seed: 'natures-heal' })
      s.spirit.faith = 20
      for (const w of s.citizens.slice(0, sick)) {
        w.sickUntil = s.tick + 3 * DAY
        w.needs.health = 30
      }
      const c = s.citizens[0]!
      tribePrayer(s, 'sickness', c.id, { count: openedWith })
      castOmen(s, 'healing', { citizenId: c.id })
      return s.spirit.prayers.length === 0
    }
    expect(answered(HEAL_ANSWERS_TRIBE_MAX_SICK)).toBe(true)
    expect(answered(HEAL_ANSWERS_TRIBE_MAX_SICK + 1)).toBe(false)
    expect(answered(HEAL_ANSWERS_TRIBE_MAX_SICK, HEAL_ANSWERS_TRIBE_MAX_SICK + 3)).toBe(true) // others were healed since
  })
})

describe('winter as a decision', () => {
  it('each Rain sent this winter makes the next one dearer; a new winter starts fresh', () => {
    const s = createWorld({ seed: 'natures-rain' })
    s.spirit.unlocked.push('rain')
    s.spirit.faith = 40
    s.spirit.faithEarned = 40
    s.tick = WINTER + DAY
    const base = omenCost(s, 'rain')
    expect(castOmen(s, 'rain').ok).toBe(true)
    expect(rainsThisWinter(s)).toBe(1)
    expect(omenCost(s, 'rain')).toBe(base + RAIN_WINTER_COST_STEP)
    s.spirit.rainUntil = 0
    expect(castOmen(s, 'rain').ok).toBe(true)
    expect(omenCost(s, 'rain')).toBe(base + 2 * RAIN_WINTER_COST_STEP)
    s.tick = WINTER + 48 * DAY // the next winter
    expect(rainsThisWinter(s)).toBe(0)
    expect(omenCost(s, 'rain')).toBe(base)
    s.tick = WINTER + 20 * DAY // spring: rain is never dearer
    expect(omenCost(s, 'rain')).toBe(base)
  })
})

describe('the first fever', () => {
  it('if no one has prayed by the dawn of day 4, a founder falls ill (one draw); otherwise nothing extra', () => {
    const s = createWorld({ seed: 'natures-fever' })
    for (const c of s.citizens) c.sickUntil = null
    s.tick = (FIRST_FEVER_DAY - 1) * DAY
    const quiet = structuredClone(s)
    quiet.spirit.counters.prayers = 1 // the tribe has already prayed
    const nextDawn = structuredClone(s)
    nextDawn.tick += DAY // any other dawn: only the ordinary draws
    updateIllness(s)
    updateIllness(quiet)
    updateIllness(nextDawn)
    const sick = (w: WorldState) => living(w).filter((c) => c.sickUntil !== null).length
    expect(sick(s)).toBe(sick(quiet) + 1) // one founder, on top of the ordinary draws
    expect(sick(quiet)).toBe(sick(nextDawn)) // once someone has prayed (or on any other dawn), nothing extra
  })
})

describe('the peacemaker goal (age 3)', () => {
  it('counts the Calms the spirit has cast', async () => {
    const { GOALS } = await import('./goals.ts')
    const g = GOALS.find((x) => x.id === 'peacemaker')!
    const s = createWorld({ seed: 'natures-peace' })
    expect(g.age).toBe(3)
    for (let i = 0; i < GOAL_PEACE; i++) s.spirit.acts.push({ tick: 0, omen: i === 0 ? 'healing' : 'calm', answered: 0, misread: false })
    expect(g.progress(s)).toEqual({ have: GOAL_PEACE - 1, need: GOAL_PEACE })
    s.spirit.acts.push({ tick: 0, omen: 'calm', answered: 0, misread: false })
    expect(g.progress(s)).toEqual({ have: GOAL_PEACE, need: GOAL_PEACE })
  })
})
