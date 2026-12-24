// Thought icons (overhaul O1): what a person is doing — or urgently needs —
// shown as a tiny bubble over their head. Pure (no Pixi): reads state only.

import type { Citizen, WorldState } from '../sim/index.ts'

export type Thought = 'hungry' | 'tired' | 'eat' | 'forage' | 'work' | 'sleep' | 'explore'

/** Urgent needs first (they explain the next choice), then the current task. Talking has its own bubble. */
export function thoughtOf(_state: WorldState, c: Citizen): Thought | null {
  if (!c.alive) return null
  const task = c.task
  if (task?.phase === 'sleep') return 'sleep'
  if (c.needs.satiety < 25 && task?.kind !== 'eat') return 'hungry'
  if (c.needs.energy < 20 && task?.kind !== 'rest') return 'tired'
  switch (task?.kind) {
    case 'eat':
      return 'eat'
    case 'forage':
      return 'forage'
    case 'chop':
    case 'deliver':
    case 'build':
      return 'work'
    case 'rest':
      return 'sleep'
    case 'explore':
      return 'explore'
    default:
      return null
  }
}
