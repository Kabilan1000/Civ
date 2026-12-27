import { describe, expect, it } from 'vitest'
import { FADED_BELIEF, TICKS_PER_DAY, TRIBE_FADED_BELIEF } from '../constants.ts'
import { serialize, deserialize } from '../serialize.ts'
import { createWorld, stepN } from '../world.ts'
import { declineCost, declinePrayer } from './spirit.ts'

// The user: "there's no clear consequence for skipping, nor is it technically possible to skip a prayer".

const DAY = TICKS_PER_DAY

describe('letting a prayer pass', () => {
  it('a tribe prayer let pass costs every believer its belief now, and closes', () => {
    const s = createWorld({ seed: 'decline-tribe' })
    stepN(s, 160) // the day-1 fever's petition is open
    const p = s.spirit.prayers.find((x) => x.scope === 'tribe')!
    expect(p).toBeDefined()
    expect(declineCost(s, p)).toEqual({ perPerson: TRIBE_FADED_BELIEF, people: s.citizens.filter((c) => c.alive && c.tribe === 0).length })
    const before = s.citizens.map((c) => c.belief)
    expect(declinePrayer(s, p.id).ok).toBe(true)
    expect(s.spirit.prayers.some((x) => x.id === p.id)).toBe(false)
    s.citizens.forEach((c, i) => expect(c.belief).toBe(Math.max(0, before[i]! - TRIBE_FADED_BELIEF)))
    expect(s.events.at(-1)).toMatchObject({ kind: 'prayerFaded', data: { scope: 'tribe', declined: 1 } })
    expect(declinePrayer(s, p.id).ok).toBe(false) // only once
    expect(deserialize(serialize(s))).toEqual(s) // still a valid world
  })

  it('a personal prayer costs only the one who prayed; a wish costs nothing', () => {
    const s = createWorld({ seed: 'decline-person' })
    stepN(s, DAY)
    const c = s.citizens.find((x) => x.alive && x.tribe === 0)!
    c.belief = 30
    s.spirit.prayers = [{ id: 900, scope: 'person', citizenId: c.id, kind: 'weariness', tick: s.tick, expiresTick: s.tick + DAY }]
    expect(declinePrayer(s, 900).ok).toBe(true)
    expect(c.belief).toBe(30 - FADED_BELIEF)
    const [a, b] = s.citizens.filter((x) => x.alive && x.tribe === 0)
    a!.belief = 30
    s.spirit.prayers = [{ id: 901, scope: 'person', citizenId: a!.id, otherId: b!.id, kind: 'child', tick: s.tick, expiresTick: s.tick + DAY }]
    expect(declinePrayer(s, 901).ok).toBe(true)
    expect(a!.belief).toBe(30)
  })
})

describe('playtest 12 promises', () => {
  it('someone at exactly the prophet threshold at nightfall rises at dawn (the drift no longer takes the point first)', async () => {
    const { PROPHET_MIN_BELIEF } = await import('../constants.ts')
    const s = createWorld({ seed: 'prophet-promise' })
    stepN(s, DAY - 1) // the last tick before day 2's dawn
    s.spirit.prophetId = null
    s.spirit.counters.answered = 0
    const adults = s.citizens.filter((c) => c.alive && c.tribe === 0)
    for (const c of adults) c.belief = 20
    adults[0]!.belief = PROPHET_MIN_BELIEF
    stepN(s, 1)
    expect(s.spirit.prophetId).toBe(adults[0]!.id)
  })

  it('a prayer for peace closes once its own quarrel is over', async () => {
    const s = createWorld({ seed: 'peace-closes' })
    stepN(s, DAY)
    const [a, b] = s.citizens.filter((c) => c.alive && c.tribe === 0)
    s.spirit.prayers = [{ id: 950, scope: 'person', citizenId: a!.id, otherId: b!.id, kind: 'quarrel', tick: s.tick, expiresTick: s.tick + 2 * DAY }]
    // No quarrel between them: whatever a needs, this prayer can't stand.
    a!.relationships[b!.id] = { affinity: 50, familiarity: 50, lastTick: s.tick }
    stepN(s, 24)
    expect(s.spirit.prayers.some((p) => p.id === 950)).toBe(false)
  })
})
