// Versioned save format. serialize() is plain JSON.stringify; deserialize()
// parses, migrates older schema versions step by step, then validates the
// full shape before handing back a WorldState.

import {
  ARCHIVE_MAX,
  DAYS_PER_YEAR,
  CLASSIC_PROFILE,
  MAX_OVERCROWD,
  MAX_RIVALS,
  TICKS_PER_DAY,
  TICKS_PER_YEAR,
  ECO_HISTORY_MAX,
  LIFE_LOG_MAX,
  OMENS,
  MAX_OPEN_PRAYERS,
  BELIEF_PER_FAITH,
  SPIRIT_ACTS_MAX,
  GENERATIONS_MAX,
  HISTORY_MAX,
  MAX_EVENTS,
  MAX_MEMORIES,
  PLANT_STAGE_MAX,
  ROLES,
  SCHEMA_VERSION,
  SHELTER_CAPACITY,
  TERRAINS,
} from './constants.ts'
import { assignMigratedAges, fnv1a32 } from './ecology/flora.ts'
import { seedRng } from './rng.ts'
import { founderBelief, newSpirit } from './systems/spirit.ts'
import { GOALS } from './systems/goals.ts'
import type { Personality, TileMap, WorldState } from './types.ts'

/** The omens a v18 spirit starts with (systems/spirit.ts newSpirit), fixed here for the migration. */
const START_OMENS_V18 = ['dream', 'calm', 'healing', 'plenty']

export type SaveErrorCode = 'invalid-json' | 'unsupported-version' | 'invalid-data'

export class SaveError extends Error {
  readonly code: SaveErrorCode
  constructor(code: SaveErrorCode, message: string) {
    super(message)
    this.name = 'SaveError'
    this.code = code
  }
}

/**
 * migrations[v] upgrades raw data from schema v to v + 1. Each migration
 * only adds or reshapes fields; validation runs after the last one.
 */
type Migration = (data: Record<string, unknown>) => Record<string, unknown>
const migrations: Record<number, Migration> = {
  // v1 → v2 (M4): add the resource ledger. Older worlds start counting from 0,
  // so conservation checks hold from the moment they are loaded.
  1: (data) => ({
    ...data,
    ledger: { foodGathered: 0, woodGathered: 0, foodRegrown: 0, woodRegrown: 0, foodEaten: 0 },
  }),
  // v2 → v3 (M5): structures get an explicit construction stage, wood
  // requirement and last-work tick (replacing `complete`); citizens get a
  // death cause; the ledger counts goods lost with the dead.
  2: (data) => {
    const structures = (data.structures as Record<string, unknown>[]).map(({ complete, ...s }) => ({
      ...s,
      stage: complete ? 'complete' : 'planned',
      woodRequired: s.woodDelivered ?? 0,
      lastWorkTick: data.tick,
    }))
    const citizens = (data.citizens as Record<string, unknown>[]).map((c) => ({
      ...c,
      deathCause: c.alive === false ? 'starvation' : null,
    }))
    const ledger = { ...(data.ledger as Record<string, unknown>), foodLost: 0, woodLost: 0 }
    return { ...data, structures, citizens, ledger }
  },
  // v3 → v4 (M6): memories get unique ids (allocated from nextId in citizen
  // order — v3 never recorded any, but older hand-made data is handled);
  // citizens get lastSocialTick (null = never socialised).
  3: (data) => {
    let nextId = data.nextId as number
    const citizens = (data.citizens as Record<string, unknown>[]).map((c) => ({
      ...c,
      memories: ((c.memories as Record<string, unknown>[]) ?? []).map((m) => ({ id: nextId++, ...m })),
      lastSocialTick: null,
    }))
    return { ...data, citizens, nextId }
  },
  // v4 → v5 (M7): an empty history (no snapshots are fabricated for the
  // past — recording starts at the next HISTORY_INTERVAL tick) and
  // lastDecisionTick = null (the stored lastScores' tick is unknown).
  4: (data) => ({
    ...data,
    history: [],
    citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({ ...c, lastDecisionTick: null })),
  }),
  // v5 → v6 (M10b): plant lifecycles. Every plant becomes mature with its
  // amount and max unchanged, and gets a lifespan and age derived from hashes
  // of seed and tile (staggered like new worlds, no RNG state; TDS §6.5). Plants are never
  // removed or moved — including those near structures, inside what is now
  // the settlement clearing (TDS §7.11). The ledger gains decay counters, the
  // world an ecology stream and counters, and events their own id counter
  // (starting at nextId, so every existing id stays unique). History samples
  // are kept unchanged.
  5: (data) => {
    const tick = data.tick as number
    const seed = String((data.config as Record<string, unknown>).seed)
    const map = data.map as Record<string, unknown>
    const migrated = {
      ...map,
      resources: (map.resources as (Record<string, unknown> | null)[]).map((r) => (r ? { ...r } : null)),
    } as unknown as TileMap
    assignMigratedAges(migrated, seed, tick)
    return {
      ...data,
      nextEventId: data.nextId,
      map: migrated,
      ledger: { ...(data.ledger as Record<string, unknown>), foodDecayed: 0, woodDecayed: 0 },
      ecology: {
        rng: seedRng(`${seed}#ecology@${tick}`),
        counters: { births: { berries: 0, wood: 0 }, deaths: { berries: 0, wood: 0 }, seedsCast: 0, fallenFruitSprouts: 0 },
      },
    }
  },
  // v6 → v7 (Population V1): every existing citizen is a founder-like adult
  // aged CLASSIC_PROFILE.founderAge — the rules those worlds live by — (birthday spread over the year), derived from a hash of
  // seed and id — no RNG state — with bornTick on a dawn. No families yet:
  // parents, partner and children start empty. An empty archive and a
  // population stream (seed#population@tick) with zero counters.
  6: (data) => {
    const tick = data.tick as number
    const seed = String((data.config as Record<string, unknown>).seed)
    const dayStart = tick - (tick % TICKS_PER_DAY)
    const citizens = (data.citizens as Record<string, unknown>[]).map((c) => {
      const h = fnv1a32(`${seed}:founder:${String(c.id)}`)
      const years = CLASSIC_PROFILE.founderAge.min + (h % (CLASSIC_PROFILE.founderAge.max - CLASSIC_PROFILE.founderAge.min + 1))
      const dayOfYear = (h >>> 8) % DAYS_PER_YEAR
      return {
        ...c,
        bornTick: dayStart - (years * DAYS_PER_YEAR + dayOfYear) * TICKS_PER_DAY,
        parentIds: null,
        partnerId: null,
        childIds: [],
        lastChildTick: null,
      }
    })
    return {
      ...data,
      citizens,
      archive: [],
      population: {
        rng: seedRng(`${seed}#population@${tick}`),
        // Deaths that really happened before migration are counted (all were from needs).
        counters: { births: 0, deaths: (data.citizens as Record<string, unknown>[]).filter((c) => c.alive === false).length, oldAgeDeaths: 0, partnerships: 0, comingOfAge: 0, archived: 0 },
      },
    }
  },
  // v7 → v8 (M10c): plant senescence and reproduction switch on. Before M10c
  // plants kept ageing while senescence was off, so in an established world
  // most are already past their lifespan and would all die at the first dawn.
  // Every living mature plant (all of them, before M10c) therefore gets a
  // fresh lifespan and an age in its mature window relative to the save's
  // current day, from hashes of seed, tile and a 'v8' salt — staggered so that
  // no more than 10% of a kind share a death day. Positions, kinds, amounts
  // and caps are unchanged; citizens, families, buildings, ledger, events and
  // history are untouched.
  7: (data) => {
    const tick = data.tick as number
    const seed = String((data.config as Record<string, unknown>).seed)
    const map = data.map as Record<string, unknown>
    const migrated = {
      ...map,
      resources: (map.resources as (Record<string, unknown> | null)[]).map((r) => (r ? { ...r } : null)),
    } as unknown as TileMap
    assignMigratedAges(migrated, seed, tick, 'v8:', (n) => n.stage === 'mature')
    return { ...data, map: migrated }
  },
  // v8 → v9 (returning fog): a per-tile lastSeen tick. Discovery is kept as
  // it was (permanent); every discovered tile counts as seen at the save's
  // tick, so the fog returns gradually from then on rather than all at once.
  8: (data) => {
    const tick = data.tick as number
    const map = data.map as Record<string, unknown>
    const lastSeen = (map.discovered as number[]).map((d) => (d === 1 ? tick : -1))
    return { ...data, map: { ...map, lastSeen } }
  },
  // v9 → v10 (demographic profiles): a world keeps the rules it was simulated
  // under. Every existing save lived by the classic profile, so it gets that
  // one — ages, families and histories are untouched; only new worlds use the
  // accelerated profile.
  // v10 → v11 (long-term history): an empty Generations history. Nothing is
  // fabricated for the past; the recent 60-day history is kept as it was, and
  // the long view starts filling at the next season.
  10: (data) => ({ ...data, generations: [] }),
  // The v10 profile shape had no carrying-capacity field (added in v12 below).
  9: (data) => {
    const { birthBushesPerPersonPermille: _added, ...v10Classic } = CLASSIC_PROFILE
    void _added
    return {
      ...data,
      population: {
        ...(data.population as Record<string, unknown>),
        profile: { ...v10Classic, founderAge: { ...CLASSIC_PROFILE.founderAge }, fertileAge: { ...CLASSIC_PROFILE.fertileAge } },
      },
    }
  },
  // v11 → v12 (carrying capacity): births in new fast-profile worlds also need
  // bearing berry bushes per person. Every existing world — classic or fast —
  // was simulated without that check, so it keeps living without it (0 = no
  // check): its demographics are never changed by loading it. Everything
  // else is untouched.
  // v17 → v18 (hard times, the faith vessel): the four starting omens are held; nobody is ill; no winter
  // judged yet (the current one, if any, counts from now); goals that no
  // longer exist are dropped (reached goals that remain are kept). Faith
  // above the new vessel is lost at the next dawn.
  // v22 → v23 (round-5 playtest): no shape change. A new event kind (goalMissed), a harder illness and the
  // thanks offering are rules, not data; the bump marks that a v23 world may hold the new event.
  22: (data) => data,
  // v24 → v25 (wishes): no shape change; a prayer may now be a couple's wish for a child ('child').
  // v23 → v24 (real dilemmas): nobody has turned away from the spirit yet.
  // v25 → v26 (shaping magic): Grove now comes with 'grow16' and Wildwood with 'grow24'; a spirit that reached
  // them holds the new omens.
  // v26 → v27 (V2 rival tribes): everyone and everything belongs to the player's tribe; no rivals.
  26: (data) => ({
    ...data,
    config: { ...(data.config as Record<string, unknown>), rivals: 0 },
    citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({ ...c, tribe: 0 })),
    structures: (data.structures as Record<string, unknown>[]).map((x) => ({ ...x, tribe: 0 })),
    tribes: [],
  }),
  25: (data) => {
    const spirit = data.spirit as Record<string, unknown>
    const reached = new Set((spirit.goals as { id: string }[]).map((g) => g.id))
    const unlocked = [...(spirit.unlocked as string[])]
    if (reached.has('grow16') && !unlocked.includes('grove')) unlocked.push('grove')
    if (reached.has('grow24') && !unlocked.includes('wildwood')) unlocked.push('wildwood')
    return { ...data, spirit: { ...spirit, unlocked } }
  },
  24: (data) => data,
  23: (data) => ({ ...data, citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({ ...c, turnedAwayUntil: 0 })) }),
  // v21 → v22 (immunity; Rain with the first answer): nobody is immune yet; a spirit that has answered a
  // prayer holds Rain (the first answer now unlocks it).
  21: (data) => {
    const spirit = data.spirit as Record<string, unknown>
    const unlocked = spirit.unlocked as string[]
    const answered = (spirit.goals as { id: string }[]).some((g) => g.id === 'firstAnswer')
    return {
      ...data,
      citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({ ...c, immuneUntil: 0 })),
      spirit: answered && !unlocked.includes('rain') ? { ...spirit, unlocked: [...unlocked, 'rain'] } : spirit,
    }
  },
  // v20 → v21 (natures balanced, goals re-paced): goals that no longer exist are dropped ('grow32').
  // 'cameOfAge' moved from age 3 to age 4 and 'peacemaker' took its place, so a save that had it is credited
  // with the new age-3 goal too — it stays in the age it was in (a review: it could fall back an age and lose faith).
  20: (data) => {
    const spirit = data.spirit as Record<string, unknown>
    const known = new Set(GOALS.map((g) => g.id as string))
    const goals = (spirit.goals as { id: string; tick: number }[]).filter((g) => known.has(g.id))
    const came = goals.find((g) => g.id === 'cameOfAge')
    if (came && !goals.some((g) => g.id === 'peacemaker')) goals.push({ id: 'peacemaker', tick: came.tick })
    return { ...data, spirit: { ...spirit, goals } }
  },
  // v19 → v20: the last petition to close is not known; none rests.
  19: (data) => ({ ...data, spirit: { ...(data.spirit as Record<string, unknown>), lastPetitionClosed: null } }),
  // v18 → v19 (goals that can be pursued): goals that no longer exist are dropped ('winter', 'devotion');
  // people healed are counted from the acts the save still holds (healing someone ill or below 50 health
  // is not recorded there, so every healing act counts — at most the last SPIRIT_ACTS_MAX).
  18: (data) => {
    const spirit = data.spirit as Record<string, unknown>
    const known = new Set(GOALS.map((g) => g.id as string))
    const healed = (spirit.acts as { omen: string }[]).filter((a) => a.omen === 'healing').length
    return {
      ...data,
      spirit: {
        ...spirit,
        goals: (spirit.goals as { id: string }[]).filter((g) => known.has(g.id)),
        counters: { ...(spirit.counters as Record<string, number>), healed },
        // Blessing came from 'winter' in v18 and comes from 'healed' now (a review: a save with 'healed'
        // but not 'winter' would never get it).
        unlocked:
          (spirit.goals as { id: string }[]).some((g) => g.id === 'healed') && !(spirit.unlocked as string[]).includes('blessing')
            ? [...(spirit.unlocked as string[]), 'blessing']
            : spirit.unlocked,
      },
    }
  },
  17: (data) => {
    const seed = (data.config as Record<string, unknown>).seed as string
    const tick = data.tick as number
    const spirit = data.spirit as Record<string, unknown>
    const known = new Set(GOALS.map((g) => g.id as string))
    return {
      ...data,
      citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({ ...c, sickUntil: null })),
      spirit: {
        ...spirit,
        goals: (spirit.goals as { id: string }[]).filter((g) => known.has(g.id)),
        // v18 spirits start with the four omens that answer any petition; under v17 Healing and Plenty
        // came from goals that now grant other things (a review: they could stay locked for good).
        unlocked: [...(spirit.unlocked as string[]), ...START_OMENS_V18.filter((o) => !(spirit.unlocked as string[]).includes(o))],
      },
      hardship: { rng: seedRng(`${seed}#hardship@${tick}`), winterLosses: 0, mildWinters: 0 },
    }
  },
  // v16 → v17 (tribe goals, the spirit's nature, blessings): omens a spirit
  // had already unlocked by faith earned stay unlocked; no goal has been
  // reached yet (those already met are reached at the next dawn); no nature
  // chosen; nobody blessed. A spirit that has a prophet has seen one rise.
  16: (data) => {
    const spirit = data.spirit as Record<string, unknown>
    const earned = spirit.faithEarned as number
    const counters = spirit.counters as Record<string, number>
    return {
      ...data,
      citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({ ...c, blessed: false })),
      spirit: {
        ...spirit,
        counters: { ...counters, prophets: spirit.prophetId === null ? 0 : 1, bornBlessed: 0 },
        // What a new world starts with, plus what faith had already unlocked.
        unlocked: (['dream', 'calm', 'healing', 'plenty', 'rain'] as const).filter((o) => o !== 'rain' || earned >= OMENS[o].unlock),
        goals: [],
        domain: null,
        domainTick: null,
      },
    }
  },
  // v15 → v16 (O2 redesign: the tribe first, the prophet later): open prayers
  // become personal prayers, no tribe petition has been raised yet, and past
  // acts have no recorded effect. Beliefs, faith and the prophet are kept.
  15: (data) => {
    const spirit = data.spirit as Record<string, unknown>
    return {
      ...data,
      spirit: {
        ...spirit,
        prayers: (spirit.prayers as Record<string, unknown>[]).slice(-1).map((p) => ({ ...p, scope: 'person' })),
        lastPetitionTick: -1,
        lastRelayTick: -1,
      },
    }
  },
  // v14 → v15 (overhaul O2, Faith): everyone gets a starting belief from their
  // temperament (the same rule as a new world's founders) and no prayer yet;
  // the spirit begins with no faith, no prophet and no acts. Its own RNG
  // stream is seeded from the world seed and the save's tick.
  14: (data) => {
    const tick = data.tick as number
    const seed = String((data.config as Record<string, unknown>).seed)
    return {
      ...data,
      citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({
        ...c,
        belief: founderBelief(c.personality as Personality),
        lastPrayerTick: null,
      })),
      spirit: newSpirit(seedRng(`${seed}#spirit@${tick}`)),
    }
  },
  // v13 → v14 (overhaul O1, life logs): every citizen gets an empty life log.
  // The past is not reconstructed: stories of older lives are told from the
  // facts that were always stored (birth, parents, partner, children, death).
  13: (data) => ({
    ...data,
    citizens: (data.citizens as Record<string, unknown>[]).map((c) => ({ ...c, life: [] })),
  }),
  // v12 → v13 (observability): an empty daily ecology record and zeroed
  // activity tallies. Nothing is reconstructed for the past — the dashboard
  // fills from the next dawn — and nothing that drives the simulation changes.
  12: (data) => ({
    ...data,
    ecoHistory: [],
    activity: { forageTrips: 0, forageSteps: 0, resurveys: 0, birthsHeldByLand: 0 },
  }),
  11: (data) => {
    const population = data.population as Record<string, unknown>
    const profile = population.profile as Record<string, unknown>
    return { ...data, population: { ...population, profile: { ...profile, birthBushesPerPersonPermille: 0 } } }
  },
}

export function serialize(state: WorldState): string {
  return JSON.stringify(state)
}

/** Repair (playtest 10): v27 saves from before the fix knew tiles a rival's visit told them of without a last-seen tick.
 *  Those tiles count as seen at tick 0 (long stale), which is what the fog shows anyway. Anything else is untouched. */
function repairToldRoutes(data: Record<string, unknown>): void {
  if (data.schemaVersion !== 27 || !Array.isArray(data.tribes) || data.tribes.length === 0) return
  const map = data.map as { discovered?: unknown; lastSeen?: unknown } | undefined
  if (!map || !Array.isArray(map.discovered) || !Array.isArray(map.lastSeen) || map.discovered.length !== map.lastSeen.length) return
  for (let i = 0; i < map.discovered.length; i++) if (map.discovered[i] === 1 && map.lastSeen[i] === -1) map.lastSeen[i] = 0
}

export function deserialize(json: string): WorldState {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new SaveError('invalid-json', 'Save data is not valid JSON')
  }
  if (!isRecord(raw)) throw new SaveError('invalid-data', 'Save data must be a JSON object')

  let data = raw
  const version = data.schemaVersion
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new SaveError('unsupported-version', `Save has missing or invalid schemaVersion: ${String(version)}`)
  }
  if ((version as number) > SCHEMA_VERSION) {
    throw new SaveError(
      'unsupported-version',
      `Save schemaVersion ${String(version)} is newer than supported version ${SCHEMA_VERSION}`,
    )
  }
  for (let v = version as number; v < SCHEMA_VERSION; v++) {
    const migrate = migrations[v]
    if (!migrate) throw new SaveError('unsupported-version', `No migration from schemaVersion ${v}`)
    data = migrate(data)
    data.schemaVersion = v + 1
  }
  repairToldRoutes(data)
  validateWorld(data)
  return data
}

// ── Validation ──────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function fail(path: string, expected: string): never {
  throw new SaveError('invalid-data', `Invalid save data at ${path}: expected ${expected}`)
}

function obj(v: unknown, path: string): Record<string, unknown> {
  return isRecord(v) ? v : fail(path, 'object')
}

function arr(v: unknown, path: string): unknown[] {
  return Array.isArray(v) ? v : fail(path, 'array')
}

function int(v: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) {
    fail(path, `integer in [${min}, ${max}]`)
  }
  return v as number
}

function num(v: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(path, `number in [${min}, ${max}]`)
  return v
}

function str(v: unknown, path: string): string {
  return typeof v === 'string' ? v : fail(path, 'string')
}

function bool(v: unknown, path: string): boolean {
  return typeof v === 'boolean' ? v : fail(path, 'boolean')
}

function oneOf<T extends string>(v: unknown, options: readonly T[], path: string): T {
  return options.includes(v as T) ? (v as T) : fail(path, `one of ${options.join(', ')}`)
}

function nullable<T>(v: unknown, path: string, check: (v: unknown, path: string) => T): T | null {
  return v === null ? null : check(v, path)
}

const RESOURCE_KINDS = ['berries', 'wood'] as const
const PLANT_STAGES = ['seedling', 'young', 'mature', 'old', 'dead'] as const
const ACTION_KINDS = ['eat', 'forage', 'chop', 'deliver', 'share', 'build', 'rest', 'socialize', 'explore', 'wander', 'visit', 'idle'] as const
const STRUCTURE_KINDS = ['campfire', 'shelter'] as const
const STRUCTURE_STAGES = ['planned', 'underConstruction', 'complete'] as const
const DEATH_CAUSES = ['starvation', 'exhaustion', 'oldAge', 'illness'] as const
const LIFE_KINDS = ['arrived', 'visited', 'born', 'childBorn', 'cameOfAge', 'partnered', 'friendship', 'rivalry', 'discovered', 'roleChanged', 'movedIn', 'lost', 'died', 'prophet', 'blessed', 'answered', 'passedOver'] as const
const PRAYER_KINDS = ['hunger', 'sickness', 'weariness', 'quarrel', 'child', 'fear'] as const
const OMEN_KINDS = ['dream', 'calm', 'healing', 'plenty', 'rain', 'blessing', 'grove', 'wildwood', 'sign'] as const
const DOMAINS = ['harvest', 'healing', 'harmony'] as const
const MEMORY_KINDS = [
  'foundResource', 'resourceDepleted', 'chat', 'argument',
  'receivedFood', 'gaveFood', 'builtShelter', 'sawDeath', 'discovered', 'childBorn', 'partnered', 'visited',
] as const
const EVENT_KINDS = [
  'worldCreated', 'dayStarted', 'shelterStarted', 'shelterCompleted', 'shelterAbandoned', 'movedIn', 'chat', 'argument',
  'sharedFood', 'discovered', 'starving', 'died', 'friendship', 'rivalry', 'born', 'cameOfAge', 'partnered', 'roleChanged',
  'prayed', 'prayerAnswered', 'prayerFaded', 'prayerComforted', 'tribeLapsed', 'omen', 'prophetChosen', 'goalReached', 'goalMissed', 'ageReached', 'domainChosen', 'fellIll', 'recovered', 'passedOver', 'winterForecast', 'tribeMet', 'joinedTribe', 'visited', 'tribeTurned', 'tribeDwindling', 'tribeLost', 'legacy',
] as const

function validateWorld(d: Record<string, unknown>): asserts d is Record<string, unknown> & WorldState {
  const config = obj(d.config, 'config')
  str(config.seed, 'config.seed')
  const width = int(config.width, 'config.width', 1)
  const height = int(config.height, 'config.height', 1)
  int(config.citizenCount, 'config.citizenCount', 1)
  int(config.rivals, 'config.rivals', 0, MAX_RIVALS)

  // Rival tribes (v27): ids 1… ascending, each with its own stores and knowledge of the land.
  const tribeIds = new Set<number>([0])
  arr(d.tribes, 'tribes').forEach((raw, i) => {
    const p = `tribes[${i}]`
    const t = obj(raw, p)
    const tid = int(t.id, `${p}.id`, 1)
    if (tid !== i + 1) fail(`${p}.id`, `${i + 1} (ascending from 1)`)
    tribeIds.add(tid)
    str(t.name, `${p}.name`)
    const ts = obj(t.stockpile, `${p}.stockpile`)
    num(ts.food, `${p}.stockpile.food`, 0)
    num(ts.wood, `${p}.stockpile.wood`, 0)
    const known = arr(t.discovered, `${p}.discovered`)
    if (known.length !== width * height) fail(`${p}.discovered`, `${width * height} entries`)
    known.forEach((v, j) => v !== 0 && v !== 1 && fail(`${p}.discovered[${j}]`, '0 or 1'))
    nullable(t.metTick, `${p}.metTick`, (v, q) => int(v, q, 0, d.tick as number))
    if (t.turnedTick !== undefined) int(t.turnedTick, `${p}.turnedTick`, 0, d.tick as number)
    if (t.lostTick !== undefined) int(t.lostTick, `${p}.lostTick`, 0, d.tick as number)
    if (t.dwindling !== undefined && t.dwindling !== true) throw new SaveError('invalid-data', `Invalid save data at ${p}.dwindling: expected true or absent`)
    if (t.feared !== undefined && t.feared !== true) throw new SaveError('invalid-data', `Invalid save data at ${p}.feared: expected true or absent`)
  })
  const tribeOf = (v: unknown, path: string) => {
    const t = int(v, path, 0)
    if (!tribeIds.has(t)) fail(path, 'a known tribe')
    return t
  }

  int(d.tick, 'tick', 0)
  const rng = arr(d.rng, 'rng')
  if (rng.length !== 4) fail('rng', '4 uint32 words')
  rng.forEach((w, i) => int(w, `rng[${i}]`, 0, 0xffff_ffff))
  const nextId = int(d.nextId, 'nextId', 1)
  const nextEventId = int(d.nextEventId, 'nextEventId', 1)

  // Demographic profile (v10) first: citizen ages are checked against it.
  const prof = obj(obj(d.population, 'population').profile, 'population.profile')
  str(prof.id, 'population.profile.id')
  const adultAge = int(prof.adultAge, 'population.profile.adultAge', 1, 200)
  const elderAge = int(prof.elderAge, 'population.profile.elderAge', adultAge + 1, 200)
  int(prof.maxAge, 'population.profile.maxAge', elderAge + 1, 200)
  for (const k of ['founderAge', 'fertileAge']) {
    const r = obj(prof[k], `population.profile.${k}`)
    const lo = int(r.min, `population.profile.${k}.min`, 0, 200)
    int(r.max, `population.profile.${k}.max`, lo, 200)
  }
  int(prof.birthChancePermille, 'population.profile.birthChancePermille', 0, 1000)
  int(prof.birthSpacingDays, 'population.profile.birthSpacingDays', 1, 10000)
  int(prof.birthBushesPerPersonPermille, 'population.profile.birthBushesPerPersonPermille', 0, 100000)

  // Map
  const map = obj(d.map, 'map')
  if (map.width !== width || map.height !== height) fail('map', 'dimensions matching config')
  const size = width * height
  const sized = (v: unknown, path: string) => {
    const a = arr(v, path)
    if (a.length !== size) fail(path, `array of length ${size}`)
    return a
  }
  sized(map.terrain, 'map.terrain').forEach((t, i) => oneOf(t, TERRAINS, `map.terrain[${i}]`))
  sized(map.resources, 'map.resources').forEach((r, i) =>
    nullable(r, `map.resources[${i}]`, (v, p) => {
      const node = obj(v, p)
      const kind = oneOf(node.kind, RESOURCE_KINDS, `${p}.kind`)
      const stage = oneOf(node.stage, PLANT_STAGES, `${p}.stage`)
      const max = int(node.max, `${p}.max`, 0)
      int(node.amount, `${p}.amount`, 0, max)
      int(node.bornTick, `${p}.bornTick`, -Infinity, d.tick as number)
      int(node.lifespanDays, `${p}.lifespanDays`, 1, 1000)
      if (stage === 'dead') {
        if (kind !== 'wood') fail(`${p}.stage`, "'dead' only for trees")
        int(node.diedTick, `${p}.diedTick`, 0, d.tick as number)
        if (max > PLANT_STAGE_MAX.wood.mature) fail(`${p}.max`, `at most ${PLANT_STAGE_MAX.wood.mature} for deadwood`)
      } else {
        if (node.diedTick !== null) fail(`${p}.diedTick`, 'null for a living plant')
        if (max !== PLANT_STAGE_MAX[kind][stage]) fail(`${p}.max`, `${PLANT_STAGE_MAX[kind][stage]} (the ${stage} cap)`)
      }
      return node
    }),
  )
  const discovered = sized(map.discovered, 'map.discovered')
  discovered.forEach((v, i) => int(v, `map.discovered[${i}]`, 0, 1))
  sized(map.lastSeen, 'map.lastSeen').forEach((v, i) => {
    const seen = int(v, `map.lastSeen[${i}]`, -1, d.tick as number)
    if ((discovered[i] === 1) !== (seen >= 0)) fail(`map.lastSeen[${i}]`, 'a tick for discovered tiles and −1 for undiscovered ones')
  })
  int(map.version, 'map.version', 0)

  const tile = (v: unknown, p: string) => int(v, p, 0, size - 1)
  const id = (v: unknown, p: string) => int(v, p, 1, nextId - 1)
  const seenIds = new Set<number>()
  const uniqueId = (v: unknown, p: string) => {
    const value = id(v, p)
    if (seenIds.has(value)) fail(p, 'unique id')
    seenIds.add(value)
    return value
  }

  // Citizens
  let lastCitizenId = 0
  const citizenIds = new Set(
    arr(d.citizens, 'citizens').map((c) => (isRecord(c) ? c.id : undefined)).filter((x): x is number => Number.isInteger(x)),
  )
  const citizenRef = (v: unknown, p: string) => {
    const value = id(v, p)
    if (!citizenIds.has(value)) fail(p, 'an existing citizen id')
    return value
  }
  arr(d.citizens, 'citizens').forEach((raw, i) => {
    const p = `citizens[${i}]`
    const c = obj(raw, p)
    const cid = uniqueId(c.id, `${p}.id`)
    if (cid <= lastCitizenId) fail(`${p}.id`, 'citizens sorted by ascending id')
    lastCitizenId = cid
    str(c.name, `${p}.name`)
    oneOf(c.role, ROLES, `${p}.role`)
    const pers = obj(c.personality, `${p}.personality`)
    for (const k of ['sociability', 'diligence', 'curiosity', 'resilience']) num(pers[k], `${p}.personality.${k}`, 0, 1)
    const needs = obj(c.needs, `${p}.needs`)
    for (const k of ['satiety', 'energy', 'social', 'health']) num(needs[k], `${p}.needs.${k}`, 0, 100)
    const pos = obj(c.pos, `${p}.pos`)
    int(pos.x, `${p}.pos.x`, 0, width - 1)
    int(pos.y, `${p}.pos.y`, 0, height - 1)
    const path = arr(c.path, `${p}.path`)
    path.forEach((t, j) => tile(t, `${p}.path[${j}]`))
    int(c.pathIndex, `${p}.pathIndex`, 0, path.length)
    int(c.moveTicksLeft, `${p}.moveTicksLeft`, 0)
    nullable(c.task, `${p}.task`, (v, tp) => {
      const t = obj(v, tp)
      oneOf(t.kind, ACTION_KINDS, `${tp}.kind`)
      str(t.phase, `${tp}.phase`)
      nullable(t.targetTile, `${tp}.targetTile`, tile)
      nullable(t.targetId, `${tp}.targetId`, id)
      int(t.ticksLeft, `${tp}.ticksLeft`, 0)
      int(t.startedTick, `${tp}.startedTick`, 0)
      return t
    })
    int(c.nextDecisionTick, `${p}.nextDecisionTick`, 0)
    nullable(c.carrying, `${p}.carrying`, (v, cp) => {
      const carry = obj(v, cp)
      oneOf(carry.kind, RESOURCE_KINDS, `${cp}.kind`)
      num(carry.amount, `${cp}.amount`, 0)
      return carry
    })
    nullable(c.homeId, `${p}.homeId`, id)
    for (const [key, rel] of Object.entries(obj(c.relationships, `${p}.relationships`))) {
      const rp = `${p}.relationships.${key}`
      if (String(citizenRef(Number(key), `${rp} (key)`)) !== key || Number(key) === cid) {
        fail(`${rp} (key)`, 'another citizen\'s id')
      }
      const r = obj(rel, rp)
      num(r.affinity, `${rp}.affinity`, -100, 100)
      num(r.familiarity, `${rp}.familiarity`, 0, 100)
      int(r.lastTick, `${rp}.lastTick`, 0)
    }
    const memories = arr(c.memories, `${p}.memories`)
    if (memories.length > MAX_MEMORIES) fail(`${p}.memories`, `at most ${MAX_MEMORIES} entries`)
    memories.forEach((m, j) => {
      const mp = `${p}.memories[${j}]`
      const mem = obj(m, mp)
      uniqueId(mem.id, `${mp}.id`)
      int(mem.tick, `${mp}.tick`, 0, d.tick as number)
      oneOf(mem.kind, MEMORY_KINDS, `${mp}.kind`)
      if (mem.subjectId !== undefined) id(mem.subjectId, `${mp}.subjectId`) // may be archived
      if (mem.tile !== undefined) tile(mem.tile, `${mp}.tile`)
      num(mem.valence, `${mp}.valence`, -1, 1)
    })
    arr(c.lastScores, `${p}.lastScores`).forEach((s, j) => {
      const score = obj(s, `${p}.lastScores[${j}]`)
      oneOf(score.kind, ACTION_KINDS, `${p}.lastScores[${j}].kind`)
      num(score.score, `${p}.lastScores[${j}].score`)
    })
    nullable(c.lastSocialTick, `${p}.lastSocialTick`, (v, lp) => int(v, lp, 0, d.tick as number))
    nullable(c.lastDecisionTick, `${p}.lastDecisionTick`, (v, lp) => int(v, lp, 0, d.tick as number))
    const alive = bool(c.alive, `${p}.alive`)
    const diedTick = nullable(c.diedTick, `${p}.diedTick`, (v, dp) => int(v, dp, 0))
    const cause = nullable(c.deathCause, `${p}.deathCause`, (v, cp) => oneOf(v, DEATH_CAUSES, cp))
    if (alive !== (diedTick === null) || alive !== (cause === null)) fail(`${p}`, 'alive, diedTick and deathCause to agree')
    // Population V1
    const born = int(c.bornTick, `${p}.bornTick`, -Infinity, d.tick as number)
    const maxAge = (d.population as { profile: { maxAge: number } }).profile.maxAge
    if (alive && Math.floor(((d.tick as number) - born) / TICKS_PER_YEAR) > maxAge) fail(`${p}.bornTick`, `a living age of at most ${maxAge}`)
    nullable(c.parentIds, `${p}.parentIds`, (v, pp) => {
      const ps = arr(v, pp)
      if (ps.length !== 2) fail(pp, 'two parent ids')
      ps.forEach((x, j) => id(x, `${pp}[${j}]`))
      return ps
    })
    arr(c.childIds, `${p}.childIds`).forEach((x, j) => id(x, `${p}.childIds[${j}]`))
    nullable(c.lastChildTick, `${p}.lastChildTick`, (v, lp) => int(v, lp, 0, d.tick as number))
    // Faith (v15), blessings (v17)
    int(c.belief, `${p}.belief`, 0, 100)
    if (typeof c.blessed !== 'boolean') fail(`${p}.blessed`, 'boolean')
    nullable(c.sickUntil, `${p}.sickUntil`, (v, q) => int(v, q, 0))
    if (c.alive === false && c.sickUntil !== null) fail(`${p}.sickUntil`, 'null for the dead')
    int(c.immuneUntil, `${p}.immuneUntil`, 0)
    int(c.turnedAwayUntil, `${p}.turnedAwayUntil`, 0)
    tribeOf(c.tribe, `${p}.tribe`)
    nullable(c.lastPrayerTick, `${p}.lastPrayerTick`, (v, lp) => int(v, lp, 0, d.tick as number))
    // Life log (v14)
    const life = arr(c.life, `${p}.life`)
    if (life.length > LIFE_LOG_MAX) fail(`${p}.life`, `at most ${LIFE_LOG_MAX} entries`)
    let lastLife = -Infinity
    life.forEach((raw, j) => {
      const lp = `${p}.life[${j}]`
      const e = obj(raw, lp)
      const t = int(e.tick, `${lp}.tick`, -Infinity, d.tick as number)
      if (t < lastLife) fail(`${lp}.tick`, 'non-decreasing ticks')
      lastLife = t
      oneOf(e.kind, LIFE_KINDS, `${lp}.kind`)
      if (e.otherIds !== undefined) arr(e.otherIds, `${lp}.otherIds`).forEach((x, k) => id(x, `${lp}.otherIds[${k}]`))
      if (e.data !== undefined) {
        for (const [k, v] of Object.entries(obj(e.data, `${lp}.data`))) {
          if (typeof v !== 'string' && typeof v !== 'number') fail(`${lp}.data.${k}`, 'string or number')
        }
      }
    })
    nullable(c.partnerId, `${p}.partnerId`, (v, pp) => {
      const pid = id(v, pp)
      if (pid === cid) fail(pp, 'someone else')
      if (alive) {
        const partner = (d.citizens as Record<string, unknown>[]).find((o) => isRecord(o) && o.id === pid)
        if (!partner || partner.alive !== true || partner.partnerId !== cid) fail(pp, 'a living partner who has this citizen as partner')
      }
      return pid
    })
    if (!alive && (c.task !== null || c.homeId !== null)) fail(`${p}`, 'dead citizens to have no task or home')
  })

  // Structures
  arr(d.structures, 'structures').forEach((raw, i) => {
    const p = `structures[${i}]`
    const s = obj(raw, p)
    uniqueId(s.id, `${p}.id`)
    oneOf(s.kind, STRUCTURE_KINDS, `${p}.kind`)
    tile(s.tile, `${p}.tile`)
    oneOf(s.stage, STRUCTURE_STAGES, `${p}.stage`)
    const cost = int(s.buildCost, `${p}.buildCost`, 0)
    int(s.buildProgress, `${p}.buildProgress`, 0, cost)
    const required = int(s.woodRequired, `${p}.woodRequired`, 0)
    int(s.woodDelivered, `${p}.woodDelivered`, 0, required)
    int(s.lastWorkTick, `${p}.lastWorkTick`, 0)
    const residents = arr(s.residentIds, `${p}.residentIds`)
    residents.forEach((r, j) => id(r, `${p}.residentIds[${j}]`))
    if (residents.length > SHELTER_CAPACITY + MAX_OVERCROWD) fail(`${p}.residentIds`, `at most ${SHELTER_CAPACITY + MAX_OVERCROWD} residents`)
    tribeOf(s.tribe, `${p}.tribe`)
  })

  const stock = obj(d.stockpile, 'stockpile')
  num(stock.food, 'stockpile.food', 0)
  num(stock.wood, 'stockpile.wood', 0)
  const ledger = obj(d.ledger, 'ledger')
  for (const k of ['foodGathered', 'woodGathered', 'foodRegrown', 'woodRegrown', 'foodEaten', 'foodLost', 'woodLost', 'foodDecayed', 'woodDecayed']) {
    int(ledger[k], `ledger.${k}`, 0)
  }

  // Ecology
  const ecology = obj(d.ecology, 'ecology')
  const ecoRng = arr(ecology.rng, 'ecology.rng')
  if (ecoRng.length !== 4) fail('ecology.rng', '4 uint32 words')
  ecoRng.forEach((w, i) => int(w, `ecology.rng[${i}]`, 0, 0xffff_ffff))
  const counters = obj(ecology.counters, 'ecology.counters')
  for (const k of ['births', 'deaths']) {
    const c = obj(counters[k], `ecology.counters.${k}`)
    for (const kind of RESOURCE_KINDS) int(c[kind], `ecology.counters.${k}.${kind}`, 0)
  }
  int(counters.seedsCast, 'ecology.counters.seedsCast', 0)
  int(counters.fallenFruitSprouts, 'ecology.counters.fallenFruitSprouts', 0)

  // Population V1: archive of the long dead, population stream and counters
  const archive = arr(d.archive, 'archive')
  if (archive.length > ARCHIVE_MAX) fail('archive', `at most ${ARCHIVE_MAX} people`)
  archive.forEach((raw, i) => {
    const p = `archive[${i}]`
    const r = obj(raw, p)
    uniqueId(r.id, `${p}.id`)
    str(r.name, `${p}.name`)
    oneOf(r.role, ROLES, `${p}.role`)
    const born = int(r.bornTick, `${p}.bornTick`, -Infinity, d.tick as number)
    int(r.diedTick, `${p}.diedTick`, Math.max(0, born), d.tick as number)
    oneOf(r.cause, DEATH_CAUSES, `${p}.cause`)
    nullable(r.parentIds, `${p}.parentIds`, (v, pp) => arr(v, pp).map((x, j) => id(x, `${pp}[${j}]`)))
    nullable(r.partnerId, `${p}.partnerId`, id)
    arr(r.childIds, `${p}.childIds`).forEach((x, j) => id(x, `${p}.childIds[${j}]`))
  })
  const population = obj(d.population, 'population')
  const popRng = arr(population.rng, 'population.rng')
  if (popRng.length !== 4) fail('population.rng', '4 uint32 words')
  popRng.forEach((w, i) => int(w, `population.rng[${i}]`, 0, 0xffff_ffff))
  const pc = obj(population.counters, 'population.counters')
  for (const k of ['births', 'deaths', 'oldAgeDeaths', 'partnerships', 'comingOfAge', 'archived']) int(pc[k], `population.counters.${k}`, 0)

  // History
  const history = arr(d.history, 'history')
  if (history.length > HISTORY_MAX) fail('history', `at most ${HISTORY_MAX} samples`)
  let lastSampleTick = -1
  history.forEach((raw, i) => {
    const p = `history[${i}]`
    const h = obj(raw, p)
    const t = int(h.tick, `${p}.tick`, 0, d.tick as number)
    if (t <= lastSampleTick) fail(`${p}.tick`, 'strictly increasing ticks')
    lastSampleTick = t
    for (const k of ['population', 'food', 'wood', 'housed', 'capacity', 'discovered']) int(h[k], `${p}.${k}`, 0)
    for (const k of ['satiety', 'energy', 'health', 'social']) int(h[k], `${p}.${k}`, 0, 100)
    for (const k of ['children', 'adults', 'elders', 'births', 'deaths']) if (h[k] !== undefined) int(h[k], `${p}.${k}`, 0)
  })

  // Generations (v11)
  const generations = arr(d.generations, 'generations')
  if (generations.length > GENERATIONS_MAX) fail('generations', `at most ${GENERATIONS_MAX} summaries`)
  let lastGen = -1
  generations.forEach((raw, i) => {
    const p = `generations[${i}]`
    const g = obj(raw, p)
    const t = int(g.tick, `${p}.tick`, 1, d.tick as number)
    if (t <= lastGen) fail(`${p}.tick`, 'strictly increasing ticks')
    lastGen = t
    for (const k of ['population', 'children', 'adults', 'elders', 'peak', 'low', 'housed', 'capacity', 'food', 'births', 'deaths']) int(g[k], `${p}.${k}`, 0)
    if ((g.low as number) > (g.peak as number)) fail(`${p}.low`, 'at most the peak')
    for (const k of ['bearing', 'nearBushes', 'held']) if (g[k] !== undefined) int(g[k], `${p}.${k}`, 0) // v13 fields
  })

  // Daily ecology record and activity tallies (v13)
  const eco = arr(d.ecoHistory, 'ecoHistory')
  if (eco.length > ECO_HISTORY_MAX) fail('ecoHistory', `at most ${ECO_HISTORY_MAX} samples`)
  let lastEco = -1
  eco.forEach((raw, i) => {
    const p = `ecoHistory[${i}]`
    const e = obj(raw, p)
    const t = int(e.tick, `${p}.tick`, 0, d.tick as number)
    if (t <= lastEco) fail(`${p}.tick`, 'strictly increasing ticks')
    lastEco = t
    for (const kind of ['bushes', 'trees']) {
      const sc = obj(e[kind], `${p}.${kind}`)
      for (const k of ['seedling', 'young', 'mature', 'old']) int(sc[k], `${p}.${kind}.${k}`, 0)
    }
    for (const kind of ['plantBirths', 'plantDeaths']) {
      const pk = obj(e[kind], `${p}.${kind}`)
      for (const k of ['berries', 'wood']) int(pk[k], `${p}.${kind}.${k}`, 0)
    }
    for (const k of ['deadwood', 'deadwoodWood', 'berries', 'bearing', 'nearBushes', 'nearBerries', 'nearCapacity', 'population', 'recent', 'fading', 'stale', 'gathered', 'regrown', 'decayed', 'forageTrips', 'forageSteps', 'resurveys', 'held'])
      int(e[k], `${p}.${k}`, 0)
    if ((e.nearBerries as number) > (e.nearCapacity as number)) fail(`${p}.nearBerries`, 'at most nearCapacity')
  })
  // The spirit (v15)
  const spirit = obj(d.spirit, 'spirit')
  for (const k of ['faith', 'faithEarned', 'nextPrayerId', 'rainUntil']) int(spirit[k], `spirit.${k}`, 0)
  int(spirit.lastPetitionTick, 'spirit.lastPetitionTick', -1, d.tick as number)
  if (spirit.lastPetitionClosed !== null) {
    const lc = obj(spirit.lastPetitionClosed, 'spirit.lastPetitionClosed')
    if (!(PRAYER_KINDS as readonly unknown[]).includes(lc.kind)) fail('spirit.lastPetitionClosed.kind', 'a prayer kind')
    int(lc.tick, 'spirit.lastPetitionClosed.tick', 0, d.tick as number)
  }
  int(spirit.lastRelayTick, 'spirit.lastRelayTick', -1, d.tick as number)
  int(spirit.faithCarry, 'spirit.faithCarry', 0, BELIEF_PER_FAITH - 1)
  if ((spirit.faith as number) > (spirit.faithEarned as number)) fail('spirit.faith', 'at most the faith ever earned')
  nullable(spirit.prophetId, 'spirit.prophetId', id)
  const spiritRng = arr(spirit.rng, 'spirit.rng')
  if (spiritRng.length !== 4) fail('spirit.rng', '4 uint32 words')
  spiritRng.forEach((w, i) => int(w, `spirit.rng[${i}]`, 0, 0xffff_ffff))
  const prayerList = arr(spirit.prayers, 'spirit.prayers')
  if (prayerList.length > MAX_OPEN_PRAYERS) fail('spirit.prayers', `at most ${MAX_OPEN_PRAYERS} open`)
  prayerList.forEach((raw, i) => {
    const p = `spirit.prayers[${i}]`
    const pr = obj(raw, p)
    int(pr.id, `${p}.id`, 1, (spirit.nextPrayerId as number) - 1)
    oneOf(pr.scope, ['tribe', 'person'] as const, `${p}.scope`)
    if (pr.count !== undefined) int(pr.count, `${p}.count`, 0) // 0: the winter-stores petition, before anyone is hungry
    id(pr.citizenId, `${p}.citizenId`)
    oneOf(pr.kind, PRAYER_KINDS, `${p}.kind`)
    const t = int(pr.tick, `${p}.tick`, 0, d.tick as number)
    int(pr.expiresTick, `${p}.expiresTick`, t)
    if (pr.otherId !== undefined) id(pr.otherId, `${p}.otherId`)
    if (pr.rivalId !== undefined) int(pr.rivalId, `${p}.rivalId`, 1)
  })
  const acts = arr(spirit.acts, 'spirit.acts')
  if (acts.length > SPIRIT_ACTS_MAX) fail('spirit.acts', `at most ${SPIRIT_ACTS_MAX}`)
  let lastAct = -1
  acts.forEach((raw, i) => {
    const p = `spirit.acts[${i}]`
    const a = obj(raw, p)
    const t = int(a.tick, `${p}.tick`, 0, d.tick as number)
    if (t < lastAct) fail(`${p}.tick`, 'non-decreasing ticks')
    lastAct = t
    oneOf(a.omen, OMEN_KINDS, `${p}.omen`)
    if (a.targetId !== undefined) id(a.targetId, `${p}.targetId`)
    if (a.tile !== undefined) int(a.tile, `${p}.tile`, 0, (d.map as { terrain: unknown[] }).terrain.length - 1)
    int(a.answered, `${p}.answered`, 0)
    if (typeof a.misread !== 'boolean') fail(`${p}.misread`, 'boolean')
    if (a.effect !== undefined) {
      for (const [k, v] of Object.entries(obj(a.effect, `${p}.effect`))) if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${p}.effect.${k}`, 'number')
    }
  })
  const sc = obj(spirit.counters, 'spirit.counters')
  for (const k of ['prayers', 'answered', 'faded', 'omens', 'misread', 'prophets', 'bornBlessed', 'healed']) int(sc[k], `spirit.counters.${k}`, 0)
  const unlocked = arr(spirit.unlocked, 'spirit.unlocked')
  unlocked.forEach((o, i) => oneOf(o, OMEN_KINDS, `spirit.unlocked[${i}]`))
  if (new Set(unlocked).size !== unlocked.length) fail('spirit.unlocked', 'no duplicates')
  if (!unlocked.includes('dream') || !unlocked.includes('calm')) fail('spirit.unlocked', 'dream and calm are always unlocked')
  const goalIds = new Set(GOALS.map((g) => g.id as string))
  const seenGoals = new Set<string>()
  arr(spirit.goals, 'spirit.goals').forEach((raw, i) => {
    const g = obj(raw, `spirit.goals[${i}]`)
    if (typeof g.id !== 'string' || !goalIds.has(g.id) || seenGoals.has(g.id)) fail(`spirit.goals[${i}].id`, 'a known goal, once')
    seenGoals.add(g.id as string)
    int(g.tick, `spirit.goals[${i}].tick`, 0, d.tick as number)
  })
  nullable(spirit.domain, 'spirit.domain', (v, p) => oneOf(v, DOMAINS, p))
  nullable(spirit.domainTick, 'spirit.domainTick', (v, p) => int(v, p, 0, d.tick as number))
  if ((spirit.domain === null) !== (spirit.domainTick === null)) fail('spirit.domainTick', 'set exactly when a nature is chosen')
  const hardship = obj(d.hardship, 'hardship')
  const hardshipRng = arr(hardship.rng, 'hardship.rng')
  if (hardshipRng.length !== 4) fail('hardship.rng', '4 uint32 words')
  hardshipRng.forEach((w, i) => int(w, `hardship.rng[${i}]`, 0, 0xffff_ffff))
  int(hardship.winterLosses, 'hardship.winterLosses', 0)
  int(hardship.mildWinters, 'hardship.mildWinters', 0)

  const activity = obj(d.activity, 'activity')
  for (const k of ['forageTrips', 'forageSteps', 'resurveys', 'birthsHeldByLand']) int(activity[k], `activity.${k}`, 0)

  // Events
  const events = arr(d.events, 'events')
  const eventIds = new Set<number>() // events have their own id space (v6)
  if (events.length > MAX_EVENTS) fail('events', `at most ${MAX_EVENTS} entries`)
  events.forEach((raw, i) => {
    const p = `events[${i}]`
    const e = obj(raw, p)
    const eid = int(e.id, `${p}.id`, 1, nextEventId - 1)
    if (eventIds.has(eid)) fail(`${p}.id`, 'unique event id')
    eventIds.add(eid)
    int(e.tick, `${p}.tick`, 0, d.tick as number)
    oneOf(e.kind, EVENT_KINDS, `${p}.kind`)
    arr(e.citizenIds, `${p}.citizenIds`).forEach((c, j) => id(c, `${p}.citizenIds[${j}]`))
    if (e.data !== undefined) {
      for (const [k, v] of Object.entries(obj(e.data, `${p}.data`))) {
        if (typeof v !== 'string' && typeof v !== 'number') fail(`${p}.data.${k}`, 'string or number')
      }
    }
  })
}
