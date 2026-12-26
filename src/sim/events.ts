import { recordLife } from './citizens/lifeLog.ts'
import { MAX_EVENTS } from './constants.ts'
import type { SimEvent, SimEventKind, WorldState } from './types.ts'

/**
 * Append a structured event stamped with the current tick. Once MAX_EVENTS
 * is reached the oldest event is dropped. Text is formatted by the UI.
 * Event ids come from their own counter (schema v6), so adding an event never
 * shifts citizen, structure or memory ids.
 */
export function pushEvent(
  state: WorldState,
  kind: SimEventKind,
  citizenIds: number[] = [],
  data?: Record<string, number | string>,
): SimEvent {
  const event: SimEvent = { id: state.nextEventId++, tick: state.tick, kind, citizenIds: [...citizenIds] }
  if (data) event.data = { ...data }
  recordLife(state, event) // the durable per-person record (schema v14)
  // Rival tribes' own lives (schema v27) go into their life stories, not the player's log.
  if (state.tribes.length > 0 && kind !== 'tribeMet' && rivalsOnly(state, event)) return event
  state.events.push(event)
  if (state.events.length > MAX_EVENTS) {
    state.events.splice(0, state.events.length - MAX_EVENTS)
  }
  return event
}

/** Does the event concern only rival tribes (its people, or else its building)? */
function rivalsOnly(state: WorldState, event: SimEvent): boolean {
  if (event.citizenIds.length > 0) return event.citizenIds.every((id) => (state.citizens.find((c) => c.id === id)?.tribe ?? 0) !== 0)
  const sid = event.data?.structureId
  return typeof sid === 'number' && (state.structures.find((s) => s.id === sid)?.tribe ?? 0) !== 0
}
