import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION, TICKS_PER_DAY } from '../constants.ts'
import { deserialize, serialize } from '../serialize.ts'
import { stepN, stepWithRules } from '../world.ts'
import { NO_FAITH, stripTribes } from './withoutStories.ts'

// v15 → v16 (O2 redesign: tribe petitions, the prophet relays personal
// prayers). fast-save-v15.json is a GENUINE save written by commit bf23eef
// (the Faith preview) after 120 days in which every prayer was answered: it
// has a prophet, 200 recorded acts and an open prayer. Its
// `.continued.sha256` fingerprints that code's world one world year later,
// run without the faith rule.

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8')
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v)

describe('v15 → v16: the tribe first, the prophet later', () => {
  const json = read('fast-save-v15.json')
  const raw = JSON.parse(json)

  it('is a genuine v15 save with a prophet, acts and an open prayer', () => {
    expect(raw.schemaVersion).toBe(15)
    expect(raw.spirit.prophetId).not.toBeNull()
    expect(raw.spirit.acts.length).toBeGreaterThan(50)
    expect(raw.spirit.prayers.length).toBeGreaterThan(0)
  })

  it('keeps beliefs, faith, the prophet and every act; open prayers become (at most one) personal prayer', () => {
    const w = deserialize(json)
    expect(w.schemaVersion).toBe(SCHEMA_VERSION)
    expect(w.citizens.map((c) => c.belief)).toEqual(raw.citizens.map((c: { belief: number }) => c.belief))
    const { prayers, lastPetitionTick, lastRelayTick, lastPetitionClosed, acts, unlocked: _u, goals, domain, domainTick: _dt, counters, ...spirit } = w.spirit
    const { prayers: rawPrayers, acts: rawActs, counters: rawCounters, ...rawSpirit } = raw.spirit
    expect(spirit).toEqual(rawSpirit)
    expect(counters).toMatchObject(rawCounters) // plus the v17 counters
    expect(goals).toEqual([])
    expect(lastPetitionClosed).toBeNull() // v20
    expect(domain).toBeNull()
    expect(acts).toEqual(rawActs)
    expect(lastPetitionTick).toBe(-1)
    expect(lastRelayTick).toBe(-1)
    expect(prayers).toEqual(rawPrayers.slice(-1).map((p: object) => ({ ...p, scope: 'person' })))
  })

  it('villagers continue for a world year exactly as the Faith preview did (faith rule off)', () => {
    const w = deserialize(json)
    for (let t = 0; t < 48 * TICKS_PER_DAY; t++) stepWithRules(w, NO_FAITH)
    const later = JSON.parse(serialize(w))
    delete later.schemaVersion
    delete later.spirit
    stripTribes(later) // v27 // what v16 changes
    delete later.hardship
    for (const c of later.citizens) {
      delete c.belief
      delete c.lastPrayerTick
      delete c.blessed // v17
      delete c.sickUntil // v18
      delete c.immuneUntil // v22
      delete c.turnedAwayUntil // v24
    }
    expect(createHash('sha256').update(canon(later)).digest('hex')).toBe(read('fast-save-v15.continued.sha256').trim())
  })

  it('save/resume after migration is exact, and the redesigned spirit runs on', () => {
    const a = deserialize(json)
    stepN(a, 3 * TICKS_PER_DAY)
    const b = deserialize(serialize(a))
    stepN(a, 4 * TICKS_PER_DAY)
    stepN(b, 4 * TICKS_PER_DAY)
    expect(serialize(b)).toBe(serialize(a))
    expect(a.spirit.prayers.filter((p) => p.scope === 'person').length).toBeLessThanOrEqual(1)
    expect(a.spirit.prayers.filter((p) => p.scope === 'tribe').length).toBeLessThanOrEqual(1)
  })
})
