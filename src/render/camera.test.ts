import { describe, expect, it } from 'vitest'
import { createWorld } from '../sim/index.ts'
import { approach, FOLLOW_ZOOM, viewFor } from './camera.ts'
import { fitWorld } from './layout.ts'
import { thoughtOf } from './thoughts.ts'

describe('follow camera', () => {
  it('at zoom 1 it is exactly the fit-to-view layout', () => {
    expect(viewFor(800, 600, 864, 576, { zoom: 1, cx: 432, cy: 288 })).toEqual(fitWorld(800, 600, 864, 576))
  })

  it('zoomed in, it centres on the target', () => {
    const v = viewFor(800, 600, 864, 576, { zoom: FOLLOW_ZOOM, cx: 432, cy: 288 })
    expect(400 - (v.x + 432 * v.scale)).toBeCloseTo(0)
    expect(300 - (v.y + 288 * v.scale)).toBeCloseTo(0)
  })

  it('never shows past the island edges', () => {
    const v = viewFor(800, 600, 864, 576, { zoom: FOLLOW_ZOOM, cx: 0, cy: 0 }) // a person in the top-left corner
    expect(v.x).toBe(0)
    expect(v.y).toBe(0)
    const w = viewFor(800, 600, 864, 576, { zoom: FOLLOW_ZOOM, cx: 864, cy: 576 })
    expect(w.x + 864 * w.scale).toBeCloseTo(800)
    expect(w.y + 576 * w.scale).toBeCloseTo(600)
  })

  it('eases toward the target and snaps when close; a long stall cannot overshoot', () => {
    const a = { zoom: 1, cx: 0, cy: 0 }
    const b = { zoom: FOLLOW_ZOOM, cx: 100, cy: 50 }
    const half = approach(a, b, 100)
    expect(half.zoom).toBeGreaterThan(1)
    expect(half.zoom).toBeLessThan(FOLLOW_ZOOM)
    let c = a
    for (let i = 0; i < 200; i++) c = approach(c, b, 16)
    expect(c).toEqual(b)
    const stall = approach(a, b, 60_000)
    expect(stall.zoom).toBeLessThanOrEqual(FOLLOW_ZOOM)
  })
})

describe('thought icons', () => {
  it('urgent needs come before the task; sleep shows as sleep', () => {
    const s = createWorld({ seed: 'thoughts' })
    const c = s.citizens[0]!
    c.task = { kind: 'forage', phase: 'moveTo', targetTile: 0, targetId: null, ticksLeft: 0, startedTick: 0 }
    expect(thoughtOf(s, c)).toBe('forage')
    c.needs.satiety = 10
    expect(thoughtOf(s, c)).toBe('hungry')
    c.task = { ...c.task, kind: 'eat' }
    expect(thoughtOf(s, c)).toBe('eat') // already doing something about it
    c.task = { ...c.task, kind: 'rest', phase: 'sleep' }
    expect(thoughtOf(s, c)).toBe('sleep')
    c.alive = false
    expect(thoughtOf(s, c)).toBeNull()
  })
})
