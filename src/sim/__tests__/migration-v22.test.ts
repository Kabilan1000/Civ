import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, SaveError, serialize } from '../serialize.ts'
import { createWorld, stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v21 → v22 (immunity after illness; Rain with the first answer; illness raises prayers).
// fast-save-v21.json is a GENUINE save written by the "natures and peace" preview (150 days, every
// prayer answered, a prophet, the Harmony nature, people ill at save). Its `.continued.sha256`
// fingerprints that code's world a world year later, run without the faith rule, spirit and
// beliefs set aside.

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)

const v26 = (sp: { unlocked: string[] }) => ({ ...sp, unlocked: sp.unlocked.filter((o) => o !== 'grove' && o !== 'wildwood') }) // (v26: growth goals now bring shaping omens)

describe('v21 → v22: nobody is immune yet; a spirit that has answered holds Rain', () => {
  const json = read('fast-save-v21.json')
  const raw = JSON.parse(json)

  it('is a genuine v21 save', () => {
    expect(raw.schemaVersion).toBe(21)
    expect(raw.citizens[0].immuneUntil).toBeUndefined()
  })

  it('loads with no one immune; everything else as saved', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(w.citizens.every((c) => c.immuneUntil === 0)).toBe(true)
    expect(v26(JSON.parse(JSON.stringify(w.spirit)))).toEqual(raw.spirit) // it already held Rain (from its prophet)
    expect(w.citizens.map((c) => { const { immuneUntil, turnedAwayUntil, tribe, ...rest } = c; void immuneUntil; void turnedAwayUntil; void tribe; return rest })).toEqual(raw.citizens)
  })

  it('a spirit that answered a prayer but has no prophet yet is given Rain (the first answer now unlocks it)', () => {
    // (Synthetic edit of the genuine save: Rain not yet held.)
    const d = JSON.parse(json)
    d.spirit.unlocked = d.spirit.unlocked.filter((o: string) => o !== 'rain')
    expect(deserialize(JSON.stringify(d)).spirit.unlocked).toContain('rain')
    d.spirit.goals = d.spirit.goals.filter((g: { id: string }) => g.id !== 'firstAnswer')
    expect(deserialize(JSON.stringify(d)).spirit.unlocked).not.toContain('rain')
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
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v21.continued.sha256').trim())
  })

  it('save/resume after migration is exact; a bad immunity is rejected', () => {
    const a = deserialize(json)
    stepN(a, 20 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 5 * TICKS_PER_DAY)
    stepN(b, 5 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
    const d = JSON.parse(serialize(createWorld({ seed: 'v22-corrupt' })))
    d.citizens[0].immuneUntil = -1
    expect(() => deserialize(JSON.stringify(d))).toThrow(SaveError)
    d.citizens[0].immuneUntil = 'soon'
    expect(() => deserialize(JSON.stringify(d))).toThrow(SaveError)
  })
})
