// Rival tribes (schema v27, V2 — design: docs/design/RIVAL_TRIBES.md).
//
// Placement runs once, in createWorld, after the player's world is made, from its own RNG stream
// (`${seed}#rivals`): nothing about the player's island, camp or people changes. Each rival camp is a
// grass tile reachable from the player's camp by land, at least RIVAL_MIN_STEPS walking steps from
// every camp placed so far and as far from them as possible (ties: lowest tile), with room for its
// people around it. Its start area gets the same berry/tree repair as the player's.

import { CITIZEN_NAMES, NEWBORN_NAMES } from './citizens/names.ts'
import { assignFounderAges, createCitizen, randomPersonality } from './citizens/create.ts'
import { INITIAL_STOCKPILE, RIVAL_CITIZENS, RIVAL_LAND_RADIUS, RIVAL_MIN_BERRIES, RIVAL_MIN_STEPS, RIVAL_MIN_TILES, ROLES, START_DISCOVERY_RADIUS } from './constants.ts'
import { isPassable, toPoint } from './grid.ts'
import { allocateId } from './ids.ts'
import { revealAround } from './map/discovery.ts'
import { ensureStartResources, spawnCandidates, startRegion } from './map/generate.ts'
import { distanceField } from './path/flood.ts'
import { seedRng, shuffle } from './rng.ts'
import type { Role, Structure, TileIndex, WorldState } from './types.ts'

/** Rival tribe names (original; shown as "the Reed tribe"). */
export const TRIBE_NAMES: readonly string[] = ['Reed', 'Heron', 'Flint', 'Willow', 'Otter', 'Ember', 'Thorn', 'Gull']

export function placeRivals(state: WorldState, playerCamp: TileIndex, makeCampfire: (id: number, tile: TileIndex, tribe: number) => Structure): void {
  const { map, config } = state
  if (config.rivals <= 0 || map.terrain.length < RIVAL_MIN_TILES) return
  const rng = seedRng(`${config.seed}#rivals`)
  const names = shuffle(rng, [...TRIBE_NAMES])
  const passable = (t: TileIndex) => isPassable(map, t)
  const fields = [distanceField(map, playerCamp, passable)]
  for (let k = 1; k <= config.rivals; k++) {
    const scored: { tile: TileIndex; d: number; land?: number }[] = []
    for (let i = 0; i < map.terrain.length; i++) {
      if (map.terrain[i] !== 'grass' || fields[0]![i]! < 0) continue
      let d = Infinity
      for (const f of fields) d = Math.min(d, f[i]!)
      if (d >= RIVAL_MIN_STEPS) scored.push({ tile: i, d })
    }
    // Good land first (a tribe on poor land starves in its second winter), then the farthest, then the lowest tile.
    const fertile = (t: TileIndex) => Math.min(RIVAL_MIN_BERRIES, berriesNear(state, t))
    for (const c of scored) c.land = fertile(c.tile)
    scored.sort((a, b) => b.land! - a.land! || b.d - a.d || a.tile - b.tile)
    const camp = scored.find((c) => spawnCandidates(map, c.tile, startRegion(map, c.tile)).length >= RIVAL_CITIZENS)
    if (!camp) break // no room for another tribe
    ensureStartResources(map, camp.tile, rng)
    map.resources[camp.tile] = null
    const discovered = new Array<0 | 1>(map.terrain.length).fill(0)
    revealAround(map, camp.tile, START_DISCOVERY_RADIUS, discovered)
    state.tribes.push({ id: k, name: names[(k - 1) % names.length]!, stockpile: { ...INITIAL_STOCKPILE }, discovered, metTick: null })
    state.structures.push(makeCampfire(allocateId(state), camp.tile, k))
    const used = new Set(state.citizens.map((c) => c.name))
    const pool = [...CITIZEN_NAMES, ...NEWBORN_NAMES].filter((n) => !used.has(n))
    const people = shuffle(rng, pool).slice(0, RIVAL_CITIZENS)
    const tiles = shuffle(rng, spawnCandidates(map, camp.tile, startRegion(map, camp.tile))).slice(0, RIVAL_CITIZENS)
    const founders = people.map((name, i) => {
      const c = createCitizen(allocateId(state), name, ROLES[i % ROLES.length] as Role, randomPersonality(rng), toPoint(tiles[i]!, map.width), i)
      c.tribe = k
      c.belief = 0 // they follow their own silent gods
      return c
    })
    assignFounderAges(founders, `${config.seed}#rivals${k}`, state.population.profile)
    state.citizens.push(...founders) // ids ascend: the list stays sorted
    fields.push(distanceField(map, camp.tile, passable))
  }
  map.version++
}

/** Berry bushes within RIVAL_LAND_RADIUS (Euclidean) of `center`. */
function berriesNear(state: WorldState, center: TileIndex): number {
  const { map } = state
  const cx = center % map.width
  const cy = Math.floor(center / map.width)
  const r = RIVAL_LAND_RADIUS
  let n = 0
  for (let y = Math.max(0, cy - r); y <= Math.min(map.height - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(map.width - 1, cx + r); x++) {
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue
      if (map.resources[y * map.width + x]?.kind === 'berries') n++
    }
  }
  return n
}
