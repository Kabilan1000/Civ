// Death. A citizen dies when health reaches 0 (checked by the needs system).
//
// Rules on death (all deterministic):
//   • alive = false, diedTick and deathCause recorded; the citizen stays in
//     `state.citizens` (serialized) but no system moves, feeds or schedules it.
//   • Task and path are cleared, so any reservation they implied (resource
//     node, construction site, worker slot) is released immediately.
//   • Carried goods perish with them and are counted in ledger.foodLost /
//     woodLost (conservation still balances).
//   • Their home slot is released and re-filled by assignHomes.
//   • A 'died' event records who, the cause and the day.
//   • Living citizens within WITNESS_RADIUS remember seeing it ('sawDeath').
//   • Others' relationship records with the dead are kept (history); the
//     dead can never be chosen for, or take part in, a new interaction.
// Cause (needs): 'starvation' if satiety is 0, otherwise 'exhaustion'.
// Cause 'oldAge': the birthday hazard in systems/lifecycle.ts (Population V1).

import { WITNESS_RADIUS } from '../constants.ts'
import { ageYears } from '../citizens/life.ts'
import { remember } from '../citizens/memory.ts'
import { pushEvent } from '../events.ts'
import { manhattan } from '../grid.ts'
import type { Citizen, DeathCause, WorldState } from '../types.ts'
import { assignHomes } from './construction.ts'
import { clearPath } from './movement.ts'
import { dayNumberAt } from './time.ts'
import { bearingBushesKnown } from '../ecology/census.ts'
import { stockOf } from '../structures.ts'

export function killCitizen(state: WorldState, c: Citizen, cause: DeathCause): void {
  if (!c.alive) return
  c.alive = false
  c.diedTick = state.tick
  c.deathCause = cause
  c.task = null
  c.sickUntil = null
  c.immuneUntil = 0
  c.turnedAwayUntil = 0
  // Your people only (playtest 11: other tribes' starved counted as "4 died this winter" with none of yours lost).
  if (cause !== 'oldAge' && c.tribe === 0) state.hardship.winterLosses++ // judged at the end of winter (systems/illness.ts)
  clearPath(c)
  c.lastScores = []
  if (c.carrying) {
    if (c.carrying.kind === 'berries') state.ledger.foodLost += c.carrying.amount
    else state.ledger.woodLost += c.carrying.amount
    c.carrying = null
  }
  for (const s of state.structures) s.residentIds = s.residentIds.filter((id) => id !== c.id)
  c.homeId = null
  // The partner is free to partner again; the dead keep partnerId as history.
  if (c.partnerId !== null) {
    const partner = state.citizens.find((o) => o.id === c.partnerId)
    if (partner && partner.partnerId === c.id) partner.partnerId = null
  }
  if (c.tribe === 0) state.population.counters.deaths++ // the player's tribe's counters (schema v27)
  // What the village was like that day, for the dead person's story ("Why?") — recorded facts, not causes.
  const living = state.citizens.reduce((n, o) => n + (o.alive && o.tribe === c.tribe ? 1 : 0), 0)
  pushEvent(state, 'died', [c.id], {
    cause,
    day: dayNumberAt(state.tick),
    age: ageYears(c, state.tick),
    food: stockOf(state, c.tribe).food,
    living,
    bearing: c.tribe === 0 ? bearingBushesKnown(state) : 0,
    satiety: Math.round(c.needs.satiety),
    energy: Math.round(c.needs.energy),
  })
  for (const o of state.citizens) {
    if (o.alive && manhattan(o.pos, c.pos) <= WITNESS_RADIUS) remember(state, o, 'sawDeath', -0.8, { subjectId: c.id })
  }
  assignHomes(state)
}
