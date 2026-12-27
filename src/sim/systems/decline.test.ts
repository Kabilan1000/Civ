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

describe('playtest 12 economy', () => {
  it('belief drifts on every other dawn only', async () => {
    const { BELIEF_DRIFT_EVERY_DAYS } = await import('../constants.ts')
    const s = createWorld({ seed: 'drift-alt' })
    s.spirit.prophetId = 0 // no prophet chats or choosing in the way
    const c = s.citizens.find((x) => x.alive && x.tribe === 0)!
    const seen: number[] = []
    stepN(s, DAY - 1) // just before day 2's dawn
    for (let d = 0; d < 4; d++) {
      c.belief = 30
      stepN(s, 1) // the dawn tick alone
      seen.push(c.belief)
      stepN(s, DAY - 1)
    }
    expect(BELIEF_DRIFT_EVERY_DAYS).toBe(2)
    expect(seen.filter((b) => b === 29)).toHaveLength(2)
    expect(seen.filter((b) => b === 30)).toHaveLength(2)
  })

  it('a miracle a stranger did not need is recorded as believed by no one', async () => {
    const { castOmen } = await import('./spirit.ts')
    const { seedRng } = await import('../rng.ts')
    const s = createWorld({ seed: 'stranger-honest', width: 72, height: 48, rivals: 2 })
    stepN(s, DAY)
    const stranger = s.citizens.find((x) => x.alive && x.tribe !== 0)!
    expect(stranger).toBeDefined()
    s.tribes.find((t) => t.id === stranger.tribe)!.metTick = s.tick
    if (!s.spirit.unlocked.includes('blessing')) s.spirit.unlocked.push('blessing') // a Blessing with no wish for a child
    s.spirit.faith = 30
    s.spirit.prophetId = null
    s.spirit.rng = seedRng('clear')
    const before = stranger.belief
    const r = castOmen(s, 'blessing', { citizenId: stranger.id })
    expect(r.ok ? 'ok' : r.reason).toBe('ok')
    if (!r.ok) return
    expect(r.act.effect?.strangerBelieved).toBeUndefined()
    expect(stranger.belief).toBe(before)
  })
})

describe('comforting a prayer (a third choice: playtest 12)', () => {
  it('costs a little faith, lifts a little belief, closes the prayer, and the hardship goes on', async () => {
    const { comfortPrayer } = await import('./spirit.ts')
    const { COMFORT_COST, COMFORT_TRIBE_BELIEF } = await import('../constants.ts')
    const s = createWorld({ seed: 'comfort-tribe' })
    stepN(s, 160)
    const p = s.spirit.prayers.find((x) => x.scope === 'tribe')!
    const sick = s.citizens.find((c) => c.id === p.citizenId)!
    const health = sick.needs.health
    s.spirit.faith = 5
    const before = s.citizens.map((c) => c.belief)
    expect(comfortPrayer(s, p.id).ok).toBe(true)
    expect(s.spirit.faith).toBe(5 - COMFORT_COST)
    expect(s.spirit.prayers.some((x) => x.id === p.id)).toBe(false)
    s.citizens.forEach((c, i) => expect(c.belief).toBe(Math.min(100, before[i]! + COMFORT_TRIBE_BELIEF)))
    expect(sick.needs.health).toBe(health) // no miracle
    expect(s.spirit.counters.answered).toBe(0) // not an answer: no goal counts it
    expect(s.events.at(-1)).toMatchObject({ kind: 'prayerComforted', data: { scope: 'tribe' } })
    expect(deserialize(serialize(s))).toEqual(s)
  })

  it('a wish is not comforted, and comfort needs faith', async () => {
    const { comfortPrayer } = await import('./spirit.ts')
    const s = createWorld({ seed: 'comfort-wish' })
    stepN(s, DAY)
    const [a, b] = s.citizens.filter((x) => x.alive && x.tribe === 0)
    s.spirit.prayers = [
      { id: 960, scope: 'person', citizenId: a!.id, otherId: b!.id, kind: 'child', tick: s.tick, expiresTick: s.tick + DAY },
      { id: 961, scope: 'person', citizenId: a!.id, kind: 'weariness', tick: s.tick, expiresTick: s.tick + DAY },
    ]
    s.spirit.faith = 0
    expect(comfortPrayer(s, 960).ok).toBe(false)
    expect(comfortPrayer(s, 961).ok).toBe(false)
    expect(s.spirit.prayers).toHaveLength(2)
  })
})

describe('Calm answers every prayer for peace (playtest 13)', () => {
  it('a pair where one still likes the other but the other is sour can be calmed', async () => {
    const { omenBlocked, prayerNeed } = await import('./spirit.ts')
    const { remember } = await import('../citizens/memory.ts')
    const s = createWorld({ seed: 'calm-lopsided' })
    s.spirit.faith = 40
    if (!s.spirit.unlocked.includes('calm')) s.spirit.unlocked.push('calm')
    const [a, b] = s.citizens.filter((c) => c.alive && c.tribe === 0)
    a!.relationships[String(b!.id)] = { affinity: 60, familiarity: 30, lastTick: 0 }
    b!.relationships[String(a!.id)] = { affinity: -30, familiarity: 30, lastTick: 0 }
    a!.needs.health = 100; a!.needs.satiety = 100; a!.needs.energy = 100; a!.sickUntil = null
    remember(s, a!, 'argument', -0.6, { subjectId: b!.id })
    expect(prayerNeed(s, a!)?.kind).toBe('quarrel')
    expect(omenBlocked(s, 'calm', { citizenId: a!.id })).toBeNull()
  })
})

describe('the Great Sign rests between casts (playtest 13)', () => {
  it('a second sign within the rest is refused', async () => {
    const { castOmen, omenBlocked } = await import('./spirit.ts')
    const { SIGN_REST_DAYS } = await import('../constants.ts')
    const s = createWorld({ seed: 'sign-rest' })
    stepN(s, DAY)
    if (!s.spirit.unlocked.includes('sign')) s.spirit.unlocked.push('sign')
    s.spirit.faith = 60
    expect(castOmen(s, 'sign', {}).ok).toBe(true)
    expect(omenBlocked(s, 'sign', {})).toMatch(/remembers/)
    s.tick += SIGN_REST_DAYS * DAY
    expect(omenBlocked(s, 'sign', {})).toBeNull()
  })
})

describe('a turned tribe must be tended (playtest 13)', () => {
  it('drifts away when its belief falls below TURN_LAPSE_BELIEF, and can be won back', async () => {
    const { TURN_LAPSE_BELIEF, TURN_BELIEF } = await import('../constants.ts')
    const s = createWorld({ seed: 'lapse', width: 72, height: 48, rivals: 2 })
    stepN(s, DAY)
    const t = s.tribes[0]!
    const people = s.citizens.filter((c) => c.alive && c.tribe === t.id)
    t.metTick = s.tick
    t.turnedTick = s.tick
    for (const c of people) c.belief = TURN_LAPSE_BELIEF + 5
    stepN(s, DAY)
    expect(t.turnedTick).toBeDefined()
    for (const c of people) c.belief = TURN_LAPSE_BELIEF - 3
    stepN(s, DAY)
    expect(t.turnedTick).toBeUndefined()
    expect(s.events.some((e) => e.kind === 'tribeLapsed')).toBe(true)
    for (const c of people) if (c.alive) c.belief = TURN_BELIEF + 2
    stepN(s, DAY)
    expect(t.turnedTick).toBeDefined()
  })
})
