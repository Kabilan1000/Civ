import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, serialize } from '../serialize.ts'
import { currentAge } from '../systems/goals.ts'
import { stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v20 → v21 (natures balanced, Calm that matters, winter as a decision, goals re-paced).
// fast-save-v20.json is a GENUINE save written by the "petitions rest" preview (150 days, every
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

describe('v20 → v21: retired goals are dropped; nothing else changes', () => {
  const json = read('fast-save-v20.json')
  const raw = JSON.parse(json)

  it('is a genuine v20 save', () => {
    expect(raw.schemaVersion).toBe(20)
    expect(raw.spirit.goals.length).toBeGreaterThan(0)
  })

  it('the spirit loads as saved: every goal it reached still exists', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(v26(JSON.parse(JSON.stringify(w.spirit)))).toEqual(raw.spirit)
  })

  it('"grow32" (now "grow28") is dropped from a save that had reached it; the rest are kept in order', () => {
    // (Synthetic edit of the genuine save: no 150-day world reaches 32 people.)
    const d = JSON.parse(json)
    d.spirit.goals.push({ id: 'grow32', tick: d.tick })
    const w = deserialize(JSON.stringify(d))
    expect(w.spirit.goals).toEqual(raw.spirit.goals)
  })

  it('a save that had seen a child come of age (age 3 then) keeps its age: it is credited with the new age-3 goal', () => {
    // (Synthetic edit of the genuine save: it is credited with the age-3 goals it would need.)
    const d = JSON.parse(json)
    const have = new Set(d.spirit.goals.map((g: { id: string }) => g.id))
    for (const id of ['healer', 'hardWinter', 'grow24', 'cameOfAge']) if (!have.has(id)) d.spirit.goals.push({ id, tick: d.tick })
    const w = deserialize(JSON.stringify(d))
    expect(w.spirit.goals.filter((g) => g.id === 'peacemaker')).toHaveLength(1)
    expect(currentAge(w)).toBeGreaterThanOrEqual(4)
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
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v20.continued.sha256').trim())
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
