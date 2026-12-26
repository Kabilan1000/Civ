import { toPoint } from '../grid.ts'
import type { TileIndex, TileMap } from '../types.ts'

/** True if `tile` lies within a euclidean `radius` of `center`. */
export function withinRadius(map: TileMap, center: TileIndex, tile: TileIndex, radius: number): boolean {
  const c = toPoint(center, map.width)
  const p = toPoint(tile, map.width)
  const dx = p.x - c.x
  const dy = p.y - c.y
  return dx * dx + dy * dy <= radius * radius
}

/**
 * Mark every tile within a euclidean radius of `center` as discovered.
 * Bumps map.version if anything changed. Returns how many tiles were new.
 */
export function revealAround(map: TileMap, center: TileIndex, radius: number, mask: (0 | 1)[] = map.discovered): number {
  let revealed = 0
  for (let i = 0; i < map.terrain.length; i++) {
    if (mask[i] === 0 && withinRadius(map, center, i, radius)) {
      mask[i] = 1
      revealed++
    }
  }
  // Only the player's knowledge is drawn: a rival tribe's (schema v27) never re-bakes the map.
  if (revealed > 0 && mask === map.discovered) map.version++
  return revealed
}
