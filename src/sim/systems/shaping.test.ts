import { describe, expect, it } from 'vitest'
import { GROVE_RADIUS, GROVE_SEEDLINGS, TICKS_PER_DAY, WILDWOOD_SEEDLINGS } from '../constants.ts'
import { clearingMask } from '../ecology/habitat.ts'
import { serialize } from '../serialize.ts'
import type { WorldState } from '../types.ts'
import { createWorld, stepN } from '../world.ts'
import { bearingBushes } from './lifecycle.ts'
import { castOmen, omenBlocked, omenCost } from './spirit.ts'

// V2 — shaping magic: Grove and Wildwood plant new life on the land (playtests: births "held back by the land",
// a village stalled for wood).
const DAY = TICKS_PER_DAY
const camp = (s: WorldState) => s.structures.find((x) => x.kind === 'campfire')!.tile

function grown(seed: string): WorldState {
  const s = createWorld({ seed })
  stepN(s, 20 * DAY)
  s.spirit.unlocked.push('grove', 'wildwood')
  s.spirit.faith = 40
  return s
}

describe('shaping magic', () => {
  it('Grove plants berry seedlings on open known ground near the target — nothing in the clearing, no food from nowhere', () => {
    const s = grown('grove-a')
    const before = s.map.resources.map((r) => r?.kind ?? null)
    const ledger = JSON.stringify(s.ledger)
    const version = s.map.version
    // Someone out on open ground (the settlement clearing takes no new growth).
    const target = { citizenId: s.citizens.find((c) => c.alive && omenBlocked(s, 'grove', { citizenId: c.id }) === null)!.id }
    const faith = s.spirit.faith
    const r = castOmen(s, 'grove', target)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const n = Number(r.act.effect?.seedlings)
    expect(n).toBeGreaterThan(0)
    expect(n).toBeLessThanOrEqual(GROVE_SEEDLINGS)
    expect(s.spirit.faith).toBe(faith - omenCost(s, 'grove') + Number(r.act.effect?.refund ?? 0)) // only what took root is paid for
    const clearing = clearingMask(s)
    const fresh = s.map.resources.map((r, i) => (r && before[i] === null ? i : -1)).filter((i) => i >= 0)
    expect(fresh).toHaveLength(n)
    const cx = r.act.tile! % s.map.width
    const cy = Math.floor(r.act.tile! / s.map.width)
    for (const i of fresh) {
      const node = s.map.resources[i]!
      expect(node).toMatchObject({ kind: 'berries', stage: 'seedling', amount: 0 })
      expect(s.map.discovered[i]).toBe(1)
      expect(clearing[i]).toBe(0)
      expect(Math.abs((i % s.map.width) - cx) + Math.abs(Math.floor(i / s.map.width) - cy)).toBeLessThanOrEqual(GROVE_RADIUS)
    }
    expect(JSON.stringify(s.ledger)).toBe(ledger) // seedlings hold nothing: conservation untouched
    expect(s.map.version).toBeGreaterThan(version) // the renderer re-bakes
  })

  it('the seedlings grow into bearing bushes within days: the land can feed more', () => {
    const s = grown('grove-b')
    const r = castOmen(s, 'grove', { tile: camp(s) + 4 })
    if (!r.ok) {
      expect(omenBlocked(s, 'grove', { tile: camp(s) + 4 })).not.toBeNull()
      return
    }
    const bearing = bearingBushes(s)
    stepN(s, 4 * DAY)
    expect(bearingBushes(s)).toBeGreaterThanOrEqual(bearing + Number(r.act.effect?.seedlings) - 1) // (a rare early death aside)
  })

  it('Wildwood plants trees; the same cast is identical on a copy (deterministic); nowhere to plant is refused', () => {
    const s = grown('wild-a')
    const t = structuredClone(s)
    const target = { citizenId: s.citizens.find((c) => c.alive && omenBlocked(s, 'wildwood', { citizenId: c.id }) === null)!.id }
    const a = castOmen(s, 'wildwood', target)
    const b = castOmen(t, 'wildwood', target)
    expect(a.ok && b.ok).toBe(true)
    expect(serialize(s)).toBe(serialize(t))
    expect(a.ok && Number(a.act.effect?.seedlings)).toBeLessThanOrEqual(WILDWOOD_SEEDLINGS)
    const full = grown('wild-full')
    full.map.discovered.fill(0) // no known land at all
    expect(omenBlocked(full, 'wildwood', { tile: camp(full) })).toBe('no open ground there for new growth')
  })

  it('the Harvest nature casts shaping magic at half price', () => {
    const s = grown('grove-harvest')
    const full = omenCost(s, 'grove')
    s.spirit.domain = 'harvest'
    expect(omenCost(s, 'grove')).toBe(Math.ceil(full / 2))
  })
})

describe('shaping: pay only for what takes root', () => {
  it('a Grove with room for fewer than the full count refunds the rest of its cost', async () => {
    const { createWorld } = await import('../world.ts')
    const { castOmen, omenCost } = await import('./spirit.ts')
    const { GROVE_SEEDLINGS } = await import('../constants.ts')
    const s = createWorld({ seed: 'refund' })
    s.spirit.unlocked.push('grove')
    s.spirit.faith = 40
    const before = s.spirit.faith
    const cost = omenCost(s, 'grove')
    const r = castOmen(s, 'grove', { citizenId: s.citizens[0]!.id })
    expect(r.ok).toBe(true)
    const act = s.spirit.acts.at(-1)!
    const planted = act.effect!.seedlings!
    const refund = Math.floor((cost * (GROVE_SEEDLINGS - planted)) / GROVE_SEEDLINGS)
    expect(act.effect!.refund ?? 0).toBe(refund)
    expect(s.spirit.faith).toBe(before - cost + refund)
  })
})
