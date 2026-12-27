// Read-only helpers for the UI and renderer. Never mutate state here.
import { FRIENDSHIP_AFFINITY, MAX_EVENTS, RIVALRY_AFFINITY, SHELTER_CAPACITY, TICKS_PER_DAY, TICKS_PER_SEASON, type DayPhase } from './constants.ts'
import { ecoCensus } from './ecology/census.ts'
import { stepCost, toPoint } from './grid.ts'
import { ageYears, lifeStage, type LifeStage } from './citizens/life.ts'
import { FRESHNESS_STALE, freshnessOf } from './map/visibility.ts'
import { revealGain } from './ai/actions/explore.ts'
import { dayNumberAt, dayPhaseAt, minuteOfDayAt, tickOfDayAt } from './systems/time.ts'
import { territory } from './territory.ts'
import type {
  ActionKind,
  ActionScore,
  Citizen,
  EcoSample,
  GenerationSample,
  HistorySample,
  Memory,
  Needs,
  Point,
  SimEvent,
  SimEventKind,
  Structure,
  WorldState,
} from './types.ts'

export interface ClockTime {
  hour: number
  minute: number
}

export function getDayNumber(state: WorldState): number {
  return dayNumberAt(state.tick)
}

export function getTickOfDay(state: WorldState): number {
  return tickOfDayAt(state.tick)
}

export function getClockTime(state: WorldState): ClockTime {
  const m = minuteOfDayAt(state.tick)
  return { hour: Math.floor(m / 60), minute: m % 60 }
}

export function getDayPhase(state: WorldState): DayPhase {
  return dayPhaseAt(state.tick)
}

export function isNight(state: WorldState): boolean {
  return getDayPhase(state) === 'night'
}

export function getCitizen(state: WorldState, id: number): Citizen | undefined {
  return state.citizens.find((c) => c.id === id)
}

/** The player's living people (rival tribes are listed by `getRivalTribes`). */
export function getLivingCitizens(state: WorldState): Citizen[] {
  return state.citizens.filter((c) => c.alive && c.tribe === 0)
}

export interface RivalTribeSummary {
  id: number
  name: string
  living: number
  /** Tick the player's people first saw them, or null (unknown: the UI shows nothing about them). */
  metTick: number | null
  campTile: number | null
  /** Tiles of their land (V2 stage 2), and whether it meets the player's (side by side, or across a border line). */
  land: number
  meetsYours: boolean
  /** Friendships between your people and theirs (either way, counted once per pair), and the last visit either way. */
  friends: number
  lastVisitTick: number | null
  /** Their average belief in your spirit (V2 stage 3), and when they turned to you (or null). */
  belief: number
  turnedTick: number | null
  /** Their sick or weak people, worst first: a miracle for one of them is how belief spreads. */
  ailing: { id: number; name: string; health: number }[]
}

/** Rival tribes (schema v27), ascending id. */
function faithOf(state: WorldState, tribe: number): { belief: number; ailing: RivalTribeSummary['ailing'] } {
  const people = state.citizens.filter((c) => c.alive && c.tribe === tribe)
  const belief = people.length === 0 ? 0 : Math.round(people.reduce((n, c) => n + c.belief, 0) / people.length)
  const ailing = people
    .filter((c) => c.sickUntil !== null || c.needs.health < 50)
    .sort((a, b) => a.needs.health - b.needs.health || a.id - b.id)
    .map((c) => ({ id: c.id, name: c.name, health: Math.round(c.needs.health) }))
  return { belief, ailing }
}

function relations(state: WorldState, tribe: number): { friends: number; lastVisitTick: number | null } {
  const tribeOf = new Map(state.citizens.map((c) => [c.id, c.tribe]))
  const fire = state.structures.find((s) => s.kind === 'campfire' && s.tribe === tribe)?.tile
  const home = state.structures.find((s) => s.kind === 'campfire' && s.tribe === 0)?.tile
  const pairs = new Set<string>()
  let lastVisitTick: number | null = null
  for (const c of state.citizens) {
    if (!c.alive || (c.tribe !== 0 && c.tribe !== tribe)) continue
    for (const [id, r] of Object.entries(c.relationships)) {
      const o = tribeOf.get(Number(id))
      if (o === undefined || o === c.tribe || (o !== 0 && o !== tribe) || r.affinity < FRIENDSHIP_AFFINITY) continue
      pairs.add(c.id < Number(id) ? `${c.id}:${id}` : `${id}:${c.id}`)
    }
    for (const m of c.memories) {
      if (m.kind !== 'visited' || (m.tile !== (c.tribe === 0 ? fire : home))) continue
      if (lastVisitTick === null || m.tick > lastVisitTick) lastVisitTick = m.tick
    }
  }
  return { friends: pairs.size, lastVisitTick }
}

export function getRivalTribes(state: WorldState): RivalTribeSummary[] {
  const land = territory(state)
  const w = state.map.width
  const near = (i: number, owner: number) =>
    (i >= w && land[i - w] === owner) || (i + w < land.length && land[i + w] === owner) || (i % w !== 0 && land[i - 1] === owner) || ((i + 1) % w !== 0 && land[i + 1] === owner)
  const meets = (tribe: number) => {
    for (let i = 0; i < land.length; i++) {
      if (land[i] === tribe && near(i, 0)) return true
      if (land[i] === -1 && near(i, tribe) && near(i, 0)) return true
    }
    return false
  }
  return state.tribes.map((t) => ({
    id: t.id,
    name: t.name,
    living: state.citizens.reduce((n, c) => n + (c.alive && c.tribe === t.id ? 1 : 0), 0),
    metTick: t.metTick,
    campTile: state.structures.find((s) => s.kind === 'campfire' && s.tribe === t.id)?.tile ?? null,
    land: land.reduce((n, o) => n + (o === t.id ? 1 : 0), 0),
    meetsYours: meets(t.id),
    ...relations(state, t.id),
    ...faithOf(state, t.id),
    turnedTick: t.turnedTick ?? null,
  }))
}

export function getStructure(state: WorldState, id: number): Structure | undefined {
  return state.structures.find((s) => s.id === id)
}

/** Most recent events first. */
export function getRecentEvents(state: WorldState, limit = 50): SimEvent[] {
  return state.events.slice(-limit).reverse()
}

export interface CivStats {
  day: number
  /** Living citizens. */
  population: number
  dead: number
  food: number
  wood: number
  shelters: { complete: number; underConstruction: number; planned: number }
  /** Slots in completed shelters, and living citizens assigned to them. */
  housing: { capacity: number; occupied: number; homeless: number }
  discoveredTiles: number
  totalTiles: number
  /** Discovered share of the map, 0..100 (one decimal). */
  exploredPercent: number
  /** Share of discovered land seen within FOG_CLEAR_DAYS (0..100, whole), and stale (fog returned). */
  freshPercent: number
  stalePercent: number
  /** Mean needs of the living (0 when nobody is alive). */
  avgNeeds: Needs
  /** Unordered pairs of living citizens where BOTH affinities ≥ FRIENDSHIP_AFFINITY. */
  friendships: number
  /** Unordered pairs of living citizens where EITHER affinity ≤ RIVALRY_AFFINITY. */
  rivalries: number
  /** Population V1: living citizens by life stage, couples, and cumulative births and deaths. */
  people: { children: number; adults: number; elders: number; couples: number; births: number; deaths: number; oldAgeDeaths: number; adultAge: number; elderAge: number }
  /** M10c: plants on the whole island (the land changes under the fog too). */
  plants: { bushes: number; trees: number; seedlings: number; deadwood: number; births: number; deaths: number }
}

/** Derived civilization snapshot (not stored in state). */
export function getCivStats(state: WorldState): CivStats {
  const living = getLivingCitizens(state)
  const n = living.length
  const avg = (key: keyof Needs) => (n === 0 ? 0 : living.reduce((sum, c) => sum + c.needs[key], 0) / n)
  const shelters = state.structures.filter((s) => s.kind === 'shelter' && s.tribe === 0)
  const complete = shelters.filter((s) => s.stage === 'complete')
  const occupied = living.filter((c) => c.homeId !== null).length
  const discoveredTiles = state.map.discovered.reduce<number>((sum, d) => sum + d, 0)
  const totalTiles = state.map.discovered.length

  let friendships = 0
  let rivalries = 0
  for (let i = 0; i < living.length; i++) {
    for (let j = i + 1; j < living.length; j++) {
      const a = living[i]!
      const b = living[j]!
      const ab = a.relationships[b.id]?.affinity
      const ba = b.relationships[a.id]?.affinity
      if (ab === undefined && ba === undefined) continue
      if ((ab ?? 0) >= FRIENDSHIP_AFFINITY && (ba ?? 0) >= FRIENDSHIP_AFFINITY) friendships++
      if ((ab ?? 0) <= RIVALRY_AFFINITY || (ba ?? 0) <= RIVALRY_AFFINITY) rivalries++
    }
  }

  return {
    day: getDayNumber(state),
    population: n,
    dead: state.population.counters.deaths, // all deaths, including the archived
    food: state.stockpile.food,
    wood: state.stockpile.wood,
    shelters: {
      complete: complete.length,
      underConstruction: shelters.filter((s) => s.stage === 'underConstruction').length,
      planned: shelters.filter((s) => s.stage === 'planned').length,
    },
    housing: { capacity: complete.length * SHELTER_CAPACITY, occupied, homeless: n - occupied },
    discoveredTiles,
    totalTiles,
    exploredPercent: totalTiles === 0 ? 0 : Math.round((discoveredTiles / totalTiles) * 1000) / 10,
    ...freshness(state, discoveredTiles),
    avgNeeds: { satiety: avg('satiety'), energy: avg('energy'), social: avg('social'), health: avg('health') },
    friendships,
    rivalries,
    people: {
      ...countStages(state, living),
      couples: living.filter((c) => c.partnerId !== null && c.partnerId > c.id).length,
      births: state.population.counters.births,
      deaths: state.population.counters.deaths,
      oldAgeDeaths: state.population.counters.oldAgeDeaths,
      adultAge: state.population.profile.adultAge,
      elderAge: state.population.profile.elderAge,
    },
    plants: plantCensus(state),
  }
}

function freshness(state: WorldState, discovered: number): { freshPercent: number; stalePercent: number } {
  if (discovered === 0) return { freshPercent: 0, stalePercent: 0 }
  let fresh = 0
  let stale = 0
  const { map, tick } = state
  for (let i = 0; i < map.discovered.length; i++) {
    const f = freshnessOf(map.discovered[i]!, map.lastSeen[i]!, tick)
    if (f <= 1) fresh++
    else if (f === FRESHNESS_STALE) stale++
  }
  return { freshPercent: Math.round((fresh / discovered) * 100), stalePercent: Math.round((stale / discovered) * 100) }
}

/** Plants by kind and stage, plus cumulative plant births and deaths (M10c). */
export function plantCensus(state: WorldState): CivStats['plants'] {
  const out = { bushes: 0, trees: 0, seedlings: 0, deadwood: 0, births: 0, deaths: 0 }
  for (const r of state.map.resources) {
    if (!r) continue
    if (r.stage === 'seedling') out.seedlings++
    if (r.stage === 'dead') out.deadwood++
    else if (r.kind === 'berries') out.bushes++
    else out.trees++
  }
  const c = state.ecology.counters
  out.births = c.births.berries + c.births.wood
  out.deaths = c.deaths.berries + c.deaths.wood
  return out
}

/** Living citizens by life stage. */
export function countStages(state: Pick<WorldState, 'tick' | 'population'>, living: readonly Citizen[]): { children: number; adults: number; elders: number } {
  const out = { children: 0, adults: 0, elders: 0 }
  for (const c of living) {
    const stage = lifeStage(state, c)
    if (stage === 'child') out.children++
    else if (stage === 'adult') out.adults++
    else out.elders++
  }
  return out
}

/** A person's name — living, dead or archived — or "#id" if long forgotten. */
export function getPersonName(state: WorldState, id: number): string {
  return getCitizen(state, id)?.name ?? state.archive.find((p) => p.id === id)?.name ?? `#${id}`
}

/** True if the person (living or dead) is still in `citizens`; archived people are not linkable. */
export function isListedCitizen(state: WorldState, id: number): boolean {
  return getCitizen(state, id) !== undefined
}

// ── Citizen inspector ───────────────────────────────────────────────────────

export interface CitizenTaskView {
  kind: ActionKind
  phase: string
  /** Destination tile as a point, if the task has one. */
  destination: Point | null
  /** The other citizen or structure the task is about. */
  targetCitizen: { id: number; name: string } | null
  targetStructure: { id: number; kind: string; stage: string } | null
  startedTick: number
  /** An explore task aimed at known, faded land (schema v9). */
  resurvey: boolean
}

export interface CitizenDetail {
  id: number
  name: string
  /** A rival tribe's name (schema v27), or null for the player's people. */
  tribeName: string | null
  role: Citizen['role']
  personality: Citizen['personality']
  needs: Needs
  alive: boolean
  diedTick: number | null
  deathCause: Citizen['deathCause']
  pos: Point
  carrying: Citizen['carrying']
  home: { id: number; tile: Point; residents: { id: number; name: string }[] } | null
  task: CitizenTaskView | null
  scores: ActionScore[]
  lastDecisionTick: number | null
  /** Population V1 */
  age: number
  stage: LifeStage
  /** This world's age of adulthood (its demographic profile). */
  adultAge: number
  bornTick: number
  founder: boolean
  parents: { id: number; name: string; listed: boolean }[]
  partner: { id: number; name: string; listed: boolean } | null
  children: { id: number; name: string; listed: boolean; alive: boolean }[]
}

export function getCitizenDetail(state: WorldState, id: number): CitizenDetail | null {
  const c = getCitizen(state, id)
  if (!c) return null
  const name = (cid: number) => getPersonName(state, cid)
  const person = (pid: number) => ({ id: pid, name: getPersonName(state, pid), listed: isListedCitizen(state, pid) })
  const homeStructure = c.homeId === null ? undefined : getStructure(state, c.homeId)
  const t = c.task
  let task: CitizenTaskView | null = null
  if (t) {
    const targetCitizen = t.kind === 'socialize' || t.kind === 'share'
    const structure = t.kind === 'build' && t.targetId !== null ? getStructure(state, t.targetId) : undefined
    task = {
      kind: t.kind,
      phase: t.phase,
      destination: t.targetTile === null ? null : toPoint(t.targetTile, state.map.width),
      targetCitizen: targetCitizen && t.targetId !== null ? { id: t.targetId, name: name(t.targetId) } : null,
      targetStructure: structure ? { id: structure.id, kind: structure.kind, stage: structure.stage } : null,
      startedTick: t.startedTick,
      // An explorer heading for known land (nothing left to discover there) is resurveying it.
      resurvey: t.kind === 'explore' && t.targetTile !== null && revealGain(state.map, t.targetTile) === 0,
    }
  }
  return {
    id: c.id,
    name: c.name,
    role: c.role,
    personality: { ...c.personality },
    needs: { ...c.needs },
    alive: c.alive,
    tribeName: c.tribe === 0 ? null : (state.tribes.find((t) => t.id === c.tribe)?.name ?? null),
    diedTick: c.diedTick,
    deathCause: c.deathCause,
    pos: { ...c.pos },
    carrying: c.carrying ? { ...c.carrying } : null,
    home: homeStructure
      ? {
          id: homeStructure.id,
          tile: toPoint(homeStructure.tile, state.map.width),
          residents: homeStructure.residentIds.map((rid) => ({ id: rid, name: name(rid) })),
        }
      : null,
    task,
    scores: c.lastScores.map((s) => ({ ...s })),
    lastDecisionTick: c.lastDecisionTick,
    age: ageYears(c, state.tick),
    stage: lifeStage(state, c),
    adultAge: state.population.profile.adultAge,
    bornTick: c.bornTick,
    founder: c.parentIds === null,
    parents: (c.parentIds ?? []).map(person),
    partner: c.partnerId === null ? null : person(c.partnerId),
    children: c.childIds.map((cid) => ({ ...person(cid), alive: getCitizen(state, cid)?.alive ?? false })),
  }
}

/**
 * Facts about the latest recorded decision, derived only from stored data
 * (lastScores, lastDecisionTick, task). The UI turns this into a sentence.
 *   chosen      the top-scoring action at that decision
 *   runnerUp    the second-best action with a non-zero score, if any
 *   current     what the citizen is doing now
 *   persisted   the current task started BEFORE that decision and is not
 *               the top action: intention persistence (SWITCH_MARGIN) kept
 *               it because the best alternative did not beat it by the margin
 *   fellBack    the current task started AT that decision but is not the
 *               top action: the top action could not be started (e.g. its
 *               target became unreachable), so the next one was taken
 *   recruited   the citizen is listening in a conversation someone else
 *               started (not their own decision)
 *   impossible  actions that scored 0 (not possible or not wanted then)
 */
export interface DecisionExplanation {
  decidedTick: number | null
  chosen: ActionScore | null
  runnerUp: ActionScore | null
  current: ActionKind | null
  currentScore: number | null
  persisted: boolean
  fellBack: boolean
  recruited: boolean
  /** Who started the conversation, when recruited. */
  recruitedBy: { id: number; name: string } | null
  impossible: ActionKind[]
}

export function explainDecision(state: WorldState, id: number): DecisionExplanation | null {
  const c = getCitizen(state, id)
  if (!c) return null
  const scores = c.lastScores
  const chosen = scores[0] && scores[0].score > 0 ? scores[0] : null
  const runnerUp = scores.slice(1).find((s) => s.score > 0) ?? null
  const current = c.task?.kind ?? null
  const currentScore = current === null ? null : (scores.find((s) => s.kind === current)?.score ?? null)
  const t = c.task
  const recruited = t?.phase === 'listen'
  const differs = chosen !== null && t !== null && !recruited && t.kind !== chosen.kind && c.lastDecisionTick !== null
  const speaker = recruited && t!.targetId !== null ? getCitizen(state, t!.targetId) : undefined
  return {
    decidedTick: c.lastDecisionTick,
    chosen,
    runnerUp,
    current,
    currentScore,
    persisted: differs && t!.startedTick < c.lastDecisionTick!,
    fellBack: differs && t!.startedTick >= c.lastDecisionTick!,
    recruited,
    recruitedBy: speaker ? { id: speaker.id, name: speaker.name } : null,
    impossible: scores.filter((s) => s.score <= 0).map((s) => s.kind),
  }
}

export interface RelationshipView {
  otherId: number
  name: string
  alive: boolean
  /** How the inspected citizen feels about them (their own record). */
  affinity: number
  /** How they feel about the inspected citizen (their record), if any. */
  theirAffinity: number | null
  familiarity: number
  lastTick: number
  /** Family, if they are (shown as a word in the inspector). */
  kin: 'partner' | 'parent' | 'child' | 'sibling' | null
}

/** The citizen's relationships, sorted (desc) by affinity or familiarity, ties by id. */
/** How two people are family, if they are: partner, parent, child or sibling. */
export function kinOf(c: Citizen, other: Citizen): 'partner' | 'parent' | 'child' | 'sibling' | null {
  if (c.partnerId === other.id) return 'partner'
  if (c.parentIds?.includes(other.id)) return 'parent'
  if (other.parentIds?.includes(c.id)) return 'child'
  if (c.parentIds && other.parentIds && c.parentIds.some((p) => other.parentIds!.includes(p))) return 'sibling'
  return null
}

export function getRelationships(state: WorldState, id: number, sortBy: 'affinity' | 'familiarity' = 'affinity'): RelationshipView[] {
  const c = getCitizen(state, id)
  if (!c) return []
  const views: RelationshipView[] = []
  for (const [key, rel] of Object.entries(c.relationships)) {
    const other = getCitizen(state, Number(key))
    if (!other) continue
    views.push({
      otherId: other.id,
      name: other.name,
      alive: other.alive,
      affinity: rel.affinity,
      theirAffinity: other.relationships[c.id]?.affinity ?? null,
      familiarity: rel.familiarity,
      lastTick: rel.lastTick,
      kin: kinOf(c, other),
    })
  }
  // Family belongs here even before they have spent time together (playtest 10: a father's newborn daughter was
  // missing from his bonds).
  for (const other of state.citizens) {
    if (other.id === c.id || c.relationships[other.id] !== undefined) continue
    const kin = kinOf(c, other)
    if (kin === null) continue
    views.push({ otherId: other.id, name: other.name, alive: other.alive, affinity: 0, theirAffinity: other.relationships[c.id]?.affinity ?? null, familiarity: 0, lastTick: -1, kin })
  }
  return views.sort((a, b) => (a.kin === 'partner' ? -1 : 0) - (b.kin === 'partner' ? -1 : 0) || b[sortBy] - a[sortBy] || a.otherId - b.otherId)
}

export interface MemoryView extends Memory {
  subjectName: string | null
  place: Point | null
}

/** Memories newest first (tick desc, then id desc). */
export function getMemories(state: WorldState, id: number): MemoryView[] {
  const c = getCitizen(state, id)
  if (!c) return []
  return [...c.memories]
    .sort((a, b) => b.tick - a.tick || b.id - a.id)
    .map((m) => ({
      ...m,
      subjectName: m.subjectId === undefined ? null : getPersonName(state, m.subjectId),
      place: m.tile === undefined ? null : toPoint(m.tile, state.map.width),
    }))
}

// ── Events ──────────────────────────────────────────────────────────────────

export type EventCategory = 'social' | 'family' | 'construction' | 'exploration' | 'survival' | 'time' | 'faith'

export const EVENT_CATEGORIES: Readonly<Record<SimEventKind, EventCategory>> = {
  worldCreated: 'time',
  tribeMet: 'exploration',
  joinedTribe: 'family',
  visited: 'social',
  tribeTurned: 'faith',
  tribeDwindling: 'family',
  tribeLost: 'family',
  legacy: 'faith',
  prayerComforted: 'faith',
  tribeLapsed: 'faith',
  dayStarted: 'time',
  shelterStarted: 'construction',
  shelterCompleted: 'construction',
  shelterAbandoned: 'construction',
  movedIn: 'construction',
  chat: 'social',
  argument: 'social',
  sharedFood: 'social',
  friendship: 'social',
  rivalry: 'social',
  discovered: 'exploration',
  starving: 'survival',
  died: 'survival',
  born: 'family',
  cameOfAge: 'family',
  partnered: 'family',
  roleChanged: 'family',
  prayed: 'faith',
  prayerAnswered: 'faith',
  prayerFaded: 'faith',
  omen: 'faith',
  prophetChosen: 'faith',
  goalReached: 'faith',
  goalMissed: 'faith',
  ageReached: 'faith',
  domainChosen: 'faith',
  fellIll: 'survival',
  recovered: 'survival',
  passedOver: 'faith',
  winterForecast: 'survival',
}

/**
 * Stored events, newest first, optionally filtered by category. These are
 * exactly the world's ring buffer (the last MAX_EVENTS), not a full archive.
 */
export function getEvents(state: WorldState, categories?: readonly EventCategory[], limit = MAX_EVENTS): SimEvent[] {
  const wanted = categories && categories.length > 0 ? new Set(categories) : null
  const out: SimEvent[] = []
  for (let i = state.events.length - 1; i >= 0 && out.length < limit; i--) {
    const e = state.events[i]!
    if (!wanted || wanted.has(EVENT_CATEGORIES[e.kind])) out.push(e)
  }
  return out
}

export interface GenerationRow extends GenerationSample {
  /** Births and deaths during this season, and the net change; null where the previous summary is missing (gaps, never guesses). */
  seasonBirths: number | null
  seasonDeaths: number | null
  net: number | null
  /** Couple-days held back by the land during this season (v13); null where either summary predates the tally. */
  seasonHeld: number | null
}

/**
 * Long-term history rows (schema v11), oldest first. Per-season births and
 * deaths are differences of the stored cumulative counts; the first season of
 * a world counts from zero only if the world itself started there.
 */
export function getGenerations(state: WorldState): GenerationRow[] {
  return state.generations.map((g, i) => {
    const prev = i > 0 ? state.generations[i - 1]! : g.tick === TICKS_PER_SEASON ? { births: 0, deaths: 0 } : null
    const seasonBirths = prev ? g.births - prev.births : null
    const seasonDeaths = prev ? g.deaths - prev.deaths : null
    const prevHeld = i > 0 ? state.generations[i - 1]!.held : g.tick === TICKS_PER_SEASON ? 0 : undefined
    const seasonHeld = g.held !== undefined && prevHeld !== undefined ? g.held - prevHeld : null
    return { ...g, seasonBirths, seasonDeaths, net: prev ? seasonBirths! - seasonDeaths! : null, seasonHeld }
  })
}

/** One day of the ecology record (schema v13): the dawn census plus what happened since the previous dawn. */
export interface EcoDay extends EcoSample {
  /** Per-day figures since the previous dawn's census; null when that census is missing (the first day kept, or a gap). */
  bushBirths: number | null
  bushDeaths: number | null
  treeBirths: number | null
  treeDeaths: number | null
  /** Berries picked by foragers, regrown on bushes, and lost when bushes died. */
  picked: number | null
  regrownToday: number | null
  lost: number | null
  trips: number | null
  /** Average walking steps to the bush per forage trip (one decimal); null with no trips. */
  tripSteps: number | null
  resurveysToday: number | null
  heldToday: number | null
}

/** The daily ecology record with per-day differences, oldest first. Never interpolates. */
export function getEcoDays(state: WorldState): EcoDay[] {
  return state.ecoHistory.map((e, i) => {
    const p = i > 0 ? state.ecoHistory[i - 1]! : null
    const ok = p !== null && e.tick - p.tick === TICKS_PER_DAY
    const d = (now: number, before: number | undefined) => (ok ? now - before! : null)
    const trips = d(e.forageTrips, p?.forageTrips)
    const steps = d(e.forageSteps, p?.forageSteps)
    return {
      ...e,
      bushBirths: d(e.plantBirths.berries, p?.plantBirths.berries),
      bushDeaths: d(e.plantDeaths.berries, p?.plantDeaths.berries),
      treeBirths: d(e.plantBirths.wood, p?.plantBirths.wood),
      treeDeaths: d(e.plantDeaths.wood, p?.plantDeaths.wood),
      picked: d(e.gathered, p?.gathered),
      regrownToday: d(e.regrown, p?.regrown),
      lost: d(e.decayed, p?.decayed),
      trips,
      tripSteps: trips !== null && trips > 0 ? Math.round((steps! * 10) / trips) / 10 : null,
      resurveysToday: d(e.resurveys, p?.resurveys),
      heldToday: d(e.held, p?.held),
    }
  })
}

/** The ecology census right now (the same figures the dawn record stores). */
export function getEcologyNow(state: WorldState): EcoSample {
  return ecoCensus(state)
}

export function getHistory(state: WorldState): readonly HistorySample[] {
  return state.history
}

/**
 * Fractional tile position for smooth rendering. `alpha` in [0, 1) is how far
 * real time has progressed towards the next tick. While walking, the citizen
 * is drawn between `pos` and the next path tile by elapsed step progress.
 */
export function getVisualPosition(state: WorldState, c: Citizen, alpha = 0): Point {
  if (c.pathIndex >= c.path.length) return { x: c.pos.x, y: c.pos.y }
  const nextTile = c.path[c.pathIndex]!
  const cost = stepCost(state.map, nextTile)
  if (cost === null || cost <= 0) return { x: c.pos.x, y: c.pos.y }
  const t = Math.min(1, Math.max(0, (cost - c.moveTicksLeft + alpha) / cost))
  const next = toPoint(nextTile, state.map.width)
  return { x: c.pos.x + (next.x - c.pos.x) * t, y: c.pos.y + (next.y - c.pos.y) * t }
}
