import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY } from './constants.ts'
import { isPassable } from './grid.ts'
import { distanceField } from './path/flood.ts'
import { deserialize, serialize } from './serialize.ts'
import { foreignTo, reachOf, territory } from './territory.ts'
import { createWorld, stepN } from './world.ts'

const big = (seed: string) => createWorld({ seed, width: 72, height: 48, rivals: 2 })

describe('territory (V2 stage 2): land nearer one tribe’s buildings than any other’s', () => {
  it('a world without rivals holds only the player’s land', () => {
    const s = createWorld({ seed: 'land-solo' })
    const land = territory(s)
    expect([...new Set(land)].sort()).toEqual([-1, 0])
  })

  it('each tile belongs to the tribe strictly nearest by land, within the radius; ties are nobody’s', () => {
    const s = big('land-a')
    stepN(s, 20 * TICKS_PER_DAY) // some homes built
    const land = territory(s)
    const tribes = [0, ...s.tribes.map((t) => t.id)]
    // Nearest building of each tribe, by land steps (from each building, the minimum).
    const near = tribes.map((tribe) => {
      const best = new Int32Array(land.length).fill(-1)
      for (const b of s.structures.filter((x) => x.tribe === tribe)) {
        const d = distanceField(s.map, b.tile, (t) => isPassable(s.map, t))
        for (let i = 0; i < d.length; i++) if (d[i]! >= 0 && (best[i] === -1 || d[i]! < best[i]!)) best[i] = d[i]!
      }
      return best
    })
    for (let i = 0; i < land.length; i++) {
      const ds = near.map((n, k) => (n[i]! >= 0 && n[i]! <= reachOf(s, tribes[k]!) ? n[i]! : Infinity))
      const min = Math.min(...ds)
      const owners = ds.flatMap((d, k) => (d === min ? [tribes[k]!] : []))
      const want = min === Infinity || owners.length > 1 ? -1 : owners[0]!
      expect(land[i], `tile ${i}`).toBe(want)
    }
    for (const b of s.structures) expect(land[b.tile]).toBe(b.tribe)
  })

  it('is the same with or without the cache (a freshly loaded world recomputes it)', () => {
    const s = big('land-b')
    stepN(s, 10 * TICKS_PER_DAY)
    expect([...territory(deserialize(serialize(s)))]).toEqual([...territory(s)])
  })

  it('people forage and chop on their own or unclaimed land, rarely on another tribe’s', () => {
    let work = 0
    let foreign = 0
    for (const seed of ['land-c']) {
      const s = big(seed)
      for (let d = 0; d < 160 * 4; d++) {
        stepN(s, TICKS_PER_DAY / 4)
        const land = territory(s)
        for (const c of s.citizens) {
          const t = c.task
          if (!c.alive || !t || (t.kind !== 'forage' && t.kind !== 'chop') || t.targetTile === null) continue
          work++
          if (foreignTo(land, t.targetTile, c.tribe)) foreign++
        }
      }
    }
    expect(work).toBeGreaterThan(200)
    expect(foreign / work).toBeLessThan(0.004) // about 1% without the dislike (measured)
  }, 120_000)
})
