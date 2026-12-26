import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, SaveError, serialize } from '../serialize.ts'
import { GOALS } from '../systems/goals.ts'
import { createWorld, stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v18 → v19 (goals that can be pursued). fast-save-v18.json is a
// GENUINE save written by the hard-times preview (150 days, every prayer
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

describe('v18 → v19: goals reworked; nothing else changes', () => {
  const json = read('fast-save-v18.json')
  const raw = JSON.parse(json)

  it('is a genuine v18 save, with goals reached', () => {
    expect(raw.schemaVersion).toBe(18)
    expect(raw.spirit.goals.length).toBeGreaterThan(4)
  })

  it('goals that no longer exist are dropped, the rest kept; people healed are counted from the acts', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    const known = new Set(GOALS.map((g) => g.id as string))
    expect(w.spirit.goals).toEqual(raw.spirit.goals.filter((g: { id: string }) => known.has(g.id)))
    expect(w.spirit.goals.length).toBeLessThan(raw.spirit.goals.length) // 'winter' and/or 'devotion' were reached
    expect(w.spirit.counters.healed).toBe(raw.spirit.acts.filter((a: { omen: string }) => a.omen === 'healing').length)
    expect(w.spirit.unlocked.filter((o) => o !== 'grove' && o !== 'wildwood')).toEqual(raw.spirit.unlocked) // (v26 adds shaping omens for growth goals)
    expect(w.hardship).toEqual(raw.hardship)
  })

  it('a v18 spirit that healed someone but never reached the old winter goal still gets Blessing', () => {
    const d = JSON.parse(json)
    d.spirit.goals = d.spirit.goals.filter((g: { id: string }) => g.id !== 'winter')
    d.spirit.unlocked = d.spirit.unlocked.filter((o: string) => o !== 'blessing')
    expect(d.spirit.goals.some((g: { id: string }) => g.id === 'healed')).toBe(true)
    expect(deserialize(JSON.stringify(d)).spirit.unlocked).toContain('blessing')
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
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v18.continued.sha256').trim())
  })

  it('save/resume after migration is exact; a corrupt healed count is rejected', () => {
    const a = deserialize(json)
    stepN(a, 20 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 5 * TICKS_PER_DAY)
    stepN(b, 5 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
    const d = JSON.parse(serialize(createWorld({ seed: 'v19-corrupt' })))
    d.spirit.counters.healed = -1
    expect(() => deserialize(JSON.stringify(d))).toThrow(SaveError)
    delete d.spirit.counters.healed
    expect(() => deserialize(JSON.stringify(d))).toThrow(SaveError)
  })
})
