import { describe, expect, it } from 'vitest'
import { withoutStories } from '../__tests__/withoutStories.ts'
import { LIFE_LOG_MAX, TICKS_PER_DAY } from '../constants.ts'
import { bearingBushesKnown } from '../ecology/census.ts'
import { pushEvent } from '../events.ts'
import { deserialize, serialize } from '../serialize.ts'
import type { Citizen, WorldState } from '../types.ts'
import { createWorld, step, stepN } from '../world.ts'

const DAY = TICKS_PER_DAY

// One shared long run (fast profile): births, partnerships, comings of age and deaths all happen.
const world = (() => {
  const s = createWorld({ seed: 'life-log-f' })
  stepN(s, 330 * DAY)
  // Run on until two recent deaths are still in the log (the archive takes older ones), whatever the tuning.
  for (let d = 0; d < 300 && s.citizens.filter((c) => !c.alive).length < 2; d += 10) stepN(s, 10 * DAY)
  return s
})()
const all = (s: WorldState): Citizen[] => s.citizens
const byId = (s: WorldState, id: number) => s.citizens.find((c) => c.id === id)

describe('life log (schema v14)', () => {
  it('founders begin with "arrived" at tick 0; the born begin with "born" and their parents', () => {
    const s = createWorld({ seed: 'life-log-start' })
    expect(s.citizens.every((c) => c.life.length === 1 && c.life[0]!.kind === 'arrived' && c.life[0]!.tick === 0)).toBe(true)
    const born = all(world).filter((c) => c.parentIds !== null)
    expect(born.length).toBeGreaterThan(5)
    for (const c of born) {
      expect(c.life[0]).toEqual({ tick: c.bornTick, kind: 'born', otherIds: c.parentIds })
      for (const p of c.parentIds!) {
        const parent = byId(world, p)
        if (parent) expect(parent.life.some((e) => e.kind === 'childBorn' && e.otherIds![0] === c.id && e.tick === c.bornTick)).toBe(true)
      }
    }
  })

  it('partnerships are written to both partners at the same tick', () => {
    const pairs = all(world).flatMap((c) => c.life.filter((e) => e.kind === 'partnered').map((e) => [c, e] as const))
    expect(pairs.length).toBeGreaterThan(4)
    for (const [c, e] of pairs) {
      const other = byId(world, e.otherIds![0]!)
      if (other) expect(other.life.some((x) => x.kind === 'partnered' && x.otherIds![0] === c.id && x.tick === e.tick)).toBe(true)
    }
  })

  it('a death is the last entry, with its cause and what the village was like that day; living kin record their loss', () => {
    const dead = all(world).filter((c) => !c.alive)
    expect(dead.length).toBeGreaterThan(1)
    for (const c of dead) {
      const last = c.life.at(-1)!
      expect(last.kind).toBe('died')
      expect(last.tick).toBe(c.diedTick)
      expect(last.data!.cause).toBe(c.deathCause)
      for (const k of ['food', 'living', 'bearing', 'age']) expect(typeof last.data![k]).toBe('number')
      const kin = all(world).filter((k) => k.life.some((e) => e.kind === 'lost' && e.otherIds![0] === c.id))
      for (const k of kin) {
        const e = k.life.find((x) => x.kind === 'lost' && x.otherIds![0] === c.id)!
        const relation = c.parentIds?.includes(k.id) ? 'child' : k.parentIds?.includes(c.id) ? 'parent' : 'partner'
        expect(e.data!.relation).toBe(relation)
        expect(e.tick).toBe(c.diedTick)
      }
    }
  })

  it('the recorded village facts on a death are the real ones at that moment', () => {
    const s = createWorld({ seed: 'life-log-death' })
    stepN(s, 3 * DAY)
    const victim = s.citizens[3]!
    s.stockpile.food = 17
    const living = s.citizens.filter((c) => c.alive).length - 1
    const bearing = bearingBushesKnown(s)
    victim.needs.health = 0
    victim.needs.satiety = 0
    step(s)
    const e = victim.life.at(-1)!
    expect(e).toMatchObject({ kind: 'died', data: { cause: 'starvation', food: 17, living, bearing, satiety: 0 } })
  })

  it('consecutive survey trips merge into one running entry', () => {
    const s = createWorld({ seed: 'life-log-survey' })
    const c = s.citizens[0]!
    pushEvent(s, 'discovered', [c.id], { tiles: 5, tile: 1 })
    s.tick += 10
    pushEvent(s, 'discovered', [c.id], { tiles: 3, tile: 2 })
    expect(c.life.at(-1)).toEqual({ tick: 0, kind: 'discovered', data: { tiles: 8, surveys: 2, until: 10 } })
  })

  it('is bounded: the first entry and the latest LIFE_LOG_MAX − 1 are kept', () => {
    const s = createWorld({ seed: 'life-log-bound' })
    const [a, b] = s.citizens as [Citizen, Citizen]
    for (let i = 0; i < LIFE_LOG_MAX + 10; i++) {
      s.tick++
      pushEvent(s, i % 2 ? 'friendship' : 'rivalry', [a.id, b.id])
    }
    expect(a.life).toHaveLength(LIFE_LOG_MAX)
    expect(a.life[0]!.kind).toBe('arrived')
    expect(a.life.at(-1)!.tick).toBe(s.tick)
    expect(deserialize(serialize(s)).citizens[0]!.life).toEqual(a.life)
  })

  it('is bookkeeping only: clearing every life log mid-run changes nothing else', () => {
    const a = createWorld({ seed: 'life-log-only' })
    const b = createWorld({ seed: 'life-log-only' })
    for (let t = 0; t < 120 * DAY; t++) {
      step(a)
      step(b)
      if (t % 997 === 0) for (const c of b.citizens) c.life = []
    }
    expect(JSON.stringify(withoutStories(JSON.parse(serialize(b))))).toBe(JSON.stringify(withoutStories(JSON.parse(serialize(a)))))
  })
})
