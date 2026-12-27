// Serializable simulation data model. Everything reachable from WorldState
// must be plain JSON: no classes, Map/Set, functions or cycles. Entities refer
// to each other by numeric id.

/** Flat tile index: y * width + x. */
export type TileIndex = number

export interface Point {
  x: number
  y: number
}

export type Terrain = 'water' | 'sand' | 'grass' | 'forest' | 'rock'
export type ResourceKind = 'berries' | 'wood'
export type Role = 'forager' | 'builder' | 'explorer'

/** sfc32 generator state: four uint32 words. */
export type RngState = [number, number, number, number]

/**
 * Plant life stages (M10b, systems/ecology.ts). 'dead' is harvestable
 * deadwood and exists only for trees.
 */
export type PlantStage = 'seedling' | 'young' | 'mature' | 'old' | 'dead'

/** A plant on a tile: a berry bush or a (pioneer) tree. Identified by its tile index, never by an id. */
export interface ResourceNode {
  kind: ResourceKind
  /** Whole units on the plant, 0..max. */
  amount: number
  /** Cap for the current stage (stored so AI and renderer need not know the calendar). For deadwood: its wood at death. */
  max: number
  stage: PlantStage
  /** Tick the plant germinated; negative for plants older than the world. Age in days = floor((tick − bornTick) / 240). */
  bornTick: number
  /** Whole days. */
  lifespanDays: number
  /** Tick the tree died (stage 'dead'); null while alive. */
  diedTick: number | null
}

export interface TileMap {
  width: number
  height: number
  /** Length width * height, indexed by TileIndex. */
  terrain: Terrain[]
  resources: (ResourceNode | null)[]
  /** Permanent discovery (terrain and connectivity are never forgotten): 1 = discovered. */
  discovered: (0 | 1)[]
  /** Tick each tile was last observed (schema v9), or −1 if never. Freshness fades; discovery does not. */
  lastSeen: number[]
  /** Incremented on any map change so renderers can re-bake cached layers. */
  version: number
}

/** Personality traits, each in [0, 1]. */
export interface Personality {
  sociability: number
  diligence: number
  curiosity: number
  resilience: number
}

/** Needs, each in [0, 100] where 100 = fully satisfied. The UI shows satiety inverted as "Hunger". */
export interface Needs {
  satiety: number
  energy: number
  social: number
  health: number
}

export type ActionKind =
  | 'eat'
  | 'forage'
  | 'chop'
  | 'deliver'
  | 'share'
  | 'build'
  | 'rest'
  | 'socialize'
  | 'explore'
  | 'wander'
  | 'visit' // V2: to another tribe's camp (only in worlds with rivals)
  | 'idle'

export interface Task {
  kind: ActionKind
  /** Action-specific phase name, e.g. 'moveTo', 'gather', 'deposit'. */
  phase: string
  targetTile: TileIndex | null
  /** Citizen or structure id. */
  targetId: number | null
  ticksLeft: number
  startedTick: number
}

/**
 * How one citizen sees another (directional: A's record of B lives on A).
 * Familiarity is always changed equally on both sides, so it stays symmetric;
 * affinity can differ (a giver and a receiver feel differently).
 * No record = strangers (familiarity 0, affinity 0).
 */
export interface Relationship {
  /** -100..100 */
  affinity: number
  /** 0..100 */
  familiarity: number
  /** Tick of the last completed interaction (pair cooldown). */
  lastTick: number
}

export type MemoryKind =
  | 'visited' // another tribe's camp (V2)
  | 'foundResource'
  | 'resourceDepleted'
  | 'chat'
  | 'argument'
  | 'receivedFood'
  | 'gaveFood'
  | 'builtShelter'
  | 'sawDeath'
  | 'discovered'
  | 'childBorn'
  | 'partnered'

/** Something that really happened to this citizen. See citizens/memory.ts. */
export interface Memory {
  /** Unique across the world (shared id counter). */
  id: number
  tick: number
  kind: MemoryKind
  /** The other citizen involved, if any. */
  subjectId?: number
  /** Where it happened / what tile it concerns, if any. */
  tile?: TileIndex
  /** -1..1: how good or bad it felt. Also its salience for eviction. */
  valence: number
}

export interface Carrying {
  kind: ResourceKind
  amount: number
}

export interface ActionScore {
  kind: ActionKind
  score: number
}

export interface Citizen {
  id: number
  name: string
  role: Role
  personality: Personality
  needs: Needs
  /** Current tile. */
  pos: Point
  path: TileIndex[]
  pathIndex: number
  moveTicksLeft: number
  task: Task | null
  nextDecisionTick: number
  carrying: Carrying | null
  homeId: number | null
  /** Keyed by the other citizen's id (as a string, since JSON keys are strings). */
  relationships: Record<string, Relationship>
  memories: Memory[]
  /** All action scores from the last decision, best first, for the inspector. */
  lastScores: ActionScore[]
  /** Tick at which lastScores were computed, or null (never decided). */
  lastDecisionTick: number | null
  /** Tick of the last completed social interaction, or null (never). */
  lastSocialTick: number | null
  alive: boolean
  diedTick: number | null
  deathCause: DeathCause | null
  // ── Population V1 (schema v7) ──
  /** Tick of birth, aligned to a dawn; negative for founders. Age in world years = floor((tick − bornTick) / TICKS_PER_YEAR). */
  bornTick: number
  /** Parents' ids (null for founders). They may since have been archived. */
  parentIds: [number, number] | null
  /** Living partner (mutual), or null. Cleared on the partner's death. */
  partnerId: number | null
  /** Children's ids, ascending. */
  childIds: number[]
  /** Tick this citizen last became a parent, or null. */
  lastChildTick: number | null
  /** Schema v14: the real events of this life, oldest first (citizens/lifeLog.ts); at most LIFE_LOG_MAX. */
  life: LifeEntry[]
  /** Schema v15 (O2 Faith): belief in the island's spirit, 0–100. Never read by a decision. */
  belief: number
  /** Tick this person last prayed, or null (never): prayers have a cooldown. */
  lastPrayerTick: number | null
  /** Schema v17: blessed by the spirit — or born to a blessed parent. */
  blessed: boolean
  /** Schema v18: ill until this tick (health falls meanwhile), or null when well. */
  sickUntil: number | null
  /** Schema v22: can't fall ill again before this tick (0: no immunity). */
  immuneUntil: number
  /** Schema v24: passed over in a dilemma, they accept no omen until this tick (0 = none). */
  turnedAwayUntil: number
  /** Schema v27 (V2 rival tribes): 0 = the player's tribe, 1… = a rival tribe (`WorldState.tribes`). */
  tribe: number
}

/** What a person prays for: each kind comes from a real, current need (systems/spirit.ts). */
export type PrayerKind = 'hunger' | 'sickness' | 'weariness' | 'quarrel' | 'child' | 'fear' // child: a couple's wish (v25); fear: strangers met (v27)

export interface Prayer {
  id: number
  /** 'tribe': a petition from the whole band (citizenId is the person most affected); 'person': one person's prayer, relayed by the prophet. */
  scope: 'tribe' | 'person'
  citizenId: number
  kind: PrayerKind
  /** For a tribe petition: how many are affected (the hungry, the sick, the quarrelling pairs). */
  count?: number
  tick: number
  /** Unanswered and still in need at this tick: the prayer fades. */
  expiresTick: number
  /** For a quarrel: the person they argued with. */
  otherId?: number
  /** Schema v18: a dilemma — the other prayer the prophet brought with this one. Only one of the two can be answered. */
  rivalId?: number
}

/** The spirit's acts (O2). Each is a recorded player input. */
export type OmenKind = 'dream' | 'calm' | 'healing' | 'plenty' | 'rain' | 'blessing' | 'grove' | 'wildwood' | 'sign' // grove, wildwood: shaping magic (V2); sign: the Great Sign (playtest 11)

/** The spirit's nature (schema v17), chosen once: omens of its nature cost half. */
export type Domain = 'harvest' | 'healing' | 'harmony'

/** Tribe goals (schema v17): milestones that unlock omens and grant faith (systems/goals.ts). */
export type GoalId =
  | 'firstAnswer'
  | 'oneIsland'
  | 'prophet'
  | 'firstBirth'
  | 'homes'
  | 'healed'
  | 'stores'
  | 'grow16'
  | 'healer'
  | 'hardWinter'
  | 'grow24'
  | 'bornBlessed'
  | 'peacemaker'
  | 'cameOfAge'
  | 'thirdGeneration'
  | 'grow28'
  | 'faithful'

/** Hard times (schema v18): illness and lean winters. Its own random stream. */
export interface HardshipState {
  rng: RngState
  /** Deaths from hunger, exhaustion or illness since the current/last winter began. */
  winterLosses: number
  /** Winters the whole tribe came through without such a death. */
  mildWinters: number
}

export interface SpiritAct {
  tick: number
  omen: OmenKind
  targetId?: number
  tile?: number
  /** Prayers this act answered. */
  answered: number
  /** The prophet misread it: the world changed, but nobody credited the spirit. */
  misread: boolean
  /** What visibly changed (schema v16): e.g. healthFrom/healthTo, berries/bushes, energyFrom/energyTo. */
  effect?: Record<string, number>
}

/** The spirit of the island (schema v15): faith, prayers, the prophet and every act. */
export interface SpiritState {
  /** Faith to spend; faithEarned only grows (it unlocks omens); faithCarry is belief not yet a whole faith point. */
  faith: number
  faithEarned: number
  faithCarry: number
  prophetId: number | null
  prayers: Prayer[]
  nextPrayerId: number
  /** When the last tribe petition was raised (−1: never); petitions have a cooldown (schema v16). */
  lastPetitionTick: number
  /** The last tribe petition to close (answered, faded or passed) and when (schema v20): the same need rests a while before it is raised again. */
  lastPetitionClosed: { kind: PrayerKind; tick: number } | null
  /** When the prophet last relayed a personal prayer (−1: never); one a day at most. */
  lastRelayTick: number
  /** Rain falls (bushes regrow twice as fast) until this tick. */
  rainUntil: number
  /** The latest SPIRIT_ACTS_MAX acts, oldest first. */
  acts: SpiritAct[]
  /** Dedicated stream (prophets' misreadings); nothing else draws from it. */
  rng: RngState
  counters: { prayers: number; answered: number; faded: number; omens: number; misread: number; prophets: number; bornBlessed: number; healed: number }
  /** Schema v17: omens the spirit may use (dream from the start; the rest unlocked by goals). */
  unlocked: OmenKind[]
  /** Goals reached, in order, with the tick each was reached. */
  goals: { id: GoalId; tick: number }[]
  /** The spirit's chosen nature, or null until chosen; and when (a recorded input). */
  domain: Domain | null
  domainTick: number | null
}

export type LifeEntryKind =
  | 'arrived'
  | 'visited'
  | 'born'
  | 'childBorn'
  | 'cameOfAge'
  | 'partnered'
  | 'friendship'
  | 'rivalry'
  | 'discovered'
  | 'roleChanged'
  | 'movedIn'
  | 'lost'
  | 'died'
  | 'prophet'
  | 'blessed'
  | 'answered'
  | 'passedOver'

/** One entry of a life log: copied from a recorded event when it happened. */
export interface LifeEntry {
  tick: number
  kind: LifeEntryKind
  /** The other people involved (parents, child, partner, the one who died…). */
  otherIds?: number[]
  data?: Record<string, number | string>
}

export type DeathCause = 'starvation' | 'exhaustion' | 'oldAge' | 'illness'

/** A citizen who died long ago, compacted (Population V1). */
export interface PersonRecord {
  id: number
  name: string
  role: Role
  bornTick: number
  diedTick: number
  cause: DeathCause
  parentIds: [number, number] | null
  partnerId: number | null
  childIds: number[]
}

/** Life-stage ages and birth rules a world was created with (schema v10; see constants.ts). */
export interface DemographicProfile {
  id: string
  adultAge: number
  elderAge: number
  maxAge: number
  founderAge: { min: number; max: number }
  fertileAge: { min: number; max: number }
  birthChancePermille: number
  birthSpacingDays: number
  /**
   * Births need at least this many (‰) bearing berry bushes on known land per
   * person, the newborn included — the land's carrying capacity. 0 = no check.
   */
  birthBushesPerPersonPermille: number
}

/** Population bookkeeping (Population V1). People themselves are in `citizens` and `archive`. */
export interface PopulationState {
  /** This world's demographic rules — kept for its whole life, so tuning never rewrites a world. */
  profile: DemographicProfile
  /** Dedicated stream for births, newborns' names/traits/roles and old-age rolls. */
  rng: RngState
  /** Cumulative since world creation (or migration to schema v7). */
  counters: {
    births: number
    deaths: number
    oldAgeDeaths: number
    partnerships: number
    comingOfAge: number
    archived: number
  }
}

export type StructureKind = 'campfire' | 'shelter'

/**
 * planned             site chosen; waiting for all woodRequired to be delivered
 * underConstruction   all wood delivered; builders add labour ticks
 * complete            buildProgress reached buildCost; houses residents
 */
export type StructureStage = 'planned' | 'underConstruction' | 'complete'

export interface Structure {
  id: number
  kind: StructureKind
  tile: TileIndex
  stage: StructureStage
  /** Labour ticks done / needed. */
  buildProgress: number
  buildCost: number
  /** Wood handed over to the site / needed. Delivered wood is held by the site. */
  woodDelivered: number
  woodRequired: number
  /** Last tick wood was delivered or labour done; used to abandon stale sites. */
  lastWorkTick: number
  /** Living citizens who live here (shelters only), ascending id. */
  residentIds: number[]
  /** Schema v27: the tribe that built it (0 = the player's). */
  tribe: number
}

export type SimEventKind =
  | 'worldCreated'
  | 'tribeMet'
  | 'joinedTribe'
  | 'tribeTurned'
  | 'tribeDwindling'
  | 'tribeLost'
  | 'legacy'
  | 'visited' // schema v27: the player's people first see a rival tribe
  | 'dayStarted'
  | 'shelterStarted'
  | 'shelterCompleted'
  | 'shelterAbandoned'
  | 'movedIn'
  | 'chat'
  | 'argument'
  | 'sharedFood'
  | 'discovered'
  | 'starving'
  | 'died'
  | 'friendship'
  | 'rivalry'
  | 'born'
  | 'cameOfAge'
  | 'partnered'
  | 'roleChanged'
  | 'prayed'
  | 'prayerAnswered'
  | 'prayerFaded'
  | 'prayerComforted'
  | 'tribeLapsed'
  | 'omen'
  | 'prophetChosen'
  | 'goalReached'
  | 'goalMissed'
  | 'ageReached'
  | 'domainChosen'
  | 'fellIll'
  | 'recovered'
  | 'passedOver'
  | 'winterForecast'

export interface SimEvent {
  id: number
  tick: number
  kind: SimEventKind
  citizenIds: number[]
  data?: Record<string, number | string>
}

export interface Stockpile {
  food: number
  wood: number
}

/**
 * Cumulative resource accounting since world creation (all non-negative
 * integers). Lets tests and the dashboard check conservation:
 *   food on map + carried + stockpile.food + foodEaten + foodLost + foodDecayed
 *     = initial food + foodRegrown
 *   wood on map + carried + stockpile.wood + wood held by structures + woodLost + woodDecayed
 *     = initial wood + woodRegrown
 */
export interface Ledger {
  foodGathered: number
  woodGathered: number
  foodRegrown: number
  woodRegrown: number
  foodEaten: number
  /** Carried goods that perished with a citizen who died. */
  foodLost: number
  woodLost: number
  /** Units that left the world on plants: a dying bush's berries, a stage-cap drop, deadwood rot (M10b). */
  foodDecayed: number
  woodDecayed: number
}

/** Ecology bookkeeping (M10b). Plants themselves live in map.resources. */
export interface EcologyState {
  /** Dedicated sfc32 stream: ecology never draws from, or perturbs, the AI stream `WorldState.rng`. */
  rng: RngState
  /** Cumulative since world creation (or since migration to schema v6). */
  counters: {
    births: Record<ResourceKind, number>
    deaths: Record<ResourceKind, number>
    seedsCast: number
    fallenFruitSprouts: number
  }
}

/**
 * One genuine snapshot of the village, recorded every HISTORY_INTERVAL ticks
 * (systems/history.ts). Averages are over living citizens, rounded to whole
 * numbers so samples are compact and exactly reproducible.
 */
export interface HistorySample {
  tick: number
  population: number
  food: number
  wood: number
  housed: number
  /** Housing capacity of completed shelters. */
  capacity: number
  /** Discovered tiles. */
  discovered: number
  satiety: number
  energy: number
  health: number
  social: number
  /** Population V1: absent in samples recorded before the save reached schema v7. */
  children?: number
  adults?: number
  elders?: number
  /** Cumulative births and deaths (population counters) at sample time. */
  births?: number
  deaths?: number
}

/**
 * One season of long-term history (schema v11), recorded at the first tick of
 * the next season from real state and the recent samples of that season.
 */
export interface GenerationSample {
  /** The season-start tick at which the summary was taken (the season before it ended). */
  tick: number
  population: number
  children: number
  adults: number
  elders: number
  /** Highest and lowest living population among the recent samples taken during the season. */
  peak: number
  low: number
  housed: number
  capacity: number
  food: number
  /** Cumulative births and deaths (population counters) — per-season figures are the differences. */
  births: number
  deaths: number
  /** Schema v13 (absent from older summaries): bearing berry bushes on known land at season end, those near the campfire, and the cumulative births-held-by-land tally. */
  bearing?: number
  nearBushes?: number
  held?: number
}

/** Living plants of one kind by growth stage. */
export interface StageCounts {
  seedling: number
  young: number
  mature: number
  old: number
}

/**
 * Cumulative activity tallies (schema v13), written where the activity
 * happens and read only by selectors — they never influence a decision.
 * Counted since world creation, or since the save was upgraded to v13.
 */
export interface ActivityCounters {
  /** Forage trips begun, and the walking steps to their bushes (average distance = steps / trips). */
  forageTrips: number
  forageSteps: number
  /** Explorer trips begun to resurvey faded land (rather than to discover new land). */
  resurveys: number
  /**
   * Couple-days on which a couple met every condition for a child — partner,
   * fertile ages, spacing, village food, a home with room — except the
   * profile's bearing-bushes-per-person check (births then still needed the
   * daily chance). Always 0 for worlds without that check.
   */
  birthsHeldByLand: number
}

/**
 * Daily ecology record (schema v13): a census taken at each dawn after every
 * system has run. Cumulative fields copy the live counters, so per-day
 * figures are differences between consecutive samples.
 */
export interface EcoSample {
  tick: number
  /** Living berry bushes and trees on the whole island, by stage. */
  bushes: StageCounts
  trees: StageCounts
  /** Dead trees still standing, and the wood they hold. */
  deadwood: number
  deadwoodWood: number
  /** Berries on living bushes (whole island). */
  berries: number
  /** Bearing berry bushes (young, mature, old) on known land — the carrying-capacity count. */
  bearing: number
  /** Bearing bushes on known land within NEAR_CAMP_TILES of the campfire, the berries on them and their capacity. */
  nearBushes: number
  nearBerries: number
  nearCapacity: number
  population: number
  /** Known land by freshness: seen within FOG_CLEAR_DAYS, fading, or stale (fog returned). */
  recent: number
  fading: number
  stale: number
  /** Cumulative: plant births and deaths by kind (ecology counters). */
  plantBirths: { berries: number; wood: number }
  plantDeaths: { berries: number; wood: number }
  /** Cumulative food flows (ledger): picked by foragers, regrown on bushes, lost with dying bushes. */
  gathered: number
  regrown: number
  decayed: number
  /** Cumulative activity tallies (ActivityCounters). */
  forageTrips: number
  forageSteps: number
  resurveys: number
  held: number
}

export interface WorldConfig {
  seed: string
  width: number
  height: number
  citizenCount: number
  /** Schema v27 (V2): rival tribes placed in a new world (0–MAX_RIVALS; 0 for every older world). */
  rivals: number
}

/**
 * A rival tribe (schema v27, V2). The player's tribe (id 0) is not listed: it keeps the
 * top-level `stockpile`, `map.discovered` and `spirit`.
 */
export interface Tribe {
  id: number
  name: string
  stockpile: Stockpile
  /** What this tribe's people know of the land (no returning fog for rivals). */
  discovered: (0 | 1)[]
  /** Tick the player's people first saw this tribe, or null. */
  metTick: number | null
  /** Set once your tribe has prayed about fearing them (one petition per meeting; absent in earlier v27 saves). */
  feared?: true
  /** Tick this tribe turned to your spirit (V2 stage 3), or absent. */
  turnedTick?: number
  /** Set while a known tribe is down to TRIBE_DWINDLING_PEOPLE or fewer (it has said so); absent otherwise. */
  dwindling?: true
  /** Tick a known tribe's last person died, or absent. */
  lostTick?: number
}

export interface WorldState {
  schemaVersion: number
  config: WorldConfig
  /** Number of ticks simulated so far. See systems/time.ts for conventions. */
  tick: number
  rng: RngState
  /** Next id to hand out; shared by citizens, structures and memories. */
  nextId: number
  /** Next event id (schema v6+). Events have their own counter so new event kinds never shift entity ids. */
  nextEventId: number
  map: TileMap
  /** Sorted by id. Dead citizens stay in the list with alive = false. */
  citizens: Citizen[]
  structures: Structure[]
  stockpile: Stockpile
  ledger: Ledger
  /** Oldest first; at most HISTORY_MAX samples (the last 60 days). */
  history: HistorySample[]
  /** One summary per season, oldest first; at most GENERATIONS_MAX (≈100 world years). */
  generations: GenerationSample[]
  /** One ecology census per dawn, oldest first; at most ECO_HISTORY_MAX (schema v13). */
  ecoHistory: EcoSample[]
  /** Observability tallies (schema v13). */
  activity: ActivityCounters
  /** The island's spirit (schema v15, O2 Faith). */
  spirit: SpiritState
  /** Schema v18. */
  hardship: HardshipState
  /** Oldest first; capped at MAX_EVENTS. */
  events: SimEvent[]
  ecology: EcologyState
  /** Dead citizens compacted after ARCHIVE_AFTER_DAYS; oldest first, at most ARCHIVE_MAX. */
  archive: PersonRecord[]
  population: PopulationState
  /** Schema v27: the rival tribes, ascending id (empty in worlds without rivals). */
  tribes: Tribe[]
}
