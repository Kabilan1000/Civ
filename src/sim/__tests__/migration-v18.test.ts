import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, SaveError, serialize } from '../serialize.ts'
import { GOALS } from '../systems/goals.ts'
import { vesselCap } from '../systems/spirit.ts'
import { createWorld, stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v17 → v18 (hard times, the faith vessel, dilemmas). fast-save-v17.json is a
// GENUINE save written by the tribe-goals preview (150 days, every prayer
// answered, a prophet, the Harmony nature). Its `.continued.sha256`
// fingerprints that code's world a world year later, run without the faith
// rule, spirit and beliefs set aside.

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)

describe('v17 → v18: hard times arrive; the spirit keeps what it earned', () => {
  const json = read('fast-save-v17.json')
  const raw = JSON.parse(json)

  it('is a genuine v17 save with goals reached and a nature chosen', () => {
    expect(raw.schemaVersion).toBe(17)
    expect(raw.spirit.goals.length).toBeGreaterThan(2)
    expect(raw.spirit.domain).toBe('harmony')
  })

  it('nobody is ill, no winter judged yet; goals that still exist are kept, others dropped', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(w.citizens.every((c) => c.sickUntil === null)).toBe(true)
    expect(w.hardship).toMatchObject({ winterLosses: 0, mildWinters: 0 })
    const known = new Set(GOALS.map((g) => g.id as string))
    expect(w.spirit.goals).toEqual(raw.spirit.goals.filter((g: { id: string }) => known.has(g.id)))
    expect(w.spirit.domain).toBe('harmony')
      })

  it('a native v17 spirit that had not yet unlocked Healing or Plenty is given them (v18 starts with both)', () => {
    const d = JSON.parse(json)
    d.spirit.unlocked = ['dream', 'calm']
    d.spirit.goals = []
    const w = deserialize(JSON.stringify(d))
    expect(w.spirit.unlocked).toEqual(['dream', 'calm', 'healing', 'plenty'])
    const kept = deserialize(json).spirit.unlocked
    expect(kept.slice(0, raw.spirit.unlocked.length)).toEqual(raw.spirit.unlocked) // order kept; nothing lost
  })

  it('faith above the new vessel is lost at the next dawn, and never exceeds it after', () => {
    const w = deserialize(json)
    stepN(w, TICKS_PER_DAY - (w.tick % TICKS_PER_DAY))
    expect(w.spirit.faith).toBeLessThanOrEqual(vesselCap(w))
    for (let d = 0; d < 10; d++) {
      stepN(w, TICKS_PER_DAY)
      expect(w.spirit.faith).toBeLessThanOrEqual(vesselCap(w))
    }
  })

  it('villagers continue for a world year exactly as the previous preview did (faith and hard times off)', () => {
    const w = deserialize(json)
    for (let t = 0; t < 48 * TICKS_PER_DAY; t++) stepWithRules(w, NO_FAITH)
    const later = JSON.parse(serialize(w))
    delete later.schemaVersion
    delete later.spirit
    stripTribes(later) // v27
    delete later.hardship
    for (const c of later.citizens) {
      delete c.belief
      delete c.lastPrayerTick
      delete c.blessed
      delete c.sickUntil
      delete c.immuneUntil
      delete c.turnedAwayUntil // v24
    }
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v17.continued.sha256').trim())
  })

  it('save/resume after migration is exact with hard times on; corrupt v18 data is rejected', () => {
    const a = deserialize(json)
    stepN(a, 20 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 5 * TICKS_PER_DAY)
    stepN(b, 5 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
    const s = createWorld({ seed: 'v18-corrupt' })
    const bad = (f: (d: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const d = JSON.parse(serialize(s))
      f(d)
      return () => deserialize(JSON.stringify(d))
    }
    expect(bad(() => {})).not.toThrow()
    expect(bad((d) => delete d.hardship)).toThrow(SaveError)
    expect(bad((d) => (d.hardship.rng = [1, 2, 3]))).toThrow(SaveError)
    expect(bad((d) => (d.hardship.mildWinters = -1))).toThrow(SaveError)
    expect(bad((d) => (d.citizens[0].sickUntil = 'soon'))).toThrow(SaveError)
    expect(bad((d) => ((d.citizens[0].alive = false), (d.citizens[0].sickUntil = 5)))).toThrow(SaveError)
    expect(bad((d) => (d.spirit.goals = [{ id: 'succession', tick: 0 }]))).toThrow(SaveError) // a goal that no longer exists
  })
})
