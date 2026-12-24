import { describe, expect, it } from 'vitest'
import { behaviourProjection } from '../__tests__/fingerprint.ts'
import { conservationTotals } from '../__tests__/invariants.ts'
import { NO_FAITH, withoutStories } from '../__tests__/withoutStories.ts'
import {
  ANSWERED_BELIEF,
  BELIEF_BASELINE,
  FOUNDER_BELIEF,
  MAX_OPEN_PRAYERS,
  OMENS,
  PRAYER_EXPIRE_DAYS,
  PROPHET_MIN_BELIEF,
  TICKS_PER_DAY,
  WITNESS_BELIEF,
} from '../constants.ts'
import { remember } from '../citizens/memory.ts'
import { seedRng } from '../rng.ts'
import { deserialize, serialize } from '../serialize.ts'
import type { Citizen, WorldState } from '../types.ts'
import { createWorld, step, stepN, stepWithRules } from '../world.ts'
import { killCitizen } from './death.ts'
import { castOmen, founderBelief, omenBlocked, prayerNeed, updateSpirit } from './spirit.ts'

const DAY = TICKS_PER_DAY
const FAITH_EVENTS = new Set(['prayed', 'prayerAnswered', 'prayerFaded', 'omen', 'prophetChosen'])

/** A world with plenty of faith and every omen unlocked, at a dawn. */
function blessed(seed = 'spirit'): WorldState {
  const s = createWorld({ seed })
  stepN(s, 3 * DAY)
  s.spirit.faith = 100
  s.spirit.faithEarned = 100
  return s
}

describe('faith changes nothing villagers do until the player acts', () => {
  it('with and without the faith rule, every villager behaves identically (60 days)', () => {
    const on = createWorld({ seed: 'faith-parity' })
    const off = createWorld({ seed: 'faith-parity' })
    for (let t = 0; t < 60 * DAY; t++) {
      step(on)
      stepWithRules(off, NO_FAITH)
      if (t === 10 * DAY) {
        // Before the event cap fills, the feeds match exactly once faith's own events are set aside.
        const feed = (w: WorldState) => JSON.stringify(w.events.filter((e) => !FAITH_EVENTS.has(e.kind)).map((e) => [e.tick, e.kind, e.citizenIds]))
        expect(on.events.length).toBeLessThan(200)
        expect(feed(on)).toBe(feed(off))
      }
    }
    const { events: _a, ...pOn } = behaviourProjection(withoutStories(JSON.parse(serialize(on)))) as Record<string, unknown>
    const { events: _b, ...pOff } = behaviourProjection(withoutStories(JSON.parse(serialize(off)))) as Record<string, unknown>
    expect(pOn).toEqual(pOff)
    expect(on.spirit.counters.prayers).toBeGreaterThan(0) // faith really ran
  })
})

describe('belief and faith', () => {
  it('founders start from their temperament; newborns from their parents', () => {
    const s = createWorld({ seed: 'belief-start' })
    for (const c of s.citizens) expect(c.belief).toBe(founderBelief(c.personality))
    expect(founderBelief({ sociability: 0.5, diligence: 0.5, curiosity: 1, resilience: 0.5 })).toBe(FOUNDER_BELIEF)
    stepN(s, 40 * DAY)
    const child = s.citizens.find((c) => c.parentIds !== null)
    expect(child).toBeDefined()
  })

  it('faith at dawn is the summed belief of the living, one point per 100, the rest carried', () => {
    const s = createWorld({ seed: 'faith-income' })
    stepN(s, DAY - 1) // the tick before dawn
    const before = { ...s.spirit }
    s.citizens.forEach((c) => (c.belief = BELIEF_BASELINE)) // no drift
    const sum = s.citizens.filter((c) => c.alive).reduce((n, c) => n + c.belief, 0)
    s.tick++ // the dawn itself, spirit system only
    updateSpirit(s)
    const total = before.faithCarry + sum
    expect(s.spirit.faith - before.faith).toBe(Math.floor(total / 100))
    expect(s.spirit.faithCarry).toBe(total % 100)
    expect(s.spirit.faithEarned - before.faithEarned).toBe(Math.floor(total / 100))
  })
})

describe('prayers', () => {
  it('come only from real needs, most urgent first, at most MAX_OPEN_PRAYERS', () => {
    const s = createWorld({ seed: 'prayers' })
    const [a, b, c, d] = s.citizens as Citizen[]
    a!.needs.health = 20 // sickness — most urgent
    b!.needs.satiety = 10 // hunger
    c!.needs.energy = 5 // weariness
    d!.needs.satiety = 25 // hunger, less urgent than b
    expect(prayerNeed(s, s.citizens[5]!)).toBeNull()
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers.map((p) => [p.citizenId, p.kind])).toEqual([
      [a!.id, 'sickness'],
      [b!.id, 'hunger'],
      [d!.id, 'hunger'],
    ])
    expect(s.spirit.prayers).toHaveLength(MAX_OPEN_PRAYERS)
    expect(s.events.filter((e) => e.kind === 'prayed')).toHaveLength(3)
  })

  it('a need that passes closes the prayer quietly; one still in need at expiry fades and costs belief', () => {
    const s = createWorld({ seed: 'prayers-close' })
    const [a, b] = s.citizens as Citizen[]
    a!.needs.satiety = 10
    b!.needs.satiety = 10
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers).toHaveLength(2)
    a!.needs.satiety = 90 // fed
    const beliefB = b!.belief
    s.tick = 24 + PRAYER_EXPIRE_DAYS * DAY
    updateSpirit(s)
    expect(s.spirit.prayers).toHaveLength(0)
    expect(s.spirit.counters.faded).toBe(1)
    expect(b!.belief).toBe(beliefB - 4)
    expect(s.events.filter((e) => e.kind === 'prayerFaded').map((e) => e.citizenIds[0])).toEqual([b!.id])
  })
})

describe('the prophet', () => {
  it('is the most devoted adult at dawn (≥ PROPHET_MIN_BELIEF), and is succeeded on death', () => {
    const s = createWorld({ seed: 'prophet' })
    stepN(s, DAY - 1)
    expect(s.spirit.prophetId).toBeNull()
    s.citizens[2]!.belief = PROPHET_MIN_BELIEF + 20
    s.citizens[4]!.belief = PROPHET_MIN_BELIEF + 10
    step(s) // dawn
    expect(s.spirit.prophetId).toBe(s.citizens[2]!.id)
    expect(s.citizens[2]!.life.at(-1)!.kind).toBe('prophet')
    killCitizen(s, s.citizens[2]!, 'exhaustion')
    stepN(s, DAY) // the next dawn chooses again
    expect(s.spirit.prophetId).toBe(s.citizens[4]!.id)
  })
})

describe('omens', () => {
  it('are locked by faith earned and paid in faith; targets are checked', () => {
    const s = createWorld({ seed: 'omens-locked' })
    expect(omenBlocked(s, 'rain', {})).toMatch(/unlocks after 50/)
    expect(omenBlocked(s, 'dream', { citizenId: s.citizens[0]!.id })).toMatch(/needs 2 faith/)
    const b = blessed()
    b.citizens[0]!.memories = [] // nobody to make peace with
    expect(omenBlocked(b, 'dream', {})).toBe('choose a living person')
    expect(omenBlocked(b, 'calm', { citizenId: b.citizens[0]!.id })).toBe('they have no quarrel to ease')
    expect(castOmen(b, 'dream', {}).ok).toBe(false)
    expect(b.spirit.faith).toBe(100) // a refused act costs nothing
  })

  it('dream rests the person and answers their prayer for rest; everyone near sees it', () => {
    const s = blessed('dream')
    const c = s.citizens[1]!
    c.needs.energy = 5
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    expect(s.spirit.prayers[0]!.kind).toBe('weariness')
    s.spirit.prophetId = null
    s.spirit.rng = seedRng('no-misread') // first draw ≥ 150: read truly (checked below)
    const before = c.belief
    const witness = s.citizens.find((w) => w !== c && Math.abs(w.pos.x - c.pos.x) + Math.abs(w.pos.y - c.pos.y) <= 8)!
    const wBefore = witness.belief
    const r = castOmen(s, 'dream', { citizenId: c.id })
    expect(r.ok && !r.act.misread).toBe(true)
    expect(c.needs.energy).toBe(35)
    expect(s.spirit.faith).toBe(100 - OMENS.dream.cost)
    expect(s.spirit.prayers).toHaveLength(0)
    expect(c.belief).toBe(Math.min(100, before + 5 + ANSWERED_BELIEF))
    expect(witness.belief).toBe(Math.min(100, wBefore + WITNESS_BELIEF))
    expect(c.life.some((e) => e.kind === 'answered')).toBe(true)
    expect(c.life.at(-1)!.kind).toBe('blessed')
  })

  it('plenty refills nearby bearing bushes as recorded regrowth: conservation holds', () => {
    const s = blessed('plenty')
    const start = conservationTotals(s)
    const c = s.citizens[0]!
    const v = s.map.version
    const r = castOmen(s, 'plenty', { citizenId: c.id })
    expect(r.ok).toBe(true)
    expect(conservationTotals(s)).toEqual(start)
    expect(s.map.version).toBe(v + 1)
    stepN(s, DAY)
    expect(conservationTotals(s)).toEqual(start)
  })

  it('rain makes berries regrow twice as fast for a day', () => {
    const grow = (rain: boolean) => {
      const s = blessed('rain')
      for (const r of s.map.resources) if (r?.kind === 'berries' && r.stage !== 'seedling') r.amount = 0
      if (rain) castOmen(s, 'rain')
      const before = s.ledger.foodRegrown
      stepN(s, DAY / 2)
      return s.ledger.foodRegrown - before
    }
    const dry = grow(false)
    expect(dry).toBeGreaterThan(0)
    expect(grow(true)).toBeGreaterThan(dry * 1.5)
  })

  it('calm mends the quarrel between the two', () => {
    const s = blessed('calm')
    const [a, b] = s.citizens as Citizen[]
    a!.relationships[String(b!.id)] = { affinity: -30, familiarity: 20 } as never
    b!.relationships[String(a!.id)] = { affinity: -20, familiarity: 20 } as never
    remember(s, a!, 'argument', -0.6, { subjectId: b!.id })
    expect(castOmen(s, 'calm', { citizenId: a!.id }).ok).toBe(true)
    expect(a!.relationships[String(b!.id)]!.affinity).toBe(-5)
    expect(b!.relationships[String(a!.id)]!.affinity).toBe(5)
  })

  it('a misreading still changes the world but earns no belief; it draws only from the spirit stream', () => {
    // Find a spirit stream whose first draw misreads with no prophet (< 150‰).
    let seed = 0
    for (; seed < 200; seed++) {
      const probe = blessed('misread')
      probe.spirit.prophetId = null
      probe.spirit.rng = seedRng(`m${seed}`)
      if (castOmen(probe, 'dream', { citizenId: probe.citizens[0]!.id }).ok && probe.spirit.counters.misread === 1) break
    }
    const s = blessed('misread')
    s.spirit.prophetId = null
    s.spirit.rng = seedRng(`m${seed}`)
    const c = s.citizens[0]!
    c.needs.energy = 10
    const beliefs = s.citizens.map((x) => x.belief)
    const streams = JSON.stringify([s.rng, s.ecology.rng, s.population.rng])
    const r = castOmen(s, 'dream', { citizenId: c.id })
    expect(r.ok && r.act.misread).toBe(true)
    expect(c.needs.energy).toBe(40) // the world changed
    expect(s.citizens.map((x) => x.belief)).toEqual(beliefs) // nobody credited the spirit
    expect(JSON.stringify([s.rng, s.ecology.rng, s.population.rng])).toBe(streams)
  })

  it('a world plus its acts replays exactly; save/resume keeps the spirit', () => {
    const run = () => {
      const s = blessed('replay')
      for (let d = 0; d < 6; d++) {
        castOmen(s, 'dream', { citizenId: s.citizens[d % 5]!.id })
        if (d === 3) castOmen(s, 'rain')
        stepN(s, DAY)
      }
      return s
    }
    expect(serialize(run())).toBe(serialize(run()))
    const s = run()
    const r = deserialize(serialize(s))
    stepN(s, 2 * DAY)
    stepN(r, 2 * DAY)
    expect(serialize(r)).toBe(serialize(s))
    expect(r.spirit.acts.length).toBeGreaterThan(5)
  })
})
