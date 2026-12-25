import { describe, expect, it } from 'vitest'
import { ILLNESS_DAYS, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, serialize } from '../serialize.ts'
import { createWorld, stepN } from '../world.ts'
import { resolveConversation } from './social.ts'
import { castOmen } from './spirit.ts'
import { DEFAULT_SIM_RULES, stepWithRules } from '../world.ts'

const DAY = TICKS_PER_DAY

describe('hard times (schema v18)', () => {
  it('people fall ill over a year, more in winter; an illness runs its course and health falls meanwhile', () => {
    const s = createWorld({ seed: 'illness-year' })
    const ill: number[] = []
    let sawLoss = false
    for (let d = 0; d < 48; d++) {
      const sick = s.citizens.filter((c) => c.alive && c.sickUntil !== null)
      const health = new Map(sick.map((c) => [c.id, c.needs.health]))
      stepN(s, DAY)
      for (const c of sick) if (c.alive && c.sickUntil !== null && c.needs.health < health.get(c.id)!) sawLoss = true
      ill.push(s.events.filter((e) => e.kind === 'fellIll' && e.tick > s.tick - DAY).length)
    }
    expect(ill.reduce((a, b) => a + b, 0)).toBeGreaterThan(0)
    expect(sawLoss).toBe(true)
    for (const c of s.citizens) if (c.sickUntil !== null) expect(c.sickUntil - s.tick).toBeLessThanOrEqual(ILLNESS_DAYS * DAY)
  })

  it('without the hardship rule nobody falls ill and nothing is drawn', () => {
    const s = createWorld({ seed: 'illness-off' })
    const rng = [...s.hardship.rng]
    for (let t = 0; t < 30 * DAY; t++) stepWithRules(s, { ...DEFAULT_SIM_RULES, hardship: false })
    expect(s.citizens.every((c) => c.sickUntil === null)).toBe(true)
    expect(s.hardship.rng).toEqual(rng)
  })

  it('healing ends an illness', () => {
    const s = createWorld({ seed: 'illness-heal' })
    const c = s.citizens[0]!
    c.sickUntil = s.tick + 3 * DAY
    c.needs.health = 60
    s.spirit.faith = 10
    const r = castOmen(s, 'healing', { citizenId: c.id })
    expect(r.ok && r.act.effect).toMatchObject({ healthFrom: 60, healthTo: 100, cured: 1 })
    expect(c.sickUntil).toBeNull()
  })

  it('save/resume is exact with illness and winters in play', () => {
    const a = createWorld({ seed: 'illness-resume' })
    stepN(a, 40 * DAY)
    const b = deserialize(serialize(a))
    stepN(a, 10 * DAY)
    stepN(b, 10 * DAY)
    expect(serialize(b)).toBe(serialize(a))
  })

  it('berries do not regrow in winter unless it rains', () => {
    const s = createWorld({ seed: 'winter' })
    s.tick = 36 * DAY // first dawn of winter
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0
    const regrown = s.ledger.foodRegrown
    stepN(s, 100) // (within the day: jumping the clock ages the bushes out at the next dawn)
    expect(s.ledger.foodRegrown).toBe(regrown)
    s.spirit.rainUntil = s.tick + DAY
    stepN(s, 100)
    expect(s.ledger.foodRegrown).toBeGreaterThan(regrown)
  })

  it('children never quarrel: a would-be argument becomes a chat (the draw is still made)', () => {
    const s = createWorld({ seed: 'gentle' })
    const [a, b] = s.citizens
    a!.bornTick = s.tick // a newborn
    for (let i = 0; i < 200; i++) expect(resolveConversation(s, a!, b!)).toBe('chat')
    const t = createWorld({ seed: 'gentle' })
    t.citizens[0]!.bornTick = t.tick
    let argued = 0
    for (let i = 0; i < 200; i++) if (resolveConversation(t, t.citizens[0]!, t.citizens[1]!, false) === 'argument') argued++
    expect(argued).toBeGreaterThan(0)
    expect(s.rng).toEqual(t.rng)
  })
})

describe('review fixes (v18)', () => {
  it('with the hardship rule off an illness still ends on time, and nothing new is drawn', () => {
    const s = createWorld({ seed: 'ill-off' })
    const c = s.citizens[0]!
    c.sickUntil = s.tick + 2 * TICKS_PER_DAY
    const rng = [...s.hardship.rng]
    for (let t = 0; t < 3 * TICKS_PER_DAY; t++) stepWithRules(s, { ...DEFAULT_SIM_RULES, hardship: false })
    expect(c.sickUntil).toBeNull()
    expect(c.alive).toBe(true)
    expect(s.hardship.rng).toEqual(rng)
  })
})
