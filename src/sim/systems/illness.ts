// Hard times (schema v18): illness. At dawn each well person may fall ill —
// more often in winter — and the ill may pass it to the people they share a
// home with. While ill, health falls each tick (needs.ts), half as fast while
// resting; an illness ends on its own after ILLNESS_DAYS, or when the spirit
// heals them. Draws only from state.hardship.rng, in ascending id order.
// With the hardship rule off, nobody falls ill and nothing is drawn.

import {
  CONTAGION_PERMILLE,
  ILLNESS_DAYS,
  ILLNESS_PERMILLE,
  ILLNESS_WINTER_PERMILLE,
  TICKS_PER_DAY,
} from '../constants.ts'
import { seasonAt, isSeasonStart } from '../calendar.ts'
import { pushEvent } from '../events.ts'
import { nextInt } from '../rng.ts'
import type { Citizen, WorldState } from '../types.ts'
import { tickOfDayAt } from './time.ts'

export function updateIllness(state: WorldState): void {
  const h = state.hardship
  const people = state.citizens.filter((c) => c.alive)
  // Illnesses that have run their course end (any tick).
  for (const c of people) {
    if (c.sickUntil !== null && state.tick >= c.sickUntil) {
      c.sickUntil = null
      pushEvent(state, 'recovered', [c.id], {})
    }
  }
  if (tickOfDayAt(state.tick) !== 0) return
  // Winter bookkeeping: a new winter starts counting losses; the first dawn of spring judges the last one.
  if (isSeasonStart(state.tick)) {
    const season = seasonAt(state.tick)
    if (season === 'winter') h.winterLosses = 0
    if (season === 'spring' && state.tick > 0 && h.winterLosses === 0) h.mildWinters++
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
      if (mate === c || mate.sickUntil !== null || mate.homeId !== c.homeId) continue
      if (nextInt(h.rng, 0, 999) < CONTAGION_PERMILLE) fall(mate, c)
    }
  }
  const odds = winter ? ILLNESS_WINTER_PERMILLE : ILLNESS_PERMILLE
  for (const c of people) {
    if (c.sickUntil !== null) continue
    if (nextInt(h.rng, 0, 999) < odds) fall(c)
  }
}

/** Count a hard death (hunger, exhaustion, illness) against the current winter. */
export function noteHardDeath(state: WorldState): void {
  state.hardship.winterLosses++
}
