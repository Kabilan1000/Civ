import { describe, expect, it } from 'vitest'
import {
  DAYS_PER_YEAR,
  GOAL_STORES_PER_PERSON,
  ILLNESS_EXTRA_FROM_DAY,
  ILLNESS_EXTRA_HEALTH_PER_DAY,
  PLENTY_MIN_GAIN,
  THANKS_FAITH,
  TICKS_PER_DAY,
  WINTER_PETITION_FOOD_PER_PERSON,
} from '../constants.ts'
import type { WorldState } from '../types.ts'
import { createWorld } from '../world.ts'
import { announceMissedGoals } from './goals.ts'
import { updateIllness } from './illness.ts'
import { castOmen, knownFood, omenBlocked, omenCost, tribeNeed, updateSpirit, vesselCap } from './spirit.ts'

// The round-5 playtest (schema v23): "too little to do — broke or idle, and hardship never threatens anyone".
const DAY = TICKS_PER_DAY
const living = (s: WorldState) => s.citizens.filter((c) => c.alive)

describe('round 5: thanks, real illness, honest winters', () => {
  it('an answered prayer brings a thanks offering; an unprompted omen or a misread one does not', () => {
    const s = createWorld({ seed: 'thanks' })
    s.spirit.faith = 6 // (well below the vessel)
    s.spirit.rng = [1, 2, 3, 4] // (a misread is drawn; the test only compares cases, so any stream works)
    const c = s.citizens[0]!
    c.needs.health = 20
    s.spirit.prayers = [{ scope: 'person', kind: 'sickness', citizenId: c.id, tick: s.tick, count: 1 }] as WorldState['spirit']['prayers']
    const before = s.spirit.faith
    const cost = omenCost(s, 'healing')
    const r = castOmen(s, 'healing', { citizenId: c.id })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(s.spirit.faith).toBe(before - cost + (r.act.answered > 0 && !r.act.misread ? Math.min(THANKS_FAITH, cost - 1) : 0))
    expect(s.spirit.faith).toBeLessThanOrEqual(vesselCap(s))
    const d = s.citizens[1]!
    d.needs.health = 20
    s.spirit.faith = Math.max(s.spirit.faith, 8) // enough for a second Healing whatever the thanks were
    const b2 = s.spirit.faith
    const cost2 = omenCost(s, 'healing')
    const r2 = castOmen(s, 'healing', { citizenId: d.id })
    expect(r2.ok && r2.act.answered).toBe(0)
    expect(s.spirit.faith).toBe(b2 - cost2) // no one prayed: no thanks
  })

  it('an illness wears a person down harder under the hardship rule, and not at all with the rule off', () => {
    const s = createWorld({ seed: 'harder-illness' })
    const c = s.citizens[0]!
    c.sickUntil = 20 * DAY
    c.needs.health = 80
    const off = structuredClone(s)
    const early = structuredClone(s)
    early.tick = 1
    updateIllness(early, true)
    expect(early.citizens[0]!.needs.health).toBe(80) // the first days: only the old drain (the first fever teaches, it doesn't kill)
    s.tick = (ILLNESS_EXTRA_FROM_DAY - 1) * DAY + 1
    off.tick = s.tick
    updateIllness(s, true)
    updateIllness(off, false)
    expect(off.citizens[0]!.needs.health).toBe(80)
    expect(s.citizens[0]!.needs.health).toBeLessThan(80)
    expect(80 - s.citizens[0]!.needs.health).toBeLessThanOrEqual(ILLNESS_EXTRA_HEALTH_PER_DAY / DAY + 1e-9)
  })

  it('Healing is refused for someone well, Plenty where it would add almost nothing', () => {
    const s = createWorld({ seed: 'no-waste' })
    s.spirit.faith = 50
    s.spirit.unlocked = ['dream', 'calm', 'healing', 'plenty']
    const c = s.citizens[0]!
    c.needs.health = 100
    c.sickUntil = null
    expect(omenBlocked(s, 'healing', { citizenId: c.id })).toBe('they are well')
    c.sickUntil = s.tick + DAY // ill, even at full health: healing ends it
    expect(omenBlocked(s, 'healing', { citizenId: c.id })).toBeNull()
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = r.max
    const someBush = s.map.resources.findIndex((r, i) => r?.kind === 'berries' && s.map.discovered[i] === 1)
    const bush = s.map.resources[someBush]!
    bush.amount = bush.max - Math.min(bush.max, PLENTY_MIN_GAIN - 1)
    const why = omenBlocked(s, 'plenty', { tile: someBush })
    expect(why === 'the bushes there are nearly full' || why === 'the bushes there are already full').toBe(true)
  })

  it('the winter-stores petition counts berries still on the bushes (no alarm while there is food)', () => {
    const s = createWorld({ seed: 'honest-winter' })
    s.spirit.unlocked.push('rain')
    for (const c of s.citizens) c.needs.satiety = 80
    s.stockpile.food = WINTER_PETITION_FOOD_PER_PERSON * living(s).length - 1 // thin stores…
    s.tick = 36 * DAY + 24
    expect(knownFood(s)).toBeGreaterThan(s.stockpile.food) // …but berries still hang on the bushes
    expect(tribeNeed(s)).toBeNull()
    for (const r of s.map.resources) if (r?.kind === 'berries') r.amount = 0
    expect(tribeNeed(s)).toMatchObject({ kind: 'hunger', count: 0 })
  })

  it('a goal judged on one day says so when it is missed, and how close it came', () => {
    const s = createWorld({ seed: 'missed' })
    // Age 1 done and age 2 but for 'stores' (an age needs all but one): ages 2 and 3 are open.
    s.spirit.goals = ['firstAnswer', 'prophet', 'firstBirth', 'homes', 'healed', 'grow16'].map((id) => ({ id, tick: 0 })) as WorldState['spirit']['goals']
    s.tick = DAYS_PER_YEAR * DAY + 36 * DAY // first dawn of the second winter
    s.stockpile.food = 3
    announceMissedGoals(s)
    const e = s.events.find((x) => x.kind === 'goalMissed')
    expect(e?.data).toMatchObject({ goal: 'stores', have: 3, need: GOAL_STORES_PER_PERSON * living(s).length })
    s.tick = DAYS_PER_YEAR * DAY + 48 * DAY // spring: a hard winter with a loss is a miss too
    s.hardship.winterLosses = 1
    announceMissedGoals(s)
    expect(s.events.some((x) => x.kind === 'goalMissed' && x.data?.goal === 'hardWinter' && x.data?.lost === 1)).toBe(true)
  })

  it('thanks never makes an omen free and never fills the spirit past its vessel', () => {
    const s = createWorld({ seed: 'thanks-cap' })
    const c = s.citizens[0]!
    c.needs.health = 20
    s.spirit.prayers = [{ scope: 'person', kind: 'sickness', citizenId: c.id, tick: s.tick, count: 1 }] as WorldState['spirit']['prayers']
    s.spirit.faith = vesselCap(s)
    s.spirit.rng = [9, 9, 9, 9]
    castOmen(s, 'healing', { citizenId: c.id })
    expect(s.spirit.faith).toBeLessThanOrEqual(vesselCap(s))
    expect(s.spirit.faith).toBeLessThan(vesselCap(s)) // cost paid, thanks can't refill it all
  })

  it("the tribe's sickness petition always names someone still ill (its Healing button stays usable)", () => {
    const s = createWorld({ seed: 'petition-retarget' })
    s.spirit.prayers = []
    s.spirit.lastPetitionTick = -1
    s.spirit.prophetId = null
    s.spirit.faith = 10
    const sick = s.citizens.slice(0, 3)
    sick.forEach((c, i) => {
      c.sickUntil = s.tick + 5 * DAY
      c.needs.health = 30 + i
    })
    s.tick += 24 - (s.tick % 24)
    updateSpirit(s)
    const p = s.spirit.prayers.find((x) => x.scope === 'tribe')!
    expect(p.citizenId).toBe(sick[0]!.id)
    castOmen(s, 'healing', { citizenId: sick[0]!.id }) // 3 sick: doesn't answer the tribe
    expect(s.spirit.prayers.includes(p)).toBe(true)
    s.tick += 24
    updateSpirit(s)
    expect(p.citizenId).toBe(sick[1]!.id)
    expect(omenBlocked(s, 'healing', { citizenId: p.citizenId })).toBeNull()
  })
})
