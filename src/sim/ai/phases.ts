// What each task does once it reaches its target tile.
//   forage / chop → 'gather'   one unit per GATHER_TICKS
//   deliver       → 'deposit'  hand everything to the stockpile
//   eat           → 'eat'      one unit per EAT_TICKS
//   rest          → 'sleep'    until REST_STOP_ENERGY
//   build         → 'fetch' (at camp) | 'supply' (carrying wood) | 'construct'
//   socialize     → 'talk'     recruit the partner, then CHAT_TICKS (systems/social.ts)
//   share         → 'give'     SHARE_TICKS, then hand over food
//   explore       → 'survey'   SURVEY_TICKS, then reveal EXPLORE_REVEAL_RADIUS
//   wander        → 'linger'   WANDER_PAUSE_MIN..MAX ticks
//   visit         → 'linger'   VISIT_LINGER_TICKS at another tribe's camp (recorded as a memory and an event)

import { EAT_TICKS, GATHER_TICKS, SURVEY_TICKS, VISIT_GREET_RADIUS, VISIT_LINGER_TICKS, WANDER_PAUSE_MAX, WANDER_PAUSE_MIN } from '../constants.ts'
import { isPassable, manhattan } from '../grid.ts'
import { revealAround } from '../map/discovery.ts'
import { observeAround } from '../map/visibility.ts'
import { findPath } from '../path/astar.ts'
import { getCampfire, knownOf } from '../structures.ts'
import { isAvailableForChat } from '../systems/social.ts'
import { beginTask } from './travel.ts'
import { isChild } from '../citizens/life.ts'
import { remember } from '../citizens/memory.ts'
import { pushEvent } from '../events.ts'
import { nextInt } from '../rng.ts'
import type { Citizen, WorldState } from '../types.ts'

export function enterArrivalPhase(state: WorldState, c: Citizen): void {
  const task = c.task
  if (!task) return
  switch (task.kind) {
    case 'forage':
      task.phase = 'gather'
      task.ticksLeft = GATHER_TICKS.berries
      break
    case 'chop':
      task.phase = 'gather'
      task.ticksLeft = GATHER_TICKS.wood
      break
    case 'deliver':
      task.phase = 'deposit'
      task.ticksLeft = 0
      break
    case 'eat':
      task.phase = 'eat'
      task.ticksLeft = EAT_TICKS
      break
    case 'rest':
      task.phase = 'sleep'
      task.ticksLeft = 0
      break
    case 'socialize':
      task.phase = 'talk'
      task.ticksLeft = 0
      break
    case 'share':
      task.phase = 'give'
      task.ticksLeft = 0
      break
    case 'explore':
      task.phase = 'survey'
      task.ticksLeft = SURVEY_TICKS
      break
    case 'build':
      task.ticksLeft = 0
      if (task.targetTile === getCampfire(state, c.tribe)?.tile && c.carrying?.kind !== 'wood') task.phase = 'fetch'
      else if (c.carrying?.kind === 'wood') task.phase = 'supply'
      else task.phase = 'construct'
      break
    case 'visit': {
      const fire = state.structures.find((s) => s.id === task.targetId)
      if (fire && fire.tribe !== c.tribe) {
        remember(state, c, 'visited', 0.4, { tile: fire.tile })
        const host = fire.tribe === 0 ? c.tribe : fire.tribe
        // Who greets them: the nearest free host (ties: lower id). Named in the event, so the visit is a story in both
        // lives (playtest 10: "Kira visits the camp…" said nothing of whom she met).
        let greet: Citizen | null = null
        for (const o of state.citizens) {
          if (o.tribe !== fire.tribe || !isAvailableForChat(o) || isChild(state, o) || manhattan(o.pos, c.pos) > VISIT_GREET_RADIUS) continue // (no babies at the door: playtest 11)
          if (!greet || manhattan(o.pos, c.pos) < manhattan(greet.pos, c.pos)) greet = o
        }
        pushEvent(state, 'visited', greet ? [c.id, greet.id] : [c.id], { tribe: fire.tribe, name: state.tribes.find((t) => t.id === host)?.name ?? '' })
        // The visitor tells their hosts the way back to their own camp: the route (by land the visitor knows) joins
        // the hosts' map, so they can return the visit.
        const home = getCampfire(state, c.tribe)
        const theirs = knownOf(state, c.tribe)
        const route = home ? findPath(state.map, fire.tile, home.tile, { canEnter: (t) => isPassable(state.map, t) && theirs[t] === 1 }) : null
        if (route) {
          for (const t of route) {
            revealAround(state.map, t, 1, knownOf(state, fire.tribe))
            // Your map keeps a last-seen tick for every known tile: a route told to you counts as seen now (playtest 10:
            // without it, the save check rejected every autosave after the first visit to your camp).
            if (fire.tribe === 0) observeAround(state.map, t, 1, state.tick)
          }
        }
        // Go up to that host and talk; the conversation itself is the usual one.
        if (greet && beginTask(state, c, 'socialize', greet.pos.y * state.map.width + greet.pos.x, greet.id)) break
      }
      task.phase = 'linger'
      task.ticksLeft = VISIT_LINGER_TICKS
      break
    }
    default:
      task.phase = 'linger'
      task.ticksLeft = nextInt(state.rng, WANDER_PAUSE_MIN, WANDER_PAUSE_MAX)
  }
}
