import { describe, expect, it } from 'vitest'
import { HUNGER_PRAYER_FULL_STORE_PER_PERSON, PRAY_SATIETY_BELOW } from '../constants.ts'
import type { WorldState } from '../types.ts'
import { createWorld } from '../world.ts'
import { checkGoals } from './goals.ts'
import { prayerNeed, tribeNeed } from './spirit.ts'

// The round-6 playtest (schema v24): food prayers "while the land is full"; "ages change silently".
const living = (s: WorldState) => s.citizens.filter((c) => c.alive)

describe('round 6', () => {
  it('no one prays for food while the stockpile holds enough to simply eat', () => {
    const s = createWorld({ seed: 'full-stores' })
    const c = s.citizens[1]!
    for (const x of s.citizens) x.needs.satiety = PRAY_SATIETY_BELOW - 5 // everyone hungry
    s.stockpile.food = HUNGER_PRAYER_FULL_STORE_PER_PERSON * living(s).length
    expect(prayerNeed(s, c)?.kind).not.toBe('hunger')
    expect(tribeNeed(s)?.kind).not.toBe('hunger')
    s.stockpile.food -= 1
    expect(prayerNeed(s, c)?.kind).toBe('hunger')
    expect(tribeNeed(s)?.kind).toBe('hunger')
  })

  it('reaching a new age is announced once', () => {
    const s = createWorld({ seed: 'new-age' })
    s.spirit.counters.answered = 1
    s.spirit.counters.prophets = 1 // two of age 1's three goals: all but one, so age 2 opens
    checkGoals(s)
    expect(s.events.filter((e) => e.kind === 'ageReached').map((e) => e.data?.age)).toEqual([2])
    checkGoals(s)
    expect(s.events.filter((e) => e.kind === 'ageReached')).toHaveLength(1)
    // A new age is announced before goals of that age reached the same moment.
    const t = createWorld({ seed: 'new-age-order' })
    t.spirit.counters.answered = 1
    t.spirit.counters.prophets = 1
    t.spirit.counters.healed = 1
    t.spirit.acts.push({ omen: 'healing', answered: 1 } as never) // age 2's 'healed' goal is met already
    checkGoals(t)
    const kinds = t.events.filter((e) => e.kind === 'ageReached' || e.kind === 'goalReached').map((e) => (e.kind === 'ageReached' ? `age${String(e.data?.age)}` : String(e.data?.goal)))
    expect(kinds.indexOf('age2')).toBeLessThan(kinds.indexOf('healed'))
  })
})
