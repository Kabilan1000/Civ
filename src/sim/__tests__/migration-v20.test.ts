import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, SaveError, serialize } from '../serialize.ts'
import { createWorld, stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v19 → v20 (petitions rest). fast-save-v19.json is a
// GENUINE save written by the stakes preview (150 days, every prayer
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

const v26 = (sp: { unlocked: string[] }) => ({ ...sp, unlocked: sp.unlocked.filter((o) => o !== 'grove' && o !== 'wildwood') }) // (v26: growth goals now bring shaping omens)

describe('v19 → v20: the last petition to close is unknown; nothing else changes', () => {
  const json = read('fast-save-v19.json')
  const raw = JSON.parse(json)

  it('is a genuine v19 save', () => {
    expect(raw.schemaVersion).toBe(19)
    expect(raw.spirit.lastPetitionClosed).toBeUndefined()
  })

  it('no petition rests after loading; the spirit is otherwise as saved', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(w.spirit.lastPetitionClosed).toBeNull()
    const { lastPetitionClosed: _, ...rest } = w.spirit
    void _
    expect(v26(JSON.parse(JSON.stringify(rest)))).toEqual(raw.spirit)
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
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v19.continued.sha256').trim())
  })

  it('save/resume after migration is exact; a corrupt rest is rejected', () => {
    const a = deserialize(json)
    stepN(a, 20 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 5 * TICKS_PER_DAY)
    stepN(b, 5 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
    const d = JSON.parse(serialize(createWorld({ seed: 'v20-corrupt' })))
    d.spirit.lastPetitionClosed = { kind: 'boredom', tick: 0 }
    expect(() => deserialize(JSON.stringify(d))).toThrow(SaveError)
    d.spirit.lastPetitionClosed = { kind: 'hunger', tick: 999999 }
    expect(() => deserialize(JSON.stringify(d))).toThrow(SaveError)
  })
})
