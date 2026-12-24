// Test helper (schema v14, overhaul O1): remove exactly the story data that
// v14 adds — each citizen's life log and the village facts recorded on death
// events — so a world can be compared with one saved or replayed by code from
// before v14. Everything else is left in place to be compared.

/** Keys v14 adds to 'died' event data (the village that day, for "Why?"). */
export const DEATH_CONTEXT_KEYS = ['food', 'living', 'bearing', 'satiety', 'energy']

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

export function withoutStories<T extends Json>(world: T): T {
  const w = JSON.parse(JSON.stringify(world)) as Json
  for (const c of w.citizens ?? []) delete c.life
  for (const e of w.events ?? []) if (e.kind === 'died' && e.data) for (const k of DEATH_CONTEXT_KEYS) delete e.data[k]
  return w as T
}
