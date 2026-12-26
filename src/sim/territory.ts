// Territory (V2 rival tribes, stage 2): the land each tribe holds, derived
// from where it has built — never stored. A tile belongs to the tribe whose
// nearest building is fewer land steps away than any other tribe's, within
// that tribe's reach (it grows with its people); equal distances are nobody's (a border). Old worlds
// (no rivals) hold only the player's land, which changes nothing.

import { TERRITORY_BASE, TERRITORY_MAX, TERRITORY_PER_PEOPLE } from './constants.ts'
import { isPassable, neighbors4 } from './grid.ts'
import type { WorldState } from './types.ts'

/** -1: nobody's; otherwise the tribe id (0 = the player's). */
export type Territory = Int8Array

// Derived cache (CLAUDE.md rule 16): keyed on the map itself, every building's tile and tribe, and each tribe's reach.
// Compared field by field (no string building: it is asked on every decision).
let cache: { map: unknown; buildings: number[]; reach: number[]; land: Territory } | null = null

/** [tribe, tile] of every building, flattened, and each tribe's reach (index = tribe id). */
function inputs(state: WorldState): { buildings: number[]; reach: number[] } {
  const buildings: number[] = []
  let top = 0
  for (const s of state.structures) {
    buildings.push(s.tribe, s.tile)
    if (s.tribe > top) top = s.tribe
  }
  const living = new Array<number>(top + 1).fill(0)
  for (const c of state.citizens) if (c.alive && c.tribe <= top) living[c.tribe]!++
  return { buildings, reach: living.map((n) => Math.min(TERRITORY_MAX, TERRITORY_BASE + Math.floor(n / TERRITORY_PER_PEOPLE))) }
}

/** Is the cache still exact for this world? (No allocation: asked on every decision.) */
function cacheFits(state: WorldState): boolean {
  if (!cache || cache.map !== state.map) return false
  const b = cache.buildings
  const list = state.structures
  if (b.length !== list.length * 2) return false
  for (let i = 0; i < list.length; i++) if (b[2 * i] !== list[i]!.tribe || b[2 * i + 1] !== list[i]!.tile) return false
  const reach = cache.reach
  scratch.fill(0)
  for (const c of state.citizens) {
    if (!c.alive) continue
    if (c.tribe >= reach.length) return false
    scratch[c.tribe]!++
  }
  for (let t = 0; t < reach.length; t++) if (reach[t] !== Math.min(TERRITORY_MAX, TERRITORY_BASE + Math.floor(scratch[t]! / TERRITORY_PER_PEOPLE))) return false
  return true
}
const scratch = new Int32Array(64)

/** The key the territory depends on; equal keys give equal territory (the renderer re-draws borders on change). */
export function territoryKey(state: WorldState): string {
  const tribes = [...new Set(state.structures.map((s) => s.tribe))].sort((a, b) => a - b)
  return state.structures.map((s) => `${s.tribe}@${s.tile}`).join(',') + '|' + tribes.map((t) => `${t}:${reachOf(state, t)}`).join(',')
}

/** How far a tribe's land reaches from its buildings, in land steps: it grows with its people. */
export function reachOf(state: WorldState, tribe: number): number {
  let living = 0
  for (const c of state.citizens) if (c.alive && c.tribe === tribe) living++
  return Math.min(TERRITORY_MAX, TERRITORY_BASE + Math.floor(living / TERRITORY_PER_PEOPLE))
}

export function territory(state: WorldState): Territory {
  if (cacheFits(state)) return cache!.land
  const { buildings, reach: reaches } = inputs(state)
  const { map } = state
  const size = map.width * map.height
  const land: Territory = new Int8Array(size).fill(-1)
  const best = new Int32Array(size).fill(-1) // steps to the nearest building of the owning tribe
  const tribes = [...new Set(state.structures.map((s) => s.tribe))].sort((a, b) => a - b)
  for (const tribe of tribes) {
    // Breadth-first from all of this tribe's buildings at once, out to its reach.
    const reach = reaches[tribe]!
    const dist = new Int32Array(size).fill(-1)
    let frontier: number[] = []
    for (const s of state.structures) {
      if (s.tribe !== tribe || dist[s.tile] !== -1) continue
      dist[s.tile] = 0
      frontier.push(s.tile)
    }
    frontier.sort((a, b) => a - b)
    for (let d = 0; frontier.length > 0; d++) {
      const next: number[] = []
      for (const t of frontier) {
        if (best[t] === -1 || d < best[t]!) {
          best[t] = d
          land[t] = tribe
        } else if (d === best[t] && land[t] !== tribe) land[t] = -1 // as near to another tribe: a border
        if (d === reach) continue
        for (const n of neighbors4(map, t)) {
          if (dist[n] !== -1 || !isPassable(map, n)) continue
          dist[n] = d + 1
          next.push(n)
        }
      }
      frontier = next
    }
  }
  cache = { map: state.map, buildings, reach: reaches, land }
  return land
}

/** Does this tile belong to a tribe other than `tribe`? */
export function foreignTo(land: Territory, tile: number, tribe: number): boolean {
  const owner = land[tile]!
  return owner !== -1 && owner !== tribe
}
