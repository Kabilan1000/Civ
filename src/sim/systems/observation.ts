// Observation (schema v9): who keeps which land fresh. Runs after act (so it
// sees where citizens actually stand) every OBSERVE_INTERVAL ticks:
//   • every living citizen observes CITIZEN_SIGHT_RADIUS around them;
//   • the inhabited settlement stays in view — the campfire (while anyone
//     lives) and every occupied shelter;
// Explorers' surveys (systems/tasks.ts) refresh their whole reveal radius.
// Observation only updates map.lastSeen: it never discovers land, moves
// anyone or changes the map's version.

import { CAMP_SIGHT_RADIUS, CITIZEN_SIGHT_RADIUS, OBSERVE_INTERVAL, SHELTER_SIGHT_RADIUS } from '../constants.ts'
import { observeAround } from '../map/visibility.ts'
import { pushEvent } from '../events.ts'
import type { WorldState } from '../types.ts'

export function updateObservation(state: WorldState): void {
  if (state.tick % OBSERVE_INTERVAL !== 0) return
  const { map, tick } = state
  let anyoneAlive = false
  for (const c of state.citizens) {
    if (!c.alive || c.tribe !== 0) continue // only the player's people keep the player's map fresh
    anyoneAlive = true
    observeAround(map, c.pos.y * map.width + c.pos.x, CITIZEN_SIGHT_RADIUS, tick)
  }
  if (!anyoneAlive) return
  for (const s of state.structures) {
    if (s.tribe !== 0) continue
    if (s.kind === 'campfire') observeAround(map, s.tile, CAMP_SIGHT_RADIUS, tick)
    else if (s.stage === 'complete' && s.residentIds.length > 0) observeAround(map, s.tile, SHELTER_SIGHT_RADIUS, tick)
  }
  meetTribes(state)
}

/**
 * First contact (schema v27): a rival tribe is met the first time one of its people or
 * buildings stands on land the player's people see right now. Ascending tribe id; the first
 * citizen (lowest id) or building seen is named in the event.
 */
function meetTribes(state: WorldState): void {
  const { map, tick } = state
  for (const tribe of state.tribes) {
    if (tribe.metTick !== null) continue
    const seen = (tile: number) => map.discovered[tile] === 1 && map.lastSeen[tile] === tick
    const person = state.citizens.find((c) => c.alive && c.tribe === tribe.id && seen(c.pos.y * map.width + c.pos.x))
    const camp = state.structures.find((s) => s.tribe === tribe.id && seen(s.tile))
    if (!person && !camp) continue
    tribe.metTick = tick
    const tile = person ? person.pos.y * map.width + person.pos.x : camp!.tile
    pushEvent(state, 'tribeMet', person ? [person.id] : [], { tribe: tribe.id, name: tribe.name, tile })
  }
}