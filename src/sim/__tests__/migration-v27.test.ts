import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, serialize } from '../serialize.ts'
import { stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v26 → v27 (V2 rival tribes: everyone is tribe 0; no rivals).
// fast-save-v26.json is a GENUINE save written by the "wishes" preview with its review fixes
// (170 days, every prayer answered, a prophet, the Healing nature, both growth goals reached). Its `.continued.sha256` fingerprints
// that code's world a world year later, run without the faith rule, spirit and beliefs set aside.

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)


describe('v26 → v27: one tribe, no rivals; nothing else changes', () => {
  const json = read('fast-save-v26.json')
  const raw = JSON.parse(json)

  it('is a genuine v26 save', () => {
    expect(raw.schemaVersion).toBe(26)
    expect(raw.tribes).toBeUndefined()
    expect(raw.citizens[0].tribe).toBeUndefined()
  })

  it('loads as one tribe with no rivals; everything else as saved', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(w.tribes).toEqual([])
    expect(w.config.rivals).toBe(0)
    expect(w.citizens.every((c) => c.tribe === 0) && w.structures.every((s) => s.tribe === 0)).toBe(true)
    const plain = stripTribes(JSON.parse(JSON.stringify(w)))
    delete plain.schemaVersion
    const before = { ...raw }
    delete before.schemaVersion
    expect(plain).toEqual(before)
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
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v26.continued.sha256').trim())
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
