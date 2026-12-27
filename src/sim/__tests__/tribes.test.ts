import { describe, expect, it } from 'vitest'
import { BELIEF_PER_FAITH, RIVAL_CITIZENS, RIVAL_MIN_STEPS, TICKS_PER_DAY } from '../constants.ts'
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

  it('omens reach rival people by the same rules as yours (stage 3)', async () => {
    const { omenBlocked } = await import('../systems/spirit.ts')
    const s = big('tribes-omen')
    s.spirit.faith = 40
    const rival = s.citizens.find((c) => c.tribe !== 0)!
    expect(omenBlocked(s, 'healing', { citizenId: rival.id })).toBe('they are well')
    rival.needs.health = 30
    expect(omenBlocked(s, 'healing', { citizenId: rival.id })).toBeNull()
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

describe('rival tribes: meetings at the edges (stage 2b)', () => {
  it('people visit the camps of tribes they know: they arrive there, and tell their hosts the way home', () => {
    const s = big('visit-a')
    let seen = 0
    let taught = false
    for (let t = 0; t < 120 * DAY && seen < 3; t++) {
      const last = s.events.at(-1)?.id ?? 0
      stepN(s, 1)
      for (const e of s.events) {
        if (e.id <= last || e.kind !== 'visited') continue
        seen++
        const c = s.citizens.find((x) => x.id === e.citizenIds[0])!
        const fire = getCampfire(s, Number(e.data!.tribe))!
        expect(fire.tribe).not.toBe(c.tribe)
        expect(Math.abs(fire.tile % 72 - c.pos.x) + Math.abs(Math.floor(fire.tile / 72) - c.pos.y)).toBeLessThanOrEqual(1)
        expect(c.memories.some((m) => m.kind === 'visited' && m.tick === s.tick)).toBe(true)
        // The hosts now know the visitor's own camp.
        if (knownOf(s, fire.tribe)[getCampfire(s, c.tribe)!.tile] === 1) taught = true
      }
    }
    expect(seen).toBeGreaterThan(0)
    expect(taught).toBe(true)
  })

  it('a world without rivals never scores a visit (its decisions are exactly as before)', () => {
    const s = createWorld({ seed: 'visit-none' })
    stepN(s, 3 * DAY)
    expect(s.citizens.every((c) => c.lastScores.every((x) => x.kind !== 'visit'))).toBe(true)
  })

  it('love across a border: the newcomer joins your tribe, leaves their home, and it is told', () => {
    const s = big('love-a')
    stepN(s, 2 * DAY)
    const adult = (c: (typeof s.citizens)[number]) => c.alive && c.partnerId === null && c.parentIds === null
    const a = s.citizens.find((c) => c.tribe === 0 && adult(c))!
    const b = s.citizens.find((c) => c.tribe === 1 && adult(c))!
    expect(a && b).toBeTruthy()
    const bond = { affinity: 90, familiarity: 90, lastTick: s.tick }
    a.relationships[String(b.id)] = { ...bond }
    b.relationships[String(a.id)] = { ...bond }
    const before = livingOf(s, 1).length
    stepN(s, DAY + 1) // partnerships form at dawn
    expect(a.partnerId).toBe(b.id)
    expect(b.tribe).toBe(0)
    expect(livingOf(s, 1).length).toBe(before - 1)
    expect(s.structures.some((x) => x.tribe === 1 && x.residentIds.includes(b.id))).toBe(false)
    const e = s.events.find((x) => x.kind === 'joinedTribe')!
    expect(e.citizenIds).toEqual([b.id, a.id])
    expect(e.data).toMatchObject({ from: 1, to: 0 })
  })
})

describe('rival tribes: fear of strangers, playtest 9', () => {
  it('comes once per meeting, even when answered at once; Calm answers it rather than mending a quarrel', async () => {
    const { castOmen } = await import('../systems/spirit.ts')
    const s = big('fear-once')
    s.spirit.faith = 40
    let asked = 0
    for (let i = 0; i < 40 * 10; i++) {
      stepN(s, DAY / 10)
      for (const c of s.citizens) if (c.tribe === 0) { c.sickUntil = null; c.needs.health = 100 }
      const p = s.spirit.prayers.find((x) => x.kind === 'fear')
      if (!p) continue
      asked++
      s.spirit.faith = 40
      const r = castOmen(s, 'calm', { citizenId: p.citizenId })
      expect(r.ok).toBe(true)
      expect(r.ok && r.act.effect).toMatchObject({ courage: 1 })
    }
    const met = s.tribes.filter((t) => t.metTick !== null && t.metTick < 36 * DAY).length
    expect(asked).toBeGreaterThan(0)
    expect(asked).toBeLessThanOrEqual(met)
  })
})

describe('rival tribes: turning to you (stage 3)', () => {
  const setup = (seed: string) => {
    const s = big(seed)
    stepN(s, 2 * DAY)
    const prophet = getLivingCitizens(s)[0]!
    prophet.belief = 100 // no doubt: no misread signs
    s.spirit.prophetId = prophet.id
    s.spirit.faith = 40
    return s
  }

  it('a miracle for a rival raises their belief and that of rivals who see it; it answers none of your prayers', async () => {
    const { castOmen } = await import('../systems/spirit.ts')
    const { STRANGER_MIRACLE_BELIEF, STRANGER_WITNESS_BELIEF, OMEN_WITNESS_RADIUS } = await import('../constants.ts')
    const s = setup('turn-a')
    const target = s.citizens.find((c) => c.alive && c.tribe === 1)!
    target.needs.health = 40
    const near = s.citizens.filter((c) => c.alive && c.tribe !== 0 && c !== target && Math.abs(c.pos.x - target.pos.x) + Math.abs(c.pos.y - target.pos.y) <= OMEN_WITNESS_RADIUS)
    const before = new Map(s.citizens.map((c) => [c.id, c.belief]))
    const answered = s.spirit.counters.answered
    const r = castOmen(s, 'healing', { citizenId: target.id })
    expect(r.ok).toBe(true)
    expect(target.belief).toBe(before.get(target.id)! + STRANGER_MIRACLE_BELIEF)
    for (const w of near) expect(w.belief, w.name).toBe(before.get(w.id)! + STRANGER_WITNESS_BELIEF)
    expect(s.spirit.counters.answered).toBe(answered)
  })

  it('belief fades a little each dawn; a tribe whose average reaches the mark turns to you and feeds your faith', async () => {
    const { TURN_BELIEF } = await import('../constants.ts')
    const s = setup('turn-b')
    const reed = s.citizens.filter((c) => c.alive && c.tribe === 1)
    for (const c of reed) c.belief = TURN_BELIEF + 2
    const heron = s.citizens.filter((c) => c.alive && c.tribe === 2)
    for (const c of heron) c.belief = 10
    stepN(s, DAY) // one dawn
    expect(s.tribes[0]!.turnedTick).toBeGreaterThan(0)
    expect(s.tribes[1]!.turnedTick).toBeUndefined()
    expect(heron.filter((c) => c.alive).every((c) => c.belief === 9 || c.belief === 10)).toBe(true) // fades every few dawns
    stepN(s, 3 * DAY)
    expect(heron.filter((c) => c.alive).every((c) => c.belief < 10)).toBe(true)
    expect(s.events.some((e) => e.kind === 'tribeTurned' && e.data?.tribe === 1)).toBe(true)
    // Their belief now counts in the faith you earn at dawn.
    const carry = s.spirit.faithCarry + s.spirit.faithEarned * BELIEF_PER_FAITH
    const yours = getLivingCitizens(s).reduce((n, c) => n + c.belief, 0)
    stepN(s, DAY)
    const gained = s.spirit.faithCarry + s.spirit.faithEarned * BELIEF_PER_FAITH - carry
    expect(gained).toBeGreaterThan(yours) // more than your own people's belief alone
  })
})

describe('rival tribes: word of mouth', () => {
  it('a rival who chats with a devout person of yours believes more; with a doubter, not', async () => {
    const { resolveConversation } = await import('../systems/social.ts')
    const { SPREAD_BELIEF, SPREAD_MIN_BELIEF } = await import('../constants.ts')
    let spread = 0
    for (let i = 0; i < 20; i++) {
      const s = big('spread-' + i)
      const mine = getLivingCitizens(s).find((c) => c.parentIds === null)!
      const theirs = s.citizens.find((c) => c.alive && c.tribe === 1 && c.parentIds === null)!
      mine.belief = SPREAD_MIN_BELIEF
      theirs.belief = 0
      if (resolveConversation(s, mine, theirs) === 'chat') {
        expect(theirs.belief).toBe(SPREAD_BELIEF)
        spread++
        mine.belief = SPREAD_MIN_BELIEF - 1
        if (resolveConversation(s, mine, theirs) === 'chat') expect(theirs.belief).toBe(SPREAD_BELIEF)
      }
    }
    expect(spread).toBeGreaterThan(0)
  })
})

describe('rival tribes: saves stay loadable after visits (playtest 10)', () => {
  it('a long world with visits to your camp saves and loads every 20 days', () => {
    const s = big('x-a') // a seed with many visits
    let visitsHere = 0
    for (let d = 0; d < 200; d += 20) {
      stepN(s, 20 * DAY)
      visitsHere = s.events.filter((e) => e.kind === 'visited' && e.data?.tribe === 0).length || visitsHere
      expect(() => deserialize(serialize(s)), `day ${d + 20}`).not.toThrow()
    }
    expect(s.citizens.some((c) => c.tribe !== 0 && c.memories.some((m) => m.kind === 'visited')) || visitsHere > 0).toBe(true)
  }, 240000)

  it('a save damaged by the old bug (known tiles with no last-seen tick) loads, those tiles long stale', () => {
    const s = big('tribes-repair')
    stepN(s, 2 * DAY)
    const data = JSON.parse(serialize(s))
    const i = data.map.discovered.findIndex((d: number) => d === 0)
    data.map.discovered[i] = 1 // what a told route did: known, but never seen
    const back = deserialize(JSON.stringify(data))
    expect(back.map.lastSeen[i]).toBe(0)
  })
})
