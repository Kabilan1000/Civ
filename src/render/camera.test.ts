import { describe, expect, it } from 'vitest'
import { createWorld } from '../sim/index.ts'
import { approach, FOLLOW_ZOOM, viewFor, panBy, zoomAround, zoomForTiles } from './camera.ts'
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

describe('free camera (V2)', () => {
  const W = 96 * 24
  const H = 64 * 24
  it('zooming keeps the point under the cursor fixed', () => {
    const cam = { zoom: 2, cx: W / 2, cy: H / 2 }
    const next = zoomAround(800, 600, W, H, cam, 1.5, 200, 150, 10)
    const before = viewFor(800, 600, W, H, cam)
    const after = viewFor(800, 600, W, H, next)
    const wx = (200 - before.x) / before.scale
    expect((200 - after.x) / after.scale).toBeCloseTo(wx, 6)
    expect(next.zoom).toBe(3)
  })
  it('zoom is clamped to [1, max] and the view never leaves the world', () => {
    expect(zoomAround(800, 600, W, H, { zoom: 1, cx: W / 2, cy: H / 2 }, 0.2, 0, 0, 10).zoom).toBe(1)
    expect(zoomAround(800, 600, W, H, { zoom: 9, cx: W / 2, cy: H / 2 }, 4, 0, 0, 10).zoom).toBe(10)
    const far = panBy(800, 600, W, H, { zoom: 4, cx: W / 2, cy: H / 2 }, 1e6, 1e6, 10)
    const v = viewFor(800, 600, W, H, far)
    expect(v.x).toBeCloseTo(0, 6)
    expect(v.y).toBeCloseTo(0, 6)
  })
  it('a drag moves the ground with the finger', () => {
    const cam = { zoom: 4, cx: W / 2, cy: H / 2 }
    const a = viewFor(800, 600, W, H, cam)
    const b = viewFor(800, 600, W, H, panBy(800, 600, W, H, cam, 30, -20, 10))
    expect(b.x - a.x).toBeCloseTo(30, 6)
    expect(b.y - a.y).toBeCloseTo(-20, 6)
  })
  it('zoomForTiles shows about that many tiles, never less than the whole world', () => {
    const z = zoomForTiles(960, 640, W, H, 32, 24)
    const v = viewFor(960, 640, W, H, { zoom: z, cx: W / 2, cy: H / 2 })
    expect(960 / (v.scale * 24)).toBeCloseTo(32, 6)
    expect(zoomForTiles(960, 640, 36 * 24, 24 * 24, 80, 24)).toBe(1)
  })
})
