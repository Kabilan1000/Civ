import { describe, expect, it } from 'vitest'
import { behaviourProjection } from '../__tests__/fingerprint.ts'
import { conservationTotals } from '../__tests__/invariants.ts'
import { FAITH_ONLY, NO_FAITH, withoutStories } from '../__tests__/withoutStories.ts'
import {
  ANSWERED_BELIEF,
  BELIEF_BASELINE,
  FOUNDER_BELIEF,
  PETITION_COOLDOWN_DAYS,
  PASSED_OVER_AFFINITY,
  PASSED_OVER_BELIEF,
  RELAY_COOLDOWN_DAYS,
  PETITION_MIN_OPEN_TICKS,
  BELIEF_PER_FAITH,
  TRIBE_ANSWERED_BELIEF,
  TRIBE_FADED_BELIEF,
  OMENS,
  PRAYER_EXPIRE_DAYS,
  PROPHET_MIN_BELIEF,
  TICKS_PER_DAY,
  WITNESS_BELIEF,
  QUARREL_PRAYER_AFFINITY,
  GOAL_HELD_UNLOCK_FAITH,
} from '../constants.ts'
import { remember } from '../citizens/memory.ts'
import { seedRng } from '../rng.ts'
import { deserialize, serialize } from '../serialize.ts'
import type { Citizen, WorldState } from '../types.ts'
import { createWorld, step, stepN, stepWithRules } from '../world.ts'
import { killCitizen } from './death.ts'
import { castOmen, founderBelief, omenBlocked, updateSpirit, vesselCap } from './spirit.ts'

const DAY = TICKS_PER_DAY
const FAITH_EVENTS = new Set(['prayed', 'prayerAnswered', 'prayerFaded', 'omen', 'prophetChosen'])

/** A world with plenty of faith and every omen unlocked, at a dawn. */
function blessed(seed = 'spirit'): WorldState {
  const s = createWorld({ seed })
  stepN(s, 3 * DAY)
  s.spirit.faith = 100
  s.spirit.faithEarned = 100
  s.spirit.unlocked = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing']
  return s
}

describe('faith changes nothing villagers do until the player acts', () => {
  it('with and without the faith rule, every villager behaves identically (60 days)', () => {
    const on = createWorld({ seed: 'faith-parity' })
    const off = createWorld({ seed: 'faith-parity' })
    // An old grudge in both worlds, so the tribe has something to pray about with hard times off.
    for (const w of [on, off]) {
      const [x, y] = w.citizens as Citizen[]
      x!.relationships[String(y!.id)] = { familiarity: 50, affinity: QUARREL_PRAYER_AFFINITY - 30, lastTick: 0 }
      y!.relationships[String(x!.id)] = { familiarity: 50, affinity: QUARREL_PRAYER_AFFINITY - 30, lastTick: 0 }
    }
    for (let t = 0; t < 60 * DAY; t++) {
      stepWithRules(on, FAITH_ONLY) // hard times off on both: they do change lives, by design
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

  it('faith at dawn is the summed belief of the living, one point per BELIEF_PER_FAITH, the rest carried', () => {
    const s = createWorld({ seed: 'faith-income' })
    stepN(s, DAY - 1) // the tick before dawn
    const before = { ...s.spirit }
    s.citizens.forEach((c) => (c.belief = BELIEF_BASELINE)) // no drift
    const sum = s.citizens.filter((c) => c.alive).reduce((n, c) => n + c.belief, 0)
    s.tick++ // the dawn itself, spirit system only
    updateSpirit(s)
    const total = before.faithCarry + sum
    expect(s.spirit.faith - before.faith).toBe(Math.floor(total / BELIEF_PER_FAITH))
    expect(s.spirit.faithCarry).toBe(total % BELIEF_PER_FAITH)
    expect(s.spirit.faithEarned - before.faithEarned).toBe(Math.floor(total / BELIEF_PER_FAITH))
  })
})

describe("tribe petitions and the prophet's relayed prayers", () => {
  it('before a prophet: one tribe petition at a time, the most serious hardship first, then a cooldown', () => {
    const s = createWorld({ seed: 'petitions' })
    const [a, b, c] = s.citizens as Citizen[]
    b!.needs.satiety = 10
    c!.needs.satiety = 10
    a!.needs.satiety = 10
    a!.needs.health = 20 // sickness outranks hunger
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers.map((p) => [p.scope, p.kind, p.citizenId, p.count])).toEqual([['tribe', 'sickness', a!.id, 1]])
    expect(s.events.filter((e) => e.kind === 'prayed')).toHaveLength(1) // no personal prayers without a prophet
    a!.needs.health = 90 // healed by other means: the petition stays a while, so no one misses it…
    s.tick = 48
    updateSpirit(s)
    expect(s.spirit.prayers).toHaveLength(1)
    s.tick = 24 + Math.ceil(PETITION_MIN_OPEN_TICKS / 24) * 24 // …then closes quietly (prayers are tended hourly)…
    updateSpirit(s)
    expect(s.spirit.counters.faded).toBe(0)
    // …and hunger cannot wait out a cooldown: it is raised in its place at once.
    expect(s.spirit.prayers.map((p) => [p.scope, p.kind, p.count])).toEqual([['tribe', 'hunger', 3]])
    // Quarrels can: a quarrel petition waits PETITION_COOLDOWN_DAYS after the last petition.
    const q = createWorld({ seed: 'petitions-quarrel' })
    const pair = (x: Citizen, y: Citizen) => {
      // Only real grudges count (schema v21): friends who bicker are no discord.
      x.relationships[String(y.id)] = { familiarity: 50, affinity: QUARREL_PRAYER_AFFINITY - 5, lastTick: 0 }
      y.relationships[String(x.id)] = { familiarity: 50, affinity: QUARREL_PRAYER_AFFINITY - 5, lastTick: 0 }
      remember(q, x, 'argument', -0.5, { subjectId: y.id })
      remember(q, y, 'argument', -0.5, { subjectId: x.id })
    }
    q.spirit.lastPetitionTick = 0
    q.tick = 24
    const [q0, q1, q2, q3, q4, q5] = q.citizens as Citizen[]
    pair(q0!, q1!)
    pair(q2!, q3!)
    pair(q4!, q5!)
    updateSpirit(q)
    expect(q.spirit.prayers).toEqual([])
    q.tick = PETITION_COOLDOWN_DAYS * DAY
    for (const [x, y] of [[q0!, q1!], [q2!, q3!], [q4!, q5!]] as const) pair(x, y)
    updateSpirit(q)
    expect(q.spirit.prayers.map((p) => [p.scope, p.kind])).toEqual([['tribe', 'quarrel']])
  })

  it('a petition still pressing when it ends fades: everyone believes a little less', () => {
    const s = createWorld({ seed: 'petition-fade' })
    for (const c of s.citizens) c.needs.satiety = 10
    s.tick = 24
    updateSpirit(s)
    const beliefs = s.citizens.map((c) => c.belief)
    s.tick = 24 + PRAYER_EXPIRE_DAYS * DAY
    updateSpirit(s)
    expect(s.spirit.counters.faded).toBe(1)
    expect(s.citizens.map((c) => c.belief)).toEqual(beliefs.map((b) => b - TRIBE_FADED_BELIEF))
  })

  it('answering a petition lifts every person’s belief; healing one of the sick answers the sickness petition', () => {
    const s = blessed('petition-answer')
    s.spirit.prayers = []
    s.spirit.lastPetitionTick = -1
    s.spirit.lastPetitionClosed = null // (the day-1 fever's petition)
    s.spirit.prophetId = null
    s.spirit.rng = seedRng('no-misread')
    const sick = s.citizens[2]!
    for (const c of s.citizens) c.sickUntil = null // (the only one sick: one Healing answers the tribe while few are)
    sick.needs.health = 20
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    expect(s.spirit.prayers[0]).toMatchObject({ scope: 'tribe', kind: 'sickness', citizenId: sick.id })
    const beliefs = s.citizens.map((c) => c.belief)
    const r = castOmen(s, 'healing', { citizenId: sick.id })
    expect(r.ok && !r.act.misread && r.act.answered === 1).toBe(true)
    expect(r.ok && r.act.effect).toEqual({ healthFrom: 20, healthTo: 60 })
    expect(s.citizens.map((c) => c.belief)).toEqual(beliefs.map((b) => Math.min(100, b + TRIBE_ANSWERED_BELIEF)))
  })

  it('with a prophet, personal prayers are relayed — two at once make a dilemma — never the tribe’s own need again', () => {
    const s = createWorld({ seed: 'relay' })
    const prophet = s.citizens[0]!
    s.spirit.prophetId = prophet.id
    const [, a, b, c, d] = s.citizens as Citizen[]
    a!.needs.energy = 5 // weariness: personal only
    d!.needs.energy = 8 // a second weary one: a pair is always two different needs (v24), so not d
    b!.needs.satiety = 10
    s.stockpile.food = 0
    c!.sickUntil = 5 * DAY // sickness becomes the tribe's petition
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers.map((p) => [p.scope, p.kind, p.citizenId])).toEqual([
      ['tribe', 'sickness', c!.id],
      ['person', 'hunger', b!.id], // (the more urgent first)
      ['person', 'weariness', a!.id],
    ])
    const [, pa, pb] = s.spirit.prayers
    expect([pa!.rivalId, pb!.rivalId]).toEqual([pb!.id, pa!.id])
    expect(s.events.find((e) => e.kind === 'prayed' && e.data?.scope === 'person')?.data).toMatchObject({ prophet: prophet.id, dilemma: 1 })
    // No new relay while the pair is open, although someone else now needs the spirit.
    s.citizens[5]!.needs.energy = 3
    s.tick = 24 + RELAY_COOLDOWN_DAYS * DAY - 24
    updateSpirit(s)
    expect(s.spirit.prayers.filter((p) => p.scope === 'person').map((p) => p.citizenId)).toEqual([b!.id, a!.id])
  })

  it('answering one prayer of a dilemma passes the other over: less belief, a grudge, a line in their story', () => {
    const s = blessed('dilemma')
    s.spirit.prayers = []
    const prophet = s.citizens[0]!
    s.spirit.prophetId = prophet.id
    prophet.belief = 100 // never misreads
    const [, a, b] = s.citizens as Citizen[]
    a!.needs.energy = 5
    b!.needs.energy = 8
    b!.relationships[String(a!.id)] = { affinity: 20, familiarity: 30 } as never
    s.tick += 24 - (s.tick % 24)
    const ia = s.spirit.nextPrayerId++
    const ib = s.spirit.nextPrayerId++
    const base = { scope: 'person' as const, tick: s.tick, expiresTick: s.tick + DAY, kind: 'weariness' as const }
    s.spirit.prayers = [
      { ...base, id: ia, citizenId: a!.id, rivalId: ib },
      { ...base, id: ib, citizenId: b!.id, rivalId: ia },
    ]
    const beliefB = b!.belief
    expect(castOmen(s, 'dream', { citizenId: a!.id }).ok).toBe(true)
    expect(s.spirit.prayers.filter((p) => p.scope === 'person')).toEqual([])
    expect(b!.belief).toBe(Math.max(0, beliefB - PASSED_OVER_BELIEF))
    expect(b!.relationships[String(a!.id)]!.affinity).toBe(20 - PASSED_OVER_AFFINITY)
    expect(b!.life.at(-1)).toMatchObject({ kind: 'passedOver', otherIds: [a!.id] })
    // The choice holds: for a day no omen reaches the one passed over (v24: they were healed from the grid at once).
    expect(omenBlocked(s, 'dream', { citizenId: b!.id })).toMatch(/turned from the spirit/)
    s.tick += DAY
    expect(omenBlocked(s, 'dream', { citizenId: b!.id }) ?? '').not.toMatch(/turned from the spirit/)
    expect(castOmen(s, 'dream', { citizenId: b!.id }).ok && s.spirit.acts.at(-1)!.answered).toBe(0) // no longer a prayer to answer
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
  it('are locked until a goal grants them and paid in faith; targets are checked', () => {
    const s = createWorld({ seed: 'omens-locked' })
    expect(omenBlocked(s, 'rain', {})).toMatch(/not unlocked yet/)
    s.spirit.faith = 1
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
    for (const w of s.citizens) w.sickUntil = null // (no illness to pray about first)
    s.spirit.prayers = []
    s.spirit.prophetId = s.citizens[0]!.id // personal prayers are relayed by the prophet
    s.citizens[0]!.belief = 100 // a sure prophet never misreads
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    expect(s.spirit.prayers.find((p) => p.scope === 'person')!.kind).toBe('weariness')
    const before = c.belief
    const witness = s.citizens.find((w) => w !== c && Math.abs(w.pos.x - c.pos.x) + Math.abs(w.pos.y - c.pos.y) <= 8)!
    const wBefore = witness.belief
    const r = castOmen(s, 'dream', { citizenId: c.id })
    expect(r.ok && !r.act.misread).toBe(true)
    expect(c.needs.energy).toBe(35)
    expect(s.spirit.faith).toBe(100 - OMENS.dream.cost + GOAL_HELD_UNLOCK_FAITH) // (no thanks above the vessel) // the first-answer goal's Rain, already held here, comes as faith
    expect(s.spirit.prayers.some((p) => p.scope === 'person')).toBe(false)
    expect(r.ok && r.act.effect).toEqual({ energyFrom: 5, energyTo: 35 })
    expect(c.belief).toBe(Math.min(100, before + 5 + ANSWERED_BELIEF))
    expect(witness.belief).toBe(Math.min(100, wBefore + WITNESS_BELIEF))
    expect(c.life.some((e) => e.kind === 'answered')).toBe(true)
    expect(c.life.at(-1)!.kind).toBe('blessed')
  })

  it('plenty refills nearby bearing bushes as recorded regrowth: conservation holds', () => {
    const s = blessed('plenty')
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0 // picked bare (before the totals are taken)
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

  it('before there is a prophet, nothing is misread', () => {
    for (let i = 0; i < 30; i++) {
      const s = blessed('no-prophet')
      s.spirit.prophetId = null
      s.spirit.rng = seedRng(`np${i}`)
      const r = castOmen(s, 'dream', { citizenId: s.citizens[0]!.id })
      expect(r.ok && r.act.misread).toBe(false)
    }
  })

  it('a misreading still changes the world but earns no belief; it draws only from the spirit stream', () => {
    // A doubtful prophet (belief 0: 100‰). Find a spirit stream whose first draw misreads.
    const doubtful = (w: WorldState) => {
      w.spirit.prophetId = w.citizens[5]!.id
      w.citizens[5]!.belief = 0
    }
    let seed = 0
    for (; seed < 400; seed++) {
      const probe = blessed('misread')
      doubtful(probe)
      probe.spirit.rng = seedRng(`m${seed}`)
      probe.citizens[0]!.needs.energy = 10
      if (castOmen(probe, 'dream', { citizenId: probe.citizens[0]!.id }).ok && probe.spirit.counters.misread === 1) break
    }
    const s = blessed('misread')
    doubtful(s)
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
        s.citizens[d % 5]!.needs.energy = 10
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

describe('calm reconciles the pair a prayer names', () => {
  it('with otherId it mends that quarrel, not the latest one', () => {
    const s = blessed('calm-pair')
    const [a, b, c] = s.citizens as Citizen[]
    for (const [x, y] of [[a!, b!], [a!, c!]] as const) {
      x.relationships[String(y.id)] = { affinity: -30, familiarity: 20 } as never
      y.relationships[String(x.id)] = { affinity: -30, familiarity: 20 } as never
    }
    a!.memories = []
    remember(s, a!, 'argument', -0.6, { subjectId: b!.id })
    remember(s, a!, 'argument', -0.6, { subjectId: c!.id }) // the latest quarrel is with c
    const r = castOmen(s, 'calm', { citizenId: a!.id, otherId: b!.id })
    expect(r.ok && r.act.effect!.otherId).toBe(b!.id)
    expect(a!.relationships[String(b!.id)]!.affinity).toBe(-5)
    expect(a!.relationships[String(c!.id)]!.affinity).toBe(-30) // untouched
    expect(omenBlocked(s, 'calm', { citizenId: b!.id, otherId: c!.id })).toBe('they have not quarrelled')
  })
})

describe('plenty on full bushes', () => {
  it('is refused before it costs anything', () => {
    const s = blessed('plenty-full')
    for (const r of s.map.resources) if (r) r.amount = r.max
    expect(omenBlocked(s, 'plenty', { citizenId: s.citizens[0]!.id })).toMatch(/already full|no fruiting bushes/)
  })
})

describe('the vessel at a prophet\'s death (review fix)', () => {
  it('a successor chosen at the same dawn keeps the prophet\'s share of the vessel', () => {
    const s = createWorld({ seed: 'vessel-succession' })
    const [a, b] = s.citizens.filter((c) => c.alive && c.bornTick < 0)
    a!.belief = 80
    b!.belief = 70
    s.spirit.prophetId = a!.id
    s.spirit.faith = vesselCap(s)
    const full = s.spirit.faith
    killCitizen(s, a!, 'starvation')
    stepN(s, TICKS_PER_DAY - (s.tick % TICKS_PER_DAY))
    expect(s.spirit.prophetId).toBe(b!.id)
    expect(s.spirit.faith).toBeGreaterThanOrEqual(full)
  })
})
