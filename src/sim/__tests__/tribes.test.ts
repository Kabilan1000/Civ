import { describe, expect, it } from 'vitest'
import { RIVAL_CITIZENS, RIVAL_MIN_STEPS, TICKS_PER_DAY } from '../constants.ts'
import { isPassable } from '../grid.ts'
import { distanceField } from '../path/flood.ts'
import { deserialize, SaveError, serialize } from '../serialize.ts'
import { getLivingCitizens, getRivalTribes } from '../selectors.ts'
import { getCampfire, knownOf, livingOf } from '../structures.ts'
import { createWorld, stepN } from '../world.ts'
import { conservationTotals } from './invariants.ts'

// V2 phase 2, stage 1 (schema v27): rival tribes live their own lives (docs/design/RIVAL_TRIBES.md).
const DAY = TICKS_PER_DAY
const big = (seed: string) => createWorld({ seed, width: 72, height: 48, rivals: 2 })

describe('rival tribes: placement', () => {
  it('a world without rivals is exactly the world it always was', () => {
    const a = createWorld({ seed: 'tribes-same' })
    const b = createWorld({ seed: 'tribes-same', rivals: 0 })
    expect(serialize(a)).toBe(serialize(b))
    expect(a.tribes).toEqual([])
    expect(a.citizens.every((c) => c.tribe === 0) && a.structures.every((s) => s.tribe === 0)).toBe(true)
  })

  it("adding rivals leaves the player's island, camp and people untouched", () => {
    const plain = createWorld({ seed: 'tribes-keep', width: 72, height: 48 })
    const rivals = big('tribes-keep')
    expect(rivals.map.terrain).toEqual(plain.map.terrain)
    expect(rivals.map.discovered).toEqual(plain.map.discovered)
    expect(getCampfire(rivals)!.tile).toBe(getCampfire(plain)!.tile)
    expect(getLivingCitizens(rivals).map((c) => [c.name, c.pos, c.personality])).toEqual(plain.citizens.map((c) => [c.name, c.pos, c.personality]))
  })

  it('places each rival camp reachable by land, far from every other camp, with its people, stores and own knowledge', () => {
    for (const seed of ['tribes-a', 'tribes-b', 'tribes-c']) {
      const s = big(seed)
      expect(s.tribes.map((t) => t.id)).toEqual([1, 2])
      const fires = [0, 1, 2].map((t) => getCampfire(s, t)!.tile)
      const fields = fires.map((f) => distanceField(s.map, f, (t) => isPassable(s.map, t)))
      for (let i = 0; i < fires.length; i++) {
        for (let j = 0; j < fires.length; j++) {
          if (i !== j) expect(fields[i]![fires[j]!]!).toBeGreaterThanOrEqual(RIVAL_MIN_STEPS)
        }
      }
      for (const t of s.tribes) {
        expect(livingOf(s, t.id)).toHaveLength(RIVAL_CITIZENS)
        expect(livingOf(s, t.id).every((c) => c.belief === 0)).toBe(true)
        expect(t.stockpile.food).toBeGreaterThan(0)
        expect(t.discovered[getCampfire(s, t.id)!.tile]).toBe(1)
        expect(s.map.discovered[getCampfire(s, t.id)!.tile]).toBe(0) // hidden from the player until met
        expect(t.metTick).toBeNull()
      }
      const names = s.citizens.map((c) => c.name)
      expect(new Set(names).size).toBe(names.length) // nobody shares a name
    }
  })

  it('a small island has no room for rivals', () => {
    expect(createWorld({ seed: 'tribes-small', rivals: 2 }).tribes).toEqual([])
  })
})

describe('rival tribes: living', () => {
  it('rivals gather into their own stores, build their own homes and stay out of the player’s numbers; conservation holds', () => {
    const s = big('tribes-live')
    const start = conservationTotals(s)
    for (let d = 0; d < 40; d++) {
      stepN(s, DAY)
      expect(conservationTotals(s)).toEqual(start)
    }
    for (const t of s.tribes) {
      const homes = s.structures.filter((x) => x.kind === 'shelter' && x.tribe === t.id)
      expect(homes.length).toBeGreaterThan(0)
      for (const h of homes) for (const id of h.residentIds) expect(s.citizens.find((c) => c.id === id)!.tribe).toBe(t.id)
      expect(knownOf(s, t.id).reduce((n: number, v) => n + v, 0)).toBeGreaterThan(100) // their explorers learn the land
    }
    expect(getLivingCitizens(s).every((c) => c.tribe === 0)).toBe(true)
    expect(s.spirit.prayers.every((p) => s.citizens.find((c) => c.id === p.citizenId)!.tribe === 0)).toBe(true)
    // Rival lives go into their own stories, not the player's log.
    const rivalIds = new Set(s.citizens.filter((c) => c.tribe !== 0).map((c) => c.id))
    expect(s.events.filter((e) => e.kind !== 'tribeMet' && e.citizenIds.length > 0 && e.citizenIds.every((id) => rivalIds.has(id)))).toEqual([])
    expect(s.citizens.filter((c) => c.tribe !== 0).some((c) => c.life.length > 0)).toBe(true)
  })

  it('first contact: a tribe is met once, when the player’s people see it, with an event', () => {
    const s = big('tribes-meet')
    let met: number | null = null
    for (let d = 0; d < 80 && met === null; d++) {
      stepN(s, DAY)
      met = s.tribes.find((t) => t.metTick !== null)?.metTick ?? null
    }
    expect(met).not.toBeNull()
    const events = s.events.filter((e) => e.kind === 'tribeMet')
    expect(events.length).toBeGreaterThanOrEqual(1)
    expect(new Set(events.map((e) => e.data!.tribe)).size).toBe(events.length)
    expect(getRivalTribes(s).find((t) => t.metTick === met)!.living).toBeGreaterThan(0)
  })

  it('omens cannot reach rival people yet', async () => {
    const { omenBlocked } = await import('../systems/spirit.ts')
    const s = big('tribes-omen')
    s.spirit.faith = 40
    const rival = s.citizens.find((c) => c.tribe !== 0)!
    expect(omenBlocked(s, 'healing', { citizenId: rival.id })).toBe('they follow other gods')
  })
})

describe('rival tribes: saves', () => {
  it('save/resume is exact with rivals', () => {
    const a = big('tribes-save')
    stepN(a, 15 * DAY)
    const b = deserialize(serialize(a))
    stepN(a, 5 * DAY)
    stepN(b, 5 * DAY)
    expect(serialize(b)).toBe(serialize(a))
  })

  it('rejects broken tribe data', () => {
    const s = big('tribes-bad')
    const bad = (f: (d: Record<string, any>) => void) => () => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const d = JSON.parse(serialize(s))
      f(d)
      deserialize(JSON.stringify(d))
    }
    expect(bad((d) => (d.citizens[0].tribe = 9))).toThrow(SaveError)
    expect(bad((d) => (d.structures[0].tribe = -1))).toThrow(SaveError)
    expect(bad((d) => (d.tribes[0].id = 5))).toThrow(SaveError)
    expect(bad((d) => d.tribes[0].discovered.pop())).toThrow(SaveError)
    expect(bad((d) => (d.config.rivals = 9))).toThrow(SaveError)
  })
})

describe('rival tribes: the first days', () => {
  it("the first fever (the spirit's first prayer) always strikes the player's tribe", async () => {
    const { FIRST_FEVER_DAY } = await import('../constants.ts')
    for (const seed of ['fever-a', 'fever-b', 'fever-c', 'fever-d', 'fever-e']) {
      const s = big(seed)
      stepN(s, (FIRST_FEVER_DAY - 1) * DAY)
      const ill = s.citizens.filter((c) => c.sickUntil !== null)
      expect(ill.some((c) => c.tribe === 0), seed).toBe(true)
    }
  })
})

describe('rival tribes: fear of strangers (a tribe petition)', () => {
  // Step until the first tribe is met and the band prays for courage (bounded).
  const untilFear = (seed: string) => {
    const s = big(seed)
    s.spirit.faith = 20
    for (let d = 0; d < 80 * 10 && !s.spirit.prayers.some((p) => p.kind === 'fear'); d++) {
      stepN(s, DAY / 10)
      // Keep other petitions out of the way: answer nothing, but drop sickness so fear is not crowded out.
      for (const c of s.citizens) if (c.tribe === 0) { c.sickUntil = null; c.needs.health = 100 }
    }
    return s
  }

  it('opens soon after first contact, naming the tribe met, and Calm on anyone answers it (belief rises)', async () => {
    const { castOmen } = await import('../systems/spirit.ts')
    const s = untilFear('fear-a')
    const p = s.spirit.prayers.find((x) => x.kind === 'fear')!
    expect(p).toBeDefined()
    expect(p.scope).toBe('tribe')
    const met = s.tribes.find((t) => t.id === p.count)!
    expect(met.metTick).not.toBeNull()
    expect(s.tick - Math.max(met.metTick!, 4 * DAY)).toBeLessThan(4 * DAY)
    const people = getLivingCitizens(s)
    const before = people.reduce((n, c) => n + c.belief, 0)
    const quiet = people.find((c) => !c.memories.some((m) => m.kind === 'argument'))!
    expect(castOmen(s, 'calm', { citizenId: quiet.id }).ok).toBe(true)
    expect(s.spirit.prayers.some((x) => x.kind === 'fear')).toBe(false)
    expect(getLivingCitizens(s).reduce((n, c) => n + c.belief, 0)).toBeGreaterThan(before)
  })

  it('left unanswered it fades and costs belief; it never comes back for the same meeting', () => {
    const s = untilFear('fear-b')
    expect(s.spirit.prayers.some((p) => p.kind === 'fear')).toBe(true)
    const faded = s.spirit.counters.faded
    stepN(s, 5 * DAY)
    expect(s.spirit.counters.faded).toBeGreaterThan(faded)
    expect(s.spirit.prayers.some((p) => p.kind === 'fear')).toBe(false)
  })

  it('Calm is still refused on a person with no quarrel when no one fears anything', async () => {
    const { omenBlocked } = await import('../systems/spirit.ts')
    const s = createWorld({ seed: 'fear-none' })
    s.spirit.faith = 20
    expect(omenBlocked(s, 'calm', { citizenId: s.citizens[0]!.id })).toBe('they have no quarrel to ease')
  })
})
