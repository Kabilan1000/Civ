import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BELIEF_PER_FAITH, SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, SaveError, serialize } from '../serialize.ts'
import { founderBelief } from '../systems/spirit.ts'
import { createWorld, stepN, stepWithRules } from '../world.ts'
import { FAITH_ONLY, NO_FAITH, withoutStories, stripTribes } from './withoutStories.ts'

// v14 → v15 (overhaul O2, Faith). fast-save-v14.json is a GENUINE save written
// by commit fb346cb (O1, the published People preview), day 360. Its
// `.continued.sha256` fingerprints that same code's world one world year later
// (canonical JSON without schemaVersion).

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)

describe('v14 → v15: the spirit arrives; the world is untouched', () => {
  const json = read('fast-save-v14.json')
  const raw = JSON.parse(json)

  it('is a genuine v14 save with life logs', () => {
    expect(raw.schemaVersion).toBe(14)
    expect(raw.citizens.some((c: { life: unknown[] }) => c.life.length > 1)).toBe(true)
    expect('spirit' in raw).toBe(false)
  })

  it('loads with beliefs from temperament, no prayers, no faith, no prophet; everything else identical', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    for (const c of w.citizens) {
      expect(c.belief).toBe(founderBelief(c.personality))
      expect(c.lastPrayerTick).toBeNull()
    }
    expect(w.spirit).toMatchObject({ faith: 0, faithEarned: 0, faithCarry: 0, prophetId: null, prayers: [], acts: [], rainUntil: 0, unlocked: ['dream', 'calm', 'healing', 'plenty'], goals: [] })
    const { schemaVersion: _a, ...rest } = raw
    const { schemaVersion: _b, ...now } = JSON.parse(serialize(w))
    expect(withoutStories(now)).toEqual(withoutStories(rest))
    expect(now.citizens.map((c: { life: unknown }) => c.life)).toEqual(raw.citizens.map((c: { life: unknown }) => c.life)) // life logs kept
  })

  it('with the faith rule off it continues for a world year exactly as O1 did; with it on, villagers do the same', () => {
    const off = deserialize(json)
    for (let t = 0; t < 48 * TICKS_PER_DAY; t++) stepWithRules(off, NO_FAITH)
    const later = JSON.parse(serialize(off))
    delete later.schemaVersion
    for (const c of later.citizens) {
      delete c.belief
      delete c.lastPrayerTick
      delete c.blessed // v17
      delete c.sickUntil // v18
      delete c.immuneUntil // v22
      delete c.turnedAwayUntil // v24
    }
    delete later.spirit
    stripTribes(later) // v27
    delete later.hardship
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v14.continued.sha256').trim())
    const on = deserialize(json)
    for (let t = 0; t < 48 * TICKS_PER_DAY; t++) stepWithRules(on, FAITH_ONLY) // faith on (hard times off)
    const people = (w: typeof on) => w.citizens.map((c) => [c.id, c.alive, c.pos, c.needs, c.task?.kind ?? null, c.partnerId, c.childIds])
    expect(people(on)).toEqual(people(off))
    expect(on.spirit.faithEarned).toBeGreaterThan(0)
  })

  it('save/resume after migration is exact', () => {
    const a = deserialize(json)
    stepN(a, 3 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 2 * TICKS_PER_DAY)
    stepN(b, 2 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
  })

  it('rejects corrupt faith data', () => {
    const s = createWorld({ seed: 'v15-corrupt' })
    stepN(s, 3 * TICKS_PER_DAY)
    const bad = (f: (d: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const d = JSON.parse(serialize(s))
      f(d)
      return () => deserialize(JSON.stringify(d))
    }
    expect(bad(() => {})).not.toThrow()
    expect(bad((d) => delete d.spirit)).toThrow(SaveError)
    expect(bad((d) => (d.citizens[0].belief = 101))).toThrow(SaveError)
    expect(bad((d) => (d.spirit.faith = d.spirit.faithEarned + 1))).toThrow(SaveError)
    expect(bad((d) => (d.spirit.faithCarry = BELIEF_PER_FAITH))).toThrow(SaveError)
    expect(bad((d) => d.spirit.prayers.push({ id: 1, citizenId: 2, kind: 'boredom', tick: 0, expiresTick: 10 }))).toThrow(SaveError)
    expect(bad((d) => d.spirit.acts.push({ tick: 0, omen: 'lightning', answered: 0, misread: false }))).toThrow(SaveError)
  })
})
