import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, serialize } from '../serialize.ts'
import { stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v25 → v26 (shaping magic: Grove with "Grow to 16", Wildwood with "Grow to 24").
// fast-save-v25.json is a GENUINE save written by the "wishes" preview with its review fixes
// (170 days, every prayer answered, a prophet, the Healing nature, both growth goals reached). Its `.continued.sha256` fingerprints
// that code's world a world year later, run without the faith rule, spirit and beliefs set aside.

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)


describe('v25 → v26: a spirit that reached the growth goals holds the shaping omens; nothing else changes', () => {
  const json = read('fast-save-v25.json')
  const raw = JSON.parse(json)

  it('is a genuine v25 save that reached both growth goals', () => {
    expect(raw.schemaVersion).toBe(25)
    const ids = raw.spirit.goals.map((g: { id: string }) => g.id)
    expect(ids).toContain('grow16')
    expect(ids).toContain('grow24')
    expect(raw.spirit.unlocked).not.toContain('grove')
  })

  it('loads holding Grove and Wildwood; everything else as saved', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(w.spirit.unlocked).toEqual([...raw.spirit.unlocked, 'grove', 'wildwood'])
    expect({ ...JSON.parse(JSON.stringify(w.spirit)), unlocked: raw.spirit.unlocked }).toEqual(raw.spirit)
    expect(stripTribes({ citizens: JSON.parse(JSON.stringify(w.citizens)) }).citizens).toEqual(raw.citizens) // (v27: tribe 0)
    const d = JSON.parse(json)
    d.spirit.goals = d.spirit.goals.filter((g: { id: string }) => g.id !== 'grow24')
    expect(deserialize(JSON.stringify(d)).spirit.unlocked).not.toContain('wildwood')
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
      delete c.turnedAwayUntil
    }
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v25.continued.sha256').trim())
  })

  it('save/resume after migration is exact', () => {
    const a = deserialize(json)
    stepN(a, 20 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 5 * TICKS_PER_DAY)
    stepN(b, 5 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
  })
})
