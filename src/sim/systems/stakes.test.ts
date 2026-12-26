import { describe, expect, it } from 'vitest'
import { isSeasonStart, seasonAt } from '../calendar.ts'
import {
  DAYS_PER_YEAR,
  DREAM_MAX_ENERGY,
  GOAL_STORES_PER_PERSON,
  PASSED_OVER_ILL_DAYS,
  PASSED_OVER_NEED,
  PROPHET_AFTER_ANSWERS,
  PROPHET_MIN_BELIEF,
  QUARREL_PRAYER_AFFINITY,
  RAIN_DAYS,
  RAIN_WINTER_DAYS,
  TICKS_PER_DAY,
  WINTER_FOOD_PER_PERSON,
  WINTER_FORECAST_DAY,
  WINTER_PETITION_FOOD_PER_PERSON,
} from '../constants.ts'
import { remember } from '../citizens/memory.ts'
import { deserialize, serialize } from '../serialize.ts'
import type { Citizen, WorldState } from '../types.ts'
import { createWorld, stepN } from '../world.ts'
import { checkGoals, currentAge, GOALS } from './goals.ts'
import { castOmen, omenBlocked, prayerNeed, tribeNeed, updateSpirit } from './spirit.ts'

// Stakes (schema v19, after a second design review and playtest): urgent petitions, a winter forecast,
// quarrel prayers only for real grudges, dilemmas with a price, a prophet that never waits on luck,
// goals that can be pursued.

const DAY = TICKS_PER_DAY
const WINTER = 36 * DAY // first dawn of winter, year 1
const living = (s: WorldState) => s.citizens.filter((c) => c.alive)

describe('urgent petitions and the winter forecast', () => {
  it('in winter thin stores raise a hunger petition before anyone is hungry; not in autumn', () => {
    const s = createWorld({ seed: 'stakes-famine' })
    s.spirit.unlocked.push('rain') // (only once Rain can answer it)
    for (const c of s.citizens) c.needs.satiety = 80
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0 // (berries on the bushes count too)
    s.stockpile.food = WINTER_PETITION_FOOD_PER_PERSON * living(s).length - 1
    s.tick = WINTER - DAY
    expect(tribeNeed(s)).toBeNull()
    s.tick = WINTER + 24
    expect(tribeNeed(s)).toMatchObject({ kind: 'hunger', count: 0 })
    s.spirit.unlocked = s.spirit.unlocked.filter((o) => o !== 'rain')
    expect(tribeNeed(s)).toBeNull() // no petition the spirit has no way to answer
    s.spirit.unlocked.push('rain')
    s.stockpile.food += 1
    expect(tribeNeed(s)).toBeNull()
  })

  it('an open winter-stores petition (no one hungry yet, count 0) survives save and load', () => {
    const s = createWorld({ seed: 'stakes-famine-save' })
    s.spirit.unlocked.push('rain')
    for (const c of s.citizens) c.needs.satiety = 80
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0 // (berries on the bushes count too)
    s.stockpile.food = WINTER_PETITION_FOOD_PER_PERSON * living(s).length - 1
    s.tick = WINTER + 24
    updateSpirit(s)
    expect(s.spirit.prayers).toMatchObject([{ scope: 'tribe', kind: 'hunger', count: 0 }])
    expect(serialize(deserialize(serialize(s)))).toBe(serialize(s))
  })

  it('sickness and hunger skip the petition cooldown', () => {
    const s = createWorld({ seed: 'stakes-urgent' })
    s.spirit.lastPetitionTick = 0
    s.citizens[0]!.needs.health = 20
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers.map((p) => [p.scope, p.kind])).toEqual([['tribe', 'sickness']])
  })

  it('a few days before winter the tribe hears what it has against what it needs', () => {
    const s = createWorld({ seed: 'stakes-forecast' })
    stepN(s, (24 + WINTER_FORECAST_DAY - 1) * DAY - s.tick) // dawn of autumn day WINTER_FORECAST_DAY
    expect(seasonAt(s.tick)).toBe('autumn')
    const e = s.events.filter((x) => x.kind === 'winterForecast')
    expect(e).toHaveLength(1)
    expect(e[0]!.data).toMatchObject({ need: WINTER_FOOD_PER_PERSON * living(s).length })
    expect(Number(e[0]!.data!.food)).toBeGreaterThanOrEqual(s.stockpile.food)
    stepN(s, DAY)
    expect(s.events.filter((x) => x.kind === 'winterForecast')).toHaveLength(1) // once a year
  })

  it('Rain lasts longer in winter, when it wakes the sleeping bushes', () => {
    const s = createWorld({ seed: 'stakes-rain' })
    s.spirit.unlocked.push('rain')
    s.spirit.faith = s.spirit.faithEarned = 40
    s.tick = WINTER + 24
    castOmen(s, 'rain')
    expect(s.spirit.rainUntil).toBe(s.tick + RAIN_WINTER_DAYS * DAY)
    s.spirit.rainUntil = 0
    s.tick = 24
    castOmen(s, 'rain')
    expect(s.spirit.rainUntil).toBe(s.tick + RAIN_DAYS * DAY)
  })
})

describe('prayers worth answering', () => {
  it('a quarrel prayer needs a real grudge, or partners at odds (housemates who bicker are no discord)', () => {
    const s = createWorld({ seed: 'stakes-grudge' })
    const [a, b] = s.citizens as Citizen[]
    a!.homeId = null
    b!.homeId = null
    a!.partnerId = null
    remember(s, a!, 'argument', -0.5, { subjectId: b!.id })
    a!.relationships[String(b!.id)] = { familiarity: 50, affinity: 40, lastTick: 0 }
    expect(prayerNeed(s, a!)).toBeNull() // friends who bickered
    a!.relationships[String(b!.id)]!.affinity = QUARREL_PRAYER_AFFINITY - 1
    expect(prayerNeed(s, a!)).toMatchObject({ kind: 'quarrel', otherId: b!.id })
    a!.relationships[String(b!.id)]!.affinity = 40
    a!.homeId = b!.homeId = 7
    expect(prayerNeed(s, a!)).toBeNull() // under one roof but still fond of each other
    a!.partnerId = b!.id
    expect(prayerNeed(s, a!)).toMatchObject({ kind: 'quarrel' }) // partners: a rift keeps them childless
  })

  it('Dream is refused for someone already rested (a playtest made a prophet with four Dreams)', () => {
    const s = createWorld({ seed: 'stakes-dream' })
    const c = s.citizens[0]!
    s.spirit.faith = 10
    c.needs.energy = DREAM_MAX_ENERGY
    expect(omenBlocked(s, 'dream', { citizenId: c.id })).toBe('they are already rested')
    c.needs.energy = DREAM_MAX_ENERGY - 1
    expect(omenBlocked(s, 'dream', { citizenId: c.id })).toBeNull()
  })

  it('being passed over costs more than pride: the illness runs on, hunger bites', () => {
    const s = createWorld({ seed: 'stakes-passed' })
    const [prophet, x, y] = s.citizens as Citizen[]
    s.spirit.prophetId = prophet!.id
    s.spirit.faith = 30
    // A hand-built dilemma (the relay that builds them is covered in spirit.test.ts).
    const dilemma = (a: Citizen, ka: 'sickness' | 'hunger' | 'weariness', b: Citizen, kb: 'sickness' | 'hunger' | 'weariness') => {
      const ia = s.spirit.nextPrayerId++
      const ib = s.spirit.nextPrayerId++
      const base = { scope: 'person' as const, tick: s.tick, expiresTick: s.tick + DAY }
      s.spirit.prayers = [
        { ...base, id: ia, citizenId: a.id, kind: ka, rivalId: ib },
        { ...base, id: ib, citizenId: b.id, kind: kb, rivalId: ia },
      ]
    }
    x!.needs.health = 30
    y!.needs.satiety = 20
    dilemma(x!, 'sickness', y!, 'hunger')
    expect(castOmen(s, 'healing', { citizenId: x!.id }).ok).toBe(true)
    expect(y!.needs.satiety).toBe(20 - PASSED_OVER_NEED)
    expect(s.spirit.prayers).toEqual([])
    expect(y!.turnedAwayUntil).toBe(s.tick + DAY) // passed over: turned from the spirit for a day
    y!.turnedAwayUntil = 0
    x!.sickUntil = 3 * DAY
    y!.needs.energy = 10
    dilemma(x!, 'sickness', y!, 'weariness')
    expect(castOmen(s, 'dream', { citizenId: y!.id }).ok).toBe(true)
    expect(x!.sickUntil).toBe(3 * DAY + PASSED_OVER_ILL_DAYS * DAY)
  })

  it('once three prayers are answered the most devoted adult rises as prophet, whatever their belief', () => {
    const s = createWorld({ seed: 'stakes-prophet' })
    for (const c of s.citizens) c.belief = Math.min(c.belief, PROPHET_MIN_BELIEF - 10)
    s.spirit.counters.answered = PROPHET_AFTER_ANSWERS - 1
    stepN(s, DAY)
    expect(s.spirit.prophetId).toBeNull()
    s.spirit.counters.answered = PROPHET_AFTER_ANSWERS
    stepN(s, DAY)
    expect(s.spirit.prophetId).not.toBeNull()
  })
})

describe('goals that can be pursued', () => {
  const reach = (s: WorldState, ...ids: string[]) => {
    for (const id of ids) s.spirit.goals.push({ id: id as never, tick: 0 })
  }

  it('an age is complete with one goal left; that goal stays open and can still be reached later', () => {
    const s = createWorld({ seed: 'stakes-ages' })
    reach(s, 'firstAnswer', 'firstBirth')
    expect(currentAge(s)).toBe(2) // the prophet goal left open
    s.spirit.counters.prophets = 1
    const faith = s.spirit.faith
    checkGoals(s)
    expect(s.spirit.goals.map((g) => g.id)).toContain('prophet')
    expect(s.spirit.faith).toBe(faith + 5)
  })

  it('"stores" is judged only on the first dawn of a winter, from the second winter on', () => {
    const s = createWorld({ seed: 'stakes-stores' })
    reach(s, 'firstAnswer', 'prophet', 'firstBirth')
    const g = GOALS.find((x) => x.id === 'stores')!
    s.stockpile.food = GOAL_STORES_PER_PERSON * living(s).length
    s.tick = WINTER
    checkGoals(s)
    expect(s.spirit.goals.map((x) => x.id)).not.toContain('stores') // the founders' first winter does not count
    s.tick = WINTER + DAYS_PER_YEAR * DAY - DAY
    checkGoals(s)
    expect(s.spirit.goals.map((x) => x.id)).not.toContain('stores')
    s.tick = WINTER + DAYS_PER_YEAR * DAY
    expect(isSeasonStart(s.tick) && g.when!(s)).toBe(true)
    checkGoals(s)
    expect(s.spirit.goals.map((x) => x.id)).toContain('stores')
  })

  it('"heal five" counts only people who needed it', () => {
    const s = createWorld({ seed: 'stakes-healer' })
    s.spirit.faith = 30
    const [a, b] = s.citizens as Citizen[]
    a!.needs.health = 90
    castOmen(s, 'healing', { citizenId: a!.id })
    expect(s.spirit.counters.healed).toBe(0)
    b!.needs.health = 30
    castOmen(s, 'healing', { citizenId: b!.id })
    expect(s.spirit.counters.healed).toBe(1)
  })
})

describe('petitions rest (review fix, schema v20)', () => {
  // A whole winter with empty stores but nobody hungry: the winter-stores petition must not re-open on the
  // tick it closes, nor be farmed by answering it again and again.
  const winterOf = (answer: boolean) => {
    const s = createWorld({ seed: 'loop' })
    stepN(s, WINTER - s.tick)
    if (!s.spirit.unlocked.includes('rain')) s.spirit.unlocked.push('rain')
    const start = s.tick
    const raised: number[] = []
    const answeredAt: number[] = []
    let seen = s.nextEventId - 1
    while (s.tick < start + 12 * DAY) {
      s.stockpile.food = 0
      for (const c of living(s)) {
        c.needs.satiety = 90
        c.needs.health = 100
        c.sickUntil = null // (an illness is a sickness petition of its own, schema v22)…
        c.immuneUntil = s.tick + DAY // …so keep everyone well: this is about the hunger loop
      }
      stepN(s, 1)
      for (const e of s.events) {
        if (e.id <= seen) continue
        if (e.kind === 'prayed' && e.data?.scope === 'tribe' && e.data?.kind === 'hunger') raised.push(e.tick) // (an illness at dawn is a different need)
      }
      seen = s.nextEventId - 1
      const p = s.spirit.prayers.find((x) => x.scope === 'tribe')
      if (answer && p && s.tick - p.tick === 30) {
        s.spirit.faith = 50
        const tile = s.map.resources.findIndex((r, i) => r?.kind === 'berries' && s.map.discovered[i] === 1 && r.amount < r.max)
        if (castOmen(s, 'plenty', { tile }).ok) answeredAt.push(s.tick)
      }
    }
    return { raised, answeredAt }
  }

  it('an answered petition about the same need waits a day before it is raised again', () => {
    const { raised, answeredAt } = winterOf(true)
    expect(answeredAt.length).toBeGreaterThan(0)
    for (const a of answeredAt) for (const r of raised) if (r > a) expect(r - a).toBeGreaterThanOrEqual(DAY)
    expect(answeredAt.length).toBeLessThanOrEqual(12) // at most one a day (it was one every ~50 ticks)
  })

  it('a faded petition does not re-open on the same tick', () => {
    const { raised } = winterOf(false)
    expect(raised.length).toBeGreaterThan(1) // it does come back (the need is real), just not at once
    for (let i = 1; i < raised.length; i++) expect(raised[i]! - raised[i - 1]!).toBeGreaterThanOrEqual(2 * DAY + DAY) // open 2 days, rest 1
  })

  it('a different, more serious need is not held back by the rest', () => {
    const s = createWorld({ seed: 'rest-other' })
    s.spirit.lastPetitionClosed = { kind: 'hunger', tick: 0 }
    s.citizens[0]!.needs.health = 20
    s.tick = 24
    updateSpirit(s)
    expect(s.spirit.prayers.map((p) => p.kind)).toEqual(['sickness'])
  })
})
