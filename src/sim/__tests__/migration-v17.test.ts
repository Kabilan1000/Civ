import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GOAL_HELD_UNLOCK_FAITH, SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, SaveError, serialize } from '../serialize.ts'
import { createWorld, stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v16 → v17 (tribe goals, the spirit's nature, blessings). fast-save-v16.json
// is a GENUINE save written by commit f3d693b (the redesigned Faith preview)
// after 150 days with every prayer answered: a prophet, 2,000+ faith earned.
// Its `.continued.sha256` fingerprints that code's world a world year later,
// run without the faith rule, spirit and beliefs set aside.

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)

describe('v16 → v17: goals arrive; nothing already earned is taken away', () => {
  const json = read('fast-save-v16.json')
  const raw = JSON.parse(json)

  it('is a genuine v16 save with a prophet and plenty of faith earned', () => {
    expect(raw.schemaVersion).toBe(16)
    expect(raw.spirit.prophetId).not.toBeNull()
    expect(raw.spirit.faithEarned).toBeGreaterThan(50)
  })

  it('keeps the omens already unlocked by faith; no goals yet; no nature; nobody blessed', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(w.spirit.unlocked).toEqual(['dream', 'calm', 'healing', 'plenty', 'rain'])
    expect(w.spirit.goals).toEqual([])
    expect(w.spirit.domain).toBeNull()
    expect(w.spirit.counters).toMatchObject({ ...raw.spirit.counters, prophets: 1, bornBlessed: 0 })
    expect(w.citizens.every((c) => c.blessed === false)).toBe(true)
  })

  it('the goals it has already met are reached at the next dawn', () => {
    const w = deserialize(json)
    stepN(w, TICKS_PER_DAY - (w.tick % TICKS_PER_DAY))
    expect(w.spirit.goals.map((g) => g.id).slice(0, 3)).toEqual(['firstAnswer', 'prophet', 'firstBirth'])
    // Rain was already unlocked by faith: the first-answer goal (which now unlocks it) grants faith instead, and says so.
    const first = w.events.find((e) => e.kind === 'goalReached' && e.data?.goal === 'firstAnswer')!
    expect(first.data).toEqual({ goal: 'firstAnswer', faith: GOAL_HELD_UNLOCK_FAITH })
    const prophet = w.events.find((e) => e.kind === 'goalReached' && e.data?.goal === 'prophet')!
    expect(prophet.data).toEqual({ goal: 'prophet', faith: 5 })
  })

  it('villagers continue for a world year exactly as the previous preview did (faith rule off)', () => {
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
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v16.continued.sha256').trim())
  })

  it('save/resume after migration is exact; corrupt goal data is rejected', () => {
    const a = deserialize(json)
    stepN(a, 3 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 2 * TICKS_PER_DAY)
    stepN(b, 2 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
    const s = createWorld({ seed: 'v17-corrupt' })
    const bad = (f: (d: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const d = JSON.parse(serialize(s))
      f(d)
      return () => deserialize(JSON.stringify(d))
    }
    expect(bad(() => {})).not.toThrow()
    expect(bad((d) => (d.spirit.unlocked = ['calm']))).toThrow(SaveError) // dream and calm are always unlocked
    expect(bad((d) => (d.spirit.goals = [{ id: 'conquest', tick: 0 }]))).toThrow(SaveError)
    expect(bad((d) => (d.spirit.goals = [{ id: 'prophet', tick: 0 }, { id: 'prophet', tick: 0 }]))).toThrow(SaveError)
    expect(bad((d) => (d.spirit.domain = 'war'))).toThrow(SaveError)
    expect(bad((d) => (d.spirit.domain = 'harvest'))).toThrow(SaveError) // without domainTick
    expect(bad((d) => (d.spirit.domainTick = 0))).toThrow(SaveError) // without a domain
    expect(bad((d) => (d.citizens[0].blessed = 'yes'))).toThrow(SaveError)
  })
})
