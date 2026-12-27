// Public API of the simulation engine. Other layers import from here only.

export * from './constants.ts'
export type * from './types.ts'
export { DEFAULT_WORLD_CONFIG, resolveConfig } from './config.ts'
export { createWorld, step, stepN } from './world.ts'
export { serialize, deserialize, SaveError } from './serialize.ts'
export type { SaveErrorCode } from './serialize.ts'
export * from './selectors.ts'
export { foreignTo, territory, territoryKey, type Territory } from './territory.ts'
export { dayIndexAt, dayNumberAt, dayPhaseAt, isDayStart, minuteOfDayAt, tickOfDayAt } from './systems/time.ts'
export {
  calendarAt,
  dayOfSeasonAt,
  dayOfYearAt,
  isSeasonStart,
  isYearStart,
  seasonAt,
  seasonIndexAt,
  seasonStartTickAt,
  seasonStartsBetween,
  yearAt,
} from './calendar.ts'
export type { CalendarDate } from './calendar.ts'
export { ageYears, isChild, lifeStage, lifeStageAt, oldAgeHazardPermille } from './citizens/life.ts'
export type { LifeStage } from './citizens/life.ts'
export { FRESHNESS_STALE, FRESHNESS_UNKNOWN, freshnessMap, freshnessOf } from './map/visibility.ts'
export type { Freshness } from './map/visibility.ts'
export { toIndex, toPoint } from './grid.ts'
export { beliefPerFaith, believers, castOmen, comfortBlocked, comfortPrayer, declineCost, declinePrayer, omenBlocked, omenUnlocked, prayerNeed } from './systems/spirit.ts'
export type { CastResult, OmenTarget } from './systems/spirit.ts'
export { getCampTile } from './ai/context.ts'
export { chooseDomain, knownFood, omenCost, vesselCap } from './systems/spirit.ts'
export { AGES, currentAge, GOALS, goalsFor } from './systems/goals.ts'
export type { Goal } from './systems/goals.ts'
export { affinityOf } from './citizens/relationships.ts'
