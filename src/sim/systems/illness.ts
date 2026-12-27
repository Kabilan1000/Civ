// Hard times (schema v18): illness. At dawn each well person may fall ill —
// more often in winter — and the ill may pass it to the people they share a
// home with. While ill, health falls each tick (needs.ts), half as fast while
// resting; an illness ends on its own after ILLNESS_DAYS, or when the spirit
// heals them. Draws only from state.hardship.rng, in ascending id order.
// With the hardship rule off, nobody falls ill and nothing is drawn.

import {
  HEALTH_RESILIENCE_FACTOR,
  ILLNESS_EXTRA_FROM_DAY,
  ILLNESS_EXTRA_HEALTH_PER_DAY,
  ILLNESS_WINTER_EXTRA_PER_DAY,
  ILLNESS_OLD_EXTRA_PER_DAY,
  CONTAGION_PERMILLE,
  ILLNESS_DAYS,
  FIRST_FEVER_DAY,
  FIRST_FEVER_TICK,
  IMMUNE_DAYS,
  ILLNESS_PERMILLE,
  ILLNESS_WINTER_PERMILLE,
  TICKS_PER_DAY,
  WINTER_FOOD_PER_PERSON,
  WINTER_FORECAST_DAY,
} from '../constants.ts'
import { dayOfSeasonAt, seasonAt, isSeasonStart } from '../calendar.ts'
import { pushEvent } from '../events.ts'
import { knownFood } from './spirit.ts'
import { lifeStage } from '../citizens/life.ts'
import { nextInt } from '../rng.ts'
import type { Citizen, WorldState } from '../types.ts'
import { tickOfDayAt } from './time.ts'

export function updateIllness(state: WorldState, hardship = true): void {
  const h = state.hardship
  const people = state.citizens.filter((c) => c.alive)
  // Illnesses that have run their course end (any tick).
  for (const c of people) {
    if (c.sickUntil !== null && state.tick >= c.sickUntil) {
      c.sickUntil = null
      c.immuneUntil = state.tick + IMMUNE_DAYS * TICKS_PER_DAY
      pushEvent(state, 'recovered', [c.id], {})
    }
  }
  // With the rule off (a replay of an older world) an illness still runs its course, but nothing new is drawn.
  if (!hardship) return
  // Schema v23 (a playtest: "illness never threatens anyone"): an illness wears a person down harder than the
  // old needs-side drain alone (kept as it was so older worlds replay exactly). Left unanswered, it can kill.
  for (const c of people) {
    if (c.sickUntil === null || state.tick < (ILLNESS_EXTRA_FROM_DAY - 1) * TICKS_PER_DAY) continue
    const toughness = 1 - HEALTH_RESILIENCE_FACTOR * c.personality.resilience
    const perDay = ILLNESS_EXTRA_HEALTH_PER_DAY + (seasonAt(state.tick) === 'winter' ? ILLNESS_WINTER_EXTRA_PER_DAY : 0) + (lifeStage(state, c) === 'elder' ? ILLNESS_OLD_EXTRA_PER_DAY : 0)
    c.needs.health = Math.max(0, c.needs.health - (perDay / TICKS_PER_DAY) * toughness)
  }
  // The very first prayer comes within seconds (playtest 11: a phone player waited 80 s and nearly left): on day 1,
  // if no one has prayed, one of the founders falls ill — the same draw as the dawn fever below.
  if (state.tick === FIRST_FEVER_TICK && state.spirit.counters.prayers === 0) {
    const adults = people.filter((c) => c.tribe === 0 && c.parentIds === null && c.sickUntil === null && c.immuneUntil <= state.tick)
    if (adults.length > 0) {
      const c = adults[nextInt(h.rng, 0, adults.length - 1)]!
      c.sickUntil = state.tick + ILLNESS_DAYS * TICKS_PER_DAY
      pushEvent(state, 'fellIll', [c.id], {})
    }
  }
  if (tickOfDayAt(state.tick) !== 0) return
  // Winter bookkeeping: a new winter starts counting losses; the first dawn of spring judges the last one.
  if (isSeasonStart(state.tick)) {
    const season = seasonAt(state.tick)
    if (season === 'winter') h.winterLosses = 0
    if (season === 'spring' && state.tick > 0 && h.winterLosses === 0) h.mildWinters++
  }
  // The forecast: a few days before winter, what the tribe has against what it will need.
  if (seasonAt(state.tick) === 'autumn' && dayOfSeasonAt(state.tick) === WINTER_FORECAST_DAY) {
    pushEvent(state, 'winterForecast', [], { food: knownFood(state), need: WINTER_FOOD_PER_PERSON * people.length, rain: state.spirit.unlocked.includes('rain') ? 1 : 0 })
  }
  const winter = seasonAt(state.tick) === 'winter'
  const fall = (c: Citizen, from?: Citizen) => {
    c.sickUntil = state.tick + ILLNESS_DAYS * TICKS_PER_DAY
    pushEvent(state, 'fellIll', from ? [c.id, from.id] : [c.id], {})
  }
  // Contagion first (from those ill since before this dawn), then new illness.
  const ill = people.filter((c) => c.sickUntil !== null)
  for (const c of ill) {
    if (c.homeId === null) continue
    for (const mate of people) {
      if (mate === c || mate.sickUntil !== null || mate.homeId !== c.homeId || mate.immuneUntil > state.tick) continue
      if (nextInt(h.rng, 0, 999) < CONTAGION_PERMILLE) fall(mate, c)
    }
  }
  // The first fever: a quiet start would leave the spirit nothing to answer (one draw, only if no one has prayed yet).
  if (state.tick === (FIRST_FEVER_DAY - 1) * TICKS_PER_DAY && state.spirit.counters.prayers === 0) {
    const adults = people.filter((c) => c.tribe === 0 && c.parentIds === null && c.sickUntil === null && c.immuneUntil <= state.tick) // the player's own (schema v27)
    if (adults.length > 0) fall(adults[nextInt(h.rng, 0, adults.length - 1)]!)
  }
  const odds = winter ? ILLNESS_WINTER_PERMILLE : ILLNESS_PERMILLE
  for (const c of people) {
    if (c.sickUntil !== null) continue
    if (nextInt(h.rng, 0, 999) < odds && c.immuneUntil <= state.tick) fall(c) // (the draw is made either way)
  }
}
