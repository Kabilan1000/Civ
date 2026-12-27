import { describe, expect, it } from 'vitest'
import { ILLNESS_EXTRA_HEALTH_PER_DAY, ILLNESS_WINTER_EXTRA_PER_DAY, TICKS_PER_DAY, TRIBE_DWINDLING_PEOPLE, TURN_BELIEF } from '../constants.ts'
import { createWorld, stepN } from '../world.ts'
import { killCitizen } from './death.ts'
import { checkGoals, currentAge, GOALS, goalsFor } from './goals.ts'
import { updateIllness } from './illness.ts'
import { castOmen, tribeNeed } from './spirit.ts'

// The stakes update (after playtest 10: "nobody died in 260 days; prayers don't matter; a tribe that follows you gives
// you nothing to do; no way to finish").

const DAY = TICKS_PER_DAY
const WINTER = 36 * DAY
const big = (seed: string) => createWorld({ seed, width: 72, height: 48, rivals: 2 })

describe('stakes', () => {
  it('untreated illness wears people down harder in winter', () => {
    const summer = createWorld({ seed: 'stakes-winter' })
    const c = summer.citizens.find((x) => x.alive && x.parentIds === null)!
    c.sickUntil = 10 * DAY + WINTER
    c.needs.health = 80
    const winter = structuredClone(summer)
    summer.tick = 20 * DAY + 1
    winter.tick = WINTER + 1
    updateIllness(summer, true)
    updateIllness(winter, true)
    const lost = (w: typeof summer) => 80 - w.citizens.find((x) => x.id === c.id)!.needs.health
    expect(lost(winter)).toBeGreaterThan(lost(summer))
    expect(lost(winter)).toBeLessThanOrEqual((ILLNESS_EXTRA_HEALTH_PER_DAY + ILLNESS_WINTER_EXTRA_PER_DAY) / DAY + 1e-9)
  })

  it("the sick of a tribe that follows you pray to you, and healing them answers it", () => {
    const s = big('stakes-followers')
    stepN(s, 20 * DAY)
    for (const c of s.citizens) if (c.alive) { c.sickUntil = null; c.needs.health = 100 }
    expect(tribeNeed(s)?.kind).not.toBe('sickness')
    const reed = s.citizens.find((c) => c.alive && c.tribe === 1)!
    reed.sickUntil = s.tick + 3 * DAY
    reed.needs.health = 40
    expect(tribeNeed(s)?.kind).not.toBe('sickness') // not yet: they follow their own gods
    s.tribes[0]!.turnedTick = s.tick
    const need = tribeNeed(s)
    expect(need?.kind).toBe('sickness')
    expect(need?.citizenId).toBe(reed.id)
    s.spirit.prayers = [] // only this petition open
    s.spirit.prayers.push({ id: s.spirit.nextPrayerId++, scope: 'tribe', kind: 'sickness', citizenId: reed.id, count: 1, tick: s.tick, expiresTick: s.tick + 2 * DAY })
    const prophet = s.citizens.find((c) => c.alive && c.tribe === 0)!
    prophet.belief = 100
    s.spirit.prophetId = prophet.id
    s.spirit.faith = 30
    const r = castOmen(s, 'healing', { citizenId: reed.id })
    expect(r.ok && r.act.answered).toBe(1)
  })

  it('a known tribe dying out says so once; its end is told', () => {
    const s = big('stakes-dwindle')
    stepN(s, DAY)
    s.tribes[0]!.metTick = s.tick
    const reed = () => s.citizens.filter((c) => c.alive && c.tribe === 1)
    while (reed().length > TRIBE_DWINDLING_PEOPLE) killCitizen(s, reed()[0]!, 'illness')
    stepN(s, 2 * DAY)
    expect(s.events.filter((e) => e.kind === 'tribeDwindling' && e.data?.tribe === 1)).toHaveLength(1)
    expect(s.tribes[0]!.dwindling).toBe(true)
    while (reed().length > 0) killCitizen(s, reed()[0]!, 'illness')
    stepN(s, DAY)
    expect(s.events.filter((e) => e.kind === 'tribeLost' && e.data?.tribe === 1)).toHaveLength(1)
    expect(s.tribes[0]!.lostTick).toBeGreaterThan(0)
  })

  it('"One island" belongs only to worlds with other tribes; the fourth age complete tells the legacy once', () => {
    const lone = createWorld({ seed: 'stakes-lone' })
    expect(goalsFor(lone).some((g) => g.id === 'oneIsland')).toBe(false)
    expect(goalsFor(lone)).toHaveLength(GOALS.length - 1)
    const s = big('stakes-legacy')
    stepN(s, DAY)
    for (const g of goalsFor(s)) if (g.id !== 'oneIsland' && g.id !== 'faithful') s.spirit.goals.push({ id: g.id, tick: s.tick })
    checkGoals(s)
    expect(currentAge(s)).toBe(4)
    expect(s.events.some((e) => e.kind === 'legacy')).toBe(false) // Age 4 is still open
    // Playtest 12: an age completes with a goal left open, and the ending came only once every goal was reached —
    // a finished world never saw it. Now the fourth age's completion tells it, with "One island" still open.
    for (const c of s.citizens) if (c.alive && c.tribe === 0) c.belief = 100
    checkGoals(s)
    expect(currentAge(s)).toBe(5)
    expect(s.spirit.goals.some((g) => g.id === 'oneIsland')).toBe(false)
    expect(s.events.filter((e) => e.kind === 'legacy')).toHaveLength(1)
    s.tribes[0]!.turnedTick = s.tick
    for (const c of s.citizens) if (c.alive && c.tribe === 2) killCitizen(s, c, 'illness')
    s.tribes[1]!.lostTick = s.tick // gone: no longer counts against you
    checkGoals(s)
    expect(s.spirit.goals.some((g) => g.id === 'oneIsland')).toBe(true)
    expect(s.events.filter((e) => e.kind === 'legacy')).toHaveLength(1) // once
  })

  it('a young spirit gathers faith faster than an old one', async () => {
    const { beliefPerFaith } = await import('./spirit.ts')
    const s = big('stakes-faith')
    expect(beliefPerFaith(s)).toBeLessThan(TURN_BELIEF * 1000)
    const early = beliefPerFaith(s)
    s.tick = 200 * DAY
    expect(beliefPerFaith(s)).toBeGreaterThan(early)
  })

  it('a visit is told in the life of the visitor and of the host who greeted them', () => {
    const s = big('x-a')
    stepN(s, 120 * DAY)
    const visit = s.events.find((e) => e.kind === 'visited' && e.citizenIds.length === 2)
    expect(visit).toBeDefined()
    const [visitor, host] = visit!.citizenIds
    const v = s.citizens.find((c) => c.id === visitor)!
    const h = s.citizens.find((c) => c.id === host)!
    expect(v.life.some((e) => e.kind === 'visited' && e.otherIds?.[0] === host)).toBe(true)
    expect(h.life.some((e) => e.kind === 'visited' && e.otherIds?.[0] === visitor && e.data?.hosted === 1)).toBe(true)
  }, 120000)

  it('a wish for a child waits some days after a couple pairs', async () => {
    const { WISH_AFTER_PARTNERED_DAYS } = await import('../constants.ts')
    const s = createWorld({ seed: 'stakes-wish' })
    stepN(s, 200 * DAY)
    const wishes = s.events.filter((e) => e.kind === 'prayed' && e.data?.kind === 'child')
    for (const w of wishes) {
      const a = s.citizens.find((c) => c.id === w.citizenIds[0])
      const paired = a?.life.find((e) => e.kind === 'partnered' && e.otherIds?.[0] === w.citizenIds[1])
      if (paired) expect(w.tick - paired.tick).toBeGreaterThanOrEqual(WISH_AFTER_PARTNERED_DAYS * DAY)
    }
  }, 120000)

  it('with no prophet yet, someone in need prays for themselves after a quiet spell (playtest 11)', async () => {
    const { UNHEARD_QUIET_DAYS } = await import('../constants.ts')
    const s = createWorld({ seed: 'little-worlds', width: 36, height: 24 })
    stepN(s, 30 * DAY)
    const own = s.events.filter((e) => e.kind === 'prayed' && e.data?.scope === 'person' && e.data?.prophet === undefined)
    expect(own.length).toBeGreaterThan(0)
    // never on top of another open prayer, and only after the quiet spell since the last one
    const heard = s.events.filter((e) => e.kind === 'prayed')
    for (const e of own) {
      const before = heard.filter((x) => x.tick < e.tick).at(-1)
      if (before) expect(e.tick - before.tick).toBeGreaterThanOrEqual(UNHEARD_QUIET_DAYS * DAY)
    }
  }, 60000)

  it('a tribe never found stops blocking "One island" after ONE_ISLAND_UNMET_DAYS (playtest 11)', async () => {
    const { ONE_ISLAND_UNMET_DAYS } = await import('../constants.ts')
    const s = big('stakes-unmet')
    stepN(s, DAY)
    const goal = goalsFor(s).find((g) => g.id === 'oneIsland')!
    s.tribes[0]!.metTick = s.tick
    s.tribes[0]!.turnedTick = s.tick
    s.tribes[1]!.metTick = null
    expect(goal.progress!(s)).toEqual({ have: 1, need: 2 })
    s.tick = ONE_ISLAND_UNMET_DAYS * DAY
    expect(goal.progress!(s)).toEqual({ have: 1, need: 1 })
  })

  it('Calm on a pair already at peace, or Plenty where no stranger is hungry, wins strangers nothing (playtest 11)', () => {
    const s = big('stakes-calm')
    stepN(s, 2 * DAY)
    for (const o of ['calm', 'plenty'] as const) if (!s.spirit.unlocked.includes(o)) s.spirit.unlocked.push(o)
    const prophet = s.citizens.find((c) => c.alive && c.tribe === 0)!
    prophet.belief = 100
    s.spirit.prophetId = prophet.id
    s.spirit.faith = 60
    const [a, b] = s.citizens.filter((c) => c.alive && c.tribe === 1)
    a!.belief = 0
    a!.relationships[b!.id] = { affinity: 16, familiarity: 40, lastTick: 0 }
    b!.relationships[a!.id] = { affinity: 16, familiarity: 40, lastTick: 0 }
    const r = castOmen(s, 'calm', { citizenId: a!.id, otherId: b!.id })
    if (r.ok) expect(a!.belief).toBeLessThan(10)
    for (const c of s.citizens) if (c.alive && c.tribe !== 0) c.needs.satiety = 90
    const before = s.citizens.filter((c) => c.tribe !== 0).map((c) => c.belief)
    const tile = a!.pos.y * s.map.width + a!.pos.x
    if (castOmen(s, 'plenty', { tile }).ok) expect(s.citizens.filter((c) => c.tribe !== 0).map((c) => c.belief)).toEqual(before)
  })

  it('the first prayer comes on day 1, seconds into play (playtest 11)', async () => {
    const { FIRST_FEVER_TICK } = await import('../constants.ts')
    const s = createWorld({ seed: 'first-prayer' })
    stepN(s, FIRST_FEVER_TICK)
    expect(s.spirit.prayers.some((p) => p.scope === 'tribe' && p.kind === 'sickness')).toBe(true)
    expect(s.tick).toBeLessThan(DAY)
  })

  it('Age 3 opens the Great Sign: your people and every tribe you have met believe more (playtest 11)', async () => {
    const { SIGN_BELIEF } = await import('../constants.ts')
    const { seedRng } = await import('../rng.ts')
    const s = big('stakes-sign')
    stepN(s, DAY)
    expect(s.spirit.unlocked).not.toContain('sign')
    for (const g of goalsFor(s)) if (g.age <= 2 && !s.spirit.goals.some((x) => x.id === g.id)) s.spirit.goals.push({ id: g.id, tick: s.tick })
    checkGoals(s)
    expect(currentAge(s)).toBe(3)
    expect(s.spirit.unlocked).toContain('sign')
    s.tribes[0]!.metTick = s.tick
    s.tribes[1]!.metTick = null // the second tribe unmet
    s.spirit.faith = 40
    s.spirit.prophetId = null
    s.spirit.rng = seedRng('no-misread')
    for (const c of s.citizens) if (c.alive) c.belief = Math.min(c.belief, 80)
    const base = new Map(s.citizens.map((c) => [c.id, c.belief]))
    const r = castOmen(s, 'sign', {})
    expect(r.ok).toBe(true)
    const rise = (tribe: number) => s.citizens.filter((c) => c.alive && c.tribe === tribe).every((c) => c.belief - base.get(c.id)! === SIGN_BELIEF) // exactly: not doubled by onlookers (playtest 12)
    expect(rise(0)).toBe(true)
    expect(rise(1)).toBe(true)
    expect(s.citizens.filter((c) => c.alive && c.tribe === 2).every((c) => c.belief === base.get(c.id))).toBe(true)
  })
})
