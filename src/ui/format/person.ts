import { getPersonName, type WorldState } from '../../sim/index.ts'

/** A person's name as the feed and cards show it: rivals carry their tribe (a playtest: "who is from which tribe?"). */
export function personLabel(state: WorldState, id: number): string {
  const name = getPersonName(state, id)
  const c = state.citizens.find((x) => x.id === id)
  if (!c || c.tribe === 0) return name
  const tribe = state.tribes.find((t) => t.id === c.tribe)?.name
  return tribe ? `${name} of the ${tribe}` : name
}
